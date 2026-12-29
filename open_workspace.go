package main

import (
	"fmt"
	"path/filepath"
	"strings"
)

type WorkspaceInfo struct {
	Workspace          string   `json:"workspace"`
	Initialized        bool     `json:"initialized" jsonschema:"True only if this call created .dcheck"`
	Revision           int      `json:"revision"`
	URL                string   `json:"url"`
	Files              []string `json:"files" jsonschema:"Exact relative file values for annotations and references"`
	NestedProjects     []string `json:"nested_projects,omitempty" jsonschema:"Relative directories containing their own .dcheck"`
	SuggestedWorkspace string   `json:"suggested_workspace,omitempty"`
	Guidance           string   `json:"guidance,omitempty"`
}

func (r *registry) openWorkspace(dir string) (WorkspaceInfo, error) {
	s, created, err := r.acquire(dir)
	if err != nil {
		return WorkspaceInfo{}, err
	}
	if r.fixed != nil {
		dir = s.workspace.Name()
	}
	// Use the caller's current path, not a cached name from before a rename.
	if dir == "" {
		dir = "."
	}
	resolved, err := filepath.EvalSymlinks(dir)
	if err != nil {
		return WorkspaceInfo{}, err
	}
	absolute, err := filepath.Abs(resolved)
	if err != nil {
		return WorkspaceInfo{}, err
	}
	p, err := s.workspace.load()
	if err != nil {
		return WorkspaceInfo{}, err
	}
	files, projects, err := s.workspace.inventory()
	if err != nil {
		return WorkspaceInfo{}, fmt.Errorf("cannot list the complete workspace: %w", err)
	}
	info := WorkspaceInfo{Workspace: absolute, Initialized: created, Revision: p.Revision, URL: s.url(), Files: files, NestedProjects: projects}
	switch {
	case len(projects) > 0 && r.fixed == nil:
		info.Guidance = "Nested .dcheck files found. To resume a nested project, open its directory explicitly. Otherwise keep the listed file paths unchanged."
		if len(projects) == 1 {
			info.SuggestedWorkspace = filepath.Join(absolute, filepath.FromSlash(projects[0]))
		}
	case len(files) == 0:
		info.Guidance = "No supported documents found. Check the project directory or add documents and call open_workspace again."
	case created && len(projects) == 0:
		if first, _, nested := strings.Cut(files[0], "/"); nested {
			for _, file := range files[1:] {
				if !strings.HasPrefix(file, first+"/") {
					return info, nil
				}
			}
			info.SuggestedWorkspace = filepath.Join(absolute, first)
			info.Guidance = "All documents share a subdirectory. Keep the prefix in every file path unless you explicitly reopen the subdirectory as the intended project."
		}
	}
	return info, nil
}
