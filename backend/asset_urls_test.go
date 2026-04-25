package backend

import "testing"

func TestNormalizeSourceForClientMarksLegacyUnreadablePDFAsError(t *testing.T) {
	source := &Source{
		ID:       "src-1",
		Name:     "mil1.pdf",
		FileName: "mil1_legacy.pdf",
		Status:   "completed",
		Progress: 100,
		Content:  "(cid:1234) (cid:5678) (cid:9012) (cid:3456) (cid:7890) (cid:1111) (cid:2222) (cid:3333) (cid:4444) (cid:5555) (cid:6666) (cid:7777) (cid:8888) (cid:9999) (cid:1357) (cid:2468) (cid:3141) (cid:2718) (cid:1618) (cid:4242)",
	}

	normalizeSourceForClient(source)

	if source.Status != "error" {
		t.Fatalf("normalizeSourceForClient() status = %q, want error", source.Status)
	}
	if source.Progress != 0 {
		t.Fatalf("normalizeSourceForClient() progress = %d, want 0", source.Progress)
	}
	if source.ErrorMsg == "" {
		t.Fatal("normalizeSourceForClient() error message = empty, want guidance")
	}
}
