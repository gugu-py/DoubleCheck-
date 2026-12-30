package main

import (
	"context"
	"errors"

	"github.com/modelcontextprotocol/go-sdk/mcp"
)

type Target struct {
	Workspace string `json:"workspace,omitempty" jsonschema:"Absolute project directory. Creates .dcheck if absent. Omit only for -root or an initialized MCP working directory. Never defaults to the last project."`
}

type Filter struct {
	Target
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
	p, err := s.workspace.load()
	if err != nil {
		return Reading{}, err
	}
	hash := ""
	if q.File != "" {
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

type WriteRequest struct {
	Target
	Changes
	BatchFile *string `json:"batch_file,omitempty" jsonschema:"Workspace-relative UTF-8 JSON file containing annotations and/or delete only. Instead of inline edits. Keep revision in this call."`
}

func (r *registry) mcpServer() *mcp.Server {
	agent := mcp.NewServer(&mcp.Implementation{Name: "doublecheck", Version: version}, nil)
	mcp.AddTool(agent, &mcp.Tool{Name: "open_workspace", Description: "Start here. Open or initialize the intended project directory. Returns current revision, reader URL and all supported document paths, without contents. Use the returned workspace and exact files entries on subsequent calls: keep every subdirectory prefix. Suggestions do not change the workspace."}, func(_ context.Context, _ *mcp.CallToolRequest, q Target) (*mcp.CallToolResult, WorkspaceInfo, error) {
		result, err := r.openWorkspace(q.Workspace)
		return nil, result, err
	})
	mcp.AddTool(agent, &mcp.Tool{Name: "read_annotations", Description: "Read annotations and current revision. An explicit workspace initializes a missing .dcheck. Optionally filter by author (human or ai) AND file. Check hashes before using historical locations. No file contents are returned."}, func(_ context.Context, _ *mcp.CallToolRequest, q Filter) (*mcp.CallToolResult, Reading, error) {
		if q.Author != "" && q.Author != "human" && q.Author != "ai" {
			return nil, Reading{}, errors.New("author must be human or ai")
		}
		if q.File != "" && !validFile(q.File) {
			return nil, Reading{}, errors.New("invalid relative file path")
		}
		s, err := r.resolve(q.Workspace)
		if err != nil {
			return nil, Reading{}, err
		}
		result, err := s.read(q)
		return nil, result, err
	})
	mcp.AddTool(agent, &mcp.Tool{Name: "write_annotations", Description: "Atomically create, replace or delete AI annotations only. Submit batch_file from resolve_evidence or inline annotations/delete, never both. Use exact relative paths from open_workspace and current revision from open_workspace or read_annotations; re-read and reconcile conflicts. Only annotate verified locations. Returns IDs in input order and local reader URL."}, func(_ context.Context, _ *mcp.CallToolRequest, c WriteRequest) (*mcp.CallToolResult, Receipt, error) {
		s, err := r.resolve(c.Workspace)
		if err != nil {
			return nil, Receipt{}, err
		}
		p, ids, err := s.workspace.submit(c)
		if err != nil {
			return nil, Receipt{}, err
		}
		s.show()
		return nil, Receipt{s.url(), p.Revision, ids}, nil
	})
	r.evidenceTools(agent)
	return agent
}
