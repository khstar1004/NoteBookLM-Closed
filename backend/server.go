package backend

import (
	"archive/zip"
	"context"
	"embed"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"io/fs"
	"mime"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/google/uuid"
	"github.com/kataras/golog"
	"github.com/tmc/langchaingo/llms"
)

//go:embed frontend/index.html frontend/hwp.html frontend/static
var frontendFS embed.FS

var uploadValidationExtractDocument = func(vs *VectorStore, ctx context.Context, path string) (string, error) {
	return vs.ExtractDocument(ctx, path)
}

// Server handles HTTP requests
type Server struct {
	cfg         Config
	vectorStore *VectorStore
	store       *CachedStore
	agent       *Agent
	http        *gin.Engine
	auth        *AuthHandler
	adminUserID string
	// Track which notebooks have been loaded into vector store
	loadedNotebooks map[string]bool
	vectorMutex     sync.RWMutex
	memoryManager   *MemoryManager
	pptSlideJobs    sync.Map
}

const (
	maxPPTSlideImageCount              = 10
	maxPPTSlideScreenshotDataURLLength = 6 * 1024 * 1024
	pptSlideRenderTimeout              = 30 * time.Minute
	pptRenderModeMaster                = "master"
	pptRenderModeHTML                  = "html"
)

// NewServer creates a new server
func NewServer(cfg Config) (*Server, error) {
	// Initialize vector store
	vectorStore, err := NewVectorStore(cfg)
	if err != nil {
		return nil, fmt.Errorf("failed to create vector store: %w", err)
	}

	// Initialize store
	baseStore, err := NewStore(cfg)
	if err != nil {
		return nil, fmt.Errorf("failed to create store: %w", err)
	}

	adminUser, err := baseStore.EnsureLocalUser(context.Background(), cfg.LocalAdminID, cfg.LocalAdminPassword, cfg.LocalAdminName)
	if err != nil {
		return nil, fmt.Errorf("failed to ensure local admin user: %w", err)
	}

	// Wrap store with cache (5 minute TTL)
	store := NewCachedStore(baseStore, 5*time.Minute)

	// Initialize agent
	agent, err := NewAgent(cfg, vectorStore)
	if err != nil {
		return nil, fmt.Errorf("failed to create agent: %w", err)
	}

	// Initialize auth handler
	authHandler := NewAuthHandler(cfg, baseStore)

	// Initialize memory manager (optional - requires LLM for summary generation)
	var memoryManager *MemoryManager
	llmProvider := agent.GetLLM()
	if cfg.HasTextLLM() && llmProvider != nil {
		memoryManager = NewMemoryManager(baseStore, llmProvider, cfg.MaxChatHistory)
		agent.SetMemoryManager(memoryManager)
		golog.Infof("✅ memory manager initialized (max history: %d)", cfg.MaxChatHistory)
	} else if cfg.HasTextLLM() {
		golog.Warn("⚠️  LLM provider not available, memory manager disabled")
	} else {
		golog.Warn("⚠️  No text LLM configured, memory manager disabled")
	}

	// Initialize processing queue for async file processing
	golog.Info("Initializing processing queue...")
	InitProcessingQueue(store, vectorStore, agent)
	golog.Infof("✅ processing queue initialized")

	// Create Gin router
	golog.Info("Creating Gin router...")
	gin.SetMode(gin.ReleaseMode)
	router := gin.New()
	router.Use(gin.Recovery(), gin.Logger())
	golog.Info("Gin router created")

	// Set max upload size for multipart forms
	router.MaxMultipartMemory = cfg.MaxUploadSize

	s := &Server{
		cfg:             cfg,
		vectorStore:     vectorStore,
		store:           store,
		agent:           agent,
		http:            router,
		auth:            authHandler,
		adminUserID:     adminUser.ID,
		loadedNotebooks: make(map[string]bool),
		memoryManager:   memoryManager,
	}

	// 벡터 인덱스는 시작 시가 아니라 필요할 때 로드한다.
	golog.Infof("✅ server initialized (vector index will load on demand)")

	s.setupRoutes()

	return s, nil
}

// setupRoutes configures all routes
func (s *Server) setupRoutes() {
	// Serve static files from embedded filesystem (no audit)
	staticFS, _ := fs.Sub(frontendFS, "frontend/static")
	s.http.StaticFS("/static", http.FS(staticFS))

	// Serve uploaded files with auth protection
	// Remove public uploads route - files are now served via authenticated API
	// Old: uploads.Static("/", "./data/uploads")

	// Serve index.html at root (with audit)
	s.http.GET("/", AuditMiddlewareLite(), func(c *gin.Context) {
		c.Header("Cache-Control", "no-cache")
		content, _ := frontendFS.ReadFile("frontend/index.html")
		c.Data(http.StatusOK, "text/html; charset=utf-8", content)
	})

	// Serve index.html at /notes/:id (for shareable notebook links)
	// This route allows users to access a notebook directly via URL like /notes/xxxxxxxx
	// The frontend will parse the notebook ID from the URL and load it
	s.http.GET("/notes/:id", AuditMiddlewareLite(), func(c *gin.Context) {
		c.Header("Cache-Control", "no-cache")
		content, _ := frontendFS.ReadFile("frontend/index.html")
		c.Data(http.StatusOK, "text/html; charset=utf-8", content)
	})

	s.http.GET("/hwp", AuditMiddlewareLite(), func(c *gin.Context) {
		c.Header("Cache-Control", "no-cache")
		content, _ := frontendFS.ReadFile("frontend/hwp.html")
		c.Data(http.StatusOK, "text/html; charset=utf-8", content)
	})

	s.http.GET("/hwp/editor", AuditMiddlewareLite(), func(c *gin.Context) {
		c.Header("Cache-Control", "no-cache")
		content, _ := frontendFS.ReadFile("frontend/static/rhwp-studio/index.html")
		c.Data(http.StatusOK, "text/html; charset=utf-8", content)
	})

	// Auth routes (local id/password login - no auth required)
	auth := s.http.Group("/auth")
	{
		auth.POST("/login", s.auth.HandleLocalLogin)
		auth.POST("/logout", s.auth.HandleLogout)
		auth.GET("/test-mode", s.auth.HandleTestMode)
		auth.POST("/test-login", s.auth.HandleTestLogin)
	}

	// File serving routes - resolve assets by source/note ID instead of raw filename
	golog.Info("Registering /api/files asset routes")
	s.http.GET("/api/files/sources/:sourceId/:filename", AuditMiddlewareLite(), OptionalAuthMiddleware(s.cfg.JWTSecret), s.handleServeSourceFile)
	s.http.GET("/api/files/notes/:noteId/:assetKey/:filename", AuditMiddlewareLite(), OptionalAuthMiddleware(s.cfg.JWTSecret), s.handleServeNoteAsset)

	// API routes
	api := s.http.Group("/api")
	api.Use(AuditMiddlewareLite())
	api.Use(AuthMiddleware(s.cfg.JWTSecret)) // Apply JWT Auth
	{
		// Health check
		api.GET("/health", s.handleHealth)
		api.GET("/config", s.handleConfig)

		// Auth API (get current user)
		api.GET("/auth/me", s.auth.HandleMe)

		// Notebook routes
		notebooks := api.Group("/notebooks")
		{
			notebooks.GET("", s.handleListNotebooks)
			notebooks.GET("/stats", s.handleListNotebooksWithStats)
			notebooks.POST("", s.handleCreateNotebook)
			notebooks.GET("/:id", s.handleGetNotebook)
			notebooks.PUT("/:id", s.handleUpdateNotebook)
			notebooks.DELETE("/:id", s.handleDeleteNotebook)

			// Public sharing
			notebooks.PUT("/:id/public", s.handleSetNotebookPublic)

			// Sources within a notebook
			notebooks.GET("/:id/sources", s.handleListSources)
			notebooks.GET("/:id/sources/:sourceId", s.handleGetSource)
			notebooks.POST("/:id/sources", s.handleAddSource)
			notebooks.DELETE("/:id/sources/:sourceId", s.handleDeleteSource)

			// Notes within a notebook
			notebooks.GET("/:id/notes", s.handleListNotes)
			notebooks.GET("/:id/notes/:noteId", s.handleGetNote)
			notebooks.GET("/:id/notes/:noteId/export", s.handleExportNote)
			notebooks.POST("/:id/notes", s.handleCreateNote)
			notebooks.PUT("/:id/notes/:noteId", s.handleUpdateNote)
			notebooks.POST("/:id/notes/:noteId/ppt-html/slides/regenerate", s.handleRegeneratePPTHTMLSlide)
			notebooks.DELETE("/:id/notes/:noteId", s.handleDeleteNote)

			// Transformations
			notebooks.POST("/:id/transform", s.handleTransform)

			// Chat within a notebook
			notebooks.GET("/:id/chat/sessions", s.handleListChatSessions)
			notebooks.POST("/:id/chat/sessions", s.handleCreateChatSession)
			notebooks.GET("/:id/chat/sessions/:sessionId", s.handleGetChatSession)
			notebooks.DELETE("/:id/chat/sessions/:sessionId", s.handleDeleteChatSession)
			notebooks.POST("/:id/chat/sessions/:sessionId/messages", s.handleSendMessage)

			// Quick chat (auto-create session)
			notebooks.POST("/:id/chat", s.handleChat)
			notebooks.GET("/:id/overview", s.handleNotebookOverview)
		}

		// Upload endpoint
		api.POST("/upload", s.handleUpload)

		// Source status endpoint (get source by ID)
		api.GET("/sources/:id", s.handleGetSourceByID)
	}

	if s.cfg.EnableHashIDAPI {
		// API routes using hash_id for authentication (optional local API access)
		apiHashId := s.http.Group("/api/v1")
		apiHashId.Use(AuditMiddlewareLite())
		apiHashId.Use(HashIDAuthMiddleware(s.store))
		{
			// Notebook routes (via hash_id auth)
			notebooks := apiHashId.Group("/notebooks")
			{
				notebooks.GET("", s.handleListNotebooks)
				notebooks.GET("/stats", s.handleListNotebooksWithStats)
				notebooks.POST("", s.handleCreateNotebook)
				notebooks.GET("/:id", s.handleGetNotebook)
				notebooks.PUT("/:id", s.handleUpdateNotebook)
				notebooks.DELETE("/:id", s.handleDeleteNotebook)

				// Sources within a notebook
				notebooks.GET("/:id/sources", s.handleListSources)
				notebooks.GET("/:id/sources/:sourceId", s.handleGetSource)
				notebooks.POST("/:id/sources", s.handleAddSource)
				notebooks.DELETE("/:id/sources/:sourceId", s.handleDeleteSource)

				// Notes within a notebook
				notebooks.GET("/:id/notes", s.handleListNotes)
				notebooks.GET("/:id/notes/:noteId", s.handleGetNote)
				notebooks.GET("/:id/notes/:noteId/export", s.handleExportNote)
				notebooks.POST("/:id/notes", s.handleCreateNote)
				notebooks.PUT("/:id/notes/:noteId", s.handleUpdateNote)
				notebooks.POST("/:id/notes/:noteId/ppt-html/slides/regenerate", s.handleRegeneratePPTHTMLSlide)
				notebooks.DELETE("/:id/notes/:noteId", s.handleDeleteNote)

				// Transformations
				notebooks.POST("/:id/transform", s.handleTransform)

				// Chat within a notebook
				notebooks.POST("/:id/chat", s.handleChat)
				notebooks.GET("/:id/chat/sessions", s.handleListChatSessions)
				notebooks.POST("/:id/chat/sessions", s.handleCreateChatSession)
				notebooks.GET("/:id/chat/sessions/:sessionId", s.handleGetChatSession)
				notebooks.DELETE("/:id/chat/sessions/:sessionId", s.handleDeleteChatSession)
				notebooks.POST("/:id/chat/sessions/:sessionId/messages", s.handleSendMessage)

				// Notebook overview
				notebooks.GET("/:id/overview", s.handleNotebookOverview)
			}

			// Upload endpoint
			apiHashId.POST("/upload", s.handleUpload)
		}
	}

	// Public notebook routes (no authentication required)
	public := s.http.Group("/public")
	public.Use(AuditMiddlewareLite())
	{
		// List all public notebooks with infograph or ppt notes
		public.GET("/notebooks", s.handleListPublicNotebooks)
		// Get public notebook by token
		public.GET("/notebooks/:token", s.handleGetPublicNotebook)
		// Get public notebook sources
		public.GET("/notebooks/:token/sources", s.handleListPublicSources)
		public.GET("/notebooks/:token/sources/:sourceId", s.handleGetPublicSource)
		// Get public notebook notes
		public.GET("/notebooks/:token/notes", s.handleListPublicNotes)
		public.GET("/notebooks/:token/notes/:noteId/export", s.handleExportPublicNote)
	}

	// API v2 public routes (no authentication required)
	apiV2Public := s.http.Group("/api/v2")
	{
		// List available infographic styles (public, no auth needed)
		apiV2Public.GET("/infograph/styles", s.handleListInfographStyles)
	}

	// Serve public notebook page
	s.http.GET("/public/:token", AuditMiddlewareLite(), func(c *gin.Context) {
		c.Header("Cache-Control", "no-cache")
		content, _ := frontendFS.ReadFile("frontend/index.html")
		c.Data(http.StatusOK, "text/html; charset=utf-8", content)
	})
}

// loadNotebookVectorIndex loads a notebook's sources into the vector store on demand
func (s *Server) loadNotebookVectorIndex(ctx context.Context, notebookID string) error {
	s.vectorMutex.Lock()
	defer s.vectorMutex.Unlock()

	// Check if already loaded
	if s.loadedNotebooks[notebookID] {
		return nil
	}

	golog.Infof("🔄 loading vector index for notebook %s...", notebookID)

	sources, err := s.store.Store.ListSources(ctx, notebookID)
	if err != nil {
		return fmt.Errorf("failed to list sources: %w", err)
	}

	for _, src := range sources {
		if src.Content != "" {
			if _, err := s.vectorStore.IngestText(ctx, notebookID, src.Name, src.Content); err != nil {
				golog.Errorf("failed to load source %s: %v", src.Name, err)
			}
		}
	}

	s.loadedNotebooks[notebookID] = true
	stats, _ := s.vectorStore.GetStats(ctx)
	golog.Infof("✅ notebook %s loaded into vector store (%d total documents)", notebookID, stats.TotalDocuments)

	return nil
}

// Start starts the server
func (s *Server) Start() error {
	addr := fmt.Sprintf("%s:%s", s.cfg.ServerHost, s.cfg.ServerPort)
	golog.Infof("server starting on %s", addr)
	return s.http.Run(addr)
}

// handleListInfographStyles returns all available infographic styles
func (s *Server) handleListInfographStyles(c *gin.Context) {
	styles := ListInfographStyles()
	// Return only id, name, and description (not the full prompt)
	type StyleResponse struct {
		ID          string `json:"id"`
		Name        string `json:"name"`
		Description string `json:"description"`
	}
	response := make([]StyleResponse, len(styles))
	for i, style := range styles {
		style = localizeInfographStyle(style)
		response[i] = StyleResponse{
			ID:          style.ID,
			Name:        style.Name,
			Description: style.Description,
		}
	}
	c.JSON(http.StatusOK, gin.H{"styles": response})
}

// Health check handler
func (s *Server) handleHealth(c *gin.Context) {
	c.JSON(http.StatusOK, HealthResponse{
		Status:    "ok",
		Version:   "1.0.0",
		Timestamp: time.Now().Unix(),
		Services: map[string]string{
			"vector_store": s.cfg.VectorStoreType,
			"llm":          s.cfg.LLMLabel(),
			"llm_mode":     s.cfg.EffectiveLLMMode(),
		},
	})
}

func (s *Server) handleConfig(c *gin.Context) {
	c.JSON(http.StatusOK, ConfigResponse{
		LLMMode:  s.cfg.EffectiveLLMMode(),
		LLMLabel: s.cfg.LLMLabel(),
	})
}

// Notebook handlers

func (s *Server) handleListNotebooks(c *gin.Context) {
	ctx := context.Background()
	userID := c.GetString("user_id")

	var (
		notebooks []Notebook
		err       error
	)
	if s.isAdminUser(userID) {
		notebooks, err = s.store.ListAllNotebooks(ctx)
	} else {
		notebooks, err = s.store.ListNotebooks(ctx, userID)
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트북 목록을 불러오지 못했습니다"})
		return
	}
	c.JSON(http.StatusOK, notebooks)
}

func (s *Server) handleListNotebooksWithStats(c *gin.Context) {
	ctx := context.Background()
	userID := c.GetString("user_id")

	// If no user ID (anonymous or invalid token), return empty list
	if userID == "" {
		c.JSON(http.StatusOK, []NotebookWithStats{})
		return
	}

	var (
		notebooks []NotebookWithStats
		err       error
	)
	if s.isAdminUser(userID) {
		notebooks, err = s.store.ListAllNotebooksWithStats(ctx)
	} else {
		notebooks, err = s.store.ListNotebooksWithStats(ctx, userID)
	}
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "통계가 포함된 노트북 목록을 불러오지 못했습니다"})
		return
	}
	c.JSON(http.StatusOK, notebooks)
}

func (s *Server) handleCreateNotebook(c *gin.Context) {
	ctx := context.Background()
	userID := c.GetString("user_id")

	var req struct {
		Name        string                 `json:"name" binding:"required"`
		Description string                 `json:"description"`
		Metadata    map[string]interface{} `json:"metadata"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	notebook, err := s.store.CreateNotebook(ctx, userID, req.Name, req.Description, req.Metadata)
	if err != nil {
		golog.Errorf("error creating notebook: %v", err)
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("노트북을 생성하지 못했습니다: %v", err)})
		return
	}

	// Log notebook creation activity
	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "create_notebook",
		ResourceType: "notebook",
		ResourceID:   notebook.ID,
		ResourceName: notebook.Name,
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log notebook creation activity: %v", err)
	}

	c.JSON(http.StatusCreated, notebook)
}

func (s *Server) handleGetNotebook(c *gin.Context) {
	ctx := context.Background()
	id := c.Param("id")
	userID := c.GetString("user_id")

	notebook, err := s.store.GetNotebook(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}

	// Check ownership
	if notebook.UserID != "" && notebook.UserID != userID && !s.isAdminUser(userID) {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: "접근이 거부되었습니다"})
		return
	}

	c.JSON(http.StatusOK, notebook)
}

func (s *Server) handleUpdateNotebook(c *gin.Context) {
	ctx := context.Background()
	id := c.Param("id")
	userID := c.GetString("user_id")

	// Check ownership first
	existing, err := s.store.GetNotebook(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}
	if existing.UserID != "" && existing.UserID != userID && !s.isAdminUser(userID) {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: "접근이 거부되었습니다"})
		return
	}

	var req struct {
		Name        string                 `json:"name"`
		Description string                 `json:"description"`
		Metadata    map[string]interface{} `json:"metadata"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	notebook, err := s.store.UpdateNotebook(ctx, id, req.Name, req.Description, req.Metadata)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트북을 업데이트하지 못했습니다"})
		return
	}

	c.JSON(http.StatusOK, notebook)
}

func (s *Server) handleDeleteNotebook(c *gin.Context) {
	ctx := context.Background()
	id := c.Param("id")
	userID := c.GetString("user_id")

	// Check ownership first
	existing, err := s.store.GetNotebook(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}
	if existing.UserID != "" && existing.UserID != userID && !s.isAdminUser(userID) {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: "접근이 거부되었습니다"})
		return
	}

	storageUserID := existing.UserID
	if storageUserID == "" {
		storageUserID = userID
	}

	sources, err := s.store.ListSources(ctx, id)
	if err != nil {
		golog.Warnf("failed to list notebook sources before deletion: %v", err)
		sources = nil
	}

	notes, err := s.store.ListNotes(ctx, id)
	if err != nil {
		golog.Warnf("failed to list notebook notes before deletion: %v", err)
		notes = nil
	}

	if err := s.store.DeleteNotebook(ctx, id); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트북을 삭제하지 못했습니다"})
		return
	}

	s.cleanupNotebookAssets(storageUserID, sources, notes)
	c.Status(http.StatusNoContent)
}

// Source handlers

func (s *Server) handleListSources(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	sources, err := s.store.ListSources(ctx, notebookID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료 목록을 불러오지 못했습니다"})
		return
	}

	normalizeSourcesForClient(sources)
	c.JSON(http.StatusOK, sources)
}

func (s *Server) handleGetSourceByID(c *gin.Context) {
	ctx := context.Background()
	sourceID := c.Param("id")
	userID := c.GetString("user_id")

	source, err := s.store.GetSource(ctx, sourceID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Source not found"})
		return
	}

	// Check if user has access to the notebook containing this source
	if err := s.checkNotebookAccess(ctx, source.NotebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	normalizeSourceForClient(source)
	c.JSON(http.StatusOK, source)
}

func (s *Server) handleGetSource(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	sourceID := c.Param("sourceId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	source, err := s.store.GetSource(ctx, sourceID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 불러오지 못했습니다"})
		return
	}

	// Verify the source belongs to the requested notebook
	if source.NotebookID != notebookID {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Source not found in this notebook"})
		return
	}

	normalizeSourceForClient(source)
	c.JSON(http.StatusOK, source)
}

