package backend

import (
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/tmc/langchaingo/schema"
)

func TestSimilaritySearchRanksHigherScoringDocsFirst(t *testing.T) {
	vs := &VectorStore{
		docs: []schema.Document{
			{
				PageContent: "alpha beta gamma",
				Metadata: map[string]interface{}{
					"notebook_id": "nb-1",
					"source":      "source-1",
				},
			},
			{
				PageContent: "alpha only",
				Metadata: map[string]interface{}{
					"notebook_id": "nb-1",
					"source":      "source-2",
				},
			},
			{
				PageContent: "completely unrelated",
				Metadata: map[string]interface{}{
					"notebook_id": "nb-1",
					"source":      "source-3",
				},
			},
		},
	}

	docs, err := vs.SimilaritySearch(context.Background(), "nb-1", "alpha beta", 2)
	if err != nil {
		t.Fatalf("SimilaritySearch returned error: %v", err)
	}

	if len(docs) != 2 {
		t.Fatalf("expected 2 docs, got %d", len(docs))
	}

	if docs[0].PageContent != "alpha beta gamma" {
		t.Fatalf("expected highest scoring doc first, got %q", docs[0].PageContent)
	}

	if docs[1].PageContent != "alpha only" {
		t.Fatalf("expected second best match next, got %q", docs[1].PageContent)
	}
}

func TestExtractDocumentRejectsPDFWhenMarkitdownDisabled(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sample.pdf")
	if err := os.WriteFile(path, []byte("%PDF-1.7 fake pdf bytes"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	vs := &VectorStore{cfg: Config{EnableMarkitdown: false}}

	_, err := vs.ExtractDocument(context.Background(), path)
	if err == nil {
		t.Fatal("ExtractDocument() error = nil, want markitdown requirement error")
	}
	if got := err.Error(); got == "" || !strings.Contains(got, "ENABLE_MARKITDOWN=false") {
		t.Fatalf("ExtractDocument() error = %q, want ENABLE_MARKITDOWN guidance", got)
	}
}

func TestExtractDocumentRejectsPDFWhenMarkitdownMissing(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sample.pdf")
	if err := os.WriteFile(path, []byte("%PDF-1.7 fake pdf bytes"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	originalLookPath := vectorExecLookPath
	originalResolver := vectorResolveMarkitdownCLIPath
	vectorExecLookPath = func(file string) (string, error) {
		return "", os.ErrNotExist
	}
	defer func() {
		vectorExecLookPath = originalLookPath
		vectorResolveMarkitdownCLIPath = originalResolver
	}()
	vectorResolveMarkitdownCLIPath = func() (string, error) {
		return "", os.ErrNotExist
	}

	vs := &VectorStore{cfg: Config{EnableMarkitdown: true}}

	_, err := vs.ExtractDocument(context.Background(), path)
	if err == nil {
		t.Fatal("ExtractDocument() error = nil, want missing markitdown error")
	}
	if got := err.Error(); got == "" || !strings.Contains(got, "markitdown not found") {
		t.Fatalf("ExtractDocument() error = %q, want missing markitdown guidance", got)
	}
}

func TestExtractDocumentReadsPlainTextFiles(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "sample.txt")
	if err := os.WriteFile(path, []byte("hello world"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	vs := &VectorStore{cfg: Config{}}

	content, err := vs.ExtractDocument(context.Background(), path)
	if err != nil {
		t.Fatalf("ExtractDocument() error = %v, want nil", err)
	}
	if content != "hello world" {
		t.Fatalf("ExtractDocument() content = %q, want %q", content, "hello world")
	}
}

func TestIsUnreadableExtractedDocumentDetectsCIDDump(t *testing.T) {
	content := strings.Repeat("(cid:1234) ", 32) + " (cid:5678)"

	if !isUnreadableExtractedDocument(content) {
		t.Fatalf("isUnreadableExtractedDocument() = false, want true for cid dump")
	}
}

func TestIsUnreadableExtractedDocumentAllowsReadableText(t *testing.T) {
	content := "대한민국 육군참모총장\n취임일 2025년 10월 30일\n임관 육군사관학교 47기"

	if isUnreadableExtractedDocument(content) {
		t.Fatalf("isUnreadableExtractedDocument() = true, want false for readable text")
	}
}
