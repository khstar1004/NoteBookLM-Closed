package backend

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/joho/godotenv"
)

const (
	defaultServerHost         = "127.0.0.1"
	defaultJWTSecret          = "your-secret-key-change-me"
	defaultLocalAdminPassword = "dlsrhdwlsmd"
	defaultLLMMode            = "ollama"
	legacyLLMMode             = "legacy"
	defaultOllamaBaseURL      = "http://localhost:11434"
	defaultOllamaModel        = "qwen3.5:9b"
	defaultOllamaNumPredict   = 8192
	defaultCodexModel         = "gpt-5.2"
	defaultCodexReasoning     = "xhigh"
	defaultCodexSimpleQAModel = "gpt-5.3-codex-spark"
	defaultCodexSimpleQAThink = "low"
	defaultCodexWorkDir       = "./data/codex-runtime"
	defaultLocalHTTPModel     = "gpt-oss-20b"
	defaultImageProvider      = "none"
)

// Config holds the application configuration
type Config struct {
	// Server settings
	ServerHost    string
	ServerPort    string
	MaxUploadSize int64 // Maximum upload file size in bytes (default: 100MB)

	// LLM settings
	LLMMode                 string
	OpenAIAPIKey            string
	OpenAIBaseURL           string
	OpenAIModel             string
	EmbeddingModel          string
	GoogleAPIKey            string
	GeminiTextAPIKey        string
	GeminiBaseURL           string
	OllamaBaseURL           string
	OllamaModel             string
	OllamaThink             bool
	OllamaNumPredict        int
	LocalLLMBaseURL         string
	LocalLLMModel           string
	LocalLLMAPIKey          string
	LocalLLMTimeoutSeconds  int
	CodexCLIPath            string
	CodexModel              string
	CodexReasoningEffort    string
	CodexSimpleQAEnabled    bool
	CodexSimpleQAModel      string
	CodexSimpleQAReasoning  string
	CodexSimpleQAMaxChars   int
	CodexSimpleQAMaxHistory int
	CodexSimpleQAMaxDocs    int
	CodexWorkDir            string
	CodexTimeoutSeconds     int

	// Image generation settings
	ImageProvider     string // "none", "gemini", "glm", "zimage"
	GLMAPIKey         string
	GLMImageModel     string
	GeminiImageAPIKey string
	GeminiImageModel  string
	ZImageAPIKey      string
	ZImageModel       string

	// Vector store settings
	VectorStoreType string // "memory", "supabase", "pgvector", "redis", "sqlite"
	SupabaseURL     string
	SupabaseKey     string
	PostgreSQLURL   string
	RedisURL        string
	SQLitePath      string

	// Store settings (for checkpoints)
	StoreType string // "memory", "sqlite", "postgres", "redis"
	StorePath string

	// Application settings
	MaxSources       int
	MaxContextLength int
	ChunkSize        int
	ChunkOverlap     int
	MaxChatHistory   int

	// Podcast generation
	EnablePodcast bool
	PodcastVoice  string

	// Document conversion
	EnableMarkitdown bool

	// Audio transcription
	EnableVoskTranscriber bool
	VoskModelPath         string // Path to vosk model directory

	// Demo settings
	AllowMultipleNotesOfSameType bool

	// LangSmith tracing (optional)
	LangChainAPIKey  string
	LangChainProject string

	// Auth settings
	JWTSecret       string
	EnableHashIDAPI bool

	// Local admin account
	LocalAdminID       string
	LocalAdminPassword string
	LocalAdminName     string

	// Test Mode
	EnableTestMode bool
	TestUserID     string
	TestUserName   string
	TestUserEmail  string
	TestUserAvatar string
}

// loadEnv loads .env file if it exists (ignoring errors if file not found)
func loadEnv() {
	// Try to load .env file from current directory
	_ = godotenv.Load()

	// Also try to load from .env.local for local overrides
	_ = godotenv.Load(".env.local")
}

