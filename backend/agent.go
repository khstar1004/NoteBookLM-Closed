package backend

import (
	"context"
	"encoding/base64"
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
	pptHTMLMaxFontSizePx       = 132.0
	pptHTMLMaxFontSizeVw       = 8.5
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
var pptHTMLGoFmtDiagnosticPattern = regexp.MustCompile(`%!\w\([^)]+\)`)
var pptHTMLRiskyNegativePositionPattern = regexp.MustCompile(`(?i)(?:top|left|right|bottom|margin-top|margin-left)\s*:\s*-\d`)
var pptHTMLRiskyTransformPattern = regexp.MustCompile(`(?i)transform\s*:\s*[^;{}]*translate[XY]?\([^)]*-\d`)
var pptHTMLRiskyAbsoluteTextRulePattern = regexp.MustCompile(`(?is)(?:h[1-3]|title|headline|heading|main-title|hero-title|cover-title|display-title|lead|copy|body|content|caption|card|panel)[^{]{0,120}\{[^}]*position\s*:\s*(?:absolute|fixed)`)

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

func decodeImageDataURL(dataURL string) (string, []byte, error) {
	trimmed := strings.TrimSpace(dataURL)
	comma := strings.Index(trimmed, ",")
	if comma < 0 {
		return "", nil, fmt.Errorf("image data URL is missing base64 payload")
	}
	header := strings.ToLower(strings.TrimSpace(trimmed[:comma]))
	if !strings.HasPrefix(header, "data:image/") || !strings.Contains(header, ";base64") {
		return "", nil, fmt.Errorf("image data URL must be base64 encoded image data")
	}
	mimeType := strings.TrimPrefix(strings.Split(header, ";")[0], "data:")
	payload := strings.TrimSpace(trimmed[comma+1:])
	data, err := base64.StdEncoding.DecodeString(payload)
	if err != nil {
		return "", nil, fmt.Errorf("invalid image data URL payload: %w", err)
	}
	if len(data) == 0 {
		return "", nil, fmt.Errorf("image data URL payload is empty")
	}
	return mimeType, data, nil
}

func (a *Agent) generateTextWithImage(ctx context.Context, prompt, imageDataURL string) (string, error) {
	if a == nil || a.llm == nil {
		return "", fmt.Errorf("LLM is not configured")
	}
	mimeType, data, err := decodeImageDataURL(imageDataURL)
	if err != nil {
		return "", err
	}

	response, err := a.llm.GenerateContent(ctx, []llms.MessageContent{{
		Role: llms.ChatMessageTypeHuman,
		Parts: []llms.ContentPart{
			llms.TextContent{Text: prompt},
			llms.BinaryContent{MIMEType: mimeType, Data: data},
		},
	}}, llms.WithMaxTokens(1600))
	if err != nil {
		return "", err
	}
	if response == nil || len(response.Choices) == 0 {
		return "", fmt.Errorf("VLM returned no response")
	}
	return strings.TrimSpace(response.Choices[0].Content), nil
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
	if pptHTMLGoFmtDiagnosticPattern.MatchString(trimmed) || strings.Contains(trimmed, "BADINDEX") {
		return &transformationValidationError{message: "PPT 생성 결과에 포맷 오류 문자열이 남아 있어 저장하지 않았습니다"}
	}
	if isGeneratedPPTHTMLContent(trimmed) {
		return nil
	}
	if !pptSlideHeaderPattern.MatchString(trimmed) {
		return &transformationValidationError{message: "PPT 생성 결과에 슬라이드 구조가 없어 저장하지 않았습니다"}
	}

	return nil
}

type hwpDocumentReview struct {
	Score         int
	NeedsRevision bool
	Issues        []string
}

func (r hwpDocumentReview) issueBlock() string {
	if len(r.Issues) == 0 {
		return "- 명시적인 문제 없음\n"
	}
	var builder strings.Builder
	for _, issue := range r.Issues {
		builder.WriteString("- ")
		builder.WriteString(issue)
		builder.WriteString("\n")
	}
	return builder.String()
}

var hwpInternalInstructionLeakPattern = regexp.MustCompile("(?i)(사용자\\s*가이드\\s*:|결과\\s*형식\\s*지침\\s*:|작성\\s*기준\\s*:|작성\\s*전\\s*내부\\s*점검|최종\\s*자체\\s*점검|```|<html\\b|</?[a-z][^>]*>)")
var hwpTextTableSpacingPattern = regexp.MustCompile(`\S+\s{2,}\S+\s{2,}\S+`)
var hwpOfficialSectionPattern = regexp.MustCompile(`(?m)^\s*(?:[0-9]{1,2}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+|[IVX]+)\.\s*\S+`)
var hwpOfficialBulletPattern = regexp.MustCompile(`(?m)^\s*(?:□|○|※|[-ㆍ·*])\s*\S+|^\s*[가-힣]\.\s*\S+`)
var hwpDecorativeSeparatorPattern = regexp.MustCompile(`(?m)^\s*(?:[-━─=＿_]{6,})\s*$`)
var hwpMarkdownHeadingPattern = regexp.MustCompile(`(?m)^\s{0,3}#{1,6}\s+`)
var hwpMarkdownEmphasisPattern = regexp.MustCompile(`\*\*[^*\n]+\*\*|__[^_\n]+__`)

func textContainsAny(value string, needles ...string) bool {
	value = strings.ToLower(strings.TrimSpace(value))
	for _, needle := range needles {
		if strings.Contains(value, strings.ToLower(needle)) {
			return true
		}
	}
	return false
}

func hwpDocumentHasTextTable(content string) bool {
	lines := strings.Split(content, "\n")
	tableLikeLines := 0
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if strings.Count(line, "|") >= 2 || strings.Count(line, "\t") >= 2 {
			tableLikeLines++
			continue
		}
		if hwpTextTableSpacingPattern.MatchString(line) {
			tableLikeLines++
		}
	}
	return tableLikeLines >= 2
}

