import assert from "node:assert/strict";
import test from "node:test";
import { JSDOM } from "jsdom";
import { utils } from "xlsx";
import {
  bindSelection, cellAnchor, contains, decodeRange, gridHitTest, rectangle, sheetMarks,
} from "./renderers/excel-selection.js";

test("Excel ranges preserve absolute sheet positions, reverse corners and inclusive edges", () => {
  for (const [start, end] of [["Z8", "AB11"], ["AB11", "Z8"], ["Z11", "AB8"], ["AB8", "Z11"]]) {
    const range = rectangle(utils.decode_cell(start), utils.decode_cell(end));
    assert.deepEqual(range, decodeRange("Z8:AB11"));
    assert.ok(contains(range, 7, 25));
    assert.ok(contains(range, 10, 27));
    assert.ok(!contains(range, 10, 28));
  }
  assert.deepEqual(decodeRange("XFD1048576").e, { r: 1048575, c: 16383 });
  for (const ref of ["", "A0", "B2:A1", "A1:B", "XFE1", "A1048577", "A1:B2:C3"]) {
    assert.equal(decodeRange(ref), undefined);
  }
});

test("cell anchors use formatted text, preserve blanks, and bound sparse range previews", () => {
  const ws = { B7: { t: "n", v: 0.6, w: "60%" }, C8: { t: "n", f: "SUM(B7:B8)" } };
  assert.deepEqual(cellAnchor("原表", ws, decodeRange("B7:C8")), {
    kind: "cells", sheet: "原表", range: "B7:C8", quote: "60%\t\n\t=SUM(B7:B8)",
  });
  assert.equal(cellAnchor("原表", ws, decodeRange("B7")).range, "B7");
  let reads = 0;
  const sparse = new Proxy(ws, { get(obj, key) { reads++; return obj[key]; } });
  const full = cellAnchor("原表", sparse, decodeRange("A1:XFD1048576"));
  assert.equal(full.range, "A1:XFD1048576");
  assert.ok(reads <= 30);
  assert.match(full.quote, /…$/);
});

test("sheet-scoped marks prioritize the focused reference in overlaps without expanding ranges", () => {
  const marks = [
    { id: "1", author: "ai", anchor: { kind: "cells", sheet: "A", range: "A1:B2" } },
    { id: "2", author: "human", anchor: { kind: "cells", sheet: "A", range: "B2:C3" } },
    { id: "3", author: "ai", anchor: { kind: "cells", sheet: "B", range: "A1:XFD1048576" } },
  ];
  const left = sheetMarks(marks, "2", "A"), right = sheetMarks(marks, "2", "B");
  assert.equal(left(0, 0).color, "ai");
  assert.equal(left(1, 1).id, "2");
  assert.equal(left(1, 1).color, "focus");
  assert.equal(left(3, 3), undefined);
  assert.equal(right(1, 1).id, "3");
  assert.equal(right(1048575, 16383).color, "ai");
  assert.equal(sheetMarks(marks, null, "A")(2, 2).color, "human");
});

// Deterministic pointer/animation fixture. The simulated columns have unequal
// widths to cover resizing. There are no DOM cells for the drag destination.
function fixture(t) {
  const { window } = new JSDOM(`<div id="grid">
    <div class="ag-body-viewport"><div class="ag-center-cols-viewport"></div></div>
    <div class="ag-row"><div class="ag-cell"></div></div></div>`);
  const controller = new window.AbortController();
  const grid = window.document.querySelector("#grid");
  const body = grid.querySelector(".ag-body-viewport");
  const center = grid.querySelector(".ag-center-cols-viewport");
  const cell = grid.querySelector(".ag-cell");
  const lefts = [0, 70, 180, 270, 350, 430, 510];
  Object.defineProperty(body, "clientHeight", { value: 150 });
  Object.defineProperty(center, "clientWidth", { value: 300 });
  body.getBoundingClientRect = () => ({ top: 40 });
  center.getBoundingClientRect = () => ({ left: 60 });
  const api = { getColumn: (id) => ({ getLeft: () => lefts[id] }) };
  const hitTest = gridHitTest(grid, api, { r: 49, c: 6 }, 30);
  let captured, frame, time = performance.now();
  grid.setPointerCapture = (id) => { captured = id; };
  grid.hasPointerCapture = (id) => id === captured;
  grid.releasePointerCapture = () => { captured = null; };
  const globals = {
    window,
    requestAnimationFrame(fn) { frame = fn; return 1; },
    cancelAnimationFrame() { frame = null; },
  };
  Object.assign(globalThis, globals);
  t.after(() => {
    controller.abort();
    window.close();
    for (const key of Object.keys(globals)) delete globalThis[key];
  });
  const added = [], previews = [], selected = [];
  const reset = bindSelection(grid, {
    signal: controller.signal, hitTest,
    preview(range) { previews.push(range && utils.encode_range(range)); },
    add(range) { added.push(utils.encode_range(range)); },
    select({ r, c }) {
      if (r !== 1 || c !== 1) return false;
      selected.push("B2");
      return true;
    },
  });
  function fire(type, x, y, options = {}) {
    const target = type === "pointerdown" ? cell : grid;
    target.dispatchEvent(new window.PointerEvent(type, {
      bubbles: true, pointerId: 1, pointerType: "mouse", clientX: x, clientY: y, ...options,
    }));
  }
  function down(r, c, options) {
    cell.parentNode.setAttribute("row-index", r);
    cell.setAttribute("col-id", c);
    fire("pointerdown", 80 + (lefts[c] || 0), 55 + 30 * r, options);
  }
  function click(r, c, options) {
    down(r, c, options);
    fire("pointerup", 80 + (lefts[c] || 0), 55 + 30 * r, options);
  }
  function tick() {
    const next = frame;
    frame = null;
    next?.(time += 17);
  }
  return { added, selected, previews, reset, fire, down, click, tick, body, center, controller, grid };
}

