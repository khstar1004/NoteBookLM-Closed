package backend

import (
	"context"
	"testing"

	"github.com/tmc/langchaingo/schema"
)

func TestSimilaritySearchRanksHigherScoringDocsFirst(t *testing.T) {
	vs := &VectorStore{
		docs: []schema.Document{
			{
				PageContent: "alpha beta gamma",
				Metadata: map[string]interface{}{
					"notebook_id": "nb-1",
					"source":      "source-1",
				},
			},
			{
				PageContent: "alpha only",
				Metadata: map[string]interface{}{
					"notebook_id": "nb-1",
					"source":      "source-2",
				},
			},
			{
				PageContent: "completely unrelated",
				Metadata: map[string]interface{}{
					"notebook_id": "nb-1",
					"source":      "source-3",
				},
			},
		},
	}

	docs, err := vs.SimilaritySearch(context.Background(), "nb-1", "alpha beta", 2)
	if err != nil {
		t.Fatalf("SimilaritySearch returned error: %v", err)
	}

	if len(docs) != 2 {
		t.Fatalf("expected 2 docs, got %d", len(docs))
	}

	if docs[0].PageContent != "alpha beta gamma" {
		t.Fatalf("expected highest scoring doc first, got %q", docs[0].PageContent)
	}

	if docs[1].PageContent != "alpha only" {
		t.Fatalf("expected second best match next, got %q", docs[1].PageContent)
	}
}