func (s *Server) handleAddSource(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	var req struct {
		Name     string                 `json:"name" binding:"required"`
		Type     string                 `json:"type" binding:"required"`
		URL      string                 `json:"url"`
		Content  string                 `json:"content"`
		Metadata map[string]interface{} `json:"metadata"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	source := &Source{
		NotebookID: notebookID,
		Name:       req.Name,
		Type:       req.Type,
		URL:        req.URL,
		Content:    req.Content,
		Metadata:   req.Metadata,
	}

	// If URL is provided and Content is empty, fetch content from URL
	if req.URL != "" {
		golog.Infof("fetching content from URL: %s", req.URL)
		content, err := s.vectorStore.ExtractFromURL(ctx, req.URL)
		if err != nil {
			golog.Errorf("failed to fetch URL content: %v", err)
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("URL 내용을 가져오지 못했습니다: %v", err)})
			return
		}
		source.Content = content
		golog.Infof("URL content fetched successfully, size: %d bytes", len(content))
	}

	if err := s.store.CreateSource(ctx, source); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 생성하지 못했습니다"})
		return
	}

	// Log source import activity
	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "add_source",
		ResourceType: "source",
		ResourceID:   source.ID,
		ResourceName: source.Name,
		Details:      fmt.Sprintf(`{"notebook_id": "%s", "source_type": "%s", "source_url": "%s"}`, notebookID, source.Type, source.URL),
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log source import activity: %v", err)
	}

	// Ingest into vector store (synchronous for immediate availability)
	if source.Content != "" {
		if chunkCount, err := s.vectorStore.IngestText(ctx, notebookID, source.Name, source.Content); err != nil {
			golog.Errorf("failed to ingest text: %v", err)
		} else {
			s.store.UpdateSourceChunkCount(ctx, source.ID, chunkCount)
		}
	}

	c.JSON(http.StatusCreated, source)
}

func (s *Server) handleDeleteSource(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	sourceID := c.Param("sourceId")
	userID := c.GetString("user_id")

	// Need to check notebook ownership. First get source to get notebookID
	source, err := s.store.GetSource(ctx, sourceID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Source not found"})
		return
	}

	if err := s.checkNotebookAccess(ctx, source.NotebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}
	if source.NotebookID != notebookID {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Source not found in this notebook"})
		return
	}

	storageUserID, err := s.getNotebookStorageUserID(ctx, notebookID, userID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}

	if err := s.store.DeleteSource(ctx, sourceID); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 삭제하지 못했습니다"})
		return
	}

	if source.FileName != "" {
		if err := s.removeNotebookAssetFile(storageUserID, source.FileName); err != nil && !os.IsNotExist(err) {
			golog.Warnf("failed to remove source asset %q: %v", source.FileName, err)
		}
	}

	c.Status(http.StatusNoContent)
}

func (s *Server) checkNotebookAccess(ctx context.Context, notebookID, userID string) error {
	notebook, err := s.store.GetNotebook(ctx, notebookID)
	if err != nil {
		return fmt.Errorf("notebook not found")
	}
	if notebook.UserID != "" && notebook.UserID != userID && !s.isAdminUser(userID) {
		return fmt.Errorf("access denied")
	}
	return nil
}

func (s *Server) isAdminUser(userID string) bool {
	return userID != "" && userID == s.adminUserID
}

func (s *Server) getNoteInNotebook(ctx context.Context, notebookID, noteID string) (*Note, error) {
	note, err := s.store.GetNote(ctx, noteID)
	if err != nil {
		return nil, err
	}
	if note.NotebookID != notebookID {
		return nil, fmt.Errorf("note not found")
	}
	return note, nil
}

func (s *Server) getChatSessionInNotebook(ctx context.Context, notebookID, sessionID string) (*ChatSession, error) {
	session, err := s.store.GetChatSession(ctx, sessionID)
	if err != nil {
		return nil, err
	}
	if session.NotebookID != notebookID {
		return nil, fmt.Errorf("chat session not found")
	}
	return session, nil
}

func (s *Server) validateSourceIDsInNotebook(ctx context.Context, notebookID string, sourceIDs []string) error {
	for _, sourceID := range sourceIDs {
		source, err := s.store.GetSource(ctx, sourceID)
		if err != nil {
			return fmt.Errorf("source not found")
		}
		if source.NotebookID != notebookID {
			return fmt.Errorf("source not found in this notebook")
		}
	}
	return nil
}

func (s *Server) getNotebookStorageUserID(ctx context.Context, notebookID, fallbackUserID string) (string, error) {
	notebook, err := s.store.GetNotebook(ctx, notebookID)
	if err != nil {
		return "", err
	}
	if notebook.UserID != "" {
		return notebook.UserID, nil
	}
	return fallbackUserID, nil
}

func (s *Server) validateUploadedSourceFile(ctx context.Context, sourceType, filePath string) error {
	// Upload should only prove that the original asset can be stored.
	// Text extraction happens in the background and reports per-source status.
	return nil
}

func (s *Server) handleUpload(c *gin.Context) {
	userID := c.GetString("user_id")
	notebookID := c.PostForm("notebook_id")

	if notebookID == "" {
		c.JSON(400, ErrorResponse{Error: "notebook_id required"})
		return
	}

	if err := s.checkNotebookAccess(c.Request.Context(), notebookID, userID); err != nil {
		c.JSON(403, ErrorResponse{Error: err.Error()})
		return
	}

	storageUserID, err := s.getNotebookStorageUserID(c.Request.Context(), notebookID, userID)
	if err != nil {
		c.JSON(404, ErrorResponse{Error: "Notebook not found"})
		return
	}

	file, err := c.FormFile("file")
	if err != nil {
		c.JSON(400, ErrorResponse{Error: "file required"})
		return
	}

	safeOriginalName := SanitizeUploadFilename(file.Filename)

	// Generate unique filename
	ext := filepath.Ext(safeOriginalName)
	baseName := strings.TrimSuffix(safeOriginalName, ext)
	uniqueFileName := fmt.Sprintf("%s_%s%s", baseName, uuid.New().String()[:8], ext)
	extLower := strings.ToLower(ext)

	// Store file
	userUploadDir := filepath.Join(".", "data", "uploads", storageUserID)
	tempPath := filepath.Join(userUploadDir, uniqueFileName)

	if err := os.MkdirAll(userUploadDir, 0755); err != nil {
		golog.Errorf("failed to create uploads directory: %v", err)
		c.JSON(500, ErrorResponse{Error: "업로드 디렉터리를 생성하지 못했습니다"})
		return
	}

	if err := c.SaveUploadedFile(file, tempPath); err != nil {
		golog.Errorf("failed to save file: %v", err)
		c.JSON(500, ErrorResponse{Error: fmt.Sprintf("파일을 저장하지 못했습니다: %v", err)})
		return
	}

	// Determine source type
	sourceType := "file"
	audioExts := map[string]bool{
		".mp3": true, ".wav": true, ".m4a": true, ".aac": true,
		".flac": true, ".ogg": true, ".wma": true, ".opus": true,
		".mp4": true, ".avi": true, ".mkv": true, ".mov": true, ".webm": true,
	}
	if audioExts[extLower] {
		sourceType = "audio"
	}

	if err := s.validateUploadedSourceFile(c.Request.Context(), sourceType, tempPath); err != nil {
		_ = os.Remove(tempPath)
		c.JSON(http.StatusUnprocessableEntity, ErrorResponse{Error: err.Error()})
		return
	}

	// Create source with pending status
	source := &Source{
		ID:         uuid.New().String(),
		NotebookID: notebookID,
		Name:       safeOriginalName,
		Type:       sourceType,
		FileName:   uniqueFileName,
		FileSize:   file.Size,
		Status:     "pending",
		Progress:   0,
		Metadata: map[string]interface{}{
			internalSourcePathKey: tempPath,
			internalSourceUserKey: storageUserID,
		},
	}

	// Save source to database first
	if err := s.store.CreateSource(c.Request.Context(), source); err != nil {
		golog.Errorf("failed to create source: %v", err)
		os.Remove(tempPath)
		c.JSON(500, ErrorResponse{Error: "자료를 생성하지 못했습니다"})
		return
	}

	// Log activity
	ctx := c.Request.Context()
	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "upload_file",
		ResourceType: "source",
		ResourceID:   source.ID,
		ResourceName: safeOriginalName,
		Details:      fmt.Sprintf(`{"notebook_id": "%s", "file_size": %d, "file_type": "%s"}`, notebookID, file.Size, filepath.Ext(file.Filename)),
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	s.store.LogActivity(ctx, activityLog)

	// Enqueue for background processing
	GetProcessingQueue().enqueue(ProcessingTask{
		SourceID:   source.ID,
		FilePath:   tempPath,
		NotebookID: notebookID,
		SourceType: sourceType,
		FileName:   safeOriginalName,
		FileSize:   file.Size,
	})

	// Return immediately with source info
	normalizeSourceForClient(source)
	c.JSON(201, source)
}

// Note handlers

func (s *Server) handleListNotes(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	notes, err := s.store.ListNotes(ctx, notebookID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트 목록을 불러오지 못했습니다"})
		return
	}

	// 기본 "노트" 제목이 있는 노트의 제목을 보정한다.
	for i := range notes {
		if notes[i].Title == "노트" {
			notes[i].Title = getTitleForType(notes[i].Type)
		}
	}

	normalizeNotesForClient(notes)
	c.JSON(http.StatusOK, notes)
}

func (s *Server) handleGetNote(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	noteID := c.Param("noteId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	note, err := s.getNoteInNotebook(ctx, notebookID, noteID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Note not found"})
		return
	}

	if note.Title == "노트" {
		note.Title = getTitleForType(note.Type)
	}

	s.maybeResumePPTSlideGeneration(note)
	normalizeNoteForClient(note)
	c.JSON(http.StatusOK, note)
}

func (s *Server) handleExportNote(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	noteID := c.Param("noteId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	notebook, err := s.store.GetNotebook(ctx, notebookID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}

	note, err := s.getNoteInNotebook(ctx, notebookID, noteID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Note not found"})
		return
	}

	if err := s.serveNoteExport(c, notebook, note); err != nil {
		golog.Errorf("failed to export note %s: %v", noteID, err)
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 내보내지 못했습니다"})
	}
}

func (s *Server) handleExportPublicNote(c *gin.Context) {
	ctx := context.Background()
	token := c.Param("token")
	noteID := c.Param("noteId")

	notebook, err := s.store.GetNotebookByPublicToken(ctx, token)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Public notebook not found"})
		return
	}

	note, err := s.getNoteInNotebook(ctx, notebook.ID, noteID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Note not found"})
		return
	}

	if err := s.serveNoteExport(c, notebook, note); err != nil {
		golog.Errorf("failed to export public note %s: %v", noteID, err)
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 내보내지 못했습니다"})
	}
}

func (s *Server) handleCreateNote(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	var req struct {
		Title     string   `json:"title" binding:"required"`
		Content   string   `json:"content" binding:"required"`
		Type      string   `json:"type" binding:"required"`
		SourceIDs []string `json:"source_ids"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if err := s.validateSourceIDsInNotebook(ctx, notebookID, req.SourceIDs); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	note := &Note{
		NotebookID: notebookID,
		Title:      req.Title,
		Content:    req.Content,
		Type:       req.Type,
		SourceIDs:  req.SourceIDs,
	}

	if err := s.store.CreateNote(ctx, note); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 생성하지 못했습니다"})
		return
	}

	// Log note creation activity
	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "create_note",
		ResourceType: "note",
		ResourceID:   note.ID,
		ResourceName: note.Title,
		Details:      fmt.Sprintf(`{"notebook_id": "%s", "note_type": "%s", "source_count": %d}`, notebookID, note.Type, len(note.SourceIDs)),
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log note creation activity: %v", err)
	}

	normalizeNoteForClient(note)
	c.JSON(http.StatusCreated, note)
}

