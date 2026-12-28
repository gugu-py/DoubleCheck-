import { test } from "node:test";
import assert from "node:assert/strict";
import { findFields } from "./search.js";
const sources = [
  { id: "d", title: "文档", name: "Book.pdf" },
  { id: "prompt", title: "我的提问", text: "🍀预算 [1.2] A+a" },
];
test("find sources and anchored fields without requiring OCR", () => {
  assert.equal(findFields(sources, [], {}, "book")[0].id, "d");
  const matches = findFields(
    sources,
    [
      { id: "d", label: "总额 80%" },
      { id: "prompt", label: "80%" },
    ],
    {},
    "80%",
  );
  assert.equal(matches[0].label, "80%");
  assert.equal(
    findFields(sources, [{ id: "d", label: "合计", k: 3 }], {}, "合计")[0].k,
    3,
  );
});
test("literal match keeps UTF-16 offsets", () => {
  const [r] = findFields(sources, [], {}, "[1.2]");
  assert.equal(r.start, 5);
  assert.equal(r.end, 10);
  assert.equal(findFields(sources, [], {}, "a+A").length, 1);
});
test("PDF results include page and rectangle", () => {
  const row = { page: 2, x: 10, y: 15, r: 30, b: 40, label: "Q1 2026" };
  const [r] = findFields(sources, [], { d: [row] }, "Q12026");
  assert.equal(r.id, "d");
  assert.equal(r.page, 2);
  assert.equal(r.y, 15);
});
