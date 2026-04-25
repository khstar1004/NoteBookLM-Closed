package backend

import (
	"regexp"
	"strings"
	"testing"

	"github.com/tmc/langchaingo/prompts"
)

func TestGetTransformationPromptWithStylePPTUsesSelectedTemplate(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "marp-gaia")

	if !strings.Contains(prompt, "프리셋 이름: Marp Gaia") {
		t.Fatalf("prompt = %q, want selected ppt template name", prompt)
	}
	if !strings.Contains(prompt, "오픈소스 벤치마크: Marp Gaia 계열의 평평한 색면") {
		t.Fatalf("prompt = %q, want marp-gaia benchmark guidance", prompt)
	}
	if !strings.Contains(prompt, "주요 강조 틸: #0F766E") {
		t.Fatalf("prompt = %q, want marp-gaia palette", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTUsesRedEditorialTemplate(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "basic-light")

	if !strings.Contains(prompt, "프리셋 이름: Red Editorial") {
		t.Fatalf("prompt = %q, want red editorial template name", prompt)
	}
	if !strings.Contains(prompt, "오픈소스 벤치마크: Red-accent publication deck / editorial slide wall") {
		t.Fatalf("prompt = %q, want red editorial benchmark guidance", prompt)
	}
	if !strings.Contains(prompt, "깊은 붉은 포인트: #A9040B") {
		t.Fatalf("prompt = %q, want red editorial palette", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTUsesDesignPhilosophyTemplates(t *testing.T) {
	tests := []struct {
		styleID string
		want    string
	}{
		{styleID: "pentagram-grid", want: "프리셋 이름: Typographic Grid"},
		{styleID: "fathom-data", want: "프리셋 이름: Scientific Data Narrative"},
		{styleID: "muller-swiss", want: "프리셋 이름: Muller Swiss Grid"},
		{styleID: "takram-system", want: "프리셋 이름: Takram System Design"},
		{styleID: "quiet-minimal", want: "프리셋 이름: Quiet Minimal"},
	}

	for _, tt := range tests {
		t.Run(tt.styleID, func(t *testing.T) {
			prompt := getTransformationPromptWithStyle("ppt", tt.styleID)
			if !strings.Contains(prompt, tt.want) {
				t.Fatalf("prompt = %q, want %q", prompt, tt.want)
			}
			if !strings.Contains(prompt, "디자인 철학 라이브러리") {
				t.Fatalf("prompt = %q, want design philosophy library", prompt)
			}
		})
	}
}

func TestGetTransformationPromptWithStylePPTDefaultsToRedEditorial(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "")

	if !strings.Contains(prompt, "프리셋 이름: Red Editorial") {
		t.Fatalf("prompt = %q, want default ppt template name", prompt)
	}
	if !strings.Contains(prompt, "종이 배경: #F6F1E7") {
		t.Fatalf("prompt = %q, want red editorial palette", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTForbidsDesignerNotesInKeyContent(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "")

	if !strings.Contains(prompt, "텍스트로 대제목:, 부제목:, 포인트 1:, 서사 목표, 핵심 내용, 시각 요소, 레이아웃 같은 제작 라벨을 화면에 노출하지 마세요") {
		t.Fatalf("prompt = %q, want visible designer-label prohibition", prompt)
	}
	if !strings.Contains(prompt, "STYLE_INSTRUCTIONS, TEMPLATE_PRESET, 제작 메모, 설계 설명은 화면이나 응답 텍스트에 출력하지 말고") {
		t.Fatalf("prompt = %q, want prohibition on guidance text", prompt)
	}
	if !strings.Contains(prompt, "script 금지, 외부 리소스 금지") {
		t.Fatalf("prompt = %q, want html safety restrictions", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTIncludesLengthGuideAndSkeleton(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "")

	if !strings.Contains(prompt, "사용자가 요청한 분량은 `{length}`") {
		t.Fatalf("prompt = %q, want explicit length placeholder guidance", prompt)
	}
	if !strings.Contains(prompt, "`short`: 4~5장") || !strings.Contains(prompt, "`medium`: 6~8장") || !strings.Contains(prompt, "`long`: 8~10장") {
		t.Fatalf("prompt = %q, want slide-count guide by length", prompt)
	}
	if strings.Contains(prompt, "절대 20장을 넘는 슬라이드") {
		t.Fatalf("prompt = %q, should no longer allow 20-slide decks", prompt)
	}
	if !strings.Contains(prompt, "<!doctype html>") || !strings.Contains(prompt, `<section class="slide cover">`) {
		t.Fatalf("prompt = %q, want concrete html output skeleton", prompt)
	}
	if !strings.Contains(prompt, "같은 레이아웃 감각의 슬라이드를 3장 이상 연속으로 반복하지 마세요") {
		t.Fatalf("prompt = %q, want layout-rhythm guidance", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTFormatsHTMLSkeletonBraces(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "")
	tmpl := prompts.NewPromptTemplate(
		prompt,
		[]string{"sources", "type", "length", "format", "prompt"},
	)
	tmpl.TemplateFormat = prompts.TemplateFormatFString

	formatted, err := tmpl.Format(map[string]any{
		"sources": "자료 본문",
		"type":    "ppt",
		"length":  "short",
		"format":  "html",
		"prompt":  "테스트",
	})
	if err != nil {
		t.Fatalf("Format() error = %v", err)
	}
	if !strings.Contains(formatted, ":root { --bg: #f7f0e3; --ink: #18130f; --accent: #a9040b; }") {
		t.Fatalf("formatted prompt = %q, want literal CSS braces preserved", formatted)
	}
}

func TestDesignPromptsIncludeContextAndAntiSlopContracts(t *testing.T) {
	pptPrompt := getTransformationPromptWithStyle("ppt", "slidev-editorial")
	if !strings.Contains(pptPrompt, "디자인 컨텍스트 계약") {
		t.Fatalf("ppt prompt = %q, want design-context contract", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "HTML-first 산출물 전제") {
		t.Fatalf("ppt prompt = %q, want HTML-first production premise", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "PPT 장면 문법") {
		t.Fatalf("ppt prompt = %q, want slide scene grammar", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "흔한 AI식 장식은 피합니다") {
		t.Fatalf("ppt prompt = %q, want anti-slop craft rules", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "브랜드/자산 프로토콜") {
		t.Fatalf("ppt prompt = %q, want translated brand asset protocol", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "AI Slop 블랙리스트") {
		t.Fatalf("ppt prompt = %q, want translated anti-slop blacklist", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "01 Typographic Identity") || !strings.Contains(pptPrompt, "20 Poetic Light") {
		t.Fatalf("ppt prompt = %q, want expanded translated design philosophy library", pptPrompt)
	}
	if strings.Contains(strings.ToLower(pptPrompt), "playwright") {
		t.Fatalf("ppt prompt = %q, should not include Playwright dependency guidance", pptPrompt)
	}
	if regexp.MustCompile(`[\x{4E00}-\x{9FFF}]`).MatchString(pptPrompt) {
		t.Fatalf("ppt prompt = %q, should not expose untranslated Chinese text", pptPrompt)
	}

	infographPrompt := getTransformationPromptWithStyle("infograph", "swiss-grid")
	if !strings.Contains(infographPrompt, "디자인 컨텍스트 계약") {
		t.Fatalf("infograph prompt = %q, want design-context contract", infographPrompt)
	}
	if !strings.Contains(infographPrompt, "내부 지시문, 제작 메모, 레이아웃 라벨은 화면에 노출하지 마세요") {
		t.Fatalf("infograph prompt = %q, want final-design screen-copy rule", infographPrompt)
	}
	if !strings.Contains(infographPrompt, "인포그래픽 장면 문법") {
		t.Fatalf("infograph prompt = %q, want infographic scene grammar", infographPrompt)
	}
	if !strings.Contains(infographPrompt, "출력 유형별 장면 템플릿") {
		t.Fatalf("infograph prompt = %q, want translated scene template library", infographPrompt)
	}
	if strings.Contains(strings.ToLower(infographPrompt), "playwright") {
		t.Fatalf("infograph prompt = %q, should not include Playwright dependency guidance", infographPrompt)
	}
	if regexp.MustCompile(`[\x{4E00}-\x{9FFF}]`).MatchString(infographPrompt) {
		t.Fatalf("infograph prompt = %q, should not expose untranslated Chinese text", infographPrompt)
	}
}

func TestBuildPPTHTMLSlidePromptUsesReferenceDrivenSlideGrammar(t *testing.T) {
	prompt := buildPPTHTMLSlidePrompt(
		TransformationRequest{
			Prompt: "육군참모총장 연혁을 고급 브리핑 덱으로 구성",
			Style:  "muller-swiss",
		},
		getPPTTemplateStyle("muller-swiss"),
		"대한민국 육군참모총장. 1991년 군 지휘체계 전환. 군조직법 및 군인사법.",
		"",
		3,
		6,
	)

	checks := []string{
		"기존 템플릿에 끼워 넣지 말고",
		"이 슬라이드는 독립 iframe에서 렌더링됩니다",
		"intentional variety",
		"디자인 철학 후보",
		"Swiss Modern",
		"군사/정책/역사/지휘체계 자료라면 프리미엄 전략 브리핑 보드",
		"역할: fact",
		"one oversized number",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
	if strings.Contains(strings.ToLower(prompt), "playwright") {
		t.Fatalf("prompt = %q, should not include Playwright dependency guidance", prompt)
	}
	if regexp.MustCompile(`[\x{4E00}-\x{9FFF}]`).MatchString(prompt) {
		t.Fatalf("prompt = %q, should not expose untranslated Chinese text", prompt)
	}
	if strings.Contains(strings.ToLower(prompt), "huashu") {
		t.Fatalf("prompt = %q, should not expose huashu name to generated slide model", prompt)
	}
}
