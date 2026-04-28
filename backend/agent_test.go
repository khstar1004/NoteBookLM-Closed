package backend

import (
	"strings"
	"testing"
)

func TestAgentChatCodexExecutionProfileUsesFastPathForSimpleQuestion(t *testing.T) {
	agent := &Agent{
		cfg: Config{
			LLMMode:                 "codex_cli",
			CodexSimpleQAEnabled:    true,
			CodexSimpleQAModel:      "gpt-5.3-codex-spark",
			CodexSimpleQAReasoning:  "low",
			CodexSimpleQAMaxChars:   160,
			CodexSimpleQAMaxHistory: 6,
			CodexSimpleQAMaxDocs:    4,
		},
	}

	profile, ok := agent.chatCodexExecutionProfile("JWT가 뭐야?", 2, 1)
	if !ok {
		t.Fatal("chatCodexExecutionProfile() = no profile, want fast path profile")
	}
	if profile.model != "gpt-5.3-codex-spark" {
		t.Fatalf("profile.model = %q, want %q", profile.model, "gpt-5.3-codex-spark")
	}
	if profile.effort != "low" {
		t.Fatalf("profile.effort = %q, want %q", profile.effort, "low")
	}
}

func TestAgentChatCodexExecutionProfileSkipsDetailedPrompt(t *testing.T) {
	agent := &Agent{
		cfg: Config{
			LLMMode:                 "codex_cli",
			CodexSimpleQAEnabled:    true,
			CodexSimpleQAModel:      "gpt-5.3-codex-spark",
			CodexSimpleQAReasoning:  "low",
			CodexSimpleQAMaxChars:   160,
			CodexSimpleQAMaxHistory: 6,
			CodexSimpleQAMaxDocs:    4,
		},
	}

	if _, ok := agent.chatCodexExecutionProfile("JWT와 세션 차이를 상세하게 분석해줘", 2, 1); ok {
		t.Fatal("chatCodexExecutionProfile() = fast path profile, want detailed prompt to stay on primary model")
	}
}

func TestBuildSourceContextUsesTotalBudgetAcrossSources(t *testing.T) {
	agent := &Agent{
		cfg: Config{
			MaxContextLength: 8,
		},
	}

	contextText := agent.buildSourceContext([]Source{
		{Name: "첫 번째", Type: "text", Content: "ABCDEFGH"},
		{Name: "두 번째", Type: "text", Content: "IJKLMNOP"},
	})

	if !strings.Contains(contextText, "ABCDEFGH") {
		t.Fatalf("buildSourceContext() = %q, want first source content", contextText)
	}
	if strings.Contains(contextText, "IJKLMNOP") {
		t.Fatalf("buildSourceContext() = %q, want total budget to stop before second source content", contextText)
	}
	if !strings.Contains(contextText, "Source context truncated after 8 characters total") {
		t.Fatalf("buildSourceContext() = %q, want total truncation marker", contextText)
	}
}

func TestValidatePPTTransformationSourcesRejectsUnreadableContent(t *testing.T) {
	err := validatePPTTransformationSources([]Source{
		{Name: "mil1.pdf", Status: "completed", Content: strings.Repeat("(cid:1234) ", 24)},
		{Name: "chongjanginfo.pdf", Status: "completed", Content: "대한민국 육군참모총장\n취임일 2025년 10월 30일"},
	})
	if err == nil {
		t.Fatal("validatePPTTransformationSources() error = nil, want validation failure")
	}
	if !strings.Contains(err.Error(), "텍스트 추출이 깨진 자료: mil1.pdf") {
		t.Fatalf("validatePPTTransformationSources() error = %q, want unreadable source guidance", err.Error())
	}
}

func TestValidateGeneratedPPTContentRejectsPlaceholderScaffold(t *testing.T) {
	content := `
<STYLE_INSTRUCTIONS>stub</STYLE_INSTRUCTIONS>

## 슬라이드 1
#### // 핵심 내용
대제목: 참모총장 연혁
부제목: 주요 보직 · 이정표 · 핵심 성과
포인트 1: [성함] [계급]
포인트 2: [연도] [보직] [부대]
포인트 3: [출발점] [전환점] [정점]
`

	err := validateGeneratedPPTContent(content)
	if err == nil {
		t.Fatal("validateGeneratedPPTContent() error = nil, want placeholder scaffold failure")
	}
	if !strings.Contains(err.Error(), "플레이스홀더") {
		t.Fatalf("validateGeneratedPPTContent() error = %q, want placeholder guidance", err.Error())
	}
}