// LoadConfig loads configuration from environment variables with defaults
func LoadConfig() Config {
	// Load .env file first (if exists)
	loadEnv()

	cfg := Config{
		ServerHost:                   getEnv("SERVER_HOST", defaultServerHost),
		ServerPort:                   getEnv("SERVER_PORT", "8081"),
		MaxUploadSize:                getEnvInt64("MAX_UPLOAD_SIZE", 200*1024*1024), // 200MB default
		LLMMode:                      normalizeLLMMode(getEnv("LLM_MODE", defaultLLMMode)),
		OpenAIAPIKey:                 getEnv("OPENAI_API_KEY", ""),
		OpenAIBaseURL:                getEnv("OPENAI_BASE_URL", ""),
		OpenAIModel:                  getEnv("OPENAI_MODEL", "gpt-4o-mini"),
		EmbeddingModel:               getEnv("EMBEDDING_MODEL", "text-embedding-3-small"),
		GoogleAPIKey:                 getEnv("GOOGLE_API_KEY", getEnv("GEMINI_API_KEY", "")),
		GeminiTextAPIKey:             getEnv("GEMINI_TEXT_API_KEY", ""),
		GeminiBaseURL:                getEnv("GEMINI_BASE_URL", ""),
		OllamaBaseURL:                getEnv("OLLAMA_BASE_URL", defaultOllamaBaseURL),
		OllamaModel:                  getEnv("OLLAMA_MODEL", defaultOllamaModel),
		OllamaThink:                  getEnvBool("OLLAMA_THINK", false),
		OllamaNumPredict:             getEnvInt("OLLAMA_NUM_PREDICT", defaultOllamaNumPredict),
		LocalLLMBaseURL:              getEnv("LOCAL_LLM_BASE_URL", ""),
		LocalLLMModel:                getEnv("LOCAL_LLM_MODEL", defaultLocalHTTPModel),
		LocalLLMAPIKey:               getEnv("LOCAL_LLM_API_KEY", ""),
		LocalLLMTimeoutSeconds:       getEnvInt("LOCAL_LLM_TIMEOUT_SECONDS", 300),
		CodexCLIPath:                 getEnv("CODEX_CLI_PATH", ""),
		CodexModel:                   getEnv("CODEX_MODEL", defaultCodexModel),
		CodexReasoningEffort:         strings.ToLower(getEnv("CODEX_REASONING_EFFORT", defaultCodexReasoning)),
		CodexSimpleQAEnabled:         getEnvBool("CODEX_SIMPLE_QA_ENABLED", false),
		CodexSimpleQAModel:           getEnv("CODEX_SIMPLE_QA_MODEL", defaultCodexSimpleQAModel),
		CodexSimpleQAReasoning:       strings.ToLower(getEnv("CODEX_SIMPLE_QA_REASONING_EFFORT", defaultCodexSimpleQAThink)),
		CodexSimpleQAMaxChars:        getEnvInt("CODEX_SIMPLE_QA_MAX_CHARS", 160),
		CodexSimpleQAMaxHistory:      getEnvInt("CODEX_SIMPLE_QA_MAX_HISTORY", 6),
		CodexSimpleQAMaxDocs:         getEnvInt("CODEX_SIMPLE_QA_MAX_DOCS", 4),
		CodexWorkDir:                 getEnv("CODEX_WORKDIR", defaultCodexWorkDir),
		CodexTimeoutSeconds:          getEnvInt("CODEX_TIMEOUT_SECONDS", 300),
		ImageProvider:                strings.ToLower(strings.TrimSpace(getEnv("IMAGE_PROVIDER", defaultImageProvider))),
		GLMAPIKey:                    getEnv("GLM_API_KEY", ""),
		GLMImageModel:                getEnv("GLM_IMAGE_MODEL", "glm-image"),
		GeminiImageAPIKey:            getEnv("GEMINI_IMAGE_MODEL_API_KEY", getEnv("GOOGLE_API_KEY", getEnv("GEMINI_API_KEY", ""))),
		GeminiImageModel:             getEnv("GEMINI_IMAGE_MODEL", "gemini-3.1-flash-image-preview"),
		ZImageAPIKey:                 getEnv("ZIMAGE_API_KEY", ""),
		ZImageModel:                  getEnv("ZIMAGE_MODEL", "z-image-turbo"),
		VectorStoreType:              getEnv("VECTOR_STORE_TYPE", "sqlite"),
		SupabaseURL:                  getEnv("SUPABASE_URL", ""),
		SupabaseKey:                  getEnv("SUPABASE_KEY", ""),
		PostgreSQLURL:                getEnv("POSTGRES_URL", ""),
		RedisURL:                     getEnv("REDIS_URL", "redis://localhost:6379"),
		SQLitePath:                   getEnv("SQLITE_PATH", "./data/vector.db"),
		StoreType:                    getEnv("STORE_TYPE", "sqlite"),
		StorePath:                    getEnv("STORE_PATH", "./data/checkpoints.db"),
		MaxSources:                   getEnvInt("MAX_SOURCES", 5),
		MaxContextLength:             getEnvInt("MAX_CONTEXT_LENGTH", 128000),
		ChunkSize:                    getEnvInt("CHUNK_SIZE", 1000),
		ChunkOverlap:                 getEnvInt("CHUNK_OVERLAP", 200),
		MaxChatHistory:               getEnvInt("MAX_CHAT_HISTORY", 20),
		EnablePodcast:                getEnvBool("ENABLE_PODCAST", true),
		PodcastVoice:                 getEnv("PODCAST_VOICE", "alloy"),
		EnableMarkitdown:             getEnvBool("ENABLE_MARKITDOWN", true),
		EnableVoskTranscriber:        getEnvBool("ENABLE_VOSK_TRANSCRIBER", false),
		VoskModelPath:                getEnv("VOSK_MODEL_PATH", "/usr/local/share/vosk-model-en"),
		AllowMultipleNotesOfSameType: getEnvBool("ALLOW_MULTIPLE_NOTES_OF_SAME_TYPE", true),
		LangChainAPIKey:              getEnv("LANGCHAIN_API_KEY", ""),
		LangChainProject:             getEnv("LANGCHAIN_PROJECT", "armynotebook"),

		JWTSecret:       getEnv("JWT_SECRET", defaultJWTSecret),
		EnableHashIDAPI: getEnvBool("ENABLE_HASH_ID_API", false),

		LocalAdminID:       getEnv("LOCAL_ADMIN_ID", "admin"),
		LocalAdminPassword: getEnv("LOCAL_ADMIN_PASSWORD", defaultLocalAdminPassword),
		LocalAdminName:     getEnv("LOCAL_ADMIN_NAME", "admin"),

		EnableTestMode: getEnvBool("ENABLE_TEST_MODE", false),
		TestUserID:     getEnv("TEST_USER_ID", "test-user-123"),
		TestUserName:   getEnv("TEST_USER_NAME", "테스트 사용자"),
		TestUserEmail:  getEnv("TEST_USER_EMAIL", "test@example.com"),
		TestUserAvatar: getEnv("TEST_USER_AVATAR", ""),
	}

	// Auto-detect legacy provider from base URL or model name
	if cfg.usesLegacyLLMMode() && cfg.OpenAIBaseURL == "" && cfg.OpenAIModel != "" {
		if contains(cfg.OpenAIModel, "ollama") || contains(cfg.OpenAIModel, "llama") {
			cfg.OpenAIBaseURL = cfg.OllamaBaseURL
		}
	}

	return cfg
}

