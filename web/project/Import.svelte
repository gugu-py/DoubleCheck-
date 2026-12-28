<script>
  import { tick } from 'svelte';
  import { FileUp, Search, X } from '@lucide/svelte';
  import { request } from './model.js';

  let { busy, submit } = $props();
  let dialog, picker, filter = $state();
  let files = $state.raw([]), loading = $state(false), query = $state('');
  let external = $state.raw([]), error = $state('');
  let matches = $derived(files.filter(path => path.toLowerCase().includes(query.trim().toLowerCase())));

  export async function show() {
    query = error = picker.value = '';
    external = [];
    await tick();
    dialog.showModal();
    filter.focus();
    loading = true;
    files = [];
    try {
      files = (await request('files')).files ?? [];
    } catch (e) {
      error = `无法列出工作区文件：${e.message}`;
    } finally {
      loading = false;
    }
  }

  // Dropped files use the same explicit copy confirmation as the picker.
  export function offer(list) {
    const next = Array.from(list ?? []).filter(file => file instanceof File);
    if (!next.length) return;
    external = next;
    picker.value = error = '';
    if (!dialog.open) dialog.showModal();
  }
  async function add(input) {
    const pending = Array.isArray(input) ? [...input] : [input];
    error = '';
    try {
      while (pending.length) {
        await submit(pending[0]);
        pending.shift();
        if (pending.length) external = pending;
      }
      dialog.close();
    } catch (e) {
      error = e.message;
    }
  }
</script>

<dialog bind:this={dialog} aria-label="导入原件" oncancel={e => busy && e.preventDefault()}>
  <div class="row">
    <strong class="grow">导入原件</strong>
    <button title="关闭" disabled={busy} onclick={() => dialog.close()}><X /></button>
  </div>
  <input hidden type="file" accept=".md,.docx,.xlsx,.pdf,.webp,.jpg,.jpeg,.png,.gif" bind:this={picker} onchange={() => { external = picker.files[0] ? [picker.files[0]] : []; error = ''; }} />
  {#if external.length}
    {#if external.length === 1}
      <p>将 <b>{external[0].name}</b>（{Math.ceil(external[0].size / 1024)} KB）复制到工作区并作为原件导入？</p>
    {:else}
      <p>将以下 {external.length} 个文件复制到工作区并作为原件导入？</p>
      <ul>{#each external as file}<li><b>{file.name}</b>（{Math.ceil(file.size / 1024)} KB）</li>{/each}</ul>
    {/if}
    <p class="note">内容与已有原件相同会复用，不覆盖同名文件。</p>
    <div class="row">
      <button disabled={busy} onclick={() => { external = []; picker.value = error = ''; }}>返回</button>
      <button class="primary" disabled={busy} onclick={() => add(external)}>{busy ? '正在导入…' : '确认导入'}</button>
    </div>
  {:else}
    <label class="row"><Search size={16} />
      <input type="search" class="grow" bind:this={filter} bind:value={query} placeholder="搜索工作区文件" aria-label="搜索工作区文件" />
    </label>
    <div class="paths">
      {#each matches as file}
        <button disabled={busy} onclick={() => add(file)}>{file}</button>
      {:else}
        <p>{loading ? '正在读取工作区…' : '没有找到文件'}</p>
      {/each}
    </div>
    <button disabled={busy} onclick={() => picker.click()}><FileUp />从电脑选择文件…</button>
  {/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</dialog>

<style>
  dialog { width: min(500px, 92vw); padding: 18px; border: 1px solid var(--line); border-radius: 13px; background: var(--paper); color: inherit; box-shadow: 0 12px 48px #152a482b; }
  dialog::backdrop { background: #152a4844; }
  label { margin: 12px 0 4px; background: var(--wash); border-radius: 7px; padding: 8px 12px; color: var(--muted); }
  label:focus-within { box-shadow: inset 0 0 0 1px var(--blue); }
  .paths { overflow: auto; height: min(38dvh, 360px); border-bottom: 1px solid var(--line); margin-bottom: 10px; }
  .paths button { width: 100%; display: block; text-align: left; white-space: normal; }
  p, li, .paths button { overflow-wrap: anywhere; }
  ul { padding-left: 20px; margin: 4px 0 10px; max-height: 24dvh; overflow: auto; }
  .note { color: var(--muted); font-size: 12px; margin-bottom: 10px; }
</style>
