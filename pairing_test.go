package main

import (
	"archive/zip"
	"bytes"
	"net/http/httptest"
	"testing"
)

// These are minimal inputs for the transport/type checks, not render fixtures.
// Reader tests exercise the format libraries separately.
func TestPairings(t *testing.T) {
	s := testServer(t)
	office := func(part string) []byte {
		var out bytes.Buffer
		z := zip.NewWriter(&out)
		if _, err := z.Create(part); err != nil {
			t.Fatal(err)
		}
		if err := z.Close(); err != nil {
			t.Fatal(err)
		}
		return out.Bytes()
	}
	box := [][]float64{{.1, .2, .5, .3}}
	samples := []struct {
		file   string
		data   []byte
		anchor Anchor
	}{
		{"note.md", []byte("note"), Anchor{Kind: "text", Quote: "note"}},
		{"text.pdf", []byte("%PDF-1.4\n%text"), Anchor{Kind: "pdf", Page: 1, Boxes: box, Quote: "text"}},
		{"area.pdf", []byte("%PDF-1.4\n%area"), Anchor{Kind: "pdf", Page: 2, Boxes: box}},
		{"image.jpg", []byte{0xff, 0xd8, 0xff, 0xd9}, Anchor{Kind: "image", Boxes: box}},
		{"word.docx", office("word/document.xml"), Anchor{Kind: "text", End: 1}},
		{"book.xlsx", office("xl/workbook.xml"), Anchor{Kind: "cells", Sheet: "Sheet1", Range: "B9:I11"}},
	}
	var batch Changes
	for _, left := range samples {
		if err := s.workspace.WriteFile(left.file, left.data, 0600); err != nil {
			t.Fatal(err)
		}
		for _, right := range samples {
			batch.Annotations = append(batch.Annotations, Edit{
				Location:  Location{File: left.file, Role: "deliverable", Anchor: left.anchor},
				Reference: &Location{File: right.file, Role: "source", Anchor: right.anchor},
			})
		}
	}
	p, _, err := s.workspace.write(batch, "ai")
	if err != nil {
		t.Fatal(err)
	}
	if len(p.Documents) != 12 || len(p.Annotations) != 36 {
		t.Fatal("file role or pairing lost")
	}
	handler := s.handler()
	for _, item := range samples {
		q, err := s.read(Filter{File: item.file, Author: "ai"})
		if err != nil || len(q.Annotations) != 11 {
			t.Fatal("filtered pair count", len(q.Annotations), err)
		}
		hash, err := s.workspace.fingerprint(item.file)
		if err != nil {
			t.Fatal(err)
		}
		req := httptest.NewRequest("GET", s.url()+"file/"+hash, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != 200 || !bytes.Equal(rec.Body.Bytes(), item.data) {
			t.Fatal("wrong file bytes", item.file)
		}
	}
}