func (s *Server) handleUpdateNote(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	noteID := c.Param("noteId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	existing, err := s.getNoteInNotebook(ctx, notebookID, noteID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Note not found"})
		return
	}

	var req struct {
		Title    string                 `json:"title" binding:"required"`
		Content  string                 `json:"content"`
		Metadata map[string]interface{} `json:"metadata"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	title := strings.TrimSpace(req.Title)
	if title == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "title is required"})
		return
	}

	metadata, metadataErr := normalizeUpdatedNoteMetadata(existing, req.Content, req.Metadata)
	if metadataErr != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: metadataErr.Error()})
		return
	}
	if assetUserID, ok := existing.Metadata[internalNoteAssetUserKey].(string); ok && strings.TrimSpace(assetUserID) != "" {
		metadata[internalNoteAssetUserKey] = strings.TrimSpace(assetUserID)
	}

	note, err := s.store.UpdateNote(ctx, noteID, title, req.Content, metadata)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 업데이트하지 못했습니다"})
		return
	}

	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "update_note",
		ResourceType: "note",
		ResourceID:   note.ID,
		ResourceName: note.Title,
		Details:      fmt.Sprintf(`{"notebook_id": "%s", "previous_title": %q}`, notebookID, existing.Title),
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log note update activity: %v", err)
	}

	normalizeNoteForClient(note)
	c.JSON(http.StatusOK, note)
}

type regeneratePPTHTMLSlideRequest struct {
	SlideIndex        int    `json:"slide_index"`
	SlideHTML         string `json:"slide_html"`
	ScreenshotDataURL string `json:"screenshot_data_url"`
	Prompt            string `json:"prompt"`
}

func metadataStringSliceValue(value interface{}) []string {
	switch typed := value.(type) {
	case []string:
		return append([]string(nil), typed...)
	case []interface{}:
		values := make([]string, 0, len(typed))
		for _, item := range typed {
			if text, ok := item.(string); ok {
				values = append(values, text)
			}
		}
		return values
	case string:
		if strings.TrimSpace(typed) == "" {
			return nil
		}
		var decoded []string
		if err := json.Unmarshal([]byte(typed), &decoded); err == nil {
			return decoded
		}
		return []string{typed}
	default:
		return nil
	}
}

func extractPPTHTMLSlideSnippetsFromContent(content string) []string {
	sections := pptHTMLSlideSectionPattern.FindAllString(content, -1)
	if len(sections) == 0 {
		return nil
	}
	globalStyles := strings.Join(pptHTMLStyleTagPattern.FindAllString(content, -1), "\n")
	snippets := make([]string, 0, len(sections))
	for _, section := range sections {
		section = strings.TrimSpace(section)
		if section == "" {
			continue
		}
		if globalStyles != "" {
			snippets = append(snippets, strings.TrimSpace(globalStyles+"\n"+section))
		} else {
			snippets = append(snippets, section)
		}
	}
	return snippets
}

func pptHTMLSlideSnippetsFromNote(note *Note) []string {
	if note == nil {
		return nil
	}
	if snippets := metadataStringSliceValue(note.Metadata["html_slides"]); len(snippets) > 0 {
		return snippets
	}
	return extractPPTHTMLSlideSnippetsFromContent(note.Content)
}

func (s *Server) pptNoteSources(ctx context.Context, notebookID string, note *Note) ([]Source, error) {
	sources, err := s.store.ListSources(ctx, notebookID)
	if err != nil {
		return nil, err
	}
	if note == nil || len(note.SourceIDs) == 0 {
		return sources, nil
	}
	wanted := make(map[string]struct{}, len(note.SourceIDs))
	for _, id := range note.SourceIDs {
		wanted[id] = struct{}{}
	}
	filtered := make([]Source, 0, len(note.SourceIDs))
	for _, source := range sources {
		if _, ok := wanted[source.ID]; ok {
			filtered = append(filtered, source)
		}
	}
	if len(filtered) == 0 {
		return sources, nil
	}
	return filtered, nil
}

func (s *Server) handleRegeneratePPTHTMLSlide(c *gin.Context) {
	ctx := c.Request.Context()
	notebookID := c.Param("id")
	noteID := c.Param("noteId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}
	if s.agent == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "PPT 생성 에이전트가 설정되지 않았습니다"})
		return
	}

	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, maxPPTSlideScreenshotDataURLLength+512*1024)
	var req regeneratePPTHTMLSlideRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if len(req.ScreenshotDataURL) > maxPPTSlideScreenshotDataURLLength {
		c.JSON(http.StatusRequestEntityTooLarge, ErrorResponse{Error: "슬라이드 캡처 이미지가 너무 큽니다"})
		return
	}

	note, err := s.getNoteInNotebook(ctx, notebookID, noteID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Note not found"})
		return
	}
	if note.Type != "ppt" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "PPT 노트만 슬라이드 재생성을 지원합니다"})
		return
	}

	snippets := pptHTMLSlideSnippetsFromNote(note)
	if len(snippets) == 0 {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "재생성할 HTML 슬라이드를 찾지 못했습니다"})
		return
	}
	if req.SlideIndex < 0 || req.SlideIndex >= len(snippets) {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "슬라이드 번호가 범위를 벗어났습니다"})
		return
	}

	slideNumber := req.SlideIndex + 1
	totalSlides := metadataIntValue(note.Metadata["slide_count"])
	if totalSlides < len(snippets) {
		totalSlides = len(snippets)
	}
	currentSnippet := strings.TrimSpace(snippets[req.SlideIndex])
	if strings.TrimSpace(req.SlideHTML) != "" {
		currentSnippet = strings.TrimSpace(req.SlideHTML)
	}

	length := metadataStringValue(note.Metadata["length"])
	if length == "" {
		length = "medium"
	}
	regenReq := TransformationRequest{
		Type:   "ppt",
		Length: length,
		Format: metadataStringValue(note.Metadata["format"]),
		Style:  metadataStringValue(note.Metadata["style"]),
		Prompt: strings.TrimSpace(req.Prompt),
	}
	style := getPPTTemplateStyle(regenReq.Style)
	deckPlan := pptHTMLDeckPlanFromMetadata(note.Metadata["html_deck_plan"], totalSlides)

	htmlReview := reviewPPTHTMLSlideSnippet(currentSnippet, slideNumber)
	critique := ""
	if strings.TrimSpace(req.ScreenshotDataURL) != "" {
		critiquePrompt := buildPPTHTMLVisualCritiquePrompt(regenReq, style, currentSnippet, htmlReview, slideNumber, totalSlides, deckPlan)
		if response, err := s.agent.generateTextWithImage(ctx, critiquePrompt, req.ScreenshotDataURL); err != nil {
			golog.Warnf("ppt html slide %d visual critique failed: %v", slideNumber, err)
			critique = "화면 캡처 분석 실패: " + err.Error()
		} else {
			critique = truncateForPrompt(response, 1600)
		}
	}

	revisionReview := htmlReview
	if critique != "" {
		revisionReview.Issues = append(revisionReview.Issues, "화면 캡처 분석: "+critique)
		revisionReview.NeedsRevision = true
		if revisionReview.Score > 75 {
			revisionReview.Score = 75
		}
	}
	if len(revisionReview.Issues) == 0 {
		revisionReview.Issues = append(revisionReview.Issues, "사용자가 실제 렌더링 화면에서 이 슬라이드가 깨졌다고 판단해 재생성을 요청했습니다.")
		revisionReview.NeedsRevision = true
		revisionReview.Score = 70
	}

	sources, err := s.pptNoteSources(ctx, notebookID, note)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 불러오지 못했습니다"})
		return
	}
	sourceContext := truncateForPrompt(s.agent.buildSourceContext(sources), 12000)
	contextSnippets := make([]string, 0, len(snippets)-1)
	for index, snippet := range snippets {
		if index == req.SlideIndex {
			continue
		}
		contextSnippets = append(contextSnippets, snippet)
	}
	previousContext := truncateForPrompt(strings.Join(contextSnippets, "\n"), 2600)

	prompt := buildPPTHTMLRevisionPrompt(regenReq, style, sourceContext, previousContext, slideNumber, totalSlides, currentSnippet, revisionReview, deckPlan)
	response, err := s.agent.generateTextWithModel(ctx, prompt, "gemini-3-flash-preview")
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("슬라이드 재생성 실패: %v", err)})
		return
	}
	revised, err := cleanPPTHTMLSlideSnippet(response, slideNumber)
	if err != nil {
		c.JSON(http.StatusUnprocessableEntity, ErrorResponse{Error: fmt.Sprintf("재생성된 슬라이드를 정리하지 못했습니다: %v", err)})
		return
	}

	snippets[req.SlideIndex] = revised
	content := buildProgressivePPTHTMLDocument(snippets, totalSlides, "완료")
	metadata := cloneMetadata(note.Metadata)
	for key, value := range buildPPTHTMLDeckMetadata(content) {
		metadata[key] = value
	}
	metadata["html_slides"] = append([]string(nil), snippets...)
	metadata["html_deck_plan"] = deckPlan
	metadata["length"] = regenReq.Length
	if regenReq.Format != "" {
		metadata["format"] = regenReq.Format
	}
	if regenReq.Style != "" {
		metadata["style"] = regenReq.Style
	}
	metadata["slide_generation_message"] = fmt.Sprintf("슬라이드 %02d를 화면 캡처 피드백으로 재생성했습니다", slideNumber)
	metadata["slide_generation_editor"] = "vlm-capture-regenerate"
	metadata["slide_generation_edited_at"] = time.Now().Format(time.RFC3339)
	metadata["slide_regeneration_last_slide"] = slideNumber
	if critique != "" {
		metadata["slide_regeneration_last_critique"] = critique
	}
	if assetUserID, ok := note.Metadata[internalNoteAssetUserKey].(string); ok && strings.TrimSpace(assetUserID) != "" {
		metadata[internalNoteAssetUserKey] = strings.TrimSpace(assetUserID)
	}

	updated, err := s.store.UpdateNote(ctx, note.ID, note.Title, content, metadata)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "재생성된 슬라이드를 저장하지 못했습니다"})
		return
	}

	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "regenerate_ppt_html_slide",
		ResourceType: "note",
		ResourceID:   updated.ID,
		ResourceName: updated.Title,
		Details:      fmt.Sprintf(`{"notebook_id": "%s", "slide": %d}`, notebookID, slideNumber),
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log ppt html slide regeneration activity: %v", err)
	}

	normalizeNoteForClient(updated)
	c.JSON(http.StatusOK, updated)
}

func (s *Server) handleDeleteNote(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	noteID := c.Param("noteId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}
	note, err := s.getNoteInNotebook(ctx, notebookID, noteID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Note not found"})
		return
	}

	storageUserID, err := s.getNotebookStorageUserID(ctx, notebookID, userID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}

	if err := s.store.DeleteNote(ctx, noteID); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 삭제하지 못했습니다"})
		return
	}

	s.cleanupNoteAssets(note, storageUserID)
	c.Status(http.StatusNoContent)
}

func (s *Server) cleanupNotebookAssets(storageUserID string, sources []Source, notes []Note) {
	seen := make(map[string]struct{})

	for _, source := range sources {
		if source.FileName == "" {
			continue
		}
		seen[filepath.Base(source.FileName)] = struct{}{}
	}

	for _, note := range notes {
		for _, fileName := range extractNoteAssetFileNames(&note) {
			seen[fileName] = struct{}{}
		}
	}

	for fileName := range seen {
		if err := s.removeNotebookAssetFile(storageUserID, fileName); err != nil && !os.IsNotExist(err) {
			golog.Warnf("failed to remove notebook asset %q: %v", fileName, err)
		}
	}
}

func (s *Server) cleanupNoteAssets(note *Note, storageUserID string) {
	for _, fileName := range extractNoteAssetFileNames(note) {
		if err := s.removeNotebookAssetFile(storageUserID, fileName); err != nil && !os.IsNotExist(err) {
			golog.Warnf("failed to remove note asset %q: %v", fileName, err)
		}
	}
}

func (s *Server) removeNotebookAssetFile(storageUserID, fileName string) error {
	safeFileName := filepath.Base(strings.TrimSpace(fileName))
	if safeFileName == "" || safeFileName == "." {
		return nil
	}

	uploadsDir := filepath.Join(".", "data", "uploads")
	targetDir := uploadsDir
	if storageUserID != "" {
		targetDir = filepath.Join(uploadsDir, storageUserID)
	}

	targetPath := filepath.Join(targetDir, safeFileName)
	absUploadsDir, err := filepath.Abs(uploadsDir)
	if err != nil {
		return err
	}
	absTargetPath, err := filepath.Abs(targetPath)
	if err != nil {
		return err
	}
	if !strings.HasPrefix(absTargetPath, absUploadsDir) {
		return fmt.Errorf("invalid asset path: %s", safeFileName)
	}

	return os.Remove(absTargetPath)
}

func extractNoteAssetFileNames(note *Note) []string {
	if note == nil || len(note.Metadata) == 0 {
		return nil
	}

	seen := make(map[string]struct{})
	addFile := func(value string) {
		base := filepath.Base(strings.TrimSpace(value))
		if base == "" || base == "." {
			return
		}
		seen[base] = struct{}{}
	}

	if imageURL, ok := note.Metadata["image_url"].(string); ok {
		addFile(imageURL)
	}

	switch slides := note.Metadata["slides"].(type) {
	case []interface{}:
		for _, slide := range slides {
			if slideURL, ok := slide.(string); ok {
				addFile(slideURL)
			}
		}
	case []string:
		for _, slideURL := range slides {
			addFile(slideURL)
		}
	case string:
		if strings.TrimSpace(slides) == "" {
			break
		}
		var slideURLs []string
		if err := json.Unmarshal([]byte(slides), &slideURLs); err == nil {
			for _, slideURL := range slideURLs {
				addFile(slideURL)
			}
		} else {
			addFile(slides)
		}
	}

	fileNames := make([]string, 0, len(seen))
	for fileName := range seen {
		fileNames = append(fileNames, fileName)
	}

	return fileNames
}

// Transformation handlers

func (s *Server) handleTransform(c *gin.Context) {
	ctx := c.Request.Context()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	// 필요할 때 벡터 인덱스를 로드한다.
	if err := s.loadNotebookVectorIndex(ctx, notebookID); err != nil {
		golog.Errorf("failed to load vector index: %v", err)
	}

	var req TransformationRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	// Check if multiple notes of same type are allowed
	if !s.cfg.AllowMultipleNotesOfSameType {
		existingNotes, err := s.store.ListNotes(ctx, notebookID)
		if err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "기존 노트를 확인하지 못했습니다"})
			return
		}
		for _, note := range existingNotes {
			if note.Type == req.Type {
				c.JSON(http.StatusConflict, ErrorResponse{Error: "이 노트북에는 같은 유형의 노트가 이미 있어 중복 생성을 허용하지 않습니다"})
				return
			}
		}
	}

	// Get sources
	sources, err := s.store.ListSources(ctx, notebookID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 불러오지 못했습니다"})
		return
	}

	if len(req.SourceIDs) > 0 {
		// Filter by specified source IDs
		filtered := make([]Source, 0)
		sourceMap := make(map[string]bool)
		for _, id := range req.SourceIDs {
			sourceMap[id] = true
		}
		for _, src := range sources {
			if sourceMap[src.ID] {
				filtered = append(filtered, src)
			}
		}
		sources = filtered
	} else {
		// If no source IDs specified, use all and populate the list for the note
		req.SourceIDs = make([]string, len(sources))
		for i, src := range sources {
			req.SourceIDs[i] = src.ID
		}
	}

	if len(sources) == 0 {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "사용 가능한 자료가 없습니다"})
		return
	}

	sources = s.reextractUnreadablePDFSources(ctx, notebookID, sources)

	assetUserID, err := s.getNotebookStorageUserID(ctx, notebookID, userID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}

	if req.Type == "ppt" {
		s.handlePPTHTMLProgressiveTransform(c, notebookID, assetUserID, &req, sources)
		return
	}

	// Generate transformation
	response, err := s.agent.GenerateTransformation(ctx, &req, sources)
	if err != nil {
		var validationErr *transformationValidationError
		if errors.As(err, &validationErr) {
			c.JSON(http.StatusUnprocessableEntity, ErrorResponse{Error: validationErr.Error()})
			return
		}
		if errors.Is(err, context.DeadlineExceeded) {
			c.JSON(http.StatusGatewayTimeout, ErrorResponse{Error: "변환 생성 시간이 초과되었습니다. 자료 수를 줄이거나 다시 시도해 주세요"})
			return
		}
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("Generation failed: %v", err)})
		return
	}

	metadata := map[string]interface{}{
		"length": req.Length,
		"format": req.Format,
	}
	if strings.TrimSpace(req.Style) != "" {
		metadata["style"] = strings.TrimSpace(req.Style)
	}

	if strings.TrimSpace(assetUserID) != "" {
		metadata[internalNoteAssetUserKey] = strings.TrimSpace(assetUserID)
	}

	// If type is infograph, generate the image as well
	if req.Type == "infograph" {
		if s.agent.imageProvider == nil || strings.EqualFold(strings.TrimSpace(s.cfg.ImageProvider), "none") {
			metadata["image_generation_disabled"] = true
			metadata["slide_generation_renderer"] = "html-text-only"
			metadata["image_error"] = "이미지 생성이 비활성화되어 텍스트/HTML 기반 결과만 저장했습니다."
		} else {
			extra := "**주의: 소스 언어와 관계없이 반드시 한국어로 답변하세요**"
			prompt := response.Content + "\n\n" + extra
			imageModel := s.getImageModelForProvider()
			imagePath, err := s.agent.imageProvider.GenerateImage(ctx, imageModel, prompt, assetUserID, "infograph")
			if err != nil {
				golog.Errorf("failed to generate infographic image: %v", err)
				metadata["image_error"] = normalizeImageGenerationError(err)
			} else {
				metadata["image_url"] = filepath.Base(imagePath)
			}
		}
	}

	var pptSlides []Slide
	shouldStartPPTSlideImages := false

	// For ppt, persist a deterministic master-deck first and start VLM image generation when configured.
	if req.Type == "ppt" {
		if isGeneratedPPTHTMLContent(response.Content) {
			for key, value := range buildPPTHTMLDeckMetadata(response.Content) {
				metadata[key] = value
			}
		} else {
			pptSlides = s.agent.ParsePPTSlides(response.Content)
			for key, value := range buildPPTDeckMetadata(pptSlides) {
				metadata[key] = value
			}
			if s.shouldGeneratePPTSlideImages(pptSlides) {
				markPPTDeckMetadataPendingImageGeneration(metadata, len(pptSlides))
				shouldStartPPTSlideImages = true
			}
		}
	}

	// Save as note
	// For infograph type: clear content only when image generation succeeds
	// If image generation fails, keep the prompt as content so user can see/retry it
	noteContent := response.Content
	if req.Type == "infograph" {
		// Check if image generation succeeded
		if metadata["image_url"] != nil {
			noteContent = "" // Clear content when image was generated successfully
		}
		// If image generation failed, noteContent remains as response.Content (the prompt)
	}

	note := &Note{
		NotebookID: notebookID,
		Title:      getTitleForType(req.Type),
		Content:    noteContent,
		Type:       req.Type,
		SourceIDs:  req.SourceIDs,
		Metadata:   metadata,
	}

	if err := s.store.CreateNote(ctx, note); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 저장하지 못했습니다"})
		return
	}

	if shouldStartPPTSlideImages {
		s.startPPTSlideGeneration(note.ID, pptSlides, assetUserID)
	}

	// Log transformation activity
	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       "transform",
		ResourceType: "note",
		ResourceID:   note.ID,
		ResourceName: note.Title,
		Details:      fmt.Sprintf(`{"notebook_id": "%s", "transform_type": "%s", "length": "%s", "format": "%s", "source_count": %d}`, notebookID, req.Type, req.Length, req.Format, len(req.SourceIDs)),
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log transformation activity: %v", err)
	}

	// If type is insight, inject the insight report as a new source
	if req.Type == "insight" {
		insightSource := &Source{
			NotebookID: notebookID,
			Name:       "인사이트 보고서",
			Type:       "insight",
			Content:    response.Content,
			Metadata: map[string]interface{}{
				"generated_at": time.Now(),
				"source_ids":   req.SourceIDs,
			},
		}

		if err := s.store.CreateSource(ctx, insightSource); err != nil {
			golog.Errorf("failed to create insight source: %v", err)
		} else {
			// Ingest into vector store for future reference
			if chunkCount, err := s.vectorStore.IngestText(ctx, notebookID, insightSource.Name, insightSource.Content); err != nil {
				golog.Errorf("failed to ingest insight text: %v", err)
			} else {
				s.store.UpdateSourceChunkCount(ctx, insightSource.ID, chunkCount)
			}
		}
	}

	normalizeNoteForClient(note)
	c.JSON(http.StatusOK, note)
}

func (s *Server) reextractUnreadablePDFSources(ctx context.Context, notebookID string, sources []Source) []Source {
	if s == nil || s.vectorStore == nil || s.store == nil {
		return sources
	}

	for i := range sources {
		src := &sources[i]
		if !sourceNeedsPDFReextract(*src) {
			continue
		}

		filePath := sourceStoragePath(*src)
		if strings.TrimSpace(filePath) == "" {
			continue
		}

		content, err := s.vectorStore.ExtractDocument(ctx, filePath)
		if err != nil {
			golog.Warnf("failed to re-extract PDF source %s: %v", src.ID, err)
			continue
		}
		content = strings.TrimSpace(content)
		if content == "" || isUnreadablePDFPlaceholderContent(content) || isUnreadableExtractedDocument(content) {
			continue
		}

		statsBefore, _ := s.vectorStore.GetStats(ctx)
		chunkCount := 0
		if _, err := s.vectorStore.IngestText(ctx, notebookID, src.Name, content); err != nil {
			golog.Warnf("failed to ingest re-extracted PDF source %s: %v", src.ID, err)
		} else {
			statsAfter, _ := s.vectorStore.GetStats(ctx)
			chunkCount = statsAfter.TotalDocuments - statsBefore.TotalDocuments
		}

		if err := s.store.UpdateSourceContent(ctx, src.ID, content, chunkCount); err != nil {
			golog.Warnf("failed to store re-extracted PDF source %s: %v", src.ID, err)
			continue
		}
		src.Content = content
		src.ChunkCount = chunkCount
		src.Status = "completed"
		src.Progress = 100
		src.ErrorMsg = ""
	}

	return sources
}

func sourceNeedsPDFReextract(source Source) bool {
	isPDF := strings.EqualFold(filepath.Ext(source.FileName), ".pdf") || strings.EqualFold(filepath.Ext(source.Name), ".pdf")
	if !isPDF {
		return false
	}
	return isUnreadablePDFPlaceholderContent(source.Content) || isUnreadableExtractedDocument(source.Content)
}

func sourceStoragePath(source Source) string {
	for _, key := range []string{internalSourcePathKey, legacySourcePathKey} {
		if value, ok := source.Metadata[key].(string); ok && strings.TrimSpace(value) != "" {
			return value
		}
	}
	return ""
}

func (s *Server) handlePPTHTMLProgressiveTransform(c *gin.Context, notebookID, assetUserID string, req *TransformationRequest, sources []Source) {
	if s.agent == nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "PPT 생성 에이전트가 설정되지 않았습니다"})
		return
	}

	slideCount := pptSlideCountForLength(req.Length)
	metadata := buildPPTHTMLProgressMetadata(slideCount, 0, 0, "pending", "HTML 슬라이드 디자인을 준비 중입니다", "")
	metadata["length"] = req.Length
	metadata["format"] = req.Format
	if strings.TrimSpace(req.Style) != "" {
		metadata["style"] = strings.TrimSpace(req.Style)
	}
	if strings.TrimSpace(assetUserID) != "" {
		metadata[internalNoteAssetUserKey] = strings.TrimSpace(assetUserID)
	}

	note := &Note{
		NotebookID: notebookID,
		Title:      getTitleForType(req.Type),
		Content:    buildProgressivePPTHTMLDocument(nil, slideCount, "디자인 시스템 준비 중"),
		Type:       req.Type,
		SourceIDs:  append([]string(nil), req.SourceIDs...),
		Metadata:   metadata,
	}

	if err := s.store.CreateNote(c.Request.Context(), note); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트를 저장하지 못했습니다"})
		return
	}

	reqCopy := *req
	sourcesCopy := append([]Source(nil), sources...)
	s.startPPTHTMLProgressiveGeneration(note.ID, reqCopy, sourcesCopy)

	normalizeNoteForClient(note)
	c.JSON(http.StatusOK, note)
}

func pptSlideCountForLength(length string) int {
	switch strings.ToLower(strings.TrimSpace(length)) {
	case "short":
		return 4
	case "long":
		return 8
	default:
		return 6
	}
}

func buildPPTHTMLProgressMetadata(total, generated, failed int, status, message, imageErr string) map[string]interface{} {
	if total < 0 {
		total = 0
	}
	processed := generated + failed
	if processed > total {
		processed = total
	}
	progress := 0
	if total > 0 {
		progress = processed * 100 / total
	}
	if status == "completed" {
		progress = 100
		processed = total
	}

	metadata := map[string]interface{}{
		"ppt_render_mode":           pptRenderModeHTML,
		"html_deck":                 true,
		"slide_count":               total,
		"generated_slide_count":     generated,
		"processed_slide_count":     processed,
		"failed_slide_count":        failed,
		"slide_generation_progress": progress,
		"slide_generation_status":   status,
		"slide_generation_message":  message,
		"slide_generation_renderer": "html-first-progressive",
		"slides":                    make([]string, total),
	}
	if imageErr != "" {
		metadata["image_error"] = imageErr
	}
	return metadata
}

func extractPPTHTMLDeckPlanJSON(raw string) (string, error) {
	cleaned := strings.TrimSpace(raw)
	if cleaned == "" {
		return "", fmt.Errorf("empty deck plan response")
	}
	start := strings.Index(cleaned, "{")
	end := strings.LastIndex(cleaned, "}")
	if start < 0 || end < start {
		return "", fmt.Errorf("deck plan response did not contain a JSON object")
	}
	return strings.TrimSpace(cleaned[start : end+1]), nil
}

func parsePPTHTMLDeckPlan(raw string, totalSlides int) (pptHTMLDeckPlan, error) {
	jsonText, err := extractPPTHTMLDeckPlanJSON(raw)
	if err != nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides), err
	}
	var plan pptHTMLDeckPlan
	if err := json.Unmarshal([]byte(jsonText), &plan); err != nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides), err
	}
	return normalizePPTHTMLDeckPlan(plan, totalSlides), nil
}

func normalizePPTHTMLDeckPlan(plan pptHTMLDeckPlan, totalSlides int) pptHTMLDeckPlan {
	if totalSlides <= 0 {
		totalSlides = 1
	}
	plan.Title = firstNonEmptyString(plan.Title, "자료 기반 HTML 슬라이드 덱")
	plan.Audience = firstNonEmptyString(plan.Audience, "자료를 빠르게 판단해야 하는 내부 브리핑 청중")
	plan.Thesis = firstNonEmptyString(plan.Thesis, "자료 전체의 핵심 메시지를 근거 중심 슬라이드로 재구성합니다.")
	plan.StoryArc = firstNonEmptyString(plan.StoryArc, "표지에서 구조, 근거, 판단, 결론으로 이어지는 브리핑 흐름")
	plan.DesignSystem = firstNonEmptyString(plan.DesignSystem, "선택 템플릿의 DNA를 유지하고 각 장은 다른 시각 주인공을 갖습니다.")
	plan.SourceDigest = normalizePPTHTMLDeckPlanList(plan.SourceDigest, 5)
	plan.KeyFacts = normalizePPTHTMLDeckPlanList(plan.KeyFacts, 8)

	byNumber := make(map[int]pptHTMLSlideBrief, len(plan.Slides))
	hasNumberedBriefs := false
	for _, brief := range plan.Slides {
		if brief.Number > 0 {
			byNumber[brief.Number] = brief
			hasNumberedBriefs = true
		}
	}

	normalizedSlides := make([]pptHTMLSlideBrief, 0, totalSlides)
	for i := 1; i <= totalSlides; i++ {
		brief, ok := byNumber[i]
		if !ok && !hasNumberedBriefs && i-1 < len(plan.Slides) {
			brief = plan.Slides[i-1]
		}
		brief = mergePPTHTMLSlideBrief(brief, fallbackPPTHTMLSlideBrief(i, totalSlides), i)
		brief.Number = i
		brief.Evidence = normalizePPTHTMLDeckPlanList(brief.Evidence, 4)
		if len(brief.Evidence) == 0 {
			brief.Evidence = fallbackPPTHTMLSlideBrief(i, totalSlides).Evidence
		}
		brief.SourceAnchors = normalizePPTHTMLDeckPlanList(brief.SourceAnchors, 4)
		if len(brief.SourceAnchors) == 0 {
			brief.SourceAnchors = fallbackPPTHTMLSlideBrief(i, totalSlides).SourceAnchors
		}
		normalizedSlides = append(normalizedSlides, brief)
	}
	plan.Slides = normalizedSlides
	return plan
}

func normalizePPTHTMLDeckPlanList(items []string, limit int) []string {
	normalized := make([]string, 0, len(items))
	seen := map[string]bool{}
	for _, item := range items {
		item = strings.TrimSpace(item)
		if item == "" || seen[item] {
			continue
		}
		seen[item] = true
		normalized = append(normalized, item)
		if limit > 0 && len(normalized) >= limit {
			break
		}
	}
	return normalized
}

func pptHTMLDeckPlanFromMetadata(value interface{}, totalSlides int) pptHTMLDeckPlan {
	if value == nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides)
	}
	if typed, ok := value.(string); ok {
		if plan, err := parsePPTHTMLDeckPlan(typed, totalSlides); err == nil {
			return plan
		}
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides)
	}
	data, err := json.Marshal(value)
	if err != nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides)
	}
	var plan pptHTMLDeckPlan
	if err := json.Unmarshal(data, &plan); err != nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides)
	}
	return normalizePPTHTMLDeckPlan(plan, totalSlides)
}

func (s *Server) generatePPTHTMLDeckPlan(ctx context.Context, req TransformationRequest, style pptTemplateStyle, sourceContext string, totalSlides int) (pptHTMLDeckPlan, error) {
	prompt := buildPPTHTMLDeckPlanPrompt(req, style, sourceContext, totalSlides)
	response, err := s.agent.generateTextWithModel(ctx, prompt, "gemini-3-flash-preview")
	if err != nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides), err
	}
	plan, err := parsePPTHTMLDeckPlan(response, totalSlides)
	if err != nil {
		return normalizePPTHTMLDeckPlan(pptHTMLDeckPlan{}, totalSlides), err
	}
	return plan, nil
}

func buildProgressivePPTHTMLDocument(slideSnippets []string, total int, status string) string {
	var builder strings.Builder
	builder.WriteString(`<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>
:root{--deck-bg:#f5f3ee;--paper:#f6f1e7;--ink:#18130f;--accent:#a9040b;--muted:#867c6e}
*{box-sizing:border-box}
html,body{margin:0;min-height:100%;background:var(--deck-bg);color:var(--ink);font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
.deck{display:grid;gap:32px;padding:32px;place-items:center;background:radial-gradient(circle at 18% 0,rgba(169,4,11,.08),transparent 28%),var(--deck-bg)}
.slide{position:relative;width:1600px;height:900px;max-width:100%;aspect-ratio:16/9;overflow:hidden;background:var(--paper);border:1px solid rgba(24,19,15,.1);border-radius:14px;box-shadow:0 24px 70px rgba(24,19,15,.16)}
.slide-loading{display:grid;place-items:center;padding:72px;background:linear-gradient(135deg,#f8f1e4,#ebe2d2);color:#18130f;text-align:left}
.slide-loading .inner{width:min(820px,80%);border-top:3px solid #a9040b;padding-top:28px}
.slide-loading .loader{width:52px;height:52px;margin:0 0 28px;border-radius:50%;border:5px solid rgba(169,4,11,.16);border-top-color:#a9040b;animation:notexSpin 1s linear infinite}
.slide-loading h1{margin:0 0 18px;font-size:clamp(42px,6vw,86px);line-height:.92;letter-spacing:0}
.slide-loading p{margin:0;color:rgba(24,19,15,.68);font-size:24px;line-height:1.45}
@keyframes notexSpin{to{transform:rotate(360deg)}}
</style>
</head>
<body>
<main class="deck">
`)
	for index, snippet := range slideSnippets {
		builder.WriteString(sanitizePPTHTMLGoFormatArtifacts(snippet, index+1))
		builder.WriteString("\n")
	}
	if len(slideSnippets) < total {
		builder.WriteString(`<section class="slide slide-loading">
  <div class="inner">
    <div class="loader" aria-hidden="true"></div>
    <h1>`)
		builder.WriteString(html.EscapeString(status))
		builder.WriteString(`</h1>
    <p>완성된 슬라이드가 생성되는 즉시 이 덱에 추가됩니다.</p>
  </div>
</section>
`)
	}
	builder.WriteString(`</main>
</body>
</html>`)
	return builder.String()
}

func normalizePPTHTMLHeadingBreaks(section string) string {
	return pptHTMLHeadingTagPattern.ReplaceAllStringFunc(section, func(match string) string {
		normalized := pptHTMLBreakTagPattern.ReplaceAllString(match, pptHTMLHeadingBreakMarker)
		normalized = pptHTMLBreakMarkerSpacingPattern.ReplaceAllString(normalized, pptHTMLHeadingBreakMarker)
		for {
			updated := pptHTMLHangulSoftBreakPattern.ReplaceAllString(normalized, "$1$2")
			if updated == normalized {
				break
			}
			normalized = updated
		}
		return strings.ReplaceAll(normalized, pptHTMLHeadingBreakMarker, " ")
	})
}

func appendPPTHTMLClassToOpenTag(openTag, className string) string {
	if strings.TrimSpace(className) == "" {
		return openTag
	}

	if indices := pptHTMLDoubleClassAttrPattern.FindStringSubmatchIndex(openTag); len(indices) >= 4 && indices[2] >= 0 && indices[3] >= indices[2] {
		existing := strings.TrimSpace(openTag[indices[2]:indices[3]])
		if strings.Contains(" "+existing+" ", " "+className+" ") {
			return openTag
		}
		updated := strings.TrimSpace(existing + " " + className)
		return openTag[:indices[2]] + updated + openTag[indices[3]:]
	}

	if indices := pptHTMLSingleClassAttrPattern.FindStringSubmatchIndex(openTag); len(indices) >= 4 && indices[2] >= 0 && indices[3] >= indices[2] {
		existing := strings.TrimSpace(openTag[indices[2]:indices[3]])
		if strings.Contains(" "+existing+" ", " "+className+" ") {
			return openTag
		}
		updated := strings.TrimSpace(existing + " " + className)
		return openTag[:indices[2]] + updated + openTag[indices[3]:]
	}

	if !strings.HasSuffix(openTag, ">") {
		return openTag
	}
	return strings.TrimSuffix(openTag, ">") + ` class="slide ` + className + `">`
}

func ensurePPTHTMLSlideNumberClass(section string, slideNumber int) string {
	if slideNumber <= 0 {
		return section
	}

	className := fmt.Sprintf("slide-%02d", slideNumber)
	openEnd := strings.Index(section, ">")
	if openEnd < 0 {
		return section
	}

	openTag := section[:openEnd+1]
	if strings.Contains(" "+openTag+" ", " "+className+" ") {
		return section
	}

	return appendPPTHTMLClassToOpenTag(openTag, className) + section[openEnd+1:]
}

func normalizePPTHTMLSlideSection(section string, slideNumber int) string {
	section = ensurePPTHTMLSlideNumberClass(section, slideNumber)
	section = normalizePPTHTMLHeadingBreaks(section)
	return section
}

func capPPTHTMLCSSNumber(markup string, pattern *regexp.Regexp, max float64) string {
	return pattern.ReplaceAllStringFunc(markup, func(match string) string {
		parts := pattern.FindStringSubmatch(match)
		if len(parts) != 4 {
			return match
		}

		size, err := strconv.ParseFloat(parts[2], 64)
		if err != nil || size <= max {
			return match
		}

		return parts[1] + strconv.FormatFloat(max, 'f', -1, 64) + parts[3]
	})
}

func capPPTHTMLFontSizes(markup string) string {
	markup = capPPTHTMLCSSNumber(markup, pptHTMLFontSizePxPattern, pptHTMLMaxFontSizePx)
	markup = capPPTHTMLCSSNumber(markup, pptHTMLFontSizeVwPattern, pptHTMLMaxFontSizeVw)
	markup = capPPTHTMLCSSNumber(markup, pptHTMLFontSizeClampMaxPxPattern, pptHTMLMaxFontSizePx)
	markup = capPPTHTMLCSSNumber(markup, pptHTMLFontShorthandPxPattern, pptHTMLMaxFontSizePx)
	return markup
}

func pptHTMLQualityGuardStyle(slideNumber int) string {
	scope := fmt.Sprintf(".slide-%02d", slideNumber)
	titleSelector := `:is(h1,h2,.title,.headline,.heading,.main-title,.hero-title,.cover-title,.display-title,.mega-title,.giant-title,.poster-title,.masthead-title,.wordmark,.big-type)`
	bodySelector := `:is(p,li,blockquote,figcaption,dt,dd,th,td,.lead,.subtitle,.body,.copy,.description,.summary,.caption)`
	labelSelector := `:is(small,.meta,.kicker,.eyebrow,.label,.badge,footer)`
	var builder strings.Builder
	builder.WriteString(`<style data-notex-ppt-quality-guard>
`)
	builder.WriteString(scope)
	builder.WriteString(`{isolation:isolate;contain:layout paint;container-type:size;overflow:hidden!important;}
`)
	builder.WriteString(scope)
	builder.WriteString(` :where(*){box-sizing:border-box;min-width:0;min-height:0;max-width:100%;}
`)
	builder.WriteString(scope)
	builder.WriteString(` :is(h1,h2,h3,p,li,blockquote,figcaption,dt,dd,th,td,span,strong,small,em,b){overflow-wrap:break-word;word-break:keep-all;text-wrap:balance;letter-spacing:0!important;word-spacing:normal!important;white-space:normal;}
`)
	builder.WriteString(scope)
	builder.WriteString(` `)
	builder.WriteString(titleSelector)
	builder.WriteString(`{max-width:min(1200px,calc(100cqw - 144px));line-height:1.02!important;overflow-wrap:break-word;word-break:keep-all;letter-spacing:0!important;word-spacing:normal!important;}
`)
	builder.WriteString(scope)
	builder.WriteString(`:not(.cover):not(.end) `)
	builder.WriteString(titleSelector)
	builder.WriteString(`{max-height:none;overflow:visible;}
`)
	builder.WriteString(scope)
	builder.WriteString(`.cover `)
	builder.WriteString(titleSelector)
	builder.WriteString(`,`)
	builder.WriteString(scope)
	builder.WriteString(`.end `)
	builder.WriteString(titleSelector)
	builder.WriteString(`{max-width:min(1360px,calc(100cqw - 144px));max-height:none;line-height:1!important;overflow:visible;}
`)
	builder.WriteString(scope)
	builder.WriteString(` :is(h3,.section-title,.card-title){line-height:1.15!important;}
`)
	builder.WriteString(scope)
	builder.WriteString(`:not(.cover):not(.end) :is(h3,.section-title,.card-title){max-height:none;overflow:visible;}
`)
	builder.WriteString(scope)
	builder.WriteString(` `)
	builder.WriteString(bodySelector)
	builder.WriteString(`{line-height:1.45!important;text-align:left!important;word-spacing:normal!important;}
`)
	builder.WriteString(scope)
	builder.WriteString(`:not(.cover):not(.end) `)
	builder.WriteString(bodySelector)
	builder.WriteString(`{max-height:none;overflow:visible;}
`)
	builder.WriteString(scope)
	builder.WriteString(` `)
	builder.WriteString(labelSelector)
	builder.WriteString(`{line-height:1.35!important;word-spacing:normal!important;}
`)
	builder.WriteString(scope)
	builder.WriteString(` :is([class*="card"],[class*="panel"],[class*="box"],[class*="note"],[class*="dossier"],[class*="timeline"],[class*="matrix"]){overflow:visible;}
`)
	builder.WriteString(scope)
	builder.WriteString(` :is(svg,img){max-width:100%;height:auto;}
`)
	builder.WriteString(scope)
	builder.WriteString(` :is([aria-hidden="true"]){pointer-events:none;}
</style>`)
	return builder.String()
}

func isRiskyPPTHTMLSnippet(markup string) bool {
	return pptHTMLRiskyNegativePositionPattern.MatchString(markup) ||
		pptHTMLRiskyTransformPattern.MatchString(markup)
}

func sanitizePPTHTMLGoFormatArtifacts(markup string, slideNumber int) string {
	sanitized := pptHTMLGoFmtDiagnosticPattern.ReplaceAllStringFunc(markup, func(match string) string {
		switch {
		case strings.HasPrefix(match, "%!d"), strings.HasPrefix(match, "%!v"):
			return fmt.Sprintf("%02d", slideNumber)
		default:
			return ""
		}
	})
	return strings.ReplaceAll(sanitized, "BADINDEX", "")
}

var (
	pptHTMLPromptFragmentPattern = regexp.MustCompile(`(?i)(대제목\s*:|부제목\s*:|포인트\s*\d+\s*:|레이아웃\s*:|서사\s*목표|핵심\s*내용|시각\s*요소|프롬프트|placeholder|lorem ipsum)`)
	pptHTMLTextBlockPattern      = regexp.MustCompile(`(?is)<(?:h[1-6]|p|li|blockquote|figcaption|dt|dd|th|td|article)\b`)
	pptHTMLListLikePattern       = regexp.MustCompile(`(?is)<(?:li|article)\b|class=["'][^"']*(?:bullet|point|list|row|item)[^"']*["']`)
	pptHTMLNumberBadgePattern    = regexp.MustCompile(`(?is)<(?:span|b|strong|div|p)\b[^>]*>\s*(?:0?[1-9]|[1-9][0-9])\s*</(?:span|b|strong|div|p)>`)
	pptHTMLVisualLeadPattern     = regexp.MustCompile(`(?is)(?:<svg\b|<figure\b|class=["'][^"']*(?:visual|hero|diagram|map|axis|chart|graph|timeline|matrix|dossier|evidence|document|seal|node|flow|stack|quote|poster|figure|rail|masthead|ledger|table|route|compare|before|after|number|stat|metric)[^"']*["'])`)
)

type pptHTMLDesignReview struct {
	Score         int
	NeedsRevision bool
	Issues        []string
}

func (r pptHTMLDesignReview) issueBlock() string {
	if len(r.Issues) == 0 {
		return "- 명시적인 문제 없음\n"
	}
	var builder strings.Builder
	for _, issue := range r.Issues {
		builder.WriteString("- ")
		builder.WriteString(issue)
		builder.WriteString("\n")
	}
	return builder.String()
}

func countPPTHTMLPattern(pattern *regexp.Regexp, value string) int {
	return len(pattern.FindAllStringIndex(value, -1))
}

func reviewPPTHTMLSlideSnippet(markup string, slideNumber int) pptHTMLDesignReview {
	score := 100
	var issues []string
	addIssue := func(penalty int, issue string) {
		score -= penalty
		issues = append(issues, issue)
	}

	visibleText := stripPPTHTMLText(markup)
	lowerMarkup := strings.ToLower(markup)

	if strings.Contains(markup, "data-notex-readable-fallback") {
		addIssue(55, "읽기 안전장치 슬라이드로 대체되어 템플릿 고유 디자인과 시각 주인공이 사라졌습니다.")
	}
	if pptHTMLGoFmtDiagnosticPattern.MatchString(markup) || strings.Contains(markup, "BADINDEX") {
		addIssue(45, "Go 포맷 진단 문자열이나 BADINDEX가 화면에 남아 있습니다.")
	}
	if pptHTMLPromptFragmentPattern.MatchString(visibleText) {
		addIssue(35, "대제목, 포인트, 레이아웃 같은 프롬프트 파편이 최종 화면 텍스트로 노출되었습니다.")
	}
	if strings.Contains(lowerMarkup, "<script") {
		addIssue(50, "오프라인 슬라이드에 허용되지 않는 script 태그가 포함되어 있습니다.")
	}
	titleValues := firstPPTHTMLTextMatches(markup, `(?is)<h[1-2]\b[^>]*>([\s\S]*?)</h[1-2]>`, 2)
	if len(titleValues) > 0 && len([]rune(titleValues[0])) > 42 {
		addIssue(18, "첫 제목이 너무 길어 16:9 화면에서 잘리거나 본문을 침범할 가능성이 큽니다.")
	}
	if len([]rune(visibleText)) > 620 {
		addIssue(14, "한 장의 화면 텍스트 총량이 많아 발표용 슬라이드보다 문서 페이지처럼 보입니다.")
	}

	textBlocks := countPPTHTMLPattern(pptHTMLTextBlockPattern, markup)
	listLikeBlocks := countPPTHTMLPattern(pptHTMLListLikePattern, markup)
	numberBadges := countPPTHTMLPattern(pptHTMLNumberBadgePattern, markup)
	hasVisualLead := pptHTMLVisualLeadPattern.MatchString(markup)

	if !hasVisualLead && len([]rune(visibleText)) > 40 {
		addIssue(18, "시각 주인공이나 발표자료 전용 장면 컴포넌트 없이 텍스트만 배치되어 완성도가 낮습니다.")
	}
	if !hasVisualLead && textBlocks >= 6 {
		addIssue(22, "시각 주인공 없이 텍스트 블록만 여러 개 쌓여 있어 슬라이드 덱 디자인 레퍼런스의 장면성이 부족합니다.")
	}
	if listLikeBlocks >= 5 && numberBadges >= 3 {
		addIssue(24, "번호가 붙은 행/카드가 반복되어 안전한 텍스트 목록 구조처럼 보입니다.")
	}
	if textBlocks >= 10 && !strings.Contains(lowerMarkup, "<svg") && !strings.Contains(lowerMarkup, "<figure") {
		addIssue(16, "한 장에 텍스트 블록이 너무 많아 핵심 메시지와 보조 근거의 위계가 약합니다.")
	}
	if len([]rune(visibleText)) < 24 {
		addIssue(20, "슬라이드에 실제 발표용 문장이 거의 없어 빈 구조물처럼 보일 수 있습니다.")
	}

	if score < 0 {
		score = 0
	}

	return pptHTMLDesignReview{
		Score:         score,
		NeedsRevision: score < 80 || len(issues) > 0 && score < 88,
		Issues:        issues,
	}
}

func stripPPTHTMLText(value string) string {
	value = pptHTMLStyleTagPattern.ReplaceAllString(value, " ")
	value = pptHTMLScriptTagPattern.ReplaceAllString(value, " ")
	value = regexp.MustCompile(`(?is)<svg\b[\s\S]*?</svg>`).ReplaceAllString(value, " ")
	value = regexp.MustCompile(`(?is)<[^>]+>`).ReplaceAllString(value, " ")
	value = html.UnescapeString(value)
	value = strings.Join(strings.Fields(value), " ")
	return strings.TrimSpace(value)
}

func firstPPTHTMLTextMatches(markup, pattern string, limit int) []string {
	re := regexp.MustCompile(pattern)
	seen := map[string]bool{}
	var values []string
	for _, match := range re.FindAllStringSubmatch(markup, -1) {
		if len(match) < 2 {
			continue
		}
		text := stripPPTHTMLText(match[1])
		if len([]rune(text)) < 2 || seen[text] {
			continue
		}
		seen[text] = true
		values = append(values, text)
		if limit > 0 && len(values) >= limit {
			break
		}
	}
	return values
}

func truncatePPTHTMLRunes(value string, limit int) string {
	runes := []rune(strings.TrimSpace(value))
	if limit <= 0 || len(runes) <= limit {
		return string(runes)
	}
	return string(runes[:limit]) + "..."
}

func fallbackReadablePPTHTMLSlideSnippet(slideNumber int, raw string) string {
	titleValues := firstPPTHTMLTextMatches(raw, `(?is)<h[1-3]\b[^>]*>([\s\S]*?)</h[1-3]>`, 1)
	pointValues := firstPPTHTMLTextMatches(raw, `(?is)<(?:p|li|blockquote|dt|dd|th|td|strong)\b[^>]*>([\s\S]*?)</(?:p|li|blockquote|dt|dd|th|td|strong)>`, 5)
	allText := stripPPTHTMLText(raw)

	title := fmt.Sprintf("슬라이드 %02d", slideNumber)
	if len(titleValues) > 0 {
		title = titleValues[0]
	} else if allText != "" {
		title = truncatePPTHTMLRunes(allText, 46)
	}

	var points []string
	seen := map[string]bool{title: true}
	for _, point := range pointValues {
		point = truncatePPTHTMLRunes(point, 120)
		if point == "" || seen[point] || strings.Contains(title, point) {
			continue
		}
		seen[point] = true
		points = append(points, point)
	}
	if len(points) == 0 && allText != "" && allText != title {
		points = append(points, truncatePPTHTMLRunes(allText, 140))
	}
	if len(points) == 0 {
		points = append(points, "자료에서 확인된 핵심 판단을 브리핑 장면으로 재구성했습니다.")
	}

	className := fmt.Sprintf("slide-%02d-readable", slideNumber)
	variant := "is-dossier"
	switch slideNumber % 4 {
	case 0:
		variant = "is-ledger"
	case 1:
		variant = "is-poster"
	case 2:
		variant = "is-map"
	}

	lead := "자료에서 확인되는 핵심 판단을 한 장면으로 요약합니다."
	evidence := points
	if len(points) > 0 {
		lead = points[0]
		if len(points) > 1 {
			evidence = points[1:]
		}
	}
	if len(evidence) == 0 && allText != "" && allText != title && allText != lead {
		evidence = append(evidence, truncatePPTHTMLRunes(allText, 120))
	}
	if len(evidence) == 0 {
		evidence = append(evidence, "원문 자료의 근거를 중심으로 판단 구조를 재배치했습니다.")
	}

	labels := []string{"자료", "구조", "판단"}
	var evidenceBuilder strings.Builder
	for i, point := range evidence {
		if i >= 3 {
			break
		}
		label := labels[i%len(labels)]
		evidenceBuilder.WriteString(`<article class="evidence-card" data-role="evidence-card"><span>`)
		evidenceBuilder.WriteString(label)
		evidenceBuilder.WriteString(`</span><p>`)
		evidenceBuilder.WriteString(html.EscapeString(point))
		evidenceBuilder.WriteString(`</p></article>`)
	}

	return fmt.Sprintf(`<style data-notex-readable-fallback>
.%[1]s{width:1600px;height:900px;overflow:hidden;position:relative;background:#f6f1e7;color:#18130f;font-family:system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;padding:64px 72px 52px;display:grid;grid-template-rows:54px 1fr 34px;gap:30px}
.%[1]s::before{content:"";position:absolute;inset:0;background:linear-gradient(90deg,rgba(169,4,11,.07) 1px,transparent 1px),linear-gradient(0deg,rgba(24,19,15,.05) 1px,transparent 1px);background-size:44px 44px;pointer-events:none}
.%[1]s .accent-rail{position:absolute;left:72px;right:72px;top:52px;height:5px;background:#a9040b}
.%[1]s .deck-frame{position:relative;z-index:1;display:flex;align-items:flex-end;justify-content:space-between;border-bottom:1px solid rgba(24,19,15,.16);padding-bottom:14px;color:#766d60;font-size:18px;font-weight:800;letter-spacing:.02em}
.%[1]s .page{font-size:28px;color:#a9040b;font-weight:900}
.%[1]s .composition{position:relative;z-index:1;display:grid;grid-template-columns:minmax(0,900px) 1fr;gap:58px;align-items:stretch}
.%[1]s.is-map .composition,.%[1]s.is-ledger .composition{grid-template-columns:510px minmax(0,1fr)}
.%[1]s.is-map .copy,.%[1]s.is-ledger .copy{order:2}
.%[1]s.is-map .visual,.%[1]s.is-ledger .visual{order:1}
.%[1]s .copy{display:grid;align-content:center;gap:30px;min-width:0}
.%[1]s h1{margin:0;max-width:900px;font-size:88px;line-height:.98;font-weight:900;letter-spacing:0;word-break:keep-all;overflow-wrap:break-word}
.%[1]s.is-poster h1{font-size:108px;max-width:1000px}
.%[1]s .lead{margin:0;max-width:860px;color:#3e352b;font-size:31px;line-height:1.45;font-weight:700;word-break:keep-all;overflow-wrap:break-word}
.%[1]s .evidence-strip{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:4px}
.%[1]s .evidence-card{min-height:132px;border-top:4px solid #a9040b;background:rgba(238,229,212,.72);padding:20px 20px 22px;display:grid;align-content:start;gap:12px}
.%[1]s .evidence-card span{color:#a9040b;font-size:17px;font-weight:900}
.%[1]s .evidence-card p{margin:0;color:#18130f;font-size:24px;line-height:1.38;font-weight:700;word-break:keep-all;overflow-wrap:break-word}
.%[1]s .visual{position:relative;min-height:610px;border:1px solid rgba(169,4,11,.24);background:linear-gradient(145deg,rgba(255,255,255,.34),rgba(238,229,212,.72));overflow:hidden}
.%[1]s .visual::before{content:"";position:absolute;inset:64px;border:3px solid rgba(169,4,11,.5)}
.%[1]s .visual::after{content:"";position:absolute;left:88px;right:88px;top:50%%;height:3px;background:#a9040b;box-shadow:0 -120px 0 rgba(169,4,11,.18),0 120px 0 rgba(169,4,11,.18)}
.%[1]s .visual-mark{position:absolute;left:92px;top:96px;color:#a9040b;font-size:126px;font-weight:900;line-height:.86}
.%[1]s .visual-caption{position:absolute;left:92px;right:92px;bottom:86px;color:#5e5448;font-size:24px;line-height:1.45;font-weight:800;word-break:keep-all}
.%[1]s.is-ledger .visual{background:#18130f;color:#f6f1e7}
.%[1]s.is-ledger .visual::before{border-color:rgba(246,241,231,.35)}
.%[1]s.is-ledger .visual::after{background:#f6f1e7;box-shadow:0 -120px 0 rgba(246,241,231,.18),0 120px 0 rgba(246,241,231,.18)}
.%[1]s footer{position:relative;z-index:1;display:flex;justify-content:space-between;border-top:1px solid rgba(24,19,15,.18);padding-top:12px;color:#867c6e;font-size:17px;font-weight:700}
</style>
<section class="slide %[1]s %[2]s">
  <div class="accent-rail" aria-hidden="true"></div>
  <header class="deck-frame" data-role="deck-frame"><span>전략 브리핑</span><span class="page">%[6]02d</span></header>
  <main class="composition" data-role="slide-composition">
    <section class="copy" data-role="hero-type">
      <h1>%[3]s</h1>
      <p class="lead">%[4]s</p>
      <div class="evidence-strip" data-role="evidence-rail">%[5]s</div>
    </section>
    <aside class="visual" data-role="command-map" aria-hidden="true">
      <div class="visual-mark">%[6]02d</div>
      <div class="visual-caption">자료의 판단 축을 한 화면에서 읽히도록 재구성한 브리핑 장면</div>
    </aside>
  </main>
  <footer data-role="source-rail"><span>자료 기반 브리핑</span><span>HTML 슬라이드</span></footer>
</section>`, className, variant, html.EscapeString(title), html.EscapeString(lead), evidenceBuilder.String(), slideNumber)
}

func cleanPPTHTMLSlideSnippet(raw string, slideNumber int) (string, error) {
	cleaned := strings.TrimSpace(raw)
	cleaned = sanitizePPTHTMLGoFormatArtifacts(cleaned, slideNumber)
	cleaned = strings.TrimPrefix(cleaned, "```html")
	cleaned = strings.TrimPrefix(cleaned, "```HTML")
	cleaned = strings.TrimPrefix(cleaned, "```")
	cleaned = strings.TrimSuffix(cleaned, "```")
	cleaned = pptHTMLScriptTagPattern.ReplaceAllString(cleaned, "")
	cleaned = pptHTMLImportantPattern.ReplaceAllString(cleaned, "")
	cleaned = capPPTHTMLFontSizes(cleaned)

	styleParts := pptHTMLStyleTagPattern.FindAllString(cleaned, -1)
	section := pptHTMLSlideSectionPattern.FindString(cleaned)
	if strings.TrimSpace(section) == "" {
		return "", fmt.Errorf("generated slide %d did not contain a .slide section", slideNumber)
	}
	if strings.Contains(strings.ToLower(section), "<script") {
		return "", fmt.Errorf("generated slide %d contained a script tag", slideNumber)
	}
	if isRiskyPPTHTMLSnippet(cleaned) {
		return fallbackReadablePPTHTMLSlideSnippet(slideNumber, cleaned), nil
	}
	section = normalizePPTHTMLSlideSection(section, slideNumber)

	var builder strings.Builder
	for _, style := range styleParts {
		builder.WriteString(style)
		builder.WriteString("\n")
	}
	builder.WriteString(pptHTMLQualityGuardStyle(slideNumber))
	builder.WriteString("\n")
	builder.WriteString(section)
	return strings.TrimSpace(builder.String()), nil
}

func fallbackPPTHTMLSlideSnippet(slideNumber int, err error) string {
	message := "슬라이드 생성 중 오류가 발생했습니다"
	if err != nil {
		message = err.Error()
	}
	return fmt.Sprintf(`<style>
.slide-%02d-error{display:grid;place-items:center;padding:80px;background:#f6f1e7;color:#18130f}
.slide-%02d-error .box{max-width:820px;border-top:4px solid #a9040b;padding-top:28px}
.slide-%02d-error h2{margin:0 0 18px;font-size:64px;line-height:.95}
.slide-%02d-error p{margin:0;font-size:22px;color:#867c6e;line-height:1.5}
</style>
<section class="slide slide-%02d-error">
  <div class="box">
    <h2>슬라이드 %02d 생성 실패</h2>
    <p>%s</p>
  </div>
</section>`, slideNumber, slideNumber, slideNumber, slideNumber, slideNumber, slideNumber, html.EscapeString(message))
}

func (s *Server) startPPTHTMLProgressiveGeneration(noteID string, req TransformationRequest, sources []Source) {
	if noteID == "" || s == nil || s.agent == nil {
		return
	}

	go func() {
		ctx, cancel := context.WithTimeout(context.Background(), pptSlideRenderTimeout)
		defer cancel()
		if err := s.generatePPTHTMLProgressiveForNote(ctx, noteID, req, sources); err != nil {
			golog.Errorf("failed to generate progressive html ppt for note %s: %v", noteID, err)
		}
	}()
}

func (s *Server) generatePPTHTMLProgressiveForNote(ctx context.Context, noteID string, req TransformationRequest, sources []Source) error {
	total := pptSlideCountForLength(req.Length)
	style := getPPTTemplateStyle(req.Style)
	sourceContext := truncateForPrompt(s.agent.buildSourceContext(sources), 12000)
	deckPlan, planErr := s.generatePPTHTMLDeckPlan(ctx, req, style, sourceContext, total)
	if planErr != nil {
		golog.Warnf("failed to generate ppt html deck plan for note %s: %v", noteID, planErr)
	}
	snippets := make([]string, 0, total)
	failedCount := 0

	for i := 1; i <= total; i++ {
		if err := ctx.Err(); err != nil {
			return err
		}

		snippet, err := s.generatePPTHTMLSlideSnippet(ctx, req, style, sourceContext, deckPlan, i, total, snippets)
		if err != nil {
			golog.Errorf("failed to generate html slide %d/%d: %v", i, total, err)
			failedCount++
			snippet = fallbackPPTHTMLSlideSnippet(i, err)
		}
		snippets = append(snippets, snippet)

		latestNote, err := s.store.GetNote(ctx, noteID)
		if err != nil {
			return fmt.Errorf("failed to reload ppt html note: %w", err)
		}
		metadata := cloneMetadata(latestNote.Metadata)
		for key, value := range buildPPTHTMLProgressMetadata(total, len(snippets)-failedCount, failedCount, "running", fmt.Sprintf("%d/%d 슬라이드를 생성했습니다", len(snippets), total), metadataStringValue(metadata["image_error"])) {
			metadata[key] = value
		}
		metadata["html_slides"] = append([]string(nil), snippets...)
		metadata["html_deck_plan"] = deckPlan
		content := buildProgressivePPTHTMLDocument(snippets, total, fmt.Sprintf("%d/%d 슬라이드 생성 중", len(snippets), total))
		if _, err := s.store.UpdateNote(ctx, latestNote.ID, latestNote.Title, content, metadata); err != nil {
			return fmt.Errorf("failed to persist html slide progress: %w", err)
		}
	}

	latestNote, err := s.store.GetNote(ctx, noteID)
	if err != nil {
		return fmt.Errorf("failed to reload ppt html note for final update: %w", err)
	}
	status := "completed"
	message := fmt.Sprintf("%d개 HTML 슬라이드 덱을 생성했습니다", total)
	imageErr := ""
	if failedCount > 0 {
		status = "partial"
		message = fmt.Sprintf("%d/%d 슬라이드를 생성했고 %d개는 오류 슬라이드로 대체했습니다", total-failedCount, total, failedCount)
		imageErr = message
	}
	metadata := cloneMetadata(latestNote.Metadata)
	for key, value := range buildPPTHTMLProgressMetadata(total, total-failedCount, failedCount, status, message, imageErr) {
		metadata[key] = value
	}
	metadata["html_slides"] = append([]string(nil), snippets...)
	metadata["html_deck_plan"] = deckPlan
	content := buildProgressivePPTHTMLDocument(snippets, total, "완료")
	if _, err := s.store.UpdateNote(ctx, latestNote.ID, latestNote.Title, content, metadata); err != nil {
		return fmt.Errorf("failed to persist final html deck: %w", err)
	}
	return nil
}

func (s *Server) generatePPTHTMLSlideSnippet(ctx context.Context, req TransformationRequest, style pptTemplateStyle, sourceContext string, deckPlan pptHTMLDeckPlan, slideNumber, totalSlides int, previousSnippets []string) (string, error) {
	previousContext := ""
	if len(previousSnippets) > 0 {
		previousContext = truncateForPrompt(strings.Join(previousSnippets, "\n"), 2600)
	}

	prompt := buildPPTHTMLSlidePrompt(req, style, sourceContext, previousContext, slideNumber, totalSlides, deckPlan)
	response, err := s.agent.generateTextWithModel(ctx, prompt, "gemini-3-flash-preview")
	if err != nil {
		return "", err
	}
	cleaned, err := cleanPPTHTMLSlideSnippet(response, slideNumber)
	if err != nil {
		return "", err
	}

	review := reviewPPTHTMLSlideSnippet(cleaned, slideNumber)
	if !review.NeedsRevision {
		return cleaned, nil
	}

	golog.Warnf("ppt html slide %d/%d triggered design revision: score=%d issues=%s", slideNumber, totalSlides, review.Score, strings.Join(review.Issues, "; "))
	revisionBasis := cleaned
	if strings.Contains(cleaned, "data-notex-readable-fallback") {
		revisionBasis = response
	}
	revisionPrompt := buildPPTHTMLRevisionPrompt(req, style, sourceContext, previousContext, slideNumber, totalSlides, revisionBasis, review, deckPlan)
	revisionResponse, revisionErr := s.agent.generateTextWithModel(ctx, revisionPrompt, "gemini-3-flash-preview")
	if revisionErr != nil {
		golog.Warnf("failed to revise ppt html slide %d/%d: %v", slideNumber, totalSlides, revisionErr)
		return cleaned, nil
	}
	revised, cleanErr := cleanPPTHTMLSlideSnippet(revisionResponse, slideNumber)
	if cleanErr != nil {
		golog.Warnf("failed to clean revised ppt html slide %d/%d: %v", slideNumber, totalSlides, cleanErr)
		return cleaned, nil
	}
	revisedReview := reviewPPTHTMLSlideSnippet(revised, slideNumber)
	if !revisedReview.NeedsRevision || revisedReview.Score >= review.Score+10 {
		if revisedReview.NeedsRevision {
			golog.Warnf("revised ppt html slide %d/%d still has design issues: score=%d issues=%s", slideNumber, totalSlides, revisedReview.Score, strings.Join(revisedReview.Issues, "; "))
		}
		return revised, nil
	}

	golog.Warnf("kept original ppt html slide %d/%d after revision did not improve enough: original=%d revised=%d", slideNumber, totalSlides, review.Score, revisedReview.Score)
	return cleaned, nil
}

func (s *Server) startPPTSlideGeneration(noteID string, slides []Slide, assetUserID string) bool {
	if noteID == "" || len(slides) == 0 {
		return false
	}
	if _, loaded := s.pptSlideJobs.LoadOrStore(noteID, struct{}{}); loaded {
		return false
	}

	slidesCopy := append([]Slide(nil), slides...)
	go func() {
		defer s.pptSlideJobs.Delete(noteID)

		ctx, cancel := context.WithTimeout(context.Background(), pptSlideRenderTimeout)
		defer cancel()

		if err := s.generatePPTSlidesForNote(ctx, noteID, slidesCopy, assetUserID); err != nil {
			golog.Errorf("failed to finish ppt slide generation for note %s: %v", noteID, err)
		}
	}()

	return true
}

func (s *Server) maybeResumePPTSlideGeneration(note *Note) bool {
	if note == nil || note.Type != "ppt" || s.agent == nil {
		return false
	}

	metadata := note.Metadata
	if metadataStringValue(metadata["ppt_render_mode"]) == pptRenderModeHTML || strings.Contains(metadataStringValue(metadata["slide_generation_renderer"]), "html") {
		return false
	}

	status := strings.ToLower(strings.TrimSpace(metadataStringValue(metadata["slide_generation_status"])))
	if status != "pending" && status != "running" {
		return false
	}
	if metadataIntValue(metadata["generated_slide_count"]) > 0 || metadataIntValue(metadata["processed_slide_count"]) > 0 {
		return false
	}

	slides := s.agent.ParsePPTSlides(note.Content)
	if len(slides) == 0 || len(slides) > maxPPTSlideImageCount {
		return false
	}

	if !s.isPPTSlideImageGenerationConfigured() {
		s.markPPTSlideImageGenerationUnavailable(note, slides)
		return false
	}

	assetUserID := strings.TrimSpace(metadataStringValue(metadata[internalNoteAssetUserKey]))
	if started := s.startPPTSlideGeneration(note.ID, slides, assetUserID); started {
		golog.Infof("resumed ppt slide generation for note %s (%d slides)", note.ID, len(slides))
		return true
	}

	return false
}

func (s *Server) markPPTSlideImageGenerationUnavailable(note *Note, slides []Slide) bool {
	if s == nil || note == nil || len(slides) == 0 {
		return false
	}

	count := len(slides)
	metadata := cloneMetadata(note.Metadata)
	slideSlots := coerceMetadataStringSlice(metadata["slides"], count)
	metadata["ppt_render_mode"] = pptRenderModeMaster
	metadata["slide_count"] = count
	metadata["slides"] = slideSlots
	metadata["generated_slide_count"] = countNonEmptyStrings(slideSlots)
	metadata["processed_slide_count"] = count
	metadata["failed_slide_count"] = 0
	metadata["slide_generation_progress"] = 100
	metadata["slide_generation_status"] = "completed"
	metadata["slide_generation_message"] = fmt.Sprintf("%d개 슬라이드 마스터 덱을 표시합니다", count)
	metadata["image_generation_disabled"] = true
	delete(metadata, "image_error")

	updated, err := s.store.UpdateNote(context.Background(), note.ID, note.Title, note.Content, metadata)
	if err != nil {
		golog.Warnf("failed to mark ppt image generation unavailable for note %s: %v", note.ID, err)
		return false
	}

	note.Title = updated.Title
	note.Content = updated.Content
	note.Metadata = updated.Metadata
	return true
}

func buildPPTDeckMetadata(slides []Slide) map[string]interface{} {
	count := len(slides)
	metadata := map[string]interface{}{
		"ppt_render_mode":       pptRenderModeMaster,
		"slide_count":           count,
		"generated_slide_count": 0,
		"processed_slide_count": count,
		"failed_slide_count":    0,
		"slide_generation_progress": func() int {
			if count == 0 {
				return 0
			}
			return 100
		}(),
		"slides": make([]string, count),
	}

	if count == 0 {
		metadata["slide_generation_status"] = "error"
		metadata["slide_generation_message"] = "슬라이드 구조를 만들지 못했습니다"
		metadata["image_error"] = "슬라이드 본문을 파싱하지 못했습니다"
		return metadata
	}

	metadata["slide_generation_status"] = "completed"
	metadata["slide_generation_message"] = fmt.Sprintf("%d개 슬라이드 마스터 덱을 준비했습니다", count)
	return metadata
}

func buildPPTHTMLDeckMetadata(content string) map[string]interface{} {
	count := countPPTHTMLSlides(content)
	metadata := map[string]interface{}{
		"ppt_render_mode":            pptRenderModeHTML,
		"slide_count":                count,
		"generated_slide_count":      count,
		"processed_slide_count":      count,
		"failed_slide_count":         0,
		"slide_generation_progress":  100,
		"slide_generation_status":    "completed",
		"slide_generation_message":   fmt.Sprintf("%d개 HTML 슬라이드 덱을 생성했습니다", count),
		"html_deck":                  true,
		"slides":                     make([]string, count),
		"slide_generation_renderer":  "html-first",
		"slide_generation_artifact":  "self-contained-html",
		"slide_generation_edit_mode": "code",
	}
	if count == 0 {
		metadata["slide_generation_status"] = "error"
		metadata["slide_generation_progress"] = 0
		metadata["slide_generation_message"] = "HTML 슬라이드 구조를 찾지 못했습니다"
		metadata["image_error"] = "HTML 덱에서 .slide 섹션을 찾지 못했습니다"
	}
	return metadata
}

func normalizeUpdatedNoteMetadata(existing *Note, content string, metadata map[string]interface{}) (map[string]interface{}, error) {
	normalized := normalizeNoteMetadataForStorage(metadata)
	if existing == nil || existing.Type != "ppt" {
		return normalized, nil
	}

	trimmed := strings.TrimSpace(content)
	lower := strings.ToLower(trimmed)
	isHTMLCandidate := pptHTMLDocumentPattern.MatchString(trimmed) || strings.Contains(lower, "<html")
	if !isHTMLCandidate {
		return normalized, nil
	}
	if strings.Contains(lower, "<script") {
		return nil, fmt.Errorf("슬라이드 HTML에는 script 태그를 저장할 수 없습니다")
	}
	if !isGeneratedPPTHTMLContent(trimmed) {
		return nil, fmt.Errorf("슬라이드 HTML에서 .slide 섹션을 찾지 못했습니다")
	}

	editMode := metadataStringValue(normalized["slide_generation_edit_mode"])
	editor := metadataStringValue(normalized["slide_generation_editor"])
	editedAt := metadataStringValue(normalized["slide_generation_edited_at"])
	message := metadataStringValue(normalized["slide_generation_message"])

	for key, value := range buildPPTHTMLDeckMetadata(trimmed) {
		normalized[key] = value
	}
	if editMode != "" {
		normalized["slide_generation_edit_mode"] = editMode
	}
	if editor != "" {
		normalized["slide_generation_editor"] = editor
	}
	if editedAt != "" {
		normalized["slide_generation_edited_at"] = editedAt
	}
	if message != "" {
		normalized["slide_generation_message"] = message
	}
	delete(normalized, "image_error")
	delete(normalized, "image_generation_disabled")
	delete(normalized, "html_slides")

	return normalized, nil
}

func markPPTDeckMetadataPendingImageGeneration(metadata map[string]interface{}, count int) {
	if metadata == nil || count <= 0 {
		return
	}

	metadata["generated_slide_count"] = 0
	metadata["processed_slide_count"] = 0
	metadata["failed_slide_count"] = 0
	metadata["slide_generation_progress"] = 0
	metadata["slide_generation_status"] = "pending"
	metadata["slide_generation_message"] = fmt.Sprintf("0/%d 슬라이드 이미지를 생성 대기 중입니다", count)
	metadata["slides"] = make([]string, count)
}

func (s *Server) shouldGeneratePPTSlideImages(slides []Slide) bool {
	if len(slides) == 0 || len(slides) > maxPPTSlideImageCount {
		return false
	}
	return s.isPPTSlideImageGenerationConfigured()
}

func (s *Server) isPPTSlideImageGenerationConfigured() bool {
	if s == nil || s.agent == nil || s.agent.imageProvider == nil {
		return false
	}

	switch strings.ToLower(strings.TrimSpace(s.cfg.ImageProvider)) {
	case "gemini":
		return strings.TrimSpace(s.cfg.GeminiImageKey()) != ""
	case "glm":
		return strings.TrimSpace(s.cfg.GLMAPIKey) != ""
	case "zimage":
		return strings.TrimSpace(s.cfg.ZImageAPIKey) != ""
	default:
		return false
	}
}

func normalizeImageGenerationError(err error) string {
	if err == nil {
		return ""
	}

	raw := strings.TrimSpace(err.Error())
	if raw == "" {
		return ""
	}

	lower := strings.ToLower(raw)
	switch {
	case strings.Contains(lower, "gemini_api_key is not set"):
		return "Gemini 이미지 생성 API 키가 설정되지 않았습니다. GEMINI_IMAGE_MODEL_API_KEY, GOOGLE_API_KEY, 또는 GEMINI_API_KEY를 설정한 뒤 서버를 다시 시작하세요."
	case strings.Contains(lower, "슬라이드 이미지 생성기가 설정되지 않았습니다"):
		return "슬라이드 이미지 생성기가 설정되지 않았습니다. IMAGE_PROVIDER와 관련 API 키를 확인하세요."
	case strings.Contains(lower, "no image data in response"):
		return "이미지 생성 응답에 실제 이미지 데이터가 포함되지 않았습니다. 모델 또는 프롬프트를 다시 확인하세요."
	default:
		return raw
	}
}

func (s *Server) generatePPTSlidesForNote(ctx context.Context, noteID string, slides []Slide, assetUserID string) error {
	note, err := s.store.GetNote(ctx, noteID)
	if err != nil {
		return fmt.Errorf("failed to load ppt note: %w", err)
	}

	totalSlides := len(slides)
	runningMetadata := cloneMetadata(note.Metadata)
	if strings.TrimSpace(assetUserID) != "" {
		runningMetadata[internalNoteAssetUserKey] = strings.TrimSpace(assetUserID)
	}
	runningMetadata["slide_count"] = totalSlides
	runningMetadata["slides"] = coerceMetadataStringSlice(runningMetadata["slides"], totalSlides)
	runningMetadata["generated_slide_count"] = 0
	runningMetadata["processed_slide_count"] = 0
	runningMetadata["failed_slide_count"] = 0
	runningMetadata["slide_generation_progress"] = 0
	runningMetadata["slide_generation_status"] = "running"
	runningMetadata["slide_generation_message"] = fmt.Sprintf("0/%d 슬라이드 미리보기를 준비했습니다", totalSlides)
	note, err = s.store.UpdateNote(ctx, note.ID, note.Title, note.Content, runningMetadata)
	if err != nil {
		return fmt.Errorf("failed to mark ppt slide generation as running: %w", err)
	}

	processedCount := 0
	generatedCount := 0
	failedCount := 0

	progressCallback := func(index int, slideURL string, slideErr error) error {
		processedCount++
		if slideURL != "" {
			generatedCount++
		}
		if slideErr != nil {
			failedCount++
		}

		latestNote, err := s.store.GetNote(ctx, noteID)
		if err != nil {
			return fmt.Errorf("failed to reload ppt note during progress update: %w", err)
		}

		progressMetadata := cloneMetadata(latestNote.Metadata)
		progressSlides := coerceMetadataStringSlice(progressMetadata["slides"], totalSlides)
		if index >= 0 && index < len(progressSlides) && slideURL != "" {
			progressSlides[index] = slideURL
		}

		progressMetadata["slide_count"] = totalSlides
		progressMetadata["slides"] = progressSlides
		progressMetadata["generated_slide_count"] = generatedCount
		progressMetadata["processed_slide_count"] = processedCount
		progressMetadata["failed_slide_count"] = failedCount
		if totalSlides > 0 {
			progressMetadata["slide_generation_progress"] = processedCount * 100 / totalSlides
		} else {
			progressMetadata["slide_generation_progress"] = 100
		}
		progressMetadata["slide_generation_status"] = "running"

		if slideErr != nil {
			progressMetadata["slide_generation_message"] = fmt.Sprintf("%d/%d 슬라이드를 처리했고 %d개가 실패했습니다", processedCount, totalSlides, failedCount)
		} else {
			progressMetadata["slide_generation_message"] = fmt.Sprintf("%d/%d 슬라이드 미리보기를 준비했습니다", generatedCount, totalSlides)
		}

		if _, err := s.store.UpdateNote(ctx, latestNote.ID, latestNote.Title, latestNote.Content, progressMetadata); err != nil {
			return fmt.Errorf("failed to persist ppt progress update: %w", err)
		}

		return nil
	}

	slideURLs, finalFailedCount, failureReason, genErr := s.generatePPTSlideImages(ctx, slides, assetUserID, progressCallback)

	latestNote, err := s.store.GetNote(ctx, noteID)
	if err != nil {
		return fmt.Errorf("failed to reload ppt note before saving slides: %w", err)
	}

	finalMetadata := cloneMetadata(latestNote.Metadata)
	finalMetadata["slide_count"] = totalSlides
	finalMetadata["slides"] = slideURLs
	finalMetadata["generated_slide_count"] = countNonEmptyStrings(slideURLs)
	finalMetadata["processed_slide_count"] = processedCount
	finalMetadata["failed_slide_count"] = finalFailedCount
	if totalSlides > 0 {
		finalMetadata["slide_generation_progress"] = processedCount * 100 / totalSlides
	} else {
		finalMetadata["slide_generation_progress"] = 100
	}

	switch {
	case genErr != nil:
		finalMetadata["slide_generation_status"] = "error"
		finalMetadata["slide_generation_message"] = fmt.Sprintf("%d/%d 슬라이드만 준비된 상태에서 생성이 중단되었습니다", generatedCount, totalSlides)
		finalMetadata["image_error"] = normalizeImageGenerationError(genErr)
	case finalFailedCount > 0 && countNonEmptyStrings(slideURLs) > 0:
		finalMetadata["slide_generation_status"] = "partial"
		finalMetadata["slide_generation_message"] = fmt.Sprintf("%d/%d 슬라이드 미리보기를 준비했습니다", countNonEmptyStrings(slideURLs), totalSlides)
		if failureReason != "" {
			finalMetadata["image_error"] = fmt.Sprintf("%d개 슬라이드 중 %d개 이미지를 생성하지 못했습니다: %s", len(slides), finalFailedCount, failureReason)
		} else {
			finalMetadata["image_error"] = fmt.Sprintf("%d개 슬라이드 중 %d개 이미지를 생성하지 못했습니다", len(slides), finalFailedCount)
		}
	case finalFailedCount > 0:
		finalMetadata["slide_generation_status"] = "error"
		finalMetadata["slide_generation_message"] = "슬라이드 이미지를 준비하지 못했습니다"
		if failureReason != "" {
			finalMetadata["image_error"] = failureReason
		} else {
			finalMetadata["image_error"] = fmt.Sprintf("%d개 슬라이드 이미지를 생성하지 못했습니다", finalFailedCount)
		}
	default:
		finalMetadata["slide_generation_status"] = "completed"
		finalMetadata["slide_generation_message"] = fmt.Sprintf("%d/%d 슬라이드 미리보기를 준비했습니다", countNonEmptyStrings(slideURLs), totalSlides)
		delete(finalMetadata, "image_error")
	}

	if _, err := s.store.UpdateNote(ctx, latestNote.ID, latestNote.Title, latestNote.Content, finalMetadata); err != nil {
		return fmt.Errorf("failed to save ppt slide images: %w", err)
	}

	return nil
}

func (s *Server) generatePPTSlideImages(ctx context.Context, slides []Slide, assetUserID string, onProgress func(index int, slideURL string, slideErr error) error) ([]string, int, string, error) {
	if s.agent == nil || s.agent.imageProvider == nil {
		return nil, 0, normalizeImageGenerationError(fmt.Errorf("슬라이드 이미지 생성기가 설정되지 않았습니다")), fmt.Errorf("슬라이드 이미지 생성기가 설정되지 않았습니다")
	}

	imageModel := s.getImageModelForProvider()
	slideURLs := make([]string, len(slides))
	failedCount := 0
	firstFailureReason := ""

	golog.Infof("generating %d slides for ppt...", len(slides))
	for i, slide := range slides {
		if err := ctx.Err(); err != nil {
			return slideURLs, failedCount, firstFailureReason, fmt.Errorf("슬라이드 이미지 생성이 중단되었습니다: %w", err)
		}

		golog.Infof("generating image for slide %d/%d...", i+1, len(slides))
		prompt := buildPPTSlideImagePrompt(slide, i+1, len(slides))

		imagePath, err := s.agent.imageProvider.GenerateImage(ctx, imageModel, prompt, assetUserID, fmt.Sprintf("ppt_slide_%d", i+1))
		if err != nil {
			failedCount++
			if firstFailureReason == "" {
				firstFailureReason = normalizeImageGenerationError(err)
			}
			golog.Errorf("failed to generate slide %d: %v", i+1, err)
			if onProgress != nil {
				if progressErr := onProgress(i, "", err); progressErr != nil {
					return slideURLs, failedCount, firstFailureReason, progressErr
				}
			}
			continue
		}

		slideURL := filepath.Base(imagePath)
		slideURLs[i] = slideURL
		if onProgress != nil {
			if progressErr := onProgress(i, slideURL, nil); progressErr != nil {
				return slideURLs, failedCount, firstFailureReason, progressErr
			}
		}
	}

	return slideURLs, failedCount, firstFailureReason, nil
}

func coerceMetadataStringSlice(value interface{}, size int) []string {
	if size < 0 {
		size = 0
	}

	values := make([]string, size)
	switch typed := value.(type) {
	case []string:
		copy(values, typed)
	case []interface{}:
		for i := 0; i < len(typed) && i < size; i++ {
			if text, ok := typed[i].(string); ok {
				values[i] = text
			}
		}
	}

	return values
}

func metadataStringValue(value interface{}) string {
	switch typed := value.(type) {
	case string:
		return typed
	case []byte:
		return string(typed)
	default:
		return ""
	}
}

func metadataIntValue(value interface{}) int {
	switch typed := value.(type) {
	case int:
		return typed
	case int32:
		return int(typed)
	case int64:
		return int(typed)
	case float32:
		return int(typed)
	case float64:
		return int(typed)
	default:
		return 0
	}
}

func countNonEmptyStrings(values []string) int {
	count := 0
	for _, value := range values {
		if strings.TrimSpace(value) != "" {
			count++
		}
	}
	return count
}

func (s *Server) serveNoteExport(c *gin.Context, notebook *Notebook, note *Note) error {
	switch note.Type {
	case "ppt":
		return s.servePPTNoteExport(c, notebook, note)
	case "infograph":
		if note.Metadata != nil {
			if imageURL, ok := note.Metadata["image_url"].(string); ok && strings.TrimSpace(imageURL) != "" {
				return s.serveNoteAssetExport(c, notebook, note, imageURL)
			}
		}
	}

	contentType := "text/markdown; charset=utf-8"
	fileExt := ".md"
	content := note.Content

	if note.Type == "mindmap" {
		contentType = "text/plain; charset=utf-8"
		fileExt = ".mmd"
	}

	setAttachmentHeaders(c, buildNoteExportFilename(note, fileExt), contentType)
	c.String(http.StatusOK, content)
	return nil
}

func (s *Server) serveNoteAssetExport(c *gin.Context, notebook *Notebook, note *Note, assetRef string) error {
	assetPath, assetName, err := s.resolveNotebookAssetPath(noteAssetStorageUserID(note, notebook), assetRef)
	if err != nil {
		return err
	}

	ext := sanitizeUploadExtension(filepath.Ext(assetName))
	if ext == "" {
		ext = ".bin"
	}

	setAttachmentHeaders(c, buildNoteExportFilename(note, ext), contentTypeForExtension(ext))
	c.File(assetPath)
	return nil
}

func (s *Server) servePPTNoteExport(c *gin.Context, notebook *Notebook, note *Note) error {
	setAttachmentHeaders(c, buildNoteExportFilename(note, ".zip"), "application/zip")

	zipWriter := zip.NewWriter(c.Writer)

	deckFilename := "deck.md"
	if metadataStringValue(note.Metadata["ppt_render_mode"]) == pptRenderModeHTML || isGeneratedPPTHTMLContent(note.Content) {
		deckFilename = "deck.html"
	}
	if err := writeZipTextFile(zipWriter, deckFilename, note.Content); err != nil {
		_ = zipWriter.Close()
		return err
	}

	metadata := normalizeNoteMetadataForClient(note.ID, note.Metadata)
	if metadata == nil {
		metadata = map[string]interface{}{}
	}

	metadataBytes, err := json.MarshalIndent(metadata, "", "  ")
	if err != nil {
		_ = zipWriter.Close()
		return err
	}
	if err := writeZipBinaryFile(zipWriter, "metadata.json", metadataBytes); err != nil {
		_ = zipWriter.Close()
		return err
	}

	var slideRefs []string
	if note.Metadata != nil {
		slideRefs = extractMetadataStringSlice(note.Metadata["slides"])
	}

	for index, slideRef := range slideRefs {
		slideRef = strings.TrimSpace(slideRef)
		if slideRef == "" {
			continue
		}

		assetPath, assetName, err := s.resolveNotebookAssetPath(noteAssetStorageUserID(note, notebook), slideRef)
		if err != nil {
			golog.Warnf("skipping missing ppt slide asset for note %s: %v", note.ID, err)
			continue
		}

		ext := sanitizeUploadExtension(filepath.Ext(assetName))
		if ext == "" {
			ext = ".png"
		}

		if err := addZipFileFromDisk(zipWriter, fmt.Sprintf("slides/slide-%02d%s", index+1, ext), assetPath); err != nil {
			_ = zipWriter.Close()
			return err
		}
	}

	return zipWriter.Close()
}

func setAttachmentHeaders(c *gin.Context, filename, contentType string) {
	c.Header("Content-Type", contentType)
	c.Header("Cache-Control", "no-cache")
	if disposition := mime.FormatMediaType("attachment", map[string]string{"filename": filename}); disposition != "" {
		c.Header("Content-Disposition", disposition)
		return
	}
	c.Header("Content-Disposition", fmt.Sprintf("attachment; filename=%q", filename))
}

func buildNoteExportFilename(note *Note, ext string) string {
	title := strings.TrimSpace(note.Title)
	if title == "" || title == "노트" {
		title = getTitleForType(note.Type)
	}
	return SanitizeUploadFilename(title + ext)
}

func extractMetadataStringSlice(value interface{}) []string {
	switch typed := value.(type) {
	case []string:
		return append([]string(nil), typed...)
	case []interface{}:
		values := make([]string, 0, len(typed))
		for _, item := range typed {
			if text, ok := item.(string); ok {
				values = append(values, text)
			}
		}
		return values
	case string:
		trimmed := strings.TrimSpace(typed)
		if trimmed == "" {
			return nil
		}
		var values []string
		if err := json.Unmarshal([]byte(trimmed), &values); err == nil {
			return values
		}
		return []string{trimmed}
	default:
		return nil
	}
}

func writeZipTextFile(zipWriter *zip.Writer, name, content string) error {
	return writeZipBinaryFile(zipWriter, name, []byte(content))
}

func writeZipBinaryFile(zipWriter *zip.Writer, name string, content []byte) error {
	writer, err := zipWriter.Create(name)
	if err != nil {
		return err
	}
	_, err = writer.Write(content)
	return err
}

func addZipFileFromDisk(zipWriter *zip.Writer, name, assetPath string) error {
	file, err := os.Open(assetPath)
	if err != nil {
		return err
	}
	defer file.Close()

	writer, err := zipWriter.Create(name)
	if err != nil {
		return err
	}

	_, err = io.Copy(writer, file)
	return err
}

func contentTypeForExtension(ext string) string {
	switch strings.ToLower(ext) {
	case ".jpg", ".jpeg":
		return "image/jpeg"
	case ".png":
		return "image/png"
	case ".gif":
		return "image/gif"
	case ".webp":
		return "image/webp"
	case ".svg":
		return "image/svg+xml"
	case ".pdf":
		return "application/pdf"
	default:
		return "application/octet-stream"
	}
}

func (s *Server) authorizeNotebookAssetAccess(c *gin.Context, notebook *Notebook) bool {
	if notebook == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return false
	}

	if notebook.IsPublic {
		return true
	}

	userID := c.GetString("user_id")
	if userID == "" {
		c.JSON(http.StatusUnauthorized, ErrorResponse{Error: "인증이 필요합니다"})
		return false
	}

	if notebook.UserID != "" && notebook.UserID != userID && !s.isAdminUser(userID) {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: "접근이 거부되었습니다"})
		return false
	}

	return true
}

func (s *Server) serveAssetFileResponse(c *gin.Context, assetPath, assetName string, isPublic bool) {
	c.Header("Content-Type", contentTypeForExtension(filepath.Ext(assetName)))
	if isPublic {
		c.Header("Cache-Control", "public, max-age=3600")
	} else {
		c.Header("Cache-Control", "no-cache")
	}
	c.File(assetPath)
}

func decodeAssetRouteParam(value string) (string, error) {
	decoded, err := url.PathUnescape(value)
	if err != nil {
		return "", err
	}
	decoded = strings.TrimSpace(decoded)
	if decoded == "" {
		return "", fmt.Errorf("empty route param")
	}
	return decoded, nil
}

func (s *Server) handleServeSourceFile(c *gin.Context) {
	ctx := context.Background()
	sourceID, err := decodeAssetRouteParam(c.Param("sourceId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "invalid source id"})
		return
	}
	requestedFileName, err := decodeAssetRouteParam(c.Param("filename"))
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "invalid filename"})
		return
	}
	requestedName := assetFileName(requestedFileName)
	if requestedName == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "잘못된 파일 요청입니다"})
		return
	}

	source, err := s.store.GetSource(ctx, sourceID)
	if err != nil || source == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	notebook, err := s.store.GetNotebook(ctx, source.NotebookID)
	if err != nil || notebook == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	if !s.authorizeNotebookAssetAccess(c, notebook) {
		return
	}

	sourceFileName := assetFileName(source.FileName)
	if sourceFileName == "" || sourceFileName != requestedName {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	ownerUserID := sourceStorageUserID(source, notebook)
	assetPath, assetName, err := s.resolveNotebookAssetPath(ownerUserID, sourceFileName)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	s.serveAssetFileResponse(c, assetPath, assetName, notebook.IsPublic)
}

