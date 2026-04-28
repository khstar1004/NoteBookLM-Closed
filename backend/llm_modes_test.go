package backend

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"
	"unicode/utf8"

	"github.com/tmc/langchaingo/llms"
)

func TestLocalHTTPModelGenerateContent(t *testing.T) {
	var captured struct {
		Model     string `json:"model"`
		MaxTokens int    `json:"max_tokens"`
		Messages  []struct {
			Role    string `json:"role"`
			Content string `json:"content"`
		} `json:"messages"`
		HasAuthHeader bool `json:"-"`
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/v1/chat/completions" {
			t.Fatalf("request path = %q, want %q", r.URL.Path, "/v1/chat/completions")
		}
		captured.HasAuthHeader = r.Header.Get("Authorization") != ""
		if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
			t.Fatalf("Decode() error = %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"요약 응답"},"finish_reason":"stop"}]}`))
	}))
	defer server.Close()

	model, err := NewLocalHTTPModel(Config{
		LocalLLMBaseURL:        server.URL + "/v1",
		LocalLLMModel:          "gpt-oss-20b",
		LocalLLMTimeoutSeconds: 30,
	})
	if err != nil {
		t.Fatalf("NewLocalHTTPModel() error = %v", err)
	}

	resp, err := model.GenerateContent(
		context.Background(),
		[]llms.MessageContent{
			llms.TextParts(llms.ChatMessageTypeSystem, "You are concise."),
			llms.TextParts(llms.ChatMessageTypeHuman, "한국어로 짧게 답해."),
		},
		llms.WithMaxTokens(512),
	)
	if err != nil {
		t.Fatalf("GenerateContent() error = %v", err)
	}

	if len(resp.Choices) != 1 || resp.Choices[0].Content != "요약 응답" {
		t.Fatalf("response = %#v, want one choice with content %q", resp, "요약 응답")
	}
	if captured.Model != "gpt-oss-20b" {
		t.Fatalf("request model = %q, want %q", captured.Model, "gpt-oss-20b")
	}
	if captured.MaxTokens != 512 {
		t.Fatalf("request max_tokens = %d, want %d", captured.MaxTokens, 512)
	}
	if len(captured.Messages) != 2 {
		t.Fatalf("request messages len = %d, want 2", len(captured.Messages))
	}
	if captured.Messages[0].Role != "system" || captured.Messages[1].Role != "user" {
		t.Fatalf("request roles = %#v, want system/user", captured.Messages)
	}
	if captured.HasAuthHeader {
		t.Fatal("Authorization header was set unexpectedly")
	}
}

func TestOllamaHTTPModelDisablesThinkingAndSetsNumPredict(t *testing.T) {
	var captured struct {
		Model    string `json:"model"`
		Think    *bool  `json:"think"`
		Messages []struct {
			Role    string   `json:"role"`
			Content string   `json:"content"`
			Images  []string `json:"images"`
		} `json:"messages"`
		Options struct {
			NumPredict int `json:"num_predict"`
		} `json:"options"`
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != "/api/chat" {
			t.Fatalf("request path = %q, want %q", r.URL.Path, "/api/chat")
		}
		if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
			t.Fatalf("Decode() error = %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"message":{"role":"assistant","content":"OK"},"done":true,"done_reason":"stop"}`))
	}))
	defer server.Close()

	model, err := NewOllamaHTTPModel(Config{
		OllamaBaseURL:    server.URL,
		OllamaModel:      "qwen3.5:9b",
		OllamaThink:      false,
		OllamaNumPredict: 8192,
	})
	if err != nil {
		t.Fatalf("NewOllamaHTTPModel() error = %v", err)
	}

	resp, err := model.GenerateContent(
		context.Background(),
		[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "Respond exactly with: OK")},
	)
	if err != nil {
		t.Fatalf("GenerateContent() error = %v", err)
	}

	if len(resp.Choices) != 1 || resp.Choices[0].Content != "OK" {
		t.Fatalf("response = %#v, want OK", resp)
	}
	if captured.Model != "qwen3.5:9b" {
		t.Fatalf("request model = %q, want %q", captured.Model, "qwen3.5:9b")
	}
	if captured.Think == nil || *captured.Think {
		t.Fatalf("request think = %v, want explicit false", captured.Think)
	}
	if captured.Options.NumPredict != 8192 {
		t.Fatalf("request num_predict = %d, want 8192", captured.Options.NumPredict)
	}
	if len(captured.Messages) != 1 || captured.Messages[0].Role != "user" {
		t.Fatalf("request messages = %#v, want one user message", captured.Messages)
	}
}

