// The coordinate prefix is also the stable identity of a mark in feedback.
export function coord(r) {
  return r.page
    ? `${r.id}#${r.page}@${r.x},${r.y},${r.r},${r.b}`
    : `${r.id}#text@${r.start},${r.end}`;
}

export function quoteTarget(quote, notes, sources) {
  const [key] = quote.split(" ", 1);
  const note = notes.find((n) => coord(n) === key);
  if (note) return note;
  const match = /^([\w.-]+)#(text|\d+)@([\d,]+)$/.exec(key);
  if (!match) return;
  const [, id, kind, points] = match;
  if (id !== "summary" && !sources.some((s) => s.id === id)) return;
  const [x, y, r, b] = points.split(",").map(Number);
  return kind === "text"
    ? { id, start: x, end: y }
    : { id, page: +kind, x, y, r, b };
}

// Store positions in thousandths of the page, independent of viewport zoom.
export function point({ clientX, clientY }, { left, top, width, height }) {
  const q = (n) => Math.max(0, Math.min(1000, Math.round(n * 1000)));
  return [q((clientX - left) / width), q((clientY - top) / height)];
}

export function rectangle({ x, y, r, b }) {
  return {
    x: Math.min(x, r),
    y: Math.min(y, b),
    r: Math.max(x, r),
    b: Math.max(y, b),
  };
}

export function regionStyle(mark) {
  const { x, y, r, b } = rectangle(mark);
  return `left:${x / 10}%;top:${y / 10}%;width:${(r - x) / 10}%;height:${(b - y) / 10}%`;
}
