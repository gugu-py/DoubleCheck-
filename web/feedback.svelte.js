import { coord } from "./annotations.js";

// One instance per mounted document. Keep the existing storage keys and payloads.
export class Feedback {
  notes = $state([]);
  pending = $state([]);
  draft = $state("");
  history = $state([]);
  compose = $state(false);
  busy = $state(false);
  canSend = $derived(!this.busy && !!(this.draft.trim() || this.pending.length));

  constructor(doc, demo, example, flash) {
    this.demo = demo;
    this.flash = flash;
    this.key = "doublecheck-reader:" + location.pathname;
    if (demo) {
      const hash = Array.from(JSON.stringify(doc)).reduce(
        (a, c) => (Math.imul(a, 31) + c.codePointAt(0)) | 0, 0,
      );
      this.key += example + hash;
    }
    let saved;
    try {
      saved = JSON.parse(localStorage.getItem(this.key));
    } catch {}
    this.notes = saved?.notes || [];
    this.pending = saved?.pending || [];
    this.draft = saved?.draft || "";
    this.history = doc.messages ?? saved?.history ?? [];
    this.compose = !!(this.pending.length || this.draft);
  }

  save() {
    const { notes, pending, history, draft } = this;
    try {
      localStorage.setItem(this.key, JSON.stringify({ notes, pending, history, draft }));
    } catch {
      this.flash("未能保存到浏览器");
    }
  }

  reset() {
    localStorage.removeItem(this.key);
  }

  edit(text) {
    this.draft = text;
    this.save();
  }

  attach(mark, quote) {
    const key = coord(mark);
    const matches = (n) => coord(n) === key;
    if (!this.notes.some(matches)) this.notes.push(mark);
    if (quote) {
      if (!this.pending.some(matches)) this.pending.push(mark);
      this.compose = true;
    }
    this.save();
  }

  remove(mark) {
    const key = coord(mark);
    this.notes = this.notes.filter((n) => coord(n) !== key);
    this.pending = this.pending.filter((n) => coord(n) !== key);
    this.save();
  }

  unquote(index) {
    this.pending.splice(index, 1);
    this.save();
  }

  async send() {
    if (!this.canSend) return;
    const entry = {
      text: this.draft,
      quotes: this.pending.map((m) => coord(m) + (m.text ? " " + m.text : "")),
    };
    this.busy = true;
    try {
      if (!this.demo) {
        const res = await fetch("feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry),
        });
        if (!res.ok) throw Error();
      }
      this.history.push(entry);
      this.draft = "";
      this.pending = [];
      this.compose = false;
      this.save();
      this.flash(this.demo ? "已保存在本地演示中" : "反馈已保存到本地服务");
    } catch {
      this.flash("发送失败，请检查本地服务或缩短内容");
    } finally {
      this.busy = false;
    }
  }
}
