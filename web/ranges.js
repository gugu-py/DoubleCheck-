// Offsets count rendered UTF-16 text, never UI citation labels.
function nodes(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT),
    out = [];
  while (w.nextNode())
    if (!w.currentNode.parentElement.closest("button")) out.push(w.currentNode);
  return out;
}
export function measure(root, range) {
  const before = range.cloneRange();
  before.selectNodeContents(root);
  before.setEnd(range.startContainer, range.startOffset);
  const textOf = (r) => {
    const f = r.cloneContents();
    f.querySelectorAll("button").forEach((el) => el.remove());
    return f.textContent;
  };
  const start = textOf(before).length,
    text = textOf(range);
  return { start, end: start + text.length, text };
}
export function scrollToText(viewer, root, mark, onlyIfOutside = false) {
  const range = locate(root, mark);
  if (!range) return;
  const bounds = range.getBoundingClientRect();
  const viewport = viewer.getBoundingClientRect();
  const scroller = range.startContainer.parentElement.closest('.tableScroll, pre') || viewer;
  const box = scroller.getBoundingClientRect();
  if (bounds.left < box.left || bounds.right > box.right) {
    scroller.scrollLeft += bounds.left - box.left - Math.max(16, (box.width - bounds.width) / 2);
  }
  const header = viewer.querySelector('.spreadsheet thead')?.getBoundingClientRect().height || 0;
  if (onlyIfOutside && bounds.top >= viewport.top + header && bounds.bottom <= viewport.bottom) return;
  viewer.scrollTop += bounds.top - viewport.top - (onlyIfOutside ? 80 : 100);
}

export function locate(root, { start, end }) {
  if (!root) return null;
  const range = document.createRange();
  let at = 0;
  for (const node of nodes(root)) {
    const next = at + node.length;
    if (start >= at && start < next) range.setStart(node, start - at);
    if (end > at && end <= next) {
      range.setEnd(node, end - at);
      return range;
    }
    at = next;
  }
  return null;
}
