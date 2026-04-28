package backend

import (
	"context"
	"encoding/json"
	"fmt"
	"os/exec"
	"regexp"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/google/uuid"
	"github.com/kataras/golog"
	"github.com/tmc/langchaingo/llms"
	"github.com/tmc/langchaingo/prompts"
)

const (
	defaultSourceContextBudget = 100000
	pptHTMLHeadingBreakMarker  = "\uE000"
	pptHTMLMaxFontSizePx       = 128.0
	pptHTMLMaxFontSizeVw       = 8.0
)

var pptPlaceholderTokenPattern = regexp.MustCompile(`\[[^\]\n]{1,40}\]`)
var pptPlaceholderLetterPattern = regexp.MustCompile(`[A-Za-z가-힣]`)
var pptPlaceholderDigitPattern = regexp.MustCompile(`\d`)
var pptSlideHeaderPattern = regexp.MustCompile(`(?m)^(?:\s*#{1,6}\s*)?(?:Slide|슬라이드|第\d+장 슬라이드|##)\s*\d+[:\s]*.*$`)
var pptHTMLDocumentPattern = regexp.MustCompile(`(?is)<html\b[\s\S]*</html>`)
var pptHTMLSlidePattern = regexp.MustCompile(`(?is)<section\b[^>]*class\s*=\s*["'][^"']*\bslide\b[^"']*["'][^>]*>`)
var pptHTMLSlideSectionPattern = regexp.MustCompile(`(?is)<section\b[^>]*class\s*=\s*["'][^"']*\bslide\b[^"']*["'][^>]*>[\s\S]*?</section>`)
var pptHTMLStyleTagPattern = regexp.MustCompile(`(?is)<style\b[^>]*>[\s\S]*?</style>`)
var pptHTMLScriptTagPattern = regexp.MustCompile(`(?is)<script\b[\s\S]*?</script>`)
var pptHTMLImportantPattern = regexp.MustCompile(`(?i)\s*!important`)
var pptHTMLHeadingTagPattern = regexp.MustCompile(`(?is)<h([1-3])\b([^>]*)>[\s\S]*?</h[1-3]>`)
var pptHTMLBreakTagPattern = regexp.MustCompile(`(?i)<br\s*/?>`)
var pptHTMLBreakMarkerSpacingPattern = regexp.MustCompile(`\s*` + pptHTMLHeadingBreakMarker + `\s*`)
var pptHTMLHangulSoftBreakPattern = regexp.MustCompile(`([가-힣])` + pptHTMLHeadingBreakMarker + `([가-힣])`)
var pptHTMLDoubleClassAttrPattern = regexp.MustCompile(`(?is)\bclass\s*=\s*"([^"]*)"`)
var pptHTMLSingleClassAttrPattern = regexp.MustCompile(`(?is)\bclass\s*=\s*'([^']*)'`)
var pptHTMLFontSizePxPattern = regexp.MustCompile(`(?i)(font-size\s*:\s*)([0-9]+(?:\.[0-9]+)?)(px\b)`)
var pptHTMLFontSizeVwPattern = regexp.MustCompile(`(?i)(font-size\s*:\s*)([0-9]+(?:\.[0-9]+)?)(vw\b)`)
var pptHTMLFontSizeClampMaxPxPattern = regexp.MustCompile(`(?i)(font-size\s*:\s*clamp\([^;]*?,[^;]*?,\s*)([0-9]+(?:\.[0-9]+)?)(px\s*\))`)
var pptHTMLFontShorthandPxPattern = regexp.MustCompile(`(?i)(font\s*:\s*[^;{}]*?)([0-9]+(?:\.[0-9]+)?)(px(?:\s*/|\b))`)

type transformationValidationError struct {
	message string
}

func (e *transformationValidationError) Error() string {
	return e.message
}

// Agent handles AI operations for generating notes and chat responses
type Agent struct {
	vectorStore   *VectorStore
	llm           llms.Model
	cfg           Config
	imageProvider ImageProvider
	geminiText    *GeminiClient
	memoryManager *MemoryManager
}

// GetLLM returns the LLM model used by this agent
func (a *Agent) GetLLM() llms.Model {
	return a.llm
}

// SetMemoryManager sets the memory manager for this agent
func (a *Agent) SetMemoryManager(mm *MemoryManager) {
	a.memoryManager = mm
}

