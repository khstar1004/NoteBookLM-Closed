package backend

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/kataras/golog"
	"github.com/tmc/langchaingo/llms"
	"github.com/tmc/langchaingo/llms/openai"
)

const codexAuthFailureCooldown = 15 * time.Minute

type codexExecutionProfile struct {
	model  string
	effort string
}

type codexExecutionProfileContextKey struct{}

func withCodexExecutionProfile(ctx context.Context, model, effort string) context.Context {
	if ctx == nil {
		ctx = context.Background()
	}

	return context.WithValue(ctx, codexExecutionProfileContextKey{}, codexExecutionProfile{
		model:  strings.TrimSpace(model),
		effort: strings.ToLower(strings.TrimSpace(effort)),
	})
}

func codexExecutionProfileFromContext(ctx context.Context) (codexExecutionProfile, bool) {
	if ctx == nil {
		return codexExecutionProfile{}, false
	}

	profile, ok := ctx.Value(codexExecutionProfileContextKey{}).(codexExecutionProfile)
	if !ok {
		return codexExecutionProfile{}, false
	}

	return profile, profile.model != "" || profile.effort != ""
}

func createLLM(cfg Config) (llms.Model, error) {
	switch cfg.EffectiveLLMMode() {
	case "ollama":
		return NewOllamaHTTPModel(cfg)
	case "openai":
		opts := []openai.Option{
			openai.WithToken(cfg.OpenAIAPIKey),
			openai.WithModel(cfg.OpenAIModel),
		}
		if cfg.OpenAIBaseURL != "" {
			opts = append(opts, openai.WithBaseURL(cfg.OpenAIBaseURL))
		}
		return openai.New(opts...)
	case "local_http":
		return NewLocalHTTPModel(cfg)
	case "codex_cli":
		return NewCodexCLIModel(cfg)
	default:
		return nil, fmt.Errorf("unsupported LLM mode: %s", cfg.EffectiveLLMMode())
	}
}

func withConfiguredTimeout(ctx context.Context, timeout time.Duration) (context.Context, context.CancelFunc) {
	if timeout <= 0 {
		return ctx, func() {}
	}
	if _, ok := ctx.Deadline(); ok {
		return ctx, func() {}
	}
	return context.WithTimeout(ctx, timeout)
}

func buildCallOptions(options ...llms.CallOption) llms.CallOptions {
	opts := llms.CallOptions{}
	for _, option := range options {
		option(&opts)
	}
	return opts
}

func roleLabel(role llms.ChatMessageType) string {
	switch role {
	case llms.ChatMessageTypeSystem:
		return "SYSTEM"
	case llms.ChatMessageTypeAI:
		return "ASSISTANT"
	case llms.ChatMessageTypeHuman:
		return "USER"
	case llms.ChatMessageTypeTool:
		return "TOOL"
	case llms.ChatMessageTypeFunction:
		return "FUNCTION"
	default:
		return "USER"
	}
}

func sanitizeUTF8Text(text string) string {
	return strings.ToValidUTF8(text, "\uFFFD")
}

func flattenContentPart(part llms.ContentPart) string {
	switch value := part.(type) {
	case llms.TextContent:
		return sanitizeUTF8Text(value.Text)
	case llms.ImageURLContent:
		return sanitizeUTF8Text(fmt.Sprintf("[image: %s]", value.URL))
	case llms.BinaryContent:
		return fmt.Sprintf("[binary content: %s, %d bytes]", value.MIMEType, len(value.Data))
	case llms.ToolCall:
		if value.FunctionCall == nil {
			return "[tool call]"
		}
		return sanitizeUTF8Text(fmt.Sprintf("[tool call: %s(%s)]", value.FunctionCall.Name, value.FunctionCall.Arguments))
	case llms.ToolCallResponse:
		return sanitizeUTF8Text(fmt.Sprintf("[tool response %s: %s]", value.Name, value.Content))
	default:
		return fmt.Sprintf("[unsupported content: %T]", part)
	}
}

