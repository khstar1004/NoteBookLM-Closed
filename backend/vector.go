package backend

import (
	"context"
	"fmt"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"

	"github.com/kataras/golog"
	"github.com/tmc/langchaingo/schema"
)

// VectorStore wraps different vector store implementations
type VectorStore struct {
	cfg  Config
	docs []schema.Document
	mu   sync.RWMutex
}

var vectorExecLookPath = exec.LookPath
var vectorResolveMarkitdownCLIPath = resolveMarkitdownCLIPath
var vectorResolveDefuddleScriptPath = resolveDefuddleScriptPath
var vectorResolvePDFPlumberScriptPath = resolvePDFPlumberScriptPath
var vectorResolvePythonPath = resolvePythonPath
var unreadableCIDTokenPattern = regexp.MustCompile(`(?i)\(cid:\d+\)`)

// VectorStats contains statistics about the vector store
type VectorStats struct {
	TotalDocuments int
	TotalVectors   int
	Dimension      int
}

// NewVectorStore creates a new vector store based on configuration
func NewVectorStore(cfg Config) (*VectorStore, error) {
	// Ensure data directory exists
	if err := os.MkdirAll(filepath.Dir(cfg.SQLitePath), 0755); err != nil {
		return nil, fmt.Errorf("failed to create data directory: %w", err)
	}

	return &VectorStore{
		cfg:  cfg,
		docs: make([]schema.Document, 0),
	}, nil
}

// IngestDocuments loads and indexes documents from file paths
func (vs *VectorStore) IngestDocuments(ctx context.Context, notebookID string, paths []string) error {
	for _, path := range paths {
		fmt.Printf("[VectorStore] Loading file: %s\n", path)

		content, err := vs.ExtractDocument(ctx, path)
		if err != nil {
			return fmt.Errorf("failed to extract document %s: %w", path, err)
		}

		fmt.Printf("[VectorStore] File loaded, size: %d bytes\n", len(content))
		if _, err := vs.IngestText(ctx, notebookID, filepath.Base(path), content); err != nil {
			return err
		}
	}

	return nil
}

// ExtractDocument reads and converts a document to text/markdown
func (vs *VectorStore) ExtractDocument(ctx context.Context, path string) (string, error) {
	// Check if file is an audio file
	ext := strings.ToLower(filepath.Ext(path))
	if ext == ".hwp" || ext == ".hwpx" {
		return fmt.Sprintf("한글 문서 파일입니다. 원본 파일명: %s. 문서 본문은 내장 rhwp 편집기에서 열어 확인하고 편집할 수 있습니다.", filepath.Base(path)), nil
	}
	if isImageFileExt(ext) {
		return fmt.Sprintf("이미지 파일입니다. 원본 파일명: %s. 자료 탭에서 원본 이미지를 열어 확인할 수 있습니다. 이미지 OCR은 현재 구성에서 수행되지 않았습니다.", filepath.Base(path)), nil
	}
	if isArchiveFileExt(ext) {
		return fmt.Sprintf("압축 파일입니다. 원본 파일명: %s. 자료 탭에서 원본 파일을 보관하고 내려받을 수 있습니다. 압축 내부 문서의 텍스트 추출은 현재 구성에서 수행되지 않았습니다.", filepath.Base(path)), nil
	}

	if vs.isAudioFile(ext) {
		return vs.transcribeAudio(path)
	}

	// Check if file needs markitdown conversion
	if vs.needsMarkitdown(ext) {
		if !vs.cfg.EnableMarkitdown {
			if strings.EqualFold(ext, ".pdf") {
				if content, fallbackErr := vs.extractPDFWithPDFPlumber(ctx, path); fallbackErr == nil {
					return content, nil
				}
			}
			return "", fmt.Errorf("%s extraction requires markitdown, but ENABLE_MARKITDOWN=false", ext)
		}

		content, err := vs.convertWithMarkitdown(path)
		if err != nil {
			if strings.EqualFold(ext, ".pdf") && isUnreadablePDFExtractionError(err) {
				if content, fallbackErr := vs.extractPDFWithPDFPlumber(ctx, path); fallbackErr == nil {
					return content, nil
				} else {
					golog.Warnf("pdfplumber fallback failed for unreadable PDF %s: %v", path, fallbackErr)
				}
				return unreadablePDFPlaceholder(path), nil
			}
			return "", err
		}
		return content, nil
	}

	if !isPlainTextFileExt(ext) {
		return fmt.Sprintf("파일 자료입니다. 원본 파일명: %s. 이 형식은 현재 텍스트 추출 대상이 아니므로 자료 탭에서 원본 파일로 확인하세요.", filepath.Base(path)), nil
	}

	// Direct read only for plain text-ish files.
	bytes, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	return string(bytes), nil
}

