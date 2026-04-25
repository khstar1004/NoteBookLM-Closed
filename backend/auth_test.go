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
	if resp.User.HashID != "" {
		t.Fatalf("response user hash_id = %q, want empty when ENABLE_HASH_ID_API=false", resp.User.HashID)
	}

	setCookies := rec.Header().Values("Set-Cookie")
	if len(setCookies) == 0 {
		t.Fatal("Set-Cookie header is empty")
	}

	var foundSessionCookie bool
	for _, header := range setCookies {
		if strings.Contains(header, authCookieName+"=") {
			foundSessionCookie = true
			if !strings.Contains(header, "HttpOnly") {
				t.Fatalf("session cookie = %q, want HttpOnly", header)
			}
		}
	}

	if !foundSessionCookie {
		t.Fatalf("Set-Cookie headers = %v, want %s cookie", setCookies, authCookieName)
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

func TestHandleLogoutClearsSessionCookie(t *testing.T) {
	gin.SetMode(gin.TestMode)

	authHandler := NewAuthHandler(Config{JWTSecret: "test-secret"}, newTestStore(t))
	router := gin.New()
	router.POST("/auth/logout", authHandler.HandleLogout)

	req := httptest.NewRequest(http.MethodPost, "/auth/logout", nil)
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d", rec.Code, http.StatusOK)
	}

	setCookies := rec.Header().Values("Set-Cookie")
	if len(setCookies) == 0 {
		t.Fatal("Set-Cookie header is empty")
	}

	var cleared bool
	for _, header := range setCookies {
		if strings.Contains(header, authCookieName+"=") && strings.Contains(header, "Max-Age=0") {
			cleared = true
			break
		}
	}

	if !cleared {
		t.Fatalf("Set-Cookie headers = %v, want cleared %s cookie", setCookies, authCookieName)
	}
}

func TestAuthMiddlewareAcceptsSessionCookie(t *testing.T) {
	gin.SetMode(gin.TestMode)

	const userID = "cookie-user"
	token, err := GenerateJWT(userID, "test-secret")
	if err != nil {
		t.Fatalf("GenerateJWT() error = %v", err)
	}

	router := gin.New()
	router.Use(AuthMiddleware("test-secret"))
	router.GET("/protected", func(c *gin.Context) {
		c.JSON(http.StatusOK, gin.H{"user_id": c.GetString("user_id")})
	})

	req := httptest.NewRequest(http.MethodGet, "/protected", nil)
	req.AddCookie(&http.Cookie{Name: authCookieName, Value: token})
	rec := httptest.NewRecorder()

	router.ServeHTTP(rec, req)

	if rec.Code != http.StatusOK {
		t.Fatalf("ServeHTTP() status = %d, want %d, body = %s", rec.Code, http.StatusOK, rec.Body.String())
	}

	var resp struct {
		UserID string `json:"user_id"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal() error = %v", err)
	}

	if resp.UserID != userID {
		t.Fatalf("response user_id = %q, want %q", resp.UserID, userID)
	}
}

func TestHandleLocalLoginIncludesHashIDWhenEnabled(t *testing.T) {
	gin.SetMode(gin.TestMode)

	store := newTestStore(t)
	if _, err := store.EnsureLocalUser(context.Background(), "admin", "dlsrhdwlsmd", "admin"); err != nil {
		t.Fatalf("EnsureLocalUser() error = %v", err)
	}

	authHandler := NewAuthHandler(Config{JWTSecret: "test-secret", EnableHashIDAPI: true}, store)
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
		User User `json:"user"`
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &resp); err != nil {
		t.Fatalf("json.Unmarshal() error = %v", err)
	}

	if resp.User.HashID == "" {
		t.Fatal("response user hash_id is empty, want hash_id when ENABLE_HASH_ID_API=true")
	}
}