func flattenMessageText(message llms.MessageContent) string {
	lines := make([]string, 0, len(message.Parts))
	for _, part := range message.Parts {
		lines = append(lines, flattenContentPart(part))
	}
	return strings.TrimSpace(strings.Join(lines, "\n"))
}

func extractDataURLBase64(value string) (string, bool) {
	trimmed := strings.TrimSpace(value)
	if !strings.HasPrefix(strings.ToLower(trimmed), "data:image/") {
		return "", false
	}
	comma := strings.Index(trimmed, ",")
	if comma < 0 || !strings.Contains(strings.ToLower(trimmed[:comma]), ";base64") {
		return "", false
	}
	encoded := strings.TrimSpace(trimmed[comma+1:])
	return encoded, encoded != ""
}

func messageTextAndOllamaImages(message llms.MessageContent) (string, []string) {
	lines := make([]string, 0, len(message.Parts))
	images := make([]string, 0)
	for _, part := range message.Parts {
		switch value := part.(type) {
		case llms.TextContent:
			text := strings.TrimSpace(sanitizeUTF8Text(value.Text))
			if text != "" {
				lines = append(lines, text)
			}
		case llms.ImageURLContent:
			if encoded, ok := extractDataURLBase64(value.URL); ok {
				images = append(images, encoded)
			} else {
				lines = append(lines, sanitizeUTF8Text(fmt.Sprintf("[image: %s]", value.URL)))
			}
		case llms.BinaryContent:
			if strings.HasPrefix(strings.ToLower(value.MIMEType), "image/") && len(value.Data) > 0 {
				images = append(images, base64.StdEncoding.EncodeToString(value.Data))
			} else {
				lines = append(lines, fmt.Sprintf("[binary content: %s, %d bytes]", value.MIMEType, len(value.Data)))
			}
		default:
			text := strings.TrimSpace(flattenContentPart(part))
			if text != "" {
				lines = append(lines, text)
			}
		}
	}
	return strings.TrimSpace(strings.Join(lines, "\n")), images
}

func buildCodexTranscript(messages []llms.MessageContent) string {
	var builder strings.Builder
	builder.WriteString("You are a text-only assistant embedded in another application.\n")
	builder.WriteString("Answer using only the conversation transcript below.\n")
	builder.WriteString("Do not inspect files, repositories, MCP servers, or the local machine.\n")
	builder.WriteString("Do not run commands. Do not assume missing context.\n\n")
	builder.WriteString("Conversation transcript:\n")

	for _, message := range messages {
		builder.WriteString("[")
		builder.WriteString(roleLabel(message.Role))
		builder.WriteString("]\n")
		builder.WriteString(flattenMessageText(message))
		builder.WriteString("\n\n")
	}

	builder.WriteString("Return only the final answer.\n")
	return sanitizeUTF8Text(builder.String())
}

func mapRoleToOpenAI(role llms.ChatMessageType) string {
	switch role {
	case llms.ChatMessageTypeSystem:
		return "system"
	case llms.ChatMessageTypeAI:
		return "assistant"
	case llms.ChatMessageTypeTool:
		return "tool"
	case llms.ChatMessageTypeFunction:
		return "function"
	default:
		return "user"
	}
}

type localHTTPChatMessage struct {
	Role    string   `json:"role"`
	Content any      `json:"content"`
	Images  []string `json:"images,omitempty"`
}

type ollamaChatCompletionRequest struct {
	Model    string                 `json:"model"`
	Messages []localHTTPChatMessage `json:"messages"`
	Stream   bool                   `json:"stream"`
	Think    bool                   `json:"think"`
	Format   string                 `json:"format,omitempty"`
	Options  ollamaRequestOptions   `json:"options"`
}

type ollamaRequestOptions struct {
	NumPredict  int      `json:"num_predict,omitempty"`
	Temperature *float64 `json:"temperature,omitempty"`
	Stop        []string `json:"stop,omitempty"`
}

