<script>
  import { onDestroy, tick, untrack } from "svelte";
  import { CheckCheck, Highlighter, MessageSquare, PanelRight, X } from "@lucide/svelte";
  import Article from "./Article.svelte";
  import Composer from "./Composer.svelte";
  import DemoEditor from "./DemoEditor.svelte";
  import Find from "./Find.svelte";
  import MarksMenu from "./MarksMenu.svelte";
  import SourcePane from "./SourcePane.svelte";
  import { Feedback } from "./feedback.svelte.js";
  import { render } from "./markdown.js";
  import { locate, measure, scrollToText } from "./ranges.js";

  let props = $props();
  // Each document gets a fresh reader; these are immutable for its lifetime.
  const { doc, demo, example, change } = untrack(() => props);
  const sources = [
    ...(doc.prompt ? [{ id: "prompt", title: "我的提问", text: doc.prompt }] : []),
    ...(doc.sources || []).map((s) => ({
      ...s,
      name: s.name || doc.names?.[s.id],
      title: s.title || doc.names?.[s.id] || s.id,
    })),
  ];
  if (!sources.length)
    sources.push({ id: "raw", title: "Markdown 原稿", text: doc.markdown });
  const { html, refs } = render(doc.markdown, sources);
  const feedback = new Feedback(doc, demo, example, flash);

  let article = $state(), pane = $state(), finder = $state(), menu = $state();
  let editor = $state(), composer = $state();
  let current = $state(demo && example === "report" ? 1 : refs.length ? 0 : -1);
  let hover = $state(-1), side = $state(true), pen = $state(false);
  let offer = $state(null), focus = $state(null);
  let notice = $state(""), timer;

  function flash(message) {
    notice = message;
    clearTimeout(timer);
    timer = setTimeout(() => (notice = ""), 2400);
  }
  function search() {
    menu.close();
    clear();
    finder.show();
  }
  function choose(hit) {
    if (hit.k != null) return follow(hit.k, true);
    if (hit.file) return pane.open(hit.id);
    return jump(hit);
  }
  function activate(index, target) {
    current = index;
    focus = target;
    offer = null;
  }
  function follow(k, back = false) {
    if (!refs[k]) return;
    pane.open(refs[k].id, { index: k });
    if (back) article.querySelector(`[data-ref="${k}"]`)?.scrollIntoView({ block: "nearest" });
  }
  function jump(mark) {
    menu.close();
    if (mark.id !== "summary") return pane.open(mark.id, { target: mark });
    focus = mark;
    scrollToText(article.parentElement, article, mark);
  }

  // Text highlights share one browser registry across both panes.
  $effect(() => {
    if (!window.CSS?.highlights || !pane || !article) return;
    const { id, root } = pane.textSource();
    function rangeFor(r) {
      if (r?.start == null) return;
      if (r.id === "summary") return locate(article, r);
      if (r.id === id) return locate(root, r);
    }
    const paint = (name, list) => CSS.highlights.set(
      name, new Highlight(...list.map(rangeFor).filter(Boolean)),
    );
    paint("evidence", [refs[current]]);
    paint("marked", feedback.notes);
    paint("focused", [focus]);
  });
  function selectRegion(next) {
    focus = null;
    offer = next;
  }
  function clear() {
    offer = null;
    getSelection().removeAllRanges();
  }
  function selection() {
    const s = getSelection();
    if (offer?.mark.page && s.isCollapsed) return;
    offer = null;
    if (!s.rangeCount || s.isCollapsed || pen || menu.isOpen()) return;
    const range = s.getRangeAt(0);
    const source = pane.textSource();
    const root = [article, source.root].find((el) => el?.contains(range.commonAncestorContainer));
    if (!root) return;
    const result = measure(root, range);
    if (!result.text.trim()) return;
    const pos = range.getBoundingClientRect();
    offer = {
      mark: { ...result, id: root === article ? "summary" : source.id },
      x: Math.max(8, Math.min(innerWidth - 236, pos.left + pos.width / 2 - 112)),
      y: pos.top > 54 ? pos.top - 48 : pos.bottom + 5,
    };
  }
  async function attach(mark, quote = true) {
    feedback.attach(mark, quote);
    clear();
    if (!focus?.page) focus = null;
    if (!quote) return flash("已标记");
    await tick();
    composer.focus();
  }
  function remove(mark) {
    feedback.remove(mark);
    if (!focus?.page) focus = null;
  }
  function reset() {
    feedback.reset();
    change(example, doc);
  }
  function keydown(e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k" && !editor?.isOpen()) {
      e.preventDefault();
      search();
    }
    if (e.key === "Escape") {
      menu.close();
      clear();
      pen = false;
    }
  }
  onDestroy(() => clearTimeout(timer));
</script>

<svelte:document onselectionchange={selection} />
<svelte:window
  onkeydown={keydown}
  onpointerdown={(e) => {
    if (offer?.mark.page && !e.target.closest(".popup")) clear();
  }}
/>
<header>
  <div class="brand">
    <CheckCheck size={26} strokeWidth={2.8} />对拍 <b>DoubleCheck</b>
  </div>
  {#if doc.session}<small class="session" title="会话 ID（前 8 位）">{doc.session}</small>{/if}
  <div class="spacer"></div>
  {#if demo}
    <select aria-label="切换样例" value={example} onchange={(e) => change(e.currentTarget.value)}>
      <option value="plain">纯 Markdown</option>
      <option value="chat">对话引用</option>
      <option value="report">图文年报</option>
      {#if example === "custom"}<option value="custom" disabled>自定义</option>{/if}
    </select>
    <button onclick={() => editor.show()}>编辑</button>
  {/if}
  <MarksMenu bind:this={menu} {feedback} {sources} {jump} {attach} {remove} {reset} />
  <button title="反馈" onclick={() => (feedback.compose = !feedback.compose)}>
    <MessageSquare />
  </button>
  <i></i>
  <button title="显示或隐藏原文" aria-pressed={side} onclick={() => pane.toggle()}>
    <PanelRight />
  </button>
</header>
<main class={{ side }}>
  <section class="reading">
    <Article {html} bind:root={article} current={side ? current : -1} bind:hover {follow} />
    {#if feedback.compose}
      <Composer bind:this={composer} {feedback} {jump} />
    {/if}
  </section>
  <SourcePane
    bind:this={pane} {sources} {refs} {demo} notes={feedback.notes}
    bind:side bind:hover bind:pen {current} {focus} preview={offer?.mark}
    {activate} {search} {follow} {attach} {flash} {selectRegion}
  />
</main>
<Find bind:this={finder} {sources} {refs} {article} {demo} {choose} />
{#if offer}
  <div class="popup" style:left={offer.x + "px"} style:top={offer.y + "px"}>
    <button onmousedown={(e) => e.preventDefault()} onclick={() => attach(offer.mark, false)}>
      仅标记
    </button>
    <button onmousedown={(e) => e.preventDefault()} onclick={() => attach(offer.mark)}>
      <Highlighter />标记并引用
    </button>
    <button title="取消" onclick={clear}><X /></button>
  </div>
{/if}
{#if notice || pen}
  <div class="toast" role="status">{pen ? "拖动框选，Esc 退出" : notice}</div>
{/if}
{#if demo}<DemoEditor bind:this={editor} {doc} {change} />{/if}
