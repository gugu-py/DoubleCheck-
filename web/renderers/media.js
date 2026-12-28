// PDF pages and decoded images share the same top-left, unit-square space.
const unit = n => Math.max(0, Math.min(1, n));

export function point({ left, top, width, height }, x, y) {
  return [unit((x - left) / width), unit((y - top) / height)];
}

export function rectangle([x, y], [right, bottom]) {
  const w = Math.abs(right - x), h = Math.abs(bottom - y);
  if (w > 0 && h > 0) return [Math.min(x, right), Math.min(y, bottom), w, h];
}

export function textBoxes(page, rects) {
  // A range spanning entire PDF.js text runs can report both the span and
  // its text node. Do not double-tint identical rectangles.
  const boxes = new Map();
  for (const { left, top, right, bottom } of rects) {
    const box = rectangle(point(page, left, top), point(page, right, bottom));
    if (box) boxes.set(box.join(','), box);
  }
  return [...boxes.values()];
}

export function imageBox({ x, y, w, h }, { naturalWidth, naturalHeight }) {
  const bounds = { left: 0, top: 0, width: naturalWidth, height: naturalHeight };
  return rectangle(point(bounds, x, y), point(bounds, x + w, y + h));
}

export function imageAnnotation({ id, anchor }, { naturalWidth, naturalHeight }) {
  const [left, top, width, height] = anchor.boxes[0];
  const x = left * naturalWidth, y = top * naturalHeight;
  const w = width * naturalWidth, h = height * naturalHeight;
  const bounds = { minX: x, minY: y, maxX: x + w, maxY: y + h };
  const selector = { type: 'RECTANGLE', geometry: { x, y, w, h, bounds, rot: 0 } };
  return { id, bodies: [], target: { annotation: id, selector } };
}

export function center([x, y, w, h]) {
  return [x + w / 2, y + h / 2];
}

export function ink(mark, selected) {
  if (mark.id === selected) return { stroke: '#008165', fill: '#11d49a' };
  return mark.author === 'ai' ? { stroke: '#1762df', fill: '#457bff' }
    : { stroke: '#b57600', fill: '#ffc324' };
}
