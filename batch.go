package main

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"path"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

// Only the edits travel in a file. The calling tool owns workspace, revision
// and author; HTTP writers never interpret a path as an annotation batch.
type batch struct {
	Annotations []Edit   `json:"annotations,omitempty"`
	Delete      []string `json:"delete,omitempty"`
}

func (w *workspace) readRegular(file string, limit int64) ([]byte, error) {
	if !fs.ValidPath(file) || !filepath.IsLocal(file) || strings.ContainsAny(file, "\\:\x00") {
		return nil, errors.New("expected a workspace-relative file path")
	}
	// A task directory must not redirect generated files into another
	// project directory. os.Root also enforces containment during the open.
	for dir := path.Dir(file); dir != "."; dir = path.Dir(dir) {
		info, err := w.Lstat(dir)
		if err != nil || !info.IsDir() {
			return nil, errors.New("expected a workspace directory, not a link")
		}
	}
	info, err := w.Lstat(file)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > limit {
		return nil, fmt.Errorf("expected a regular file of at most %d bytes", limit)
	}
	f, err := w.Open(file)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, limit+1))
	if err != nil || int64(len(data)) != info.Size() {
		return nil, errors.New("incomplete or oversized file read")
	}
	return data, nil
}

func (w *workspace) readJSON(file string, dst any) error {
	if !strings.HasSuffix(strings.ToLower(file), ".json") {
		return errors.New("expected a workspace-relative .json file")
	}
	data, err := w.readRegular(file, maxProject)
	if err != nil {
		return err
	}
	if !utf8.Valid(data) {
		return errors.New("expected UTF-8 JSON")
	}
	return decodeJSON(bytes.NewReader(data), dst)
}

func (w *workspace) submit(c WriteRequest) (*Project, []string, error) {
	if c.BatchFile != nil {
		if c.Annotations != nil || c.Delete != nil {
			return nil, nil, errors.New("use batch_file or inline annotations/delete, not both")
		}
		var b batch
		if err := w.readJSON(*c.BatchFile, &b); err != nil {
			return nil, nil, fmt.Errorf("batch_file: %w", err)
		}
		c.Annotations, c.Delete = b.Annotations, b.Delete
	}
	return w.write(c.Changes, "ai")
}
