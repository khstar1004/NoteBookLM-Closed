package backend

import (
	"os"
	"strings"
	"testing"
)

func TestValidateConfigAllowsOllamaWithoutOpenAIKey(t *testing.T) {
	cfg := Config{
		OllamaBaseURL:   "http://localhost:11434",
		OllamaModel:     "qwen3.5:9b",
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

func TestLoadConfigDefaultsToLocalQwenOllama(t *testing.T) {
	for _, key := range []string{
		"LLM_MODE",
		"OLLAMA_BASE_URL",
		"OLLAMA_MODEL",
		"OPENAI_API_KEY",
		"OPENAI_BASE_URL",
	} {
		t.Setenv(key, "")
	}

	cfg := LoadConfig()

	if got := cfg.EffectiveLLMMode(); got != "ollama" {
		t.Fatalf("EffectiveLLMMode() = %q, want %q", got, "ollama")
	}
	if got := cfg.OllamaBaseURL; got != defaultOllamaBaseURL {
		t.Fatalf("OllamaBaseURL = %q, want %q", got, defaultOllamaBaseURL)
	}
	if got := cfg.OllamaModel; got != defaultOllamaModel {
		t.Fatalf("OllamaModel = %q, want %q", got, defaultOllamaModel)
	}
	if cfg.OllamaThink {
		t.Fatal("OllamaThink = true, want false")
	}
	if got := cfg.OllamaNumPredict; got != defaultOllamaNumPredict {
		t.Fatalf("OllamaNumPredict = %d, want %d", got, defaultOllamaNumPredict)
	}
	if got := cfg.LLMLabel(); got != "qwen3.5:9b (Ollama)" {
		t.Fatalf("LLMLabel() = %q, want %q", got, "qwen3.5:9b (Ollama)")
	}
}

func TestValidateConfigAllowsOpenAI(t *testing.T) {
	cfg := Config{
		LLMMode:         "openai",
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

func TestValidateConfigAllowsLocalHTTP(t *testing.T) {
	cfg := Config{
		LLMMode:         "local_http",
		LocalLLMBaseURL: "http://127.0.0.1:8001/v1",
		LocalLLMModel:   "gpt-oss-20b",
		VectorStoreType: "sqlite",
	}

	if err := ValidateConfig(cfg); err != nil {
		t.Fatalf("ValidateConfig() error = %v, want nil", err)
	}

	if got := cfg.EffectiveLLMMode(); got != "local_http" {
		t.Fatalf("EffectiveLLMMode() = %q, want %q", got, "local_http")
	}

	if got := cfg.GetBaseURL(); got != "http://127.0.0.1:8001/v1" {
		t.Fatalf("GetBaseURL() = %q, want %q", got, "http://127.0.0.1:8001/v1")
	}
}

func TestValidateConfigAllowsCodexCLI(t *testing.T) {
	executable, err := os.CreateTemp(t.TempDir(), "codex-*.exe")
	if err != nil {
		t.Fatalf("CreateTemp() error = %v", err)
	}
	executable.Close()

	cfg := Config{
		LLMMode:              "codex_cli",
		CodexCLIPath:         executable.Name(),
		CodexModel:           "gpt-5.2",
		CodexReasoningEffort: "xhigh",
		CodexWorkDir:         t.TempDir(),
		VectorStoreType:      "sqlite",
	}

	if err := ValidateConfig(cfg); err != nil {
		t.Fatalf("ValidateConfig() error = %v, want nil", err)
	}

	if got := cfg.EffectiveLLMMode(); got != "codex_cli" {
		t.Fatalf("EffectiveLLMMode() = %q, want %q", got, "codex_cli")
	}
}

func TestValidateConfigRejectsInvalidCodexSimpleQAReasoning(t *testing.T) {
	executable, err := os.CreateTemp(t.TempDir(), "codex-*.exe")
	if err != nil {
		t.Fatalf("CreateTemp() error = %v", err)
	}
	executable.Close()

	cfg := Config{
		LLMMode:                "codex_cli",
		CodexCLIPath:           executable.Name(),
		CodexModel:             "gpt-5.2",
		CodexReasoningEffort:   "xhigh",
		CodexSimpleQAEnabled:   true,
		CodexSimpleQAReasoning: "turbo",
		CodexWorkDir:           t.TempDir(),
		VectorStoreType:        "sqlite",
	}

	err = ValidateConfig(cfg)
	if err == nil {
		t.Fatal("ValidateConfig() error = nil, want invalid simple QA reasoning rejection")
	}
	if !strings.Contains(err.Error(), "CODEX_SIMPLE_QA_REASONING_EFFORT") {
		t.Fatalf("ValidateConfig() error = %q, want CODEX_SIMPLE_QA_REASONING_EFFORT guidance", err)
	}
}

func TestValidateConfigRejectsInsecureDefaultsOnPublicHost(t *testing.T) {
	cfg := Config{
		ServerHost:         "0.0.0.0",
		OllamaBaseURL:      "http://localhost:11434",
		OllamaModel:        "qwen3.5:9b",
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
		OllamaModel:        "qwen3.5:9b",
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

func TestValidateConfigRejectsHashIDAPIOnPublicHost(t *testing.T) {
	cfg := Config{
		ServerHost:         "0.0.0.0",
		OllamaBaseURL:      "http://localhost:11434",
		OllamaModel:        "qwen3.5:9b",
		VectorStoreType:    "sqlite",
		JWTSecret:          "test-secret",
		LocalAdminPassword: "strong-password",
		EnableHashIDAPI:    true,
	}

	err := ValidateConfig(cfg)
	if err == nil {
		t.Fatal("ValidateConfig() error = nil, want rejection for ENABLE_HASH_ID_API on public host")
	}
	if !strings.Contains(err.Error(), "ENABLE_HASH_ID_API") {
		t.Fatalf("ValidateConfig() error = %q, want ENABLE_HASH_ID_API guidance", err)
	}
}

func TestSecurityWarningsIncludeHashIDAPI(t *testing.T) {
	cfg := Config{
		ServerHost:      "127.0.0.1",
		OllamaBaseURL:   "http://localhost:11434",
		OllamaModel:     "qwen3.5:9b",
		VectorStoreType: "sqlite",
		EnableHashIDAPI: true,
	}

	warnings := cfg.SecurityWarnings()
	found := false
	for _, warning := range warnings {
		if strings.Contains(warning, "ENABLE_HASH_ID_API") {
			found = true
			break
		}
	}

	if !found {
		t.Fatalf("SecurityWarnings() = %v, want ENABLE_HASH_ID_API warning", warnings)
	}
}

func TestLoadConfigReadsGeminiImageAPIKey(t *testing.T) {
	t.Setenv("GEMINI_IMAGE_MODEL_API_KEY", "image-test-key")
	t.Setenv("GOOGLE_API_KEY", "legacy-text-key")
	t.Setenv("GEMINI_TEXT_API_KEY", "text-test-key")

	cfg := LoadConfig()

	if got := cfg.GeminiImageAPIKey; got != "image-test-key" {
		t.Fatalf("GeminiImageAPIKey = %q, want %q", got, "image-test-key")
	}
	if got := cfg.GeminiImageKey(); got != "image-test-key" {
		t.Fatalf("GeminiImageKey() = %q, want %q", got, "image-test-key")
	}
	if got := cfg.GeminiTextKey(); got != "text-test-key" {
		t.Fatalf("GeminiTextKey() = %q, want %q", got, "text-test-key")
	}
}

func TestLoadConfigFallsBackToGoogleAPIKeyForGeminiImageKey(t *testing.T) {
	t.Setenv("GEMINI_IMAGE_MODEL_API_KEY", "")
	t.Setenv("GOOGLE_API_KEY", "fallback-google-key")

	cfg := LoadConfig()

	if got := cfg.GeminiImageAPIKey; got != "fallback-google-key" {
		t.Fatalf("GeminiImageAPIKey = %q, want %q", got, "fallback-google-key")
	}
	if got := cfg.GeminiImageKey(); got != "fallback-google-key" {
		t.Fatalf("GeminiImageKey() = %q, want %q", got, "fallback-google-key")
	}
}

func TestLoadConfigFallsBackToGeminiAPIKeyAlias(t *testing.T) {
	t.Setenv("GEMINI_IMAGE_MODEL_API_KEY", "")
	t.Setenv("GOOGLE_API_KEY", "")
	t.Setenv("GEMINI_API_KEY", "alias-gemini-key")

	cfg := LoadConfig()

	if got := cfg.GoogleAPIKey; got != "alias-gemini-key" {
		t.Fatalf("GoogleAPIKey = %q, want %q", got, "alias-gemini-key")
	}
	if got := cfg.GeminiImageAPIKey; got != "alias-gemini-key" {
		t.Fatalf("GeminiImageAPIKey = %q, want %q", got, "alias-gemini-key")
	}
	if got := cfg.GeminiImageKey(); got != "alias-gemini-key" {
		t.Fatalf("GeminiImageKey() = %q, want %q", got, "alias-gemini-key")
	}
	if got := cfg.GeminiTextKey(); got != "" {
		t.Fatalf("GeminiTextKey() = %q, want empty without GEMINI_TEXT_API_KEY", got)
	}
}

func TestLoadConfigDefaultsImageProviderToNone(t *testing.T) {
	cfg := LoadConfig()

	if got := cfg.ImageProvider; got != "none" {
		t.Fatalf("ImageProvider = %q, want %q", got, "none")
	}
}
