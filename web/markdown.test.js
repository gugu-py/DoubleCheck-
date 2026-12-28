import test from "node:test";
import assert from "node:assert/strict";
import { render } from "./markdown.js";

test("ordinary Markdown needs no sources or tags", () => {
  const { html, refs } = render("# Hello\n\n<script>bad()</script>", []);
  assert.match(html, /<h1>Hello<\/h1>/);
  assert.doesNotMatch(html, /<script>/);
  assert.equal(refs.length, 0);
});
test("standard links and optional precise anchors coexist", () => {
  const sources = [
    { id: "prompt", text: "hello", title: "Prompt" },
    { id: "file", path: ".pdf", title: "Report" },
  ];
  const { html, refs } = render(
    "[prompt](#prompt)<!--dc:prompt#text@1,3--><!--dc:file#2@10,20,30,40--><!--dc:file#1@0,0,1200,20-->",
    sources,
  );
  assert.equal(refs.length, 3);
  assert.equal(refs[0].id, "prompt");
  assert.equal(refs[1].end, 3);
  assert.equal(refs[2].page, 2);
  assert.match(html, /未定位/);
});

test("wrapped phrases preserve Markdown, source order and invalid labels", () => {
  const { html, refs } = render(
    '<dc ref="prompt#text@0,2">**周六**</dc> <dc ref="file#2@10,20,30,40">日期</dc><!--dc:prompt#text@1,3--> <dc ref="missing">保留我</dc> `<dc ref="prompt">代码</dc>`',
    [
      { id: "prompt", text: "周六下午", title: "要求" },
      { id: "file", path: ".pdf", title: "原件" },
    ],
  );
  assert.deepEqual(
    refs.map((r) => r.id),
    ["prompt", "file", "prompt"],
  );
  assert.match(html, /class="phrase"[^>]*><strong>周六<\/strong><\/a>/);
  assert.match(html, /保留我<small/);
  assert.match(html, /&lt;dc ref=/);
});
