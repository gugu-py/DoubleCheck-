<script>
  import { ChevronDown, FileText, FileSpreadsheet, Image, TriangleAlert, Search } from '@lucide/svelte';
  import { basename, format, roles, warning } from './model.js';
  import Viewer from './Viewer.svelte';

  let { role, docs, doc, preview, choose, showImport, search, ...viewer } = $props();
  let tabs;
  const title = $derived(roles[role]);
  const shown = $derived(preview?.doc ?? doc);
  const icons = { image: Image, excel: FileSpreadsheet };
  $effect(() => {
    if (shown) tabs.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
</script>

<section aria-label={title} class={{ source: role === 'source' }}>
  <div class="shelf row">
    <b>{title}</b>
    <div bind:this={tabs} class="strip row grow">
      {#each docs as item}
        {const Icon = $derived(icons[format(item.file)] || FileText)}
        <button title={item.file} aria-current={item === shown} onclick={() => choose(item)}>
          <Icon /><span class="cut">{basename(item.file)}</span>
          {#if warning[item.status]}<TriangleAlert class="error" />{/if}
        </button>
      {/each}
    </div>
    {#if role === 'source'}
      <button class="search" aria-label="搜索原件" title="搜索原件 (Ctrl/⌘ K)" onclick={search}><Search /></button>
    {/if}
    {#if docs.length > 1}
      <label title="全部{title}"><ChevronDown size={17} />
        <select aria-label="全部{title}" value={docs.indexOf(shown)} onchange={e => choose(docs[e.currentTarget.value])}>
          {#each docs as item, i}<option value={i}>{item.file} {warning[item.status] ?? ''}</option>{/each}
        </select>
      </label>
    {/if}
  </div>
  {#if !doc}
    <div class="empty">
      {#if role === 'source'}
        <button class="primary" onclick={showImport}>导入原件</button>
        <p>在这里对照交付物，选取引用。</p>
      {:else}
        <FileText size={28} /><p>等待 Agent 添加交付物</p>
      {/if}
    </div>
  {:else}
    <div class="viewerStack grow">
      <div class={['viewerBase', { covered: !!preview }]} inert={!!preview}
        aria-hidden={preview ? 'true' : undefined}>
        {#if warning[doc.status]}
          <div class="empty">
            <TriangleAlert size={25} /><p>{doc.file}<br />{warning[doc.status]}，原标注仍保留在旧版本。</p>
            {#if role === 'source'}<button onclick={showImport}>重新导入原件</button>{/if}
          </div>
        {:else}
          {#key JSON.stringify([doc.file, doc.hash])}
            <Viewer {doc} {...viewer} />
          {/key}
        {/if}
      </div>
      {#if preview}
        <div class="viewerPeek">
          {#key JSON.stringify([preview.doc.file, preview.doc.hash])}
            <Viewer doc={preview.doc} {...viewer} jump={preview.jump} />
          {/key}
        </div>
      {/if}
    </div>
  {/if}
</section>

<style>
  section { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
  .viewerStack { position: relative; min-height: 0; }
  .viewerBase, .viewerPeek { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .viewerBase.covered { pointer-events: none; }
  .viewerPeek { z-index: 2; background: var(--paper); box-shadow: 0 0 0 1px var(--line); }
  .source { background: var(--paper); }
  .shelf .search { flex: none; color: var(--blue); padding: 7px; }
  .shelf { height: 42px; flex: none; padding: 0 10px 0 16px; background: var(--shelf); }
  b { font-size: 12px; font-weight: 600; color: var(--muted); margin-right: 6px; white-space: nowrap; }
  .strip { overflow: auto; align-self: stretch; align-items: end; gap: 1px; scrollbar-width: none; }
  .strip button { height: 36px; border-radius: 8px 8px 0 0; padding: 0 13px; flex: none; max-width: min(218px, 100%); }
  .strip [aria-current=true] { background: var(--paper); color: var(--ink); font-weight: 600; }
  .strip [aria-current=true] :global(svg:first-child) { color: var(--blue); }
  label { display: grid; place-items: center; position: relative; width: 28px; height: 28px; border-radius: 6px; flex: none; }
  label:hover, label:focus-within { background: var(--paper); color: var(--blue); }
  select { opacity: 0; position: absolute; inset: 0; width: 100%; cursor: pointer; font: inherit; }
  @media (max-width: 760px) {
    .source { border-left: none; border-top: 1px solid var(--line); }
    .shelf { height: 35px; padding-inline: 10px; }
    .strip button { height: 31px; }
  }
</style>
