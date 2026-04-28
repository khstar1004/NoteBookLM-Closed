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

func TestExtractDocumentReturnsImagePlaceholder(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "diagram.png")
	if err := os.WriteFile(path, []byte{0x89, 0x50, 0x4e, 0x47}, 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	vs := &VectorStore{cfg: Config{}}

	content, err := vs.ExtractDocument(context.Background(), path)
	if err != nil {
		t.Fatalf("ExtractDocument() error = %v, want nil", err)
	}
	if !strings.Contains(content, "이미지 파일입니다") || !strings.Contains(content, "diagram.png") {
		t.Fatalf("ExtractDocument() content = %q, want image placeholder", content)
	}
}

func TestExtractDocumentDoesNotReadUnknownBinaryAsText(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "bundle.bin")
	if err := os.WriteFile(path, []byte{0x00, 0xff, 0x01}, 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	vs := &VectorStore{cfg: Config{}}

	content, err := vs.ExtractDocument(context.Background(), path)
	if err != nil {
		t.Fatalf("ExtractDocument() error = %v, want nil", err)
	}
	if !strings.Contains(content, "현재 텍스트 추출 대상이 아니므로") {
		t.Fatalf("ExtractDocument() content = %q, want unsupported file placeholder", content)
	}
}

func TestExtractURLHTMLWithDefuddle(t *testing.T) {
	if _, err := vectorExecLookPath("node"); err != nil {
		t.Skip("node is not installed")
	}
	if _, err := vectorResolveDefuddleScriptPath(); err != nil {
		t.Skipf("defuddle extractor is not available: %v", err)
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "article.html")
	html := `<!doctype html>
<html>
<head><title>테스트 문서</title></head>
<body>
<nav>메뉴</nav>
<main><article><h1>테스트 문서</h1><p>이 문장은 본문입니다.</p><p>두 번째 문장입니다.</p></article></main>
<footer>꼬리말</footer>
</body>
</html>`
	if err := os.WriteFile(path, []byte(html), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	vs := &VectorStore{}
	content, err := vs.extractURLHTMLWithDefuddle(context.Background(), path, "https://example.test/article")
	if err != nil {
		t.Fatalf("extractURLHTMLWithDefuddle() error = %v, want nil", err)
	}
	if !strings.Contains(content, "이 문장은 본문입니다.") {
		t.Fatalf("extractURLHTMLWithDefuddle() content = %q, want article body", content)
	}
	if strings.Contains(content, "메뉴") || strings.Contains(content, "꼬리말") {
		t.Fatalf("extractURLHTMLWithDefuddle() content = %q, want clutter removed", content)
	}
}

func TestDetectDownloadedDocumentExtFromPDFContentType(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "download")
	if err := os.WriteFile(path, []byte("<html></html>"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	ext := detectDownloadedDocumentExt("https://example.test/view?id=1", "application/pdf; charset=binary", path)
	if ext != ".pdf" {
		t.Fatalf("detectDownloadedDocumentExt() = %q, want .pdf", ext)
	}
}

func TestDetectDownloadedDocumentExtFromURLPath(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "download")
	if err := os.WriteFile(path, []byte("not pdf"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	ext := detectDownloadedDocumentExt("https://example.test/files/report.pdf?download=1", "application/octet-stream", path)
	if ext != ".pdf" {
		t.Fatalf("detectDownloadedDocumentExt() = %q, want .pdf", ext)
	}
}

func TestDetectDownloadedDocumentExtFromPDFMagic(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "download")
	if err := os.WriteFile(path, []byte("%PDF-1.7 fake"), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	ext := detectDownloadedDocumentExt("https://example.test/download?id=1", "application/octet-stream", path)
	if ext != ".pdf" {
		t.Fatalf("detectDownloadedDocumentExt() = %q, want .pdf", ext)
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