test("reverse drag commits once on release, even before frame delivery; Shift retains original corner", (t) => {
  const f = fixture(t);
  f.down(3, 2);
  f.fire("pointermove", 150, 85);
  assert.deepEqual(f.added, []);
  f.fire("pointerup", 150, 85);
  f.tick();
  assert.deepEqual(f.added, ["B2:C4"]);
  assert.deepEqual(f.selected, []);
  f.click(0, 0, { shiftKey: true });
  f.click(4, 1, { shiftKey: true });
  assert.deepEqual(f.added, ["B2:C4", "A1:C4", "B4:C5"]);
  f.reset();
  f.click(0, 0, { shiftKey: true });
  assert.equal(f.added.length, 3);
});

test("Shift-click extends a plain click; marks open on click but can start a drag", (t) => {
  const f = fixture(t);
  f.click(0, 0);
  assert.deepEqual(f.added, []);
  f.click(1, 1, { shiftKey: true });
  f.click(1, 1);
  f.fire("dblclick", 150, 85);
  assert.deepEqual(f.selected, ["B2"]);
  f.down(1, 1);
  f.fire("pointerup", 260, 115);
  f.click(2, 2);
  f.fire("dblclick", 260, 115);
  assert.deepEqual(f.added, ["A1:B2", "B2:C3", "C3"]);
  assert.deepEqual(f.selected, ["B2"]);
});

test("stationary edge pointer scrolls both axes, reverses, clamps, and stops on release", (t) => {
  const f = fixture(t);
  f.down(2, 1);
  f.fire("pointermove", 490, 300);
  for (let i = 0; i < 15; i++) f.tick();
  assert.ok(f.center.scrollLeft > 300 && f.body.scrollTop > 300);
  assert.match(f.previews.at(-1), /^B3:G\d+$/);
  const top = f.body.scrollTop, left = f.center.scrollLeft;
  f.fire("pointermove", 0, 0);
  f.tick();
  assert.ok(f.center.scrollLeft < left && f.body.scrollTop < top);
  f.fire("pointerup", 0, 0);
  const endTop = f.body.scrollTop;
  f.tick();
  assert.equal(f.body.scrollTop, endTop);
  assert.deepEqual(f.added, [f.previews.at(-1)]);
});

test("virtual row offsets, not raw scrollTop, determine the endpoint of a tall sheet", (t) => {
  const f = fixture(t);
  const row = window.document.createElement("div");
  row.className = "ag-row";
  row.setAttribute("row-index", "40");
  row.getBoundingClientRect = () => ({ top: -20 });
  f.center.append(row);
  f.down(0, 0);
  f.fire("pointerup", 239, 40);
  assert.deepEqual(f.added, ["A1:B43"]);
});

test("ignore row headers, other pointers, cancellation, and aborted sheet listeners", (t) => {
  const f = fixture(t);
  f.click(0, "row");
  f.down(0, 0, { button: 2 });
  assert.deepEqual(f.previews, []);
  f.down(0, 0);
  f.fire("pointerup", 260, 115, { pointerId: 2 });
  f.fire("pointercancel", 260, 115, { pointerId: 2 });
  assert.equal(f.previews.at(-1), "A1");
  f.fire("pointercancel", 260, 115);
  f.fire("pointerup", 260, 115);
  assert.equal(f.previews.at(-1), null);
  f.down(0, 0);
  f.fire("pointermove", 500, 300);
  f.controller.abort();
  f.tick();
  f.fire("pointerup", 260, 115);
  assert.equal(f.body.scrollTop, 0);
  assert.deepEqual(f.added, []);
});
