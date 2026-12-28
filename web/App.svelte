<script>
  import { tick, onMount, untrack } from "svelte";
  import {
    CheckCheck,
    Download,
    Highlighter,
    PanelRight,
    FileText,
    Globe,
    UserRound,
    Image,
    ArrowUp,
    Plus,
    Minus,
    X,
    ChevronLeft,
    ChevronRight,
    MessageSquare,
    Scan,
    Search,
  } from "@lucide/svelte";
  import { render } from "./markdown.js";
  import Find from "./Find.svelte";
  import { pdfPage } from "./pdf.js";
  import { measure, locate } from "./ranges.js";
  let props = $props();
  // Each document gets a fresh reader; these are immutable for its lifetime.
  const { doc, demo, example, change } = untrack(() => props);
  let editor = $state(),
    editText = $state(doc.markdown),
    editPrompt = $state(doc.prompt || "");
  function apply() {
    if (editText.trim())
      change("custom", {
        markdown: editText,
        prompt: editPrompt,
        sources: doc.sources,
      });
  }
  function reset() {
    localStorage.removeItem(key);
    change(example, doc);
  }
  const sources = [
    ...(doc.prompt
      ? [{ id: "prompt", title: "我的提问", text: doc.prompt }]
      : []),
    ...(doc.sources || []).map((s) => ({
      ...s,
      name: s.name || doc.names?.[s.id],
      title: s.title || doc.names?.[s.id] || s.id,
    })),
  ];
  if (!sources.length)
    sources.push({ id: "raw", title: "Markdown 原稿", text: doc.markdown });
  const { html, refs } = render(doc.markdown, sources);
  const key =
    "doublecheck-reader:" +
    location.pathname +
    (demo
      ? example +
        Array.from(JSON.stringify(doc)).reduce(
          (a, c) => (Math.imul(a, 31) + c.codePointAt(0)) | 0,
          0,
        )
      : "");
  let saved = {};
  try {
    saved = JSON.parse(localStorage.getItem(key)) || {};
  } catch {}
  let notes = $state(saved.notes || []),
    pending = $state(saved.pending || []),
    draft = $state(saved.draft || ""),
    history = $state(doc.messages ?? saved.history ?? []);
  let article = $state(),
    viewer = $state(),
    sheet = $state(),
    sourceText = $state(),
    textarea = $state(),
    popup = $state(),
    dialog = $state(),
    tabs = $state(),
    finder = $state(),
    spotlight = $state(null),
    form = $state();
  const initial = demo && example === "report" ? 1 : refs.length ? 0 : -1;
  let compose = $state(!!(saved.pending?.length || saved.draft)),
    current = $state(initial),
    side = $state(true);
  let id = $state(refs[initial]?.id || sources[0]?.id),
    page = $state(refs[initial]?.page || 1),
    total = $state(demo ? 3 : 1),
    zoom = $state(100);
  let pen = $state(false),
    box = $state(null),
    offer = $state(null),
    notice = $state(""),
    timer,
    busy = $state(false),
    hover = $state(-1);
  const views = new Map();
  let menuTimeout;
  function quickMenu() {
    clearTimeout(menuTimeout);
    if (!dialog.open) dialog.show();
  }
  function hideMenu() {
    clearTimeout(menuTimeout);
    menuTimeout = setTimeout(() => {
      if (!dialog?.matches(":focus-within")) dialog?.close();
    }, 200);
  }
  function search() {
    dialog.close();
    clear();
    finder.show();
  }
  async function choose(hit) {
    if (hit.k != null) return follow(hit.k, true);
    if (hit.file) return open(hit.id);
    await jump(hit);
  }
  function quoteTarget(q) {
    const [key] = q.split(" ");
    const note = notes.find((n) => coord(n) === key);
    if (note) return note;
    const match = /^([\w.-]+)#(text|\d+)@([\d,]+)$/.exec(key);
    if (!match) return;
    const [, source, kind, points] = match,
      [x, y, r, b] = points.split(",").map(Number);
    if (source !== "summary" && !sources.some((s) => s.id === source)) return;
    return kind === "text"
      ? { id: source, start: x, end: y }
      : { id: source, page: +kind, x, y, r, b };
  }
  function decorate(active, over, file, open) {
    article.querySelectorAll("[data-ref]").forEach((el) => {
      const k = +el.dataset.ref;
      el.classList.toggle(
        "chosen",
        open && file === refs[k].id && k === active,
      );
      el.classList.toggle("hover", k === over);
    });
  }
  function save() {
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ notes, pending, history, draft }),
      );
    } catch {
      flash("未能保存到浏览器");
    }
  }
  function flash(s) {
    notice = s;
    clearTimeout(timer);
    timer = setTimeout(() => (notice = ""), 2400);
  }
  function clear() {
    offer = null;
    getSelection().removeAllRanges();
  }
  async function open(idNext, k = -1, p = null) {
    if (viewer && id)
      views.set(id, {
        page,
        zoom,
        top: viewer.scrollTop,
        left: viewer.scrollLeft,
        total,
      });
    offer = null;
    const last = views.get(idNext);
    pen = false;
    box = null;
    spotlight = null;
    side = true;
    id = idNext;
    current = k;
    page = p ?? refs[k]?.page ?? last?.page ?? 1;
    zoom = last?.zoom ?? 100;
    total = demo ? 3 : (last?.total ?? 1);
    await tick();
    viewer.scrollTo(last?.left || 0, last?.top || 0);
    repaint();
    tabs
      ?.querySelector(".selected")
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (k >= 0) focusEvidence();
  }
  function focusEvidence() {
    const el = sheet?.querySelector(".spot") || sheet?.querySelector(".hot");
    if (el) el.scrollIntoView({ block: "nearest", inline: "nearest" });
    else if (refs[current]?.start != null && sourceText) {
      const range = locate(sourceText, refs[current]);
      if (
        range &&
        (range.getBoundingClientRect().top <
          viewer.getBoundingClientRect().top ||
          range.getBoundingClientRect().bottom >
            viewer.getBoundingClientRect().bottom)
      )
        viewer.scrollTop +=
          range.getBoundingClientRect().top -
          viewer.getBoundingClientRect().top -
          80;
    }
  }
  function follow(k, back = false) {
    const r = refs[k];
    if (!r) return;
    open(r.id, k);
    if (back)
      article
        .querySelector(`[data-ref="${k}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }
  function readClick(e) {
    const el = e.target.closest("[data-ref]");
    if (el && getSelection().isCollapsed) {
      e.preventDefault();
      follow(+el.dataset.ref);
    }
  }
  function reverse(e) {
    if (!getSelection().isCollapsed) return;
    const found = refs.findIndex(
      (r) =>
        r.id === id &&
        r.start != null &&
        [...locate(sourceText, r).getClientRects()].some(
          (b) =>
            e.clientX >= b.left &&
            e.clientX <= b.right &&
            e.clientY >= b.top &&
            e.clientY <= b.bottom,
        ),
    );
    if (found >= 0) follow(found, true);
  }
  async function toggle() {
    if (side) {
      side = false;
      pen = false;
      box = null;
    } else await open(id, current, page);
  }
  function repaint(focus) {
    if (!window.CSS?.highlights) return;
    const getRange = (r) =>
      r.start == null
        ? null
        : r.id === "summary"
          ? locate(article, r)
          : side && id === r.id && sourceText
            ? locate(sourceText, r)
            : null;
    const paint = (name, list) =>
      CSS.highlights.set(
        name,
        new Highlight(...list.filter(Boolean).map(getRange).filter(Boolean)),
      );
    paint("evidence", [refs[current]]);
    paint("marked", notes);
    paint("focused", [focus]);
  }
  function selection() {
    if (offer?.mark.page && getSelection().isCollapsed) return;
    offer = null;
    const s = getSelection();
    if (!s.rangeCount || s.isCollapsed || pen || dialog?.open) return;
    const range = s.getRangeAt(0),
      root = [article, sourceText].find((el) =>
        el?.contains(range.commonAncestorContainer),
      );
    if (!root) return;
    const result = measure(root, range);
    if (!result?.text.trim()) return;
    const pos = range.getBoundingClientRect();
    offer = {
      mark: { ...result, id: root === article ? "summary" : id },
      x: Math.max(
        8,
        Math.min(innerWidth - 236, pos.left + pos.width / 2 - 112),
      ),
      y: pos.top > 54 ? pos.top - 48 : pos.bottom + 5,
    };
  }
  const coord = (r) =>
    r.id +
    "#" +
    (r.page
      ? `${r.page}@${r.x},${r.y},${r.r},${r.b}`
      : `text@${r.start},${r.end}`);
  async function attach(r, quote = true) {
    if (quote && !pending.some((n) => coord(n) === coord(r)))
      pending = [...pending, r];
    if (!notes.some((n) => coord(n) === coord(r))) notes = [...notes, r];
    clear();
    save();
    repaint();
    if (!quote) {
      flash("已标记");
      return;
    }
    compose = true;
    await tick();
    textarea.focus();
  }
  function remove(r) {
    notes = notes.filter((n) => coord(n) !== coord(r));
    pending = pending.filter((n) => coord(n) !== coord(r));
    repaint();
    save();
  }
  async function jump(r) {
    dialog.close();
    if (r.id !== "summary") await open(r.id, -1, r.page);
    spotlight = r.page ? r : null;
    await tick();
    repaint(r);
    if (r.page) {
      focusEvidence();
      return;
    }
    const root = r.id === "summary" ? article : sourceText,
      range = locate(root, r);
    if (range) {
      const parent = r.id === "summary" ? article.parentElement : viewer;
      parent.scrollTop +=
        range.getBoundingClientRect().top -
        parent.getBoundingClientRect().top -
        100;
    }
  }
  function point(e) {
    const a = sheet.getBoundingClientRect(),
      q = (n) => Math.max(0, Math.min(1000, Math.round(n * 1000)));
    return [
      q((e.clientX - a.left) / a.width),
      q((e.clientY - a.top) / a.height),
    ];
  }
  function down(e) {
    if (!pen || e.button !== 0) return;
    clear();
    spotlight = null;
    const [x, y] = point(e);
    sheet.setPointerCapture(e.pointerId);
    box = { id, page, x, y, r: x, b: y };
  }
  function move(e) {
    if (!box) return;
    [box.r, box.b] = point(e);
    box = { ...box };
  }
  function up(e) {
    if (!box) return;
    move(e);
    const { x, y, r, b } = box;
    box = null;
    pen = false;
    if (Math.abs(x - r) > 4 && Math.abs(y - b) > 4)
      offer = {
        mark: {
          id,
          page,
          x: Math.min(x, r),
          y: Math.min(y, b),
          r: Math.max(x, r),
          b: Math.max(y, b),
        },
        x: Math.max(8, Math.min(innerWidth - 236, e.clientX - 120)),
        y: e.clientY > 58 ? e.clientY - 50 : e.clientY + 6,
      };
  }
  const style = (r) =>
    `left:${Math.min(r.x, r.r) / 10}%;top:${Math.min(r.y, r.b) / 10}%;width:${Math.abs(r.r - r.x) / 10}%;height:${Math.abs(r.b - r.y) / 10}%`;
  async function send(e) {
    e.preventDefault();
    if (busy || (!draft.trim() && !pending.length)) return;
    const entry = {
      text: draft,
      quotes: pending.map((m) => coord(m) + (m.text ? " " + m.text : "")),
    };
    busy = true;
    try {
      if (!demo) {
        const res = await fetch("feedback", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(entry),
        });
        if (!res.ok) throw Error();
      }
      history = [...history, entry];
      draft = "";
      pending = [];
      compose = false;
      save();
      flash(demo ? "已保存在本地演示中" : "反馈已保存到本地服务");
    } catch {
      flash("发送失败，请检查本地服务或缩短内容");
    } finally {
      busy = false;
    }
  }
  function download() {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([editText], { type: "text/markdown" }),
    );
    a.download = "doublecheck.md";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }
  onMount(() => {
    document.title =
      (article.querySelector("h1")?.textContent || "对拍") + " · DoubleCheck";
    repaint();
    focusEvidence();
    document.addEventListener("selectionchange", selection);
    return () => {
      clearTimeout(menuTimeout);
      document.removeEventListener("selectionchange", selection);
    };
  });
  let source = $derived(sources.find((s) => s.id === id));
  let pdf = $derived(source?.path === ".pdf");
  let src = $derived(
    source?.path
      ? demo
        ? "demo/" + (pdf ? `p${page}.jpg` : id)
        : `file/${id}`
      : "",
  );
  let shown = $derived(
    refs
      .map((r, i) => ({ ...r, i }))
      .filter((r) => r.id === id && r.page === page),
  );
  $effect(() => {
    if (article) decorate(current, hover, id, side);
  });
</script>

<svelte:window
  onpointerdown={(e) => {
    if (!e.target.closest('.quick,[title="标记与反馈"]')) dialog.close();
    if (offer?.mark.page && !e.target.closest(".popup")) clear();
  }}
  onkeydown={(e) => {
    if (
      (e.ctrlKey || e.metaKey) &&
      e.key.toLowerCase() === "k" &&
      !editor?.open
    ) {
      e.preventDefault();
      search();
    }
    if (e.key === "Escape") {
      dialog.close();
      clear();
      pen = false;
      box = null;
    }
  }}
/>
<header>
  <div class="brand">
    <CheckCheck size={26} strokeWidth={2.8} />对拍 <b>DoubleCheck</b>
  </div>
  {#if doc.session}<small class="session" title="会话 ID（前 8 位）">
      {doc.session}
    </small>{/if}
  <div class="spacer"></div>
  {#if demo}<select
      aria-label="切换样例"
      value={example}
      onchange={(e) => change(e.currentTarget.value)}
    >
      <option value="plain">纯 Markdown</option><option value="chat">
        对话引用
      </option><option value="report">
        图文年报
      </option>{#if example === "custom"}<option value="custom" disabled>
          自定义
        </option>{/if}
    </select><button onclick={() => editor.showModal()}>编辑</button>{/if}
  {#if notes.length || history.length}<button
      onmouseenter={quickMenu}
      onmouseleave={hideMenu}
      onclick={quickMenu}
      title="标记与反馈"
    >
      <Highlighter />{notes.length || ""}
    </button>{/if}
  <button title="反馈" onclick={() => (compose = !compose)}>
    <MessageSquare />
  </button>
  <i></i><button title="显示或隐藏原文" aria-pressed={side} onclick={toggle}>
    <PanelRight />
  </button>
</header>
<main class={{ side }}>
  <section class="reading">
    <div class="scroll">
      <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_mouse_events_have_key_events, a11y_click_events_have_key_events -->
      <article
        bind:this={article}
        onclick={readClick}
        onmouseover={(e) =>
          (hover = Number(e.target.closest("[data-ref]")?.dataset.ref ?? -1))}
        onmouseleave={() => (hover = -1)}
      >
        {@html html}
      </article>
    </div>
    {#if compose}<form bind:this={form} onsubmit={send}>
        {#if pending.length}<div class="chips">
            {#each pending as r, j}<div>
                <button
                  type="button"
                  title={r.text || "原文区域"}
                  onclick={() => jump(r)}
                >
                  {coord(r)}
                </button><button
                  type="button"
                  title="移除引用"
                  onclick={() => {
                    pending = pending.filter((_, i) => i !== j);
                    save();
                  }}
                >
                  <X size={13} />
                </button>
              </div>{/each}
          </div>{/if}
        <div class="line">
          <button type="button" title="收起" onclick={() => (compose = false)}>
            <X />
          </button><textarea
            aria-label="反馈"
            rows="1"
            bind:this={textarea}
            bind:value={draft}
            disabled={busy}
            oninput={() => tick().then(save)}
            onkeydown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                e.preventDefault();
                form.requestSubmit();
              }
            }}
            placeholder="选中文字引用，或写下你的反馈…"></textarea><button
            class="send"
            title="发送反馈"
            disabled={busy || (!draft.trim() && !pending.length)}
          >
            <ArrowUp />
          </button>
        </div>
      </form>{/if}
  </section>
  {#if side && source}
    <section class="browser">
      <div class="tabbar">
        <div class="tabs" bind:this={tabs}>
          {#each sources as s}<button
              class={{ selected: id === s.id }}
              title={s.title}
              onclick={() =>
                open(
                  s.id,
                  refs[current]?.id === s.id
                    ? current
                    : refs.findIndex((r) => r.id === s.id),
                )}
            >
              {#if s.id === "prompt"}<UserRound
                  color="#215bcf"
                />{:else if s.path === ".pdf"}<FileText
                  color="#dc5652"
                />{:else if s.path}<Image
                  color="#338668"
                />{:else if s.id.endsWith(".html")}<Globe />{:else}<FileText
                />{/if}<span>{s.title}</span>
            </button>{/each}
        </div>
        <button class="find" title="搜索文件与字段 · Ctrl/⌘ K" onclick={search}>
          <Search />
        </button>
      </div>
      {#if src}<div class="tools">
          <div class="spacer"></div>
          {#if pdf}<button
              title="上一页"
              disabled={page <= 1}
              onclick={() => page--}
            >
              <ChevronLeft />
            </button><small>{page} / {total}</small><button
              title="下一页"
              disabled={page >= total}
              onclick={() => page++}
            >
              <ChevronRight />
            </button><i></i>{/if}
          <button
            title="缩小"
            disabled={zoom <= 60}
            onclick={() => (zoom -= 20)}
          >
            <Minus />
          </button><button title="还原缩放" onclick={() => (zoom = 100)}>
            {zoom}%
          </button><button
            title="放大"
            disabled={zoom >= 240}
            onclick={() => (zoom += 20)}
          >
            <Plus />
          </button>
          {#if src}<i></i><button
              title="拖动框选 PDF 或图片"
              aria-pressed={pen}
              onclick={() => (pen = !pen)}
            >
              <Scan />标注
            </button>{/if}
        </div>{/if}
      <div class={["viewer", { paper: src }]} bind:this={viewer}>
        {#if src}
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
              {#key id + ":" + page}<canvas
                  {@attach (canvas) =>
                    pdfPage(canvas, {
                      src,
                      page,
                      loaded: (n) => {
                        total = n;
                        focusEvidence();
                      },
                      fail: () => flash("无法载入该 PDF 页面"),
                    }).destroy}
                ></canvas>{/key}
            {:else}<img
                alt={source.title}
                draggable="false"
                {src}
                onload={focusEvidence}
              />{/if}
            {#each shown as r}<button
                class={[
                  "region",
                  { hot: current === r.i, over: hover === r.i },
                ]}
                style={style(r)}
                onmouseenter={() => (hover = r.i)}
                onmouseleave={() => (hover = -1)}
                title="返回引用"
                onclick={() => follow(r.i, true)}
              ></button>{/each}
            {#each notes.filter((r) => r.id === id && r.page === page) as r}<button
                class="region note"
                data-note={coord(r)}
                title="引用此标记"
                style={style(r)}
                onclick={() => attach(r)}
              ></button>{/each}
            {#if spotlight?.id === id && spotlight.page === page}<div
                class="region spot"
                style={style(spotlight)}
              ></div>{/if}
            {#if offer?.mark.page === page && offer?.mark.id === id}<div
                class="region note"
                style={style(offer.mark)}
              ></div>{/if}
            {#if box}<div class="region note" style={style(box)}></div>{/if}
          </div>
        {:else}
          <div class="textSource">
            <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
            <div bind:this={sourceText} onclick={reverse}>{source.text}</div>
          </div>
        {/if}
      </div>
    </section>{/if}
</main>
<Find bind:this={finder} {sources} {refs} {article} {demo} {choose} />
{#if offer}<div
    class="popup"
    bind:this={popup}
    style:left={offer.x + "px"}
    style:top={offer.y + "px"}
  >
    <button
      onmousedown={(e) => e.preventDefault()}
      onclick={() => attach(offer.mark, false)}
    >
      仅标记
    </button>
    <button
      onmousedown={(e) => e.preventDefault()}
      onclick={() => attach(offer.mark)}
    >
      <Highlighter />标记并引用
    </button><button title="取消" onclick={clear}><X /></button>
  </div>{/if}
{#if notice || pen}<div class="toast" role="status">
    {pen ? "拖动框选，Esc 退出" : notice}
  </div>{/if}
<dialog
  class="quick"
  bind:this={dialog}
  onmouseenter={quickMenu}
  onmouseleave={hideMenu}
>
  <div class="line">
    <h3>标记与反馈</h3>
    <div class="spacer"></div>
    <button title="关闭" onclick={() => dialog.close()}><X /></button>
  </div>
  {#if !notes.length && !history.length}<p>
      选中文字，或在图片和 PDF 上框选区域，添加到反馈中。
    </p>{/if}
  {#each notes as r}<div class="entry">
      <button onclick={() => jump(r)}>
        {r.text || "原文区域"}<small>{coord(r)}</small>
      </button><button
        onclick={() => {
          dialog.close();
          attach(r);
        }}
      >
        引用
      </button><button title="删除标记" onclick={() => remove(r)}><X /></button>
    </div>{/each}
  {#if demo}<button onclick={reset}>清空本页标记和反馈</button>{/if}
  {#each history.slice().reverse() as m}<div class="reply">
      {m.text}{#each m.quotes as q}<button
          disabled={!quoteTarget(q)}
          onclick={() => jump(quoteTarget(q))}
          title="跳到反馈位置"
        >
          {q}
        </button>{/each}
    </div>{/each}
</dialog>
{#if demo}
  <dialog class="editor" bind:this={editor}>
    <div class="line">
      <h3>试写 Markdown</h3>
      <div class="spacer"></div>
      <button title="关闭" onclick={() => editor.close()}><X /></button>
    </div>
    <textarea aria-label="Markdown" bind:value={editText}></textarea>
    <details>
      <summary>对话来源（可选）</summary><textarea
        placeholder="我的提问 · 链接写法 [提问](#prompt)"
        bind:value={editPrompt}></textarea>
    </details>
    <div class="line">
      <input
        hidden
        type="file"
        id="load"
        accept=".md,.markdown,.txt"
        onchange={async (e) => {
          const f = e.currentTarget.files[0];
          if (f) editText = await f.text();
        }}
      /><label for="load">打开本地文件</label><button
        onclick={download}
        title="下载当前文档"
      >
        <Download />
      </button>
      <div class="spacer"></div>
      <button class="send" disabled={!editText.trim()} onclick={apply}>
        预览
      </button>
    </div>
  </dialog>{/if}
