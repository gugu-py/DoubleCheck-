// One result per matching line; offsets use the same UTF-16 coordinates as annotations.
export function findFields(sources, fields, pages, input) {
  const q = input.trim().toLowerCase(),
    results = [];
  for (const src of sources) {
    const { id, title, name, text } = src;
    if (!q || [title, name, id].some((s) => s?.toLowerCase().includes(q)))
      results.push({ id, label: title, hint: name || id, file: true });
    if (!q) continue;
    for (const f of fields)
      if (f.id === id && f.label.toLowerCase().includes(q))
        results.push({ ...f, hint: title + (f.page ? " · P." + f.page : "") });
    if (text) {
      const regex = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
      for (const match of text.matchAll(regex)) {
        const start = match.index,
          end = start + match[0].length;
        results.push({
          id,
          start,
          end,
          label: text.slice(Math.max(start - 16, 0), end + 26),
          hint: title,
        });
        if (results.length >= 100) break;
      }
    }
    for (const row of Object.hasOwn(pages, id) ? pages[id] : []) {
      if (results.length >= 100) break;
      if (
        row.label
          .toLowerCase()
          .replace(/\s/g, "")
          .includes(q.replace(/\s/g, ""))
      )
        results.push({ ...row, id, hint: title + " · P." + row.page });
    }
  }
  if (q)
    results.sort(
      (a, b) =>
        Number(b.label.toLowerCase() === q) -
        Number(a.label.toLowerCase() === q),
    );
  return results.slice(0, 100);
}
