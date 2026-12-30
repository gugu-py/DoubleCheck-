package main

import (
	"context"
	"crypto/rand"
	"embed"
	"errors"
	"flag"
	"fmt"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

//go:embed dist/workspace.html dist/licenses.md
var ui embed.FS

var version = "dev"

type server struct {
	origin, prefix string
	workspace      *workspace
	open           bool
	launch         sync.Once
	// CLI receives one snapshot, never an authorized parent directory.
	filename string
	markdown []byte
}

func (s *server) url() string { return s.origin + s.prefix }
func (s *server) show() {
	if s.open {
		s.launch.Do(func() { openBrowser(s.url()) })
	}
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
func main() {
	noOpen := flag.Bool("no-open", false, "return a URL without launching the browser")
	var root string
	flag.Func("root", "pin MCP to one project `directory` (required for -project)", func(path string) error {
		if path == "" {
			return errors.New("empty project directory")
		}
		root = path
		return nil
	})
	project := flag.Bool("project", false, "open the project in a browser without MCP")
	showVersion := flag.Bool("version", false, "print version and exit")
	showSkill := flag.Bool("skill", false, "print the matching doublecheck SKILL.md and exit")
	showZip := flag.Bool("skill-zip", false, "write the complete installable Skill ZIP to stdout and exit")
	licenses := flag.Bool("licenses", false, "print bundled browser and evidence dependency licenses")
	flag.Parse()
	if *showSkill || *showZip {
		if err := exportSkill(os.Stdout, *showZip); err != nil {
			log.Fatal(err)
		}
		return
	}
	if *licenses {
		text, err := ui.ReadFile("dist/licenses.md")
		if err != nil {
			log.Fatal(err)
		}
		fmt.Print(string(text))
		return
	}
	if *showVersion {
		fmt.Println(version)
		return
	}
	if flag.NArg() > 1 || flag.NArg() > 0 && *project {
		log.Fatal("use -root DIR [-project] or a single Markdown file")
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		log.Fatal(err)
	}
	s := &server{origin: "http://" + ln.Addr().String(), open: !*noOpen, prefix: "/p/" + rand.Text() + "/"}
	if flag.NArg() == 1 {
		data, err := os.ReadFile(flag.Arg(0))
		if err != nil {
			log.Fatal(err)
		}
		s.filename = filepath.Base(flag.Arg(0))
		if mediaType(s.filename) != formats[".md"] {
			s.filename += ".md"
		}
		s.markdown = data
	} else if root != "" {
		dir, err := os.OpenRoot(root)
		if err != nil {
			log.Fatal(err)
		}
		defer dir.Close()
		s.workspace = &workspace{Root: dir}
	} else if *project {
		log.Fatal("-project requires -root DIR")
	}
	projects := &registry{origin: s.origin, open: s.open}
	defer projects.close()
	if s.workspace != nil || flag.NArg() == 1 {
		projects.fixed = s
		projects.mux.Handle(s.prefix, s.handler())
	}
	srv := http.Server{Handler: &projects.mux, ReadTimeout: 60 * time.Second, ReadHeaderTimeout: 5 * time.Second}
	go func() {
		if err := srv.Serve(ln); !errors.Is(err, http.ErrServerClosed) {
			log.Fatal(err)
		}
	}()
	defer srv.Close()
	if *project || flag.NArg() == 1 {
		fmt.Println(s.url())
		s.show()
		select {}
	}
	if err := projects.mcpServer().Run(context.Background(), &mcp.StdioTransport{}); err != nil {
		log.Fatal(err)
	}
}
