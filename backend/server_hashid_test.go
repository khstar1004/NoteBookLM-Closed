package backend

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/gin-gonic/gin"
)

func TestSetupRoutesDisablesHashIDAPIByDefault(t *testing.T) {
	gin.SetMode(gin.TestMode)

	srv := &Server{
		cfg:  Config{JWTSecret: "test-secret"},
		http: gin.New(),
	}

	srv.setupRoutes()

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/notebooks", nil)
	srv.http.ServeHTTP(rec, req)

	if rec.Code != http.StatusNotFound {
		t.Fatalf("ServeHTTP() status = %d, want %d", rec.Code, http.StatusNotFound)
	}
}

func TestSetupRoutesEnablesHashIDAPIWhenConfigured(t *testing.T) {
	gin.SetMode(gin.TestMode)

	srv := &Server{
		cfg:  Config{JWTSecret: "test-secret", EnableHashIDAPI: true},
		http: gin.New(),
	}

	srv.setupRoutes()

	rec := httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodGet, "/api/v1/notebooks", nil)
	srv.http.ServeHTTP(rec, req)

	if rec.Code != http.StatusUnauthorized {
		t.Fatalf("ServeHTTP() status = %d, want %d", rec.Code, http.StatusUnauthorized)
	}
}