type ollamaChatCompletionResponse struct {
	Message struct {
		Content string `json:"content"`
	} `json:"message"`
	Done       bool   `json:"done"`
	DoneReason string `json:"done_reason,omitempty"`
}

// OllamaHTTPModel calls Ollama's native chat API so we can force think=false.
type OllamaHTTPModel struct {
	baseURL    string
	model      string
	think      bool
	numPredict int
	httpClient *http.Client
}

var _ llms.Model = (*OllamaHTTPModel)(nil)

func NewOllamaHTTPModel(cfg Config) (*OllamaHTTPModel, error) {
	if cfg.OllamaBaseURL == "" {
		return nil, fmt.Errorf("OLLAMA_BASE_URL is required for ollama mode")
	}
	if cfg.OllamaModel == "" {
		return nil, fmt.Errorf("OLLAMA_MODEL is required for ollama mode")
	}

	return &OllamaHTTPModel{
		baseURL:    strings.TrimRight(cfg.OllamaBaseURL, "/"),
		model:      cfg.OllamaModel,
		think:      cfg.OllamaThink,
		numPredict: cfg.OllamaNumPredict,
		httpClient: &http.Client{
			Timeout: time.Duration(cfg.LocalLLMTimeoutSeconds) * time.Second,
		},
	}, nil
}

func (m *OllamaHTTPModel) endpoint() string {
	return m.baseURL + "/api/chat"
}

func (m *OllamaHTTPModel) Call(ctx context.Context, prompt string, options ...llms.CallOption) (string, error) {
	return llms.GenerateFromSinglePrompt(ctx, m, prompt, options...)
}

