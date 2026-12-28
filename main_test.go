package main

import (
	"net/http/httptest"
	"strings"
	"testing"
)

func TestReader(t *testing.T) {
	s := server{origin: "http://127.0.0.1:6000", docs: map[string]*document{}}
	link, err := s.publish(Input{Markdown: "# Hello"})
	if err != nil {
		t.Fatal(err)
	}
	handler := s.handler()
	for _, tc := range []struct {
		path, method, origin string
		want                 int
	}{
		{"", "GET", "", 200}, {"data", "GET", "", 200}, {"feedback", "POST", "https://example.org", 405}, {"feedback", "POST", s.origin, 204},
	} {
		req := httptest.NewRequest(tc.method, link.URL+tc.path, strings.NewReader(`{"text":"hello"}`))
		req.Header.Set("Origin", tc.origin)
		req.Header.Set("Content-Type", "application/json")
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)
		if rec.Code != tc.want {
			t.Errorf("%s %s: %d", tc.method, tc.path, rec.Code)
		}
	}
	if len(s.docs[link.ID].messages) != 1 {
		t.Fatal("incorrect feedback count")
	}
	for range 8 {
		if _, err := s.publish(Input{Markdown: "new"}); err != nil {
			t.Fatal(err)
		}
	}
	if s.docs[link.ID] != nil {
		t.Fatal("expected oldest document to expire")
	}
}
func TestOptionalAttachments(t *testing.T) {
	s := server{docs: map[string]*document{}}
	in := Input{Markdown: "[source](#report)", Sources: []Source{{ID: "report", Path: "annual.pdf"}}}
	if _, err := s.publish(in); err == nil {
		t.Fatal("attachment accepted without -root")
	}
}
