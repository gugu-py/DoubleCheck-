package main

import (
	"archive/zip"
	"embed"
	"io"
	"io/fs"
	"strings"
	"time"
)

//go:embed skills/doublecheck/SKILL.md skills/doublecheck/references/*.md
var skillFiles embed.FS

func exportSkill(out io.Writer, bundle bool) error {
	if !bundle {
		text, err := skillFiles.ReadFile("skills/doublecheck/SKILL.md")
		if err != nil {
			return err
		}
		_, err = out.Write(text)
		return err
	}
	// Store the small Markdown files verbatim for reproducible release bytes.
	archive := zip.NewWriter(out)
	err := fs.WalkDir(skillFiles, "skills/doublecheck", func(name string, entry fs.DirEntry, err error) error {
		if err != nil || entry.IsDir() {
			return err
		}
		data, err := skillFiles.ReadFile(name)
		if err != nil {
			return err
		}
		header := &zip.FileHeader{Name: strings.TrimPrefix(name, "skills/"), Method: zip.Store}
		header.Modified = time.Date(1980, 1, 1, 0, 0, 0, 0, time.UTC)
		header.SetMode(0644)
		file, err := archive.CreateHeader(header)
		if err != nil {
			return err
		}
		_, err = file.Write(data)
		return err
	})
	if err != nil {
		return err
	}
	return archive.Close()
}
