// Bundle only PDF.js's built-in character maps, fonts and scan decoders.
// No worker fetches, external asset base URL or scripting runtime.
const files = import.meta.glob([
  '../../node_modules/pdfjs-dist/cmaps/*.bcmap',
  '../../node_modules/pdfjs-dist/standard_fonts/*.{pfb,ttf}',
  '../../node_modules/pdfjs-dist/wasm/{jbig2,openjpeg}.wasm',
], { exhaustive: true, eager: true, import: 'default', query: '?url&inline' });

const assets = new Map(Object.entries(files).map(([path, url]) => [path.split('/').pop(), url]));

export class EmbeddedPDFData {
  static licenses = import.meta.glob([
    '../../node_modules/pdfjs-dist/{cmaps,standard_fonts}/LICENSE*',
    '../../node_modules/pdfjs-dist/wasm/LICENSE*{JBIG2,OPENJPEG}',
  ], { exhaustive: true, eager: true, import: 'default', query: '?raw' });

  async fetch({ filename }) {
    const url = assets.get(filename);
    if (!url?.startsWith('data:')) throw new Error('缺少 PDF 内嵌资源');
    return Uint8Array.from(atob(url.split(',')[1]), c => c.charCodeAt(0));
  }
}