func TestReviewGeneratedHWPDocumentFlagsMissingGuideRequirements(t *testing.T) {
	guide := "사용자 가이드:\n지휘관 보고용으로 2쪽 분량, 표 1개 포함, 결론과 조치사항을 마지막에 정리"
	content := "무기체계 분석\n\n1. 개요\n자료의 주요 내용을 간단히 정리합니다.\n\n2. 주요 내용\n핵심 쟁점을 서술합니다."

	review := reviewGeneratedHWPDocument(content, guide, "long")

	if !review.NeedsRevision {
		t.Fatalf("review = %+v, want revision", review)
	}
	joined := strings.Join(review.Issues, " ")
	for _, want := range []string{"표", "결론", "조치", "2쪽"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("review issues = %q, want %q", joined, want)
		}
	}
}

func TestReviewGeneratedHWPDocumentAcceptsGuideCompliantDraft(t *testing.T) {
	guide := "사용자 가이드:\n지휘관 보고용으로 2쪽 분량, 표 1개 포함, 결론과 조치사항을 마지막에 정리"
	content := `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
무기체계 비교 검토보고
작성일: 확인 필요 / 작성부서: 확인 필요 / 작성자: 확인 필요
구분	기안	검토	결재
성명(서명)	확인 필요	확인 필요	확인 필요
────────────────────────────

` + strings.Repeat("□ 검토 배경: 자료 근거를 바탕으로 운용 여건, 장비 성능, 보완 소요, 후속 조치 방향을 지휘관 보고용 문서 형식으로 정리함.\n○ 자료에 없는 수치와 기관명은 확인 필요로 분리함.\n", 9) + `1. 목적
본 문서는 지휘관 보고용으로 무기체계 비교의 핵심 판단과 후속 조치 방향을 정리한다.

2. 배경 및 검토
□ 자료 근거
○ 확인된 자료를 중심으로 비교 항목을 구성함.
○ 최신 편제와 장비 현황은 추가 확인 필요함.

3. 주요 비교
구분	대한민국 육군	비교 대상
전력 규모	확인된 자료 기준으로 정리	확인 필요
운용 특징	장비 성능과 운용 여건을 함께 검토	확인 필요

표의 의미는 단순 우열이 아니라 운용 여건과 보완 소요를 함께 판단해야 한다는 점이다.

4. 검토 의견
자료상 확인되는 사실을 중심으로 장비 성능, 운용 환경, 조달 및 유지 여건을 구분해 검토한다.
추가 판단에는 최신 편제와 장비 현황 확인이 필요하다.

5. 행정사항
□ 확인 필요
○ 담당 부서, 검토 일정, 보고 대상은 자료 확인 후 확정한다.

6. 결론 및 조치사항
가. 결론: 현 단계에서는 단순 수치 비교보다 운용 여건과 보완 소요를 함께 판단해야 한다.
나. 조치사항: 최신 전력 현황을 확인하고, 부족한 근거는 담당 부서 검토 후 보완한다.
다. 후속 조치: 비교표의 확인 필요 항목을 보강한 뒤 최종 보고안으로 확정한다.`

	review := reviewGeneratedHWPDocument(content, guide, "long")

	if review.NeedsRevision {
		t.Fatalf("review = %+v, want compliant draft to pass", review)
	}
}

func TestReviewGeneratedHWPDocumentFlagsMissingMilitaryTemplateRequirements(t *testing.T) {
	guide := "결과 형식 지침:\n군 문서 전용 HWP 템플릿으로 작성하세요. selected_profile: military\n사용자 가이드:\n부대 행사계획, 일정표 포함, 준비물과 행정사항 정리"
	content := `━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━
부대 행사계획
────────────────────────────

1. 개요
행사 목적을 정리한다.

2. 주요 내용
참가 대상과 일정은 추후 확인한다.

3. 조치사항
담당자는 확인 필요하다.`

	review := reviewGeneratedHWPDocument(content, guide, "medium")

	if !review.NeedsRevision {
		t.Fatalf("review = %+v, want revision", review)
	}
	joined := strings.Join(review.Issues, " ")
	for _, want := range []string{"기안", "군 문서", "세부계획"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("review issues = %q, want %q", joined, want)
		}
	}
}

func TestReviewGeneratedHWPDocumentFlagsMissingOfficialTemplateStructure(t *testing.T) {
	content := `무기체계 분석

자료의 주요 내용을 문단으로 정리합니다.
핵심 쟁점을 서술합니다.
결론은 추가 확인이 필요합니다.`

	review := reviewGeneratedHWPDocument(content, "", "medium")

	if !review.NeedsRevision {
		t.Fatalf("review = %+v, want revision", review)
	}
	joined := strings.Join(review.Issues, " ")
	for _, want := range []string{"번호식", "항목 체계"} {
		if !strings.Contains(joined, want) {
			t.Fatalf("review issues = %q, want %q", joined, want)
		}
	}
}
