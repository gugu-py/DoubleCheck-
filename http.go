package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"sync"
)

func respond(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}
func reject(w http.ResponseWriter, err error) {
	code := http.StatusBadRequest
	switch {
	case errors.Is(err, errBusy):
		code = http.StatusLocked
	case errors.Is(err, errConflict):
		code = http.StatusConflict
	}
	http.Error(w, err.Error(), code)
}
func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET "+s.prefix+"{$}", func(w http.ResponseWriter, r *http.Request) {
		http.ServeFileFS(w, r, ui, "dist/workspace.html")
	})
	if s.workspace == nil {
		s.preview(mux)
	} else {
		mux.HandleFunc("GET "+s.prefix+"files", func(w http.ResponseWriter, r *http.Request) {
			if s.workspace.requireProject {
				if _, err := s.workspace.load(); err != nil {
					reject(w, err)
					return
				}
			}
			respond(w, map[string][]string{"files": s.workspace.files()})
		})
		mux.HandleFunc("GET "+s.prefix+"data", s.get)
		mux.HandleFunc("GET "+s.prefix+"revision", s.get)
		mux.HandleFunc("GET "+s.prefix+"file/{hash}", s.get)
		mux.HandleFunc("POST "+s.prefix+"annotations", annotationHandler(func(w http.ResponseWriter, c Changes) error {
			p, _, err := s.workspace.write(c, "human")
			if err == nil {
				s.data(w, p, "")
			}
			return err
		}))
		mux.HandleFunc("POST "+s.prefix+"import", s.importSource)
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if "http://"+r.Host != s.origin || r.Method == "POST" && r.Header.Get("Origin") != s.origin {
			http.Error(w, "invalid origin", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'none'; connect-src 'self' blob: data:; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'unsafe-inline'; font-src data: blob:; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
		mux.ServeHTTP(w, r)
	})
}

// Watch both registered names and paths found by digest. A stamp is only a
// polling hint: serving bytes or attaching a note still verifies the digest.
func (s *server) stamp(docs []Document) string {
	h := fnv.New64a()
	for _, d := range docs {
		for _, file := range []string{d.File, s.workspace.alias(d)} {
			if file == "" {
				continue
			}
			if st, err := s.workspace.Lstat(file); err == nil {
				fmt.Fprintf(h, "%s:%d:%d;", file, st.Size(), st.ModTime().UnixNano())
			}
		}
	}
	return strconv.FormatUint(h.Sum64(), 16)
}
func (s *server) data(w http.ResponseWriter, p *Project, imported string) {
	registered := slices.Clone(p.Documents)
	s.workspace.resolve(p)
	respond(w, struct {
		*Project
		Stamp    string `json:"stamp"`
		Imported string `json:"imported,omitempty"`
	}{p, s.stamp(registered), imported})
}
func (s *server) get(w http.ResponseWriter, r *http.Request) {
	p, err := s.workspace.load()
	if err != nil {
		reject(w, err)
		return
	}
	if hash := r.PathValue("hash"); hash != "" {
		for _, d := range p.Documents {
			if d.Hash != hash {
				continue
			}
			if data, ok := s.workspace.content(d); ok {
				w.Header().Set("Content-Type", mediaType(d.File))
				w.Write(data)
				return
			}
		}
		http.NotFound(w, r)
		return
	}
	if r.URL.Path == s.prefix+"revision" {
		respond(w, map[string]any{"revision": p.Revision, "stamp": s.stamp(p.Documents)})
		return
	}
	s.data(w, p, "")
}
func annotationHandler(save func(http.ResponseWriter, Changes) error) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		c := Changes{Revision: -1}
		if err := readJSON(w, r, &c); err != nil {
			reject(w, err)
			return
		}
		if err := save(w, c); err != nil {
			reject(w, err)
		}
	}
}
func readJSON(w http.ResponseWriter, r *http.Request, v any) error {
	if typ, _, _ := strings.Cut(r.Header.Get("Content-Type"), ";"); typ != "application/json" {
		return errors.New("expected JSON")
	}
	return decodeJSON(http.MaxBytesReader(w, r.Body, maxProject), v)
}
func (s *server) importSource(w http.ResponseWriter, r *http.Request) {
	in := struct {
		Revision int    `json:"revision"`
		File     string `json:"file"`
	}{Revision: -1}
	var body []byte
	var err error
	if q := r.URL.Query(); q.Has("name") {
		in.File = q.Get("name")
		in.Revision, err = strconv.Atoi(q.Get("revision"))
		if err == nil {
			body, err = io.ReadAll(http.MaxBytesReader(w, r.Body, maxFile))
		}
	} else {
		err = readJSON(w, r, &in)
	}
	if err != nil {
		reject(w, err)
		return
	}
	p, file, err := s.workspace.importSource(in.Revision, in.File, body)
	if err != nil {
		reject(w, err)
		return
	}
	s.data(w, p, file)
}

// Single-file CLI: the same reader and mutation rules, with only the supplied
// bytes and in-memory notes. No directory, import or MCP access.
func (s *server) preview(mux *http.ServeMux) {
	hash := fmt.Sprintf("sha256:%x", sha256.Sum256(s.markdown))
	doc := Document{File: s.filename, Role: "deliverable", Hash: hash, Status: "ok"}
	var mu sync.Mutex
	state := struct {
		Project
		Single bool `json:"single"`
	}{Project{Schema: 1, Documents: []Document{doc}, Annotations: []Annotation{}}, true}
	mux.HandleFunc("GET "+s.prefix+"file/"+hash, func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", formats[".md"])
		w.Write(s.markdown)
	})
	mux.HandleFunc("GET "+s.prefix+"data", func(w http.ResponseWriter, r *http.Request) { mu.Lock(); defer mu.Unlock(); respond(w, state) })
	mux.HandleFunc("GET "+s.prefix+"revision", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		respond(w, map[string]int{"revision": state.Revision})
	})
	mux.HandleFunc("POST "+s.prefix+"annotations", annotationHandler(func(w http.ResponseWriter, c Changes) error {
		mu.Lock()
		defer mu.Unlock()
		if state.Revision != c.Revision {
			return errConflict
		}
		next := state.Project
		next.Annotations = slices.Clone(next.Annotations)
		_, err := next.apply(func(file string) (string, error) {
			if file != s.filename {
				return "", errors.New("unknown file")
			}
			return hash, nil
		}, c, "human")
		if err != nil {
			return err
		}
		next.Revision++
		state.Project = next
		respond(w, state)
		return nil
	}))
}
