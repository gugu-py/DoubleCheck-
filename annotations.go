package main

import (
	"crypto/rand"
	"errors"
	"fmt"
	"path"
	"regexp"
	"slices"
	"strconv"
	"strings"
)

// Coordinates belong to content, not to a particular zoom level or pane.
type Anchor struct {
	Kind  string      `json:"kind" jsonschema:"text (Markdown/Word), pdf, image or cells (Excel)"`
	Start int         `json:"start,omitempty" jsonschema:"Zero-based rendered UTF-16 start; omit offsets for a unique exact quote"`
	End   int         `json:"end,omitempty" jsonschema:"Exclusive UTF-16 end"`
	Quote string      `json:"quote,omitempty"`
	Page  int         `json:"page,omitempty" jsonschema:"PDF physical page starting at 1"`
	Boxes [][]float64 `json:"boxes,omitempty" jsonschema:"PDF or image rectangles: [left,top,width,height] fractions of displayed page or image"`
	Sheet string      `json:"sheet,omitempty"`
	Range string      `json:"range,omitempty" jsonschema:"A1 or B2:C3 inclusive"`
}

type Location struct {
	File   string `json:"file" jsonschema:"Workspace-relative path with / separators"`
	Role   string `json:"role" jsonschema:"deliverable (left) or source (right)"`
	Hash   string `json:"hash,omitempty" jsonschema:"Optional expected sha256:hex fingerprint"`
	Anchor Anchor `json:"anchor"`
}
type Edit struct {
	ID string `json:"id,omitempty" jsonschema:"Omit to create; use an existing annotation ID to update"`
	Location
	Comment   string    `json:"comment,omitempty"`
	Reference *Location `json:"reference,omitempty" jsonschema:"Optional linked location in the opposite pane"`
}
type Annotation struct {
	Edit
	Author string `json:"author"`
}
type Changes struct {
	Revision    int      `json:"revision" jsonschema:"Required revision from open_workspace or read_annotations for this workspace"`
	Annotations []Edit   `json:"annotations,omitempty"`
	Delete      []string `json:"delete,omitempty" jsonschema:"IDs to remove"`
}

var cellPattern = regexp.MustCompile(`^([A-Z]{1,3})([1-9][0-9]{0,6})$`)

func cell(s string) (int, int) {
	parts := cellPattern.FindStringSubmatch(s)
	if parts == nil {
		return 0, 0
	}
	row, _ := strconv.Atoi(parts[2])
	col := 0
	for _, ch := range parts[1] {
		col = 26*col + int(ch-'A') + 1
	}
	if row > 1048576 || col > 16384 {
		return 0, 0
	}
	return row, col
}
func (a Anchor) valid(file string) bool {
	if len(a.Quote) > 65536 || len(a.Boxes) > 4096 {
		return false
	}
	ext := strings.ToLower(path.Ext(file))
	if a.Kind != "cells" && (a.Sheet != "" || a.Range != "") || a.Kind != "pdf" && a.Page != 0 || a.Kind != "text" && (a.Start != 0 || a.End != 0) {
		return false
	}
	switch a.Kind {
	case "text":
		if ext != ".md" && ext != ".docx" || len(a.Boxes) != 0 {
			return false
		}
		return a.Start >= 0 && a.End > a.Start || a.Start == 0 && a.End == 0 && strings.TrimSpace(a.Quote) != ""
	case "cells":
		if ext != ".xlsx" || a.Sheet == "" || len(a.Boxes) != 0 {
			return false
		}
		start, end, span := strings.Cut(a.Range, ":")
		r, c := cell(start)
		if r == 0 {
			return false
		}
		if !span {
			return true
		}
		r2, c2 := cell(end)
		return r2 >= r && c2 >= c
	case "pdf", "image":
		if a.Kind == "pdf" && (ext != ".pdf" || a.Page < 1) || a.Kind == "image" && (!strings.HasPrefix(formats[ext], "image/") || len(a.Boxes) != 1) {
			return false
		}
		for _, b := range a.Boxes {
			if len(b) != 4 || b[0] < 0 || b[1] < 0 || b[2] <= 0 || b[3] <= 0 || b[0]+b[2] > 1.0000001 || b[1]+b[3] > 1.0000001 {
				return false
			}
		}
		return len(a.Boxes) > 0
	}
	return false
}

