<script>
  import { onMount, tick, untrack } from "svelte";
  import {
    ChevronLeft, ChevronRight, FileText, Globe, Image, Minus, Plus,
    Scan, Search, UserRound,
  } from "@lucide/svelte";
  import MediaSheet from "./MediaSheet.svelte";
  import { locate, scrollToText } from "./ranges.js";

  let {
    sources, refs, demo, notes, current, focus, preview,
    activate, search, follow, attach, flash, selectRegion,
    hover = $bindable(), side = $bindable(), pen = $bindable(),
  } = $props();
  const views = new Map();
  const initial = untrack(() => refs[current]);
  let id = $state(initial?.id || untrack(() => sources[0].id));
  let source = $derived(sources.find((s) => s.id === id));
  let rows = $derived(sheetRows(source));
  let page = $state(initial?.page || 1);
  let zoom = $state(100);
  let total = $state(untrack(() => demo ? 3 : 1));
  let viewer = $state(), tabs = $state(), sheet = $state(), text = $state();

  function sheetRows(s) {
    if (!s?.text?.includes('\t') || s.id === 'prompt' || s.id === 'raw') return;
    const lines = s.text.split(/(?<=\n)/);
    const columns = lines[0].split('\t').length;
    if (columns < 2 || !lines.slice(1).some(line => line.split('\t').length === columns)) return;
    // Keep separators in the DOM: UTF-16 offsets are shared by search, citations and feedback.
    return lines.map(line => {
      const newline = line.match(/\r?\n$/)?.[0] ?? '';
      const cells = line.slice(0, line.length - newline.length).split('\t');
      return cells.map((value, i) => ({ value, after: i < cells.length - 1 ? '\t' : newline }));
    });
  }

  export function textSource() {
    return { id, root: side ? text : null };
  }
  function remember() {
    if (viewer) views.set(id, {
      page, zoom, total, top: viewer.scrollTop, left: viewer.scrollLeft,
    });
  }
  export function toggle() {
    if (!side) return open(id, { index: current, page });
    remember();
    side = false;
    pen = false;
  }
  export async function open(next, { index = -1, target = null, page: requested } = {}) {
    remember();
    const last = views.get(next);
    activate(index, target);
    pen = false;
    side = true;
    id = next;
    page = requested ?? target?.page ?? refs[index]?.page ?? last?.page ?? 1;
    zoom = last?.zoom ?? 100;
    total = demo ? 3 : (last?.total ?? 1);
    await tick();
    if (!viewer) return;
    viewer.scrollTo(last?.left || 0, last?.top || 0);
    tabs.querySelector(".selected")?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (target?.start != null) scrollToText(viewer, text, target);
    else if (index >= 0 || target?.page) focusEvidence();
  }
  function switchTab(next) {
    const index = refs[current]?.id === next ? current : refs.findIndex((r) => r.id === next);
    open(next, { index });
  }
  function focusEvidence() {
    if (sheet) sheet.focusEvidence();
    else if (refs[current]?.start != null && text)
      scrollToText(viewer, text, refs[current], true);
  }
  onMount(focusEvidence);

  function reverse(e) {
    if (!getSelection().isCollapsed) return;
    const found = refs.findIndex((r) => {
      if (r.id !== id || r.start == null) return false;
      const range = locate(text, r);
      return range && [...range.getClientRects()].some((b) =>
        e.clientX >= b.left && e.clientX <= b.right &&
        e.clientY >= b.top && e.clientY <= b.bottom,
      );
    });
    if (found >= 0) follow(found, true);
  }
</script>

{#if side && source}
  <section class="browser">
    <div class="tabbar">
      <div class="tabs" bind:this={tabs}>
        {#each sources as s}
          <button class={{ selected: id === s.id }} title={s.title} onclick={() => switchTab(s.id)}>
            {#if s.id === "prompt"}<UserRound color="#215bcf" />
            {:else if s.path === ".pdf"}<FileText color="#dc5652" />
            {:else if s.path}<Image color="#338668" />
            {:else if s.id.endsWith(".html")}<Globe />
            {:else}<FileText />{/if}
            <span>{s.title}</span>
          </button>
        {/each}
      </div>
      <button class="find" title="搜索文件与字段 · Ctrl/⌘ K" onclick={search}><Search /></button>
    </div>
    {#if source.path}
      <div class="tools">
        <div class="spacer"></div>
        {#if source.path === ".pdf"}
          <button title="上一页" disabled={page <= 1} onclick={() => page--}><ChevronLeft /></button>
          <small>{page} / {total}</small>
          <button title="下一页" disabled={page >= total} onclick={() => page++}><ChevronRight /></button>
          <i></i>
        {/if}
        <button title="缩小" disabled={zoom <= 60} onclick={() => (zoom -= 20)}><Minus /></button>
        <button title="还原缩放" onclick={() => (zoom = 100)}>{zoom}%</button>
        <button title="放大" disabled={zoom >= 240} onclick={() => (zoom += 20)}><Plus /></button>
        <i></i>
        <button title="拖动框选 PDF 或图片" aria-pressed={pen} onclick={() => (pen = !pen)}>
          <Scan />标注
        </button>
      </div>
    {/if}
    <div class={["viewer", { paper: source.path, spreadsheet: rows }]} bind:this={viewer}>
      {#if source.path}
        <MediaSheet
          bind:this={sheet} {source} {demo} {page} {zoom} {refs} {current} {notes}
          spotlight={focus} {preview} bind:hover bind:pen
          {follow} {attach} select={selectRegion} {flash} loaded={(n) => (total = n)}
        />
      {:else}
        <div class="textSource">
          <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
          <div bind:this={text} onclick={reverse}>
            {#if rows}
              <table aria-label={source.title}>
                <thead><tr>{#each rows[0] as cell}<th scope="col">{cell.value}<span hidden>{cell.after}</span></th>{/each}</tr></thead>
                <tbody>
                  {#each rows.slice(1) as row}
                    <tr>{#each row as cell}<td>{cell.value}<span hidden>{cell.after}</span></td>{/each}</tr>
                  {/each}
                </tbody>
              </table>
            {:else}{source.text}{/if}
          </div>
        </div>
      {/if}
    </div>
  </section>
{/if}