// IngestText ingests raw text content
func (vs *VectorStore) IngestText(ctx context.Context, notebookID, sourceName, content string) (int, error) {
	// Split content into chunks
	chunks := vs.splitText(content, vs.cfg.ChunkSize, vs.cfg.ChunkOverlap)

	vs.mu.Lock()
	defer vs.mu.Unlock()

	// Create documents
	for i, chunk := range chunks {
		doc := schema.Document{
			PageContent: chunk,
			Metadata: map[string]any{
				"notebook_id": notebookID,
				"source":      sourceName,
				"chunk":       i,
			},
		}
		vs.docs = append(vs.docs, doc)
	}

	golog.Infof("[VectorStore] Ingested %d chunks from source '%s' (total docs: %d)\n", len(chunks), sourceName, len(vs.docs))
	return len(chunks), nil
}

// splitText splits text into chunks
func (vs *VectorStore) splitText(text string, chunkSize, chunkOverlap int) []string {
	if chunkSize <= 0 {
		chunkSize = 1000
	}
	if chunkOverlap < 0 {
		chunkOverlap = 200
	}

	// Quiet output for large texts
	if len(text) > 10000 {
		fmt.Printf("[VectorStore] Splitting text (len=%d)...\n", len(text))
	} else {
		fmt.Printf("[VectorStore] Splitting text (len=%d, chunkSize=%d, overlap=%d)\n", len(text), chunkSize, chunkOverlap)
	}

	var chunks []string

	// Check if text contains mostly CJK characters (Chinese, Japanese, Korean)
	runes := []rune(text)
	cjkCount := 0
	sampleSize := 1000
	if len(runes) < sampleSize {
		sampleSize = len(runes)
	}
	for i := 0; i < sampleSize; i++ {
		r := runes[i]
		if r >= 0x4E00 && r <= 0x9FFF { // CJK Unified Ideographs
			cjkCount++
		}
	}
	cjkRatio := float64(cjkCount) / float64(sampleSize)

	if cjkRatio > 0.3 {
		// For CJK text, split by character count (runes)
		// fmt.Println("[VectorStore] Using CJK splitting (by character count)")
		for i := 0; i < len(runes); i += (chunkSize - chunkOverlap) {
			end := i + chunkSize
			if end > len(runes) {
				end = len(runes)
			}

			chunk := string(runes[i:end])
			chunks = append(chunks, chunk)

			if end >= len(runes) {
				break
			}
		}
	} else {
		// For Western text, split by words
		// fmt.Println("[VectorStore] Using word-based splitting")
		words := strings.Fields(text)

		for i := 0; i < len(words); i += (chunkSize - chunkOverlap) {
			end := i + chunkSize
			if end > len(words) {
				end = len(words)
			}

			chunk := strings.Join(words[i:end], " ")
			chunks = append(chunks, chunk)

			if end >= len(words) {
				break
			}
		}
	}

	// fmt.Printf("[VectorStore] Created %d chunks\n", len(chunks))
	return chunks
}