func (p *Project) register(file, role, hash string) {
	for _, doc := range p.Documents {
		if doc.File == file && doc.Role == role && doc.Hash == hash {
			return
		}
	}
	p.Documents = append(p.Documents, Document{File: file, Role: role, Hash: hash})
}

// Hash each file only once within a batch (many citations can share it).
func (p *Project) apply(fingerprint func(string) (string, error), change Changes, author string) ([]string, error) {
	if len(change.Annotations)+len(change.Delete) == 0 {
		return nil, errors.New("empty annotation batch")
	}
	hashes := map[string]string{}
	bind := func(loc *Location) error {
		if loc.Role != "deliverable" && loc.Role != "source" || !loc.Anchor.valid(loc.File) {
			return fmt.Errorf("invalid role or anchor for %q", loc.File)
		}
		hash := hashes[loc.File]
		if hash == "" {
			var err error
			hash, err = fingerprint(loc.File)
			if err != nil {
				return err
			}
			hashes[loc.File] = hash
		}
		if loc.Hash != "" && loc.Hash != hash {
			return fmt.Errorf("%w: %s content changed", errConflict, loc.File)
		}
		if author == "human" {
			// A renamed copy still has the same registered identity. Never let
			// an annotation create a new document or assign a new role.
			if loc.Hash == "" || !slices.ContainsFunc(p.Documents, func(d Document) bool {
				return d.Hash == hash && d.Role == loc.Role && mediaType(d.File) == mediaType(loc.File)
			}) {
				return errors.New("select a registered file first")
			}
		} else {
			p.register(loc.File, loc.Role, hash)
		}
		loc.Hash = hash
		return nil
	}
	index := map[string]int{}
	for i, a := range p.Annotations {
		index[a.ID] = i
	}
	claim := func(id string) (int, error) {
		i, ok := index[id]
		if !ok || p.Annotations[i].Author != author {
			return 0, errors.New("unknown, duplicate or read-only annotation ID")
		}
		delete(index, id)
		return i, nil
	}
	for n, id := range change.Delete {
		i, err := claim(id)
		if err != nil {
			return nil, fmt.Errorf("delete[%d]: %w", n, err)
		}
		p.Annotations[i].ID = ""
	}
	ids := []string{}
	for n, edit := range change.Annotations {
		if len(edit.Comment) > 65536 {
			return nil, fmt.Errorf("annotations[%d]: comment too long", n)
		}
		if err := bind(&edit.Location); err != nil {
			return nil, fmt.Errorf("annotations[%d]: %w", n, err)
		}
		if ref := edit.Reference; ref != nil {
			if ref.Role == edit.Role {
				return nil, fmt.Errorf("annotations[%d].reference: reference must point to the other pane", n)
			}
			if err := bind(ref); err != nil {
				return nil, fmt.Errorf("annotations[%d].reference: %w", n, err)
			}
		}
		if edit.ID == "" {
			edit.ID = rand.Text()
			p.Annotations = append(p.Annotations, Annotation{edit, author})
		} else {
			i, err := claim(edit.ID)
			if err != nil {
				return nil, fmt.Errorf("annotations[%d].id: %w", n, err)
			}
			old := p.Annotations[i]
			if old.Hash != edit.Hash || old.Role != edit.Role {
				return nil, fmt.Errorf("annotations[%d]: create a new annotation for a different document version", n)
			}
			p.Annotations[i].Edit = edit
		}
		ids = append(ids, edit.ID)
	}
	p.Annotations = slices.DeleteFunc(p.Annotations, func(a Annotation) bool { return a.ID == "" })
	return ids, nil
}
