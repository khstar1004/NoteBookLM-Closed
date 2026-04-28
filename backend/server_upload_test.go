package backend

import (
	"context"
	"errors"
	"path/filepath"
	"testing"
)

func TestValidateUploadedSourceFileAllowsUnreadablePDFForBackgroundProcessing(t *testing.T) {
	server := &Server{vectorStore: &VectorStore{}}

	original := uploadValidationExtractDocument
	uploadValidationExtractDocument = func(vs *VectorStore, ctx context.Context, path string) (string, error) {
		t.Fatal("upload validation should not extract documents")
		return "", errors.New("pdf text extraction produced unreadable cid dump")
	}
	defer func() {
		uploadValidationExtractDocument = original
	}()

	if err := server.validateUploadedSourceFile(context.Background(), "file", filepath.Join(t.TempDir(), "broken.pdf")); err != nil {
		t.Fatalf("validateUploadedSourceFile() error = %v, want nil", err)
	}
}

func TestValidateUploadedSourceFileSkipsPlainText(t *testing.T) {
	server := &Server{vectorStore: &VectorStore{}}

	original := uploadValidationExtractDocument
	uploadValidationExtractDocument = func(vs *VectorStore, ctx context.Context, path string) (string, error) {
		t.Fatal("uploadValidationExtractDocument should not be called for plain text files")
		return "", nil
	}
	defer func() {
		uploadValidationExtractDocument = original
	}()

	if err := server.validateUploadedSourceFile(context.Background(), "file", filepath.Join(t.TempDir(), "notes.txt")); err != nil {
		t.Fatalf("validateUploadedSourceFile() error = %v, want nil", err)
	}
}

func TestSourceNeedsPDFReextractDetectsPlaceholder(t *testing.T) {
	source := Source{
		Name:    "broken.pdf",
		Content: unreadablePDFPlaceholder("broken.pdf"),
	}

	if !sourceNeedsPDFReextract(source) {
		t.Fatal("sourceNeedsPDFReextract() = false, want true")
	}
}

func TestSourceNeedsPDFReextractSkipsReadablePDF(t *testing.T) {
	source := Source{
		Name:    "readable.pdf",
		Content: "대한민국 국방부 문서 본문",
	}

	if sourceNeedsPDFReextract(source) {
		t.Fatal("sourceNeedsPDFReextract() = true, want false")
	}
}
