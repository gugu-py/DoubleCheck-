<script>
  import { onMount, tick, untrack } from 'svelte';
  import { ArrowDown, ArrowUp, Minus, Plus, Search, X } from '@lucide/svelte';
  import { mount as text } from '../renderers/text.js';
  import { mount as image } from '../renderers/image.js';
  import { mount as pdf } from '../renderers/pdf.js';
  import { mount as excel } from '../renderers/excel.js';
  import { format, project } from './model.js';

  let { doc, notes, active, jump, add, select, hover } = $props();
  let root, input = $state();
  let view = $state.raw(null), error = $state(''), hint = $state('');
  let modes = $state.raw([]), mode = $state(''), zoom = $state(100);
  let finding = $state(false), query = $state('');
  let marks = $derived(project(notes, doc));

  function activate([label, run]) {
    mode = label;
    run();
  }
  onMount(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const { file, hash, role } = doc;
    const mount = { text, image, pdf, excel }[format(file)];
    mount({
      root, file, signal, url: `file/${encodeURIComponent(hash)}`,
      hint(message) { if (!signal.aborted) hint = message; },
      modes(options) {
        if (signal.aborted) return;
        modes = Object.entries(options);
        if (modes.length) activate(modes[0]);
      },
      add(anchor) { if (!signal.aborted) add({ file, role, hash, anchor }); },
      hover(id) { if (!signal.aborted) hover(id, role); },
      select(id) {
        const note = notes.find(n => n.id === id);
        if (!signal.aborted && note) select(note);
      },
    }).then(adapter => {
      if (!signal.aborted) view = adapter;
    }).catch(e => {
      if (!signal.aborted) error = e.message || String(e);
    });
    return () => controller.abort();
  });

  $effect(() => {
    if (!view) return;
    const found = jump?.anchor && jump.anchor.kind !== 'page' && active === 'search';
    view.paint(found ? [{ ...jump, author: 'ai' }, ...marks] : marks, active);
  });
  // Wait for async renderers, but do not scroll again on a background poll.
  $effect(() => {
    if (!view || !jump) return;
    const mark = jump.anchor ? jump : untrack(() => marks.find(m => m.id === jump.id));
    if (mark) view.jump(mark);
  });

  async function toggleFind() {
    finding = !finding;
    if (!finding) return view.find('', 1);
    await tick();
    input.select();
  }
  function keydown(e) {
    if (e.isComposing) return;
    if (e.key === 'Escape') toggleFind();
    if (e.key === 'Enter') view.find(query, e.shiftKey ? -1 : 1);
  }
  function scale(value) {
    zoom = value;
    view.zoom(zoom / 100);
  }
</script>

<div class="controls row">
  {#if finding}
    <input type="search" class="grow" bind:this={input} bind:value={query} aria-label="查找文档内容" placeholder="输入关键词，按回车查找" onkeydown={keydown} />
    <button title="上一个" onclick={() => view.find(query, -1)}><ArrowUp /></button>
    <button title="下一个" onclick={() => view.find(query, 1)}><ArrowDown /></button>
    <button title="关闭查找" onclick={toggleFind}><X /></button>
  {:else}
    <span class="grow cut" title={hint}>{hint || doc.file}</span>
    {#each modes as item}
      <button aria-pressed={mode === item[0]} onclick={() => activate(item)}>{item[0]}</button>
    {/each}
    {#if view?.zoom}
      <button title="缩小" disabled={zoom <= 60} onclick={() => scale(zoom - 20)}><Minus /></button>
      <button title="重置缩放" class="scale" onclick={() => scale(100)}>{zoom}%</button>
      <button title="放大" disabled={zoom >= 200} onclick={() => scale(zoom + 20)}><Plus /></button>
    {/if}
    {#if view?.find}<button title="查找" onclick={toggleFind}><Search /></button>{/if}
  {/if}
</div>
<div class="stage grow">
  <div class="renderer" bind:this={root}></div>
  {#if !view}
    <div class="empty">{error ? `无法打开 ${doc.file}：${error}` : '正在载入…'}</div>
  {/if}
</div>

<style>
  .controls { flex: none; padding: 0 12px; gap: 1px; height: 41px; background: var(--paper); border-bottom: 1px solid var(--line); overflow-x: auto; scrollbar-width: thin; }
  .controls span { color: var(--muted); font-size: 12px; padding-left: 4px; }
  .controls button { font-size: 12px; padding: 6px; }
  .scale { min-width: 48px; font-variant-numeric: tabular-nums; }
  .stage, .renderer { position: relative; overflow: hidden; isolation: isolate; }
  .renderer { width: 100%; height: 100%; }
  .empty { position: absolute; inset: 0; display: grid; place-items: center; background: var(--paper); pointer-events: none; }
  @media (max-width: 760px) { .controls { height: 35px; padding-inline: 6px; } }
</style>