func (m *OllamaHTTPModel) GenerateContent(ctx context.Context, messages []llms.MessageContent, options ...llms.CallOption) (*llms.ContentResponse, error) {
	if len(messages) == 0 {
		return nil, fmt.Errorf("no messages provided")
	}

	opts := buildCallOptions(options...)
	requestMessages := make([]localHTTPChatMessage, 0, len(messages))
	for _, message := range messages {
		content, images := messageTextAndOllamaImages(message)
		requestMessages = append(requestMessages, localHTTPChatMessage{
			Role:    mapRoleToOpenAI(message.Role),
			Content: content,
			Images:  images,
		})
	}

	model := m.model
	if opts.Model != "" {
		model = opts.Model
	}

	numPredict := m.numPredict
	if opts.MaxTokens > 0 {
		numPredict = opts.MaxTokens
	}

	requestBody := ollamaChatCompletionRequest{
		Model:    model,
		Messages: requestMessages,
		Stream:   false,
		Think:    m.think,
		Options: ollamaRequestOptions{
			NumPredict: numPredict,
		},
	}
	if opts.JSONMode {
		requestBody.Format = "json"
	}
	if opts.Temperature > 0 {
		requestBody.Options.Temperature = &opts.Temperature
	}
	if len(opts.StopWords) > 0 {
		requestBody.Options.Stop = opts.StopWords
	}

	payload, err := json.Marshal(requestBody)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal Ollama request: %w", err)
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodPost, m.endpoint(), bytes.NewReader(payload))
	if err != nil {
		return nil, fmt.Errorf("failed to build Ollama request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("Ollama request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to read Ollama response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("Ollama returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var decoded ollamaChatCompletionResponse
	if err := json.Unmarshal(body, &decoded); err != nil {
		return nil, fmt.Errorf("failed to decode Ollama response: %w", err)
	}

	return &llms.ContentResponse{
		Choices: []*llms.ContentChoice{{
			Content:    decoded.Message.Content,
			StopReason: decoded.DoneReason,
		}},
	}, nil
}

type localHTTPChatCompletionRequest struct {
	Model       string                 `json:"model"`
	Messages    []localHTTPChatMessage `json:"messages"`
	MaxTokens   *int                   `json:"max_tokens,omitempty"`
	Temperature *float64               `json:"temperature,omitempty"`
	Stop        []string               `json:"stop,omitempty"`
}

type localHTTPChatCompletionResponse struct {
	Choices []struct {
		Message struct {
			Content any `json:"content"`
		} `json:"message"`
		FinishReason string `json:"finish_reason,omitempty"`
	} `json:"choices"`
}

// LocalHTTPModel calls an OpenAI-compatible local chat completions endpoint.
type LocalHTTPModel struct {
	baseURL    string
	model      string
	apiKey     string
	timeout    time.Duration
	httpClient *http.Client
}

var _ llms.Model = (*LocalHTTPModel)(nil)

func NewLocalHTTPModel(cfg Config) (*LocalHTTPModel, error) {
	if cfg.LocalLLMBaseURL == "" {
		return nil, fmt.Errorf("LOCAL_LLM_BASE_URL is required for local_http mode")
	}
	if cfg.LocalLLMModel == "" {
		return nil, fmt.Errorf("LOCAL_LLM_MODEL is required for local_http mode")
	}

	return &LocalHTTPModel{
		baseURL: strings.TrimRight(cfg.LocalLLMBaseURL, "/"),
		model:   cfg.LocalLLMModel,
		apiKey:  cfg.LocalLLMAPIKey,
		timeout: time.Duration(cfg.LocalLLMTimeoutSeconds) * time.Second,
		httpClient: &http.Client{
			Timeout: time.Duration(cfg.LocalLLMTimeoutSeconds) * time.Second,
		},
	}, nil
}

func (m *LocalHTTPModel) endpoint() string {
	if strings.HasSuffix(m.baseURL, "/chat/completions") {
		return m.baseURL
	}
	return m.baseURL + "/chat/completions"
}

func (m *LocalHTTPModel) Call(ctx context.Context, prompt string, options ...llms.CallOption) (string, error) {
	return llms.GenerateFromSinglePrompt(ctx, m, prompt, options...)
}

func (m *LocalHTTPModel) GenerateContent(ctx context.Context, messages []llms.MessageContent, options ...llms.CallOption) (*llms.ContentResponse, error) {
	if len(messages) == 0 {
		return nil, fmt.Errorf("no messages provided")
	}

	opts := buildCallOptions(options...)
	requestMessages := make([]localHTTPChatMessage, 0, len(messages))
	for _, message := range messages {
		requestMessages = append(requestMessages, localHTTPChatMessage{
			Role:    mapRoleToOpenAI(message.Role),
			Content: flattenMessageText(message),
		})
	}

	model := m.model
	if opts.Model != "" {
		model = opts.Model
	}

	requestBody := localHTTPChatCompletionRequest{
		Model:    model,
		Messages: requestMessages,
	}
	if opts.MaxTokens > 0 {
		requestBody.MaxTokens = &opts.MaxTokens
	}
	if opts.Temperature > 0 {
		requestBody.Temperature = &opts.Temperature
	}
	if len(opts.StopWords) > 0 {
		requestBody.Stop = opts.StopWords
	}

	payload, err := json.Marshal(requestBody)
	if err != nil {
		return nil, fmt.Errorf("failed to marshal local LLM request: %w", err)
	}

	callCtx, cancel := withConfiguredTimeout(ctx, m.timeout)
	defer cancel()

	req, err := http.NewRequestWithContext(callCtx, http.MethodPost, m.endpoint(), bytes.NewReader(payload))
	if err != nil {
		return nil, fmt.Errorf("failed to build local LLM request: %w", err)
	}
	req.Header.Set("Content-Type", "application/json")
	if m.apiKey != "" {
		req.Header.Set("Authorization", "Bearer "+m.apiKey)
	}

	resp, err := m.httpClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("local LLM request failed: %w", err)
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, fmt.Errorf("failed to read local LLM response: %w", err)
	}
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("local LLM returned %d: %s", resp.StatusCode, strings.TrimSpace(string(body)))
	}

	var decoded localHTTPChatCompletionResponse
	if err := json.Unmarshal(body, &decoded); err != nil {
		return nil, fmt.Errorf("failed to decode local LLM response: %w", err)
	}
	if len(decoded.Choices) == 0 {
		return nil, fmt.Errorf("local LLM returned no choices")
	}

	content, err := extractCompletionText(decoded.Choices[0].Message.Content)
	if err != nil {
		return nil, err
	}

	return &llms.ContentResponse{
		Choices: []*llms.ContentChoice{{
			Content:    content,
			StopReason: decoded.Choices[0].FinishReason,
		}},
	}, nil
}

