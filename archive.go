package main

import (
	"crypto/rand"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"
)

// A single MCP server is bound to one session. Neither HTTP nor tool arguments
// can select a different directory. Index entries are the publication commits.
type archive struct {
	*os.Root
	session string
}
type record struct {
	ID      string    `json:"id"`
	Title   string    `json:"title"`
	Created time.Time `json:"created"`
	URL     string    `json:"url,omitempty"`
}
type metadata struct {
	Prompt  string            `json:"prompt,omitempty"`
	Sources []Source          `json:"sources,omitempty"`
	Names   map[string]string `json:"names,omitempty"`
}

var docID = regexp.MustCompile(`^[A-Z2-7]{26}$`)
var sessionID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,100}$`)

func defaultSession() string {
	for _, key := range []string{"DOUBLECHECK_SESSION_ID", "PI_SESSION_ID"} {
		if id := os.Getenv(key); id != "" {
			return id
		}
	}
	return rand.Text()
}
func openArchive(base, session string) (*archive, error) {
	if !sessionID.MatchString(session) || !filepath.IsLocal(session) {
		return nil, errors.New("invalid session ID; use 1–100 ASCII letters, digits, underscores or hyphens")
	}
	if base == "" {
		home, err := os.UserConfigDir()
		if err != nil {
			return nil, err
		}
		base = filepath.Join(home, "doublecheck", "sessions")
	}
	if err := os.MkdirAll(base, 0700); err != nil {
		return nil, err
	}
	parent, err := os.OpenRoot(base)
	if err != nil {
		return nil, err
	}
	defer parent.Close()
	if err = parent.Mkdir(session, 0700); err != nil {
		if !errors.Is(err, os.ErrExist) {
			return nil, err
		}
		// Reject case aliases instead of silently sharing a folder on Windows/macOS.
		entries, err := os.ReadDir(base)
		if err != nil {
			return nil, err
		}
		i := sort.Search(len(entries), func(i int) bool { return entries[i].Name() >= session })
		if i == len(entries) || entries[i].Name() != session {
			return nil, errors.New("session ID aliases a different folder")
		}
	}
	info, err := parent.Lstat(session)
	if err != nil || !info.IsDir() {
		return nil, errors.New("session must be a directory, not a symlink")
	}
	root, err := parent.OpenRoot(session)
	if err != nil {
		return nil, err
	}
	for _, name := range []string{"index", "documents"} {
		if err = root.MkdirAll(name, 0700); err != nil {
			root.Close()
			return nil, err
		}
	}
	return &archive{root, session}, nil
}
func (a *archive) put(name string, value any) error {
	data, err := json.Marshal(value)
	if err != nil {
		return err
	}
	tmp := name + "." + rand.Text() + ".tmp"
	defer a.Remove(tmp)
	if err = a.WriteFile(tmp, data, 0600); err != nil {
		return err
	}
	return a.Rename(tmp, name)
}
func (a *archive) save(id string, d *document) error {
	dir := "documents/" + id
	if err := a.Mkdir(dir, 0700); err != nil {
		return err
	}
	committed := false
	defer func() {
		if !committed {
			a.RemoveAll(dir)
		}
	}()
	if err := a.Mkdir(dir+"/feedback", 0700); err != nil {
		return err
	}
	if err := a.WriteFile(dir+"/body.md", []byte(d.input.Markdown), 0600); err != nil {
		return err
	}
	if err := a.put(dir+"/sources.json", metadata{d.input.Prompt, d.input.Sources, d.names}); err != nil {
		return err
	}
	for i, src := range d.input.Sources {
		if src.Path != "" {
			if err := a.WriteFile(fmt.Sprintf("%s/file-%d%s", dir, i, src.Path), d.files[src.ID], 0600); err != nil {
				return err
			}
		}
	}
	title, _, _ := strings.Cut(strings.TrimSpace(d.input.Markdown), "\n")
	title = strings.TrimLeft(title, "# ")
	chars := []rune(title)
	if len(chars) > 80 {
		title = string(chars[:80])
	}
	if err := a.put("index/"+id+".json", record{ID: id, Title: title, Created: time.Now().UTC()}); err != nil {
		return err
	}
	committed = true
	return nil
}
func (a *archive) load(id string) (*document, error) {
	if !docID.MatchString(id) {
		return nil, os.ErrNotExist
	}
	if _, err := a.Stat("index/" + id + ".json"); err != nil {
		return nil, err
	}
	dir := "documents/" + id
	body, err := a.ReadFile(dir + "/body.md")
	if err != nil {
		return nil, err
	}
	raw, err := a.ReadFile(dir + "/sources.json")
	if err != nil {
		return nil, err
	}
	var meta metadata
	if err = json.Unmarshal(raw, &meta); err != nil {
		return nil, err
	}
	d := &document{input: Input{Markdown: string(body), Prompt: meta.Prompt, Sources: meta.Sources}, names: meta.Names, files: map[string][]byte{}}
	for i, src := range meta.Sources {
		if src.Path != "" {
			if formats[src.Path] == "" {
				return nil, errors.New("invalid archived source format")
			}
			data, err := a.ReadFile(fmt.Sprintf("%s/file-%d%s", dir, i, src.Path))
			if err != nil {
				return nil, err
			}
			d.files[src.ID] = data
		}
	}
	return d, nil
}
func (a *archive) entries(dir string) ([]string, error) {
	f, err := a.Open(dir)
	if err != nil {
		return nil, err
	}
	defer f.Close()
	names, err := f.Readdirnames(-1)
	if err != nil {
		return nil, err
	}
	out := []string{}
	for _, name := range names {
		if strings.HasSuffix(name, ".json") {
			out = append(out, name)
		}
	}
	sort.Strings(out)
	return out, nil
}
func (a *archive) list(origin string) ([]record, error) {
	names, err := a.entries("index")
	if err != nil {
		return nil, err
	}
	out := []record{}
	for _, name := range names {
		id := strings.TrimSuffix(name, ".json")
		if !docID.MatchString(id) {
			continue
		}
		data, err := a.ReadFile("index/" + name)
		if err != nil {
			return nil, err
		}
		var item record
		if err = json.Unmarshal(data, &item); err != nil {
			return nil, err
		}
		item.ID = id
		item.URL = origin + "/d/" + id + "/"
		out = append(out, item)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Created.After(out[j].Created) })
	return out, nil
}
func (a *archive) appendFeedback(id string, m Message) error {
	return a.put(fmt.Sprintf("documents/%s/feedback/%020d-%s.json", id, time.Now().UnixNano(), rand.Text()), m)
}
func (a *archive) feedback(id string) ([]Message, error) {
	if !docID.MatchString(id) {
		return nil, os.ErrNotExist
	}
	dir := "documents/" + id + "/feedback"
	names, err := a.entries(dir)
	if err != nil {
		return nil, err
	}
	out := []Message{}
	for _, name := range names[max(0, len(names)-100):] {
		data, err := a.ReadFile(dir + "/" + name)
		if err != nil {
			return nil, err
		}
		var m Message
		if err = json.Unmarshal(data, &m); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, nil
}
