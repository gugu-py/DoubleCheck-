export const roles = { deliverable: '交付物', source: '原件' };
export const basename = file => file.split('/').pop();
export const format = file => {
  const ext = file.split('.').pop().toLowerCase();
  if (ext === 'xlsx') return 'excel';
  if (ext === 'pdf') return 'pdf';
  return ['png', 'jpg', 'jpeg', 'gif', 'webp'].includes(ext) ? 'image' : 'text';
};
export const same = (a, b) => a && b && a.role === b.role && a.hash === b.hash;
export const warning = { changed: '文件已变更', missing: '文件缺失' };

// Paths are aliases, not identities. Never apply coordinates to replacement bytes.
export function resolve(documents, point) {
  const matches = documents.filter(d => same(d, point));
  const usable = matches.filter(d => d.status === 'ok');
  const exact = d => d.file === point.file;
  return usable.find(exact) ?? usable[0] ?? matches.find(exact) ?? matches[0];
}

export function locationOf({ kind, page, sheet, range, start, end, boxes }) {
  if (kind === 'pdf') return `第 ${page} 页`;
  if (kind === 'cells') return `${sheet} · ${range}`;
  if (kind === 'image') return `图片区域 ${boxes[0].slice(0, 2).map(n => Math.round(n * 100) + '%').join(', ')}`;
  return end == null ? '引文' : `文字 ${start ?? 0}–${end}`;
}

export function endpoint({ file, role, hash, anchor }) {
  return { file, role, hash, anchor };
}

// The same annotation ID selects both ends, even when the two panes show
// identical bytes. Only the role determines which anchor to paint.
export function project(notes, doc) {
  const marks = [];
  for (const note of notes) {
    const point = same(doc, note) ? note : note.reference;
    if (!same(doc, point)) continue;
    const { id, author, comment } = note;
    marks.push({ id, author, comment, anchor: point.anchor });
  }
  return marks;
}

export function payload(draft, copy) {
  const value = endpoint(draft);
  if (draft.id && !copy) value.id = draft.id;
  if (draft.comment.trim()) value.comment = draft.comment.trim();
  if (draft.reference) value.reference = endpoint(draft.reference);
  return value;
}

export async function request(path, options) {
  const response = await fetch(path, { cache: 'no-store', ...options });
  if (!response.ok) {
    const message = await response.text();
    throw Object.assign(new Error(message || `HTTP ${response.status}`), { status: response.status });
  }
  return response.json();
}
