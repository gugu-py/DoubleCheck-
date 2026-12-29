package main

import (
	"archive/zip"
	"crypto/sha256"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"path"
	"path/filepath"
	"strings"
)

const maxFile = 128 << 20

var formats = map[string]string{
	".md": "text/markdown; charset=utf-8", ".pdf": "application/pdf",
	".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif",
	".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

func mediaType(file string) string { return formats[strings.ToLower(path.Ext(file))] }
func validFile(file string) bool {
	return fs.ValidPath(file) && filepath.IsLocal(file) && !strings.ContainsAny(file, "\\:\x00") && mediaType(file) != ""
}
func (w *workspace) files() []string {
	files, _, _ := w.inventory()
	return files
}

// The reader tolerates inaccessible entries. MCP must not present a partial
// tree as complete. Nested markers are hints, not permission to switch roots.
func (w *workspace) inventory() (files, projects []string, scanErr error) {
	files = []string{}
	fs.WalkDir(w.FS(), ".", func(name string, d fs.DirEntry, err error) error {
		if err != nil {
			if scanErr == nil {
				scanErr = err
			}
			return nil
		}
		if d.IsDir() && name != "." && (strings.HasPrefix(d.Name(), ".") || d.Name() == "node_modules") {
			return fs.SkipDir
		}
		if d.Type().IsRegular() {
			if validFile(name) {
				files = append(files, name)
			} else if d.Name() == projectFile && name != projectFile {
				projects = append(projects, path.Dir(name))
			}
		}
		return nil
	})
	return files, projects, scanErr
}

func inspect(file string, r io.ReaderAt, size int64) (string, error) {
	if size > maxFile || size < 1 {
		return "", errors.New("file must be nonempty and at most 128 MiB")
	}
	typ := mediaType(file)
	switch strings.ToLower(path.Ext(file)) {
	case ".docx", ".xlsx":
		z, err := zip.NewReader(r, size)
		if err != nil {
			return "", err
		}
		target := "word/document.xml"
		if strings.HasSuffix(typ, "sheet") {
			target = "xl/workbook.xml"
		}
		found := false
		remaining := uint64(256 << 20)
		for _, entry := range z.File {
			if entry.UncompressedSize64 > remaining {
				return "", errors.New("expanded Office file exceeds 256 MiB")
			}
			remaining -= entry.UncompressedSize64
			if entry.Name == target {
				found = true
			}
		}
		if !found {
			return "", errors.New("Office file type mismatch")
		}
	case ".md":
	default:
		var header [512]byte
		n, _ := r.ReadAt(header[:], 0)
		if http.DetectContentType(header[:n]) != typ {
			return "", errors.New("file type mismatch")
		}
	}
	h := sha256.New()
	n, err := io.Copy(h, io.NewSectionReader(r, 0, size))
	if err != nil || n != size {
		return "", errors.New("incomplete file read")
	}
	return fmt.Sprintf("sha256:%x", h.Sum(nil)), nil
}
func (w *workspace) fingerprint(file string) (string, error) {
	if !validFile(file) {
		return "", errors.New("expected a supported workspace-relative file path")
	}
	info, err := w.Lstat(file)
	if err != nil {
		return "", err
	}
	if !info.Mode().IsRegular() {
		return "", errors.New("not a regular workspace file")
	}
	f, err := w.Open(file)
	if err != nil {
		return "", err
	}
	defer f.Close()
	return inspect(file, f, info.Size())
}
func docKey(d Document) Document {
	d.Status = ""
	return d
}
func (w *workspace) alias(d Document) string {
	v, _ := w.aliases.Load(docKey(d))
	file, _ := v.(string)
	return file
}

// Read once on the hot path; never serve bytes based only on cached metadata.
func (w *workspace) content(d Document) ([]byte, bool) {
	read := func(file string) []byte {
		if file == "" {
			return nil
		}
		info, err := w.Lstat(file)
		if err != nil || !info.Mode().IsRegular() || info.Size() > maxFile {
			return nil
		}
		f, err := w.Open(file)
		if err != nil {
			return nil
		}
		defer f.Close()
		data, err := io.ReadAll(io.LimitReader(f, maxFile+1))
		if err != nil || len(data) > maxFile || fmt.Sprintf("sha256:%x", sha256.Sum256(data)) != d.Hash {
			return nil
		}
		return data
	}
	if b := read(d.File); b != nil {
		return b, true
	}
	if b := read(w.alias(d)); b != nil {
		return b, true
	}
	b := read(w.match(d.Hash, d.File))
	return b, b != nil
}
func (w *workspace) match(hash, name string) string {
	for _, file := range w.files() {
		if mediaType(file) == mediaType(name) {
			if id, err := w.fingerprint(file); err == nil && id == hash {
				return file
			}
		}
	}
	return ""
}

func eachLocation(notes []Annotation, visit func(*Location)) {
	for i := range notes {
		visit(&notes[i].Location)
		if ref := notes[i].Reference; ref != nil {
			visit(ref)
		}
	}
}

// A successful human batch verified every submitted path, role, format and hash.
// Persist those paths for missing names only. Never promote a cached polling
// hint, rename a live copy, or scan the workspace while holding the write lock.
func (w *workspace) persistRenames(p *Project, edits []Edit) {
	type identity struct{ role, hash, format string }
	verified := map[identity]string{}
	for _, edit := range edits {
		for _, loc := range []*Location{&edit.Location, edit.Reference} {
			if loc != nil {
				verified[identity{loc.Role, loc.Hash, mediaType(loc.File)}] = loc.File
			}
		}
	}
	moves := map[Document]string{}
	for _, d := range p.Documents {
		file := verified[identity{d.Role, d.Hash, mediaType(d.File)}]
		if file != "" && file != d.File {
			if _, err := w.Lstat(d.File); errors.Is(err, fs.ErrNotExist) {
				moves[docKey(d)] = file
			}
		}
	}
	if len(moves) == 0 {
		return
	}
	seen := map[Document]bool{}
	docs := p.Documents[:0]
	for _, d := range p.Documents {
		if file := moves[docKey(d)]; file != "" {
			d.File = file
		}
		if !seen[d] {
			seen[d] = true
			docs = append(docs, d)
		}
	}
	p.Documents = docs
	eachLocation(p.Annotations, func(loc *Location) {
		if file := moves[Document{File: loc.File, Role: loc.Role, Hash: loc.Hash}]; file != "" {
			loc.File = file
		}
	})
}

// A rename is discovered by content, never by filename alone. Resolve on a
// snapshot so merely opening a project doesn't create a new revision.
func (w *workspace) resolve(p *Project) {
	// A long revision history must not trigger one workspace walk per version.
	type identity struct{ hash, format string }
	paths := map[identity]string{}
	checked := map[string]error{}
	hashes := map[string]string{}
	check := func(file string) {
		if _, ok := checked[file]; ok {
			return
		}
		hash, err := w.fingerprint(file)
		checked[file] = err
		hashes[file] = hash
		if err == nil {
			paths[identity{hash, mediaType(file)}] = file
		}
	}
	for _, d := range p.Documents {
		check(d.File)
		if alias := w.alias(d); alias != "" {
			check(alias)
		}
	}
	missing := map[string]bool{}
	for _, d := range p.Documents {
		if paths[identity{d.Hash, mediaType(d.File)}] == "" {
			missing[mediaType(d.File)] = true
		}
	}
	if len(missing) > 0 {
		for _, file := range w.files() {
			if missing[mediaType(file)] {
				check(file)
			}
		}
	}
	current := map[string]string{}
	seen := map[Document]bool{}
	docs := p.Documents[:0]
	for _, d := range p.Documents {
		registered := docKey(d)
		if alias := w.alias(d); alias != "" && errors.Is(checked[d.File], fs.ErrNotExist) {
			d.File = alias
		}
		if other := paths[identity{d.Hash, mediaType(d.File)}]; other != "" {
			d.Status = "ok"
			if hashes[d.File] != d.Hash {
				d.File = other
			}
			if d.File != registered.File {
				w.aliases.Store(registered, d.File)
			} else {
				w.aliases.Delete(registered)
			}
			current[d.Role+d.Hash] = d.File
		} else if errors.Is(checked[d.File], fs.ErrNotExist) {
			d.Status = "missing"
		} else {
			d.Status = "changed"
		}
		if !seen[d] {
			seen[d] = true
			docs = append(docs, d)
		}
	}
	p.Documents = docs
	eachLocation(p.Annotations, func(l *Location) {
		if file := current[l.Role+l.Hash]; file != "" && hashes[l.File] != l.Hash {
			l.File = file
		}
	})
}
