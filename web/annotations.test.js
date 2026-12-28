import assert from "node:assert/strict";
import test from "node:test";
import { coord, point, quoteTarget, rectangle, regionStyle } from "./annotations.js";

test("history can locate both saved and since-deleted marks", () => {
  const note = { id: "summary", start: 4, end: 8, text: "a 👋" };
  const quote = `${coord(note)} ${note.text}`;
  assert.equal(quoteTarget(quote, [note], []), note);
  assert.deepEqual(quoteTarget(quote, [], []), { id: "summary", start: 4, end: 8 });
  const area = { id: "a.pdf", page: 2, x: 5, y: 12, r: 777, b: 1000 };
  assert.deepEqual(quoteTarget(coord(area), [], [{ id: area.id }]), area);
  assert.equal(quoteTarget(coord(area), [], []), undefined);
  assert.equal(quoteTarget("no coordinate", [], []), undefined);
});

test("pointer coordinates clamp at sheet bounds and reverse drags render identically", () => {
  const bounds = { left: 10, top: 20, width: 400, height: 200 };
  assert.deepEqual(point({ clientX: 5, clientY: 230 }, bounds), [0, 1000]);
  assert.deepEqual(point({ clientX: 50, clientY: 120 }, bounds), [100, 500]);
  const box = { x: 333, y: 500, r: 100, b: 0 };
  assert.deepEqual(rectangle(box), { x: 100, y: 0, r: 333, b: 500 });
  assert.equal(regionStyle(box), "left:10%;top:0%;width:23.3%;height:50%");
});