// SimilaritySearch performs a similarity search (simple keyword matching for now)
func (vs *VectorStore) SimilaritySearch(ctx context.Context, notebookID, query string, numDocs int) ([]schema.Document, error) {
	if numDocs <= 0 {
		numDocs = 5
	}

	vs.mu.RLock()
	defer vs.mu.RUnlock()

	// fmt.Printf("[VectorStore] Searching for '%s' in notebook %s (total docs: %d)\n", query, notebookID, len(vs.docs))

	if len(vs.docs) == 0 {
		// fmt.Println("[VectorStore] No documents available for search")
		return []schema.Document{}, nil
	}

	// Filter docs by notebookID
	candidateDocs := make([]schema.Document, 0)
	for _, doc := range vs.docs {
		if nid, ok := doc.Metadata["notebook_id"].(string); ok && nid == notebookID {
			candidateDocs = append(candidateDocs, doc)
		}
	}

	if len(candidateDocs) == 0 {
		return []schema.Document{}, nil
	}

	// For Chinese and general text, use substring matching
	// Also extract individual words for English
	queryLower := strings.ToLower(query)
	queryRunes := []rune(queryLower)
	queryWords := strings.Fields(queryLower)
	questionKeywords := []string{"소개", "무엇", "무슨", "내용", "문서", "말"}
	queryLooksLikeDocumentQuestion := false
	for _, keyword := range questionKeywords {
		if strings.Contains(queryLower, keyword) {
			queryLooksLikeDocumentQuestion = true
			break
		}
	}

	type docScore struct {
		doc   schema.Document
		score float64
	}

	scores := make([]docScore, 0, len(candidateDocs))
	for _, doc := range candidateDocs {
		content := strings.ToLower(doc.PageContent)
		score := 0.0

		// 1. Check if query appears as substring in content (good for Chinese)
		if strings.Contains(content, queryLower) {
			score += 10.0
		}

		// 2. For each character in query, check if it appears in content
		// This helps with partial matches
		matchCount := 0
		for _, r := range queryRunes {
			if strings.ContainsRune(content, r) {
				matchCount++
			}
		}
		if matchCount > 0 {
			charMatchRatio := float64(matchCount) / float64(len(queryRunes))
			score += charMatchRatio * 5.0
		}

		// 3. Word-based matching for English/Space-separated languages
		for _, word := range queryWords {
			if len(word) > 2 && strings.Contains(content, word) {
				score += 2.0
			}
		}

		// 4. Check for common question keywords in Chinese
		if queryLooksLikeDocumentQuestion {
			// If query asks about the document, boost all documents
			score += 1.0
		}

		if score > 0 {
			scores = append(scores, docScore{doc: doc, score: score})
		}
	}

	// fmt.Printf("[VectorStore] Found %d matching documents\n", len(scores))

	// Sort by score descending
	sort.Slice(scores, func(i, j int) bool {
		return scores[i].score > scores[j].score
	})

	// If no matches found, return top recent documents (fallback)
	// This allows the LLM to use the full context
	if len(scores) == 0 {
		// fmt.Println("[VectorStore] No matches found, returning fallback documents")
		result := make([]schema.Document, 0, min(numDocs, len(candidateDocs)))
		// Return from end (most recent)
		for i := len(candidateDocs) - 1; i >= 0 && len(result) < numDocs; i-- {
			result = append(result, candidateDocs[i])
		}
		return result, nil
	}

	// Return top results
	result := make([]schema.Document, 0, numDocs)
	for i := 0; i < len(scores) && i < numDocs; i++ {
		result = append(result, scores[i].doc)
	}

	return result, nil
}

func min(a, b int) int {
	if a < b {
		return a
	}
	return b
}

// Delete removes documents by source
func (vs *VectorStore) Delete(ctx context.Context, source string) error {
	vs.mu.Lock()
	defer vs.mu.Unlock()

	filtered := make([]schema.Document, 0, len(vs.docs))
	for _, doc := range vs.docs {
		if docSource, ok := doc.Metadata["source"].(string); !ok || docSource != source {
			filtered = append(filtered, doc)
		}
	}
	vs.docs = filtered

	return nil
}

// GetStats returns statistics about the vector store
func (vs *VectorStore) GetStats(ctx context.Context) (VectorStats, error) {
	vs.mu.RLock()
	defer vs.mu.RUnlock()

	stats := VectorStats{
		TotalDocuments: len(vs.docs),
		Dimension:      1536, // Default for OpenAI embeddings
	}

	if vs.cfg.IsOllama() {
		stats.Dimension = 768 // Common for Ollama models
	}

	return stats, nil
}

// needsMarkitdown checks if a file extension requires markitdown conversion
func (vs *VectorStore) needsMarkitdown(ext string) bool {
	markitdownExts := map[string]bool{
		".pdf":  true,
		".docx": true,
		".doc":  true,
		".pptx": true,
		".ppt":  true,
		".xlsx": true,
		".xls":  true,
	}
	return markitdownExts[ext]
}