func (s *Server) handleServeNoteAsset(c *gin.Context) {
	ctx := context.Background()
	noteID, err := decodeAssetRouteParam(c.Param("noteId"))
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "invalid note id"})
		return
	}
	assetKey, err := decodeAssetRouteParam(c.Param("assetKey"))
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "invalid asset key"})
		return
	}
	requestedFileName, err := decodeAssetRouteParam(c.Param("filename"))
	if err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "invalid filename"})
		return
	}
	requestedName := assetFileName(requestedFileName)
	if assetKey == "" || requestedName == "" {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: "잘못된 파일 요청입니다"})
		return
	}

	note, err := s.store.GetNote(ctx, noteID)
	if err != nil || note == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	notebook, err := s.store.GetNotebook(ctx, note.NotebookID)
	if err != nil || notebook == nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	if !s.authorizeNotebookAssetAccess(c, notebook) {
		return
	}

	assetNameRef := noteAssetFileName(note, assetKey)
	if assetNameRef == "" || assetFileName(assetNameRef) != requestedName {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	ownerUserID := noteAssetStorageUserID(note, notebook)
	assetPath, assetName, err := s.resolveNotebookAssetPath(ownerUserID, assetNameRef)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "파일을 찾을 수 없습니다"})
		return
	}

	s.serveAssetFileResponse(c, assetPath, assetName, notebook.IsPublic)
}