// NewAgent creates a new agent
func NewAgent(cfg Config, vectorStore *VectorStore) (*Agent, error) {
	llm, err := createLLM(cfg)
	if err != nil {
		return nil, fmt.Errorf("failed to create LLM: %w", err)
	}

	// Select image provider based on config. "none" keeps the app offline and
	// lets PPT/infographic flows fall back to HTML/text-only artifacts.
	var provider ImageProvider
	switch strings.ToLower(strings.TrimSpace(cfg.ImageProvider)) {
	case "", "none", "disabled", "off":
		provider = nil
	case "glm":
		if cfg.GLMAPIKey == "" {
			return nil, fmt.Errorf("glm_api_key is required when image_provider is 'glm'")
		}
		provider = NewGLMImageClient(cfg.GLMAPIKey)
	case "zimage":
		if cfg.ZImageAPIKey == "" {
			return nil, fmt.Errorf("zimage_api_key is required when image_provider is 'zimage'")
		}
		provider = NewZImageClient(cfg.ZImageAPIKey)
	case "gemini":
		provider = NewGeminiClient(cfg.GeminiImageKey(), cfg.GeminiBaseURL, llm)
	default:
		return nil, fmt.Errorf("unknown image provider: %s (supported: none, gemini, glm, zimage)", cfg.ImageProvider)
	}

	var geminiText *GeminiClient
	if geminiKey := cfg.GeminiTextKey(); geminiKey != "" {
		geminiText = NewGeminiClient(geminiKey, cfg.GeminiBaseURL, llm)
	}

	return &Agent{
		vectorStore:   vectorStore,
		llm:           llm,
		cfg:           cfg,
		imageProvider: provider,
		geminiText:    geminiText,
	}, nil
}

func (a *Agent) generateText(ctx context.Context, prompt string, options ...llms.CallOption) (string, error) {
	return llms.GenerateFromSinglePrompt(ctx, a.llm, prompt, options...)
}

func (a *Agent) generateTextWithModel(ctx context.Context, prompt, model string) (string, error) {
	if a.geminiText != nil {
		return a.geminiText.GenerateTextWithModel(ctx, prompt, model)
	}

	return a.generateText(ctx, prompt)
}

func truncateRunes(text string, limit int) (string, bool) {
	if limit <= 0 {
		return "", strings.TrimSpace(text) != ""
	}

	runes := []rune(text)
	if len(runes) <= limit {
		return text, false
	}

	return string(runes[:limit]), true
}

func (a *Agent) sourceContextBudget() int {
	limit := a.cfg.MaxContextLength
	if limit <= 0 {
		return defaultSourceContextBudget
	}
	return limit
}

func (a *Agent) buildSourceContext(sources []Source) string {
	var sourceContext strings.Builder
	totalBudget := a.sourceContextBudget()
	remaining := totalBudget

	for i, src := range sources {
		sourceContext.WriteString(fmt.Sprintf("\n## Source %d: %s\n", i+1, src.Name))

		content := strings.TrimSpace(src.Content)
		if content == "" {
			content = fmt.Sprintf("[Source content: %s, type: %s]", src.Name, src.Type)
		}

		truncatedContent, truncated := truncateRunes(content, remaining)
		if truncatedContent != "" {
			sourceContext.WriteString(truncatedContent)
			remaining -= utf8.RuneCountInString(truncatedContent)
		}
		if truncated {
			sourceContext.WriteString(fmt.Sprintf("\n... [Content truncated, total length: %d]", utf8.RuneCountInString(content)))
		}

		sourceContext.WriteString("\n")
		if remaining <= 0 {
			if i < len(sources)-1 {
				sourceContext.WriteString(fmt.Sprintf("\n... [Source context truncated after %d characters total]\n", totalBudget))
			}
			break
		}
	}

	return sourceContext.String()
}

func countPPTPlaceholderTokens(content string) int {
	matches := pptPlaceholderTokenPattern.FindAllString(content, -1)
	count := 0
	for _, match := range matches {
		inner := strings.TrimSpace(strings.TrimSuffix(strings.TrimPrefix(match, "["), "]"))
		if inner == "" {
			continue
		}
		if !pptPlaceholderLetterPattern.MatchString(inner) {
			continue
		}
		if pptPlaceholderDigitPattern.MatchString(inner) {
			continue
		}
		count++
	}
	return count
}