func isPlainTextFileExt(ext string) bool {
	textExts := map[string]bool{
		".txt":  true,
		".md":   true,
		".csv":  true,
		".json": true,
		".xml":  true,
		".html": true,
		".htm":  true,
		".log":  true,
		".yaml": true,
		".yml":  true,
	}
	return textExts[ext]
}

func isImageFileExt(ext string) bool {
	imageExts := map[string]bool{
		".jpg":  true,
		".jpeg": true,
		".png":  true,
		".gif":  true,
		".webp": true,
		".bmp":  true,
		".svg":  true,
	}
	return imageExts[ext]
}

func isArchiveFileExt(ext string) bool {
	archiveExts := map[string]bool{
		".zip": true,
		".rar": true,
		".7z":  true,
		".tar": true,
		".gz":  true,
	}
	return archiveExts[ext]
}

// isVideoURL checks if the URL is from a video platform (YouTube, Bilibili)
func isVideoURL(url string) bool {
	patterns := []string{
		"youtube.com",
		"youtu.be",
		"bilibili.com",
		"b23.tv",
	}
	lowerURL := strings.ToLower(url)
	for _, pattern := range patterns {
		if strings.Contains(lowerURL, pattern) {
			return true
		}
	}
	return false
}

// extractVideoSubtitle extracts subtitle from video URL using yt-dlp
func (vs *VectorStore) extractVideoSubtitle(url string) (string, error) {
	fmt.Printf("[VectorStore] Extracting subtitle from video: %s\n", url)

	// Create temporary file for subtitle
	tmpSubFile := filepath.Join(os.TempDir(), fmt.Sprintf("subtitle_%d.srt", os.Getpid()))

	// Use yt-dlp to download subtitles
	// --write-subs: write subtitles
	// --sub-langs all: download all available languages
	// --skip-download: don't download the video itself
	// --sub-format srt: use SRT format
	// -o: output file
	cmd := exec.Command("yt-dlp",
		"--write-subs",
		"--sub-langs", "all",
		"--skip-download",
		"--sub-format", "srt",
		"-o", tmpSubFile,
		url,
	)

	output, err := cmd.CombinedOutput()
	if err != nil {
		fmt.Printf("[VectorStore] yt-dlp error: %s\n", string(output))
		return "", fmt.Errorf("failed to extract subtitle: %w, output: %s", err, string(output))
	}

	// Find the actual subtitle file (yt-dlp may add language suffix)
	matches, _ := filepath.Glob(tmpSubFile + "*.srt")
	if len(matches) == 0 {
		return "", fmt.Errorf("no subtitle file found")
	}
	actualSubFile := matches[0]

	// Read the subtitle file
	subContent, err := os.ReadFile(actualSubFile)
	if err != nil {
		os.Remove(actualSubFile)
		return "", fmt.Errorf("failed to read subtitle file: %w", err)
	}

	// Clean up subtitle file
	os.Remove(actualSubFile)

	// Convert SRT to plain text format
	textContent := vs.convertSRTToText(string(subContent))

	fmt.Printf("[VectorStore] Subtitle extracted successfully, size: %d bytes\n", len(textContent))
	return textContent, nil
}

// convertSRTToText converts SRT subtitle format to readable text
func (vs *VectorStore) convertSRTToText(srtContent string) string {
	lines := strings.Split(srtContent, "\n")
	var result []string
	currentText := []string{}

	for _, line := range lines {
		line = strings.TrimSpace(line)

		// Skip empty lines
		if line == "" {
			if len(currentText) > 0 {
				result = append(result, strings.Join(currentText, " "))
				currentText = []string{}
			}
			continue
		}

		// Skip sequence numbers (1, 2, 3, ...)
		if _, err := fmt.Sscanf(line, "%d", new(int)); err == nil && len(line) < 10 {
			if len(currentText) > 0 {
				result = append(result, strings.Join(currentText, " "))
				currentText = []string{}
			}
			continue
		}

		// Skip timestamp lines (00:00:00,000 --> 00:00:05,000)
		if strings.Contains(line, "-->") {
			if len(currentText) > 0 {
				result = append(result, strings.Join(currentText, " "))
				currentText = []string{}
			}
			continue
		}

		// Skip hex/hash lines (sometimes in SRT files)
		if strings.HasPrefix(line, "#") {
			continue
		}

		// Remove HTML tags and common subtitle artifacts
		line = strings.ReplaceAll(line, "<i>", "")
		line = strings.ReplaceAll(line, "</i>", "")
		line = strings.ReplaceAll(line, "<b>", "")
		line = strings.ReplaceAll(line, "</b>", "")
		line = strings.ReplaceAll(line, "&lt;", "<")
		line = strings.ReplaceAll(line, "&gt;", ">")
		line = strings.ReplaceAll(line, "&amp;", "&")
		line = strings.ReplaceAll(line, "&#39;", "'")
		line = strings.ReplaceAll(line, "&quot;", "\"")

		// Add to current text if it's not empty
		if line != "" {
			currentText = append(currentText, line)
		}
	}

	// Don't forget the last segment
	if len(currentText) > 0 {
		result = append(result, strings.Join(currentText, " "))
	}

	return strings.Join(result, "\n")
}

