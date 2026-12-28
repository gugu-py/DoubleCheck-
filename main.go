package main

import (
	"context"
	"crypto/rand"
	"embed"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

//go:embed dist
var ui embed.FS

// Release builds set this from package.json using -ldflags.
var version = "dev"

type Source struct {
	ID    string `json:"id" jsonschema:"Unique ASCII filename or identifier for Markdown links"`
	Title string `json:"title,omitempty"`
	Text  string `json:"text,omitempty" jsonschema:"Plain source text"`
	Path  string `json:"path,omitempty" jsonschema:"PDF or image path relative to the explicitly configured root"`
}
type Input struct {
	Markdown string   `json:"markdown" jsonschema:"Plain Markdown. Optional links to sources: [label](#sourceID)"`
	Prompt   string   `json:"prompt,omitempty" jsonschema:"Original user request, preferred for requirements. Link with #prompt"`
	Sources  []Source `json:"sources,omitempty"`
}
type Link struct {
	ID  string `json:"id"`
	URL string `json:"url"`
}
type Message struct {
	Text   string   `json:"text"`
	Quotes []string `json:"quotes"`
}
type document struct {
	input    Input
	files    map[string][]byte
	names    map[string]string
	messages []Message
}
type server struct {
	mu     sync.Mutex
	docs   map[string]*document
	order  []string
	origin string
	root   *os.Root
	open   bool
	store  *archive
}

func (s *server) sessionLabel() string {
	if s.store == nil {
		return ""
	}
	id := s.store.session
	return "ID · " + id[:min(8, len(id))]
}

// Only the last eight documents stay in memory. Older MCP documents can be
// reopened from the index in this server's session.
func (s *server) cache(id string, d *document) {
	s.docs[id] = d
	s.order = append(s.order, id)
	if len(s.order) > 8 {
		delete(s.docs, s.order[0])
		s.order = s.order[1:]
	}
}
func (s *server) lookup(id string) *document {
	s.mu.Lock()
	defer s.mu.Unlock()
	d := s.docs[id]
	if d == nil && s.store != nil {
		var err error
		d, err = s.store.load(id)
		if err != nil {
			return nil
		}
		s.cache(id, d)
	}
	return d
}
func (s *server) messages(id string, d *document) ([]Message, error) {
	if s.store != nil {
		return s.store.feedback(id)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]Message{}, d.messages...), nil
}

