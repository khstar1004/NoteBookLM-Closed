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
