package main

import (
	"bytes"
	"encoding/json"
	"net/http/httptest"
	"os"
	"testing"
)

func TestPollingAfterRename(t *testing.T) {
	s := testServer(t)
	w := s.workspace
	put(t, w, "old.md", "original")
	if _, _, err := w.importSource(0, "old.md", nil); err != nil {
		t.Fatal(err)
	}
	handler := s.handler()
	type state struct {
		Project
		Stamp string `json:"stamp"`
	}
	get := func(path string) state {
		t.Helper()
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, httptest.NewRequest("GET", s.url()+path, nil))
		var out state
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	before := get("data")
	if err := w.Rename("old.md", "new.md"); err != nil {
		t.Fatal(err)
	}
	if get("revision").Stamp == before.Stamp {
		t.Fatal("missed rename")
	}
	moved := get("data")
	if moved.Documents[0].File != "new.md" || moved.Documents[0].Status != "ok" || get("revision").Stamp != moved.Stamp {
		t.Fatal("unstable rename", moved)
	}
	put(t, w, "new.md", "changed after rename")
	if get("revision").Stamp == moved.Stamp {
		t.Fatal("missed edit at resolved path")
	}
	changed := get("data")
	if changed.Documents[0].Status != "changed" || changed.Documents[0].Hash != before.Documents[0].Hash {
		t.Fatal("wrong version", changed)
	}
	put(t, w, "new.md", "original")
	if get("revision").Stamp == changed.Stamp || get("data").Documents[0].Status != "ok" {
		t.Fatal("missed restore")
	}
	raw, err := w.load()
	if err != nil || raw.Revision != 1 || raw.Documents[0].File != "old.md" {
		t.Fatal("read changed stored project")
	}
	after := get("data")
	_, ids, err := w.write(Changes{Revision: after.Revision, Annotations: []Edit{{
		Location: Location{File: "new.md", Role: "source", Hash: before.Documents[0].Hash, Anchor: Anchor{Kind: "text", Quote: "original"}},
		Comment:  "renamed file still accepts human notes",
	}}}, "human")
	if err != nil || len(ids) != 1 || get("data").Annotations[0].File != "new.md" {
		t.Fatal("human save after rename", err, ids)
	}
}

func TestHumanSavePersistsRenameAcrossRestart(t *testing.T) {
	s := testServer(t)
	w := s.workspace
	put(t, w, "report.md", "report")
	put(t, w, "old.md", "original")
	put(t, w, "copy.md", "original")
	point := func(file, role, quote string) Location {
		hash, err := w.fingerprint(file)
		if err != nil {
			t.Fatal(err)
		}
		return Location{File: file, Role: role, Hash: hash, Anchor: Anchor{Kind: "text", Quote: quote}}
	}
	left := point("report.md", "deliverable", "report")
	old := point("old.md", "source", "original")
	copy := point("copy.md", "source", "original")
	if _, _, err := w.write(Changes{Annotations: []Edit{{Location: left, Reference: &old}, {Location: copy}}}, "ai"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := w.write(Changes{Revision: 1, Annotations: []Edit{{Location: old}, {Location: left, Reference: &old}}}, "human"); err != nil {
		t.Fatal(err)
	}
	if err := w.Rename("old.md", "new.md"); err != nil {
		t.Fatal(err)
	}
	moved := point("new.md", "source", "original")
	if _, _, err := w.write(Changes{Revision: 2, Annotations: []Edit{{Location: left, Reference: &moved}}}, "human"); err != nil {
		t.Fatal(err)
	}
	put(t, w, "new.md", "revised bytes")
	put(t, w, "copy.md", "different copy")
	root, err := os.OpenRoot(w.Name())
	if err != nil {
		t.Fatal(err)
	}
	defer root.Close()
	s.workspace = &workspace{Root: root}
	p, err := s.workspace.load()
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Documents) != 3 || p.Documents[1].File != "new.md" || p.Documents[2].File != "copy.md" || p.Annotations[0].Reference.File != "new.md" {
		t.Fatalf("wrong persisted paths: %+v", p)
	}
	result, err := s.read(Filter{File: "new.md", Author: "human"})
	if err != nil || len(result.Annotations) != 3 {
		t.Fatal("lost historical feedback", result, err)
	}
	stamp := s.stamp(p.Documents)
	s.workspace.resolve(p)
	if p.Documents[1].Status != "changed" || p.Documents[1].Hash != old.Hash {
		t.Fatal("lost version", p.Documents)
	}
	put(t, w, "new.md", "original")
	if stamp == s.stamp(p.Documents) {
		t.Fatal("restoration not polled after restart")
	}
}

func TestSingleFileAnnotations(t *testing.T) {
	s := &server{origin: "http://127.0.0.1:6000", prefix: "/p/secret/", filename: "note.md", markdown: []byte("Hello")}
	h := s.handler()
	call := func(path string, change *Changes, want int) []byte {
		t.Helper()
		method := "GET"
		if change != nil {
			method = "POST"
		}
		data, _ := json.Marshal(change)
		r := httptest.NewRequest(method, s.url()+path, bytes.NewReader(data))
		r.Header.Set("Origin", s.origin)
		r.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		h.ServeHTTP(rec, r)
		if rec.Code != want {
			t.Fatalf("%s: %d %s", path, rec.Code, rec.Body.String())
		}
		return rec.Body.Bytes()
	}
	var state struct {
		Project
		Single bool `json:"single"`
	}
	if err := json.Unmarshal(call("data", nil, 200), &state); err != nil || !state.Single {
		t.Fatal(err)
	}
	doc := state.Documents[0]
	if !bytes.Equal(call("file/"+doc.Hash, nil, 200), s.markdown) {
		t.Fatal("wrong bytes")
	}
	note := Edit{Location: Location{File: doc.File, Role: doc.Role, Hash: doc.Hash, Anchor: Anchor{Kind: "text", Quote: "Hello"}}}
	c := Changes{Annotations: []Edit{note}}
	call("annotations", &c, 200)
	call("annotations", &c, 409)
	c.Revision = 1
	c.Annotations[0].File = "other.md"
	call("annotations", &c, 400)
	if err := json.Unmarshal(call("data", nil, 200), &state); err != nil || len(state.Annotations) != 1 || state.Annotations[0].Author != "human" {
		t.Fatal("invalid state", err)
	}
	call("files", nil, 404)
	call("import", &c, 404)
}