// ExtractFromURL fetches and extracts readable content from a URL using vendored Defuddle.
func (vs *VectorStore) ExtractFromURL(ctx context.Context, sourceURL string) (string, error) {
	fmt.Printf("[VectorStore] Fetching content from URL: %s\n", sourceURL)

	// Check if it's a video URL and extract subtitles
	if isVideoURL(sourceURL) {
		return vs.extractVideoSubtitle(sourceURL)
	}

	tmpDownloadFile := filepath.Join(os.TempDir(), fmt.Sprintf("notex_url_%d_%s.download", os.Getpid(), sanitizeTempName(filepath.Base(sourceURL))))
	defer os.Remove(tmpDownloadFile)

	curlCmd := exec.Command("curl", "-s", "-L", "-A", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", "-w", "%{content_type}", "-o", tmpDownloadFile, sourceURL)
	curlOutput, err := curlCmd.CombinedOutput()
	if err != nil {
		fmt.Printf("[VectorStore] curl error: %s\n", string(curlOutput))
		return "", fmt.Errorf("failed to download webpage: %w, output: %s", err, string(curlOutput))
	}

	contentType := strings.TrimSpace(string(curlOutput))
	fmt.Printf("[VectorStore] Downloaded URL to: %s (content-type: %s)\n", tmpDownloadFile, contentType)

	if docExt := detectDownloadedDocumentExt(sourceURL, contentType, tmpDownloadFile); docExt != "" {
		docPath := tmpDownloadFile
		if filepath.Ext(docPath) == "" || !strings.EqualFold(filepath.Ext(docPath), docExt) {
			docPath = strings.TrimSuffix(tmpDownloadFile, ".download") + docExt
			if err := os.Rename(tmpDownloadFile, docPath); err != nil {
				return "", fmt.Errorf("failed to prepare downloaded document: %w", err)
			}
			defer os.Remove(docPath)
		}

		content, err := vs.ExtractDocument(ctx, docPath)
		if err != nil {
			return "", err
		}
		fmt.Printf("[VectorStore] URL document extracted successfully, output size: %d bytes\n", len(content))
		return content, nil
	}

	content, err := vs.extractURLHTMLWithDefuddle(ctx, tmpDownloadFile, sourceURL)
	if err != nil {
		return "", err
	}

	fmt.Printf("[VectorStore] URL content fetched and extracted successfully, output size: %d bytes\n", len(content))
	return content, nil
}

func sanitizeTempName(name string) string {
	name = strings.TrimSpace(name)
	if name == "" || name == "." || name == string(filepath.Separator) {
		return "source"
	}
	var builder strings.Builder
	for _, r := range name {
		if (r >= 'a' && r <= 'z') || (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') || r == '.' || r == '-' || r == '_' {
			builder.WriteRune(r)
		}
	}
	sanitized := builder.String()
	if sanitized == "" {
		return "source"
	}
	if len(sanitized) > 80 {
		return sanitized[:80]
	}
	return sanitized
}

func detectDownloadedDocumentExt(sourceURL, contentType, filePath string) string {
	if ext := documentExtFromContentType(contentType); ext != "" {
		return ext
	}
	if ext := documentExtFromURL(sourceURL); ext != "" {
		return ext
	}
	if ext := documentExtFromMagic(filePath); ext != "" {
		return ext
	}
	return ""
}

func documentExtFromContentType(contentType string) string {
	normalized := strings.ToLower(strings.TrimSpace(strings.Split(contentType, ";")[0]))
	switch normalized {
	case "application/pdf":
		return ".pdf"
	case "application/msword":
		return ".doc"
	case "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
		return ".docx"
	case "application/vnd.ms-powerpoint":
		return ".ppt"
	case "application/vnd.openxmlformats-officedocument.presentationml.presentation":
		return ".pptx"
	case "application/vnd.ms-excel":
		return ".xls"
	case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet":
		return ".xlsx"
	case "application/x-hwp", "application/haansofthwp":
		return ".hwp"
	case "application/hwp+zip", "application/x-hwpx":
		return ".hwpx"
	default:
		return ""
	}
}

func documentExtFromURL(sourceURL string) string {
	parsed, err := url.Parse(sourceURL)
	if err != nil {
		return ""
	}
	ext := strings.ToLower(filepath.Ext(parsed.Path))
	if ext == "" {
		return ""
	}
	if ext == ".pdf" || ext == ".doc" || ext == ".docx" || ext == ".ppt" || ext == ".pptx" || ext == ".xls" || ext == ".xlsx" || ext == ".hwp" || ext == ".hwpx" {
		return ext
	}
	return ""
}

func documentExtFromMagic(filePath string) string {
	file, err := os.Open(filePath)
	if err != nil {
		return ""
	}
	defer file.Close()

	header := make([]byte, 8)
	n, err := file.Read(header)
	if err != nil || n == 0 {
		return ""
	}
	if n >= 5 && string(header[:5]) == "%PDF-" {
		return ".pdf"
	}
	return ""
}

func (vs *VectorStore) extractURLHTMLWithDefuddle(ctx context.Context, htmlPath, sourceURL string) (string, error) {
	nodePath, err := vectorExecLookPath("node")
	if err != nil {
		return "", fmt.Errorf("node not found. The offline Defuddle URL extractor requires Node.js")
	}

	scriptPath, err := vectorResolveDefuddleScriptPath()
	if err != nil {
		return "", err
	}

	cmd := exec.CommandContext(ctx, nodePath, scriptPath, "--html", htmlPath, "--url", sourceURL)
	output, err := cmd.CombinedOutput()
	if err != nil {
		fmt.Printf("[VectorStore] defuddle error: %s\n", string(output))
		return "", fmt.Errorf("defuddle extraction failed: %w, output: %s", err, string(output))
	}

	content := strings.TrimSpace(string(output))
	if content == "" {
		return "", fmt.Errorf("defuddle extraction returned empty content")
	}
	return content, nil
}
func (vs *VectorStore) convertWithMarkitdown(filePath string) (string, error) {
	fmt.Printf("[VectorStore] Converting with markitdown: %s\n", filePath)

	markitdownPath, err := vectorResolveMarkitdownCLIPath()
	if err != nil {
		return "", fmt.Errorf("markitdown not found. Install it before uploading %s files", strings.ToUpper(strings.TrimPrefix(filepath.Ext(filePath), ".")))
	}

	// Create temporary output file
	tmpFile := filepath.Join(os.TempDir(), fmt.Sprintf("markitdown_%s.md", filepath.Base(filePath)))

	// Run markitdown command
	cmd := exec.Command(markitdownPath, filePath, "-o", tmpFile)
	output, err := cmd.CombinedOutput()
	if err != nil {
		fmt.Printf("[VectorStore] markitdown error: %s\n", string(output))
		return "", fmt.Errorf("markitdown conversion failed: %w, output: %s", err, string(output))
	}

	// Read the converted markdown content
	content, err := os.ReadFile(tmpFile)
	if err != nil {
		return "", fmt.Errorf("failed to read markitdown output: %w", err)
	}

	// Clean up temporary file
	os.Remove(tmpFile)

	if strings.EqualFold(filepath.Ext(filePath), ".pdf") && isUnreadableExtractedDocument(string(content)) {
		return "", fmt.Errorf("pdf text extraction produced unreadable cid dump; upload an OCRed PDF or a text source instead")
	}

	fmt.Printf("[VectorStore] markitdown conversion successful, output size: %d bytes\n", len(content))
	return string(content), nil
}

func (vs *VectorStore) extractPDFWithPDFPlumber(ctx context.Context, filePath string) (string, error) {
	fmt.Printf("[VectorStore] Extracting PDF with pdfplumber fallback: %s\n", filePath)

	pythonPath, err := vectorResolvePythonPath()
	if err != nil {
		return "", fmt.Errorf("python not found for pdfplumber fallback: %w", err)
	}

	scriptPath, err := vectorResolvePDFPlumberScriptPath()
	if err != nil {
		return "", err
	}

	cmd := exec.CommandContext(ctx, pythonPath, scriptPath, filePath)
	output, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("pdfplumber extraction failed: %w, output: %s", err, string(output))
	}

	content := strings.TrimSpace(string(output))
	if content == "" {
		return "", fmt.Errorf("pdfplumber extraction returned empty content")
	}
	if isUnreadableExtractedDocument(content) {
		return "", fmt.Errorf("pdfplumber extraction also produced unreadable cid dump")
	}

	fmt.Printf("[VectorStore] pdfplumber extraction successful, output size: %d bytes\n", len(content))
	return content, nil
}

