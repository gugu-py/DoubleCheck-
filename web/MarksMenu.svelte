<script>
  import { onDestroy } from "svelte";
  import { Highlighter, X } from "@lucide/svelte";
  import { coord, quoteTarget } from "./annotations.js";
  let { feedback, sources, jump, attach, remove, reset } = $props();
  let dialog, timeout;
  let trigger = $state();

  export function isOpen() {
    return dialog.open;
  }
  export function close() {
    clearTimeout(timeout);
    dialog.close();
  }
  function show() {
    clearTimeout(timeout);
    if (!dialog.open) dialog.show();
  }
  function hide() {
    clearTimeout(timeout);
    timeout = setTimeout(() => {
      if (!dialog.matches(":focus-within")) close();
    }, 200);
  }
  function outside(e) {
    if (!dialog.contains(e.target) && !trigger?.contains(e.target)) close();
  }
  onDestroy(() => clearTimeout(timeout));
</script>

<svelte:window onpointerdown={outside} />
{#if feedback.notes.length || feedback.history.length}
  <button bind:this={trigger} onmouseenter={show} onmouseleave={hide} onclick={show} title="标记与反馈">
    <Highlighter />{feedback.notes.length || ""}
  </button>
{/if}
<dialog class="quick" bind:this={dialog} onmouseenter={show} onmouseleave={hide}>
  <div class="line">
    <h3>标记与反馈</h3>
    <div class="spacer"></div>
    <button title="关闭" onclick={close}><X /></button>
  </div>
  {#if !feedback.notes.length && !feedback.history.length}
    <p>选中文字，或在图片和 PDF 上框选区域，添加到反馈中。</p>
  {/if}
  {#each feedback.notes as r}
    <div class="entry">
      <button onclick={() => jump(r)}>
        {r.text || "原文区域"}<small>{coord(r)}</small>
      </button>
      <button onclick={() => { close(); attach(r); }}>引用</button>
      <button title="删除标记" onclick={() => remove(r)}><X /></button>
    </div>
  {/each}
  {#if feedback.demo}<button onclick={reset}>清空本页标记和反馈</button>{/if}
  {#each feedback.history.slice().reverse() as m}
    <div class="reply">
      {m.text}
      {#each m.quotes as q}
        <button
          disabled={!quoteTarget(q, feedback.notes, sources)}
          onclick={() => jump(quoteTarget(q, feedback.notes, sources))}
          title="跳到反馈位置"
        >{q}</button>
      {/each}
    </div>
  {/each}
</dialog>
