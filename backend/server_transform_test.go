package backend

import (
	"context"
	"errors"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

type stubImageResult struct {
	path string
	err  error
}

type stubImageProvider struct {
	mu      sync.Mutex
	results []stubImageResult
	onCall  func(int)
	calls   int
}

func (s *stubImageProvider) GenerateImage(ctx context.Context, model, prompt string, userID, imageType string) (string, error) {
	s.mu.Lock()
	callIndex := s.calls
	s.calls++
	var result stubImageResult
	if callIndex < len(s.results) {
		result = s.results[callIndex]
	}
	onCall := s.onCall
	s.mu.Unlock()

	if onCall != nil {
		onCall(callIndex)
	}

	if result.err != nil {
		return "", result.err
	}
	return result.path, nil
}

func newPPTTransformTestServer(t *testing.T, provider ImageProvider) (*Server, *CachedStore, *Note) {
	t.Helper()

	store := newTestStore(t)
	cached := NewCachedStore(store, time.Minute)
	ctx := context.Background()

	user := &User{
		Email: "ppt-transform@example.com",
		Name:  "ppt-transform",
	}
	if err := cached.CreateUser(ctx, user); err != nil {
		t.Fatalf("CreateUser() error = %v", err)
	}

	notebook, err := cached.CreateNotebook(ctx, user.ID, "ppt notebook", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook() error = %v", err)
	}

	note := &Note{
		NotebookID: notebook.ID,
		Title:      "Original title",
		Content:    "Original content",
		Type:       "ppt",
		Metadata: map[string]interface{}{
			"slide_generation_status": "pending",
		},
	}
	if err := cached.CreateNote(ctx, note); err != nil {
		t.Fatalf("CreateNote() error = %v", err)
	}

	server := &Server{
		store: cached,
		agent: &Agent{imageProvider: provider},
		cfg: Config{
			ImageProvider:     "gemini",
			GeminiImageAPIKey: "test-image-key",
			GeminiImageModel:  "gemini-test",
		},
	}

	return server, cached, note
}

func metadataStringSlice(value interface{}) []string {
	switch typed := value.(type) {
	case []string:
		return typed
	case []interface{}:
		values := make([]string, 0, len(typed))
		for _, item := range typed {
			if text, ok := item.(string); ok {
				values = append(values, text)
			}
		}
		return values
	default:
		return nil
	}
}

func TestBuildPPTDeckMetadataDefaultsToMasterDeck(t *testing.T) {
	metadata := buildPPTDeckMetadata([]Slide{
		{Content: "Slide 1"},
		{Content: "Slide 2"},
	})

	if got := metadata["ppt_render_mode"]; got != pptRenderModeMaster {
		t.Fatalf("ppt_render_mode = %v, want %q", got, pptRenderModeMaster)
	}
	if got := metadata["slide_generation_status"]; got != "completed" {
		t.Fatalf("slide_generation_status = %v, want completed", got)
	}
	if got := metadata["generated_slide_count"]; got != 0 {
		t.Fatalf("generated_slide_count = %v, want 0", got)
	}
	if got := metadata["processed_slide_count"]; got != 2 {
		t.Fatalf("processed_slide_count = %v, want 2", got)
	}
	if got := metadata["failed_slide_count"]; got != 0 {
		t.Fatalf("failed_slide_count = %v, want 0", got)
	}
	if got := metadata["slide_generation_progress"]; got != 100 {
		t.Fatalf("slide_generation_progress = %v, want 100", got)
	}

	slidesMetadata := metadataStringSlice(metadata["slides"])
	if len(slidesMetadata) != 2 {
		t.Fatalf("slides metadata length = %d, want 2", len(slidesMetadata))
	}
	if slidesMetadata[0] != "" || slidesMetadata[1] != "" {
		t.Fatalf("slides metadata = %#v, want empty placeholders", slidesMetadata)
	}
}

func TestBuildPPTHTMLDeckMetadataMarksHTMLMode(t *testing.T) {
	content := `<!doctype html>
<html lang="ko">
<head><style>.slide{aspect-ratio:16/9}</style></head>
<body>
<main class="deck">
<section class="slide cover"></section>
<section class="slide end"></section>
</main>
</body>
</html>`

	metadata := buildPPTHTMLDeckMetadata(content)

	if got := metadata["ppt_render_mode"]; got != pptRenderModeHTML {
		t.Fatalf("ppt_render_mode = %v, want %q", got, pptRenderModeHTML)
	}
	if got := metadata["slide_generation_status"]; got != "completed" {
		t.Fatalf("slide_generation_status = %v, want completed", got)
	}
	if got := metadata["slide_count"]; got != 2 {
		t.Fatalf("slide_count = %v, want 2", got)
	}
	if got := metadata["slide_generation_renderer"]; got != "html-first" {
		t.Fatalf("slide_generation_renderer = %v, want html-first", got)
	}
}

func TestCleanPPTHTMLSlideSnippetAddsLayoutGuardAndNormalizesHeadings(t *testing.T) {
	raw := `<style>.custom h1{font-size:220px!important}.custom .lead{font-size:12vw}.custom h2{font-size:clamp(40px,10vw,220px)}.custom .masthead{font:900 220px/0.9 serif}.custom .stamp{position:absolute}</style>
<section class="slide custom">
  <h1>대한민<br>국<br>육군참<br>모총장</h1>
  <p>군 지휘체계와 역할을 정리합니다.</p>
</section>`

	snippet, err := cleanPPTHTMLSlideSnippet(raw, 3)
	if err != nil {
		t.Fatalf("cleanPPTHTMLSlideSnippet() error = %v", err)
	}

	if !strings.Contains(snippet, `data-notex-ppt-quality-guard`) {
		t.Fatalf("snippet = %q, want quality guard style", snippet)
	}
	if !strings.Contains(snippet, `class="slide custom slide-03"`) {
		t.Fatalf("snippet = %q, want slide number class added", snippet)
	}
	if strings.Contains(strings.ToLower(snippet), "<br") {
		t.Fatalf("snippet = %q, heading br tags should be removed", snippet)
	}
	if !strings.Contains(snippet, ".custom h1{font-size:128px}") {
		t.Fatalf("snippet = %q, want oversized font capped", snippet)
	}
	if strings.Contains(snippet, ".custom h1{font-size:128px!important}") {
		t.Fatalf("snippet = %q, generated important flags should be stripped", snippet)
	}
	if !strings.Contains(snippet, ".custom .lead{font-size:8vw}") {
		t.Fatalf("snippet = %q, want oversized vw font capped", snippet)
	}
	if !strings.Contains(snippet, ".custom h2{font-size:clamp(40px,10vw,128px)}") {
		t.Fatalf("snippet = %q, want oversized clamp max capped", snippet)
	}
	if !strings.Contains(snippet, ".custom .masthead{font:900 128px/0.9 serif}") {
		t.Fatalf("snippet = %q, want oversized font shorthand capped", snippet)
	}
	if !strings.Contains(snippet, `.slide-03:not(.cover):not(.end) :is(h1,h2,.title,.headline,.heading,.main-title,.hero-title,.cover-title,.display-title,.mega-title,.giant-title,.poster-title,.masthead-title,.wordmark,.big-type){font-size:min(82px,5.125cqw)!important`) {
		t.Fatalf("snippet = %q, want internal slide title guard", snippet)
	}
	if !strings.Contains(snippet, `.slide-03 :is(p,li,blockquote,figcaption,dt,dd,th,td,.lead,.subtitle,.body,.copy,.description,.summary,.caption){line-height:1.45!important;text-align:left!important`) {
		t.Fatalf("snippet = %q, want readable body alignment guard", snippet)
	}
	if !strings.Contains(snippet, `.slide-03:not(.cover):not(.end) :is(p,li,blockquote,figcaption,dt,dd,th,td,.lead,.subtitle,.body,.copy,.description,.summary,.caption){font-size:min(27px,1.7cqw)!important`) {
		t.Fatalf("snippet = %q, want internal slide body guard", snippet)
	}
	if !strings.Contains(snippet, "대한민국육군참모총장") {
		t.Fatalf("snippet = %q, want heading soft breaks removed", snippet)
	}
}

func TestValidateGeneratedPPTContentAcceptsHTMLDeckAndRejectsScripts(t *testing.T) {
	valid := `<!doctype html>
<html lang="ko"><head><style>.slide{aspect-ratio:16/9}</style></head>
<body><main class="deck"><section class="slide cover"></section></main></body></html>`
	if err := validateGeneratedPPTContent(valid); err != nil {
		t.Fatalf("validateGeneratedPPTContent(valid html) error = %v", err)
	}

	invalid := `<!doctype html>
<html lang="ko"><head><script>alert(1)</script></head>
<body><main class="deck"><section class="slide cover"></section></main></body></html>`
	if err := validateGeneratedPPTContent(invalid); err == nil {
		t.Fatalf("validateGeneratedPPTContent(script html) = nil, want error")
	}
}

func TestBuildPPTDeckMetadataMarksParseFailures(t *testing.T) {
	metadata := buildPPTDeckMetadata(nil)

	if got := metadata["ppt_render_mode"]; got != pptRenderModeMaster {
		t.Fatalf("ppt_render_mode = %v, want %q", got, pptRenderModeMaster)
	}
	if got := metadata["slide_generation_status"]; got != "error" {
		t.Fatalf("slide_generation_status = %v, want error", got)
	}
	if got := metadata["slide_generation_progress"]; got != 0 {
		t.Fatalf("slide_generation_progress = %v, want 0", got)
	}
	if got := metadata["image_error"]; !strings.Contains(got.(string), "파싱하지 못했습니다") {
		t.Fatalf("image_error = %q, want parse failure message", got)
	}
}

func TestGeneratePPTSlidesForNotePreservesLatestNoteEdits(t *testing.T) {
	ctx := context.Background()
	var cached *CachedStore
	var note *Note

	provider := &stubImageProvider{
		results: []stubImageResult{
			{path: filepath.Join(t.TempDir(), "slide-1.png")},
			{path: filepath.Join(t.TempDir(), "slide-2.png")},
		},
	}

	server, cachedStore, createdNote := newPPTTransformTestServer(t, provider)
	cached = cachedStore
	note = createdNote

	provider.onCall = func(callIndex int) {
		if callIndex != 0 {
			return
		}

		updatedMetadata := map[string]interface{}{
			"slide_generation_status": "running",
			"pinned":                  true,
		}
		if _, err := cached.UpdateNote(context.Background(), note.ID, "Edited title", "Edited content", updatedMetadata); err != nil {
			t.Errorf("UpdateNote() during slide generation error = %v", err)
		}
	}

	slides := []Slide{
		{Style: "board", Content: "Slide 1"},
		{Style: "board", Content: "Slide 2"},
	}

	if err := server.generatePPTSlidesForNote(ctx, note.ID, slides, "user-1"); err != nil {
		t.Fatalf("generatePPTSlidesForNote() error = %v", err)
	}

	updated, err := cached.GetNote(ctx, note.ID)
	if err != nil {
		t.Fatalf("GetNote() error = %v", err)
	}

	if updated.Title != "Edited title" {
		t.Fatalf("updated.Title = %q, want %q", updated.Title, "Edited title")
	}
	if updated.Content != "Edited content" {
		t.Fatalf("updated.Content = %q, want %q", updated.Content, "Edited content")
	}
	if got := updated.Metadata["slide_generation_status"]; got != "completed" {
		t.Fatalf("slide_generation_status = %v, want completed", got)
	}
	if got := updated.Metadata["generated_slide_count"]; got != float64(2) {
		t.Fatalf("generated_slide_count = %v, want 2", got)
	}
	if got := updated.Metadata["processed_slide_count"]; got != float64(2) {
		t.Fatalf("processed_slide_count = %v, want 2", got)
	}
	if got := updated.Metadata["failed_slide_count"]; got != float64(0) {
		t.Fatalf("failed_slide_count = %v, want 0", got)
	}
	if got := updated.Metadata["slide_generation_progress"]; got != float64(100) {
		t.Fatalf("slide_generation_progress = %v, want 100", got)
	}
	if got := updated.Metadata["pinned"]; got != true {
		t.Fatalf("pinned metadata = %v, want true", got)
	}
	if _, exists := updated.Metadata["image_error"]; exists {
		t.Fatalf("image_error unexpectedly set: %v", updated.Metadata["image_error"])
	}

	slidesMetadata := metadataStringSlice(updated.Metadata["slides"])
	if len(slidesMetadata) != 2 {
		t.Fatalf("slides metadata length = %d, want 2", len(slidesMetadata))
	}
	if slidesMetadata[0] != "slide-1.png" {
		t.Fatalf("slides[0] = %q, want %q", slidesMetadata[0], "slide-1.png")
	}
	if slidesMetadata[1] != "slide-2.png" {
		t.Fatalf("slides[1] = %q, want %q", slidesMetadata[1], "slide-2.png")
	}
}

func TestGeneratePPTSlidesForNoteMarksPartialFailures(t *testing.T) {
	ctx := context.Background()
	provider := &stubImageProvider{
		results: []stubImageResult{
			{path: filepath.Join(t.TempDir(), "slide-1.png")},
			{err: errors.New("image backend failed")},
		},
	}

	server, cached, note := newPPTTransformTestServer(t, provider)
	slides := []Slide{
		{Style: "evidence", Content: "Slide 1"},
		{Style: "evidence", Content: "Slide 2"},
	}

	if err := server.generatePPTSlidesForNote(ctx, note.ID, slides, "user-1"); err != nil {
		t.Fatalf("generatePPTSlidesForNote() error = %v", err)
	}

	updated, err := cached.GetNote(ctx, note.ID)
	if err != nil {
		t.Fatalf("GetNote() error = %v", err)
	}

	if got := updated.Metadata["slide_generation_status"]; got != "partial" {
		t.Fatalf("slide_generation_status = %v, want partial", got)
	}
	if !strings.Contains(updated.Metadata["image_error"].(string), "2개 슬라이드 중 1개") {
		t.Fatalf("image_error = %q, want partial failure summary", updated.Metadata["image_error"])
	}
	if got := updated.Metadata["generated_slide_count"]; got != float64(1) {
		t.Fatalf("generated_slide_count = %v, want 1", got)
	}
	if got := updated.Metadata["processed_slide_count"]; got != float64(2) {
		t.Fatalf("processed_slide_count = %v, want 2", got)
	}
	if got := updated.Metadata["failed_slide_count"]; got != float64(1) {
		t.Fatalf("failed_slide_count = %v, want 1", got)
	}
	if got := updated.Metadata["slide_generation_progress"]; got != float64(100) {
		t.Fatalf("slide_generation_progress = %v, want 100", got)
	}

	slidesMetadata := metadataStringSlice(updated.Metadata["slides"])
	if len(slidesMetadata) != 2 {
		t.Fatalf("slides metadata length = %d, want 2", len(slidesMetadata))
	}
	if slidesMetadata[0] != "slide-1.png" {
		t.Fatalf("slides[0] = %q, want %q", slidesMetadata[0], "slide-1.png")
	}
	if slidesMetadata[1] != "" {
		t.Fatalf("slides[1] = %q, want empty placeholder", slidesMetadata[1])
	}
}

func TestGeneratePPTSlidesForNotePersistsPerSlideProgress(t *testing.T) {
	ctx := context.Background()
	provider := &stubImageProvider{
		results: []stubImageResult{
			{path: filepath.Join(t.TempDir(), "slide-1.png")},
			{path: filepath.Join(t.TempDir(), "slide-2.png")},
		},
	}

	server, cached, note := newPPTTransformTestServer(t, provider)
	var intermediate *Note

	provider.onCall = func(callIndex int) {
		if callIndex != 1 {
			return
		}

		loaded, err := cached.GetNote(context.Background(), note.ID)
		if err != nil {
			t.Errorf("GetNote() during slide generation error = %v", err)
			return
		}

		intermediate = loaded
	}

	slides := []Slide{
		{Style: "forensic", Content: "Slide 1. 표지\n// 핵심 내용\n대제목: 추가설치 비용 청구 패키지"},
		{Style: "forensic", Content: "Slide 2. 스냅샷\n// 핵심 내용\n대제목: 문서 패키지 스냅샷"},
	}

	if err := server.generatePPTSlidesForNote(ctx, note.ID, slides, "user-1"); err != nil {
		t.Fatalf("generatePPTSlidesForNote() error = %v", err)
	}

	if intermediate == nil {
		t.Fatal("intermediate note snapshot was not captured")
	}

	if got := intermediate.Metadata["slide_generation_status"]; got != "running" {
		t.Fatalf("intermediate slide_generation_status = %v, want running", got)
	}
	if got := intermediate.Metadata["generated_slide_count"]; got != float64(1) {
		t.Fatalf("intermediate generated_slide_count = %v, want 1", got)
	}
	if got := intermediate.Metadata["processed_slide_count"]; got != float64(1) {
		t.Fatalf("intermediate processed_slide_count = %v, want 1", got)
	}
	if got := intermediate.Metadata["failed_slide_count"]; got != float64(0) {
		t.Fatalf("intermediate failed_slide_count = %v, want 0", got)
	}
	if got := intermediate.Metadata["slide_generation_progress"]; got != float64(50) {
		t.Fatalf("intermediate slide_generation_progress = %v, want 50", got)
	}

	slidesMetadata := metadataStringSlice(intermediate.Metadata["slides"])
	if len(slidesMetadata) != 2 {
		t.Fatalf("intermediate slides metadata length = %d, want 2", len(slidesMetadata))
	}
	if slidesMetadata[0] != "slide-1.png" {
		t.Fatalf("intermediate slides[0] = %q, want %q", slidesMetadata[0], "slide-1.png")
	}
	if slidesMetadata[1] != "" {
		t.Fatalf("intermediate slides[1] = %q, want empty placeholder", slidesMetadata[1])
	}
}

func TestMaybeResumePPTSlideGenerationRestartsStalledDeckOnce(t *testing.T) {
	ctx := context.Background()
	release := make(chan struct{})
	provider := &stubImageProvider{
		results: []stubImageResult{
			{path: filepath.Join(t.TempDir(), "slide-1.png")},
		},
		onCall: func(callIndex int) {
			if callIndex == 0 {
				<-release
			}
		},
	}

	server, cached, note := newPPTTransformTestServer(t, provider)
	content := `<STYLE_INSTRUCTIONS>
전략 브리핑
</STYLE_INSTRUCTIONS>
슬라이드 1. 참모총장 연혁 기록 보드
// 서사 목표
전환점 중심으로 참모총장 연혁을 정리한다.
// 핵심 내용
대제목: 참모총장 연혁 기록 보드
부제목: 전환점 중심 브리핑`
	metadata := map[string]interface{}{
		"slide_generation_status":   "pending",
		"generated_slide_count":     0,
		"processed_slide_count":     0,
		"failed_slide_count":        0,
		"slide_generation_progress": 0,
		"slides":                    []string{""},
	}
	if _, err := cached.UpdateNote(ctx, note.ID, note.Title, content, metadata); err != nil {
		t.Fatalf("UpdateNote() error = %v", err)
	}

	loaded, err := cached.GetNote(ctx, note.ID)
	if err != nil {
		t.Fatalf("GetNote() error = %v", err)
	}

	if started := server.maybeResumePPTSlideGeneration(loaded); !started {
		t.Fatal("maybeResumePPTSlideGeneration() = false, want true")
	}
	if startedAgain := server.maybeResumePPTSlideGeneration(loaded); startedAgain {
		t.Fatal("maybeResumePPTSlideGeneration() restarted a duplicate job")
	}

	close(release)

	deadline := time.Now().Add(2 * time.Second)
	for {
		updated, err := cached.GetNote(ctx, note.ID)
		if err != nil {
			t.Fatalf("GetNote() polling error = %v", err)
		}
		if updated.Metadata["slide_generation_status"] == "completed" {
			if got := updated.Metadata["generated_slide_count"]; got != float64(1) {
				t.Fatalf("generated_slide_count = %v, want 1", got)
			}
			if provider.calls != 1 {
				t.Fatalf("provider.calls = %d, want 1", provider.calls)
			}
			return
		}
		if time.Now().After(deadline) {
			t.Fatalf("slide generation did not complete, latest status = %v", updated.Metadata["slide_generation_status"])
		}
		time.Sleep(20 * time.Millisecond)
	}
}

func TestMaybeResumePPTSlideGenerationCompletesMasterDeckWhenImageProviderDisabled(t *testing.T) {
	ctx := context.Background()
	server, cached, note := newPPTTransformTestServer(t, nil)
	server.cfg.ImageProvider = "none"

	content := `<STYLE_INSTRUCTIONS>
전략 브리핑
</STYLE_INSTRUCTIONS>
슬라이드 1. 지휘 구조 개요
// 핵심 내용
대제목: 지휘 구조 개요
부제목: 권한과 보고 체계

슬라이드 2. 임기 제도
// 핵심 내용
대제목: 임기 제도
부제목: 전시와 평시의 차이`
	metadata := map[string]interface{}{
		"ppt_render_mode":           pptRenderModeMaster,
		"slide_generation_status":   "pending",
		"generated_slide_count":     0,
		"processed_slide_count":     0,
		"failed_slide_count":        0,
		"slide_generation_progress": 0,
		"slides":                    []string{"", ""},
		"image_error":               "슬라이드 이미지 생성기가 설정되지 않았습니다. IMAGE_PROVIDER와 관련 API 키를 확인하세요.",
		"slide_generation_message":  "0/2 슬라이드 이미지를 생성 대기 중입니다",
		"slide_generation_renderer": "image-preview",
		"image_generation_disabled": false,
	}
	if _, err := cached.UpdateNote(ctx, note.ID, note.Title, content, metadata); err != nil {
		t.Fatalf("UpdateNote() error = %v", err)
	}

	loaded, err := cached.GetNote(ctx, note.ID)
	if err != nil {
		t.Fatalf("GetNote() error = %v", err)
	}

	if started := server.maybeResumePPTSlideGeneration(loaded); started {
		t.Fatal("maybeResumePPTSlideGeneration() = true, want false")
	}

	updated, err := cached.GetNote(ctx, note.ID)
	if err != nil {
		t.Fatalf("GetNote() after resume error = %v", err)
	}

	if got := updated.Metadata["slide_generation_status"]; got != "completed" {
		t.Fatalf("slide_generation_status = %v, want completed", got)
	}
	if got := metadataIntValue(updated.Metadata["processed_slide_count"]); got != 2 {
		t.Fatalf("processed_slide_count = %v, want 2", got)
	}
	if got := metadataIntValue(updated.Metadata["failed_slide_count"]); got != 0 {
		t.Fatalf("failed_slide_count = %v, want 0", got)
	}
	if got := metadataIntValue(updated.Metadata["slide_generation_progress"]); got != 100 {
		t.Fatalf("slide_generation_progress = %v, want 100", got)
	}
	if _, exists := updated.Metadata["image_error"]; exists {
		t.Fatalf("image_error unexpectedly set: %v", updated.Metadata["image_error"])
	}
	if got := updated.Metadata["image_generation_disabled"]; got != true {
		t.Fatalf("image_generation_disabled = %v, want true", got)
	}
}

func TestBuildPPTSlideImagePromptHidesPromptLabels(t *testing.T) {
	prompt := buildPPTSlideImagePrompt(Slide{
		Style:   "포렌식 클레임 보드",
		Content: "슬라이드 3. 구조가 먼저 보이는 청구 패키지\n// 서사 목표\n문서 구조 해부로 읽게 만든다.\n// 핵심 내용\n대제목: 추가설치 비용 청구 패키지\n부제목: 총 12쪽 증빙 묶음\n// 시각 요소\n문서 썸네일, 페이지 수 배지\n// 레이아웃\n포스터형 표지",
	}, 3, 6)

	if !strings.Contains(prompt, "Primary slide title:\n구조가 먼저 보이는 청구 패키지") {
		t.Fatalf("prompt = %q, want extracted slide title", prompt)
	}
	if strings.Contains(prompt, "Slide Content:") {
		t.Fatalf("prompt = %q, should not include raw slide content wrapper", prompt)
	}
	if !strings.Contains(prompt, "Never render internal instruction labels") {
		t.Fatalf("prompt = %q, want explicit label-hiding instruction", prompt)
	}
	if !strings.Contains(prompt, "Allowed Korean copy for the slide:") {
		t.Fatalf("prompt = %q, want display copy section", prompt)
	}
	if !strings.Contains(prompt, "Slidev built-in layouts") || !strings.Contains(prompt, "Marp gaia / uncover") {
		t.Fatalf("prompt = %q, want benchmark-based layout guidance", prompt)
	}
	if !strings.Contains(prompt, "Chosen layout archetype: ") {
		t.Fatalf("prompt = %q, want inferred slide archetype", prompt)
	}
	if !strings.Contains(prompt, "PPT 장면 문법") || strings.Contains(strings.ToLower(prompt), "playwright") {
		t.Fatalf("prompt = %q, want lightweight scene grammar without Playwright dependency", prompt)
	}
}

func TestBuildPPTSlideImagePromptAddsEvidenceBoardDirectionAndNumericFacts(t *testing.T) {
	prompt := buildPPTSlideImagePrompt(Slide{
		Style:   "Forensic Claim Board",
		Content: "슬라이드 2. 증빙 구조 검토\n// 서사 목표\n청구 패키지의 근거 연결을 먼저 읽게 만든다.\n// 핵심 내용\n대제목: 추가설치 비용 청구 패키지\n부제목: 총 12쪽 증빙 묶음\n포인트 1: 계약서 4쪽과 정산표 3쪽이 같은 비용 항목을 가리킨다\n각주: 계약서, 정산표 기준\n// 시각 요소\n도큐먼트 스택, 페이지 탭, 비교 패널\n// 레이아웃\n좌우 비교형 보드",
	}, 2, 6)

	if !strings.Contains(prompt, "premium editorial evidence board") {
		t.Fatalf("prompt = %q, want evidence-board art direction", prompt)
	}
	if !strings.Contains(prompt, "Numeric facts to preserve verbatim:") {
		t.Fatalf("prompt = %q, want numeric-preservation block", prompt)
	}
	if !strings.Contains(prompt, "총 12쪽 증빙 묶음") {
		t.Fatalf("prompt = %q, want important numeric subtitle preserved", prompt)
	}
	if !strings.Contains(prompt, "Source or footnote chips if space allows:") {
		t.Fatalf("prompt = %q, want footnote chip guidance", prompt)
	}
	if !strings.Contains(prompt, "Visible copy budget and hierarchy:") {
		t.Fatalf("prompt = %q, want copy-budget guidance", prompt)
	}
}

func TestBuildPPTSlideImagePromptAddsMilitaryBriefingDirection(t *testing.T) {
	prompt := buildPPTSlideImagePrompt(Slide{
		Style:   "대한민국 육군 참모총장 연혁 브리핑",
		Content: "슬라이드 1. 한국전쟁 군수(병참) 연혁 개선안\n// 서사 목표\n육군참모총장 연혁을 브리핑으로 정리한다.\n// 핵심 내용\n대제목: 한국전쟁 군수(병참) 연혁 개선안\n부제목: 전환점 중심으로 재구성한 브리핑용 구조\n// 시각 요소\n상징 배지, 연혁 패널, 권한 비교 보드\n// 레이아웃\n표지 포스터",
	}, 1, 7)

	if !strings.Contains(prompt, "premium strategic military briefing board") {
		t.Fatalf("prompt = %q, want military-briefing art direction", prompt)
	}
	if !strings.Contains(prompt, "embossed metal plaques") {
		t.Fatalf("prompt = %q, want premium panel guidance", prompt)
	}
	if !strings.Contains(prompt, "No photoreal faces, no portraits") {
		t.Fatalf("prompt = %q, want portrait restriction", prompt)
	}
}

func TestBuildPPTSlideImagePromptPrefersNotebookLMOverMilitaryBriefing(t *testing.T) {
	prompt := buildPPTSlideImagePrompt(Slide{
		Style:   "NotebookLM Editorial",
		Content: "슬라이드 1. 육군 참모총장 연혁 검토\n// 서사 목표\nNotebookLM처럼 연구 노트로 보이게 만든다.\n// 핵심 내용\n대제목: 육군 참모총장 연혁 검토\n부제목: 출처 칩과 문서 카드 중심의 요약\n// 시각 요소\n출처 칩, 문서 카드, 얇은 그리드\n// 레이아웃\n표지 포스터",
	}, 1, 4)

	if !strings.Contains(prompt, "NotebookLM-inspired art direction") {
		t.Fatalf("prompt = %q, want notebooklm art direction", prompt)
	}
	if strings.Contains(prompt, "premium strategic military briefing board") {
		t.Fatalf("prompt = %q, notebooklm style should suppress military briefing direction", prompt)
	}
}