func validatePPTTransformationSources(sources []Source) error {
	var pendingSources []string
	var failedSources []string
	var emptySources []string
	var unreadableSources []string

	for _, src := range sources {
		status := strings.ToLower(strings.TrimSpace(src.Status))
		switch status {
		case "pending", "processing":
			pendingSources = append(pendingSources, src.Name)
		case "error":
			failedSources = append(failedSources, src.Name)
		}

		content := strings.TrimSpace(src.Content)
		if content == "" {
			if status == "" || status == "completed" {
				emptySources = append(emptySources, src.Name)
			}
			continue
		}

		if isUnreadableExtractedDocument(content) {
			unreadableSources = append(unreadableSources, src.Name)
		}
	}

	if len(pendingSources) == 0 && len(failedSources) == 0 && len(emptySources) == 0 && len(unreadableSources) == 0 {
		return nil
	}

	var reasons []string
	if len(pendingSources) > 0 {
		reasons = append(reasons, fmt.Sprintf("아직 처리 중인 자료: %s", strings.Join(pendingSources, ", ")))
	}
	if len(failedSources) > 0 {
		reasons = append(reasons, fmt.Sprintf("처리에 실패한 자료: %s", strings.Join(failedSources, ", ")))
	}
	if len(emptySources) > 0 {
		reasons = append(reasons, fmt.Sprintf("본문을 읽지 못한 자료: %s", strings.Join(emptySources, ", ")))
	}
	if len(unreadableSources) > 0 {
		reasons = append(reasons, fmt.Sprintf("텍스트 추출이 깨진 자료: %s", strings.Join(unreadableSources, ", ")))
	}

	return &transformationValidationError{
		message: fmt.Sprintf(
			"PPT를 생성할 수 없습니다. %s. 자료 처리를 완료하거나 OCR된 PDF/텍스트 자료로 다시 업로드한 뒤 재시도하세요.",
			strings.Join(reasons, " / "),
		),
	}
}

func validateGeneratedPPTContent(content string) error {
	trimmed := strings.TrimSpace(content)
	if len(trimmed) == 0 {
		return &transformationValidationError{message: "PPT 생성 결과가 비어 있어 저장하지 않았습니다"}
	}
	placeholderCount := countPPTPlaceholderTokens(trimmed)
	if placeholderCount >= 5 {
		return &transformationValidationError{
			message: fmt.Sprintf(
				"PPT 생성 결과에 플레이스홀더가 %d개 남아 있어 저장하지 않았습니다. 원본 자료 추출 품질을 확인한 뒤 다시 시도하세요.",
				placeholderCount,
			),
		}
	}
	if isGeneratedPPTHTMLContent(trimmed) {
		return nil
	}
	if !pptSlideHeaderPattern.MatchString(trimmed) {
		return &transformationValidationError{message: "PPT 생성 결과에 슬라이드 구조가 없어 저장하지 않았습니다"}
	}

	return nil
}

func isGeneratedPPTHTMLContent(content string) bool {
	trimmed := strings.TrimSpace(content)
	if trimmed == "" {
		return false
	}

	lower := strings.ToLower(trimmed)
	if strings.Contains(lower, "<script") {
		return false
	}
	if !pptHTMLDocumentPattern.MatchString(trimmed) {
		return false
	}
	return countPPTHTMLSlides(trimmed) > 0
}

func countPPTHTMLSlides(content string) int {
	matches := pptHTMLSlidePattern.FindAllStringIndex(content, -1)
	return len(matches)
}

func (a *Agent) chatCodexExecutionProfile(message string, historyCount, docsCount int) (codexExecutionProfile, bool) {
	if a.cfg.EffectiveLLMMode() != "codex_cli" || !a.cfg.CodexSimpleQAEnabled {
		return codexExecutionProfile{}, false
	}
	if strings.TrimSpace(a.cfg.CodexSimpleQAModel) == "" {
		return codexExecutionProfile{}, false
	}

	trimmed := strings.TrimSpace(message)
	if trimmed == "" {
		return codexExecutionProfile{}, false
	}
	if utf8.RuneCountInString(trimmed) > a.cfg.CodexSimpleQAMaxChars {
		return codexExecutionProfile{}, false
	}
	if historyCount > a.cfg.CodexSimpleQAMaxHistory {
		return codexExecutionProfile{}, false
	}
	if docsCount > a.cfg.CodexSimpleQAMaxDocs {
		return codexExecutionProfile{}, false
	}
	if strings.Count(trimmed, "\n") > 2 {
		return codexExecutionProfile{}, false
	}

	lowered := strings.ToLower(trimmed)
	complexityHints := []string{
		"step by step",
		"detailed",
		"deep dive",
		"analyze",
		"analysis",
		"architecture",
		"implement",
		"refactor",
		"상세",
		"자세",
		"깊게",
		"분석",
		"설계",
		"구현",
		"리팩터",
		"비교",
	}
	for _, hint := range complexityHints {
		if strings.Contains(lowered, hint) {
			return codexExecutionProfile{}, false
		}
	}

	return codexExecutionProfile{
		model:  a.cfg.CodexSimpleQAModel,
		effort: a.cfg.CodexSimpleQAReasoning,
	}, true
}

