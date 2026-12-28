<script>
  import { untrack } from "svelte";
  import { Download, X } from "@lucide/svelte";
  let { doc, change } = $props();
  let dialog;
  let markdown = $state(untrack(() => doc.markdown));
  let prompt = $state(untrack(() => doc.prompt || ""));

  export function show() {
    dialog.showModal();
  }
  export function isOpen() {
    return dialog.open;
  }
  function apply() {
    if (markdown.trim()) change("custom", { markdown, prompt, sources: doc.sources });
  }
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([markdown], { type: "text/markdown" }));
    a.download = "doublecheck.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
</script>

<dialog class="editor" bind:this={dialog}>
  <div class="line">
    <h3>试写 Markdown</h3>
    <div class="spacer"></div>
    <button title="关闭" onclick={() => dialog.close()}><X /></button>
  </div>
  <textarea aria-label="Markdown" bind:value={markdown}></textarea>
  <details>
    <summary>对话来源（可选）</summary>
    <textarea placeholder="我的提问 · 链接写法 [提问](#prompt)" bind:value={prompt}></textarea>
  </details>
  <div class="line">
    <input
      hidden
      type="file"
      id="load"
      accept=".md,.markdown,.txt"
      onchange={async (e) => {
        const f = e.currentTarget.files[0];
        if (f) markdown = await f.text();
      }}
    />
    <label for="load">打开本地文件</label>
    <button onclick={download} title="下载当前文档"><Download /></button>
    <div class="spacer"></div>
    <button class="send" disabled={!markdown.trim()} onclick={apply}>预览</button>
  </div>
</dialog>
