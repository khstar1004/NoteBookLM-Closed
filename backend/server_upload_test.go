package backend

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"testing"
)

func TestValidateUploadedSourceFileRejectsUnreadablePDF(t *testing.T) {
	server := &Server{vectorStore: &VectorStore{}}

	original := uploadValidationExtractDocument
	uploadValidationExtractDocument = func(vs *VectorStore, ctx context.Context, path string) (string, error) {
		return "", errors.New("pdf text extraction produced unreadable cid dump")
	}
	defer func() {
		uploadValidationExtractDocument = original
	}()

	err := server.validateUploadedSourceFile(context.Background(), "file", filepath.Join(t.TempDir(), "broken.pdf"))
	if err == nil {
		t.Fatal("validateUploadedSourceFile() error = nil, want upload rejection")
	}
	if !strings.Contains(err.Error(), "PDF 파일은 업로드할 수 없습니다") {
		t.Fatalf("validateUploadedSourceFile() error = %q, want PDF rejection guidance", err.Error())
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
