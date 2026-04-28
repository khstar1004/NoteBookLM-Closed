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
	if !strings.Contains(prompt, "템플릿 생성 계약") || !strings.Contains(prompt, "플랫 색면") {
		t.Fatalf("prompt = %q, want marp-gaia template contract", prompt)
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
	if !strings.Contains(prompt, "큰 슬라이드 번호") || !strings.Contains(prompt, "붉은 세로/가로 레일") {
		t.Fatalf("prompt = %q, want red editorial template contract", prompt)
	}
}

func TestPPTTemplateContractsStayDistinct(t *testing.T) {
	red := pptTemplateContractBlock("basic-light")
	master := pptTemplateContractBlock("master-slate")

	if !strings.Contains(red, "출판 지면") || !strings.Contains(red, "붉은 세로/가로 레일") {
		t.Fatalf("red contract = %q, want editorial identity", red)
	}
	if !strings.Contains(master, "슬라이드 마스터") || !strings.Contains(master, "반복 상단 레일") {
		t.Fatalf("master contract = %q, want corporate master identity", master)
	}
	if red == master {
		t.Fatalf("template contracts should differ")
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
	if !strings.Contains(prompt, "HTML 슬라이드 품질 게이트") || !strings.Contains(prompt, "한국어 제목과 핵심 문구에 수동 <br>을 넣지 마세요") {
		t.Fatalf("prompt = %q, want strict slide quality gate", prompt)
	}
	if !strings.Contains(prompt, "발표자료 전용 컴포넌트 라이브러리") || !strings.Contains(prompt, "DeckFrame") || !strings.Contains(prompt, "HeroType") {
		t.Fatalf("prompt = %q, want slide component library guidance", prompt)
	}
	if !strings.Contains(prompt, "ArrowConnector") || !strings.Contains(prompt, "AutoFitTextBox") || !strings.Contains(prompt, "ThemeSwitchSurface") {
		t.Fatalf("prompt = %q, want Slidev-inspired presentation components", prompt)
	}
	if !strings.Contains(prompt, "Slidev에서 가져온 레이아웃 어휘") || !strings.Contains(prompt, "two-cols-header") {
		t.Fatalf("prompt = %q, want presentation layout vocabulary", prompt)
	}
	if !strings.Contains(prompt, "품질 적용 절차") || !strings.Contains(prompt, "한 장 한 판단") || !strings.Contains(prompt, "실패 패턴") {
		t.Fatalf("prompt = %q, want component quality rules", prompt)
	}
	if !strings.Contains(prompt, "공무원/군 PPT 삽입 요소 라이브러리") || !strings.Contains(prompt, "IssueActionTable") || !strings.Contains(prompt, "CommandChain") {
		t.Fatalf("prompt = %q, want public-sector and military insert element library", prompt)
	}
	if !strings.Contains(prompt, "y=72~260px을 제목/리드 전용 영역") || !strings.Contains(prompt, "[Portrait], [Image]") {
		t.Fatalf("prompt = %q, want title-safe zone and placeholder prohibition", prompt)
	}
	if !strings.Contains(prompt, "text-align: justify") || !strings.Contains(prompt, "!important와 inline style") {
		t.Fatalf("prompt = %q, want anti-overflow css restrictions", prompt)
	}
	if !strings.Contains(prompt, "초대형 영문 타이틀") || !strings.Contains(prompt, "absolute/fixed") {
		t.Fatalf("prompt = %q, want visible text placement restrictions", prompt)
	}
}

func TestPPTComponentLibraryPromptIsManagedAsPromptFile(t *testing.T) {
	prompt := pptPresentationComponentLibraryPrompt()
	file := mustPromptFile("ppt_component_library.md")

	if prompt != file {
		t.Fatalf("ppt component library should be managed in prompt file")
	}

	checks := []string{
		"컴포넌트 목록",
		"선택 절차",
		"품질 적용 절차",
		"실패 패턴",
		"DeckFrame",
		"CommandMap",
		"MetricAxis",
		"AutoFitTextBox",
		"번호 01~05가 붙은 같은 크기 텍스트 행",
		"오프라인 군 내부망",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
}

func TestPPTElementLibraryPromptIsManagedAsPromptFile(t *testing.T) {
	prompt := pptPresentationElementLibraryPrompt()
	file := mustPromptFile("ppt_element_library.md")

	if prompt != file {
		t.Fatalf("ppt element library should be managed in prompt file")
	}

	checks := []string{
		"공무원/군 PPT 삽입 요소 라이브러리",
		"BriefingMasthead",
		"DecisionBadge",
		"ApprovalStrip",
		"IssueActionTable",
		"ScheduleBlock",
		"CommandChain",
		"RiskMatrix",
		"OperationMapFrame",
		"ConclusionPanel",
		"역할별 권장 조합",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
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
	if !strings.Contains(formatted, ".slide { width: 1600px; height: 900px; overflow: hidden; position: relative; background: var(--bg); }") {
		t.Fatalf("formatted prompt = %q, want fixed 1600x900 slide skeleton", formatted)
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
	if !strings.Contains(pptPrompt, "전체 레퍼런스 적용 원칙") {
		t.Fatalf("ppt prompt = %q, want distilled full-reference coverage rules", pptPrompt)
	}
	if !strings.Contains(pptPrompt, "Motion/Animation") || !strings.Contains(pptPrompt, "Offline Constraint") {
		t.Fatalf("ppt prompt = %q, want animation/offline reference coverage", pptPrompt)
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
	if !strings.Contains(infographPrompt, "Scene Templates") || !strings.Contains(infographPrompt, "Verification") {
		t.Fatalf("infograph prompt = %q, want scene-template and verification reference coverage", infographPrompt)
	}
	if strings.Contains(strings.ToLower(infographPrompt), "playwright") {
		t.Fatalf("infograph prompt = %q, should not include Playwright dependency guidance", infographPrompt)
	}
	if regexp.MustCompile(`[\x{4E00}-\x{9FFF}]`).MatchString(infographPrompt) {
		t.Fatalf("infograph prompt = %q, should not expose untranslated Chinese text", infographPrompt)
	}
}

func TestTextMediaPromptsIncludeReferenceDrivenQualityContracts(t *testing.T) {
	tests := []struct {
		name          string
		transformType string
		want          []string
	}{
		{
			name:          "summary",
			transformType: "summary",
			want: []string{
				"공통 품질 기준",
				"없는 수치, 인용문, 사례, 고객 후기, 순위, 성과를 만들지 마세요",
				"문서형 산출물 작성 규칙",
				"핵심 판단 3줄",
			},
		},
		{
			name:          "podcast",
			transformType: "podcast",
			want: []string{
				"공통 품질 기준",
				"오디오 대본 품질 기준",
				"20~40초마다 화제 전환",
				"두 진행자는 역할이 달라야 합니다",
			},
		},
		{
			name:          "quiz",
			transformType: "quiz",
			want: []string{
				"학습형 산출물 작성 규칙",
				"단순 암기보다 구분, 적용, 오류 탐지, 판단",
				"각 문항의 짧은 해설과 자료 근거",
			},
		},
		{
			name:          "hwp_document",
			transformType: "hwp_document",
			want: []string{
				"문서형 산출물 작성 규칙",
				"군 내부망 오프라인 실행 환경",
				"외부 링크 확인, 클라우드 공유, 온라인 도구 사용을 전제로 쓰지 마세요",
			},
		},
		{
			name:          "data_chart",
			transformType: "data_chart",
			want: []string{
				"데이터 산출물 품질 기준",
				"표와 차트는 장식이 아니라 판단 도구입니다",
				"외부 이미지, 외부 폰트, 원격 데이터셋 참조를 쓰지 마세요",
			},
		},
	}

	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			prompt := getTransformationPromptWithStyle(tt.transformType, "")
			for _, want := range tt.want {
				if !strings.Contains(prompt, want) {
					t.Fatalf("prompt = %q, want %q", prompt, want)
				}
			}
			if regexp.MustCompile(`[\x{4E00}-\x{9FFF}]`).MatchString(prompt) {
				t.Fatalf("prompt = %q, should not expose untranslated Chinese text", prompt)
			}
		})
	}
}

func TestHWPDocumentPromptTreatsGuideAsGenerationContract(t *testing.T) {
	prompt := getTransformationPromptWithStyle("hwp_document", "")

	checks := []string{
		"사용자 가이드 반영 원칙",
		"공무원 한글 문서 기본 템플릿 계약",
		"군 문서 전용 HWP 템플릿 계약",
		"결재/검토 정보를 탭 구분 표",
		"세부계획은 반드시 표",
		"문서 제목입니다",
		"□/○/※/가.",
		"최종 문서의 작성 계약",
		"문서 유형, 예상 독자, 분량, 반드시 포함할 구성요소",
		"표 1개",
		"결론과 조치사항을 마지막에 정리",
		"탭 구분 표",
		"결론 및 조치사항",
		"회의록을 요구받으면 일시, 장소, 참석자, 안건",
		"최종 자체 점검",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
}

func TestTextMediaPromptsStillFormatWithFStringTemplate(t *testing.T) {
	for _, transformType := range []string{"summary", "faq", "study_guide", "podcast", "timeline", "glossary", "quiz", "hwp_document", "data_table", "data_chart"} {
		t.Run(transformType, func(t *testing.T) {
			prompt := getTransformationPromptWithStyle(transformType, "")
			tmpl := prompts.NewPromptTemplate(
				prompt,
				[]string{"sources", "type", "length", "format", "prompt"},
			)
			tmpl.TemplateFormat = prompts.TemplateFormatFString

			formatted, err := tmpl.Format(map[string]any{
				"sources": "자료 본문",
				"type":    transformType,
				"length":  "medium",
				"format":  "markdown",
				"prompt":  "테스트 요청",
			})
			if err != nil {
				t.Fatalf("Format() error = %v", err)
			}
			if !strings.Contains(formatted, "자료 본문") {
				t.Fatalf("formatted prompt = %q, want source content", formatted)
			}
		})
	}
}

func TestBuildPPTHTMLSlidePromptUsesReferenceDrivenSlideGrammar(t *testing.T) {
	deckPlan := pptHTMLDeckPlan{
		Title:        "육군참모총장 지휘체계 브리핑",
		Audience:     "정책 의사결정자",
		Thesis:       "참모총장 역할 변화는 제도와 지휘 구조의 전환으로 읽어야 합니다.",
		StoryArc:     "표지, 구조, 전환점, 근거, 비교, 결론",
		DesignSystem: "Swiss grid with military briefing restraint",
		SourceDigest: []string{"참모총장 지휘체계와 법적 근거를 설명하는 자료"},
		KeyFacts:     []string{"1991년 군 지휘체계 전환"},
		Slides: []pptHTMLSlideBrief{
			{Number: 1, Role: "cover", Title: "지휘체계의 전환", CoreMessage: "덱의 핵심 판단을 선언합니다.", VisualLead: "oversized command typography", LayoutHint: "poster cover"},
			{Number: 2, Role: "system map", Title: "명령과 보고의 구조", CoreMessage: "지휘 관계를 구조도로 보여줍니다.", VisualLead: "node map", LayoutHint: "architecture map"},
			{Number: 3, Role: "fact", Title: "1991년 전환점", CoreMessage: "1991년 전환은 제도 변화의 핵심 장면입니다.", SpeakerTakeaway: "이 장은 제도 변화의 기준점을 청중에게 각인시킵니다.", Evidence: []string{"군 지휘체계 전환", "군조직법 및 군인사법"}, SourceAnchors: []string{"1991년", "군조직법"}, ContentBudget: "제목 20자, 근거 2개, 총 140자 이내", VisualLead: "one oversized number, the year 1991", VisualHierarchy: "1991을 화면의 주인공으로 두고 법 조항은 작은 레일로 낮춤", LayoutHint: "large fact poster", Transition: "구조 설명 뒤 핵심 전환점을 확대", Avoid: "연혁 목록 반복"},
		},
	}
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
		deckPlan,
	)

	checks := []string{
		"기존 템플릿에 끼워 넣지 말고",
		"이 슬라이드는 독립 iframe에서 렌더링됩니다",
		"intentional variety",
		"디자인 철학 후보",
		"Swiss Modern",
		"군사/정책/역사/지휘체계 자료라면 프리미엄 전략 브리핑 보드",
		"HTML 슬라이드 품질 게이트",
		"텍스트 박스끼리 겹치거나",
		"카드/타임라인/표/도표는 y=300px 아래에서 시작",
		"position:absolute/fixed",
		"text-align:justify",
		"역할: fact",
		"one oversized number",
		"선택 템플릿 생성 계약",
		"12열 그리드",
		"슬라이드 덱 디자인 레퍼런스 적용 규칙",
		"텍스트를 안전한 고정 목록 구조에 끼워 넣지 마세요",
		"%!d(BADINDEX)",
		"전체 덱 플랜",
		"이 슬라이드 brief",
		"1991년 전환은 제도 변화의 핵심 장면입니다.",
		"정책 의사결정자",
		"화면 카피 작성 규칙",
		"220자 이내",
		"제목 20자, 근거 2개",
		"one oversized number, the year 1991",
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

func TestBuildPPTHTMLDeckPlanPromptRequestsStrictJSONPlan(t *testing.T) {
	prompt := buildPPTHTMLDeckPlanPrompt(
		TransformationRequest{
			Prompt: "부대 구조를 정책 브리핑처럼 정리",
			Style:  "muller-swiss",
		},
		getPPTTemplateStyle("muller-swiss"),
		"자료 본문",
		6,
	)

	checks := []string{
		"덱 플랜 JSON",
		"JSON 객체 하나만 출력하세요",
		"정확히 6개",
		`"deck_title"`,
		`"source_digest"`,
		`"speaker_takeaway"`,
		`"content_budget"`,
		`"visual_lead"`,
		"기획 절차",
		"자료 감사",
		"화면 예산",
		"자료 전체에서 맡을 책임 범위",
		"구조도, 대형 수치/키워드, 타임라인, 증빙 보드",
		"18~32자",
		"비교 근거 없이 vs 구조 만들기",
		"선택 템플릿",
		"12열 그리드",
		"슬라이드 덱 디자인 레퍼런스 적용 규칙",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
}

func TestBuildPPTHTMLRevisionPromptIncludesDesignReviewLoop(t *testing.T) {
	review := pptHTMLDesignReview{
		Score: 42,
		Issues: []string{
			"번호가 붙은 행/카드가 반복되어 안전한 텍스트 목록 구조처럼 보입니다.",
			"프롬프트 파편이 최종 화면 텍스트로 노출되었습니다.",
		},
	}
	prompt := buildPPTHTMLRevisionPrompt(
		TransformationRequest{Prompt: "군사 정책 자료처럼", Style: "basic-light"},
		getPPTTemplateStyle("basic-light"),
		"자료 본문",
		"<section>이전 슬라이드</section>",
		4,
		6,
		`<section class="slide slide-04"><p>대제목: 예시</p></section>`,
		review,
		pptHTMLDeckPlan{
			Slides: []pptHTMLSlideBrief{
				{Number: 4, Role: "evidence board", Title: "근거 보드", CoreMessage: "증거 구조를 한 장면으로 재구성합니다.", VisualLead: "document stack", LayoutHint: "two-column dossier"},
			},
		},
	)

	checks := []string{
		"사후 디자인 리뷰 결과",
		"점수: 42/100",
		"텍스트를 안전한 고정 목록 구조에 끼워 넣지 마세요",
		"번호가 붙은 행/카드",
		"프롬프트 파편",
		"Red Editorial",
		"선택 템플릿 생성 계약",
		"%!d(BADINDEX)",
		"04처럼 실제 숫자",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
}

func TestBuildPPTHTMLVisualCritiquePromptRequestsScreenshotReview(t *testing.T) {
	review := pptHTMLDesignReview{
		Score:  70,
		Issues: []string{"번호가 붙은 행/카드가 반복되어 안전한 텍스트 목록 구조처럼 보입니다."},
	}
	prompt := buildPPTHTMLVisualCritiquePrompt(
		TransformationRequest{Style: "muller-swiss"},
		getPPTTemplateStyle("muller-swiss"),
		`<section class="slide slide-02"><h1>테스트</h1></section>`,
		review,
		2,
		6,
		pptHTMLDeckPlan{
			Slides: []pptHTMLSlideBrief{
				{Number: 2, Role: "system map", Title: "구조 진단", CoreMessage: "관계 구조가 화면에서 읽혀야 합니다.", VisualLead: "node map", LayoutHint: "architecture map"},
			},
		},
	)

	checks := []string{
		"화면 캡처",
		"JSON 스키마",
		"텍스트 잘림",
		"목록형 안전틀",
		"선택 템플릿",
		"HTML 정적 리뷰",
	}
	for _, want := range checks {
		if !strings.Contains(prompt, want) {
			t.Fatalf("prompt = %q, want %q", prompt, want)
		}
	}
}
