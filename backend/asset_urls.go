package backend

import (
	"encoding/json"
	"fmt"
	"net/url"
	"path/filepath"
	"strconv"
	"strings"
)

const (
	noteImageAssetKey        = "image"
	noteSlideAssetKeyPrefix  = "slide-"
	internalSourcePathKey    = "_storage_path"
	internalSourceUserKey    = "_storage_user_id"
	legacySourcePathKey      = "path"
	legacySourceUserKey      = "user_id"
	internalNoteAssetUserKey = "_asset_user_id"
)

func buildSourceFileURL(sourceID, fileName string) string {
	safeID := strings.TrimSpace(sourceID)
	safeFileName := assetFileName(fileName)
	if safeID == "" || safeFileName == "" {
		return ""
	}

	return fmt.Sprintf("/api/files/sources/%s/%s", url.PathEscape(safeID), url.PathEscape(safeFileName))
}

func buildNoteAssetURL(noteID, assetKey, assetPath string) string {
	safeNoteID := strings.TrimSpace(noteID)
	safeAssetKey := strings.TrimSpace(assetKey)
	safeFileName := assetFileName(assetPath)
	if safeNoteID == "" || safeAssetKey == "" || safeFileName == "" {
		return ""
	}

	return fmt.Sprintf("/api/files/notes/%s/%s/%s", url.PathEscape(safeNoteID), url.PathEscape(safeAssetKey), url.PathEscape(safeFileName))
}

func buildNoteSlideAssetKey(index int) string {
	return noteSlideAssetKeyPrefix + strconv.Itoa(index)
}

func assetFileName(value string) string {
	trimmed := strings.TrimSpace(value)
	if trimmed == "" {
		return ""
	}

	return filepath.Base(trimmed)
}

func normalizeSourceForClient(source *Source) {
	if source == nil {
		return
	}

	source.FileName = assetFileName(source.FileName)
	source.FileURL = buildSourceFileURL(source.ID, source.FileName)
	if strings.EqualFold(strings.TrimSpace(source.Status), "completed") {
		isPDF := strings.EqualFold(filepath.Ext(source.FileName), ".pdf") || strings.EqualFold(filepath.Ext(source.Name), ".pdf")
		if isPDF && strings.TrimSpace(source.Content) != "" && isUnreadableExtractedDocument(source.Content) {
			source.Status = "error"
			source.Progress = 0
			if strings.TrimSpace(source.ErrorMsg) == "" {
				source.ErrorMsg = "PDF 텍스트 추출이 깨져 내용을 읽을 수 없습니다. OCR된 PDF나 텍스트 자료로 다시 업로드하세요."
			}
		}
	}
	source.Metadata = sanitizeSourceMetadataForClient(source.Metadata)
}

func normalizeSourcesForClient(sources []Source) {
	for i := range sources {
		normalizeSourceForClient(&sources[i])
	}
}

func normalizeNoteForClient(note *Note) {
	if note == nil {
		return
	}

	note.Metadata = normalizeNoteMetadataForClient(note.ID, note.Metadata)
}

func normalizeNotesForClient(notes []Note) {
	for i := range notes {
		normalizeNoteForClient(&notes[i])
	}
}

func normalizeNoteMetadataForClient(noteID string, metadata map[string]interface{}) map[string]interface{} {
	if len(metadata) == 0 {
		return map[string]interface{}{}
	}

	cloned := cloneMetadata(metadata)
	delete(cloned, internalNoteAssetUserKey)

	if imageURL, ok := cloned["image_url"].(string); ok {
		if imageURL = buildNoteAssetURL(noteID, noteImageAssetKey, imageURL); imageURL != "" {
			cloned["image_url"] = imageURL
		} else {
			delete(cloned, "image_url")
		}
	}

	if slides, ok := cloned["slides"]; ok {
		cloned["slides"] = normalizeNoteSlideURLsForClient(noteID, slides)
	}

	return cloned
}

