package backend

import (
	"strings"
	"testing"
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

func TestGetTransformationPromptWithStylePPTUsesNotebookLMEditorialTemplate(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "basic-light")

	if !strings.Contains(prompt, "프리셋 이름: NotebookLM Editorial") {
		t.Fatalf("prompt = %q, want notebooklm template name", prompt)
	}
	if !strings.Contains(prompt, "오픈소스 벤치마크: NotebookLM slide deck / source notebook") {
		t.Fatalf("prompt = %q, want notebooklm benchmark guidance", prompt)
	}
	if !strings.Contains(prompt, "주요 강조 블루: #2F6FED") {
		t.Fatalf("prompt = %q, want notebooklm palette", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTDefaultsToNotebookLMEditorial(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "")

	if !strings.Contains(prompt, "프리셋 이름: NotebookLM Editorial") {
		t.Fatalf("prompt = %q, want default ppt template name", prompt)
	}
	if !strings.Contains(prompt, "포인트 앰버: #D99A2B") {
		t.Fatalf("prompt = %q, want notebooklm palette", prompt)
	}
}

func TestGetTransformationPromptWithStylePPTForbidsDesignerNotesInKeyContent(t *testing.T) {
	prompt := getTransformationPromptWithStyle("ppt", "")

	if !strings.Contains(prompt, "`포인트 1:` `포인트 2:` `포인트 3:`") {
		t.Fatalf("prompt = %q, want recommended visible-copy labels", prompt)
	}
	if !strings.Contains(prompt, "라벨 없는 긴 설명문은 쓰지 마세요") {
		t.Fatalf("prompt = %q, want prohibition on unlabeled guidance text", prompt)
	}
	if !strings.Contains(prompt, "\"이 슬라이드는\", \"이 덱은\"") {
		t.Fatalf("prompt = %q, want explicit designer-note examples", prompt)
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
	if !strings.Contains(prompt, "슬라이드 1. [짧은 제목]") {
		t.Fatalf("prompt = %q, want concrete output skeleton", prompt)
	}
	if !strings.Contains(prompt, "같은 레이아웃 감각의 슬라이드를 3장 이상 연속으로 반복하지 마세요") {
		t.Fatalf("prompt = %q, want layout-rhythm guidance", prompt)
	}
}
