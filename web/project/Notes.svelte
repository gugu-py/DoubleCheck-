<script>
  import { tick, untrack } from 'svelte';
  import { Link2, Pencil, Trash2, X } from '@lucide/svelte';
  import { basename, locationOf, roles } from './model.js';

  let { notes, active, hovered, hover, select, edit, remove, locked, close } = $props();
  let filter = $state(''), list;
  const authors = { ai: 'AI', human: '我' };
  const visible = $derived(filter ? notes.filter(n => n.author === filter) : notes);

  $effect(() => {
    const id = active;
    if (id == null || id === 'draft') return;
    if (!untrack(() => visible.some(n => n.id === id))) filter = '';
    tick().then(() => list?.querySelector('.selected')?.scrollIntoView({ block: 'nearest' }));
  });
</script>

{#snippet anchor(point)}
  {const where = $derived(locationOf(point.anchor))}
  <span class="point" title="{roles[point.role]}：{point.file} · {where}">
    <small class="cut">{roles[point.role]} · {basename(point.file)}</small>
    <span>{point.anchor.quote || where}</span>
  </span>
{/snippet}

<aside aria-label="标注列表">
  <div class="filters row">
    {#each Object.entries({ '': '全部', ...authors }) as [key, label]}
      <button aria-pressed={filter === key} onclick={() => filter = key}>
        {#if key}<i class={{ ai: key === 'ai' }}></i>{/if}{label}
      </button>
    {/each}
    <div class="grow"></div>
    <button title="关闭标注列表" onclick={close}><X /></button>
  </div>
  <div class="notes grow" bind:this={list}>
    {#each visible as note (note.id)}
      {const selected = $derived(active === note.id)}
      <div role="group" class={['note', { selected, hovered: hovered === note.id }]}
        onpointerenter={() => hover(note.id)} onpointerleave={() => hover(null)}>
        <button class="jump" onclick={() => select(note)}>
          <span class="row"><i class={{ ai: note.author === 'ai' }}></i>{authors[note.author]}
            {#if note.reference}<Link2 />{/if}
          </span>
          {#if note.comment}<span class="comment">{note.comment}</span>{/if}
          {@render anchor(note)}
          {#if note.reference}{@render anchor(note.reference)}{/if}
        </button>
        {#if selected && note.author === 'human'}
          <div class="row actions">
            <button disabled={locked} onclick={() => edit(note)}><Pencil />编辑</button>
            <button disabled={locked} onclick={() => remove(note)}><Trash2 />删除</button>
          </div>
        {/if}
      </div>
    {:else}
      <p class="empty">还没有标注。<br />在文档中选取内容即可添加。</p>
    {/each}
  </div>
</aside>

<style>
  aside { display: flex; flex-direction: column; min-height: 0; min-width: 0; border-left: 1px solid var(--line); background: var(--paper); }
  .filters { padding: 5px 10px; gap: 3px; border-bottom: 1px solid var(--line); }
  .filters button { padding-block: 5px; }
  i { width: 10px; height: 10px; border-radius: 2px; background: #ffd058; }
  .ai { background: #75a9ff; }
  .notes { overflow: auto; }
  .note { border-bottom: 1px solid var(--line); }
  .jump { display: block; width: 100%; padding: 14px 16px; text-align: left; white-space: normal; overflow-wrap: anywhere; border-radius: 0; color: var(--ink); }
  .jump .row { font-size: 12px; font-weight: 650; }
  .comment { display: block; font-size: 14px; margin-top: 6px; white-space: pre-wrap; }
  .point { display: grid; margin-top: 9px; color: var(--secondary); border-left: 2px solid var(--line); padding-left: 9px; }
  small { color: var(--muted); font-size: 12px; }
  .note:not(.selected) :is(.point span,.comment) { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .hovered { background: var(--hover); }
  .selected { background: var(--selected); box-shadow: inset 3px 0 var(--green); }
  .selected .point { border-color: #7ecab4; }
  .actions { padding: 0 8px 8px; }
  @media (max-width: 1050px) { aside { border-top: 1px solid var(--line); } }
</style>