func hwpDocumentHasOfficialTitleBlock(content string) bool {
	lines := strings.Split(content, "\n")
	checked := 0
	for _, line := range lines {
		line = strings.TrimSpace(line)
		if line == "" {
			continue
		}
		if hwpDecorativeSeparatorPattern.MatchString(line) {
			return true
		}
		if checked == 0 {
			runeCount := utf8.RuneCountInString(line)
			if runeCount >= 6 && runeCount <= 90 && !hwpOfficialSectionPattern.MatchString(line) && !hwpOfficialBulletPattern.MatchString(line) {
				return true
			}
		}
		checked++
		if checked >= 8 {
			break
		}
	}
	return false
}

func hwpDocumentHasOfficialSectionStructure(content string) bool {
	matches := hwpOfficialSectionPattern.FindAllString(content, -1)
	return len(matches) >= 3
}

func hwpDocumentHasOfficialBullets(content string) bool {
	matches := hwpOfficialBulletPattern.FindAllString(content, -1)
	return len(matches) >= 3
}

func hwpDocumentWantsMilitaryTemplate(guide, content string) bool {
	loweredGuide := strings.ToLower(strings.TrimSpace(guide))
	if strings.Contains(loweredGuide, "selected_profile: military") {
		return true
	}
	if strings.Contains(loweredGuide, "selected_profile: public-official") {
		return false
	}
	combined := strings.TrimSpace(guide + "\n" + content)
	return textContainsAny(combined,
		"군 문서", "군문서", "군 업무", "작전", "훈련", "부대", "장병", "병력", "동원", "지휘관",
		"해병대", "육군", "해군", "공군", "사단", "여단", "대대", "중대", "소대", "결재", "기안",
	)
}

func hwpDocumentHasMilitaryAdminBlock(content string) bool {
	terms := []string{"기안", "검토", "결재", "문서번호", "보존기간", "공개구분", "작성부대", "보고대상"}
	count := 0
	for _, term := range terms {
		if strings.Contains(content, term) {
			count++
		}
	}
	return count >= 2
}

func hwpDocumentHasMilitarySections(content string) bool {
	terms := []string{"개요", "목적", "일시", "장소", "세부계획", "준비물", "행정사항", "안전", "상황", "판단", "동원", "모집인원", "지원자격", "제출서류", "조치사항"}
	count := 0
	for _, term := range terms {
		if strings.Contains(content, term) {
			count++
		}
	}
	return count >= 4
}

func hwpDocumentNeedsMilitaryPlanTable(guide string) bool {
	return textContainsAny(guide, "계획", "일정", "시간표", "세부계획", "작전", "훈련", "행사", "여행", "모집", "전형", "추진일정")
}

func hwpDocumentTailContains(content string, terms ...string) bool {
	runes := []rune(strings.TrimSpace(content))
	if len(runes) == 0 {
		return false
	}
	start := len(runes) * 2 / 3
	return textContainsAny(string(runes[start:]), terms...)
}

