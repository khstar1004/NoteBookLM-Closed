package backend

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

type assetTestFixture struct {
	router   *gin.Engine
	store    *Store
	cfg      Config
	owner    *User
	notebook *Notebook
	server   *Server
}

func newAssetTestFixture(t *testing.T) *assetTestFixture {
	t.Helper()

	gin.SetMode(gin.TestMode)

	store := newTestStore(t)
	ctx := context.Background()

	owner := &User{Email: "asset-owner@example.com", Name: "Owner", Provider: "test"}
	if err := store.CreateUser(ctx, owner); err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}

	notebook, err := store.CreateNotebook(ctx, owner.ID, "asset notebook", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook() error = %v", err)
	}

	cfg := Config{JWTSecret: "asset-secret"}
	srv := &Server{
		cfg:   cfg,
		store: NewCachedStore(store, time.Minute),
	}

	router := gin.New()
	router.GET("/api/files/sources/:sourceId/:filename", OptionalAuthMiddleware(cfg.JWTSecret), srv.handleServeSourceFile)
	router.GET("/api/files/notes/:noteId/:assetKey/:filename", OptionalAuthMiddleware(cfg.JWTSecret), srv.handleServeNoteAsset)

	api := router.Group("/api")
	api.Use(AuthMiddleware(cfg.JWTSecret))
	api.GET("/sources/:id", srv.handleGetSourceByID)
	notebooks := api.Group("/notebooks")
	notebooks.GET("/:id/notes/:noteId", srv.handleGetNote)

	return &assetTestFixture{
		router:   router,
		store:    store,
		cfg:      cfg,
		owner:    owner,
		notebook: notebook,
		server:   srv,
	}
}

func (f *assetTestFixture) authedRequest(t *testing.T, method, path, body string) *http.Request {
	t.Helper()

	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}

	token, err := GenerateJWT(f.owner.ID, f.cfg.JWTSecret)
	if err != nil {
		t.Fatalf("GenerateJWT() error = %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)

	return req
}

func createNotebookAssetFile(t *testing.T, userID, fileName, content string) {
	t.Helper()

	assetDir := filepath.Join(".", "data", "uploads", userID)
	if err := os.MkdirAll(assetDir, 0755); err != nil {
		t.Fatalf("MkdirAll() error = %v", err)
	}
	assetPath := filepath.Join(assetDir, fileName)
	if err := os.WriteFile(assetPath, []byte(content), 0644); err != nil {
		t.Fatalf("WriteFile() error = %v", err)
	}

	t.Cleanup(func() {
		_ = os.RemoveAll(assetDir)
	})
}

func TestHandleGetSourceByIDNormalizesFileURLAndMetadata(t *testing.T) {
	fixture := newAssetTestFixture(t)
	ctx := context.Background()

	source := &Source{
		NotebookID: fixture.notebook.ID,
		Name:       "manual",
		Type:       "pdf",
		FileName:   "manual.pdf",
		Status:     "completed",
		Metadata: map[string]interface{}{
			internalSourcePathKey: "./data/uploads/manual.pdf",
			internalSourceUserKey: fixture.owner.ID,
			legacySourcePathKey:   "./legacy/manual.pdf",
			legacySourceUserKey:   "legacy-user",
			"visible_label":       "keep-me",
		},
	}
	if err := fixture.store.CreateSource(ctx, source); err != nil {
		t.Fatalf("CreateSource() error = %v", err)
	}

	rec := httptest.NewRecorder()
	req := fixture.authedRequest(t, http.MethodGet, "/api/sources/"+source.ID, "")
	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}

	var got Source
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("json.Unmarshal() error = %v", err)
	}

	if got.FileURL != buildSourceFileURL(source.ID, source.FileName) {
		t.Fatalf("file_url = %q, want %q", got.FileURL, buildSourceFileURL(source.ID, source.FileName))
	}
	if got.Metadata["visible_label"] != "keep-me" {
		t.Fatalf("visible metadata missing: %#v", got.Metadata)
	}
	if _, ok := got.Metadata[internalSourcePathKey]; ok {
		t.Fatalf("internal source path leaked: %#v", got.Metadata)
	}
	if _, ok := got.Metadata[internalSourceUserKey]; ok {
		t.Fatalf("internal source user leaked: %#v", got.Metadata)
	}
	if _, ok := got.Metadata[legacySourcePathKey]; ok {
		t.Fatalf("legacy source path leaked: %#v", got.Metadata)
	}
	if _, ok := got.Metadata[legacySourceUserKey]; ok {
		t.Fatalf("legacy source user leaked: %#v", got.Metadata)
	}
}

