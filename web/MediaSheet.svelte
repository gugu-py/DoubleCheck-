<script>
  import { pdfPage } from "./pdf.js";
  import { coord, point, rectangle, regionStyle } from "./annotations.js";

  let {
    source, demo, page, zoom, refs, current, notes, spotlight, preview,
    hover = $bindable(), pen = $bindable(),
    follow, attach, select, loaded, flash,
  } = $props();
  let sheet;
  let box = $state(null);
  let id = $derived(source.id);
  let pdf = $derived(source.path === ".pdf");
  let src = $derived(demo ? "demo/" + (pdf ? `p${page}.jpg` : id) : `file/${id}`);
  const onPage = (r) => r?.id === id && r.page === page;
  let shown = $derived(refs.map((r, i) => ({ ...r, i })).filter(onPage));

  export function focusEvidence() {
    const el = sheet.querySelector(".spot") || sheet.querySelector(".hot");
    el?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  function renderPage(canvas) {
    return pdfPage(canvas, {
      src, page,
      loaded: (count) => {
        loaded(count);
        focusEvidence();
      },
      fail: () => flash("无法载入该 PDF 页面"),
    }).destroy;
  }

  // Cancel an unfinished drag when the reader exits annotation mode.
  $effect(() => {
    if (!pen) box = null;
  });
  function down(e) {
    if (!pen || e.button !== 0) return;
    select(null);
    getSelection().removeAllRanges();
    const [x, y] = point(e, sheet.getBoundingClientRect());
    sheet.setPointerCapture(e.pointerId);
    box = { x, y, r: x, b: y };
  }
  function move(e) {
    if (!box) return;
    [box.r, box.b] = point(e, sheet.getBoundingClientRect());
  }
  function up(e) {
    if (!box) return;
    move(e);
    const bounds = rectangle(box);
    box = null;
    pen = false;
    if (bounds.r - bounds.x > 4 && bounds.b - bounds.y > 4) {
      select({
        mark: { id, page, ...bounds },
        x: Math.max(8, Math.min(innerWidth - 236, e.clientX - 120)),
        y: e.clientY > 58 ? e.clientY - 50 : e.clientY + 6,
      });
    }
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div
  class={["sheet", { pen }]}
  style:width={zoom + "%"}
  bind:this={sheet}
  onpointerdown={down}
  onpointermove={move}
  onpointerup={up}
  onpointercancel={() => (box = null)}
>
  {#if pdf && !demo}
    {#key id + ":" + page}
      <canvas {@attach renderPage}></canvas>
    {/key}
  {:else}
    <img alt={source.title} draggable="false" {src} onload={focusEvidence} />
  {/if}
  {#each shown as r}
    <button
      class={["region", { hot: current === r.i, over: hover === r.i }]}
      style={regionStyle(r)}
      onmouseenter={() => (hover = r.i)}
      onmouseleave={() => (hover = -1)}
      title="返回引用"
      onclick={() => follow(r.i, true)}
    ></button>
  {/each}
  {#each notes.filter(onPage) as r}
    <button
      class="region note"
      data-note={coord(r)}
      title="引用此标记"
      style={regionStyle(r)}
      onclick={() => attach(r)}
    ></button>
  {/each}
  {#if onPage(spotlight)}
    <div class="region spot" style={regionStyle(spotlight)}></div>
  {/if}
  {#if onPage(preview)}
    <div class="region note" style={regionStyle(preview)}></div>
  {/if}
  {#if box}<div class="region note" style={regionStyle(box)}></div>{/if}
</div>
