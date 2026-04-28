package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"time"

	"github.com/kataras/golog"
	rotatelogs "github.com/lestrrat-go/file-rotatelogs"
	"github.com/smallnest/notex/backend"
)

var Version = "1.0.0"

func main() {
	// Command line flags
	serverMode := flag.Bool("server", false, "Run in HTTP server mode")
	ingestFile := flag.String("ingest", "", "Path to a file to ingest")
	notebookName := flag.String("notebook", "", "Notebook name (for ingest)")
	version := flag.Bool("version", false, "Show version information")
	flag.Parse()

	if *version {
		fmt.Printf("ArmyNotebook v%s\n", Version)
		fmt.Println("A focused, privacy-first AI research workbench")
		fmt.Println("Powered by ArmyAicenter")
		os.Exit(0)
	}

	defer func() {
		if err := recover(); err != nil {
			golog.Error("recover:", err)
			buf := make([]byte, 8192)
			n := runtime.Stack(buf, true)
			golog.Error("stack:", string(buf[:n]))
		}
	}()

	golog.SetTimeFormat("2006/01/02 15:04:05.000")
	logFiles := "./logs/armynotebook.log.%Y%m%d"
	options := []rotatelogs.Option{
		rotatelogs.WithMaxAge(7 * 24 * time.Hour),
		rotatelogs.WithRotationTime(24 * time.Hour),
	}
	if runtime.GOOS != "windows" {
		options = append(options, rotatelogs.WithLinkName("./logs/armynotebook.log"))
	}
	w, err := rotatelogs.New(logFiles, options...)
	if err != nil {
		fmt.Fprintf(os.Stderr, "Failed to create log file: %v\n", err)
		os.Exit(1)
	}
	defer w.Close()
	golog.SetOutput(w)

	// Load and validate configuration
	cfg := backend.LoadConfig()
	if err := backend.ValidateConfig(cfg); err != nil {
		fmt.Fprintf(os.Stderr, "\n❌ Configuration Error:\n\n%v\n\n", err)
		fmt.Fprintf(os.Stderr, "Required environment variables:\n")
		fmt.Fprintf(os.Stderr, "  - LLM_MODE=ollama with OLLAMA_BASE_URL and OLLAMA_MODEL, or\n")
		fmt.Fprintf(os.Stderr, "  - LLM_MODE=openai with OPENAI_API_KEY, or\n")
		fmt.Fprintf(os.Stderr, "  - LLM_MODE=codex_cli with local Codex installed, or\n")
		fmt.Fprintf(os.Stderr, "  - LLM_MODE=local_http with LOCAL_LLM_BASE_URL\n\n")
		fmt.Fprintf(os.Stderr, "Optional:\n")
		fmt.Fprintf(os.Stderr, "  - VECTOR_STORE_TYPE (default: sqlite)\n")
		fmt.Fprintf(os.Stderr, "  - STORE_PATH (default: ./data/checkpoints.db)\n")
		fmt.Fprintf(os.Stderr, "  - SERVER_PORT (default: 8081)\n\n")
		os.Exit(1)
	}
	printSecurityWarnings(cfg)

	ctx := context.Background()

	switch {
	case *serverMode:
		// Server mode
		runServerMode(cfg)

	case *ingestFile != "":
		// Ingest mode
		if *notebookName == "" {
			*notebookName = "Default Notebook"
		}
		runIngestMode(ctx, cfg, *ingestFile, *notebookName)

	default:
		printUsage()
	}
}

func runServerMode(cfg backend.Config) {
	server, err := backend.NewServer(cfg)
	if err != nil {
		fmt.Fprintf(os.Stderr, "\n❌ Failed to create server: %v\n", err)
		os.Exit(1)
	}

	fmt.Printf("\n✅ ArmyNotebook v%s\n", Version)
	fmt.Printf("📡 Server: http://%s:%s\n", cfg.ServerHost, cfg.ServerPort)
	fmt.Printf("🤖 LLM: %s\n", cfg.LLMLabel())
	fmt.Printf("🧭 LLM Mode: %s\n", cfg.EffectiveLLMMode())
	fmt.Printf("📦 Vector Store: %s\n\n", cfg.VectorStoreType)

	if err := server.Start(); err != nil {
		fmt.Fprintf(os.Stderr, "\n❌ Server error: %v\n", err)
		os.Exit(1)
	}
}