func reviewGeneratedHWPDocument(content, guide, length string) hwpDocumentReview {
	score := 100
	var issues []string
	addIssue := func(penalty int, issue string) {
		score -= penalty
		issues = append(issues, issue)
	}

	trimmed := strings.TrimSpace(content)
	if trimmed == "" {
		addIssue(100, "한글 문서 생성 결과가 비어 있습니다.")
	} else if len([]rune(trimmed)) < 280 {
		addIssue(20, "생성 결과가 너무 짧아 업무 문서의 목적, 근거, 결론을 담기 어렵습니다.")
	}
	if hwpInternalInstructionLeakPattern.MatchString(trimmed) {
		addIssue(35, "사용자 가이드, 작성 기준, 코드블록, HTML 같은 내부 지시문이 최종 문서에 노출되었습니다.")
	}
	if trimmed != "" {
		if !hwpDocumentHasOfficialTitleBlock(trimmed) {
			addIssue(10, "공무원 한글 문서 기본 템플릿의 표제/상단 장식이 부족합니다.")
		}
		if !hwpDocumentHasOfficialSectionStructure(trimmed) {
			addIssue(18, "공무원 한글 문서 기본 템플릿의 번호식 장/절 구조가 부족합니다.")
		}
		if !hwpDocumentHasOfficialBullets(trimmed) {
			addIssue(12, "공무원 문서에서 쓰는 □/○/※/가. 항목 체계가 부족합니다.")
		}
		if hwpMarkdownHeadingPattern.MatchString(trimmed) || hwpMarkdownEmphasisPattern.MatchString(trimmed) {
			addIssue(12, "마크다운 제목/강조 문법이 남아 있어 한글 문서 양식처럼 보이지 않습니다.")
		}
	}

	guideText := strings.TrimSpace(guide)
	if trimmed != "" && hwpDocumentWantsMilitaryTemplate(guideText, trimmed) {
		if !hwpDocumentHasMilitaryAdminBlock(trimmed) {
			addIssue(14, "군 문서 양식에 필요한 기안/검토/결재 또는 문서정보 영역이 부족합니다.")
		}
		if !hwpDocumentHasMilitarySections(trimmed) {
			addIssue(16, "군 문서 양식의 개요, 일시, 장소, 세부계획, 준비물, 행정사항 같은 핵심 구성이 부족합니다.")
		}
		if hwpDocumentNeedsMilitaryPlanTable(guideText) && !hwpDocumentHasTextTable(trimmed) {
			addIssue(18, "군 계획/일정 문서인데 세부계획 또는 추진일정 표가 없습니다.")
		}
	}
	if guideText != "" {
		if textContainsAny(guideText, "표", "table") && !hwpDocumentHasTextTable(trimmed) {
			addIssue(24, "사용자 가이드에서 표를 요구했지만 최종 문서에 표 형태가 없습니다.")
		}
		if textContainsAny(guideText, "결론") {
			if !textContainsAny(trimmed, "결론", "종합 판단") {
				addIssue(22, "사용자 가이드에서 결론을 요구했지만 최종 문서에 결론 구역이 없습니다.")
			} else if textContainsAny(guideText, "마지막", "말미") && !hwpDocumentTailContains(trimmed, "결론", "종합 판단") {
				addIssue(12, "사용자 가이드에서 결론을 마지막에 정리하라고 했지만 결론 구역이 문서 말미에 보이지 않습니다.")
			}
		}
		if textContainsAny(guideText, "조치사항", "조치 사항", "조치") {
			if !textContainsAny(trimmed, "조치사항", "조치 사항", "조치 계획", "후속 조치") {
				addIssue(22, "사용자 가이드에서 조치사항을 요구했지만 최종 문서에 조치 구역이 없습니다.")
			} else if textContainsAny(guideText, "마지막", "말미") && !hwpDocumentTailContains(trimmed, "조치사항", "조치 사항", "조치 계획", "후속 조치") {
				addIssue(12, "사용자 가이드에서 조치사항을 마지막에 정리하라고 했지만 조치 구역이 문서 말미에 보이지 않습니다.")
			}
		}
		if textContainsAny(guideText, "회의록") && !(textContainsAny(trimmed, "일시") && textContainsAny(trimmed, "안건") && textContainsAny(trimmed, "결정 사항", "결정사항", "조치 과제")) {
			addIssue(20, "회의록 가이드를 받았지만 일시, 안건, 결정 사항, 조치 과제 구성이 부족합니다.")
		}
		if textContainsAny(guideText, "보고용", "보고서", "지휘관 보고", "상급자 보고") && !(textContainsAny(trimmed, "목적") && textContainsAny(trimmed, "결론", "종합 판단", "조치사항", "조치 사항")) {
			addIssue(16, "보고 문서 가이드를 받았지만 목적과 결론/조치 구성이 부족합니다.")
		}
		if textContainsAny(guideText, "2쪽", "두 쪽", "2페이지", "두 페이지") && len([]rune(trimmed)) < 1100 {
			addIssue(14, "사용자 가이드에서 2쪽 분량을 요구했지만 본문 분량이 너무 짧습니다.")
		}
	}

	switch strings.ToLower(strings.TrimSpace(length)) {
	case "long":
		if len([]rune(trimmed)) < 900 {
			addIssue(10, "long 분량 요청에 비해 본문이 짧습니다.")
		}
	case "short":
		if len([]rune(trimmed)) > 4500 {
			addIssue(8, "short 분량 요청에 비해 본문이 지나치게 깁니다.")
		}
	}

	if score < 0 {
		score = 0
	}
	return hwpDocumentReview{
		Score:         score,
		NeedsRevision: score < 86,
		Issues:        issues,
	}
}