func TestOllamaHTTPModelSendsImageParts(t *testing.T) {
	var captured struct {
		Messages []struct {
			Role    string   `json:"role"`
			Content string   `json:"content"`
			Images  []string `json:"images"`
		} `json:"messages"`
	}

	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := json.NewDecoder(r.Body).Decode(&captured); err != nil {
			t.Fatalf("Decode() error = %v", err)
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"message":{"role":"assistant","content":"OK"},"done":true}`))
	}))
	defer server.Close()

	model, err := NewOllamaHTTPModel(Config{
		OllamaBaseURL: server.URL,
		OllamaModel:   "qwen3.5:9b",
	})
	if err != nil {
		t.Fatalf("NewOllamaHTTPModel() error = %v", err)
	}

	_, err = model.GenerateContent(context.Background(), []llms.MessageContent{{
		Role: llms.ChatMessageTypeHuman,
		Parts: []llms.ContentPart{
			llms.TextContent{Text: "이 슬라이드를 평가해"},
			llms.BinaryContent{MIMEType: "image/png", Data: []byte{1, 2, 3, 4}},
		},
	}})
	if err != nil {
		t.Fatalf("GenerateContent() error = %v", err)
	}

	if len(captured.Messages) != 1 {
		t.Fatalf("messages = %#v, want one message", captured.Messages)
	}
	if captured.Messages[0].Content != "이 슬라이드를 평가해" {
		t.Fatalf("content = %q", captured.Messages[0].Content)
	}
	if len(captured.Messages[0].Images) != 1 || captured.Messages[0].Images[0] != "AQIDBA==" {
		t.Fatalf("images = %#v, want base64 image payload", captured.Messages[0].Images)
	}
}

func TestWithConfiguredTimeoutPreservesExistingDeadline(t *testing.T) {
	parentCtx, cancel := context.WithTimeout(context.Background(), time.Minute)
	defer cancel()

	deadlineBefore, ok := parentCtx.Deadline()
	if !ok {
		t.Fatal("parent context deadline missing")
	}

	ctx, derivedCancel := withConfiguredTimeout(parentCtx, time.Second)
	defer derivedCancel()

	deadlineAfter, ok := ctx.Deadline()
	if !ok {
		t.Fatal("derived context deadline missing")
	}
	if !deadlineAfter.Equal(deadlineBefore) {
		t.Fatalf("deadline = %v, want %v", deadlineAfter, deadlineBefore)
	}
}

func TestCodexCLIModelBuildExecArgs(t *testing.T) {
	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        `C:\isolated`,
	}

	args := model.buildExecArgs("gpt-5.4-mini", "xhigh", `C:\tmp\last.txt`)
	got := strings.Join(args, " ")

	for _, want := range []string{
		"exec",
		"--ephemeral",
		"--skip-git-repo-check",
		"--color never",
		"-m gpt-5.4-mini",
		`-c model_reasoning_effort="xhigh"`,
		"-s read-only",
		`-C C:\isolated`,
		`-o C:\tmp\last.txt`,
		"-",
	} {
		if !strings.Contains(got, want) {
			t.Fatalf("command args = %q, want substring %q", got, want)
		}
	}
}

func TestCodexCLIModelUsesContextExecutionProfile(t *testing.T) {
	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        t.TempDir(),
		runCommand: func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
			outputPath := ""
			for i := 0; i < len(args)-1; i++ {
				if args[i] == "-o" {
					outputPath = args[i+1]
					break
				}
			}
			if outputPath == "" {
				t.Fatalf("missing -o output argument in %v", args)
			}
			if err := os.WriteFile(outputPath, []byte("fast path response"), 0644); err != nil {
				t.Fatalf("WriteFile() error = %v", err)
			}

			got := strings.Join(args, " ")
			for _, want := range []string{
				"-m gpt-5.3-codex-spark",
				`-c model_reasoning_effort="low"`,
			} {
				if !strings.Contains(got, want) {
					t.Fatalf("command args = %q, want substring %q", got, want)
				}
			}

			return "", "", nil
		},
	}

	ctx := withCodexExecutionProfile(context.Background(), "gpt-5.3-codex-spark", "low")
	resp, err := model.GenerateContent(
		ctx,
		[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "짧은 질문")},
	)
	if err != nil {
		t.Fatalf("GenerateContent() error = %v", err)
	}
	if len(resp.Choices) != 1 || resp.Choices[0].Content != "fast path response" {
		t.Fatalf("response = %#v, want fast path response", resp)
	}
}

func TestBuildCodexTranscriptIncludesRoles(t *testing.T) {
	transcript := buildCodexTranscript([]llms.MessageContent{
		llms.TextParts(llms.ChatMessageTypeSystem, "규칙"),
		llms.TextParts(llms.ChatMessageTypeHuman, "질문"),
		llms.TextParts(llms.ChatMessageTypeAI, "이전 답변"),
	})

	for _, want := range []string{"[SYSTEM]", "[USER]", "[ASSISTANT]", "Do not run commands."} {
		if !strings.Contains(transcript, want) {
			t.Fatalf("transcript = %q, want substring %q", transcript, want)
		}
	}
}

func TestBuildCodexTranscriptSanitizesInvalidUTF8(t *testing.T) {
	invalid := string([]byte{'o', 'k', 0xff, 'x'})

	transcript := buildCodexTranscript([]llms.MessageContent{
		llms.TextParts(llms.ChatMessageTypeHuman, invalid),
	})

	if !strings.Contains(transcript, "ok�x") {
		t.Fatalf("transcript = %q, want sanitized replacement sequence", transcript)
	}
	if !utf8.ValidString(transcript) {
		t.Fatalf("transcript is not valid UTF-8: %q", transcript)
	}
}

func TestCodexCLIModelFallsBackToLocalHTTPOnCommandError(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"fallback response"},"finish_reason":"stop"}]}`))
	}))
	defer server.Close()

	fallback, err := NewLocalHTTPModel(Config{
		LocalLLMBaseURL:        server.URL + "/v1",
		LocalLLMModel:          "gpt-oss-20b",
		LocalLLMTimeoutSeconds: 30,
	})
	if err != nil {
		t.Fatalf("NewLocalHTTPModel() error = %v", err)
	}

	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        t.TempDir(),
		fallback:       fallback,
		runCommand: func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
			return "", "simulated codex failure", errors.New("exit status 1")
		},
	}

	resp, err := model.GenerateContent(
		context.Background(),
		[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "질문")},
	)
	if err != nil {
		t.Fatalf("GenerateContent() error = %v, want fallback success", err)
	}
	if len(resp.Choices) != 1 || resp.Choices[0].Content != "fallback response" {
		t.Fatalf("response = %#v, want fallback response", resp)
	}
}