func printSecurityWarnings(cfg backend.Config) {
	warnings := cfg.SecurityWarnings()
	if len(warnings) == 0 {
		return
	}

	fmt.Fprintln(os.Stderr, "\n⚠️  Security Warnings:")
	for _, warning := range warnings {
		fmt.Fprintf(os.Stderr, "  - %s\n", warning)
	}
	fmt.Fprintln(os.Stderr)
}

func runIngestMode(ctx context.Context, cfg backend.Config, filePath, notebookName string) {
	golog.Infof("📂 ingesting file: %s...", filePath)

	// Initialize vector store
	vectorStore, err := backend.NewVectorStore(cfg)
	if err != nil {
		golog.Fatalf("failed to initialize vector store: %v", err)
	}

	// Initialize store
	store, err := backend.NewStore(cfg)
	if err != nil {
		golog.Fatalf("failed to initialize store: %v", err)
	}

	// Create or get notebook
	notebooks, _ := store.ListNotebooks(ctx, "")
	var notebookID string
	for _, nb := range notebooks {
		if nb.Name == notebookName {
			notebookID = nb.ID
			break
		}
	}

	if notebookID == "" {
		nb, err := store.CreateNotebook(ctx, "", notebookName, "Created by ingest mode", nil)
		if err != nil {
			golog.Fatalf("failed to create notebook: %v", err)
		}
		notebookID = nb.ID
		golog.Infof("📓 created notebook: %s", notebookName)
	}

	// Extract content
	content, err := vectorStore.ExtractDocument(ctx, filePath)
	if err != nil {
		golog.Fatalf("extraction failed: %v", err)
	}

	// Create source in database
	fileInfo, _ := os.Stat(filePath)
	source := &backend.Source{
		NotebookID: notebookID,
		Name:       filepath.Base(filePath),
		Type:       "file",
		FileName:   filepath.Base(filePath),
		FileSize:   fileInfo.Size(),
		Content:    content,
		Metadata:   map[string]interface{}{"path": filePath},
	}

	if err := store.CreateSource(ctx, source); err != nil {
		golog.Fatalf("failed to create source: %v", err)
	}

	// Ingest document
	if _, err := vectorStore.IngestText(ctx, notebookID, source.Name, content); err != nil {
		golog.Fatalf("ingestion failed: %v", err)
	}

	golog.Infof("✅ ingestion complete!")
	golog.Infof("📓 notebook: %s (ID: %s)", notebookName, notebookID)
}

func printUsage() {
	fmt.Println("ArmyNotebook - Privacy-first AI research workbench")
	fmt.Println("\nUsage:")
	fmt.Println("  notex [options]")
	fmt.Println("\nOptions:")
	fmt.Println("  -server          Start the web server")
	fmt.Println("  -ingest <file>   Ingest a file into the vector store")
	fmt.Println("  -notebook <name> Notebook name for ingest (default: 'Default Notebook')")
	fmt.Println("  -version         Show version information")
	fmt.Println("\nExamples:")
	fmt.Println("  # Start web server")
	fmt.Println("  notex -server")
	fmt.Println("\n  # Ingest a file")
	fmt.Println("  notex -ingest document.pdf -notebook 'My Notes'")
	fmt.Println("\nEnvironment Variables:")
	fmt.Println("  LLM_MODE            Text LLM mode (default: ollama)")
	fmt.Println("  OLLAMA_BASE_URL     Ollama server URL (default: http://localhost:11434)")
	fmt.Println("  OLLAMA_MODEL        Ollama model (default: qwen3.5:9b)")
	fmt.Println("  OLLAMA_THINK        Include Ollama thinking output (default: false)")
	fmt.Println("  OLLAMA_NUM_PREDICT  Ollama response token budget (default: 8192)")
	fmt.Println("  OPENAI_API_KEY      Your OpenAI API key")
	fmt.Println("  OPENAI_MODEL        Model name (default: gpt-4o-mini)")
	fmt.Println("  VECTOR_STORE_TYPE   Vector store type (default: sqlite)")
	fmt.Println("  SERVER_PORT         Server port (default: 8081)")
	fmt.Println("\nFor more information, visit: https://github.com/smallnest/langgraphgo")
}
