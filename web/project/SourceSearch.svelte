<script>
  import { Search, X } from '@lucide/svelte';
  import { indexPDF } from '../renderers/pdf-index.js';
  import { findSources, indexSources, limit, segments } from './source-search.js';

  let { documents, notes, pick } = $props();
  let dialog, input, list;
  let open = $state(false), query = $state(''), at = $state(0);
  let index = $state.raw([]), loading = $state(false);
  const searching = $derived(open && !!query.trim());
  const hits = $derived(open ? findSources(documents, notes, index, query) : []);
  const selected = $derived(at < hits.length ? at : 0);
  const failed = $derived(index.filter(item => item.failed).map(item => item.doc.file));

  export function show() {
    query = '';
    at = list.scrollTop = 0;
    open = true;
    dialog.showModal();
    input.focus();
  }

  $effect(() => {
    index = [];
    loading = searching;
    if (!searching) return;
    const controller = new AbortController();
    const files = indexSources(documents, controller.signal, indexPDF);
    async function load() {
      for await (const file of files) {
        if (controller.signal.aborted) return;
        index = [...index, file];
      }
      if (!controller.signal.aborted) loading = false;
    }
    load();
    return () => controller.abort();
  });

  function choose(hit) {
    if (!hit) return;
    dialog.close();
    pick(hit.target);
  }
  function key(e) {
    if (e.isComposing || !hits.length) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      choose(hits[selected]);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      at = (selected + (e.key === 'ArrowDown' ? 1 : -1) + hits.length) % hits.length;
      list.children[at]?.scrollIntoView({ block: 'nearest' });
    }
  }
</script>

<dialog bind:this={dialog} aria-label="搜索原件" onclose={() => open = false}>
  <div class="row">
    <Search size={18} />
    <input class="grow" bind:this={input} type="search" maxlength="256" bind:value={query}
      role="combobox" aria-controls="source-hits" aria-expanded="true" aria-autocomplete="list"
      aria-activedescendant={hits.length ? `source-hit-${selected}` : undefined}
      aria-label="搜索原件" placeholder="搜索原件名、引用字段、批注或正文"
      onkeydown={key} oninput={() => at = list.scrollTop = 0} />
    <button title="关闭搜索" onclick={() => dialog.close()}><X /></button>
  </div>
  <div id="source-hits" role="listbox" aria-label="原件搜索结果" bind:this={list}>
    {#each hits as hit, i}
      <button role="option" id="source-hit-{i}" tabindex="-1" aria-selected={i === selected}
        onclick={() => choose(hit)} title={hit.target.doc.file}>
        <span class="cut">{#each segments(hit.label, query) as part}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</span>
        {#if hit.target.note || hit.target.anchor}<small class="cut">{#each segments(hit.target.doc.file, query) as part}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</small>{/if}
        <small class="cut hint">{#each segments(hit.hint, query) as part}{#if part.hit}<mark>{part.text}</mark>{:else}{part.text}{/if}{/each}</small>
      </button>
    {:else}
      <div class="empty">{loading ? '正在搜索正文…' : searching ? '没有匹配项，试试更短的关键词' : '请先导入原件'}</div>
    {/each}
  </div>
  <footer>
    <div role="status">
      {#if loading && hits.length}正在搜索正文…{/if}
      {#if hits.length === limit}只显示前 {limit} 项。{/if}
      {#if index.some(item => item.limited)}已达索引上限，部分正文未搜索。{/if}
      {#if failed.length}<div class="cut" title={failed.join('、')}>无法读取正文：{failed.join('、')}</div>{/if}
    </div>
    ↑ ↓ 选择，Enter 跳转。图片和扫描页只搜文件名与标注。
  </footer>
</dialog>

<style>
  dialog { width: min(620px, 94vw); margin: 10dvh auto auto; max-height: 80dvh; padding: 0;
    border: 1px solid var(--line); border-radius: 12px; background: var(--paper); color: var(--ink); }
  dialog::backdrop { background: rgb(0 0 0 / 35%); }
  .row { padding: 10px 12px 10px 18px; color: var(--muted); border-bottom: 1px solid var(--line); }
  .row:focus-within { border-color: var(--blue); }
  .row input[type=search] { font-size: 15px; color: var(--ink); outline: none; }
  input::placeholder, small, footer { color: var(--muted); }
  [role=listbox] { max-height: 52dvh; overflow: auto; overscroll-behavior: contain; }
  [role=option] { width: 100%; display: grid; grid-template-columns: minmax(0, 1fr) fit-content(38%);
    gap: 1px 12px; padding: 10px 18px; border-radius: 0; text-align: left; color: var(--ink); font-size: 14px; }
  .hint { grid-area: 1 / 2 / span 2; text-align: right; font-variant-numeric: tabular-nums; }
  [role=option]:hover, [role=option][aria-selected=true] { background: var(--hover); }
  [role=option][aria-selected=true] { color: var(--blue); box-shadow: inset 3px 0 var(--blue); }
  [role=option] mark { color: var(--ink); background: var(--match); border-radius: 2px; }
  small, footer { font-size: 12px; }
  footer { padding: 9px 18px; border-top: 1px solid var(--line); background: var(--wash); }
</style>
