package main

import (
	"bytes"
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"strings"
	"sync"
)

const projectFile = ".dcheck"
const maxProject = 32 << 20

var (
	errBusy     = errors.New("项目正在写入，请稍后重试 (locked)")
	errConflict = errors.New("项目已变化，请重新读取并核对后再提交 (revision conflict)")
)

type Project struct {
	Schema      int          `json:"schemaVersion"`
	Revision    int          `json:"revision"`
	Documents   []Document   `json:"documents"`
	Annotations []Annotation `json:"annotations"`
}
type Document struct {
	File   string `json:"file"`
	Role   string `json:"role"`
	Hash   string `json:"hash"`
	Status string `json:"status,omitempty"`
}

type workspace struct {
	*os.Root
	requireProject bool     // dynamic readers must not silently reset a removed project
	aliases        sync.Map // Document -> last path confirmed by digest, never a trust decision
}

func decodeJSON(r io.Reader, v any) error {
	d := json.NewDecoder(r)
	d.DisallowUnknownFields()
	if err := d.Decode(v); err != nil {
		return err
	}
	if d.Decode(new(any)) != io.EOF {
		return errors.New("unexpected trailing JSON")
	}
	return nil
}
func (w *workspace) load() (*Project, error) {
	info, err := w.Lstat(projectFile)
	if !w.requireProject && errors.Is(err, fs.ErrNotExist) {
		return &Project{Schema: 1, Documents: []Document{}, Annotations: []Annotation{}}, nil
	}
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() || info.Size() > maxProject {
		return nil, errors.New("invalid .dcheck file")
	}
	f, err := w.Open(projectFile)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	var p Project
	if err = decodeJSON(io.LimitReader(f, maxProject+1), &p); err != nil {
		return nil, fmt.Errorf("invalid .dcheck: %w", err)
	}
	if p.Schema != 1 || p.Revision < 1 || p.Documents == nil || p.Annotations == nil {
		return nil, errors.New("unsupported or incomplete .dcheck")
	}
	if err := p.validate(); err != nil {
		return nil, err
	}
	return &p, nil
}

// A manually damaged or newer project must not be silently rewritten.
func (p *Project) validate() error {
	docs := map[string]bool{}
	for _, d := range p.Documents {
		if !validFile(d.File) || (d.Role != "deliverable" && d.Role != "source") || len(d.Hash) != 71 || !strings.HasPrefix(d.Hash, "sha256:") {
			return errors.New("invalid .dcheck document")
		}
		docs[d.Role+d.Hash] = true
	}
	valid := func(l Location) bool { return docs[l.Role+l.Hash] && validFile(l.File) && l.Anchor.valid(l.File) }
	ids := map[string]bool{}
	for _, a := range p.Annotations {
		if a.ID == "" || ids[a.ID] || (a.Author != "human" && a.Author != "ai") || !valid(a.Location) || a.Reference != nil && (a.Reference.Role == a.Role || !valid(*a.Reference)) {
			return errors.New("invalid .dcheck annotation")
		}
		ids[a.ID] = true
	}
	return nil
}

func (w *workspace) save(p *Project) error {
	for i := range p.Documents {
		p.Documents[i].Status = ""
	}
	data, err := json.MarshalIndent(p, "", "  ")
	if err != nil {
		return err
	}
	if len(data)+1 > maxProject {
		return errors.New("project exceeds 32 MiB")
	}
	tmp := ".dcheck-" + rand.Text() + ".tmp"
	f, err := w.OpenFile(tmp, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0600)
	if err != nil {
		return err
	}
	defer w.Remove(tmp)
	if _, err = f.Write(append(data, '\n')); err == nil {
		err = f.Sync()
	}
	if closeErr := f.Close(); err == nil {
		err = closeErr
	}
	if err != nil {
		return err
	}
	return w.Rename(tmp, projectFile)
}

// The stable sidecar protects read-check-modify-rename across independent
// processes. CAS also rejects edits drafted *before* another writer committed.
func (w *workspace) update(revision int, mutate func(*Project) error, rollback func() error) (*Project, error) {
	const sidecar = projectFile + ".lock"
	if info, err := w.Lstat(sidecar); err == nil && !info.Mode().IsRegular() {
		return nil, errors.New("invalid lock file")
	}
	lock, err := w.OpenFile(sidecar, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	defer lock.Close()
	if err = tryLock(lock); err != nil {
		return nil, err
	}
	p, err := w.load()
	if err != nil {
		return nil, err
	}
	if p.Revision != revision {
		return nil, fmt.Errorf("%w: current revision %d", errConflict, p.Revision)
	}
	if err = mutate(p); err == nil {
		p.Revision++
		err = w.save(p)
	}
	if err != nil {
		// Undo external side effects before another writer can acquire the lock.
		if rollback != nil {
			err = errors.Join(err, rollback())
		}
		return nil, err
	}
	return p, nil
}

func (w *workspace) write(change Changes, author string) (*Project, []string, error) {
	var ids []string
	p, err := w.update(change.Revision, func(p *Project) error {
		var err error
		ids, err = p.apply(w.fingerprint, change, author)
		if err == nil && author == "human" {
			w.persistRenames(p, change.Annotations)
		}
		return err
	}, nil)
	return p, ids, err
}

// The browser supplies a basename and bytes only after copy confirmation.
// Never open a client-provided absolute path, and never replace an existing file.
func (w *workspace) importSource(rev int, file string, data []byte) (*Project, string, error) {
	var created os.FileInfo
	p, err := w.update(rev, func(p *Project) error {
		var hash string
		var err error
		if data == nil {
			hash, err = w.fingerprint(file)
		} else {
			if !validFile(file) || strings.Contains(file, "/") {
				return errors.New("invalid import name")
			}
			hash, err = inspect(file, bytes.NewReader(data), int64(len(data)))
			if err != nil {
				return err
			}
			if match := w.match(hash, file); match != "" {
				file = match
			} else {
				f, e := w.OpenFile(file, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
				if e != nil {
					return e
				}
				created, err = f.Stat()
				if err == nil {
					_, err = f.Write(data)
				}
				if err == nil {
					err = f.Sync()
				}
				if closeErr := f.Close(); err == nil {
					err = closeErr
				}
			}
		}
		if err != nil {
			return err
		}
		p.register(file, "source", hash)
		return nil
	}, func() error {
		if created == nil {
			return nil
		}
		info, err := w.Lstat(file)
		if err != nil || !os.SameFile(info, created) {
			return err
		}
		return w.Remove(file)
	})
	return p, file, err
}