func normalizeNoteMetadataForStorage(metadata map[string]interface{}) map[string]interface{} {
	if len(metadata) == 0 {
		return map[string]interface{}{}
	}

	cloned := cloneMetadata(metadata)
	delete(cloned, internalNoteAssetUserKey)
	if imageURL, ok := cloned["image_url"].(string); ok {
		if fileName := assetFileName(imageURL); fileName != "" {
			cloned["image_url"] = fileName
		} else {
			delete(cloned, "image_url")
		}
	}

	if slides, ok := cloned["slides"]; ok {
		cloned["slides"] = normalizeNoteSlideFilesForStorage(slides)
	}

	return cloned
}

func sanitizeSourceMetadataForClient(metadata map[string]interface{}) map[string]interface{} {
	if len(metadata) == 0 {
		return map[string]interface{}{}
	}

	cloned := cloneMetadata(metadata)
	delete(cloned, internalSourcePathKey)
	delete(cloned, internalSourceUserKey)
	delete(cloned, legacySourcePathKey)
	delete(cloned, legacySourceUserKey)

	return cloned
}

func normalizeNoteSlideURLsForClient(noteID string, slides interface{}) []string {
	values := coerceNoteSlideFiles(slides)
	normalized := make([]string, len(values))
	for i, value := range values {
		if value == "" {
			continue
		}
		normalized[i] = buildNoteAssetURL(noteID, buildNoteSlideAssetKey(i), value)
	}

	return normalized
}

func normalizeNoteSlideFilesForStorage(slides interface{}) []string {
	values := coerceNoteSlideFiles(slides)
	normalized := make([]string, len(values))
	for i, value := range values {
		normalized[i] = assetFileName(value)
	}

	return normalized
}

func coerceNoteSlideFiles(slides interface{}) []string {
	switch typed := slides.(type) {
	case []string:
		return append([]string(nil), typed...)
	case []interface{}:
		values := make([]string, len(typed))
		for i, item := range typed {
			if text, ok := item.(string); ok {
				values[i] = text
			}
		}
		return values
	case string:
		trimmed := strings.TrimSpace(typed)
		if trimmed == "" {
			return []string{}
		}
		if strings.HasPrefix(trimmed, "[") {
			var parsed []string
			if err := json.Unmarshal([]byte(trimmed), &parsed); err == nil {
				return parsed
			}
		}
		return []string{trimmed}
	default:
		return []string{}
	}
}

func noteAssetFileName(note *Note, assetKey string) string {
	if note == nil {
		return ""
	}

	switch assetKey {
	case noteImageAssetKey:
		imageURL, _ := note.Metadata["image_url"].(string)
		return assetFileName(imageURL)
	default:
		if !strings.HasPrefix(assetKey, noteSlideAssetKeyPrefix) {
			return ""
		}
		indexText := strings.TrimPrefix(assetKey, noteSlideAssetKeyPrefix)
		index, err := strconv.Atoi(indexText)
		if err != nil || index < 0 {
			return ""
		}

		slides := coerceNoteSlideFiles(note.Metadata["slides"])
		if index >= len(slides) {
			return ""
		}

		return assetFileName(slides[index])
	}
}

func sourceStorageUserID(source *Source, notebook *Notebook) string {
	if notebook != nil && strings.TrimSpace(notebook.UserID) != "" {
		return strings.TrimSpace(notebook.UserID)
	}
	if source == nil || len(source.Metadata) == 0 {
		return ""
	}
	if userID, ok := source.Metadata[internalSourceUserKey].(string); ok && strings.TrimSpace(userID) != "" {
		return strings.TrimSpace(userID)
	}
	if userID, ok := source.Metadata[legacySourceUserKey].(string); ok && strings.TrimSpace(userID) != "" {
		return strings.TrimSpace(userID)
	}

	return ""
}

func noteAssetStorageUserID(note *Note, notebook *Notebook) string {
	if notebook != nil && strings.TrimSpace(notebook.UserID) != "" {
		return strings.TrimSpace(notebook.UserID)
	}
	if note == nil || len(note.Metadata) == 0 {
		return ""
	}
	if userID, ok := note.Metadata[internalNoteAssetUserKey].(string); ok && strings.TrimSpace(userID) != "" {
		return strings.TrimSpace(userID)
	}

	return ""
}
