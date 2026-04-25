package backend

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
)

type accessTestFixture struct {
	router         *gin.Engine
	store          *Store
	cfg            Config
	owner          *User
	attacker       *User
	ownerNotebook  *Notebook
	secondNotebook *Notebook
	ownerNote      *Note
	ownerSession   *ChatSession
}

func newAccessTestFixture(t *testing.T) *accessTestFixture {
	t.Helper()

	gin.SetMode(gin.TestMode)

	store := newTestStore(t)
	ctx := context.Background()

	owner := &User{Email: "owner@example.com", Name: "Owner", Provider: "test"}
	if err := store.CreateUser(ctx, owner); err != nil {
		t.Fatalf("CreateUser(owner) error = %v", err)
	}

	attacker := &User{Email: "attacker@example.com", Name: "Attacker", Provider: "test"}
	if err := store.CreateUser(ctx, attacker); err != nil {
		t.Fatalf("CreateUser(attacker) error = %v", err)
	}

	ownerNotebook, err := store.CreateNotebook(ctx, owner.ID, "owner notebook", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook(owner) error = %v", err)
	}

	secondNotebook, err := store.CreateNotebook(ctx, owner.ID, "second notebook", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook(second) error = %v", err)
	}

	ownerNote := &Note{
		NotebookID: secondNotebook.ID,
		Title:      "private note",
		Content:    "secret",
		Type:       "summary",
	}
	if err := store.CreateNote(ctx, ownerNote); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	ownerSession, err := store.CreateChatSession(ctx, ownerNotebook.ID, "owner session")
	if err != nil {
		t.Fatalf("CreateChatSession() error = %v", err)
	}

	cfg := Config{JWTSecret: "test-secret"}
	srv := &Server{
		cfg:   cfg,
		store: NewCachedStore(store, time.Minute),
	}

	router := gin.New()
	api := router.Group("/api")
	api.Use(AuthMiddleware(cfg.JWTSecret))
	notebooks := api.Group("/notebooks")
	{
		notebooks.GET("/:id/notes", srv.handleListNotes)
		notebooks.GET("/:id/notes/:noteId/export", srv.handleExportNote)
		notebooks.POST("/:id/notes", srv.handleCreateNote)
		notebooks.PUT("/:id/notes/:noteId", srv.handleUpdateNote)
		notebooks.DELETE("/:id/notes/:noteId", srv.handleDeleteNote)
		notebooks.POST("/:id/transform", srv.handleTransform)
		notebooks.GET("/:id/chat/sessions", srv.handleListChatSessions)
		notebooks.POST("/:id/chat/sessions", srv.handleCreateChatSession)
		notebooks.GET("/:id/chat/sessions/:sessionId", srv.handleGetChatSession)
		notebooks.DELETE("/:id/chat/sessions/:sessionId", srv.handleDeleteChatSession)
		notebooks.POST("/:id/chat/sessions/:sessionId/messages", srv.handleSendMessage)
		notebooks.POST("/:id/chat", srv.handleChat)
		notebooks.GET("/:id/overview", srv.handleNotebookOverview)
	}

	return &accessTestFixture{
		router:         router,
		store:          store,
		cfg:            cfg,
		owner:          owner,
		attacker:       attacker,
		ownerNotebook:  ownerNotebook,
		secondNotebook: secondNotebook,
		ownerNote:      ownerNote,
		ownerSession:   ownerSession,
	}
}

func (f *accessTestFixture) authedRequest(t *testing.T, method, path, body, userID string) *http.Request {
	t.Helper()

	req := httptest.NewRequest(method, path, strings.NewReader(body))
	if body != "" {
		req.Header.Set("Content-Type", "application/json")
	}

	token, err := GenerateJWT(userID, f.cfg.JWTSecret)
	if err != nil {
		t.Fatalf("GenerateJWT() error = %v", err)
	}
	req.Header.Set("Authorization", "Bearer "+token)

	return req
}

func TestHandleListNotesRequiresNotebookAccess(t *testing.T) {
	t.Parallel()

	fixture := newAccessTestFixture(t)
	rec := httptest.NewRecorder()
	req := fixture.authedRequest(t, http.MethodGet, "/api/notebooks/"+fixture.ownerNotebook.ID+"/notes", "", fixture.attacker.ID)

	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
}

func TestHandleGetChatSessionRequiresNotebookAccess(t *testing.T) {
	t.Parallel()

	fixture := newAccessTestFixture(t)
	rec := httptest.NewRecorder()
	path := "/api/notebooks/" + fixture.ownerNotebook.ID + "/chat/sessions/" + fixture.ownerSession.ID
	req := fixture.authedRequest(t, http.MethodGet, path, "", fixture.attacker.ID)

	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
}

func TestHandleDeleteNoteRejectsRouteNotebookMismatch(t *testing.T) {
	t.Parallel()

	fixture := newAccessTestFixture(t)
	rec := httptest.NewRecorder()
	path := "/api/notebooks/" + fixture.ownerNotebook.ID + "/notes/" + fixture.ownerNote.ID
	req := fixture.authedRequest(t, http.MethodDelete, path, "", fixture.owner.ID)

	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusNotFound, rec.Body.String())
	}

	if _, err := fixture.store.GetNote(context.Background(), fixture.ownerNote.ID); err != nil {
		t.Fatalf("GetNote() error = %v, want note to remain", err)
	}
}

func TestHandleExportNoteRequiresNotebookAccess(t *testing.T) {
	t.Parallel()

	fixture := newAccessTestFixture(t)
	rec := httptest.NewRecorder()
	path := "/api/notebooks/" + fixture.secondNotebook.ID + "/notes/" + fixture.ownerNote.ID + "/export"
	req := fixture.authedRequest(t, http.MethodGet, path, "", fixture.attacker.ID)

	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
}

func TestHandleUpdateNoteRejectsRouteNotebookMismatch(t *testing.T) {
	t.Parallel()

	fixture := newAccessTestFixture(t)
	rec := httptest.NewRecorder()
	path := "/api/notebooks/" + fixture.ownerNotebook.ID + "/notes/" + fixture.ownerNote.ID
	body := `{"title":"updated title","content":"updated content","metadata":{"pinned":true}}`
	req := fixture.authedRequest(t, http.MethodPut, path, body, fixture.owner.ID)

	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusNotFound, rec.Body.String())
	}

	note, err := fixture.store.GetNote(context.Background(), fixture.ownerNote.ID)
	if err != nil {
		t.Fatalf("GetNote() error = %v, want note to remain", err)
	}
	if note.Title != fixture.ownerNote.Title || note.Content != fixture.ownerNote.Content {
		t.Fatalf("note mutated unexpectedly: got title=%q content=%q", note.Title, note.Content)
	}
}

func TestHandleTransformRequiresNotebookAccess(t *testing.T) {
	t.Parallel()

	fixture := newAccessTestFixture(t)
	rec := httptest.NewRecorder()
	path := "/api/notebooks/" + fixture.ownerNotebook.ID + "/transform"
	req := fixture.authedRequest(t, http.MethodPost, path, `{"type":"summary"}`, fixture.attacker.ID)

	fixture.router.ServeHTTP(rec, req)

	if rec.Code != http.StatusForbidden {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusForbidden, rec.Body.String())
	}
}
