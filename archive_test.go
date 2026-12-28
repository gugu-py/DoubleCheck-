package main

import (
	"bytes"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testSession(t *testing.T, dir, id string) *server {
	t.Helper()
	a, err := openArchive(dir, id)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { a.Close() })
	return &server{store: a, origin: "http://127.0.0.1:8080", docs: map[string]*document{}}
}

func TestSessionArchive(t *testing.T) {
	dir := t.TempDir()
	a := testSession(t, dir, "sameprefix-A")
	b := testSession(t, dir, "sameprefix-B")
	files := t.TempDir()
	data := []byte("%PDF-1.4\nexample")
	if err := os.WriteFile(filepath.Join(files, "doc.pdf"), data, 0600); err != nil {
		t.Fatal(err)
	}
	root, err := os.OpenRoot(files)
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	a.root = root
	published, err := a.publish(Input{Markdown: "# Test A", Prompt: "prompt", Sources: []Source{{ID: "doc", Path: "doc.pdf"}}})
	if err != nil {
		t.Fatal(err)
	}
	if _, err = b.publish(Input{Markdown: "# Test B"}); err != nil {
		t.Fatal(err)
	}
	req := httptest.NewRequest("POST", published.URL+"feedback", strings.NewReader(`{"text":"feedback", "quotes":["doc#1@0,0,10,10"]}`))
	req.Header.Set("Origin", a.origin)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	a.handler().ServeHTTP(rec, req)
	if rec.Code != 204 {
		t.Fatal(rec.Code)
	}
	if b.lookup(published.ID) != nil {
		t.Fatal("cross-session read")
	}
	if _, err = b.store.feedback(published.ID); err == nil {
		t.Fatal("cross-session feedback")
	}
	list, err := b.store.list(b.origin)
	if err != nil || len(list) != 1 || list[0].Title != "Test B" {
		t.Fatal(list, err)
	}
	if err = os.Remove(filepath.Join(files, "doc.pdf")); err != nil {
		t.Fatal(err)
	}
	for range 9 {
		if _, err = a.publish(Input{Markdown: "new"}); err != nil {
			t.Fatal(err)
		}
	}
	if a.lookup(published.ID) == nil {
		t.Fatal("cache eviction lost document")
	}
	restored := testSession(t, dir, "sameprefix-A")
	restored.origin = "http://127.0.0.1:8000"
	doc := restored.lookup(published.ID)
	if doc == nil || doc.input.Markdown != "# Test A" || doc.input.Prompt != "prompt" || !bytes.Equal(data, doc.files["doc"]) || doc.names["doc"] != "doc.pdf" {
		t.Fatal("snapshot not restored")
	}
	replies, err := restored.messages(published.ID, doc)
	if err != nil || len(replies) != 1 || replies[0].Text != "feedback" || len(replies[0].Quotes) != 1 {
		t.Fatal(replies, err)
	}
	list, err = restored.store.list(restored.origin)
	if err != nil || len(list) != 10 {
		t.Fatal(list, err)
	}
	for _, item := range list {
		if !strings.HasPrefix(item.URL, restored.origin+"/d/") {
			t.Fatal("wrong origin")
		}
	}
}
func TestSessionBoundaries(t *testing.T) {
	dir := t.TempDir()
	for _, id := range []string{"", ".", "..", "../other", "a/b", "a\\b"} {
		if a, err := openArchive(dir, id); err == nil {
			a.Close()
			t.Errorf("invalid directory allowed: %s", id)
		}
	}
	t.Setenv("PI_SESSION_ID", "pi-one")
	t.Setenv("DOUBLECHECK_SESSION_ID", "")
	if defaultSession() != "pi-one" {
		t.Fatal("missing host id")
	}
	t.Setenv("DOUBLECHECK_SESSION_ID", "override")
	if defaultSession() != "override" {
		t.Fatal("missing override")
	}
}