func (a *Agent) repairGeneratedHWPDocumentContent(ctx context.Context, req *TransformationRequest, sources []Source, currentContent string, review hwpDocumentReview) (string, error) {
	var prompt strings.Builder
	prompt.WriteString("당신은 공공기관/군 업무용 한글 문서 초안을 최종 검수 후 재작성하는 문서 편집장입니다.\n")
	prompt.WriteString("아래 초안은 사용자 가이드 반영 점검에서 실패했습니다. 자료 사실관계는 유지하되, 사용자 가이드를 실제 문서 구조에 반영해 최종 본문만 다시 작성하세요.\n\n")
	prompt.WriteString("점검 결과:\n")
	prompt.WriteString(fmt.Sprintf("- 점수: %d/100\n", review.Score))
	prompt.WriteString(review.issueBlock())
	prompt.WriteString("\n재작성 규칙:\n")
	prompt.WriteString("- 코드블록, HTML, JSON, 작성 설명, '사용자 가이드:' 같은 내부 라벨은 출력하지 마세요.\n")
	prompt.WriteString("- 공무원 한글 문서 기본 템플릿으로 다시 작성하세요. 제목/상단 구분선, 작성일/부서/작성자 메타, 번호식 장/절, □/○/※/가. 항목 체계를 실제 본문에 넣으세요.\n")
	prompt.WriteString("- 기본 구조는 1. 개요, 2. 배경 및 검토, 3. 주요 내용, 4. 종합 판단 및 조치사항입니다. 회의록/브리핑이면 문서 유형에 맞게 제목만 조정하세요.\n")
	prompt.WriteString("- 군 문서 요청이면 군 문서 전용 템플릿으로 다시 작성하세요. 중앙 표제/구분선, 기안·검토·결재 표, 문서정보 표, □ 개요 및 목적, □ 일시, □ 장소, □ 세부계획 표, □ 준비물, □ 행정사항, □ 안전 및 유의사항을 포함하세요.\n")
	prompt.WriteString("- 표를 요구받았으면 탭 구분 표를 포함하세요. 결론/조치사항을 요구받았으면 문서 마지막 구역에 정리하세요.\n")
	prompt.WriteString("- 자료에 없는 수치, 기관명, 담당자, 일정은 만들지 말고 '확인 필요'로 표시하세요.\n")
	prompt.WriteString("- 최종 한글 문서 본문만 출력하세요.\n\n")
	prompt.WriteString("사용자 요청과 가이드:\n")
	prompt.WriteString(strings.TrimSpace(req.Prompt))
	prompt.WriteString("\n\n요청 분량:\n")
	prompt.WriteString(strings.TrimSpace(req.Length))
	prompt.WriteString("\n\n자료:\n")
	prompt.WriteString(truncateForPrompt(a.buildSourceContext(sources), 30000))
	prompt.WriteString("\n\n실패한 초안:\n")
	prompt.WriteString(truncateForPrompt(currentContent, 12000))

	revised, err := a.generateText(ctx, prompt.String())
	if err != nil {
		return "", err
	}
	revised = strings.TrimSpace(revised)
	if revised == "" {
		return "", fmt.Errorf("hwp document repair returned empty content")
	}
	return revised, nil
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
	if req.Type == "hwp_document" {
		review := reviewGeneratedHWPDocument(response, req.Prompt, req.Length)
		if review.NeedsRevision {
			repaired, repairErr := a.repairGeneratedHWPDocumentContent(ctx, req, sources, response, review)
			if repairErr != nil {
				golog.Warnf("failed to repair HWP document guide compliance: score=%d issues=%s repair=%v", review.Score, strings.Join(review.Issues, "; "), repairErr)
			} else {
				repairedReview := reviewGeneratedHWPDocument(repaired, req.Prompt, req.Length)
				if !repairedReview.NeedsRevision || repairedReview.Score >= review.Score {
					response = repaired
				} else {
					golog.Warnf("kept original HWP document after repair did not improve: original=%d revised=%d issues=%s", review.Score, repairedReview.Score, strings.Join(repairedReview.Issues, "; "))
				}
			}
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