func (s *Server) resolveNotebookAssetPath(ownerUserID, assetRef string) (string, string, error) {
	assetName := filepath.Base(strings.TrimSpace(assetRef))
	if assetName == "" || assetName == "." {
		return "", "", fmt.Errorf("asset not found")
	}

	assetDir := filepath.Join(".", "data", "uploads")
	if strings.TrimSpace(ownerUserID) != "" {
		assetDir = filepath.Join(assetDir, strings.TrimSpace(ownerUserID))
	}
	assetPath := filepath.Join(assetDir, assetName)
	absPath, err := filepath.Abs(assetPath)
	if err != nil {
		return "", "", err
	}

	absUploadDir, err := filepath.Abs("./data/uploads")
	if err != nil {
		return "", "", err
	}

	relPath, err := filepath.Rel(absUploadDir, absPath)
	if err != nil {
		return "", "", err
	}
	if relPath == ".." || strings.HasPrefix(relPath, ".."+string(os.PathSeparator)) {
		return "", "", fmt.Errorf("asset path is outside upload directory")
	}

	if _, err := os.Stat(absPath); err != nil {
		return "", "", err
	}

	return absPath, assetName, nil
}

func pptCreativeDesignDirectorPrompt(layoutArchetype, joinedContent, style string, slideNumber, totalSlides int) string {
	lower := strings.ToLower(joinedContent + " " + style)
	dialect := "editorial publication system"
	composition := "asymmetric editorial grid with one dominant focal object"

	switch {
	case strings.Contains(lower, "육군") || strings.Contains(lower, "국군") || strings.Contains(lower, "참모") ||
		strings.Contains(lower, "군수") || strings.Contains(lower, "병참") || strings.Contains(lower, "군사") ||
		strings.Contains(lower, "army") || strings.Contains(lower, "military") || strings.Contains(lower, "command"):
		dialect = "strategic command board"
		composition = "rank-insignia geometry, archival map lines, brass rails, and a defense briefing hierarchy"
	case strings.Contains(lower, "문서") || strings.Contains(lower, "증빙") || strings.Contains(lower, "계약") ||
		strings.Contains(lower, "감사") || strings.Contains(lower, "보고서") || strings.Contains(lower, "dossier") ||
		strings.Contains(lower, "evidence") || strings.Contains(lower, "audit"):
		dialect = "archival dossier board"
		composition = "layered documents, page tabs, evidence rails, stamps, and annotation marks"
	case strings.Contains(lower, "데이터") || strings.Contains(lower, "통계") || strings.Contains(lower, "비율") ||
		strings.Contains(lower, "차트") || strings.Contains(lower, "그래프") || strings.Contains(lower, "%") ||
		strings.Contains(lower, "data") || strings.Contains(lower, "chart"):
		dialect = "scientific data atlas"
		composition = "large quantified statement, axis-like structure, sparse chart fragments, and footnote discipline"
	case strings.Contains(lower, "swiss") || strings.Contains(lower, "grid") || strings.Contains(lower, "typographic") ||
		strings.Contains(lower, "타이포그래피") || strings.Contains(lower, "모더니스트"):
		dialect = "swiss typographic poster"
		composition = "strict grid, oversized type, hard alignment, black-white contrast, and one accent color"
	case strings.Contains(lower, "quiet") || strings.Contains(lower, "minimal") || strings.Contains(lower, "여백") ||
		strings.Contains(lower, "미니멀"):
		dialect = "quiet museum editorial"
		composition = "high whitespace, low contrast paper texture, small metadata, and one carefully placed concept block"
	}

	if slideNumber == 1 {
		composition = "cinematic cover poster with one dominant title block and one symbolic visual anchor"
	} else if slideNumber == totalSlides {
		composition = "closing manifesto slide with a strong final statement and restrained reference rail"
	} else {
		switch layoutArchetype {
		case "timeline":
			composition = "timeline scene with one continuous axis, 3 to 5 milestones, and varied marker scale"
		case "fact":
			composition = "fact poster with one oversized number or claim and one compact proof strip"
		case "image-right":
			composition = "split composition with concise copy on the left and one large visual object on the right"
		case "two-cols":
			composition = "two-column comparison with unequal column widths and a clear evidence-versus-claim role"
		case "board":
			composition = "ledger or gallery board with fewer larger evidence blocks, not equal repeated cards"
		}
	}

	return fmt.Sprintf(`Design director mode:
- Do not fill a fixed template. Invent a slide-specific composition that belongs to the same deck system.
- Selected visual dialect: %s.
- Composition for this slide: %s.
- Keep deck consistency through palette, typography, spacing, and small recurring marks, not by repeating the same card layout.
- Make this slide feel like a finished high-end design artifact: poster, editorial spread, command board, dossier, atlas, or manifesto depending on the content.
- Vary the geometry from neighboring slides. If the previous slide could use cards, this one should change scale, axis, image field, or title placement.
- Use exactly the allowed visible Korean copy. Do not expose these design instructions.

`, dialect, composition)
}

