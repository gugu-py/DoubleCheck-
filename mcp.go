package main

import (
	"context"
	"errors"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type Filter struct {
	Author string `json:"author,omitempty" jsonschema:"human or ai; omit for both"`
	File   string `json:"file,omitempty" jsonschema:"Workspace-relative path. Matches either end of a reference, including identical copies and prior versions of this path."`
}
type Reading struct {
	URL         string       `json:"url"`
	Revision    int          `json:"revision"`
	Annotations []Annotation `json:"annotations"`
}
type Receipt struct {
	URL      string   `json:"url"`
	Revision int      `json:"revision"`
	IDs      []string `json:"ids"`
}

func (s *server) read(q Filter) (Reading, error) {
	if q.Author != "" && q.Author != "human" && q.Author != "ai" {
		return Reading{}, errors.New("author must be human or ai")
	}
	p, err := s.workspace.load()
	if err != nil {
		return Reading{}, err
	}
	hash := ""
	if q.File != "" {
		if !validFile(q.File) {
			return Reading{}, errors.New("invalid relative file path")
		}
		hash, _ = s.workspace.fingerprint(q.File)
	}
	s.workspace.resolve(p)
	result := Reading{s.url(), p.Revision, []Annotation{}}
	matches := func(l *Location) bool {
		return l != nil && (q.File == "" || l.File == q.File || hash != "" && l.Hash == hash)
	}
	for _, a := range p.Annotations {
		if q.Author != "" && q.Author != a.Author {
			continue
		}
		if matches(&a.Location) || matches(a.Reference) {
			result.Annotations = append(result.Annotations, a)
		}
	}
	return result, nil
}
func (s *server) mcpServer() *mcp.Server {
	agent := mcp.NewServer(&mcp.Implementation{Name: "doublecheck", Version: version}, nil)
	mcp.AddTool(agent, &mcp.Tool{Name: "read_annotations", Description: "Read project annotations and current revision. Optionally filter by author (human or ai) AND file. Check hashes before using historical locations. No file contents are returned."}, func(_ context.Context, _ *mcp.CallToolRequest, q Filter) (*mcp.CallToolResult, Reading, error) {
		result, err := s.read(q)
		return nil, result, err
	})
	mcp.AddTool(agent, &mcp.Tool{Name: "write_annotations", Description: "Atomically create, replace or delete AI annotations only. Use harness file tools first. Supply current revision from read_annotations; re-read and reconcile conflicts. Only annotate verified locations. Returns IDs in input order and local reader URL."}, func(_ context.Context, _ *mcp.CallToolRequest, c Changes) (*mcp.CallToolResult, Receipt, error) {
		p, ids, err := s.workspace.write(c, "ai")
		if err != nil {
			return nil, Receipt{}, err
		}
		s.show()
		return nil, Receipt{s.url(), p.Revision, ids}, nil
	})
	return agent
}
