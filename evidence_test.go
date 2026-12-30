package main

import (
	"context"
	"encoding/json"
	"errors"
	"os"
	"strings"
	"testing"
)

func TestEvidenceLedgerSafety(t *testing.T) {
	w := testServer(t).workspace
	const file = ".dc/tmp/task/facts.json"
	if err := w.MkdirAll(".dc/tmp/task", 0700); err != nil {
		t.Fatal(err)
	}
	put(t, w, "a.md", "🚕 **报告**")
	put(t, w, "b.md", "原件")
	const fact = `{"key":"01","quote":"报告","source":{"file":"b.md","quote":"原件"}}`
	const good = `{"deliverable":"a.md","facts":[` + fact + `]}`
	for _, bad := range []string{`null`, good + `{}`, strings.Replace(good, fact, fact+","+fact, 1), strings.Replace(good, "b.md", "../b.md", 1), strings.Replace(good, `"key"`, `"author"`, 1)} {
		put(t, w, file, bad)
		if _, err := w.resolveEvidence(t.Context(), file); err == nil {
			t.Fatal("accepted invalid ledger", bad)
		}
	}
	put(t, w, file, good)
	for _, bad := range []string{"facts.json", ".dc/tmp/facts.json", ".dc/tmp/task/../task/facts.json"} {
		if _, err := w.resolveEvidence(t.Context(), bad); err == nil {
			t.Fatal("accepted bad path", bad)
		}
	}
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := w.resolveEvidence(ctx, file); !errors.Is(err, context.Canceled) {
		t.Fatal(err)
	}
	res, err := w.resolveEvidence(t.Context(), file)
	if err != nil || res.Resolved != 1 || res.IssuesFile != "" {
		t.Fatal(res, err)
	}
	put(t, w, "b.md", "另一版原件")
	if _, _, err := w.submit(WriteRequest{BatchFile: &res.BatchFile}); !errors.Is(err, errConflict) {
		t.Fatalf("unprotected stale source: %v", err)
	}
	if _, err := w.Stat(projectFile); !errors.Is(err, os.ErrNotExist) {
		t.Fatal("resolution or rejected write created project")
	}
	// A failed rerun must not return or overwrite an older successful batch.
	put(t, w, file, strings.Replace(good, `"file":"b.md"`, `"file":"b.md","hash":"sha256:old"`, 1))
	bad, err := w.resolveEvidence(t.Context(), file)
	if err != nil || bad.BatchFile != "" || bad.Unresolved != 1 {
		t.Fatal(bad, err)
	}
	var issues []issue
	if err := w.readJSON(bad.IssuesFile, &issues); err != nil || len(issues) != 1 || issues[0].Reason != "stale" || issues[0].Role != "source" {
		t.Fatal(issues, err)
	}
	put(t, w, "b.md", "原件")
	if _, _, err := w.submit(WriteRequest{BatchFile: &res.BatchFile}); err != nil {
		t.Fatal(err)
	}
}

func TestEvidenceFileLimitsAndIsolation(t *testing.T) {
	w := testServer(t).workspace
	f, err := w.Create("large.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := f.Truncate(maxProject + 1); err != nil {
		t.Fatal(err)
	}
	f.Close()
	var b batch
	if err := w.readJSON("large.json", &b); err == nil {
		t.Fatal("oversized batch accepted")
	}
	if err := w.Mkdir(".private", 0700); err != nil {
		t.Fatal(err)
	}
	put(t, w, ".private/memo.md", "private")
	if _, err := w.inspectEvidence(InspectRequest{File: ".private/memo.md"}); err == nil {
		t.Fatal("hidden file exposed")
	}
	if err := w.Symlink(".private", "alias"); err == nil {
		if _, err := w.inspectEvidence(InspectRequest{File: "alias/memo.md"}); err == nil {
			t.Fatal("followed directory symlink")
		}
	}
	if err := decodeJSON(strings.NewReader(`{"revision":1,"batch_file":"a.json"}`), &Changes{}); err == nil {
		t.Fatal("HTTP accepted MCP-only batch_file")
	}
	put(t, w, "spoof.json", `{"annotations":[{"file":"a.md","author":"human"}]}`)
	if err := w.readJSON("spoof.json", &b); err == nil {
		t.Fatal("accepted spoofed author")
	}
}

func TestEvidenceIssueSummary(t *testing.T) {
	w := testServer(t).workspace
	if err := w.MkdirAll(".dc/tmp/job", 0700); err != nil {
		t.Fatal(err)
	}
	put(t, w, "a.md", "重复重复")
	var facts []map[string]any
	for _, k := range "abcdefghijklmn" {
		facts = append(facts, map[string]any{"key": string(k), "quote": "重复", "source": map[string]string{"file": "absent.md", "quote": "missing"}})
	}
	data, _ := json.Marshal(map[string]any{"deliverable": "a.md", "facts": facts})
	const file = ".dc/tmp/job/in.json"
	put(t, w, file, string(data))
	res, err := w.resolveEvidence(t.Context(), file)
	if err != nil || res.Unresolved != 14 || len(res.Issues) != 12 || res.BatchFile != "" {
		t.Fatal(res, err)
	}
	var all []issue
	if err := w.readJSON(res.IssuesFile, &all); err != nil || len(all) != 28 || all[0].Reason != "ambiguous" || all[1].Reason != "unreadable-file" || all[27].Key != "n" {
		t.Fatal(all, err)
	}
}
