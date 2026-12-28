import { renderText, resolveTextAnchor, textAnchor } from './text-content.js';
import './text.css';

// Painting never splits text nodes: one index serves both user and MCP marks,
// including ranges starting exactly at the boundary between two runs.
function indexText(body) {
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  const runs = [];
  let length = 0;
  while (walker.nextNode()) {
    const node = walker.currentNode;
    if (!node.length) continue;
    runs.push({ at: length, node });
    length += node.length;
  }
  function runAt(offset) {
    let lo = 0, hi = runs.length;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >>> 1;
      if (runs[mid].at <= offset) lo = mid;
      else hi = mid;
    }
    return runs[lo];
  }
  return ({ start, end }) => {
    const first = runAt(start), last = runAt(end - 1);
    const range = document.createRange();
    range.setStart(first.node, start - first.at);
    range.setEnd(last.node, end - last.at);
    return range;
  };
}

// CSS.highlights is document-wide. Share the named layers, removing only the
// ranges owned by this mount, even when two copies of one file are open.
const priority = { ai: 1, human: 2, focus: 3, find: 4 };
function highlight(layer, range) {
  const registry = window.CSS?.highlights;
  if (!registry || !window.Highlight) return () => {};
  const name = `dc-text-${layer}`;
  let group = registry.get(name);
  if (!group) {
    group = new window.Highlight();
    group.priority = priority[layer];
    registry.set(name, group);
  }
  group.add(range);
  return () => {
    group.delete(range);
    if (!group.size) registry.delete(name);
  };
}

function reveal(view, range, scale) {
  // Use the start line, not the union of a long multi-paragraph selection.
  const box = range.getClientRects?.()[0] ?? range.getBoundingClientRect();
  const port = view.getBoundingClientRect();
  view.scrollTop += box.top - port.top - port.height / 3;
  const scroller = range.startContainer.parentElement.closest('.tableScroll, pre');
  if (!scroller) return;
  const bounds = scroller.getBoundingClientRect();
  if (box.left < bounds.left || box.right > bounds.right) {
    // Client rects are zoomed pixels, scrollLeft belongs to the inner port.
    scroller.scrollLeft += (box.left - bounds.left - Math.max(12, (bounds.width - box.width) / 2)) / scale;
  }
}

export async function mount(ctx) {
  const { root, file, signal } = ctx;
  const response = await fetch(ctx.url, { signal });
  if (!response.ok) throw Error(`无法读取文件（HTTP ${response.status}）`);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const body = await renderText(file, bytes);
  signal.throwIfAborted();
  const view = document.createElement('div');
  view.className = 'dc-text';
  view.tabIndex = 0;
  view.append(body);
  const status = document.createElement('output');
  status.className = 'dc-text-count';
  root.append(view, status);

  const text = body.textContent, locate = indexText(body);
  const help = !window.CSS?.highlights || !window.Highlight ? '浏览器不支持文字高亮，请升级浏览器。'
    : body.classList.contains('dc-word') ? 'Word 文本预览，不显示嵌入对象。划选文字添加标注。'
    : '划选文字添加标注，点击高亮定位。批注见顶部「标注」。';
  ctx.hint(help);
  let marks = [], scale = 1, frame;
  let query = '', hits = [], current = 0, clearFind;

  function capture() {
    const selection = window.getSelection();
    if (signal.aborted || !selection?.rangeCount || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!body.contains(range.commonAncestorContainer)) return;
    const before = document.createRange();
    before.selectNodeContents(body);
    before.setEnd(range.startContainer, range.startOffset);
    // Selection.toString() may synthesize whitespace between blocks/cells.
    const start = before.toString().length, quote = range.toString();
    if (!quote.trim()) return;
    selection.removeAllRanges();
    ctx.add(textAnchor(start, quote));
  }
  view.addEventListener('pointerup', () => {
    // Let the selection settle and the following click see the drag selection.
    window.cancelAnimationFrame(frame);
    frame = window.requestAnimationFrame(capture);
  }, { signal });
  view.addEventListener('keyup', e => { if (e.key === 'Shift') capture(); }, { signal });
  function hitTest(e) {
    return marks.find(({ range }) => Array.from(range.getClientRects()).some(rect =>
      e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom));
  }
  let hovered = null;
  function hover(id = null) {
    if (id === hovered) return;
    hovered = id;
    ctx.hover?.(id);
  }
  view.addEventListener('pointermove', e => {
    if (!e.buttons && e.pointerType !== 'touch') hover(hitTest(e)?.id);
  }, { signal });
  for (const type of ['pointerdown', 'pointerleave', 'pointercancel']) {
    view.addEventListener(type, () => hover(), { signal });
  }
  body.addEventListener('click', e => {
    if (!window.getSelection().isCollapsed) return;
    const hit = hitTest(e);
    if (hit) ctx.select(hit.id);
  }, { signal });
  signal.addEventListener('abort', () => {
    if (frame !== undefined) window.cancelAnimationFrame(frame);
    marks.forEach(mark => mark.clear());
    clearFind?.();
    view.remove();
    status.remove();
  }, { once: true });

  return {
    paint(items, selectedId) {
      if (signal.aborted) return;
      marks.forEach(mark => mark.clear());
      marks = [];
      const errors = new Set();
      for (const { anchor, id, author } of items) {
        let resolved;
        try { resolved = resolveTextAnchor(text, anchor); }
        catch (error) { errors.add(error.message); continue; }
        const range = locate(resolved);
        const layer = id === selectedId ? 'focus' : author === 'ai' ? 'ai' : 'human';
        marks.push({ id, range, priority: priority[layer], clear: highlight(layer, range) });
      }
      marks.sort((a, b) => b.priority - a.priority);
      ctx.hint(errors.size ? [...errors].join(' ') : help);
    },
    jump({ anchor }) {
      if (signal.aborted) return;
      let resolved;
      try { resolved = resolveTextAnchor(text, anchor); }
      catch (error) { ctx.hint(error.message); return; }
      reveal(view, locate(resolved), scale);
    },
    zoom(value) {
      scale = value;
      body.style.zoom = String(value);
    },
    find(input, step) {
      if (signal.aborted) return;
      clearFind?.();
      clearFind = null;
      if (query !== input) {
        query = input;
        const literal = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'giu');
        hits = query ? Array.from(text.matchAll(literal), m => m.index) : [];
        current = step < 0 ? hits.length - 1 : 0;
      } else if (hits.length) current = (current + step + hits.length) % hits.length;
      status.textContent = !query ? '' : hits.length ? `${current + 1} / ${hits.length}` : '未找到';
      if (!hits.length) return;
      const start = hits[current];
      const range = locate({ start, end: start + query.length });
      clearFind = highlight('find', range);
      reveal(view, range, scale);
    },
  };
}