func countUnreadableCIDTokens(content string) int {
	return len(unreadableCIDTokenPattern.FindAllStringIndex(content, -1))
}

func isUnreadableExtractedDocument(content string) bool {
	trimmed := strings.TrimSpace(content)
	if trimmed == "" {
		return true
	}

	cidCount := countUnreadableCIDTokens(trimmed)
	if cidCount == 0 {
		return false
	}
	if cidCount >= 20 {
		return true
	}

	readableRemainder := strings.TrimSpace(unreadableCIDTokenPattern.ReplaceAllString(trimmed, " "))
	return cidCount >= 5 && len(strings.Fields(readableRemainder)) < cidCount
}

func isUnreadablePDFExtractionError(err error) bool {
	return err != nil && strings.Contains(strings.ToLower(err.Error()), "unreadable cid dump")
}

func isUnreadablePDFPlaceholderContent(content string) bool {
	normalized := strings.TrimSpace(content)
	return strings.Contains(normalized, "PDF 텍스트 추출 결과가 CID 문자 덤프로 판정")
}

func unreadablePDFPlaceholder(path string) string {
	return fmt.Sprintf("PDF 파일입니다. 원본 파일명: %s. PDF 텍스트 추출 결과가 CID 문자 덤프로 판정되어 본문 텍스트를 인덱싱하지 않았습니다. 자료 탭에서 원본 PDF를 열어 확인할 수 있습니다. 검색과 생성에 본문이 필요하면 OCR된 PDF 또는 텍스트 자료를 추가하세요.", filepath.Base(path))
}