// ValidateConfig validates the configuration
func ValidateConfig(cfg Config) error {
	switch cfg.EffectiveLLMMode() {
	case "openai":
		if cfg.OpenAIAPIKey == "" {
			return fmt.Errorf("OPENAI_API_KEY must be set when LLM_MODE=openai")
		}
	case "ollama":
		if cfg.OllamaBaseURL == "" {
			return fmt.Errorf("OLLAMA_BASE_URL must be set when LLM_MODE=ollama")
		}
		if cfg.OllamaModel == "" {
			return fmt.Errorf("OLLAMA_MODEL must be set when LLM_MODE=ollama")
		}
		if cfg.OllamaNumPredict < 0 {
			return fmt.Errorf("OLLAMA_NUM_PREDICT must be zero or greater when LLM_MODE=ollama")
		}
	case "local_http":
		if cfg.LocalLLMBaseURL == "" {
			return fmt.Errorf("LOCAL_LLM_BASE_URL must be set when LLM_MODE=local_http")
		}
		if cfg.LocalLLMModel == "" {
			return fmt.Errorf("LOCAL_LLM_MODEL must be set when LLM_MODE=local_http")
		}
	case "codex_cli":
		if cfg.CodexModel == "" {
			return fmt.Errorf("CODEX_MODEL must be set when LLM_MODE=codex_cli")
		}
		if !isValidCodexReasoningEffort(cfg.CodexReasoningEffort) {
			return fmt.Errorf("CODEX_REASONING_EFFORT must be one of low, medium, high, xhigh")
		}
		if cfg.CodexSimpleQAEnabled && !isValidCodexReasoningEffort(cfg.CodexSimpleQAReasoning) {
			return fmt.Errorf("CODEX_SIMPLE_QA_REASONING_EFFORT must be one of low, medium, high, xhigh")
		}
		if cfg.CodexWorkDir == "" {
			return fmt.Errorf("CODEX_WORKDIR must be set when LLM_MODE=codex_cli")
		}
		if _, err := cfg.ResolveCodexCLIPath(); err != nil {
			return err
		}
	case "":
		return fmt.Errorf("LLM_MODE is not configured and no legacy OpenAI/Ollama settings were detected")
	default:
		return fmt.Errorf("unknown LLM_MODE: %s", cfg.LLMMode)
	}

	// Validate vector store configuration
	switch cfg.VectorStoreType {
	case "supabase":
		if cfg.SupabaseURL == "" || cfg.SupabaseKey == "" {
			return fmt.Errorf("SUPABASE_URL and SUPABASE_KEY required for supabase vector store")
		}
	case "pgvector", "postgres":
		if cfg.PostgreSQLURL == "" {
			return fmt.Errorf("POSTGRES_URL required for postgres vector store")
		}
	case "redis":
		// Redis URL has default
	case "sqlite":
		// SQLite path has default
	case "memory":
		// No validation needed
	default:
		return fmt.Errorf("unknown vector store type: %s", cfg.VectorStoreType)
	}

	if !cfg.IsLoopbackHost() {
		if cfg.JWTSecret == defaultJWTSecret {
			return fmt.Errorf("JWT_SECRET must be changed before exposing the server beyond localhost")
		}
		if cfg.LocalAdminPassword == defaultLocalAdminPassword {
			return fmt.Errorf("LOCAL_ADMIN_PASSWORD must be changed before exposing the server beyond localhost")
		}
		if cfg.EnableTestMode {
			return fmt.Errorf("ENABLE_TEST_MODE must be false before exposing the server beyond localhost")
		}
		if cfg.EnableHashIDAPI {
			return fmt.Errorf("ENABLE_HASH_ID_API must be false before exposing the server beyond localhost")
		}
	}

	return nil
}

