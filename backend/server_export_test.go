package backend

import (
	"archive/zip"
	"bytes"
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

func newExportTestRouter(t *testing.T, srv *Server, secret string) *gin.Engine {
	t.Helper()

	gin.SetMode(gin.TestMode)
	router := gin.New()

	api := router.Group("/api")
	api.Use(AuthMiddleware(secret))

	notebooks := api.Group("/notebooks")
	notebooks.GET("/:id/notes/:noteId/export", srv.handleExportNote)

	public := router.Group("/public")
	public.GET("/notebooks/:token/notes/:noteId/export", srv.handleExportPublicNote)

	return router
}

func newExportTestToken(t *testing.T, userID, secret string) string {
	t.Helper()

	token, err := GenerateJWT(userID, secret)
	if err != nil {
		t.Fatalf("GenerateJWT() error = %v", err)
	}
	return token
}

func TestHandleExportNoteReturnsMarkdown(t *testing.T) {
	store := newTestStore(t)
	cached := NewCachedStore(store, time.Minute)
	ctx := context.Background()

	user := &User{Email: "export-md@example.com", Name: "Exporter", Provider: "test"}
	if err := cached.CreateUser(ctx, user); err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}

	notebook, err := cached.CreateNotebook(ctx, user.ID, "exports", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook() error = %v", err)
	}

	note := &Note{
		NotebookID: notebook.ID,
		Title:      "요약 보고서",
		Content:    "# heading\n\nbody",
		Type:       "summary",
	}
	if err := cached.CreateNote(ctx, note); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	secret := "test-secret"
	srv := &Server{
		cfg:   Config{JWTSecret: secret},
		store: cached,
	}
	router := newExportTestRouter(t, srv, secret)

	path := "/api/notebooks/" + notebook.ID + "/notes/" + note.ID + "/export"
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("Authorization", "Bearer "+newExportTestToken(t, user.ID, secret))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); !strings.Contains(got, "text/markdown") {
		t.Fatalf("Content-Type = %q, want markdown", got)
	}
	if got := rec.Header().Get("Content-Disposition"); !strings.Contains(got, "attachment") || !strings.Contains(got, ".md") {
		t.Fatalf("Content-Disposition = %q, want markdown attachment", got)
	}
	if rec.Body.String() != note.Content {
		t.Fatalf("response body = %q, want %q", rec.Body.String(), note.Content)
	}
}

func TestHandleExportPPTNoteReturnsZip(t *testing.T) {
	cwd, err := os.Getwd()
	if err != nil {
		t.Fatalf("Getwd() error = %v", err)
	}

	tempRoot := t.TempDir()
	if err := os.Chdir(tempRoot); err != nil {
		t.Fatalf("Chdir() error = %v", err)
	}
	t.Cleanup(func() {
		_ = os.Chdir(cwd)
	})

	store := newTestStore(t)
	cached := NewCachedStore(store, time.Minute)
	ctx := context.Background()

	user := &User{Email: "export-ppt@example.com", Name: "Exporter", Provider: "test"}
	if err := cached.CreateUser(ctx, user); err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}

	notebook, err := cached.CreateNotebook(ctx, user.ID, "ppt exports", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook() error = %v", err)
	}

	assetDir := filepath.Join(tempRoot, "data", "uploads", user.ID)
	if err := os.MkdirAll(assetDir, 0755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	if err := os.WriteFile(filepath.Join(assetDir, "slide-1.png"), []byte("slide-one"), 0644); err != nil {
		t.Fatalf("WriteFile(slide-1.png) error = %v", err)
	}
	if err := os.WriteFile(filepath.Join(assetDir, "slide-2.png"), []byte("slide-two"), 0644); err != nil {
		t.Fatalf("WriteFile(slide-2.png) error = %v", err)
	}

	note := &Note{
		NotebookID: notebook.ID,
		Title:      "전략 브리핑",
		Content:    "# Slide 1\n\n핵심 메시지",
		Type:       "ppt",
		Metadata: map[string]interface{}{
			"slides": []string{
				"/api/files/slide-1.png",
				"/api/files/slide-2.png",
			},
			"slide_count": 2,
		},
	}
	if err := cached.CreateNote(ctx, note); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	secret := "test-secret"
	srv := &Server{
		cfg:   Config{JWTSecret: secret},
		store: cached,
	}
	router := newExportTestRouter(t, srv, secret)

	path := "/api/notebooks/" + notebook.ID + "/notes/" + note.ID + "/export"
	req := httptest.NewRequest(http.MethodGet, path, nil)
	req.Header.Set("Authorization", "Bearer "+newExportTestToken(t, user.ID, secret))
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	if got := rec.Header().Get("Content-Type"); !strings.Contains(got, "application/zip") {
		t.Fatalf("Content-Type = %q, want zip", got)
	}

	zipReader, err := zip.NewReader(bytes.NewReader(rec.Body.Bytes()), int64(rec.Body.Len()))
	if err != nil {
		t.Fatalf("zip.NewReader() error = %v", err)
	}

	files := make(map[string]string, len(zipReader.File))
	for _, file := range zipReader.File {
		reader, err := file.Open()
		if err != nil {
			t.Fatalf("file.Open(%q) error = %v", file.Name, err)
		}
		content, err := io.ReadAll(reader)
		_ = reader.Close()
		if err != nil {
			t.Fatalf("io.ReadAll(%q) error = %v", file.Name, err)
		}
		files[file.Name] = string(content)
	}

	if got := files["deck.md"]; got != note.Content {
		t.Fatalf("deck.md = %q, want %q", got, note.Content)
	}
	if got := files["slides/slide-01.png"]; got != "slide-one" {
		t.Fatalf("slides/slide-01.png = %q, want %q", got, "slide-one")
	}
	if got := files["slides/slide-02.png"]; got != "slide-two" {
		t.Fatalf("slides/slide-02.png = %q, want %q", got, "slide-two")
	}
	if metadata := files["metadata.json"]; !strings.Contains(metadata, "\"slide_count\": 2") {
		t.Fatalf("metadata.json = %q, want slide_count metadata", metadata)
	}
}