func buildPPTSlideImagePrompt(slide Slide, slideNumber, totalSlides int) string {
	type slideCopyBrief struct {
		title     string
		subtitle  string
		evidence  []string
		footnotes []string
	}

	cleanLine := func(value string) string {
		trimmed := strings.TrimSpace(value)
		trimmed = strings.TrimLeft(trimmed, "#")
		trimmed = strings.TrimSpace(trimmed)
		trimmed = strings.TrimPrefix(trimmed, "- ")
		trimmed = strings.TrimPrefix(trimmed, "* ")
		trimmed = strings.TrimPrefix(trimmed, "• ")
		return strings.TrimSpace(trimmed)
	}

	extractHeaderTitle := func(line string) string {
		trimmed := cleanLine(line)
		lower := strings.ToLower(trimmed)
		if !(strings.HasPrefix(lower, "slide ") || strings.HasPrefix(lower, "슬라이드 ")) {
			return trimmed
		}

		if markerIndex := strings.Index(trimmed, "//"); markerIndex >= 0 {
			trimmed = strings.TrimSpace(trimmed[:markerIndex])
		}

		fields := strings.Fields(trimmed)
		if len(fields) >= 3 {
			tail := strings.Join(fields[2:], " ")
			tail = strings.TrimLeft(tail, ":.- ")
			if tail != "" {
				return tail
			}
		}

		return trimmed
	}

	appendSectionLines := func(builder *strings.Builder, title string, lines []string) {
		filtered := make([]string, 0, len(lines))
		for _, line := range lines {
			cleaned := cleanLine(line)
			lower := strings.ToLower(cleaned)
			switch {
			case strings.HasPrefix(lower, "대제목:"):
				cleaned = strings.TrimSpace(cleaned[len("대제목:"):])
			case strings.HasPrefix(lower, "제목:"):
				cleaned = strings.TrimSpace(cleaned[len("제목:"):])
			case strings.HasPrefix(lower, "title:"):
				cleaned = strings.TrimSpace(cleaned[len("title:"):])
			case strings.HasPrefix(lower, "히어로 타이틀:"):
				cleaned = strings.TrimSpace(cleaned[len("히어로 타이틀:"):])
			case strings.HasPrefix(lower, "메인 타이틀:"):
				cleaned = strings.TrimSpace(cleaned[len("메인 타이틀:"):])
			case strings.HasPrefix(lower, "부제목:"):
				cleaned = strings.TrimSpace(cleaned[len("부제목:"):])
			case strings.HasPrefix(lower, "subtitle:"):
				cleaned = strings.TrimSpace(cleaned[len("subtitle:"):])
			case strings.HasPrefix(lower, "보조 문구:"):
				cleaned = strings.TrimSpace(cleaned[len("보조 문구:"):])
			case strings.HasPrefix(lower, "한 문장 결론:"):
				cleaned = strings.TrimSpace(cleaned[len("한 문장 결론:"):])
			case strings.HasPrefix(lower, "하단 각주:"):
				cleaned = strings.TrimSpace(cleaned[len("하단 각주:"):])
			case strings.HasPrefix(lower, "하단 캡션:"):
				cleaned = strings.TrimSpace(cleaned[len("하단 캡션:"):])
			case strings.HasPrefix(lower, "각주:"):
				cleaned = strings.TrimSpace(cleaned[len("각주:"):])
			}
			if cleaned != "" {
				filtered = append(filtered, cleaned)
			}
		}
		if len(filtered) == 0 {
			return
		}

		builder.WriteString(title)
		builder.WriteString("\n")
		for _, line := range filtered {
			builder.WriteString("- ")
			builder.WriteString(line)
			builder.WriteString("\n")
		}
		builder.WriteString("\n")
	}

	normalizeSectionLines := func(lines []string) []string {
		filtered := make([]string, 0, len(lines))
		for _, line := range lines {
			cleaned := cleanLine(line)
			lower := strings.ToLower(cleaned)
			switch {
			case strings.HasPrefix(lower, "대제목:"):
				cleaned = strings.TrimSpace(cleaned[len("대제목:"):])
			case strings.HasPrefix(lower, "제목:"):
				cleaned = strings.TrimSpace(cleaned[len("제목:"):])
			case strings.HasPrefix(lower, "title:"):
				cleaned = strings.TrimSpace(cleaned[len("title:"):])
			case strings.HasPrefix(lower, "부제목:"):
				cleaned = strings.TrimSpace(cleaned[len("부제목:"):])
			case strings.HasPrefix(lower, "subtitle:"):
				cleaned = strings.TrimSpace(cleaned[len("subtitle:"):])
			}
			if cleaned != "" {
				filtered = append(filtered, cleaned)
			}
		}
		return filtered
	}

	normalizeFieldLabel := func(label string) string {
		normalized := strings.ToLower(cleanLine(label))
		replacer := strings.NewReplacer(
			" ", "",
			"\t", "",
			"(", "",
			")", "",
			"[", "",
			"]", "",
			"_", "",
			"-", "",
		)
		return replacer.Replace(normalized)
	}

	formatEvidenceLine := func(label, value string) string {
		cleanedValue := cleanLine(value)
		if cleanedValue == "" {
			return ""
		}

		normalizedLabel := normalizeFieldLabel(label)
		switch {
		case normalizedLabel == "":
			return cleanedValue
		case strings.HasPrefix(normalizedLabel, "포인트"),
			strings.HasPrefix(normalizedLabel, "bullet"),
			strings.HasPrefix(normalizedLabel, "항목"),
			strings.HasPrefix(normalizedLabel, "fact"),
			strings.HasPrefix(normalizedLabel, "근거"):
			return cleanedValue
		default:
			cleanedLabel := cleanLine(label)
			if cleanedLabel == "" {
				return cleanedValue
			}
			return cleanedLabel + ": " + cleanedValue
		}
	}

	parseKeyContent := func(lines []string) slideCopyBrief {
		brief := slideCopyBrief{
			evidence:  []string{},
			footnotes: []string{},
		}

		for _, raw := range lines {
			cleaned := cleanLine(raw)
			if cleaned == "" {
				continue
			}

			separatorIndex := strings.IndexAny(cleaned, ":：")
			if separatorIndex <= 0 {
				brief.evidence = append(brief.evidence, cleaned)
				continue
			}

			label := strings.TrimSpace(cleaned[:separatorIndex])
			value := cleanLine(cleaned[separatorIndex+1:])
			if value == "" {
				continue
			}

			switch normalizedLabel := normalizeFieldLabel(label); normalizedLabel {
			case "대제목", "제목", "title", "히어로타이틀", "메인타이틀", "표지타이틀", "헤드라인", "핵심제목":
				if brief.title == "" {
					brief.title = value
				}
			case "부제목", "subtitle", "보조문구", "서브카피", "리드", "한문장결론", "핵심문장", "한줄요약", "메시지", "요약문장", "설명":
				if brief.subtitle == "" {
					brief.subtitle = value
				}
			case "각주", "하단각주", "하단캡션", "자료", "자료기준", "기준문서", "출처", "참고", "참고자료", "주석":
				brief.footnotes = append(brief.footnotes, value)
			default:
				brief.evidence = append(brief.evidence, formatEvidenceLine(label, value))
			}
		}

		return brief
	}

	uniqueLines := func(limit int, groups ...[]string) []string {
		if limit <= 0 {
			return nil
		}

		result := make([]string, 0, limit)
		seen := make(map[string]bool)
		for _, group := range groups {
			for _, line := range group {
				cleaned := cleanLine(line)
				if cleaned == "" {
					continue
				}
				key := strings.ToLower(cleaned)
				if seen[key] {
					continue
				}
				seen[key] = true
				result = append(result, cleaned)
				if len(result) >= limit {
					return result
				}
			}
		}

		return result
	}

	extractNumericLines := func(limit int, groups ...[]string) []string {
		if limit <= 0 {
			return nil
		}

		result := make([]string, 0, limit)
		seen := make(map[string]bool)
		for _, group := range groups {
			for _, line := range group {
				cleaned := cleanLine(line)
				if cleaned == "" || strings.IndexAny(cleaned, "0123456789") == -1 {
					continue
				}
				key := strings.ToLower(cleaned)
				if seen[key] {
					continue
				}
				seen[key] = true
				result = append(result, cleaned)
				if len(result) >= limit {
					return result
				}
			}
		}

		return result
	}

	containsDateLike := func(values []string) bool {
		for _, value := range values {
			for _, token := range strings.Fields(value) {
				if strings.Count(token, ".") >= 2 || strings.Count(token, "/") >= 2 {
					return true
				}
				if strings.Count(token, "-") >= 2 && strings.Contains(token, "20") {
					return true
				}
			}
		}
		return false
	}

	isDocumentEvidenceTopic := func(values ...string) bool {
		joined := strings.ToLower(strings.Join(values, " "))
		keywords := []string{
			"문서", "증빙", "근거", "청구", "패키지", "계약", "감사", "보고서", "보고", "정산",
			"내역", "청구서", "원가", "부록", "첨부", "검토", "표", "스프레드시트", "데이터시트",
			"evidence", "claim", "invoice", "audit", "contract", "compliance", "appendix", "document", "dossier",
		}
		for _, keyword := range keywords {
			if strings.Contains(joined, keyword) {
				return true
			}
		}
		return false
	}

	isMilitaryStrategicTopic := func(values ...string) bool {
		joined := strings.ToLower(strings.Join(values, " "))
		keywords := []string{
			"육군", "국군", "참모총장", "참모", "군수", "병참", "전장", "작전", "전투",
			"지휘", "권한", "연혁", "연표", "변천", "군사", "국방", "장교", "장성",
			"대장", "12.12", "계엄", "roka", "army", "logistics", "command", "military",
		}
		for _, keyword := range keywords {
			if strings.Contains(joined, keyword) {
				return true
			}
		}
		return false
	}

	pickLayoutArchetype := func(title string, keyLines, narrativeLines, visualLines, layoutLines []string) string {
		lowerJoined := strings.ToLower(strings.Join(append(append(append(append([]string{title}, keyLines...), narrativeLines...), visualLines...), layoutLines...), " "))

		switch {
		case slideNumber == 1:
			return "cover"
		case slideNumber == totalSlides:
			return "end"
		case strings.Contains(lowerJoined, "타임라인") || strings.Contains(lowerJoined, "연표") || strings.Contains(lowerJoined, "chronology") || containsDateLike(keyLines) || containsDateLike(narrativeLines):
			return "timeline"
		case len(keyLines) <= 1 && (strings.Contains(lowerJoined, "총 ") || strings.Contains(lowerJoined, "비율") || strings.Contains(lowerJoined, "증가") || strings.Contains(lowerJoined, "감소") || strings.Contains(lowerJoined, "개") || strings.Contains(lowerJoined, "쪽") || strings.Contains(lowerJoined, "건")):
			return "fact"
		case strings.Contains(lowerJoined, "오른쪽") || strings.Contains(lowerJoined, "좌우") || strings.Contains(lowerJoined, "이미지") || strings.Contains(lowerJoined, "문서 썸네일") || strings.Contains(lowerJoined, "thumbnail"):
			return "image-right"
		case len(keyLines) >= 4 || strings.Contains(lowerJoined, "비교") || strings.Contains(lowerJoined, "표") || strings.Contains(lowerJoined, "grid") || strings.Contains(lowerJoined, "board"):
			return "two-cols"
		default:
			return "section"
		}
	}

	layoutLineBudget := func(archetype string) (copyLimit, narrativeLimit, visualLimit, layoutLimit int) {
		switch archetype {
		case "cover", "end":
			return 2, 1, 2, 2
		case "fact":
			return 2, 1, 2, 2
		case "timeline":
			return 4, 2, 4, 3
		case "image-right":
			return 4, 2, 3, 3
		case "two-cols":
			return 5, 2, 4, 3
		default:
			return 4, 2, 3, 3
		}
	}

	title := ""
	currentSection := "narrative"
	sections := map[string][]string{
		"narrative": []string{},
		"key":       []string{},
		"visual":    []string{},
		"layout":    []string{},
	}

	for _, rawLine := range strings.Split(slide.Content, "\n") {
		line := strings.TrimSpace(rawLine)
		if line == "" {
			continue
		}

		cleaned := cleanLine(line)
		lower := strings.ToLower(cleaned)

		switch {
		case strings.Contains(lower, "// 서사 목표") || strings.Contains(lower, "// narrative goal"):
			currentSection = "narrative"
			continue
		case strings.Contains(lower, "// 핵심 내용") || strings.Contains(lower, "// key content"):
			currentSection = "key"
			continue
		case strings.Contains(lower, "// 시각 요소") || strings.Contains(lower, "// visual"):
			currentSection = "visual"
			continue
		case strings.Contains(lower, "// 레이아웃") || strings.Contains(lower, "// layout"):
			currentSection = "layout"
			continue
		}

		if title == "" {
			title = extractHeaderTitle(line)
			if title != "" && title != cleaned {
				continue
			}
		}

		sections[currentSection] = append(sections[currentSection], cleaned)
	}

	copyBrief := parseKeyContent(sections["key"])
	if title == "" && copyBrief.title != "" {
		title = copyBrief.title
	}
	keyLines := normalizeSectionLines(sections["key"])
	narrativeLines := normalizeSectionLines(sections["narrative"])
	visualLines := normalizeSectionLines(sections["visual"])
	layoutLines := normalizeSectionLines(sections["layout"])
	layoutArchetype := pickLayoutArchetype(title, keyLines, narrativeLines, visualLines, layoutLines)
	copyLimit, narrativeLimit, visualLimit, layoutLimit := layoutLineBudget(layoutArchetype)
	subtitle := strings.TrimSpace(copyBrief.subtitle)
	allowedCopyLines := uniqueLines(copyLimit, []string{copyBrief.title, subtitle}, copyBrief.evidence)
	narrativeFocusLines := uniqueLines(narrativeLimit, narrativeLines)
	visualFocusLines := uniqueLines(visualLimit, visualLines)
	layoutFocusLines := uniqueLines(layoutLimit, layoutLines)
	footnoteLines := uniqueLines(2, copyBrief.footnotes)
	numericEvidenceLines := extractNumericLines(4, []string{title, subtitle}, copyBrief.evidence, narrativeFocusLines, footnoteLines)
	joinedContent := strings.Join(append(append(append(append([]string{title}, keyLines...), narrativeLines...), visualLines...), layoutLines...), " ")
	lowerJoinedContent := strings.ToLower(joinedContent)
	lowerStyleContent := strings.ToLower(slide.Style)
	militaryBriefing := isMilitaryStrategicTopic(joinedContent, slide.Style)
	documentEvidenceBoard := isDocumentEvidenceTopic(joinedContent, slide.Style)
	notebookLMStyle := strings.Contains(lowerJoinedContent, "notebooklm") ||
		strings.Contains(lowerStyleContent, "notebooklm") ||
		strings.Contains(lowerJoinedContent, "research notebook") ||
		strings.Contains(lowerStyleContent, "research notebook") ||
		strings.Contains(lowerJoinedContent, "source notebook") ||
		strings.Contains(lowerStyleContent, "source notebook")

	var prompt strings.Builder
	prompt.WriteString("Create one polished 16:9 presentation slide in Korean.\n\n")
	prompt.WriteString("This must look like a finished PPT slide, not a prompt sheet, wireframe, or storyboard.\n")
	prompt.WriteString("Never render internal instruction labels or meta words such as 서사 목표, 핵심 내용, 시각 요소, 레이아웃, 대제목, 부제목, 히어로 타이틀, 보조 문구, 한 문장 결론, 하단 각주, 하단 캡션, narrative goal, key content, visual, or layout.\n")
	prompt.WriteString("If any instruction text feels ambiguous, omit it instead of printing raw prompt fragments.\n")
	prompt.WriteString("Do not show UI chrome, prompt annotations, or design notes.\n")
	prompt.WriteString("Use Korean typography only, and avoid people or portraits unless the source explicitly requires them.\n\n")
	prompt.WriteString("Design context and craft rules for the image renderer:\n")
	prompt.WriteString(designContextContractPrompt())
	prompt.WriteString("\n")
	prompt.WriteString(designPromptReferenceBundle())
	prompt.WriteString("\n\n")
	prompt.WriteString(pptCreativeDesignDirectorPrompt(layoutArchetype, joinedContent, slide.Style, slideNumber, totalSlides))
	prompt.WriteString("\n")
	prompt.WriteString(fmt.Sprintf("Slide sequence: %d/%d\n\n", slideNumber, totalSlides))
	prompt.WriteString("Benchmark the visual system against public open-source presentation tools and follow their layout discipline closely:\n")
	prompt.WriteString("- Slidev built-in layouts: cover, section, fact, image-right, two-cols, end.\n")
	prompt.WriteString("- Marp gaia / uncover lead slides: bold typography, strong whitespace, clean background image or color plane.\n")
	prompt.WriteString("- PptxGenJS slide masters: stable margins, repeated header/footer regions, and disciplined placeholders.\n")
	prompt.WriteString("- reveal.js themes: one controlled palette, high contrast, and simple theme-variable consistency.\n\n")
	if notebookLMStyle {
		prompt.WriteString("NotebookLM-inspired art direction: source-grounded research slide, calm editorial hierarchy, warm paper-like surfaces, crisp source chips, layered document cards, and generous whitespace.\n")
		prompt.WriteString("Prefer concise explanatory visuals over app chrome, marketing gradients, or crowded dashboard widgets.\n\n")
	}
	prompt.WriteString(fmt.Sprintf("Chosen layout archetype: %s\n", layoutArchetype))

	switch layoutArchetype {
	case "cover":
		prompt.WriteString("Follow a premium cover-slide composition: one dominant title block, one short supporting line, and at most one metadata rail.\n")
	case "end":
		prompt.WriteString("Follow a strong ending-slide composition: one closing statement, restrained secondary details, and a calm branded footer zone.\n")
	case "fact":
		prompt.WriteString("Follow Slidev fact-style composition: one oversized fact or statement, one support caption, and very limited secondary elements.\n")
	case "timeline":
		prompt.WriteString("Follow a clean timeline composition: ordered milestones on a strong axis, minimal card count, and clear temporal hierarchy.\n")
	case "image-right":
		prompt.WriteString("Follow an image-right split composition: concise copy on the left, one large structured visual panel on the right.\n")
	case "two-cols":
		prompt.WriteString("Follow a two-column editorial composition: left narrative block, right evidence cards or document visual, strict alignment to the grid.\n")
	default:
		prompt.WriteString("Follow a section-slide composition: bold headline, short subhead, wide margins, and restrained supporting detail.\n")
	}
	prompt.WriteString("Visible copy budget and hierarchy:\n")
	switch layoutArchetype {
	case "cover":
		prompt.WriteString("- Show one dominant headline, one short support line, and at most two metadata chips.\n")
	case "end":
		prompt.WriteString("- Show one closing statement, one restrained support line, and optional source chips only.\n")
	case "fact":
		prompt.WriteString("- Show one dominant claim or number, one support caption, and at most two short labels.\n")
	case "timeline":
		prompt.WriteString("- Show three to five milestones maximum. Each milestone should be a short label, not a sentence block.\n")
	case "image-right", "two-cols":
		prompt.WriteString("- Keep visible copy to one headline, one subtitle, and three to five concise evidence labels across the slide.\n")
	default:
		prompt.WriteString("- Keep visible copy to one headline, one subtitle, and up to four concise evidence lines.\n")
	}
	prompt.WriteString("- Preserve strong Korean phrasing exactly when it already reads like final slide copy.\n")
	prompt.WriteString("- Keep important numbers, units, counts, and dates verbatim.\n")
	prompt.WriteString("Use a keynote-quality editorial finish with intentional asymmetry, large margins, aligned grids, and 2 to 4 major visual blocks only.\n")
	prompt.WriteString("Avoid generic frosted-glass UI boxes, cluttered micro-cards, low-contrast text, random floating shapes, and crowded full-text paragraphs.\n")
	prompt.WriteString("If cards are needed, use fewer larger cards with crisp edges and strong alignment. If a background graphic is used, keep it subtle and subordinate to typography.\n\n")

	if militaryBriefing && !notebookLMStyle {
		prompt.WriteString("Subject-specific art direction: treat this slide as a premium strategic military briefing board, not a generic app mockup.\n")
		prompt.WriteString("Use a deep navy, olive, gunmetal, and brass/gold palette with embossed metal plaques, command-board grids, insignia-like symbols, luminous markers, and refined infographic panels.\n")
		prompt.WriteString("Prefer emblems, rank stars, medals, document seals, map lines, scales, blades, folders, timeline beacons, and archival symbols over plain UI cards or office-dashboard widgets.\n")
		prompt.WriteString("Visible copy must feel final and presentation-ready: one dominant headline, one short support line if needed, and 3 to 5 concise labels or captions at most.\n")
		prompt.WriteString("Do not repeat the same sentence across multiple panels. Do not display long planning paragraphs, writer notes, or duplicated support text.\n")
		prompt.WriteString("No photoreal faces, no portraits, no stock-photo people, and no generic website chrome.\n")

		switch layoutArchetype {
		case "cover":
			prompt.WriteString("For the cover, build a cinematic hero scene around an insignia, star, command emblem, or symbolic metallic motif with a large title block.\n")
		case "timeline":
			prompt.WriteString("For timeline slides, use illuminated markers or brass nodes on a continuous axis, with labeled milestones in compact command-board plaques.\n")
		case "two-cols":
			prompt.WriteString("For comparison slides, use a split navy/olive command board with metal dividers and disciplined matrix panels.\n")
		case "fact":
			prompt.WriteString("For key-question slides, use one oversized symbolic focal element and one supporting explanation panel, not many equal-weight cards.\n")
		default:
			prompt.WriteString("For section or board slides, use large metal-framed panels, strong contrast zones, and a deliberate hierarchy that resembles a defense briefing deck.\n")
		}
		prompt.WriteString("\n")
	}

	if documentEvidenceBoard && !notebookLMStyle && !militaryBriefing {
		prompt.WriteString("Subject-specific art direction: treat this slide as a premium editorial evidence board, not a generic dashboard or app mockup.\n")
		prompt.WriteString("Use layered paper sheets, structured claim markers, page tabs, evidence rails, spreadsheet fragments, stamps, seals, annotation ticks, and disciplined comparison panels.\n")
		prompt.WriteString("Prefer warm paper, graphite ink, controlled blue structure cues, amber highlights, and restrained red warnings over multicolor UI widgets.\n")
		prompt.WriteString("No photoreal office people, no startup dashboard chrome, and no decorative 3D icons.\n")

		switch layoutArchetype {
		case "cover":
			prompt.WriteString("For the cover, build a hero composition around a dossier stack, one bold title block, and a narrow evidence rail.\n")
		case "timeline":
			prompt.WriteString("For timeline slides, use dated tabs or evidence markers on a single axis with short callout plaques.\n")
		case "two-cols", "image-right":
			prompt.WriteString("For comparison slides, use left-right document stacks or summary-versus-evidence panels with strict column alignment.\n")
		case "fact":
			prompt.WriteString("For key-fact slides, use one oversized number or claim panel backed by one supporting document fragment.\n")
		default:
			prompt.WriteString("For board slides, use two to four large document panels with clear hierarchy, not many equal-weight cards.\n")
		}
		prompt.WriteString("\n")
	}

	if style := strings.TrimSpace(slide.Style); style != "" {
		prompt.WriteString("Global deck style and art direction:\n")
		prompt.WriteString(style)
		prompt.WriteString("\n\n")
	}

	if title = strings.TrimSpace(title); title != "" {
		prompt.WriteString("Primary slide title:\n")
		prompt.WriteString(title)
		prompt.WriteString("\n\n")
	}

	if subtitle != "" {
		prompt.WriteString("Supporting subtitle or lead copy:\n")
		prompt.WriteString(subtitle)
		prompt.WriteString("\n\n")
	}

	appendSectionLines(&prompt, "Allowed Korean copy for the slide:", allowedCopyLines)
	appendSectionLines(&prompt, "Numeric facts to preserve verbatim:", numericEvidenceLines)
	appendSectionLines(&prompt, "Source or footnote chips if space allows:", footnoteLines)
	appendSectionLines(&prompt, "Narrative focus for the designer only:", narrativeFocusLines)
	appendSectionLines(&prompt, "Visual direction for the designer only. Use as composition guidance, do not print verbatim:", visualFocusLines)
	appendSectionLines(&prompt, "Layout direction for the designer only. Use as composition guidance, do not print verbatim:", layoutFocusLines)
	prompt.WriteString("Prefer structured information design, precise spacing, and premium presentation hierarchy.\n")
	prompt.WriteString("If the source references tables, metadata chips, timeline strips, document layers, or evidence boards, translate them into refined slide graphics rather than literal prompt labels.\n")
	prompt.WriteString("The final slide should look comparable to a polished open-source Slidev or Marp theme demo, not an AI draft.\n")

	return prompt.String()
}

