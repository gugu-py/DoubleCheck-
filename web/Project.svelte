<script>
  import { onMount } from 'svelte';
  import { CheckCheck, FilePlus2, FileUp, Highlighter, RefreshCw, Search, Sun, Moon } from '@lucide/svelte';
  import Splitter from './project/Splitter.svelte';
  import SourceSearch from './project/SourceSearch.svelte';
  import Pane from './project/Pane.svelte';
  import Notes from './project/Notes.svelte';
  import Composer from './project/Composer.svelte';
  import Import from './project/Import.svelte';
  import { payload, request, resolve, roles, same } from './project/model.js';
  import './project/workspace.css';

  function preferences() {
    try { return JSON.parse(localStorage.getItem('dc:appearance')) || {}; }
    catch { return {}; }
  }
  const saved = preferences();
  let dark = $state(saved.dark ?? window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false);
  let ratio = $state(saved.ratio >= 20 && saved.ratio <= 80 ? Number(saved.ratio) : 45);
  $effect(() => {
    const value = JSON.stringify({ dark, ratio });
    const timeout = setTimeout(() => {
      try { localStorage.setItem('dc:appearance', value); } catch { /* Private browsing. */ }
    }, 120);
    return () => clearTimeout(timeout);
  });
  let hovered = $state(null), hoverOrigin = $state(null), finder = $state();
  function hover(id, origin = null) {
    hovered = id;
    hoverOrigin = id ? origin : null;
  }
  function clearHover() { hovered = hoverOrigin = null; }
  let dragDepth = 0, dragging = $state(false);
  const fileDrag = e => Array.from(e.dataTransfer?.types ?? []).includes('Files');
  const canDrop = () => !single && !!data && !busy;
  function dragEnter(e) {
    if (!fileDrag(e)) return;
    e.preventDefault();
    dragDepth++;
    if (canDrop()) dragging = true;
  }
  function dragOver(e) {
    if (!fileDrag(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = canDrop() ? 'copy' : 'none';
  }
  function dragLeave(e) {
    if (!fileDrag(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (!dragDepth) dragging = false;
  }
  function dropFiles(e) {
    if (!fileDrag(e)) return;
    e.preventDefault();
    dragDepth = 0;
    dragging = false;
    if (single) return;
    if (!data) return;
    if (busy) return flash('正在保存，请稍候');
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (files.length) importer.offer(files);
  }
  let data = $state.raw(null), current = $state.raw({}), jumps = $state.raw({});
  let panel = $state(false), active = $state(null), busy = $state(false);
  let draft = $state.raw(null), original = $state.raw(null);
  let notice = $state(''), offline = $state(''), importer = $state(), timer, reading;
  const single = $derived(data?.single ?? false);
  const annotations = $derived(data?.annotations ?? []);
  const conflict = $derived(original && JSON.stringify(original) !==
    JSON.stringify(annotations.find(n => n.id === original.id)));
  const points = $derived(draft ? [draft, draft.reference].filter(Boolean) : []);
  const unavailable = $derived(points.some(p => resolve(data.documents, p)?.status !== 'ok'));
  const preview = $derived(draft && { ...draft, id: conflict || !draft.id ? 'draft' : draft.id, author: 'human' });
  const notes = $derived(preview ? [...annotations.filter(n => n.id !== preview.id), preview] : annotations);
  // Peek the opposite endpoint while hovering. Notes-list hover can peek both.
  const peek = $derived.by(() => {
    const note = data && hovered ? notes.find(n => n.id === hovered) : null;
    if (!note) return {};
    const result = {};
    for (const point of [note, note.reference].filter(Boolean)) {
      if (hoverOrigin && point.role === hoverOrigin || single && point.role === 'source') continue;
      const doc = resolve(data.documents, point);
      if (doc?.status === 'ok') result[point.role] = { doc, jump: { id: note.id, anchor: point.anchor } };
    }
    return result;
  });

  function flash(message) {
    notice = message;
    clearTimeout(timer);
    timer = setTimeout(() => notice = '', 3600);
  }
  function apply(next) {
    const open = {};
    for (const role of Object.keys(roles)) {
      const docs = next.documents.filter(d => d.role === role);
      open[role] = resolve(docs, current[role]) ?? docs.find(d => d.status === 'ok') ?? docs[0];
    }
    // Replacing a hovered viewer during polling does not emit pointerleave.
    if (hoverOrigin) {
      const before = current[hoverOrigin], after = open[hoverOrigin];
      if (after?.status !== 'ok' || !same(before, after) || before.file !== after.file) clearHover();
    }
    current = open;
    data = next;
    offline = '';
  }

  // A poll that races a write must never roll its result back.
  async function refresh(force = false) {
    if (busy || reading) return;
    const task = reading = new AbortController();
    const { signal } = task;
    try {
      if (!force && data) {
        const { revision, stamp } = await request('revision', { signal });
        if (revision === data.revision && stamp === data.stamp) { offline = ''; return; }
      }
      const next = await request('data', { signal });
      if (!signal.aborted) apply(next);
    } catch (e) {
      if (!signal.aborted) offline = e.message;
    } finally {
      if (reading === task) reading = null;
    }
  }
  onMount(() => {
    refresh();
    const poll = setInterval(() => { if (!document.hidden) refresh(); }, 2500);
    return () => { clearInterval(poll); clearTimeout(timer); reading?.abort(); };
  });
  async function write(path, value, file) {
    if (busy) throw Error('正在保存，请稍候');
    busy = true;
    reading?.abort();
    const { revision } = data;
    try {
      const next = await request(file ? `import?revision=${revision}&name=${encodeURIComponent(file.name)}` : path, {
        method: 'POST', headers: { 'Content-Type': file ? 'application/octet-stream' : 'application/json' },
        body: file ?? JSON.stringify({ revision, ...value }),
      });
      apply(next);
      return next;
    } catch (e) {
      if (e.status === 409) {
        apply(await request('data'));
        throw Error('项目有更新，未提交。请核对后重试。');
      }
      if (e.status === 423) throw Error('项目正在写入，请稍后重试。');
      throw e;
    } finally {
      busy = false;
    }
  }

  function choose(doc, id, anchor) {
    clearHover();
    current = { ...current, [doc.role]: doc };
    jumps = { ...jumps, [doc.role]: id ? { id, anchor } : null };
  }
  function searchKey(e) {
    if (single || !data || e.isComposing || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'k') return;
    e.preventDefault();
    if (!document.querySelector('dialog[open]')) finder.show();
  }
  function pick({ doc, note, anchor }) {
    if (note) return select(note);
    active = anchor ? 'search' : null;
    choose(doc, active, anchor);
  }
  async function importSource(file) {
    const next = typeof file === 'string' ? await write('import', { file }) : await write('import', null, file);
    const doc = next.documents.find(d => d.role === 'source' && d.file === next.imported && d.status === 'ok');
    if (doc) choose(doc);
    flash(`已导入 ${next.imported}`);
  }
  function togglePanel() {
    panel = !panel;
    clearHover();
  }
  function select(note) {
    active = note.id;
    for (const point of [note, note.reference].filter(Boolean)) {
      const open = current[point.role];
      const doc = same(open, point) && open.status === 'ok' ? open : resolve(data.documents, point);
      if (doc) choose(doc, note.id);
      else flash('找不到标注对应的文件版本。');
    }
  }
  function add(point) {
    if (busy) return;
    if (!draft) {
      original = null;
      draft = { ...point, comment: '' };
    } else if (draft.reference) return flash('已有引用，请先移除引用或保存标注。');
    else if (draft.role === point.role) return flash('请在另一栏选取引用，或先保存当前标注。');
    else draft = { ...draft, reference: point };
    active = preview.id;
  }
  function cancel() {
    active = original?.id ?? null;
    original = draft = null;
  }
  async function save(comment) {
    const edit = payload({ ...draft, comment }, conflict);
    for (const p of [edit, edit.reference].filter(Boolean)) p.file = resolve(data.documents, p).file;
    try {
      const next = await write('annotations', { annotations: [edit] });
      cancel();
      active = edit.id || next.annotations.at(-1)?.id;
      flash('标注已保存');
    } catch (e) { flash(e.message); }
  }
  async function remove(note) {
    if (!confirm('删除这条标注及其引用？')) return;
    try {
      await write('annotations', { annotations: [], delete: [note.id] });
      active = null;
    } catch (e) { flash(e.message); }
  }
</script>

<svelte:window onkeydown={searchKey} ondragenter={dragEnter} ondragover={dragOver}
  ondragleave={dragLeave} ondrop={dropFiles} ondragend={() => { dragDepth = 0; dragging = false; }}
  onfocus={() => refresh()} onbeforeunload={e => { if (draft) e.preventDefault(); }} />
<div class={['workspace', { dark }]}>
  <header class="row">
    <strong class="row"><CheckCheck size={26} strokeWidth={2.8} />对拍 <span>DoubleCheck</span></strong>
    <button class="revision" title="刷新工作区" disabled={busy} onclick={() => refresh(true)}>
      <RefreshCw />{busy ? '保存中…' : data ? `版本 ${data.revision}` : '刷新'}
    </button>
    <div class="grow"></div>
    <button title={dark ? '切换到浅色模式' : '切换到深色模式'} onclick={() => dark = !dark}>
      {#if dark}<Sun />{:else}<Moon />{/if}
    </button>
    {#if single}<small>单文件 · 标注仅保留到进程退出</small>
    {:else}
      <button class="find" aria-label="搜索原件" title="搜索原件 (Ctrl/⌘ K)" disabled={!data} onclick={() => finder.show()}><Search />搜索原件</button>
      <button disabled={!data || busy} onclick={() => importer.show()}><FilePlus2 />导入原件</button>
    {/if}
    <button aria-pressed={panel} disabled={!data} onclick={togglePanel}><Highlighter />标注 {annotations.length}</button>
  </header>
  {#if offline}<div class="offline error" role="alert">同步失败：{offline}。正在重试…</div>{/if}
  {#if data}
    <main class={['grow', { panel, single }]} style:--left={`${ratio}fr`} style:--right={`${100-ratio}fr`}>
      {#each single ? ['deliverable'] : Object.keys(roles) as role}
        {#if role === 'source'}<Splitter bind:ratio />{/if}
        <Pane {role} docs={data.documents.filter(d => d.role === role)} doc={current[role]} preview={peek[role]} {choose}
          showImport={() => importer.show()} {notes} active={hovered ?? active}
          jump={jumps[role]} {add} {select} {hover} />
      {/each}
      {#if panel}
        <Notes notes={annotations} {active} {hovered} {hover} {select} {remove} locked={!!draft || busy}
          edit={note => { original = draft = note; }} close={togglePanel} />
      {/if}
    </main>
    {#if draft}
      <Composer {single} {draft} {busy} {conflict} {unavailable} {save} {cancel}
        unlink={() => draft = { ...draft, reference: undefined }} jump={() => select(preview)} />
    {/if}
  {:else if !offline}
    <div class="empty">正在打开工作区…</div>
  {/if}
  {#if !single}
    <Import bind:this={importer} {busy} submit={importSource} />
    {#if data}<SourceSearch bind:this={finder} documents={data.documents} notes={annotations} {pick} />{/if}
  {/if}
  {#if dragging}
    <div class="dropOverlay" aria-hidden="true">
      <div class="dropCard"><FileUp size={34} /><strong>松开以导入原件</strong><span>复制到工作区，内容相同则复用，不覆盖同名文件</span></div>
    </div>
  {/if}
  {#if notice}<div class="notice" role="status">{notice}</div>{/if}
</div>
