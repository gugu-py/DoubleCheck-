package main

import (
	"crypto/rand"
	"errors"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sync"
)

// A browser token always points at the same open directory, never the last
// workspace used by an MCP call. Only dynamic roots are owned by the registry.
type registry struct {
	origin string
	open   bool
	fixed  *server
	mux    http.ServeMux
	mu     sync.Mutex
	active []projectReader
}

type projectReader struct {
	directory os.FileInfo
	*server
}

func (r *registry) close() {
	r.mu.Lock()
	defer r.mu.Unlock()
	for _, s := range r.active {
		s.workspace.Close()
	}
}

func (r *registry) resolve(path string) (*server, error) {
	s, _, err := r.acquire(path)
	return s, err
}

// The boolean reports creation by this call, not the lifetime of the reader.
func (r *registry) acquire(path string) (*server, bool, error) {
	if path != "" && !filepath.IsAbs(path) {
		return nil, false, errors.New("workspace must be an absolute directory path")
	}
	if r.fixed != nil {
		if path != "" {
			requested, err := os.Stat(path)
			root, rootErr := r.fixed.workspace.Stat(".")
			if err != nil || rootErr != nil || !os.SameFile(requested, root) {
				return nil, false, errors.New("workspace does not match -root")
			}
		}
		return r.fixed, false, nil
	}
	explicit := path != ""
	if !explicit {
		path = "."
	}
	dir, err := os.OpenRoot(path)
	if err != nil {
		return nil, false, err
	}
	keep := false
	defer func() {
		if !keep {
			dir.Close()
		}
	}()
	info, err := dir.Stat(".")
	if err != nil {
		return nil, false, err
	}
	absolute, err := filepath.EvalSymlinks(path)
	if err != nil {
		return nil, false, err
	}
	absolute, err = filepath.Abs(absolute)
	if err != nil {
		return nil, false, err
	}
	home, _ := os.UserHomeDir()
	homeInfo, _ := os.Stat(home)
	if filepath.Dir(absolute) == absolute || os.SameFile(info, homeInfo) {
		return nil, false, errors.New("choose a project workspace, not a volume root or home directory")
	}

	r.mu.Lock()
	defer r.mu.Unlock()
	for _, reader := range r.active {
		if os.SameFile(info, reader.directory) {
			return reader.server, false, nil
		}
	}
	w := &workspace{Root: dir}
	created, err := w.initialize(explicit)
	if err != nil {
		return nil, false, err
	}
	s := &server{origin: r.origin, open: r.open, prefix: "/p/" + rand.Text() + "/", workspace: w}
	r.mux.Handle(s.prefix, s.handler())
	r.active = append(r.active, projectReader{info, s})
	keep = true
	return s, created, nil
}

func (w *workspace) initialize(explicit bool) (bool, error) {
	created := false
	if _, err := w.Lstat(projectFile); errors.Is(err, fs.ErrNotExist) {
		if !explicit {
			return false, errors.New("no .dcheck in MCP working directory; pass an absolute workspace to initialize the project")
		}
		// Another process may have initialized the project since Lstat.
		// The existing lock and revision check prevent resetting it.
		_, err = w.update(0, func(*Project) error { return nil }, nil)
		created = err == nil
		if err != nil && !errors.Is(err, errConflict) {
			return false, err
		}
	}
	w.requireProject = true
	_, err := w.load()
	return created, err
}