func extractCompletionText(content any) (string, error) {
	switch value := content.(type) {
	case string:
		return value, nil
	case []any:
		parts := make([]string, 0, len(value))
		for _, entry := range value {
			partMap, ok := entry.(map[string]any)
			if !ok {
				continue
			}
			text, _ := partMap["text"].(string)
			if text != "" {
				parts = append(parts, text)
			}
		}
		if len(parts) == 0 {
			return "", fmt.Errorf("local LLM response content array did not contain text")
		}
		return strings.Join(parts, ""), nil
	default:
		return "", fmt.Errorf("unsupported local LLM response content type: %T", content)
	}
}

// CodexCLIModel calls Codex CLI in an isolated working directory.
type CodexCLIModel struct {
	executablePath string
	model          string
	effort         string
	workDir        string
	timeout        time.Duration
	commandEnv     []string
	fallback       llms.Model
	runCommand     codexCommandRunner
	now            func() time.Time
	stateMu        sync.RWMutex
	disabledUntil  time.Time
	disabledReason error
}

var _ llms.Model = (*CodexCLIModel)(nil)

type codexCommandRunner func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error)

func NewCodexCLIModel(cfg Config) (*CodexCLIModel, error) {
	executablePath, err := cfg.ResolveCodexCLIPath()
	if err != nil {
		return nil, err
	}

	workDir := cfg.CodexWorkDir
	if workDir == "" {
		workDir = defaultCodexWorkDir
	}
	absWorkDir, err := filepath.Abs(workDir)
	if err != nil {
		return nil, fmt.Errorf("failed to resolve CODEX_WORKDIR: %w", err)
	}
	if err := os.MkdirAll(absWorkDir, 0755); err != nil {
		return nil, fmt.Errorf("failed to create CODEX_WORKDIR: %w", err)
	}

	var fallback llms.Model
	if cfg.LocalLLMBaseURL != "" && cfg.LocalLLMModel != "" {
		fallback, err = NewLocalHTTPModel(cfg)
		if err != nil {
			return nil, fmt.Errorf("failed to initialize local_http fallback: %w", err)
		}
	}

	baseEnv := os.Environ()
	authMode := detectCodexCLIAuthMode()
	commandEnv := buildCodexCommandEnv(baseEnv, authMode)
	if authMode == "chatgpt" && len(commandEnv) != len(baseEnv) {
		golog.Info("Codex CLI auth_mode=chatgpt; stripping inherited OPENAI_* variables from codex exec environment")
	}

	return &CodexCLIModel{
		executablePath: executablePath,
		model:          cfg.CodexModel,
		effort:         cfg.CodexReasoningEffort,
		workDir:        absWorkDir,
		timeout:        time.Duration(cfg.CodexTimeoutSeconds) * time.Second,
		commandEnv:     commandEnv,
		fallback:       fallback,
		now:            time.Now,
	}, nil
}

func (m *CodexCLIModel) Call(ctx context.Context, prompt string, options ...llms.CallOption) (string, error) {
	return llms.GenerateFromSinglePrompt(ctx, m, prompt, options...)
}

