<script>
  import { onMount } from 'svelte';
  import { Link2, X } from '@lucide/svelte';
  import { basename, locationOf, roles } from './model.js';

  let { single, draft, busy, conflict, unavailable, save, cancel, unlink, jump } = $props();
  let field;
  let comment = $state('');
  let disabled = $derived(busy || unavailable);
  onMount(() => {
    comment = draft.comment || '';
    field.focus({ preventScroll: true });
  });
  function keydown(e) {
    if (!disabled && !e.isComposing && e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      save(comment);
    }
  }
</script>

{#snippet chip(point)}
  {const excerpt = $derived(point.anchor.quote || locationOf(point.anchor))}
  <button class="chip" title="{point.file}：{excerpt}" onclick={jump}>
    <b>{roles[point.role]}</b><span class="cut">{basename(point.file)}：{excerpt}</span>
  </button>
{/snippet}

<div class="composer">
  <div class="row endpoints">
    {@render chip(draft)}
    {#if !single}<Link2 size={16} />{/if}
    {#if draft.reference}
      {@render chip(draft.reference)}
      <button title="移除引用" disabled={busy} onclick={unlink}><X /></button>
    {:else if !single}
      <span>在{draft.role === 'source' ? '交付物' : '原件'}中再选一处即可引用</span>
    {/if}
  </div>
  {#if unavailable}
    <div class="error" role="alert">文件已变更或缺失。草稿已保留，恢复原版本后才能保存。</div>
  {:else if conflict}
    <div class="error" role="alert">这条标注已被修改或删除。可另存草稿，不覆盖其他人的修改。</div>
  {/if}
  <div class="row">
    <textarea class="grow" bind:this={field} bind:value={comment} readonly={busy} rows="1" aria-label="批注" placeholder="写批注，或直接保存标注…" onkeydown={keydown}></textarea>
    <button disabled={busy} onclick={cancel}>取消</button>
    <button class="primary" {disabled} title="Ctrl / ⌘ + Enter" onclick={() => save(comment)}>{conflict ? '另存为新标注' : '保存标注'}</button>
  </div>
</div>

<style>
  .composer { border-top: 1px solid var(--line); padding: 10px clamp(12px, 3vw, 46px) 14px; font-size: 13px; background: var(--paper); max-height: 40dvh; overflow: auto; }
  .endpoints { margin-bottom: 6px; color: var(--muted); font-size: 12px; }
  .endpoints :global(svg) { flex: none; }
  .chip { min-width: 0; max-width: 44%; padding: 4px 8px; border-radius: 5px; background: var(--human); color: var(--ink); font-size: 12px; }
  .chip b { font-weight: 600; }
  textarea { resize: none; max-height: 108px; min-height: 38px; field-sizing: content; line-height: 1.6; background: var(--wash); padding: 8px 10px; border: 0; border-radius: 7px; font-size: 14px; }
  .error { margin-bottom: 6px; }
</style>