// getEnv gets an environment variable or returns a default value
func getEnv(key, defaultValue string) string {
	if value := os.Getenv(key); value != "" {
		return value
	}
	return defaultValue
}

// getEnvInt gets an environment variable as an integer or returns a default value
func getEnvInt(key string, defaultValue int) int {
	if value := os.Getenv(key); value != "" {
		if intVal, err := strconv.Atoi(value); err == nil {
			return intVal
		}
	}
	return defaultValue
}

// getEnvInt64 gets an environment variable as an int64 or returns a default value
func getEnvInt64(key string, defaultValue int64) int64 {
	if value := os.Getenv(key); value != "" {
		if intVal, err := strconv.ParseInt(value, 10, 64); err == nil {
			return intVal
		}
	}
	return defaultValue
}

// getEnvBool gets an environment variable as a boolean or returns a default value
func getEnvBool(key string, defaultValue bool) bool {
	if value := os.Getenv(key); value != "" {
		if boolVal, err := strconv.ParseBool(value); err == nil {
			return boolVal
		}
	}
	return defaultValue
}

// contains checks if a string contains a substring
func contains(s, substr string) bool {
	return len(s) >= len(substr) && (s == substr || len(s) > len(substr) && (s[:len(substr)] == substr || s[len(s)-len(substr):] == substr || containsMiddle(s, substr)))
}