func (m *CodexCLIModel) GenerateContent(ctx context.Context, messages []llms.MessageContent, options ...llms.CallOption) (*llms.ContentResponse, error) {
	if len(messages) == 0 {
		return nil, fmt.Errorf("no messages provided")
	}
	if disabledReason := m.disabledFallbackReason(); disabledReason != nil {
		golog.Warnf("Codex CLI temporarily disabled, using local fallback: %v", disabledReason)
		return m.fallbackFromCodexFailure(ctx, messages, options, disabledReason)
	}

	opts := buildCallOptions(options...)
	model := m.model
	effort := m.effort
	if profile, ok := codexExecutionProfileFromContext(ctx); ok {
		if profile.model != "" {
			model = profile.model
		}
		if profile.effort != "" {
			effort = profile.effort
		}
	}
	if opts.Model != "" {
		model = opts.Model
	}

	outputFile, err := os.CreateTemp(m.workDir, "codex-last-message-*.txt")
	if err != nil {
		return nil, fmt.Errorf("failed to create Codex output file: %w", err)
	}
	outputPath := outputFile.Name()
	if err := outputFile.Close(); err != nil {
		return nil, fmt.Errorf("failed to prepare Codex output file: %w", err)
	}
	defer os.Remove(outputPath)

	transcript := buildCodexTranscript(messages)
	callCtx, cancel := withConfiguredTimeout(ctx, m.timeout)
	defer cancel()

	runner := m.runCommand
	if runner == nil {
		runner = runCodexCommand
	}

	stdout, stderr, err := runner(callCtx, m.executablePath, m.buildExecArgs(model, effort, outputPath), transcript, m.commandEnv)
	if err != nil {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			return nil, fmt.Errorf("Codex CLI request timed out: %w", err)
		}

		rawErr := fmt.Errorf(
			"Codex CLI request failed: %w (stdout: %s, stderr: %s)",
			err,
			strings.TrimSpace(stdout),
			strings.TrimSpace(stderr),
		)
		normalizedErr, shouldDisable := normalizeCodexCLIError(rawErr)
		if shouldDisable && m.fallback != nil {
			m.disableFallbackUntil(normalizedErr)
			golog.Warnf("Codex CLI entered fallback mode after authentication failure: %v", normalizedErr)
		}
		return m.fallbackFromCodexFailure(
			ctx,
			messages,
			options,
			normalizedErr,
		)
	}

	responseBytes, err := os.ReadFile(outputPath)
	if err != nil {
		return m.fallbackFromCodexFailure(ctx, messages, options, fmt.Errorf("failed to read Codex CLI output: %w", err))
	}
	responseText := strings.TrimSpace(string(responseBytes))
	if responseText == "" {
		return m.fallbackFromCodexFailure(ctx, messages, options, fmt.Errorf("Codex CLI returned an empty response"))
	}

	return &llms.ContentResponse{
		Choices: []*llms.ContentChoice{{
			Content: responseText,
		}},
	}, nil
}

func (m *CodexCLIModel) buildExecArgs(model, effort, outputPath string) []string {
	if effort == "" {
		effort = m.effort
	}

	return []string{
		"exec",
		"--ephemeral",
		"--skip-git-repo-check",
		"--color", "never",
		"-m", model,
		"-c", fmt.Sprintf("model_reasoning_effort=%q", effort),
		"-s", "read-only",
		"-C", m.workDir,
		"-o", outputPath,
		"-",
	}
}

func normalizeCodexCLIError(err error) (error, bool) {
	if err == nil {
		return nil, false
	}

	message := strings.ToLower(err.Error())
	switch {
	case strings.Contains(message, "api.model.read") || strings.Contains(message, "missing scopes"):
		return fmt.Errorf("Codex CLI authentication failed: the configured OpenAI credentials are missing the api.model.read scope required to list models. Update the organization/project role or restricted API key scopes, then try again"), true
	case strings.Contains(message, "token_expired") || strings.Contains(message, "authentication token is expired"):
		return fmt.Errorf("Codex CLI authentication expired: run `codex login` again or refresh the configured OpenAI credentials"), true
	case strings.Contains(message, "401 unauthorized"):
		return fmt.Errorf("Codex CLI authentication failed: the configured credentials were rejected by the provider. Run `codex login` again or verify the configured OpenAI credentials"), true
	case strings.Contains(message, "403 forbidden"):
		return fmt.Errorf("Codex CLI access was forbidden by the provider. Check the configured account, organization/project role, and model access"), true
	default:
		return err, false
	}
}

