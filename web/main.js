import { mount, unmount } from "svelte";
import App from "./App.svelte";
import "./style.css";
import markdown from "../demo/brief.md?raw";
import notes from "../demo/notes.md?raw";
const sample = {
  markdown,
  prompt:
    "请核查澜川科技年报。重点关注海外收入占比和研发投入，核实新生产基地的启用时间。",
  sources: [
    {
      id: "annual.pdf",
      title: "年度报告",
      path: ".pdf",
      name: "澜川科技 2025 年度报告.pdf",
    },
    { id: "regions.png", title: "地区分布", path: ".png" },
    {
      id: "news.html",
      title: "公司新闻",
      text: "华东生产基地建设进展\n\n2026 年 2 月 6 日\n\n新生产基地计划于 2026 年第三季度正式启用。\n\n启用时间将视工程验收进度调整。",
    },
    { id: "notes.md", title: "会议纪要", text: notes },
  ],
};
const examples = {
  plain: {
    markdown: `# 对拍 DoubleCheck

把 Agent 写的 Markdown 直接放进浏览器阅读。

选中这段话中的任意几个字，点击 **标记并引用**。坐标会出现在反馈框里，点一下就能回到原文。

## 试试自己的内容

打开右上角的「编辑」，粘贴一段 Markdown，或选择本地文件。也可以切换到「对话引用」和「图文年报」，对照多份来源。

> 基础阅读不需要任何特殊语法。`,
  },
  chat: {
    markdown: `# 新书分享会

分享会将于 <dc ref="prompt#text@0,6">**周六下午三点**</dc> 在二楼阅览室举行。

本次活动可容纳 <dc ref="prompt#text@21,27">**30 人**</dc>。

请带一本最近读过、愿意推荐给大家的书。`,
    prompt:
      "周六下午三点，在二楼阅览室举办新书分享会。限 20 人，请大家带一本最近读过的书。",
  },
  report: sample,
};
const demo =
  location.protocol === "file:" || !location.pathname.startsWith("/d/");
const target = document.querySelector("#app");
let instance;
async function start(example = "chat", custom = null) {
  const doc = demo
    ? custom || examples[example]
    : await fetch("data").then((r) => r.json());
  if (instance) await unmount(instance);
  instance = mount(App, {
    target,
    props: { doc, demo, example, change: start },
  });
}
start().catch(() => (target.textContent = "文档已过期，请让 Agent 重新打开。"));
