import { utils } from "xlsx";

// SheetJS coordinates are zero-based and both corners are inclusive.
export function rectangle(a, b) {
  return {
    s: { r: Math.min(a.r, b.r), c: Math.min(a.c, b.c) },
    e: { r: Math.max(a.r, b.r), c: Math.max(a.c, b.c) },
  };
}

export function contains(range, r, c) {
  return range && r >= range.s.r && r <= range.e.r && c >= range.s.c && c <= range.e.c;
}

export function decodeRange(address) {
  if (!/^[A-Z]{1,3}[1-9]\d{0,6}(:[A-Z]{1,3}[1-9]\d{0,6})?$/.test(address)) return;
  const range = utils.decode_range(address);
  const { s, e } = range;
  if (s.r <= e.r && s.c <= e.c && e.r < 1048576 && e.c < 16384) return range;
}

// Resolve overlapping references identically for painting and mouse clicks.
// Keep ranges compact even if an annotation covers the entire sheet.
export function sheetMarks(marks, selectedId, sheet) {
  const visible = [];
  for (const { id, author, anchor } of marks) {
    if (anchor.kind !== "cells" || anchor.sheet !== sheet) continue;
    const range = decodeRange(anchor.range);
    if (!range) continue;
    if (id === selectedId) visible.unshift({ id, range, color: "focus" });
    else visible.push({ id, range, color: author });
  }
  return (r, c) => visible.find((item) => contains(item.range, r, c));
}

export function cellText(ws, r, c) {
  const cell = ws[utils.encode_cell({ r, c })];
  if (!cell) return "";
  if (cell.f && cell.v == null) return `=${cell.f}`;
  return cell.w ?? utils.format_cell(cell);
}

export function cellAnchor(sheet, ws, range) {
  const { s, e } = range;
  // Preview only: never materialise a huge (possibly sparse) rectangle.
  const rows = [];
  for (let r = s.r; r <= Math.min(e.r, s.r + 4); r++) {
    const cells = [];
    for (let c = s.c; c <= Math.min(e.c, s.c + 5); c++) {
      cells.push(cellText(ws, r, c));
    }
    if (e.c > s.c + 5) cells.push("…");
    rows.push(cells.join("\t"));
  }
  if (e.r > s.r + 4) rows.push("…");
  const quote = rows.join("\n");
  return {
    kind: "cells", sheet, range: utils.encode_range(range),
    quote: quote.length > 512 ? quote.slice(0, 511) + "…" : quote,
  };
}

function clamp(value, max) {
  return Math.min(max, Math.max(0, value));
}

// Speed in pixels per nominal frame, including when the mouse leaves the pane.
function edgeSpeed(pos, size) {
  const band = Math.min(28, size / 4);
  if (pos < band) return -Math.min(36, Math.ceil((band - pos) / 2));
  if (pos > size - band) return Math.min(36, Math.ceil((pos - size + band) / 2));
  return 0;
}

// AG Grid has separate scrolling elements for the two axes. Use model positions
// rather than mouseover: a captured pointer may be over a recycled or absent cell.
export function gridHitTest(grid, api, last, rowHeight) {
  const body = grid.querySelector(".ag-body-viewport");
  const center = grid.querySelector(".ag-center-cols-viewport");
  return ({ clientX, clientY }, step) => {
    const x = clientX - center.getBoundingClientRect().left;
    const y = clientY - body.getBoundingClientRect().top;
    const width = center.clientWidth, height = body.clientHeight;
    const dx = edgeSpeed(x, width), dy = edgeSpeed(y, height);
    if (step && dx) center.scrollLeft += dx * step;
    if (step && dy) body.scrollTop += dy * step;

    // For very tall sheets AG Grid compresses the native scroll height. A
    // rendered row supplies the true offset even when it is above the viewport.
    const row = center.querySelector(".ag-row[row-index]");
    const top = row ? Number(row.getAttribute("row-index")) * rowHeight
      + body.getBoundingClientRect().top - row.getBoundingClientRect().top : body.scrollTop;
    const r = clamp(Math.floor((top + clamp(y, height - 1)) / rowHeight), last.r);
    const pixel = center.scrollLeft + clamp(x, width - 1);
    let lo = 0, hi = last.c;
    while (lo < hi) {
      const mid = (lo + hi + 1) >>> 1;
      if (api.getColumn(String(mid)).getLeft() <= pixel) lo = mid;
      else hi = mid - 1;
    }
    return { cell: { r, c: lo }, edge: !!(dx || dy) };
  };
}