func TestCodexCLIModelDoesNotFallbackOnTimeout(t *testing.T) {
	serverHit := false
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		serverHit = true
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"fallback response"},"finish_reason":"stop"}]}`))
	}))
	defer server.Close()

	fallback, err := NewLocalHTTPModel(Config{
		LocalLLMBaseURL:        server.URL + "/v1",
		LocalLLMModel:          "gpt-oss-20b",
		LocalLLMTimeoutSeconds: 30,
	})
	if err != nil {
		t.Fatalf("NewLocalHTTPModel() error = %v", err)
	}

	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        t.TempDir(),
		fallback:       fallback,
		runCommand: func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
			return "", "timed out", context.DeadlineExceeded
		},
	}

	_, err = model.GenerateContent(
		context.Background(),
		[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "질문")},
	)
	if err == nil {
		t.Fatal("GenerateContent() error = nil, want timeout")
	}
	if !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("error = %v, want context deadline exceeded", err)
	}
	if serverHit {
		t.Fatal("fallback server was called on timeout, want timeout to return immediately")
	}
}

func TestCodexCLIModelReturnsErrorWithoutFallback(t *testing.T) {
	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        t.TempDir(),
		runCommand: func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
			return "", `unexpected status 403 Forbidden: {"error":"Missing scopes: api.model.read"}`, errors.New("exit status 1")
		},
	}

	_, err := model.GenerateContent(
		context.Background(),
		[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "질문")},
	)
	if err == nil {
		t.Fatal("GenerateContent() error = nil, want codex failure")
	}
	if !strings.Contains(err.Error(), "api.model.read") {
		t.Fatalf("error = %q, want guidance about missing api.model.read scope", err)
	}
}

func TestCodexCLIModelSkipsCodexAfterFatalAuthFailure(t *testing.T) {
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"choices":[{"message":{"content":"fallback response"},"finish_reason":"stop"}]}`))
	}))
	defer server.Close()

	fallback, err := NewLocalHTTPModel(Config{
		LocalLLMBaseURL:        server.URL + "/v1",
		LocalLLMModel:          "gpt-oss-20b",
		LocalLLMTimeoutSeconds: 30,
	})
	if err != nil {
		t.Fatalf("NewLocalHTTPModel() error = %v", err)
	}

	now := time.Now()
	runCount := 0
	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        t.TempDir(),
		fallback:       fallback,
		now:            func() time.Time { return now },
		runCommand: func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
			runCount++
			return "", `unexpected status 403 Forbidden: {"error":"Missing scopes: api.model.read"}`, errors.New("exit status 1")
		},
	}

	for i := 0; i < 2; i++ {
		resp, err := model.GenerateContent(
			context.Background(),
			[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "질문")},
		)
		if err != nil {
			t.Fatalf("GenerateContent() error = %v, want fallback success", err)
		}
		if len(resp.Choices) != 1 || resp.Choices[0].Content != "fallback response" {
			t.Fatalf("response = %#v, want fallback response", resp)
		}
	}

	if runCount != 1 {
		t.Fatalf("runCommand() count = %d, want 1 after fallback cooldown is set", runCount)
	}
}