func resolveMarkitdownCLIPath() (string, error) {
	if resolved, err := vectorExecLookPath("markitdown"); err == nil {
		return resolved, nil
	}
	if resolved, err := vectorExecLookPath("markitdown.exe"); err == nil {
		return resolved, nil
	}

	if runtime.GOOS == "windows" {
		if homeDir, err := os.UserHomeDir(); err == nil {
			patterns := []string{
				filepath.Join(homeDir, "AppData", "Local", "Programs", "Python", "Python*", "Scripts", "markitdown.exe"),
				filepath.Join(homeDir, "AppData", "Roaming", "Python", "Python*", "Scripts", "markitdown.exe"),
			}
			for _, pattern := range patterns {
				matches, globErr := filepath.Glob(pattern)
				if globErr != nil {
					continue
				}
				for _, match := range matches {
					if fileInfo, statErr := os.Stat(match); statErr == nil && !fileInfo.IsDir() {
						return match, nil
					}
				}
			}
		}
	}

	return "", exec.ErrNotFound
}

func resolveDefuddleScriptPath() (string, error) {
	candidates := []string{
		filepath.Join(".", "tools", "url-extractor", "extract-url.mjs"),
		filepath.Join("..", "tools", "url-extractor", "extract-url.mjs"),
	}

	if executablePath, err := os.Executable(); err == nil {
		executableDir := filepath.Dir(executablePath)
		candidates = append(candidates,
			filepath.Join(executableDir, "tools", "url-extractor", "extract-url.mjs"),
			filepath.Join(executableDir, "..", "tools", "url-extractor", "extract-url.mjs"),
		)
	}

	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, nil
		}
	}

	return "", fmt.Errorf("vendored Defuddle extractor not found at tools/url-extractor/extract-url.mjs")
}

