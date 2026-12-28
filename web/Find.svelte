<script>
  import { Search, X } from "@lucide/svelte";
  import { findFields } from "./search.js";
  import { indexPDF } from "./pdf.js";
  let { sources, refs, article, demo, choose } = $props();
  let dialog,
    input,
    list,
    query = $state(""),
    at = $state(0),
    pages = $state.raw({}),
    fields = $state.raw([]),
    status = $state(""),
    ran = false;
  let hits = $derived(findFields(sources, fields, pages, query));
  export function show() {
    query = "";
    at = 0;
    fields = Array.from(article.querySelectorAll("[data-ref]"), (el) => {
      const k = +el.dataset.ref,
        r = refs[k],
        row = el.closest("tr");
      const label =
        (row ? row.cells[0].textContent + " · " : "") +
        (el.classList.contains("cite")
          ? el.parentElement.textContent
          : el.textContent);
      return { ...r, k, label: label.trim() };
    });
    dialog.showModal();
    input.focus();
  }
  async function load() {
    if (demo || ran) return;
    ran = true;
    const failed = [];
    for (const s of sources.filter((s) => s.path === ".pdf")) {
      status = "正在搜索 " + s.title;
      try {
        const rows = await indexPDF("file/" + s.id);
        pages = { ...pages, [s.id]: rows };
        if (!rows.length) failed.push(s.title);
      } catch {
        failed.push(s.title);
      }
    }
    status = failed.length
      ? "无法提取文字：" + failed.join("、") + "，仍可搜引用字段。"
      : "";
  }
  function pick(hit) {
    if (hit) {
      dialog.close();
      choose(hit);
    }
  }
  function key(e) {
    if (e.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      pick(hits[at]);
      return;
    }
    if (!hits.length || !["ArrowDown", "ArrowUp"].includes(e.key)) return;
    e.preventDefault();
    at = (at + (e.key === "ArrowDown" ? 1 : -1) + hits.length) % hits.length;
    list.children[at]?.scrollIntoView({ block: "nearest" });
  }
</script>

<dialog class="finder" bind:this={dialog}>
  <div class="line">
    <Search size={18} /><input
      bind:this={input}
      type="search"
      bind:value={query}
      onkeydown={key}
      oninput={() => {
        at = 0;
        list.scrollTop = 0;
        load();
      }}
      placeholder="搜索文件、字段或原文"
      aria-label="搜索文件、字段或原文"
    /><button title="关闭" onclick={() => dialog.close()}><X /></button>
  </div>
  <div class="hits" bind:this={list}>
    {#each hits as hit, i}<button
        class={{ pick: i === at }}
        onclick={() => pick(hit)}
      >
        <span>{hit.label}</span><small>{hit.hint}</small>
      </button>{/each}
  </div>
  {#if !hits.length && !status}<small>没有匹配项</small>{/if}
  <small>
    {status || "↑ ↓ 选择 · Enter 跳转 · 图片与扫描页仅搜文件和引用字段"}
  </small>
</dialog>

<style>
  .finder {
    padding: 12px;
    width: min(560px, 94vw);
    margin: 12vh auto auto;
  }
  .line {
    margin: 0 4px 10px;
    border-bottom: 1px solid var(--line);
    padding-bottom: 8px;
  }
  .hits {
    max-height: 48vh;
    overflow: auto;
  }
  .hits button {
    width: 100%;
    text-align: left;
    justify-content: space-between;
    padding: 10px;
  }
  .hits .pick {
    background: #edf3ff;
    color: var(--blue);
  }
  .hits span,
  .hits small {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .hits small {
    max-width: 42%;
    flex: none;
    margin: 0;
  }
  .finder > small {
    margin: 10px 6px 0;
  }
  input {
    flex: 1;
    min-width: 0;
    font: inherit;
    border: 0;
    outline: none;
    padding: 6px;
  }
</style>