type codexCLIAuthState struct {
	AuthMode string `json:"auth_mode"`
}

func detectCodexCLIAuthMode() string {
	homeDir, err := os.UserHomeDir()
	if err != nil {
		return ""
	}

	authPath := filepath.Join(homeDir, ".codex", "auth.json")
	payload, err := os.ReadFile(authPath)
	if err != nil {
		return ""
	}

	var state codexCLIAuthState
	if err := json.Unmarshal(payload, &state); err != nil {
		return ""
	}

	return strings.ToLower(strings.TrimSpace(state.AuthMode))
}

func buildCodexCommandEnv(baseEnv []string, authMode string) []string {
	if authMode != "chatgpt" {
		return append([]string(nil), baseEnv...)
	}

	filtered := make([]string, 0, len(baseEnv))
	for _, entry := range baseEnv {
		key, _, hasValue := strings.Cut(entry, "=")
		if !hasValue {
			filtered = append(filtered, entry)
			continue
		}

		switch strings.ToUpper(strings.TrimSpace(key)) {
		case "OPENAI_API_KEY", "OPENAI_BASE_URL", "OPENAI_MODEL", "OPENAI_ORG_ID", "OPENAI_ORGANIZATION", "OPENAI_PROJECT":
			continue
		default:
			filtered = append(filtered, entry)
		}
	}

	return filtered
}

func (m *CodexCLIModel) disabledFallbackReason() error {
	if m.fallback == nil {
		return nil
	}

	now := time.Now
	if m.now != nil {
		now = m.now
	}

	m.stateMu.RLock()
	defer m.stateMu.RUnlock()

	if m.disabledReason == nil || m.disabledUntil.IsZero() || !now().Before(m.disabledUntil) {
		return nil
	}
	return m.disabledReason
}

func (m *CodexCLIModel) disableFallbackUntil(reason error) {
	if m.fallback == nil || reason == nil {
		return
	}

	now := time.Now
	if m.now != nil {
		now = m.now
	}

	m.stateMu.Lock()
	m.disabledReason = reason
	m.disabledUntil = now().Add(codexAuthFailureCooldown)
	m.stateMu.Unlock()
}

func (m *CodexCLIModel) fallbackFromCodexFailure(
	ctx context.Context,
	messages []llms.MessageContent,
	options []llms.CallOption,
	codexErr error,
) (*llms.ContentResponse, error) {
	if m.fallback == nil || ctx.Err() != nil {
		return nil, codexErr
	}

	golog.Warnf("Codex CLI failed, falling back to local_http: %v", codexErr)
	response, err := m.fallback.GenerateContent(ctx, messages, options...)
	if err != nil {
		if localFallback, ok := m.fallback.(*LocalHTTPModel); ok {
			return nil, fmt.Errorf(
				"Codex CLI failed: %v; local_http fallback failed (LOCAL_LLM_BASE_URL=%s): %w",
				codexErr,
				localFallback.baseURL,
				err,
			)
		}
		return nil, fmt.Errorf("Codex CLI failed: %v; local_http fallback failed: %w", codexErr, err)
	}
	return response, nil
}

func runCodexCommand(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
	cmd := exec.CommandContext(ctx, executablePath, args...)
	if len(env) > 0 {
		cmd.Env = env
	}
	cmd.Stdin = strings.NewReader(stdin)
	var stdout bytes.Buffer
	var stderr bytes.Buffer
	cmd.Stdout = &stdout
	cmd.Stderr = &stderr
	err := cmd.Run()
	if err != nil {
		if ctxErr := ctx.Err(); ctxErr != nil {
			return stdout.String(), stderr.String(), ctxErr
		}
	}
	return stdout.String(), stderr.String(), err
}
