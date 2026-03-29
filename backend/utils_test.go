package backend

import (
	"strings"
	"testing"
)

func TestSanitizeUploadFilename(t *testing.T) {
	t.Parallel()

	tests := []struct {
		name  string
		input string
		want  string
	}{
		{
			name:  "removes path traversal",
			input: "../secrets.txt",
			want:  "secrets.txt",
		},
		{
			name:  "normalizes spaces and symbols",
			input: "Quarterly report (final)!.PDF",
			want:  "Quarterly_report__final.pdf",
		},
		{
			name:  "falls back when basename becomes empty",
			input: "..?.pdf",
			want:  "upload.pdf",
		},
		{
			name:  "keeps unicode letters",
			input: "전략 보고서 2026.md",
			want:  "전략_보고서_2026.md",
		},
	}

	for _, tt := range tests {
		tt := tt
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()

			got := SanitizeUploadFilename(tt.input)
			if got != tt.want {
				t.Fatalf("SanitizeUploadFilename(%q) = %q, want %q", tt.input, got, tt.want)
			}
		})
	}
}

func TestSanitizeUploadFilenameTruncatesLongBase(t *testing.T) {
	t.Parallel()

	input := strings.Repeat("a", 120) + ".md"
	got := SanitizeUploadFilename(input)

	if !strings.HasSuffix(got, ".md") {
		t.Fatalf("expected sanitized filename to preserve extension, got %q", got)
	}
	if len([]rune(strings.TrimSuffix(got, ".md"))) != 80 {
		t.Fatalf("expected sanitized basename length to be 80, got %d (%q)", len([]rune(strings.TrimSuffix(got, ".md"))), got)
	}
}