var validID = regexp.MustCompile(`^[A-Za-z0-9_][A-Za-z0-9._-]{0,100}$`)
var formats = map[string]string{".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".gif": "image/gif"}

func (s *server) publish(in Input) (Link, error) {
	if strings.TrimSpace(in.Markdown) == "" {
		return Link{}, errors.New("markdown is required")
	}
	d := &document{files: map[string][]byte{}, names: map[string]string{}, messages: []Message{}}
	seen := map[string]bool{"prompt": true, "summary": true}
	remaining := int64(32<<20) - int64(len(in.Markdown)+len(in.Prompt))
	for i, a := range in.Sources {
		if !validID.MatchString(a.ID) || seen[a.ID] || (a.Text == "") == (a.Path == "") {
			return Link{}, errors.New("use a unique source id and either text or path")
		}
		seen[a.ID] = true
		remaining -= int64(len(a.Text))
		if a.Path == "" {
			continue
		}
		if s.root == nil {
			return Link{}, errors.New("local attachments require -root DIR")
		}
		ext := strings.ToLower(filepath.Ext(a.Path))
		if formats[ext] == "" {
			return Link{}, errors.New("unsupported attachment")
		}
		f, err := s.root.Open(a.Path)
		if err != nil {
			return Link{}, err
		}
		info, err := f.Stat()
		if err != nil || !info.Mode().IsRegular() || info.Size() > remaining {
			f.Close()
			return Link{}, errors.New("invalid or oversized file")
		}
		data, err := io.ReadAll(io.LimitReader(f, remaining+1))
		f.Close()
		if err != nil {
			return Link{}, err
		}
		if http.DetectContentType(data) != formats[ext] {
			return Link{}, errors.New("attachment type mismatch")
		}
		remaining -= int64(len(data))
		d.files[a.ID] = data
		d.names[a.ID] = filepath.Base(a.Path)
		in.Sources[i].Path = ext
	}
	if remaining < 0 {
		return Link{}, errors.New("document exceeds 32 MiB")
	}
	d.input = in
	id := rand.Text()
	link := Link{id, s.origin + "/d/" + id + "/"}
	if s.store != nil {
		if err := s.store.save(id, d); err != nil {
			return Link{}, err
		}
	}
	s.mu.Lock()
	s.cache(id, d)
	s.mu.Unlock()
	if s.open {
		openBrowser(link.URL)
	}
	return link, nil
}
func openBrowser(url string) {
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", url)
	case "windows":
		cmd = exec.Command("rundll32", "url.dll,FileProtocolHandler", url)
	default:
		cmd = exec.Command("xdg-open", url)
	}
	go func() {
		if err := cmd.Run(); err != nil {
			log.Printf("open manually: %s", url)
		}
	}()
}
func (s *server) handler() http.Handler {
	mux := http.NewServeMux()
	assets, _ := fs.Sub(ui, "dist")
	mux.Handle("GET /static/", http.StripPrefix("/static/", http.FileServerFS(assets)))
	mux.HandleFunc("/d/{id}/{item...}", func(w http.ResponseWriter, r *http.Request) {
		id := r.PathValue("id")
		d := s.lookup(id)
		if d == nil {
			http.NotFound(w, r)
			return
		}
		item := r.PathValue("item")
		if r.Method == "POST" && item == "feedback" && r.Header.Get("Origin") == s.origin && r.Header.Get("Content-Type") == "application/json" {
			var m Message
			if json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536)).Decode(&m) != nil || strings.TrimSpace(m.Text) == "" && len(m.Quotes) == 0 {
				http.Error(w, "invalid feedback", 400)
				return
			}
			if s.store != nil {
				if err := s.store.appendFeedback(id, m); err != nil {
					http.Error(w, "cannot save feedback", 500)
					return
				}
			} else {
				s.mu.Lock()
				d.messages = append(d.messages, m)
				if len(d.messages) > 100 {
					d.messages = d.messages[1:]
				}
				s.mu.Unlock()
			}
			w.WriteHeader(204)
			return
		}
		if r.Method != "GET" {
			http.Error(w, "method not allowed", 405)
			return
		}
		switch item {
		case "":
			http.ServeFileFS(w, r, assets, "index.html")
		case "data":
			messages, err := s.messages(id, d)
			if err != nil {
				http.Error(w, "cannot load feedback", 500)
				return
			}
			w.Header().Set("Content-Type", "application/json")
			json.NewEncoder(w).Encode(struct {
				Input
				Session  string            `json:"session"`
				Names    map[string]string `json:"names"`
				Messages []Message         `json:"messages"`
			}{d.input, s.sessionLabel(), d.names, messages})
		default:
			if data, ok := d.files[strings.TrimPrefix(item, "file/")]; ok && strings.HasPrefix(item, "file/") {
				w.Header().Set("Content-Type", http.DetectContentType(data))
				w.Write(data)
				return
			}
			http.NotFound(w, r)
		}
	})
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if "http://"+r.Host != s.origin {
			http.Error(w, "invalid host", 403)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'")
		mux.ServeHTTP(w, r)
	})
}
func (s *server) mcpServer() *mcp.Server {
	agent := mcp.NewServer(&mcp.Implementation{Name: "doublecheck", Version: version}, nil)
	mcp.AddTool(agent, &mcp.Tool{Name: "show_markdown", Description: "Show Markdown in a local two-pane reader. Only markdown is required. Prefer wrapping a precise phrase: <dc ref=\"prompt#text@0,5\">phrase</dc> (UTF-16, exclusive end) or <dc ref=\"report#2@100,200,800,300\">amount</dc> (1-based page, left/top/right/bottom in thousandths). Use a trailing inline <!--dc:report#2@100,200,800,300--> for extra evidence. Return the URL."}, func(_ context.Context, _ *mcp.CallToolRequest, in Input) (*mcp.CallToolResult, Link, error) {
		l, err := s.publish(in)
		return nil, l, err
	})
	type query struct {
		ID string `json:"id"`
	}
	type feedback struct {
		Messages []Message `json:"messages"`
	}
	mcp.AddTool(agent, &mcp.Tool{Name: "read_feedback", Description: "Read user replies and quoted locations for an ID from show_markdown. Does not consume messages."}, func(_ context.Context, _ *mcp.CallToolRequest, q query) (*mcp.CallToolResult, feedback, error) {
		d := s.lookup(q.ID)
		if d == nil {
			return nil, feedback{}, errors.New("unknown or expired id")
		}
		messages, err := s.messages(q.ID, d)
		return nil, feedback{messages}, err
	})
	type listing struct {
		Session   string   `json:"session"`
		Documents []record `json:"documents"`
	}
	mcp.AddTool(agent, &mcp.Tool{Name: "list_documents", Description: "List archived documents and fresh local links for this session only."}, func(_ context.Context, _ *mcp.CallToolRequest, _ struct{}) (*mcp.CallToolResult, listing, error) {
		if s.store == nil {
			return nil, listing{}, errors.New("no archive")
		}
		entries, err := s.store.list(s.origin)
		return nil, listing{s.store.session, entries}, err
	})
	return agent
}
func main() {
	noOpen := flag.Bool("no-open", false, "return a URL without launching the browser")
	root := flag.String("root", "", "allow attachments under this directory")
	session := flag.String("session", "", "MCP session ID (defaults to DOUBLECHECK_SESSION_ID, PI_SESSION_ID or a fresh ID)")
	base := flag.String("sessions-dir", "", "parent directory for per-session MCP archives")
	showVersion := flag.Bool("version", false, "print version and exit")
	flag.Parse()
	if *showVersion {
		fmt.Println(version)
		return
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	s := &server{origin: "http://" + ln.Addr().String(), open: !*noOpen, docs: map[string]*document{}}
	if *root != "" {
		s.root, err = os.OpenRoot(*root)
		if err != nil {
			log.Fatal(err)
		}
		defer s.root.Close()
	}
	if flag.NArg() == 0 {
		if *session == "" {
			*session = defaultSession()
		}
		s.store, err = openArchive(*base, *session)
		if err != nil {
			log.Fatal(err)
		}
		defer s.store.Close()
	}
	srv := http.Server{Handler: s.handler(), ReadTimeout: 10 * time.Second, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	defer srv.Close()
	if flag.NArg() > 0 {
		data, err := os.ReadFile(flag.Arg(0))
		if err != nil {
			log.Fatal(err)
		}
		link, err := s.publish(Input{Markdown: string(data)})
		if err != nil {
			log.Fatal(err)
		}
		fmt.Println(link.URL)
		select {}
	}
	if err := s.mcpServer().Run(context.Background(), &mcp.StdioTransport{}); err != nil {
		log.Fatal(err)
	}
}
