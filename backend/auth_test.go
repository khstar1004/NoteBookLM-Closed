package backend

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"

	"github.com/gin-gonic/gin"
)

func newTestStore(t *testing.T) *Store {
	t.Helper()

	store, err := NewStore(Config{
		StorePath: filepath.Join(t.TempDir(), "test.db"),
	})
	if err != nil {
		t.Fatalf("NewStore() error = %v", err)
	}

	t.Cleanup(func() {
		_ = store.Close()
	})

	return store
}

func TestEnsureLocalUserUpdatesPassword(t *testing.T) {
	store := newTestStore(t)
	ctx := context.Background()

	firstUser, err := store.EnsureLocalUser(ctx, "admin", "first-password", "admin")
	if err != nil {
		t.Fatalf("EnsureLocalUser() first error = %v", err)
	}

	if _, err := store.AuthenticateLocalUser(ctx, "admin", "first-password"); err != nil {
		t.Fatalf("AuthenticateLocalUser() first password error = %v", err)
	}

	secondUser, err := store.EnsureLocalUser(ctx, "admin", "second-password", "admin")
	if err != nil {
		t.Fatalf("EnsureLocalUser() second error = %v", err)
	}

	if firstUser.ID != secondUser.ID {
		t.Fatalf("EnsureLocalUser() changed user ID: %q != %q", firstUser.ID, secondUser.ID)
	}

	if _, err := store.AuthenticateLocalUser(ctx, "admin", "first-password"); err == nil {
		t.Fatal("AuthenticateLocalUser() old password unexpectedly succeeded")
	}

	updatedUser, err := store.AuthenticateLocalUser(ctx, "admin", "second-password")
	if err != nil {
		t.Fatalf("AuthenticateLocalUser() updated password error = %v", err)
	}

	if updatedUser.Provider != "local" {
		t.Fatalf("AuthenticateLocalUser() provider = %q, want %q", updatedUser.Provider, "local")
	}
}

func TestHandleLocalLogin(t *testing.T) {
	gin.SetMode(gin.TestMode)

	store := newTestStore(t)
	if _, err := store.EnsureLocalUser(context.Background(), "admin", "dlsrhdwlsmd", "admin"); err != nil {
		t.Fatalf("EnsureLocalUser() error = %v", err)
	}

	authHandler := NewAuthHandler(Config{JWTSecret: "test-secret"}, store)
	router := gin.New()
	router.POST("/auth/login", authHandler.HandleLocalLogin)

	req := httptest.NewRequest(http.MethodPost, "/auth/login", strings.NewReader(`{"id":"admin","password":"dlsrhdwlsmd"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}

	var resp struct {
		Token string `json:"token"`
		User  User   `json:"user"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal() error = %v", err)
	}

	if resp.Token == "" {
		t.Fatal("response token is empty")
	}
	if resp.User.Email != "admin" {
		t.Fatalf("response user email = %q, want %q", resp.User.Email, "admin")
	}
	if resp.User.Provider != "local" {
		t.Fatalf("response user provider = %q, want %q", resp.User.Provider, "local")
	}
}

func TestHandleLocalLoginRejectsInvalidPassword(t *testing.T) {
	gin.SetMode(gin.TestMode)

	store := newTestStore(t)
	if _, err := store.EnsureLocalUser(context.Background(), "admin", "dlsrhdwlsmd", "admin"); err != nil {
		t.Fatalf("EnsureLocalUser() error = %v", err)
	}

	authHandler := NewAuthHandler(Config{JWTSecret: "test-secret"}, store)
	router := gin.New()
	router.POST("/auth/login", authHandler.HandleLocalLogin)

	req := httptest.NewRequest(http.MethodPost, "/auth/login", strings.NewReader(`{"id":"admin","password":"wrong-password"}`))
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusUnauthorized, rec.Body.String())
	}
}