func containsMiddle(s, substr string) bool {
	for i := 0; i <= len(s)-len(substr); i++ {
		if s[i:i+len(substr)] == substr {
			return true
		}
	}
	return false
}

func normalizeLLMMode(mode string) string {
	return strings.ToLower(strings.TrimSpace(mode))
}

func isValidCodexReasoningEffort(effort string) bool {
	switch strings.ToLower(strings.TrimSpace(effort)) {
	case "low", "medium", "high", "xhigh":
		return true
	default:
		return false
	}
}

func (c Config) usesLegacyLLMMode() bool {
	mode := normalizeLLMMode(c.LLMMode)
	return mode == "" || mode == legacyLLMMode
}

// EffectiveLLMMode returns the actual text LLM backend in use.
func (c Config) EffectiveLLMMode() string {
	mode := normalizeLLMMode(c.LLMMode)
	if mode != "" && mode != legacyLLMMode {
		return mode
	}

	if c.OpenAIAPIKey != "" && !c.IsOllamaLegacy() {
		return "openai"
	}
	if c.IsOllamaLegacy() {
		return "ollama"
	}

	return ""
}

func (c Config) IsOllamaLegacy() bool {
	if c.OpenAIAPIKey != "" {
		return c.OpenAIBaseURL != "" && contains(c.OpenAIBaseURL, "11434")
	}
	if c.OpenAIBaseURL != "" {
		return contains(c.OpenAIBaseURL, "11434")
	}
	return c.OllamaBaseURL != ""
}