func TestHandleGetNoteNormalizesAssetURLsAndHidesInternalMetadata(t *testing.T) {
	fixture := newAssetTestFixture(t)
	ctx := context.Background()

	note := &Note{
		NotebookID: fixture.notebook.ID,
		Title:      "infograph",
		Type:       "infograph",
		Metadata: map[string]interface{}{
			"image_url":              "graphic.png",
			"slides":                 []string{"slide-1.png", ""},
			internalNoteAssetUserKey: fixture.owner.ID,
		},
	}
	if err := fixture.server.store.CreateNote(ctx, note); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	rec := httptest.NewRecorder()
	path := "/api/notebooks/" + fixture.notebook.ID + "/notes/" + note.ID
	req := fixture.authedRequest(t, http.MethodGet, path, "")
	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}

	var got Note
	if err := json.Unmarshal(rec.Body.Bytes(), &got); err != nil {
		t.Fatalf("json.Unmarshal() error = %v", err)
	}

	if got.Metadata["image_url"] != buildNoteAssetURL(note.ID, noteImageAssetKey, "graphic.png") {
		t.Fatalf("image_url = %v, want %q", got.Metadata["image_url"], buildNoteAssetURL(note.ID, noteImageAssetKey, "graphic.png"))
	}

	slides, ok := got.Metadata["slides"].([]interface{})
	if !ok || len(slides) != 2 {
		t.Fatalf("slides = %#v, want 2 entries", got.Metadata["slides"])
	}
	if slides[0] != buildNoteAssetURL(note.ID, buildNoteSlideAssetKey(0), "slide-1.png") {
		t.Fatalf("slides[0] = %v, want %q", slides[0], buildNoteAssetURL(note.ID, buildNoteSlideAssetKey(0), "slide-1.png"))
	}
	if slides[1] != "" {
		t.Fatalf("slides[1] = %v, want empty string", slides[1])
	}
	if _, ok := got.Metadata[internalNoteAssetUserKey]; ok {
		t.Fatalf("internal note asset user leaked: %#v", got.Metadata)
	}
}

func TestHandleServeSourceFileServesPublicAssetByID(t *testing.T) {
	fixture := newAssetTestFixture(t)
	ctx := context.Background()

	if _, err := fixture.store.SetNotebookPublic(ctx, fixture.notebook.ID, true); err != nil {
		t.Fatalf("SetNotebookPublic() error = %v", err)
	}

	source := &Source{
		NotebookID: fixture.notebook.ID,
		Name:       "deck",
		Type:       "pdf",
		FileName:   "deck.pdf",
		Status:     "completed",
	}
	if err := fixture.store.CreateSource(ctx, source); err != nil {
		t.Fatalf("CreateSource() error = %v", err)
	}
	createNotebookAssetFile(t, fixture.owner.ID, "deck.pdf", "source asset")

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, buildSourceFileURL(source.ID, source.FileName), nil)
	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}
	if body := rec.Body.String(); body != "source asset" {
		t.Fatalf("response body = %q, want %q", body, "source asset")
	}
	if got := rec.Header().Get("Cache-Control"); got != "public, max-age=3600" {
		t.Fatalf("Cache-Control = %q, want %q", got, "public, max-age=3600")
	}
}

func TestHandleServeNoteAssetRejectsFilenameMismatch(t *testing.T) {
	fixture := newAssetTestFixture(t)
	ctx := context.Background()

	note := &Note{
		NotebookID: fixture.notebook.ID,
		Title:      "graphic",
		Type:       "infograph",
		Metadata: map[string]interface{}{
			"image_url":              "graphic.png",
			internalNoteAssetUserKey: fixture.owner.ID,
		},
	}
	if err := fixture.server.store.CreateNote(ctx, note); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	rec := httptest.NewRecorder()
	path := "/api/files/notes/" + note.ID + "/" + noteImageAssetKey + "/other.png"
	req := fixture.authedRequest(t, http.MethodGet, path, "")
	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusNotFound, rec.Body.String())
	}
}

func TestListPublicNotebooksBuildsCoverImageURLWithNoteID(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	user := &User{Email: "public-cover@example.com", Name: "Owner", Provider: "test"}
	if err := store.CreateUser(ctx, user); err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}

	notebook, err := store.CreateNotebook(ctx, user.ID, "public notebook", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook() error = %v", err)
	}
	if _, err := store.SetNotebookPublic(ctx, notebook.ID, true); err != nil {
		t.Fatalf("SetNotebookPublic() error = %v", err)
	}

	note := &Note{
		NotebookID: notebook.ID,
		Title:      "cover",
		Type:       "infograph",
		Metadata: map[string]interface{}{
			"image_url": "cover.png",
		},
	}
	if err := store.CreateNote(ctx, note); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	notebooks, err := store.ListPublicNotebooks(ctx)
	if err != nil {
		t.Fatalf("ListPublicNotebooks() error = %v", err)
	}
	if len(notebooks) != 1 {
		t.Fatalf("ListPublicNotebooks() len = %d, want 1", len(notebooks))
	}
	if notebooks[0].CoverImageURL != buildNoteAssetURL(note.ID, noteImageAssetKey, "cover.png") {
		t.Fatalf("cover_image_url = %q, want %q", notebooks[0].CoverImageURL, buildNoteAssetURL(note.ID, noteImageAssetKey, "cover.png"))
	}
}
