package main

import (
	"bytes"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

// Protocol matrix, not a visual verdict: the same bytes may legitimately
// occupy both panes. Exercise every pair, including distinct scanned PDFs.
func TestPairings(t *testing.T) {
	s := testServer(t)
	regions := [][]float64{{.1, .2, .5, .3}}
	samples := []struct {
		pattern string
		anchor  Anchor
	}{
		{"*.md", Anchor{Kind: "text", Quote: "代客泊车"}},
		{"hotel*.pdf", Anchor{Kind: "pdf", Page: 1, Boxes: regions}},
		{"transport*.pdf", Anchor{Kind: "pdf", Page: 2, Boxes: regions}},
		{"*.jpg", Anchor{Kind: "image", Boxes: regions}},
		{"*.docx", Anchor{Kind: "text", Quote: "30 calendar days"}},
		{"*.xlsx", Anchor{Kind: "cells", Sheet: "Claims Ledger", Range: "B9:I11"}},
	}
	var locs []Location
	originals := map[string][]byte{}
	for _, item := range samples {
		files, err := filepath.Glob(filepath.Join("experiment", "src", "samples", item.pattern))
		if err != nil || len(files) != 1 {
			t.Fatal(item.pattern, err)
		}
		data, err := os.ReadFile(files[0])
		if err != nil {
			t.Fatal(err)
		}
		file := filepath.Base(files[0])
		originals[file] = data
		if err = s.workspace.WriteFile(file, data, 0600); err != nil {
			t.Fatal(err)
		}
		locs = append(locs, Location{File: file, Role: "deliverable", Anchor: item.anchor})
	}
	var batch Changes
	for _, left := range locs {
		for _, right := range locs {
			right.Role = "source"
			batch.Annotations = append(batch.Annotations, Edit{Location: left, Reference: &right})
		}
	}
	p, _, err := s.workspace.write(batch, "ai")
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Documents) != 12 {
		t.Fatal("file role lost")
	}
	handler := s.handler()
	for _, d := range p.Documents {
		q, err := s.read(Filter{File: d.File, Author: "ai"})
		if err != nil || len(q.Annotations) != 11 {
			t.Fatal("filtered pair count", len(q.Annotations), err)
		}
		req := httptest.NewRequest("GET", s.url()+"file/"+d.Hash, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != 200 || !bytes.Equal(rec.Body.Bytes(), originals[d.File]) {
			t.Fatal("wrong file bytes", d.File)
		}
	}
}
