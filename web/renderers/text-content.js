import MarkdownIt from 'markdown-it';
import { parseAsync, renderDocument } from 'docx-preview';

// Files are evidence, not navigation. Never give the browser an image URL (even
// a relative one can request a project endpoint), raw HTML, or an active link.
const md = new MarkdownIt({ html: false });
md.renderer.rules.image = (tokens, i) => md.utils.escapeHtml(tokens[i].content || '〔图片〕');
md.renderer.rules.link_open = () => '<span class="dc-link">';
md.renderer.rules.link_close = () => '</span>';

const wordOptions = {
  ignoreWidth: true, ignoreHeight: true, ignoreFonts: true,
  renderAltChunks: false, renderComments: false, experimental: false,
};

// docx-preview 0.3.7 creates elements in the live document even when rendering
// to a detached container. Prune resource loaders and its symbol innerHTML sink
// BEFORE rendering, including in headers, footers and notes.
const resources = new Set(['drawing', 'image', 'vmlPicture', 'vmlElement', 'altChunk']);
function prepareWord(node) {
  if (!node?.children) return;
  node.children = node.children.filter(child => !resources.has(child.type));
  for (const child of node.children) {
    if (child.type === 'symbol' && !/^[a-f\d]{1,6}$/i.test(child.char)) child.char = 'FFFD';
    if (child.type === 'hyperlink') child.type = 'smartTag'; // inert inline container
    prepareWord(child);
  }
}

// Retain structure and simple emphasis, not arbitrary CSS, IDs or attributes.
// In particular, never attach docx-preview's stylesheet container to the page.
const wordTags = new Set('section article header footer p span br wbr sup sub ol li table colgroup col tr td'.split(' '));
const emphasis = {
  fontWeight: /^(bold|normal)$/, fontStyle: /^(italic|normal)$/,
  textDecoration: /^(underline|line-through)$/, textAlign: /^(left|center|right|justify)$/,
  direction: /^rtl$/,
};
function copyWord(node, parent) {
  if (node.nodeType === 3) {
    parent.append(node.data);
    return;
  }
  if (node.nodeType !== 1 || node.style?.display === 'none') return;
  let target = parent;
  if (wordTags.has(node.localName)) {
    target = document.createElement(node.localName);
    if (node.localName === 'td') {
      if (node.colSpan > 1) target.colSpan = node.colSpan;
      if (node.rowSpan > 1) target.rowSpan = node.rowSpan;
    }
    for (const [key, allowed] of Object.entries(emphasis)) {
      if (allowed.test(node.style[key])) target.style[key] = node.style[key];
    }
    if (node.localName === 'p') {
      if (node.matches('.docx_title, .docx_heading1')) target.className = 'dc-title';
      else if (node.matches('.docx_heading2, .docx_heading3')) target.className = 'dc-heading';
      else if (node.matches('[class*="docx-num-"]')) target.className = 'dc-item';
    }
    parent.append(target);
  } else if (node.namespaceURI === 'http://www.w3.org/1998/Math/MathML') {
    target = document.createElementNS(node.namespaceURI, node.localName);
    parent.append(target);
  }
  for (const child of node.childNodes) copyWord(child, target);
}

async function renderWord(bytes, body) {
  const word = await parseAsync(bytes, wordOptions);
  for (const part of word.parts) {
    prepareWord(part.body);
    prepareWord(part.rootElement);
    part.notes?.forEach(prepareWord);
  }
  // No theme or style interpolation, web fonts or picture bullets.
  word.themePart = word.stylesPart = word.numberingPart = null;
  const page = document.createElement('div');
  await renderDocument(word, page, document.createElement('div'), wordOptions);
  copyWord(page.querySelector('.docx-wrapper'), body);
}

// This detached body is the single coordinate space for the pane and the Node
// harness. Never insert controls or synthetic inter-paragraph separators here.
export async function renderText(file, bytes) {
  const word = /\.docx$/i.test(file);
  const body = document.createElement(word ? 'div' : 'article');
  body.className = word ? 'dc-word' : 'dc-markdown';
  if (word) await renderWord(bytes, body);
  else body.innerHTML = md.render(new TextDecoder().decode(bytes));
  for (const table of body.querySelectorAll('table')) {
    const port = document.createElement('div');
    port.className = 'tableScroll';
    port.tabIndex = 0;
    port.setAttribute('role', 'region');
    port.setAttribute('aria-label', '表格');
    table.replaceWith(port);
    port.append(table);
  }
  return body;
}

// The API caps quotes by UTF-8 byte count. Never store a partial guard.
export function textAnchor(start, quote) {
  const result = { kind: 'text', start, end: start + quote.length };
  if (quote.length <= 65536 && new TextEncoder().encode(quote).length <= 65536) result.quote = quote;
  return result;
}

export function locateQuote(text, quote) {
  const start = typeof quote === 'string' && quote.trim() ? text.indexOf(quote) : -1;
  if (start < 0) return { status: 'missing' };
  if (text.indexOf(quote, start + 1) !== -1) return { status: 'ambiguous' };
  return { status: 'resolved', start, end: start + quote.length };
}

export function resolveTextAnchor(text, anchor) {
  // Go omitempty also elides a legitimate start: 0 on an explicit range.
  const { kind, start = 0, end = 0, quote } = anchor;
  if (kind !== 'text') throw Error('标注类型与文档不符。');
  if (start === 0 && end === 0) {
    const match = locateQuote(text, quote);
    if (match.status === 'missing') throw Error('未找到完全匹配的引文。');
    if (match.status === 'ambiguous') throw Error('引文有多处匹配，请补充上下文或指定偏移。');
    return { kind, start: match.start, end: match.end, quote };
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end || end > text.length) {
    throw Error('标注超出正文范围。');
  }
  if (quote !== undefined && text.slice(start, end) !== quote) throw Error('引文与指定位置的正文不符。');
  return { kind, start, end, quote };
}