func cloneMetadata(metadata map[string]interface{}) map[string]interface{} {
	if len(metadata) == 0 {
		return make(map[string]interface{})
	}

	cloned := make(map[string]interface{}, len(metadata))
	for key, value := range metadata {
		cloned[key] = value
	}
	return cloned
}

func getTitleForType(t string) string {
	titles := map[string]string{
		"summary":      "요약",
		"faq":          "자주 묻는 질문",
		"study_guide":  "학습 가이드",
		"outline":      "개요",
		"podcast":      "팟캐스트 스크립트",
		"timeline":     "타임라인",
		"glossary":     "용어집",
		"quiz":         "퀴즈",
		"infograph":    "인포그래픽",
		"ppt":          "슬라이드",
		"hwp_document": "한글 문서",
		"mindmap":      "마인드맵",
		"insight":      "인사이트 보고서",
		"data_table":   "데이터 표",
		"data_chart":   "데이터 차트",
	}
	if title, ok := titles[t]; ok {
		return title
	}
	return "노트"
}

// Chat handlers

func (s *Server) handleListChatSessions(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	sessions, err := s.store.ListChatSessions(ctx, notebookID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "대화 세션 목록을 불러오지 못했습니다"})
		return
	}

	c.JSON(http.StatusOK, sessions)
}

