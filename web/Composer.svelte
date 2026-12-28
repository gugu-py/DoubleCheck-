<script>
  import { ArrowUp, X } from "@lucide/svelte";
  import { coord } from "./annotations.js";
  let { feedback, jump } = $props();
  let textarea;

  export function focus() {
    textarea.focus();
  }
  function keydown(e) {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      e.currentTarget.form.requestSubmit();
    }
  }
  function submit(e) {
    e.preventDefault();
    feedback.send();
  }
</script>

<form onsubmit={submit}>
  {#if feedback.pending.length}
    <div class="chips">
      {#each feedback.pending as r, i}
        <div>
          <button type="button" title={r.text || "原文区域"} onclick={() => jump(r)}>
            {coord(r)}
          </button>
          <button type="button" title="移除引用" onclick={() => feedback.unquote(i)}>
            <X size={13} />
          </button>
        </div>
      {/each}
    </div>
  {/if}
  <div class="line">
    <button type="button" title="收起" onclick={() => (feedback.compose = false)}>
      <X />
    </button>
    <textarea
      aria-label="反馈"
      rows="1"
      bind:this={textarea}
      value={feedback.draft}
      disabled={feedback.busy}
      oninput={(e) => feedback.edit(e.currentTarget.value)}
      onkeydown={keydown}
      placeholder="选中文字引用，或写下你的反馈…"
    ></textarea>
    <button class="send" title="发送反馈" disabled={!feedback.canSend}>
      <ArrowUp />
    </button>
  </div>
</form>