// ResolveCodexCLIPath finds the executable used for Codex CLI mode.
func (c Config) ResolveCodexCLIPath() (string, error) {
	if c.CodexCLIPath != "" {
		if fileExists(c.CodexCLIPath) {
			return c.CodexCLIPath, nil
		}
		if resolved, err := exec.LookPath(c.CodexCLIPath); err == nil {
			return resolved, nil
		}
		return "", fmt.Errorf("CODEX_CLI_PATH does not exist: %s", c.CodexCLIPath)
	}

	if home, err := os.UserHomeDir(); err == nil {
		nativePath := filepath.Join(
			home,
			"AppData",
			"Roaming",
			"npm",
			"node_modules",
			"@openai",
			"codex",
			"node_modules",
			"@openai",
			"codex-win32-x64",
			"vendor",
			"x86_64-pc-windows-msvc",
			"codex",
			"codex.exe",
		)
		if fileExists(nativePath) {
			return nativePath, nil
		}
	}

	if resolved, err := exec.LookPath("codex.exe"); err == nil {
		return resolved, nil
	}
	if resolved, err := exec.LookPath("codex"); err == nil {
		return resolved, nil
	}

	return "", fmt.Errorf("could not find Codex CLI executable; set CODEX_CLI_PATH explicitly")
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

// IsLoopbackHost returns true when the server only binds to local interfaces.
func (c Config) IsLoopbackHost() bool {
	host := strings.ToLower(strings.TrimSpace(c.ServerHost))
	switch host {
	case "", "127.0.0.1", "localhost", "::1":
		return true
	default:
		return false
	}
}

// SecurityWarnings returns non-fatal warnings about insecure local settings.
func (c Config) SecurityWarnings() []string {
	warnings := make([]string, 0, 4)

	if c.JWTSecret == defaultJWTSecret {
		warnings = append(warnings, "JWT_SECRET is using the built-in default. Set a unique value in .env.")
	}
	if c.LocalAdminPassword == defaultLocalAdminPassword {
		warnings = append(warnings, "LOCAL_ADMIN_PASSWORD is using the built-in default. Change it in .env.")
	}
	if c.EnableTestMode {
		warnings = append(warnings, "ENABLE_TEST_MODE is enabled. Disable it outside development.")
	}
	if c.EnableHashIDAPI {
		warnings = append(warnings, "ENABLE_HASH_ID_API is enabled. Treat hash_id like an API secret and keep the server on localhost.")
	}
	if strings.TrimSpace(c.ImageProvider) == "gemini" && c.GeminiImageKey() == "" {
		warnings = append(warnings, "IMAGE_PROVIDER=gemini is configured but GEMINI_IMAGE_MODEL_API_KEY, GOOGLE_API_KEY, and GEMINI_API_KEY are all missing. Image generation will fail.")
	}
	if !c.IsLoopbackHost() {
		warnings = append(warnings, fmt.Sprintf("SERVER_HOST=%s exposes the app beyond localhost.", c.ServerHost))
	}

	return warnings
}

// GetBaseURL returns the appropriate base URL for the LLM provider
func (c *Config) GetBaseURL() string {
	switch c.EffectiveLLMMode() {
	case "ollama":
		return c.OllamaBaseURL
	case "openai":
		return c.OpenAIBaseURL
	case "local_http":
		return c.LocalLLMBaseURL
	}
	return ""
}

// GeminiImageKey returns the API key used for image generation.
func (c Config) GeminiImageKey() string {
	if key := strings.TrimSpace(c.GeminiImageAPIKey); key != "" {
		return key
	}
	return strings.TrimSpace(c.GoogleAPIKey)
}

// GeminiTextKey returns the API key used for Gemini text generation.
func (c Config) GeminiTextKey() string {
	return strings.TrimSpace(c.GeminiTextAPIKey)
}

// IsOllama returns true if using Ollama as the LLM provider
func (c *Config) IsOllama() bool {
	return c.EffectiveLLMMode() == "ollama"
}

// HasTextLLM returns true when a text LLM backend is configured.
func (c Config) HasTextLLM() bool {
	switch c.EffectiveLLMMode() {
	case "openai", "ollama", "local_http", "codex_cli":
		return true
	default:
		return false
	}
}

// LLMLabel returns a human-readable label for the active text LLM.
func (c Config) LLMLabel() string {
	switch c.EffectiveLLMMode() {
	case "openai":
		return c.OpenAIModel
	case "ollama":
		return fmt.Sprintf("%s (Ollama)", c.OllamaModel)
	case "local_http":
		return fmt.Sprintf("%s (Local HTTP)", c.LocalLLMModel)
	case "codex_cli":
		return fmt.Sprintf("%s (Codex CLI, %s)", c.CodexModel, c.CodexReasoningEffort)
	default:
		return "not configured"
	}
}

// SupportsFunctionCalling returns true if the configured model supports function calling
func (c *Config) SupportsFunctionCalling() bool {
	switch c.EffectiveLLMMode() {
	case "ollama":
		return true // Most Ollama models support tool calling now
	case "openai":
		// OpenAI models that support function calling
		supportingModels := []string{"gpt-4", "gpt-3.5-turbo"}
		for _, model := range supportingModels {
			if contains(c.OpenAIModel, model) {
				return true
			}
		}
		return contains(c.OpenAIModel, "gpt-4") || contains(c.OpenAIModel, "gpt-3.5-turbo")
	default:
		return false
	}
}