// GenerateTransformation generates a note based on transformation type
func (a *Agent) GenerateTransformation(ctx context.Context, req *TransformationRequest, sources []Source) (*TransformationResponse, error) {
	if req.Type == "ppt" {
		if err := validatePPTTransformationSources(sources); err != nil {
			return nil, err
		}
	}

	// Build prompt using f-string format (no Go template reserved names issue)
	promptTemplate := getTransformationPromptWithStyle(req.Type, req.Style)
	sourceContext := a.buildSourceContext(sources)

	prompt := prompts.NewPromptTemplate(
		promptTemplate,
		[]string{"sources", "type", "length", "format", "prompt"},
	)
	prompt.TemplateFormat = prompts.TemplateFormatFString

	promptValue, err := prompt.Format(map[string]any{
		"sources": sourceContext,
		"type":    req.Type,
		"length":  req.Length,
		"format":  req.Format,
		"prompt":  req.Prompt,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to format prompt: %w", err)
	}

	// Generate response
	var response string
	var genErr error

	if req.Type == "ppt" {
		ctx, cancel := context.WithTimeout(ctx, 600*time.Second)
		defer cancel()
		response, genErr = a.generateTextWithModel(ctx, promptValue, "gemini-3-flash-preview")
	} else if req.Type == "insight" {
		// For insight type: first generate a summary, then call DeepInsight
		ctx, cancel := context.WithTimeout(ctx, 300*time.Second)
		defer cancel()

		// Step 1: Generate summary
		summary, err := a.generateText(ctx, promptValue)
		if err != nil {
			return nil, fmt.Errorf("failed to generate summary: %w", err)
		}

		// Step 2: Call DeepInsight with the summary
		response, err = a.callDeepInsight(ctx, summary)
		if err != nil {
			return nil, fmt.Errorf("failed to generate deep insight: %w", err)
		}
	} else {
		ctx, cancel := context.WithTimeout(ctx, 300*time.Second)
		defer cancel()
		response, genErr = a.generateText(ctx, promptValue)
	}

	if genErr != nil {
		return nil, fmt.Errorf("failed to generate response: %w", genErr)
	}
	if req.Type == "ppt" {
		if err := validateGeneratedPPTContent(response); err != nil {
			repaired, repairErr := a.repairGeneratedPPTContent(ctx, req, sources, response, err)
			if repairErr != nil {
				golog.Warnf("failed to repair invalid PPT generation: original=%v repair=%v", err, repairErr)
				return nil, err
			}
			response = repaired
		}
	}

	// Build source summaries
	sourceSummaries := make([]SourceSummary, len(sources))
	for i, src := range sources {
		sourceSummaries[i] = SourceSummary{
			ID:   src.ID,
			Name: src.Name,
			Type: src.Type,
		}
	}

	return &TransformationResponse{
		Type:      req.Type,
		Content:   response,
		Sources:   sourceSummaries,
		CreatedAt: time.Now(),
		Metadata: map[string]interface{}{
			"length": req.Length,
			"format": req.Format,
		},
	}, nil
}

func (a *Agent) repairGeneratedPPTContent(ctx context.Context, req *TransformationRequest, sources []Source, invalidContent string, validationErr error) (string, error) {
	sourceContext := a.buildSourceContext(sources)
	length := strings.TrimSpace(req.Length)
	if length == "" {
		length = "medium"
	}
	style := getPPTTemplateStyle(req.Style)

	var prompt strings.Builder
	prompt.WriteString("아래 자료를 바탕으로 PPT용 HTML 슬라이드 덱을 다시 작성하세요.\n")
	prompt.WriteString("이전 생성 결과는 저장 형식 검증에 실패했습니다. 이번 응답은 반드시 완전한 단일 HTML 문서만 출력해야 합니다.\n\n")
	prompt.WriteString("검증 실패 사유:\n")
	prompt.WriteString(validationErr.Error())
	prompt.WriteString("\n\n")
	prompt.WriteString("필수 출력 규칙:\n")
	prompt.WriteString("- 반드시 한국어로 작성하세요.\n")
	prompt.WriteString("- markdown 코드 블록, 설명문, 제작 메모를 쓰지 마세요.\n")
	prompt.WriteString("- 응답은 반드시 <!doctype html>로 시작하고 </html>로 끝나야 합니다.\n")
	prompt.WriteString("- <main class=\"deck\"> 안에 <section class=\"slide ...\">를 4~10개 작성하세요.\n")
	prompt.WriteString("- 모든 CSS는 <style> 안에 넣고, 외부 리소스와 script 태그는 쓰지 마세요.\n")
	prompt.WriteString("- 화면에 보일 수 없는 내부 지시문, 프롬프트 설명, 서사 목표/핵심 내용/레이아웃 같은 제작 라벨을 쓰지 마세요.\n")
	prompt.WriteString("- 플레이스홀더 대괄호 표현을 쓰지 말고, 자료에서 읽은 실제 내용으로 채우세요.\n")
	prompt.WriteString("- `short`는 4~5장, `medium`은 6~8장, `long`은 8~10장으로 제한하세요.\n")
	prompt.WriteString("- 한 장에는 핵심 주장 1개와 보조 근거 2~4개만 넣으세요.\n\n")
	prompt.WriteString("선택된 템플릿:\n")
	prompt.WriteString(fmt.Sprintf("- 이름: %s\n", style.Name))
	prompt.WriteString(fmt.Sprintf("- 방향: %s\n", style.Aesthetic))
	prompt.WriteString(fmt.Sprintf("- 분량: %s\n\n", length))
	prompt.WriteString("출력 예시 형식:\n")
	prompt.WriteString("<!doctype html>\n<html lang=\"ko\">\n<head>\n<meta charset=\"utf-8\">\n<style>\n")
	prompt.WriteString("body{margin:0;background:#111}.deck{display:grid;gap:48px;padding:48px}.slide{width:min(1600px,100%);aspect-ratio:16/9;overflow:hidden}\n")
	prompt.WriteString("</style>\n</head>\n<body>\n<main class=\"deck\">\n<section class=\"slide cover\">...</section>\n<section class=\"slide end\">...</section>\n</main>\n</body>\n</html>\n\n")
	if trimmedInvalid := strings.TrimSpace(invalidContent); trimmedInvalid != "" {
		prompt.WriteString("이전 실패 응답은 참고만 하고, 형식은 반드시 새로 맞추세요:\n")
		prompt.WriteString(truncateForPrompt(trimmedInvalid, 4000))
		prompt.WriteString("\n\n")
	}
	prompt.WriteString("자료:\n")
	prompt.WriteString(sourceContext)

	repairCtx, cancel := context.WithTimeout(ctx, 240*time.Second)
	defer cancel()

	repaired, err := a.generateTextWithModel(repairCtx, prompt.String(), "gemini-3-flash-preview")
	if err != nil {
		return "", err
	}
	if err := validateGeneratedPPTContent(repaired); err != nil {
		return "", err
	}
	return repaired, nil
}

func truncateForPrompt(value string, maxRunes int) string {
	if maxRunes <= 0 {
		return ""
	}
	runes := []rune(value)
	if len(runes) <= maxRunes {
		return value
	}
	return string(runes[:maxRunes]) + "\n...(생략)"
}

// Chat performs a chat query with RAG
func (a *Agent) Chat(ctx context.Context, store *Store, notebookID, sessionID, message string, history []ChatMessage) (*ChatResponse, error) {
	// Generate a unique message ID for this response
	messageID := uuid.New().String()

	// Perform similarity search to find relevant sources
	docs, err := a.vectorStore.SimilaritySearch(ctx, notebookID, message, a.cfg.MaxSources)
	if err != nil {
		return nil, fmt.Errorf("failed to search documents: %w", err)
	}

	// Extract unique source IDs and names from documents
	sourceIDs := make([]string, 0)
	sourceIDMap := make(map[string]bool)
	sourceNameMap := make(map[string]string)
	for _, doc := range docs {
		if sourceID, ok := doc.Metadata["source_id"].(string); ok && sourceID != "" {
			if !sourceIDMap[sourceID] {
				sourceIDMap[sourceID] = true
				sourceIDs = append(sourceIDs, sourceID)
			}
		}
		// Also collect source names for backward compatibility with old documents
		if sourceName, ok := doc.Metadata["source_name"].(string); ok {
			sourceNameMap[sourceName] = sourceName
		}
		// For even older documents that use "source" key
		if sourceName, ok := doc.Metadata["source"].(string); ok {
			sourceNameMap[sourceName] = sourceName
		}
	}

	// Fetch full source objects from database
	sourcesMap := make(map[string]*Source)
	if len(sourceIDs) > 0 && store != nil {
		for _, sourceID := range sourceIDs {
			source, err := store.GetSource(ctx, sourceID)
			if err == nil && source != nil {
				sourcesMap[sourceID] = source
			} else if err != nil {
				golog.Warnf("[Agent.Chat] Failed to get source %s: %v", sourceID, err)
			}
		}
	}

	// Build context from retrieved documents
	var contextBuilder strings.Builder
	if len(docs) > 0 {
		contextBuilder.WriteString("자료에서 찾은 관련 정보:\n\n")
		for i, doc := range docs {
			contextBuilder.WriteString(fmt.Sprintf("[자료 %d] %s\n", i+1, doc.PageContent))
			// Use source_name from metadata for context display
			if sourceName, ok := doc.Metadata["source_name"].(string); ok {
				contextBuilder.WriteString(fmt.Sprintf("자료: %s\n\n", sourceName))
			} else if sourceName, ok := doc.Metadata["source"].(string); ok {
				contextBuilder.WriteString(fmt.Sprintf("자료: %s\n\n", sourceName))
			}
		}
	}

	// Build chat history (limit to configurable number of messages)
	maxHistory := a.cfg.MaxChatHistory
	if maxHistory <= 0 {
		maxHistory = 20
	}
	var historyBuilder strings.Builder
	for i, msg := range history {
		if i >= maxHistory {
			break
		}
		role := "사용자"
		if msg.Role == "assistant" {
			role = "도우미"
		}
		historyBuilder.WriteString(fmt.Sprintf("%s: %s\n", role, msg.Content))
	}

	// Get conversation summary if available (from session metadata via memory manager)
	var summary string
	if a.memoryManager != nil && sessionID != "" && store != nil {
		session, err := store.GetChatSession(ctx, sessionID)
		if err == nil && session.Metadata != nil {
			if s, ok := session.Metadata["summary"].(string); ok {
				summary = s
			}
		}
	}

	// Create RAG prompt using Go template format
	promptTemplate := prompts.NewPromptTemplate(
		translatePrompt(chatSystemPrompt()),
		[]string{"summary", "history", "context", "question"},
	)
	promptTemplate.TemplateFormat = prompts.TemplateFormatGoTemplate

	promptValue, err := promptTemplate.Format(map[string]any{
		"summary":  summary,
		"history":  historyBuilder.String(),
		"context":  contextBuilder.String(),
		"question": message,
	})
	if err != nil {
		return nil, fmt.Errorf("failed to format prompt: %w", err)
	}

	// Generate response
	responseCtx, cancel := context.WithTimeout(ctx, 300*time.Second)
	defer cancel()

	selectedProfile, useFastProfile := a.chatCodexExecutionProfile(message, len(history), len(docs))
	if useFastProfile {
		responseCtx = withCodexExecutionProfile(responseCtx, selectedProfile.model, selectedProfile.effort)
	}

	response, err := a.generateText(responseCtx, promptValue)
	if err != nil {
		return nil, fmt.Errorf("failed to generate response: %w", err)
	}

	// Build source summaries - prefer database sources, fall back to source names
	sourceSummaries := make([]SourceSummary, 0)
	seenSources := make(map[string]bool)

	// First add sources from database lookup
	for sourceID := range sourceIDMap {
		if source, exists := sourcesMap[sourceID]; exists && !seenSources[sourceID] {
			sourceSummaries = append(sourceSummaries, SourceSummary{
				ID:   source.ID,
				Name: source.Name,
				Type: source.Type,
			})
			seenSources[sourceID] = true
			seenSources[source.Name] = true
		}
	}

	// For backward compatibility, add any source names that weren't found in database
	for sourceName := range sourceNameMap {
		if !seenSources[sourceName] {
			sourceSummaries = append(sourceSummaries, SourceSummary{
				ID:   sourceName,
				Name: sourceName,
				Type: "file",
			})
			seenSources[sourceName] = true
		}
	}

	metadata := map[string]interface{}{
		"docs_retrieved": len(docs),
	}
	if useFastProfile {
		metadata["llm_profile"] = "codex_simple_qa"
		metadata["llm_model"] = selectedProfile.model
		metadata["llm_reasoning_effort"] = selectedProfile.effort
	}

	return &ChatResponse{
		Message:   response,
		Sources:   sourceSummaries,
		SessionID: notebookID,
		MessageID: messageID,
		Metadata:  metadata,
	}, nil
}

// Slide represents a parsed PPT slide
type Slide struct {
	Style   string
	Content string
}

// ParsePPTSlides parses the LLM output into individual slides
func (a *Agent) ParsePPTSlides(content string) []Slide {
	var slides []Slide

	// 1. Extract style instructions
	style := ""
	styleStart := strings.Index(content, "<STYLE_INSTRUCTIONS>")
	styleEnd := strings.Index(content, "</STYLE_INSTRUCTIONS>")
	if styleStart != -1 && styleEnd > styleStart {
		style = content[styleStart+20 : styleEnd]
	}

	// 2. Split by Slide markers.
	// "Slide X" 또는 "슬라이드 X" 형식과 선택적 Markdown 헤더를 찾는다.
	re := regexp.MustCompile(`(?m)^(?:\s*#{1,6}\s*)?(?:Slide|슬라이드|第\d+장 슬라이드|##)\s*\d+[:\s]*.*$`)
	indices := re.FindAllStringIndex(content, -1)

	if len(indices) > 0 {
		for i := 0; i < len(indices); i++ {
			start := indices[i][0]
			end := len(content)
			if i+1 < len(indices) {
				end = indices[i+1][0]
			}

			slideContent := content[start:end]
			// Validation: Must contain at least one of the section markers
			lower := strings.ToLower(slideContent)
			if strings.Contains(lower, "서사 목표") ||
				strings.Contains(lower, "narrative goal") ||
				strings.Contains(lower, "핵심 내용") {
				slides = append(slides, Slide{
					Style:   style,
					Content: slideContent,
				})
			}
		}
	}

	// 3. 그래도 없으면 필수 구분자인 // NARRATIVE GOAL / // 서사 목표 기준으로 분리한다.
	if len(slides) == 0 {
		// Use a more specific marker for splitting if Slide headers are missing
		marker := "// 서사 목표"
		if !strings.Contains(content, marker) {
			marker = "// NARRATIVE GOAL"
		}

		if strings.Contains(content, marker) {
			parts := strings.Split(content, marker)
			for i := 1; i < len(parts); i++ {
				slides = append(slides, Slide{
					Style:   style,
					Content: marker + parts[i],
				})
			}
		}
	}

	// Final fallback for completely unstructured content
	if len(slides) == 0 {
		slides = append(slides, Slide{Style: style, Content: content})
	}

	return slides
}

// GeneratePodcastScript generates a podcast script from sources
func (a *Agent) GeneratePodcastScript(ctx context.Context, sources []Source, voice string) (string, error) {
	req := &TransformationRequest{
		Type:   "podcast",
		Length: "medium",
		Format: "markdown",
	}

	resp, err := a.GenerateTransformation(ctx, req, sources)
	if err != nil {
		return "", err
	}

	return resp.Content, nil
}

// GenerateOutline generates an outline from sources
func (a *Agent) GenerateOutline(ctx context.Context, sources []Source) (string, error) {
	req := &TransformationRequest{
		Type:   "outline",
		Length: "detailed",
		Format: "markdown",
	}

	resp, err := a.GenerateTransformation(ctx, req, sources)
	if err != nil {
		return "", err
	}

	return resp.Content, nil
}

// GenerateFAQ generates an FAQ from sources
func (a *Agent) GenerateFAQ(ctx context.Context, sources []Source) (string, error) {
	req := &TransformationRequest{
		Type:   "faq",
		Length: "comprehensive",
		Format: "markdown",
	}

	resp, err := a.GenerateTransformation(ctx, req, sources)
	if err != nil {
		return "", err
	}

	return resp.Content, nil
}

// GenerateStudyGuide generates a study guide from sources
func (a *Agent) GenerateStudyGuide(ctx context.Context, sources []Source) (string, error) {
	req := &TransformationRequest{
		Type:   "study_guide",
		Length: "comprehensive",
		Format: "markdown",
	}

	resp, err := a.GenerateTransformation(ctx, req, sources)
	if err != nil {
		return "", err
	}

	return resp.Content, nil
}

// GenerateSummary generates a summary from sources
func (a *Agent) GenerateSummary(ctx context.Context, sources []Source, length string) (string, error) {
	req := &TransformationRequest{
		Type:   "summary",
		Length: length,
		Format: "markdown",
	}

	resp, err := a.GenerateTransformation(ctx, req, sources)
	if err != nil {
		return "", err
	}

	return resp.Content, nil
}

// GenerateNotebookOverview generates a summary and 3 deep questions from all sources
func (a *Agent) GenerateNotebookOverview(ctx context.Context, sources []Source) (*NotebookOverviewResponse, error) {
	golog.Infof("[GenerateNotebookOverview] Start - sourceCount: %d", len(sources))

	// Build prompt
	promptTemplate := prompts.NewPromptTemplate(
		translatePrompt(notebookOverviewPrompt()),
		[]string{"sources"},
	)
	promptTemplate.TemplateFormat = prompts.TemplateFormatGoTemplate

	promptValue, err := promptTemplate.Format(map[string]any{
		"sources": a.buildSourceContext(sources),
	})
	if err != nil {
		return nil, fmt.Errorf("failed to format prompt: %w", err)
	}

	// Generate response
	responseCtx, cancel := context.WithTimeout(ctx, 300*time.Second)
	defer cancel()

	response, err := a.generateText(responseCtx, promptValue)
	if err != nil {
		golog.Errorf("[GenerateNotebookOverview] Failed - error: %v", err)
		return nil, fmt.Errorf("failed to generate overview: %w", err)
	}

	// Clean response: remove markdown code blocks if present
	cleanedResponse := response
	if strings.Contains(cleanedResponse, "```") {
		// Find content between code blocks
		codeBlockStart := strings.Index(cleanedResponse, "```")
		if codeBlockStart != -1 {
			// Skip the ``` and any language identifier
			afterStart := cleanedResponse[codeBlockStart+3:]
			lineEnd := strings.Index(afterStart, "\n")
			if lineEnd != -1 {
				cleanedResponse = afterStart[lineEnd+1:]
			}
			// Find the closing ```
			codeBlockEnd := strings.LastIndex(cleanedResponse, "```")
			if codeBlockEnd != -1 {
				cleanedResponse = strings.TrimSpace(cleanedResponse[:codeBlockEnd])
			}
		}
	}

	// Parse JSON response
	var result NotebookOverviewResponse
	if err := json.Unmarshal([]byte(cleanedResponse), &result); err != nil {
		golog.Errorf("[GenerateNotebookOverview] Failed to parse JSON: %v, cleaned response: %s", err, cleanedResponse)
		return nil, fmt.Errorf("failed to parse overview response: %w", err)
	}

	golog.Infof("[GenerateNotebookOverview] Success - summaryLength: %d, questionCount: %d",
		len(result.Summary), len(result.Questions))
	return &result, nil
}

// callDeepInsight executes the DeepInsight CLI tool and returns the generated report
func (a *Agent) callDeepInsight(ctx context.Context, summary string) (string, error) {
	// Create a temporary file for the report output
	tmpFile := "./tmp/deepinsight_report_" + fmt.Sprintf("%d", time.Now().Unix()) + ".md"

	// Execute DeepInsight command
	// DeepInsight -o report.md "summary text"
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Minute)
	defer cancel()
	output, err := execCommandContext(ctx, "./DeepInsight", "-o", tmpFile, escapeShellArg(summary))
	if err != nil {
		golog.Infof("failed to exec DeepInsight: err=%v, output=%s", err, output)
		return "", fmt.Errorf("DeepInsight command failed: %w, output: %s", err, output)
	}

	// Read the generated report
	reportContent, err := execCommandContext(ctx, "/bin/cat", tmpFile)
	if err != nil {
		golog.Infof("failed to read DeepInsight report: err=%v, output=%s", err, output)
		return "", fmt.Errorf("failed to read DeepInsight report: %w", err)
	}

	// Clean up temp file
	_, _ = execCommandContext(context.Background(), "/bin/rm", "-f", tmpFile)

	return reportContent, nil
}

// escapeShellArg escapes a shell argument to prevent injection
func escapeShellArg(arg string) string {
	return "'" + strings.ReplaceAll(arg, "'", "'\"'\"'") + "'"
}

// execCommandContext is a helper to execute commands with context
func execCommandContext(ctx context.Context, name string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, name, args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return string(output), err
	}
	return string(output), nil
}