func (s *Server) handleCreateChatSession(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	var req struct {
		Title string `json:"title"`
	}

	c.ShouldBindJSON(&req)

	session, err := s.store.CreateChatSession(ctx, notebookID, req.Title)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "대화 세션을 생성하지 못했습니다"})
		return
	}

	c.JSON(http.StatusCreated, session)
}

func (s *Server) handleGetChatSession(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	sessionID := c.Param("sessionId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	session, err := s.getChatSessionInNotebook(ctx, notebookID, sessionID)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Session not found"})
		return
	}

	c.JSON(http.StatusOK, session)
}

func (s *Server) handleDeleteChatSession(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	sessionID := c.Param("sessionId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}
	if _, err := s.getChatSessionInNotebook(ctx, notebookID, sessionID); err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Session not found"})
		return
	}

	if err := s.store.DeleteChatSession(ctx, sessionID); err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "대화 세션을 삭제하지 못했습니다"})
		return
	}

	c.Status(http.StatusNoContent)
}

func (s *Server) handleSendMessage(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	sessionID := c.Param("sessionId")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}
	if _, err := s.getChatSessionInNotebook(ctx, notebookID, sessionID); err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Session not found"})
		return
	}

	// 필요할 때 벡터 인덱스를 로드한다.
	if err := s.loadNotebookVectorIndex(ctx, notebookID); err != nil {
		golog.Errorf("failed to load vector index: %v", err)
	}

	var req ChatRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	// Add user message
	_, err := s.store.AddChatMessage(ctx, sessionID, "user", req.Message, nil)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "메시지를 추가하지 못했습니다"})
		return
	}

	// Get session history
	session, err := s.store.GetChatSession(ctx, sessionID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "세션을 불러오지 못했습니다"})
		return
	}

	// Generate response
	response, err := s.agent.Chat(ctx, s.store.Store, notebookID, sessionID, req.Message, session.Messages)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("Chat failed: %v", err)})
		return
	}

	// Add assistant message
	sourceIDs := make([]string, len(response.Sources))
	for i, src := range response.Sources {
		sourceIDs[i] = src.ID
	}
	_, err = s.store.AddChatMessage(ctx, sessionID, "assistant", response.Message, sourceIDs)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "응답을 저장하지 못했습니다"})
		return
	}

	c.JSON(http.StatusOK, response)
}

func (s *Server) handleChat(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	var req ChatRequest
	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}
	if req.SessionID != "" {
		if _, err := s.getChatSessionInNotebook(ctx, notebookID, req.SessionID); err != nil {
			c.JSON(http.StatusNotFound, ErrorResponse{Error: "Session not found"})
			return
		}
	}

	// 필요할 때 벡터 인덱스를 로드한다.
	if err := s.loadNotebookVectorIndex(ctx, notebookID); err != nil {
		golog.Errorf("failed to load vector index: %v", err)
	}

	// Create or get session
	sessionID := req.SessionID
	if sessionID == "" {
		session, err := s.store.CreateChatSession(ctx, notebookID, "")
		if err != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "세션을 생성하지 못했습니다"})
			return
		}
		sessionID = session.ID
	}

	// Check if this is the first message (to generate title)
	session, sessionErr := s.store.GetChatSession(ctx, sessionID)
	isFirstMessage := sessionErr == nil && len(session.Messages) == 0

	// Add user message first
	_, err := s.store.AddChatMessage(ctx, sessionID, "user", req.Message, nil)
	if err != nil {
		golog.Errorf("Failed to add user message: %v", err)
		// Continue anyway - we can still generate a response
	}

	// Generate title for new sessions (when this is the first message)
	if isFirstMessage && s.memoryManager != nil {
		title, titleErr := s.memoryManager.GenerateTitle(ctx, req.Message)
		if titleErr != nil {
			golog.Warnf("Failed to generate title: %v", titleErr)
		} else {
			if updateErr := s.store.UpdateSessionTitle(ctx, sessionID, title); updateErr != nil {
				golog.Warnf("Failed to update session title: %v", updateErr)
			}
		}
	}

	// Get relevant conversation history using MemoryManager
	var relevantHistory []ChatMessage
	var conversationSummary string
	var historyErr error
	if s.memoryManager != nil {
		relevantHistory, conversationSummary, historyErr = s.memoryManager.GetConversationHistory(ctx, sessionID, req.Message)
		if historyErr != nil {
			golog.Warnf("Failed to get conversation history from memory manager: %v, falling back to all history", historyErr)
			// Fallback to all history
			session, fallbackErr := s.store.GetChatSession(ctx, sessionID)
			if fallbackErr == nil {
				relevantHistory = session.Messages
			}
		}
	} else {
		// Fallback to all history if memory manager not available
		session, historyErr := s.store.GetChatSession(ctx, sessionID)
		if historyErr != nil {
			c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "세션을 불러오지 못했습니다"})
			return
		}
		relevantHistory = session.Messages
	}

	// Generate response with store and sessionID
	response, err := s.agent.Chat(ctx, s.store.Store, notebookID, sessionID, req.Message, relevantHistory)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("Chat failed: %v", err)})
		return
	}

	response.SessionID = sessionID

	// Add conversation summary to response metadata if available
	if conversationSummary != "" {
		if response.Metadata == nil {
			response.Metadata = make(map[string]interface{})
		}
		response.Metadata["conversation_summary"] = conversationSummary
	}

	// Add assistant message
	sourceIDs := make([]string, len(response.Sources))
	for i, src := range response.Sources {
		sourceIDs[i] = src.ID
	}
	_, err = s.store.AddChatMessage(ctx, sessionID, "assistant", response.Message, sourceIDs)
	if err != nil {
		golog.Errorf("Failed to add assistant message: %v", err)
		// Continue anyway - the response is still sent to the user
	}

	c.JSON(http.StatusOK, response)
}

// handleNotebookOverview generates a notebook summary and 3 deep questions
func (s *Server) handleNotebookOverview(c *gin.Context) {
	ctx := context.Background()
	notebookID := c.Param("id")
	userID := c.GetString("user_id")

	if err := s.checkNotebookAccess(ctx, notebookID, userID); err != nil {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: err.Error()})
		return
	}

	// 필요할 때 벡터 인덱스를 로드한다.
	if err := s.loadNotebookVectorIndex(ctx, notebookID); err != nil {
		golog.Errorf("failed to load vector index: %v", err)
	}

	// Get all sources for the notebook
	sources, err := s.store.ListSources(ctx, notebookID)
	if err != nil {
		golog.Errorf("Failed to list sources for notebook %s: %v", notebookID, err)
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 불러오지 못했습니다"})
		return
	}

	if len(sources) == 0 {
		c.JSON(http.StatusOK, NotebookOverviewResponse{
			Summary:   "노트북에 먼저 몇 개의 자료를 추가하세요.",
			Questions: []string{},
		})
		return
	}

	// Load sources with content from database (for sources that have content)
	for i := range sources {
		src, err := s.store.GetSource(ctx, sources[i].ID)
		if err == nil && src != nil {
			sources[i].Content = src.Content
		}
	}

	// Generate overview using agent
	overview, err := s.agent.GenerateNotebookOverview(ctx, sources)
	if err != nil {
		golog.Errorf("Failed to generate overview for notebook %s: %v", notebookID, err)
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: fmt.Sprintf("개요를 생성하지 못했습니다: %v", err)})
		return
	}

	c.JSON(http.StatusOK, overview)
}

func writeFile(path, content string) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0755); err != nil {
		return err
	}
	return os.WriteFile(path, []byte(content), 0644)
}

func removeFile(path string) error {
	return os.Remove(path)
}

// getImageModelForProvider returns the image model based on configured provider
func (s *Server) getImageModelForProvider() string {
	switch s.cfg.ImageProvider {
	case "glm":
		return s.cfg.GLMImageModel
	case "zimage":
		return s.cfg.ZImageModel
	case "gemini":
		return s.cfg.GeminiImageModel
	default:
		// Default to Gemini if provider is unknown
		return s.cfg.GeminiImageModel
	}
}

// Public sharing handlers

// handleSetNotebookPublic sets the notebook's public status
func (s *Server) handleSetNotebookPublic(c *gin.Context) {
	ctx := context.Background()
	id := c.Param("id")
	userID := c.GetString("user_id")

	// Check ownership first
	existing, err := s.store.GetNotebook(ctx, id)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Notebook not found"})
		return
	}
	if existing.UserID != "" && existing.UserID != userID && !s.isAdminUser(userID) {
		c.JSON(http.StatusForbidden, ErrorResponse{Error: "접근이 거부되었습니다"})
		return
	}

	var req struct {
		IsPublic bool `json:"is_public"`
	}

	if err := c.ShouldBindJSON(&req); err != nil {
		c.JSON(http.StatusBadRequest, ErrorResponse{Error: err.Error()})
		return
	}

	notebook, err := s.store.SetNotebookPublic(ctx, id, req.IsPublic)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트북을 업데이트하지 못했습니다"})
		return
	}

	// Log activity
	action := "make_public"
	if !req.IsPublic {
		action = "make_private"
	}
	activityLog := &ActivityLog{
		UserID:       userID,
		Action:       action,
		ResourceType: "notebook",
		ResourceID:   notebook.ID,
		ResourceName: notebook.Name,
		IPAddress:    c.ClientIP(),
		UserAgent:    c.GetHeader("User-Agent"),
	}
	if err := s.store.LogActivity(ctx, activityLog); err != nil {
		golog.Errorf("failed to log activity: %v", err)
	}

	c.JSON(http.StatusOK, notebook)
}

// handleGetPublicNotebook retrieves a public notebook by its token
func (s *Server) handleGetPublicNotebook(c *gin.Context) {
	ctx := context.Background()
	token := c.Param("token")

	notebook, err := s.store.GetNotebookByPublicToken(ctx, token)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Public notebook not found"})
		return
	}

	c.JSON(http.StatusOK, notebook)
}

// handleListPublicSources lists sources for a public notebook
func (s *Server) handleListPublicSources(c *gin.Context) {
	ctx := context.Background()
	token := c.Param("token")

	// First verify the notebook is public
	notebook, err := s.store.GetNotebookByPublicToken(ctx, token)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Public notebook not found"})
		return
	}

	sources, err := s.store.ListSources(ctx, notebook.ID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료 목록을 불러오지 못했습니다"})
		return
	}

	normalizeSourcesForClient(sources)
	c.JSON(http.StatusOK, sources)
}

// handleGetPublicSource gets a single source for a public notebook
func (s *Server) handleGetPublicSource(c *gin.Context) {
	ctx := context.Background()
	token := c.Param("token")
	sourceID := c.Param("sourceId")

	// First verify the notebook is public
	notebook, err := s.store.GetNotebookByPublicToken(ctx, token)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Public notebook not found"})
		return
	}

	source, err := s.store.GetSource(ctx, sourceID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "자료를 불러오지 못했습니다"})
		return
	}

	// Verify the source belongs to the requested notebook
	if source.NotebookID != notebook.ID {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Source not found in this notebook"})
		return
	}

	normalizeSourceForClient(source)
	c.JSON(http.StatusOK, source)
}

// handleListPublicNotes lists notes for a public notebook
func (s *Server) handleListPublicNotes(c *gin.Context) {
	ctx := context.Background()
	token := c.Param("token")

	// First verify the notebook is public
	notebook, err := s.store.GetNotebookByPublicToken(ctx, token)
	if err != nil {
		c.JSON(http.StatusNotFound, ErrorResponse{Error: "Public notebook not found"})
		return
	}

	notes, err := s.store.ListNotes(ctx, notebook.ID)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "노트 목록을 불러오지 못했습니다"})
		return
	}

	// 기본 "노트" 제목이 있는 노트의 제목을 보정한다.
	for i := range notes {
		if notes[i].Title == "노트" {
			notes[i].Title = getTitleForType(notes[i].Type)
		}
	}

	normalizeNotesForClient(notes)
	c.JSON(http.StatusOK, notes)
}

// handleListPublicNotebooks lists all public notebooks with infograph or ppt notes
func (s *Server) handleListPublicNotebooks(c *gin.Context) {
	ctx := context.Background()

	notebooks, err := s.store.ListPublicNotebooks(ctx)
	if err != nil {
		c.JSON(http.StatusInternalServerError, ErrorResponse{Error: "공개 노트북 목록을 불러오지 못했습니다"})
		return
	}

	c.JSON(http.StatusOK, notebooks)
}

// handleServePublicFile serves files for public notebooks

// Processing task types and queue
type ProcessingTask struct {
	SourceID   string
	FilePath   string
	NotebookID string
	SourceType string
	FileName   string
	FileSize   int64
}

type ProcessingQueue struct {
	tasks chan ProcessingTask
	store *CachedStore
	vs    *VectorStore
	agent *Agent
	mu    sync.Mutex
}

var processingQueue *ProcessingQueue

var processingQueueMutex sync.Mutex

// GetProcessingQueue returns the singleton processing queue
func GetProcessingQueue() *ProcessingQueue {
	processingQueueMutex.Lock()
	defer processingQueueMutex.Unlock()

	if processingQueue == nil {
		processingQueue = &ProcessingQueue{
			tasks: make(chan ProcessingTask, 100),
		}
		// Start worker
		go processingQueue.worker()
	}
	return processingQueue
}

// InitProcessingQueue initializes the processing queue with required dependencies
func InitProcessingQueue(s *CachedStore, vs *VectorStore, agent *Agent) {
	q := GetProcessingQueue()
	q.mu.Lock()
	defer q.mu.Unlock()
	q.store = s
	q.vs = vs
	q.agent = agent
}

// worker processes files in the background
func (pq *ProcessingQueue) worker() {
	for task := range pq.tasks {
		pq.processTask(task)
	}
}

// processTask processes a single file
func (pq *ProcessingQueue) processTask(task ProcessingTask) {
	fmt.Printf("[Processing] Starting to process file: %s\n", task.FileName)

	ctx := context.Background()
	startTime := time.Now()

	// Calculate estimated processing time: 1 minute per MB (60 seconds per MB)
	fileSizeMB := float64(task.FileSize) / (1024 * 1024)
	estimatedSeconds := fileSizeMB * 60
	if estimatedSeconds < 10 {
		estimatedSeconds = 10 // Minimum 10 seconds
	}

	// Start fake progress in background
	done := make(chan bool)
	go pq.updateFakeProgress(ctx, task.SourceID, task.FileName, startTime, estimatedSeconds, done)

	// Update status to processing
	golog.Infof("[Processing] Updating source %s status to processing (5%%)", task.SourceID)
	if err := pq.store.UpdateSourceStatus(ctx, task.SourceID, "processing", 5, ""); err != nil {
		golog.Errorf("failed to update source status: %v", err)
	}

	// Extract content based on file type
	var content string
	var err error

	if task.SourceType == "audio" {
		// Audio transcription
		content, err = pq.vs.ExtractDocument(ctx, task.FilePath)
		if err != nil {
			golog.Errorf("failed to transcribe audio: %v", err)
			done <- true
			pq.store.UpdateSourceStatus(ctx, task.SourceID, "error", 0, err.Error())
			return
		}

		// Post-process transcribed text with LLM to add punctuation
		if pq.agent != nil && content != "" {
			llm := pq.agent.GetLLM()

			// Use LLM to format the text
			if llm != nil {
				prompt := fmt.Sprintf("다음 문장에 문장 부호와 문단을 추가하세요:\n\n%s\n\n추가 설명, 서문, 형식 없이 문장 부호가 반영된 텍스트만 출력하세요.", content)

				formattedContent, err := llms.GenerateFromSinglePrompt(ctx, llm, prompt)
				if err != nil {
					golog.Warnf("failed to format transcribed text with LLM: %v, using original text", err)
					// Continue with original text if LLM fails
				} else if formattedContent != "" {
					content = formattedContent
					golog.Infof("Successfully formatted transcribed text with LLM")
				}
			}
		}
	} else {
		// Regular document extraction
		content, err = pq.vs.ExtractDocument(ctx, task.FilePath)
		if err != nil {
			golog.Errorf("failed to extract document: %v", err)
			done <- true
			pq.store.UpdateSourceStatus(ctx, task.SourceID, "error", 0, err.Error())
			return
		}
	}

	// Ingest into vector store
	stats, _ := pq.vs.GetStats(ctx)
	totalDocsBefore := stats.TotalDocuments

	if content != "" {
		if _, err := pq.vs.IngestText(ctx, task.NotebookID, task.FileName, content); err != nil {
			golog.Errorf("failed to ingest document: %v", err)
			done <- true
			pq.store.UpdateSourceStatus(ctx, task.SourceID, "error", 95, err.Error())
			return
		}

		// Calculate chunk count
		stats, _ = pq.vs.GetStats(ctx)
		chunkCount := stats.TotalDocuments - totalDocsBefore

		// Update source with content and chunk count
		pq.store.UpdateSourceContent(ctx, task.SourceID, content, chunkCount)
	}

	// Stop fake progress and mark as completed with 100%
	done <- true
	time.Sleep(100 * time.Millisecond) // Give one last update time
	pq.store.UpdateSourceStatus(ctx, task.SourceID, "completed", 100, "")
	fmt.Printf("[Processing] Completed processing file: %s\n", task.FileName)
}

// enqueue adds a task to the processing queue
func (pq *ProcessingQueue) enqueue(task ProcessingTask) {
	pq.tasks <- task
}

// updateFakeProgress updates progress based on time elapsed (1 minute per MB)
func (pq *ProcessingQueue) updateFakeProgress(ctx context.Context, sourceID, fileName string, startTime time.Time, estimatedSeconds float64, done chan bool) {
	golog.Infof("[Processing] Starting fake progress for source %s (estimated %.1f seconds)", sourceID, estimatedSeconds)
	ticker := time.NewTicker(2 * time.Second)
	defer ticker.Stop()

	for {
		select {
		case <-done:
			golog.Infof("[Processing] Stopping fake progress for source %s", sourceID)
			return
		case <-ticker.C:
			elapsed := time.Since(startTime).Seconds()
			progress := int((elapsed / estimatedSeconds) * 100)

			// Cap at 95% until actually done
			if progress > 95 {
				progress = 95
			}

			// Update status message based on progress
			var statusMsg string
			if progress < 30 {
				statusMsg = "오디오를 처리하는 중..."
			} else if progress < 80 {
				statusMsg = "텍스트를 정리하는 중..."
			} else {
				statusMsg = "색인을 만드는 중..."
			}

			golog.Infof("[Processing] Updating source %s progress to %d%% (%s)", sourceID, progress, statusMsg)
			if err := pq.store.UpdateSourceStatus(ctx, sourceID, "processing", progress, statusMsg); err != nil {
				golog.Errorf("failed to update progress: %v", err)
			}
		}
	}
}