function targetCell(event) {
  const cell = event.target.closest(".ag-cell[col-id]");
  const id = cell?.getAttribute("col-id");
  const row = cell?.closest(".ag-row[row-index]");
  if (row && /^\d+$/.test(id)) return { r: Number(row.getAttribute("row-index")), c: Number(id) };
}

// Capture on the persistent grid, not the starting cell: that cell may be
// virtualised away long before release. Only a completed gesture may call add.
export function bindSelection(grid, { signal, hitTest, preview, add, select }) {
  let origin, single, drag, frame;
  const show = () => preview(rectangle(drag.start, drag.end));
  function stop() {
    cancelAnimationFrame(frame);
    frame = null;
    const id = drag?.id;
    drag = null;
    if (id != null && grid.hasPointerCapture(id)) grid.releasePointerCapture(id);
  }
  function cancel(event) {
    if (!drag || (event?.pointerId != null && event.pointerId !== drag.id)) return;
    stop();
    preview(null);
  }
  function move(event, step) {
    const { cell, edge } = hitTest(event, step);
    if (cell.r !== drag.end.r || cell.c !== drag.end.c) {
      drag.end = cell;
      show();
    }
    return edge;
  }
  function tick(time) {
    frame = null;
    const step = clamp((time - drag.time) / 16.67, 3);
    drag.time = time;
    if (move(drag.event, step)) frame = requestAnimationFrame(tick);
  }
  grid.addEventListener("pointerdown", (event) => {
    if (drag || event.button !== 0 || event.pointerType === "touch") return;
    single = null;
    const cell = targetCell(event);
    if (!cell) return;
    const extend = event.shiftKey && origin;
    drag = {
      id: event.pointerId, start: extend || cell, end: cell, extend,
      x: event.clientX, y: event.clientY,
    };
    grid.setPointerCapture(drag.id);
    show();
  }, { signal });
  grid.addEventListener("pointermove", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (!drag.event && Math.hypot(event.clientX - drag.x, event.clientY - drag.y) < 3) return;
    drag.event = event;
    if (frame == null) {
      drag.time = performance.now();
      frame = requestAnimationFrame(tick);
    }
  }, { signal });
  grid.addEventListener("pointerup", (event) => {
    if (!drag || drag.id !== event.pointerId) return;
    if (drag.event || event.clientX !== drag.x || event.clientY !== drag.y) move(event, 0);
    const { start, end, extend } = drag;
    stop();
    origin = start;
    if (extend || start.r !== end.r || start.c !== end.c) add(rectangle(start, end));
    else if (select(start)) preview(null);
    else single = start;
  }, { signal });
  // Pointer capture retargets the subsequent double click to the grid itself.
  grid.addEventListener("dblclick", (event) => {
    if (single && !event.shiftKey && (event.target === grid || targetCell(event))) {
      add(rectangle(single, single));
      single = null;
    }
  }, { signal });
  grid.addEventListener("lostpointercapture", cancel, { signal });
  grid.addEventListener("pointercancel", cancel, { signal });
  window.addEventListener("blur", cancel, { signal });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancel();
  }, { signal });
  signal.addEventListener("abort", stop, { once: true });
  return () => {
    stop();
    single = origin = null;
    preview(null);
  };
}
