package backend

import (
	"strings"
	"testing"
)

func TestValidateConfigAllowsOllamaWithoutOpenAIKey(t *testing.T) {
	cfg := Config{
		OllamaBaseURL:   "http://localhost:11434",
		VectorStoreType: "sqlite",
	}

	if err := ValidateConfig(cfg); err != nil {
		t.Fatalf("ValidateConfig() error = %v, want nil", err)
	}

	if !cfg.IsOllama() {
		t.Fatalf("IsOllama() = false, want true")
	}

	if got := cfg.GetBaseURL(); got != "http://localhost:11434" {
		t.Fatalf("GetBaseURL() = %q, want %q", got, "http://localhost:11434")
	}
}

func TestValidateConfigAllowsOpenAI(t *testing.T) {
	cfg := Config{
		OpenAIAPIKey:    "sk-test",
		OpenAIBaseURL:   "https://api.openai.com/v1",
		VectorStoreType: "sqlite",
	}

	if err := ValidateConfig(cfg); err != nil {
		t.Fatalf("ValidateConfig() error = %v, want nil", err)
	}

	if cfg.IsOllama() {
		t.Fatalf("IsOllama() = true, want false")
	}

	if got := cfg.GetBaseURL(); got != "https://api.openai.com/v1" {
		t.Fatalf("GetBaseURL() = %q, want %q", got, "https://api.openai.com/v1")
	}
}

func TestValidateConfigRejectsInsecureDefaultsOnPublicHost(t *testing.T) {
	cfg := Config{
		ServerHost:         "0.0.0.0",
		OllamaBaseURL:      "http://localhost:11434",
		VectorStoreType:    "sqlite",
		JWTSecret:          defaultJWTSecret,
		LocalAdminPassword: defaultLocalAdminPassword,
	}

	err := ValidateConfig(cfg)
	if err == nil {
		t.Fatal("ValidateConfig() error = nil, want rejection for insecure public host defaults")
	}
	if !strings.Contains(err.Error(), "JWT_SECRET") {
		t.Fatalf("ValidateConfig() error = %q, want JWT_SECRET guidance", err)
	}
}

func TestValidateConfigAllowsLocalhostWithWarnings(t *testing.T) {
	cfg := Config{
		ServerHost:         "127.0.0.1",
		OllamaBaseURL:      "http://localhost:11434",
		VectorStoreType:    "sqlite",
		JWTSecret:          defaultJWTSecret,
		LocalAdminPassword: defaultLocalAdminPassword,
	}

	if err := ValidateConfig(cfg); err != nil {
		t.Fatalf("ValidateConfig() error = %v, want nil", err)
	}

	warnings := cfg.SecurityWarnings()
	if len(warnings) < 2 {
		t.Fatalf("SecurityWarnings() = %v, want warnings for insecure defaults", warnings)
	}
}
