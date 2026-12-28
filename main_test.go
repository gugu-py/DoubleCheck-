package main

import (
	"errors"
	"io/fs"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func testServer(t *testing.T) *server {
	t.Helper()
	r, err := os.OpenRoot(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { r.Close() })
	return &server{origin: "http://127.0.0.1:6000", prefix: "/p/secret/", workspace: &workspace{Root: r}}
}
func put(t *testing.T, w *workspace, file, text string) {
	t.Helper()
	if err := w.WriteFile(file, []byte(text), 0600); err != nil {
		t.Fatal(err)
	}
}
func TestOriginAndPreviewIsolation(t *testing.T) {
	s := testServer(t)
	handler := s.handler()
	for _, tc := range []struct {
		method, path, origin string
		status               int
	}{
		{"GET", "data", "", 200}, {"POST", "annotations", "https://untrusted.example", 403}, {"POST", "import", "", 403}, {"GET", "wrong/data", "", 404}, {"GET", "file/secret", "", 404},
	} {
		r := httptest.NewRequest(tc.method, s.url()+tc.path, nil)
		r.Header.Set("Origin", tc.origin)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Errorf("%s %s: %d", tc.method, tc.path, w.Code)
		}
	}
	r := httptest.NewRequest("GET", s.url()+"files", nil)
	r.Host = "example.org"
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	if w.Code != 403 {
		t.Fatal("unexpected host accepted")
	}
	s.workspace = nil
	s.prefix = "/d/preview/"
	s.filename = "report.md"
	s.markdown = []byte("# Report")
	handler = s.handler()
	for _, tc := range []struct {
		path   string
		status int
	}{{"data", 200}, {"files", 404}} {
		r := httptest.NewRequest("GET", s.url()+tc.path, nil)
		w := httptest.NewRecorder()
		handler.ServeHTTP(w, r)
		if w.Code != tc.status {
			t.Errorf("CLI %s: %d", tc.path, w.Code)
		}
	}
}
func TestProjectLockAndAtomicity(t *testing.T) {
	w := testServer(t).workspace
	put(t, w, "a.md", "example")
	claim := Changes{Annotations: []Edit{{Location: Location{File: "a.md", Role: "deliverable", Anchor: Anchor{Kind: "text", Quote: "example"}}}}}
	other, err := os.OpenRoot(w.Name())
	if err != nil {
		t.Fatal(err)
	}
	defer other.Close()
	second := &workspace{Root: other}
	aborted := errors.New("cancel")
	_, err = w.update(0, func(*Project) error {
		if _, _, err := second.write(claim, "ai"); !errors.Is(err, errBusy) {
			t.Fatalf("writer not excluded: %v", err)
		}
		return aborted
	}, func() error {
		if _, _, err := second.write(claim, "ai"); !errors.Is(err, errBusy) {
			t.Fatalf("lock released before rollback: %v", err)
		}
		return nil
	})
	if !errors.Is(err, aborted) {
		t.Fatal(err)
	}
	if _, err := w.Stat(projectFile); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("partial transaction")
	}
	_, ids, err := second.write(claim, "ai")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err = w.write(claim, "ai"); !errors.Is(err, errConflict) {
		t.Fatalf("stale writer not rejected: %v", err)
	}
	claim.Revision = 1
	claim.Delete = ids
	claim.Annotations[0].File = "missing.md"
	if _, _, err = w.write(claim, "ai"); err == nil {
		t.Fatal("missing file accepted")
	}
	p, err := w.load()
	if err != nil || p.Revision != 1 || len(p.Annotations) != 1 || p.Annotations[0].ID != ids[0] {
		t.Fatal("failed batch partially committed", err)
	}
	for _, data := range []string{`{"schemaVersion":9}`, `{"schemaVersion":1,"revision":1,"other":false}`, `{`} {
		put(t, w, projectFile, data)
		if _, _, err = w.write(claim, "ai"); err == nil {
			t.Fatal("invalid project replaced")
		}
		if got, _ := w.ReadFile(projectFile); string(got) != data {
			t.Fatal("project damaged")
		}
	}
}
func TestSourceImportAndContainment(t *testing.T) {
	w := testServer(t).workspace
	put(t, w, "source.md", "same")
	p, _, err := w.importSource(0, "source.md", nil)
	if err != nil {
		t.Fatal(err)
	}
	_, file, err := w.importSource(p.Revision, "external.md", []byte("same"))
	if err != nil || file != "source.md" {
		t.Fatalf("duplicate %s %v", file, err)
	}
	if _, err = w.Stat("external.md"); !errors.Is(err, fs.ErrNotExist) {
		t.Fatal("duplicated content")
	}
	if _, _, err = w.importSource(2, "source.md", []byte("other")); !errors.Is(err, fs.ErrExist) {
		t.Fatalf("name collision: %v", err)
	}
	if b, _ := w.ReadFile("source.md"); string(b) != "same" {
		t.Fatal("original overwritten")
	}
	if _, _, err = w.importSource(2, "copy.md", []byte("new")); err != nil {
		t.Fatal(err)
	}
	for _, bad := range []string{"../a.md", "/a.md", "a/b.md", `..\a.md`, "c:a.md", ".dcheck", "bad.pdf", "bad.docx", "bad.xlsx"} {
		if _, _, err = w.importSource(3, bad, []byte("x")); err == nil {
			t.Errorf("accepted %q", bad)
		}
	}
	outside := filepath.Join(t.TempDir(), "outside.md")
	if err := os.WriteFile(outside, []byte("secret"), 0600); err != nil {
		t.Fatal(err)
	}
	if err = w.Symlink(outside, "link.md"); err == nil {
		if _, err = w.fingerprint("link.md"); err == nil {
			t.Fatal("escaped workspace")
		}
	}
}
func TestIdentityAndVersions(t *testing.T) {
	s := testServer(t)
	w := s.workspace
	put(t, w, "report.md", "one")
	change := Changes{Annotations: []Edit{{Location: Location{File: "report.md", Role: "deliverable", Anchor: Anchor{Kind: "text", Quote: "one"}}}}}
	p, _, err := w.write(change, "ai")
	if err != nil {
		t.Fatal(err)
	}
	original := p.Documents[0].Hash
	if err = w.Rename("report.md", "moved.md"); err != nil {
		t.Fatal(err)
	}
	a, err := s.read(Filter{File: "moved.md"})
	if err != nil || len(a.Annotations) != 1 || a.Annotations[0].File != "moved.md" {
		t.Fatal("rename", err)
	}
	put(t, w, "copy.md", "one")
	a, _ = s.read(Filter{File: "copy.md"})
	if len(a.Annotations) != 1 {
		t.Fatal("copy")
	}
	if err = w.Remove("copy.md"); err != nil {
		t.Fatal(err)
	}
	if err = w.Remove("moved.md"); err != nil {
		t.Fatal(err)
	}
	for _, status := range []string{"missing", "changed", "ok"} {
		if status == "changed" {
			put(t, w, "report.md", "two")
		}
		if status == "ok" {
			put(t, w, "report.md", "one")
		}
		p, _ = w.load()
		w.resolve(p)
		if p.Documents[0].Status != status || p.Annotations[0].Hash != original {
			t.Fatal(status)
		}
		if status == "changed" {
			req := httptest.NewRequest("GET", s.url()+"file/"+original, nil)
			res := httptest.NewRecorder()
			s.handler().ServeHTTP(res, req)
			if res.Code != 404 {
				t.Fatal("served changed bytes under old hash")
			}
			change.Revision = 1
			change.Annotations[0].Hash = original
			if _, _, err = w.write(change, "ai"); !errors.Is(err, errConflict) {
				t.Fatal("stale fingerprint")
			}
		}
	}
}
func TestAnchorValidation(t *testing.T) {
	for _, tc := range []struct {
		file  string
		a     Anchor
		valid bool
	}{
		{"a.md", Anchor{Kind: "text", End: 2}, true}, {"a.docx", Anchor{Kind: "text", Quote: "核实"}, true}, {"a.md", Anchor{Kind: "text", End: -1}, false},
		{"a.pdf", Anchor{Kind: "pdf", Page: 1, Boxes: [][]float64{{0, .1, .3, .9}}}, true}, {"a.png", Anchor{Kind: "image", Boxes: [][]float64{{.9, 0, .5, 1}}}, false}, {"a.pdf", Anchor{Kind: "pdf", Boxes: [][]float64{{0, 0, 1, 1}}}, false},
		{"a.xlsx", Anchor{Kind: "cells", Sheet: "表1", Range: "B2:XFD1048576"}, true}, {"a.xlsx", Anchor{Kind: "cells", Sheet: "表1", Range: "B2:A1"}, false}, {"a.xlsx", Anchor{Kind: "cells", Sheet: "表1", Range: "XFE1"}, false},
	} {
		if tc.a.valid(tc.file) != tc.valid {
			t.Errorf("%s %+v", tc.file, tc.a)
		}
	}
	if err := decodeJSON(strings.NewReader(`{"revision":0,"annotations":[{"author":"human"}]}`), &Changes{}); err == nil {
		t.Error("spoofed author")
	}
}