func resolvePDFPlumberScriptPath() (string, error) {
	candidates := []string{
		filepath.Join(".", "tools", "pdf-extractor", "extract_pdf_text.py"),
		filepath.Join("..", "tools", "pdf-extractor", "extract_pdf_text.py"),
	}

	if executablePath, err := os.Executable(); err == nil {
		executableDir := filepath.Dir(executablePath)
		candidates = append(candidates,
			filepath.Join(executableDir, "tools", "pdf-extractor", "extract_pdf_text.py"),
			filepath.Join(executableDir, "..", "tools", "pdf-extractor", "extract_pdf_text.py"),
		)
	}

	for _, candidate := range candidates {
		if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
			return candidate, nil
		}
	}

	return "", fmt.Errorf("vendored PDF extractor not found at tools/pdf-extractor/extract_pdf_text.py")
}

func resolvePythonPath() (string, error) {
	for _, name := range []string{"python", "python3"} {
		if resolved, err := vectorExecLookPath(name); err == nil {
			return resolved, nil
		}
	}

	if runtime.GOOS == "windows" {
		if homeDir, err := os.UserHomeDir(); err == nil {
			patterns := []string{
				filepath.Join(homeDir, "AppData", "Local", "Programs", "Python", "Python*", "python.exe"),
			}
			for _, pattern := range patterns {
				matches, globErr := filepath.Glob(pattern)
				if globErr != nil {
					continue
				}
				sort.Sort(sort.Reverse(sort.StringSlice(matches)))
				for _, match := range matches {
					if fileInfo, statErr := os.Stat(match); statErr == nil && !fileInfo.IsDir() {
						return match, nil
					}
				}
			}
		}
	}

	return "", exec.ErrNotFound
}

// isAudioFile checks if the file extension is an audio format
func (vs *VectorStore) isAudioFile(ext string) bool {
	audioExts := map[string]bool{
		".mp3":  true,
		".wav":  true,
		".m4a":  true,
		".aac":  true,
		".flac": true,
		".ogg":  true,
		".wma":  true,
		".opus": true,
		".mp4":  true, // Also handle video files with audio
		".avi":  true,
		".mkv":  true,
		".mov":  true,
		".webm": true,
	}
	return audioExts[ext]
}

// transcribeAudio transcribes an audio file using vosk-transcriber
func (vs *VectorStore) transcribeAudio(audioPath string) (string, error) {
	fmt.Printf("[VectorStore] Transcribing audio file: %s\n", audioPath)

	if !vs.cfg.EnableVoskTranscriber {
		return "", fmt.Errorf("vosk-transcriber is disabled. Please set ENABLE_VOSK_TRANSCRIBER=true and ensure vosk-transcriber is installed")
	}

	// Check if vosk-transcriber is available
	if _, err := exec.LookPath("vosk-transcriber"); err != nil {
		return "", fmt.Errorf("vosk-transcriber not found. Please install it from https://github.com/alphacep/vosk-transcriber")
	}

	// Prepare output file path
	outputFile := filepath.Join(os.TempDir(), fmt.Sprintf("transcript_%d.txt", os.Getpid()))

	// Build command arguments
	args := []string{"-i", audioPath, "-o", outputFile}

	// Add model path if specified
	if vs.cfg.VoskModelPath != "" {
		args = []string{"-m", vs.cfg.VoskModelPath, "-i", audioPath, "-o", outputFile}
	}

	// Run vosk-transcriber
	cmd := exec.Command("vosk-transcriber", args...)
	output, err := cmd.CombinedOutput()
	if err != nil {
		fmt.Printf("[VectorStore] vosk-transcriber error: %s\n", string(output))
		return "", fmt.Errorf("failed to transcribe audio: %w, output: %s", err, string(output))
	}

	// Read the transcript file
	transcript, err := os.ReadFile(outputFile)
	if err != nil {
		os.Remove(outputFile)
		return "", fmt.Errorf("failed to read transcript file: %w", err)
	}

	// Clean up output file
	os.Remove(outputFile)

	transcriptText := string(transcript)
	fmt.Printf("[VectorStore] Audio transcribed successfully, transcript size: %d bytes\n", len(transcriptText))

	return transcriptText, nil
}
