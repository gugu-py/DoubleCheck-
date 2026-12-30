package evidence

import (
	"bytes"
	"errors"
	"math"
	"strings"

	"github.com/ledongthuc/pdf"
)

// The parser reports malformed object streams by panicking, including during
// lazy page access. Isolate that failure to the requested document or page.
func pdfError(err *error) {
	if recover() != nil {
		*err = errors.New("malformed or unsupported PDF")
	}
}

func openPDF(data []byte) (doc *Document, err error) {
	defer pdfError(&err)
	r, err := pdf.NewReader(bytes.NewReader(data), int64(len(data)))
	if err != nil {
		return nil, errors.New("cannot open PDF")
	}
	return &Document{PDF: true, Pages: r.NumPage(), Page: func(n int) (page *Page, err error) {
		defer pdfError(&err)
		p := r.Page(n)
		if p.V.IsNull() {
			return nil, errors.New("missing PDF page")
		}
		return indexPDF(p), nil
	}}, nil
}

func inherited(v pdf.Value, key string) pdf.Value {
	for i := 0; i < 64 && !v.IsNull(); i++ {
		if x := v.Key(key); !x.IsNull() {
			return x
		}
		v = v.Key("Parent")
	}
	return pdf.Value{}
}

type line struct {
	start, end        int
	x, y, right, size float64
	known             bool
}

// Some PDFs give every CID glyph an explicit origin but no simple Widths
// array. Use consecutive origins for interior boundaries. The font's default
// advance at the end of the line is only a candidate, never proof of placement.
func indexPDF(p pdf.Page) *Page {
	defaults := map[string]float64{}
	for _, name := range p.Fonts() {
		f := p.Font(name)
		if f.V.Key("Encoding").Name() == "Identity-H" {
			_, font, _ := strings.Cut(f.BaseFont(), "+")
			if font == "" {
				font = f.BaseFont()
			}
			defaults[font] = f.V.Key("DescendantFonts").Index(0).Key("DW").Float64() / 1000
		}
	}
	var text strings.Builder
	var lines []line
	positions := map[int]float64{}
	var prevX float64
	for _, g := range p.Content().Text {
		if g.S == "" || g.S == "\n" || g.S == "\r" {
			continue
		}
		if len(lines) == 0 || math.Abs(lines[len(lines)-1].y-g.Y) > 0.5 {
			if len(lines) > 0 {
				text.WriteByte('\n')
			}
			lines = append(lines, line{start: text.Len(), x: g.X, y: g.Y, size: g.FontSize, known: true})
		}
		l := &lines[len(lines)-1]
		x, width := g.X, g.W
		if width == 0 && defaults[g.Font] > 0 {
			width = defaults[g.Font] * g.FontSize
			if text.Len() != l.start && (x <= prevX || x-prevX > 2*g.FontSize) {
				l.known = false
			}
			positions[text.Len()] = x
		}
		prevX = x
		text.WriteString(g.S)
		l.end = text.Len()
		// PDF's built-in Courier has a fixed 600-unit advance even when
		// the optional Widths array is absent.
		if width == 0 && g.Font == "Courier" {
			width = 0.6 * g.FontSize
			if x == l.x && l.right > x {
				x = l.right
			}
		}
		if !(width > 0 && g.FontSize > 0) || g.FontSize != l.size || x < l.x {
			l.known = false
		}
		l.right = math.Max(l.right, x+width)
	}
	box := inherited(p.V, "CropBox")
	if box.Len() != 4 {
		box = inherited(p.V, "MediaBox")
	}
	x0, y0 := box.Index(0).Float64(), box.Index(1).Float64()
	w, h := box.Index(2).Float64()-x0, box.Index(3).Float64()-y0
	rotation := int(inherited(p.V, "Rotate").Int64()%360+360) % 360
	return &Page{Text: text.String(), boxes: func(start, end int) [][]float64 {
		if !(w > 0 && h > 0) || rotation%90 != 0 {
			return nil
		}
		var boxes [][]float64
		for _, l := range lines {
			if l.end <= start || l.start >= end {
				continue
			}
			if !l.known || len(boxes) >= 4096 {
				return nil
			}
			var ok bool
			if start > l.start {
				if l.x, ok = positions[start]; !ok {
					return nil
				}
			}
			if end < l.end {
				if l.right, ok = positions[end]; !ok {
					return nil
				}
			}
			x, y := (l.x-x0)/w, 1-(l.y+0.8*l.size-y0)/h
			dx, dy := (l.right-l.x)/w, l.size/h
			for deg := 0; deg < rotation; deg += 90 {
				x, y, dx, dy = 1-y-dy, x, dy, dx
			}
			if !(x >= 0 && y >= 0 && dx > 0 && dy > 0 && x+dx <= 1 && y+dy <= 1) {
				return nil
			}
			boxes = append(boxes, []float64{x, y, dx, dy})
		}
		return boxes
	}}
}
