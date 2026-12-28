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
	"runtime"
	"sync"
	"time"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

//go:embed dist
var ui embed.FS

var version = "dev"

type server struct {
	origin, prefix string
	workspace      *workspace
	open           bool
	launch         sync.Once
	// Standalone CLI preview is separate from project mode. No MCP archive.
	markdown string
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
	root := flag.String("root", "", "authorized project directory (required for MCP and -project)")
	project := flag.Bool("project", false, "open the project in a browser without MCP")
	showVersion := flag.Bool("version", false, "print version and exit")
	licenses := flag.Bool("licenses", false, "print bundled browser dependency licenses")
	flag.Parse()
	if *licenses {
		for _, name := range []string{"dist/production-licenses.md", "dist/workspace-licenses.md"} {
			text, err := ui.ReadFile(name)
			if err != nil {
				log.Fatal(err)
			}
			fmt.Println(string(text))
		}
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
		s.prefix = "/d/" + rand.Text() + "/"
		s.markdown = string(data)
	} else {
		if *root == "" {
			log.Fatal("set -root DIR to authorize a project workspace")
		}
		dir, err := os.OpenRoot(*root)
		if err != nil {
			log.Fatal(err)
		}
		defer dir.Close()
		s.workspace = &workspace{dir}
	}
	srv := http.Server{Handler: s.handler(), ReadTimeout: 60 * time.Second, ReadHeaderTimeout: 5 * time.Second}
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
	if err := s.mcpServer().Run(context.Background(), &mcp.StdioTransport{}); err != nil {
		log.Fatal(err)
	}
}
