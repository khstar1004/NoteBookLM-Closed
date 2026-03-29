package backend

import "testing"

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
