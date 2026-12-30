// Package evidence indexes document snapshots. It has no filesystem access
// or authority to publish annotations. The reader remains the final matcher.
package evidence

import (
	"archive/zip"
	"bytes"
	"encoding/xml"
	"errors"
	"io"
	"path"
	"slices"
	"strings"
	"unicode/utf16"
	"unicode/utf8"

	"github.com/yuin/goldmark"
	"github.com/yuin/goldmark/extension"
	"github.com/yuin/goldmark/parser"
	"github.com/yuin/goldmark/util"
	"golang.org/x/net/html"
)

type Document struct {
	Pages int
	PDF   bool
	Page  func(int) (*Page, error)
}

type Page struct {
	Text     string
	Headings []string
	boxes    func(start, end int) [][]float64
}

func Open(file string, data []byte) (*Document, error) {
	var p Page
	var err error
	switch strings.ToLower(path.Ext(file)) {
	case ".md":
		err = p.markdown(bytes.TrimPrefix(data, []byte("\xef\xbb\xbf")))
	case ".docx":
		p.Text, err = wordText(data)
	case ".pdf":
		return openPDF(data)
	default:
		return nil, errors.New("expected Markdown, DOCX or PDF")
	}
	if err != nil {
		return nil, err
	}
	return &Document{Pages: 1, Page: func(int) (*Page, error) { return &p, nil }}, nil
}

// Keep HTML whitespace, especially the newlines between Markdown table cells.
// Tokenization is local; it never loads link targets, images or styles.
func (p *Page) markdown(data []byte) error {
	// The reader sets html:false. Tags in the source are literal text.
	blocks := slices.DeleteFunc(parser.DefaultBlockParsers(), func(v util.PrioritizedValue) bool { return v.Value == parser.NewHTMLBlockParser() })
	inlines := slices.DeleteFunc(parser.DefaultInlineParsers(), func(v util.PrioritizedValue) bool { return v.Value == parser.NewRawHTMLParser() })
	md := goldmark.New(goldmark.WithParser(parser.NewParser(
		parser.WithBlockParsers(blocks...), parser.WithInlineParsers(inlines...),
		parser.WithParagraphTransformers(parser.DefaultParagraphTransformers()...),
	)), goldmark.WithExtensions(extension.Table, extension.Strikethrough))
	var buf bytes.Buffer
	if err := md.Convert(data, &buf); err != nil {
		return err
	}
	z := html.NewTokenizer(&buf)
	var text strings.Builder
	heading := 0
	for {
		switch z.Next() {
		case html.ErrorToken:
			if z.Err() != io.EOF {
				return z.Err()
			}
			p.Text = text.String()
			return nil
		case html.TextToken:
			text.Write(z.Text())
		case html.StartTagToken, html.SelfClosingTagToken, html.EndTagToken:
			t := z.Token()
			switch t.Data {
			case "img":
				alt := "〔图片〕"
				for _, a := range t.Attr {
					if a.Key == "alt" && a.Val != "" {
						alt = a.Val
					}
				}
				text.WriteString(alt)
			case "h1", "h2", "h3", "h4", "h5", "h6":
				if t.Type == html.StartTagToken {
					heading = text.Len()
				} else if len(p.Headings) < 32 {
					p.Headings = append(p.Headings, clip(text.String()[heading:], 100))
				}
			}
		}
	}
}

// Word runs and paragraphs have no implicit separators in reader textContent.
func wordText(data []byte) (string, error) {
	z, err := zip.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return "", err
	}
	f, err := z.Open("word/document.xml")
	if err != nil {
		return "", err
	}
	defer f.Close()
	d := xml.NewDecoder(f)
	var text strings.Builder
	for {
		tok, err := d.Token()
		if err == io.EOF {
			return text.String(), nil
		}
		if err != nil {
			return "", err
		}
		e, ok := tok.(xml.StartElement)
		if !ok {
			continue
		}
		switch e.Name.Local {
		case "drawing", "pict", "del", "object", "altChunk":
			if err := d.Skip(); err != nil {
				return "", err
			}
		case "t":
			var run string
			if err := d.DecodeElement(&run, &e); err != nil {
				return "", err
			}
			text.WriteString(run)
		}
	}
}

func units(s string) int {
	n := 0
	for _, r := range s {
		n += utf16.RuneLen(r)
	}
	return n
}

// byteAt converts only whole code points, never half a surrogate pair.
func byteAt(s string, offset int) int {
	for i, r := range s {
		if offset == 0 {
			return i
		}
		offset -= utf16.RuneLen(r)
		if offset < 0 {
			return -1
		}
	}
	if offset == 0 {
		return len(s)
	}
	return -1
}

func clip(s string, n int) string {
	for i := range s {
		if n == 0 {
			return s[:i]
		}
		n--
	}
	return s
}

type Hit struct {
	Start   int    `json:"start"`
	End     int    `json:"end"`
	Context string `json:"context"`
}

type Window struct {
	Text     string   `json:"text,omitempty"`
	Headings []string `json:"headings,omitempty"`
	Hits     []Hit    `json:"hits,omitempty"`
	Next     int      `json:"next,omitempty"`
}

func (p *Page) Inspect(query string, offset int) (Window, error) {
	var w Window
	start := byteAt(p.Text, offset)
	if start < 0 || len(query) > 1024 {
		return w, errors.New("invalid UTF-16 offset or query over 1024 bytes")
	}
	s := p.Text[start:]
	if query == "" {
		if offset == 0 {
			w.Headings = p.Headings
		}
		w.Text = clip(s, 1500)
		if len(w.Text) < len(s) {
			w.Next = offset + units(w.Text)
		}
		return w, nil
	}
	for {
		i := strings.Index(s, query)
		if i < 0 {
			break
		}
		if len(w.Hits) == 12 {
			w.Next = offset + units(s[:i])
			break
		}
		at := offset + units(s[:i])
		match := len(p.Text) - len(s) + i
		left := match
		for n := 0; n < 60 && left > 0; n++ {
			_, size := utf8.DecodeLastRuneInString(p.Text[:left])
			left -= size
		}
		w.Hits = append(w.Hits, Hit{at, at + units(query), p.Text[left:match] + query + clip(s[i+len(query):], 60)})
		_, size := utf8.DecodeRuneInString(s[i:])
		offset = at + units(s[i:i+size])
		s = s[i+size:]
	}
	return w, nil
}

// An optional unique context narrows a repeated quote without choosing an
// occurrence by guesswork. Both searches count overlapping matches.
func (p *Page) Locate(quote, context string) (start, end int, boxes [][]float64, status string) {
	if strings.TrimSpace(quote) == "" || len(quote) > 65536 || len(context) > 65536 {
		return 0, 0, nil, "invalid"
	}
	if p.boxes != nil && strings.TrimSpace(p.Text) == "" {
		return 0, 0, nil, "no-text-layer"
	}
	s := p.Text
	base := 0
	for _, target := range []string{context, quote} {
		if target == "" {
			continue
		}
		i := strings.Index(s, target)
		if i < 0 {
			return 0, 0, nil, "missing"
		}
		if strings.Contains(s[i+1:], target) {
			return 0, 0, nil, "ambiguous"
		}
		base += i
		s = target
	}
	if p.boxes != nil {
		return 0, 0, p.boxes(base, base+len(quote)), "review"
	}
	start = units(p.Text[:base])
	return start, start + units(quote), nil, "resolved"
}
