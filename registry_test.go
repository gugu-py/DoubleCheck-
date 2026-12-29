package main

import (
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"sync"
	"testing"
)

func TestConcurrentWorkspaceRegistration(t *testing.T) {
	dir := t.TempDir()
	r := &registry{}
	t.Cleanup(r.close)
	var calls sync.WaitGroup
	for range 12 {
		calls.Go(func() {
			s, err := r.resolve(dir)
			if err != nil {
				t.Error(err)
				return
			}
			p, err := s.workspace.load()
			if err != nil || p.Revision != 1 {
				t.Errorf("initial project: %v, %v", p, err)
			}
		})
	}
	calls.Wait()
	if len(r.active) != 1 {
		t.Fatalf("got %d readers for one directory", len(r.active))
	}
}

func TestDynamicWorkspaceRejectsUnsafeTargets(t *testing.T) {
	r := &registry{}
	t.Cleanup(r.close)
	home := t.TempDir()
	t.Setenv("HOME", home)
	t.Setenv("USERPROFILE", home)
	dir := t.TempDir()
	for _, path := range []string{home, filepath.Join(dir, "missing"), "relative"} {
		if _, err := r.resolve(path); err == nil {
			t.Errorf("accepted %q", path)
		}
	}
	marker := filepath.Join(dir, projectFile)
	if err := os.WriteFile(marker, []byte(`{"schemaVersion":99}`), 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := r.resolve(dir); err == nil {
		t.Fatal("accepted invalid project")
	}
	if b, err := os.ReadFile(marker); err != nil || string(b) != `{"schemaVersion":99}` {
		t.Fatal("damaged project was overwritten")
	}
	if err := os.Remove(marker); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink("missing", marker); err != nil {
		t.Skip(err)
	}
	if _, err := r.resolve(dir); err == nil {
		t.Fatal("accepted dangling marker symlink")
	}
	if _, err := os.Stat(marker + ".lock"); !errors.Is(err, fs.ErrNotExist) {
		t.Fatalf("unexpected lock: %v", err)
	}
}

func TestDynamicWorkspaceFollowsDirectoryIdentity(t *testing.T) {
	parent := t.TempDir()
	r := &registry{}
	t.Cleanup(r.close)
	dir, moved := filepath.Join(parent, "old"), filepath.Join(parent, "new")
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	first, err := r.resolve(dir)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.Rename(dir, moved); err != nil {
		t.Skipf("cannot rename open directory: %v", err)
	}
	if err := os.Mkdir(dir, 0700); err != nil {
		t.Fatal(err)
	}
	if current, err := r.resolve(dir); err != nil || current.url() == first.url() {
		t.Fatalf("old URL reassigned to replacement directory: %v", err)
	}
	if current, err := r.resolve(moved); err != nil || current != first {
		t.Fatalf("lost moved project: %v", err)
	}
}
