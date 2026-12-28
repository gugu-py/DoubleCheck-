package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"net/http"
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
	assets, _ := fs.Sub(ui, "dist")
	mux.HandleFunc("GET "+s.prefix+"{$}", func(w http.ResponseWriter, r *http.Request) {
		file := "workspace.html"
		if s.workspace == nil {
			file = "index.html"
		}
		http.ServeFileFS(w, r, assets, file)
	})
	if s.workspace == nil {
		s.preview(mux)
	} else {
		mux.HandleFunc("GET "+s.prefix+"files", func(w http.ResponseWriter, r *http.Request) {
			respond(w, map[string][]string{"files": s.workspace.files()})
		})
		mux.HandleFunc("GET "+s.prefix+"{item}", s.get)
		mux.HandleFunc("GET "+s.prefix+"file/{hash}", s.get)
		mux.HandleFunc("POST "+s.prefix+"{item}", s.post)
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

// Cheap polling hint only. Integrity decisions always use a byte digest.
func (s *server) stamp(p *Project) string {
	h := fnv.New64a()
	for _, d := range p.Documents {
		if st, err := s.workspace.Lstat(d.File); err == nil {
			fmt.Fprintf(h, "%s:%d:%d;", d.File, st.Size(), st.ModTime().UnixNano())
		}
	}
	return strconv.FormatUint(h.Sum64(), 16)
}
func (s *server) data(w http.ResponseWriter, p *Project, imported string) {
	stamp := s.stamp(p)
	s.workspace.resolve(p)
	respond(w, struct {
		*Project
		Stamp    string `json:"stamp"`
		Imported string `json:"imported,omitempty"`
	}{p, stamp, imported})
}
func (s *server) get(w http.ResponseWriter, r *http.Request) {
	p, err := s.workspace.load()
	if err != nil {
		reject(w, err)
		return
	}
	switch r.PathValue("item") {
	case "revision":
		respond(w, map[string]any{"revision": p.Revision, "stamp": s.stamp(p)})
	case "data":
		s.data(w, p, "")
	case "":
		hash := r.PathValue("hash")
		for _, d := range p.Documents {
			if hash != d.Hash || !validFile(d.File) {
				continue
			}
			file := d.File
			if id, _ := s.workspace.fingerprint(file); id != hash {
				file = s.workspace.match(hash, file)
			}
			if file == "" {
				continue
			}
			f, err := s.workspace.Open(file)
			if err != nil {
				continue
			}
			data, err := io.ReadAll(io.LimitReader(f, maxFile+1))
			f.Close()
			if err != nil {
				continue
			}
			// Verify the actual response bytes, not just a prior stat or path.
			if got, err := inspect(file, bytes.NewReader(data), int64(len(data))); err != nil || got != hash {
				continue
			}
			w.Header().Set("Content-Type", mediaType(file))
			w.Write(data)
			return
		}
		http.NotFound(w, r)
	default:
		http.NotFound(w, r)
	}
}
func (s *server) post(w http.ResponseWriter, r *http.Request) {
	item := r.PathValue("item")
	isCopy := item == "import" && r.URL.Query().Has("name")
	var p *Project
	var err error
	var imported string
	if isCopy {
		rev, e := strconv.Atoi(r.URL.Query().Get("revision"))
		if e != nil {
			reject(w, e)
			return
		}
		body, e := io.ReadAll(http.MaxBytesReader(w, r.Body, maxFile))
		if e != nil {
			reject(w, e)
			return
		}
		p, imported, err = s.workspace.importSource(rev, r.URL.Query().Get("name"), body)
	} else {
		if !strings.HasPrefix(r.Header.Get("Content-Type"), "application/json") {
			http.Error(w, "expected JSON", 415)
			return
		}
		body := http.MaxBytesReader(w, r.Body, maxProject)
		switch item {
		case "annotations":
			change := Changes{Revision: -1}
			err = decodeJSON(body, &change)
			if err == nil {
				p, _, err = s.workspace.write(change, "human")
			}
		case "import":
			in := struct {
				Revision int    `json:"revision"`
				File     string `json:"file"`
			}{Revision: -1}
			err = decodeJSON(body, &in)
			if err == nil {
				p, imported, err = s.workspace.importSource(in.Revision, in.File, nil)
			}
		default:
			http.NotFound(w, r)
			return
		}
	}
	if err != nil {
		reject(w, err)
		return
	}
	s.data(w, p, imported)
}

// Legacy `doublecheck report.md` runs without project privileges.
func (s *server) preview(mux *http.ServeMux) {
	var mu sync.Mutex
	type message struct {
		Text   string   `json:"text"`
		Quotes []string `json:"quotes"`
	}
	messages := []message{}
	mux.HandleFunc("GET "+s.prefix+"data", func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		respond(w, map[string]any{"markdown": s.markdown, "messages": messages})
	})
	mux.HandleFunc("POST "+s.prefix+"feedback", func(w http.ResponseWriter, r *http.Request) {
		var m message
		if err := decodeJSON(http.MaxBytesReader(w, r.Body, 65536), &m); err != nil {
			reject(w, err)
			return
		}
		mu.Lock()
		defer mu.Unlock()
		messages = append(messages, m)
		if len(messages) > 100 {
			messages = messages[1:]
		}
		w.WriteHeader(204)
	})
}
