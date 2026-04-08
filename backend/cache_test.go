package backend

import (
	"context"
	"testing"
	"time"
)

func createTestNotebookAndSource(t *testing.T, store *Store) (*Notebook, *Source) {
	t.Helper()

	ctx := context.Background()
	user, err := store.EnsureLocalUser(ctx, "user-1", "password", "User One")
	if err != nil {
		t.Fatalf("EnsureLocalUser() error = %v", err)
	}

	notebook, err := store.CreateNotebook(ctx, user.ID, "Notebook", "", nil)
	if err != nil {
		t.Fatalf("CreateNotebook() error = %v", err)
	}

	source := &Source{
		NotebookID: notebook.ID,
		Name:       "sample.pdf",
		Type:       "file",
		Status:     "pending",
		Progress:   0,
	}
	if err := store.CreateSource(ctx, source); err != nil {
		t.Fatalf("CreateSource() error = %v", err)
	}

	return notebook, source
}

func TestCachedStoreUpdateSourceStatusInvalidatesSourcesListCache(t *testing.T) {
	store := newTestStore(t)
	cached := NewCachedStore(store, time.Hour)
	ctx := context.Background()

	notebook, source := createTestNotebookAndSource(t, store)

	sources, err := cached.ListSources(ctx, notebook.ID)
	if err != nil {
		t.Fatalf("ListSources() error = %v", err)
	}
	if len(sources) != 1 || sources[0].Status != "pending" {
		t.Fatalf("ListSources() = %#v, want one pending source", sources)
	}

	if err := cached.UpdateSourceStatus(ctx, source.ID, "processing", 40, ""); err != nil {
		t.Fatalf("UpdateSourceStatus() error = %v", err)
	}

	sources, err = cached.ListSources(ctx, notebook.ID)
	if err != nil {
		t.Fatalf("ListSources() after update error = %v", err)
	}
	if len(sources) != 1 || sources[0].Status != "processing" || sources[0].Progress != 40 {
		t.Fatalf("ListSources() after update = %#v, want processing status", sources)
	}
}

func TestCachedStoreUpdateSourceContentInvalidatesSourcesListCache(t *testing.T) {
	store := newTestStore(t)
	cached := NewCachedStore(store, time.Hour)
	ctx := context.Background()

	notebook, source := createTestNotebookAndSource(t, store)

	if _, err := cached.ListSources(ctx, notebook.ID); err != nil {
		t.Fatalf("ListSources() error = %v", err)
	}

	if err := cached.UpdateSourceContent(ctx, source.ID, "converted text", 7); err != nil {
		t.Fatalf("UpdateSourceContent() error = %v", err)
	}

	sources, err := cached.ListSources(ctx, notebook.ID)
	if err != nil {
		t.Fatalf("ListSources() after content update error = %v", err)
	}
	if len(sources) != 1 {
		t.Fatalf("ListSources() after content update len = %d, want 1", len(sources))
	}
	if sources[0].Status != "completed" || sources[0].ChunkCount != 7 || sources[0].Content != "converted text" {
		t.Fatalf("ListSources() after content update = %#v, want completed source with chunk count/content", sources)
	}
}