func TestRunCodexCommandCapturesStdoutAndStderr(t *testing.T) {
	script, err := os.CreateTemp(t.TempDir(), "codex-runner-*.cmd")
	if err != nil {
		t.Fatalf("CreateTemp() error = %v", err)
	}
	scriptPath := script.Name()
	if err := script.Close(); err != nil {
		t.Fatalf("Close() error = %v", err)
	}
	if err := os.WriteFile(scriptPath, []byte("@echo hello\r\n@echo problem 1>&2\r\n"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	stdout, stderr, err := runCodexCommand(context.Background(), "cmd.exe", []string{"/c", scriptPath}, "ignored", nil)
	if err != nil {
		t.Fatalf("runCodexCommand() error = %v", err)
	}
	if !strings.Contains(stdout, "hello") {
		t.Fatalf("stdout = %q, want hello", stdout)
	}
	if !strings.Contains(stderr, "problem") {
		t.Fatalf("stderr = %q, want problem", stderr)
	}
}

func TestBuildCodexCommandEnvStripsOpenAIEnvForChatGPTAuth(t *testing.T) {
	baseEnv := []string{
		"PATH=C:\\Windows\\System32",
		"OPENAI_API_KEY=sk-test",
		"OPENAI_BASE_URL=https://api.openai.com/v1",
		"OPENAI_MODEL=gpt-4o-mini",
		"OPENAI_PROJECT=proj_123",
	}

	env := buildCodexCommandEnv(baseEnv, "chatgpt")
	joined := strings.Join(env, "\n")

	for _, forbidden := range []string{"OPENAI_API_KEY=", "OPENAI_BASE_URL=", "OPENAI_MODEL=", "OPENAI_PROJECT="} {
		if strings.Contains(joined, forbidden) {
			t.Fatalf("env = %q, want %q to be removed", joined, forbidden)
		}
	}
	if !strings.Contains(joined, "PATH=C:\\Windows\\System32") {
		t.Fatalf("env = %q, want unrelated entries to remain", joined)
	}
}

func TestBuildCodexCommandEnvKeepsOpenAIEnvOutsideChatGPTAuth(t *testing.T) {
	baseEnv := []string{
		"OPENAI_API_KEY=sk-test",
		"OPENAI_BASE_URL=https://api.openai.com/v1",
	}

	env := buildCodexCommandEnv(baseEnv, "api_key")
	joined := strings.Join(env, "\n")

	if !strings.Contains(joined, "OPENAI_API_KEY=sk-test") {
		t.Fatalf("env = %q, want OPENAI_API_KEY to remain", joined)
	}
	if !strings.Contains(joined, "OPENAI_BASE_URL=https://api.openai.com/v1") {
		t.Fatalf("env = %q, want OPENAI_BASE_URL to remain", joined)
	}
}

func TestCodexCLIModelIncludesFallbackBaseURLInError(t *testing.T) {
	fallback, err := NewLocalHTTPModel(Config{
		LocalLLMBaseURL:        "http://127.0.0.1:8001/v1",
		LocalLLMModel:          "gpt-oss-20b",
		LocalLLMTimeoutSeconds: 1,
	})
	if err != nil {
		t.Fatalf("NewLocalHTTPModel() error = %v", err)
	}

	model := &CodexCLIModel{
		executablePath: "codex.exe",
		model:          "gpt-5.2",
		effort:         "xhigh",
		workDir:        t.TempDir(),
		fallback:       fallback,
		runCommand: func(ctx context.Context, executablePath string, args []string, stdin string, env []string) (string, string, error) {
			return "", `unexpected status 403 Forbidden: {"error":"Missing scopes: api.model.read"}`, errors.New("exit status 1")
		},
	}

	_, err = model.GenerateContent(
		context.Background(),
		[]llms.MessageContent{llms.TextParts(llms.ChatMessageTypeHuman, "질문")},
	)
	if err == nil {
		t.Fatal("GenerateContent() error = nil, want combined codex/local_http failure")
	}
	if !strings.Contains(err.Error(), "LOCAL_LLM_BASE_URL=http://127.0.0.1:8001/v1") {
		t.Fatalf("error = %q, want fallback base URL in message", err)
	}
}
