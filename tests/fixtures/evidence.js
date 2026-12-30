import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { textBoxes } from '../../web/renderers/media.js';

export const report = `🚕确认

确认

| 项目 | 金额 |
| --- | --- |
| A | *合计* 120 元 |
`;

export async function wordEvidence(amount = 120) {
  const zip = new JSZip();
  zip.file('_rels/.rels', `<Relationships><Relationship Id="doc"
    Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument"
    Target="word/document.xml"/></Relationships>`);
  zip.file('word/document.xml', `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
    <w:body><w:p><w:r><w:t>原件金额</w:t></w:r>
    <w:r><w:rPr><w:b/></w:rPr><w:t xml:space="preserve"> ${amount} 元</w:t></w:r></w:p></w:body>
  </w:document>`);
  return zip.generateAsync({ type: 'nodebuffer' });
}

// Same two lines on both pages. Crop origin (20,40), visible size 400 x 600.
// At 20pt Courier each five-character run spans 60pt. Use a fixed 20pt
// selection band from 4pt below the baseline to 16pt above it, not ink bounds.
export function pdfEvidence(stream = 'BT /F1 20 Tf 100 520 Td (TOTAL) Tj 0 -60 Td (12000) Tj ET\n',
  font = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>', extra = []) {
  const page = `/Type /Page /Parent 2 0 R /MediaBox [0 0 500 700] /CropBox [20 40 420 640]
    /Resources << /Font << /F1 5 0 R >> >> /Contents 6 0 R`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 4 0 R] /Count 2 >>',
    `<< ${page} >>`, `<< ${page} /Rotate 90 >>`,
    font, `<< /Length ${stream.length} >>\nstream\n${stream}endstream`, ...extra,
  ];
  let pdf = '%PDF-1.4\n';
  const entries = objects.map((obj, i) => {
    const offset = String(pdf.length).padStart(10, '0');
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
    return `${offset} 00000 n \n`;
  });
  const size = objects.length + 1;
  return Buffer.from(pdf + `xref\n0 ${size}\n0000000000 65535 f \n${entries.join('')}trailer\n<< /Size ${size} /Root 1 0 R >>\nstartxref\n${pdf.length}\n%%EOF`);
}

// Embedded Unicode mapping for three explicitly positioned CIDs: 本期款.
export function chinesePDF() {
  const cmap = `begincmap
1 begincodespacerange
<0000> <FFFF>
endcodespacerange
3 beginbfchar
<0001> <672C>
<0002> <671F>
<0003> <6B3E>
endbfchar
endcmap\n`;
  return pdfEvidence('BT /F1 20 Tf 100 520 Td <0001> Tj 20 0 Td <0002> Tj 20 0 Td <0003> Tj ET\n',
    '<< /Type /Font /Subtype /Type0 /BaseFont /Demo /Encoding /Identity-H /DescendantFonts [7 0 R] /ToUnicode 8 0 R >>',
    ['<< /Type /Font /Subtype /CIDFontType2 /BaseFont /Demo /DW 1000 /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> >>',
      `<< /Length ${cmap.length} >>\nstream\n${cmap}endstream`]);
}

export const upright = { kind: 'pdf', page: 1, quote: 'TOTAL\n12000',
  boxes: [[.2, 104/600, .15, 20/600], [.2, 164/600, .15, 20/600]] };
export const rotated = { kind: 'pdf', page: 2, quote: upright.quote,
  boxes: [[476/600, .2, 20/600, .15], [416/600, .2, 20/600, .15]] };

// Independently project the parsed runs through PDF.js and the reader's
// normalization. This oracle is specific to the fixture's horizontal Courier.
export async function checkPlacement(bytes, anchors) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true });
  try {
    const doc = await task.promise;
    for (const anchor of anchors) {
      const page = await doc.getPage(anchor.page);
      const view = page.getViewport({ scale: 1 });
      const runs = (await page.getTextContent()).items.filter(item => item.str);
      assert.equal(runs.map(item => item.str).join('\n'), anchor.quote);
      const rects = runs.map(({ transform, width }) => {
        const [, , , , x, y] = transform;
        const [x1, y1, x2, y2] = view.convertToViewportRectangle([x, y - 4, x + width, y + 16]);
        return { left: Math.min(x1, x2), top: Math.min(y1, y2), right: Math.max(x1, x2), bottom: Math.max(y1, y2) };
      });
      const boxes = textBoxes({ left: 0, top: 0, width: view.width, height: view.height }, rects);
      assert.equal(anchor.boxes.length, boxes.length);
      boxes.forEach((box, i) => box.forEach((value, j) => {
        assert.ok(Math.abs(value - anchor.boxes[i][j]) < 1e-6,
          `misplaced evidence on page ${anchor.page}, line ${i + 1}, coordinate ${j}: expected ${value}, got ${anchor.boxes[i][j]}`);
      }));
    }
  } finally {
    await task.destroy();
  }
}
