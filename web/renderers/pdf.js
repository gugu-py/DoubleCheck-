import { getDocument, PDFWorker, AnnotationMode, AnnotationEditorType } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { EventBus, PDFViewer, PDFFindController, PDFLinkService, FindState } from 'pdfjs-dist/legacy/web/pdf_viewer.mjs';
import workerSource from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?raw';
import 'pdfjs-dist/legacy/web/pdf_viewer.css';
import { EmbeddedPDFData } from './pdf-assets.js';
import { center, ink, point, rectangle, textBoxes } from './media.js';
import './media.css';

export async function mount(ctx) {
  const { root, signal } = ctx;
  const response = await fetch(ctx.url, { signal });
  if (!response.ok) throw new Error(`PDF 读取失败（${response.status}）`);
  const data = await response.arrayBuffer();
  if (signal.aborted) return;

  const container = document.createElement('div');
  container.className = 'dc-pdf';
  container.tabIndex = 0;
  container.setAttribute('aria-label', ctx.file);
  const pages = document.createElement('div');
  pages.className = 'pdfViewer';
  container.append(pages);
  root.append(container);

  // Each pane owns a port. GlobalWorkerOptions.workerPort would couple the
  // lifetime of one viewer to document changes in the other pane.
  const url = URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' }));
  const lifetime = new AbortController();
  const stop = lifetime.signal;
  const eventBus = new EventBus();
  const linkService = new PDFLinkService({ eventBus });
  linkService.externalLinkEnabled = false;
  const findController = new PDFFindController({ eventBus, linkService });
  let port, worker, task, viewer, observer;
  const failure = Promise.withResolvers();
  async function dispose() {
    signal.removeEventListener('abort', dispose);
    if (signal.aborted) failure.reject(signal.reason);
    lifetime.abort();
    observer?.disconnect();
    viewer?.setDocument(null);
    linkService.setDocument(null);
    viewer?.l10n.destroy();
    container.remove();
    URL.revokeObjectURL(url);
    try {
      await task?.destroy();
    } catch (error) {
      console.warn('PDF 清理失败', error);
    } finally {
      worker?.destroy();
      port?.terminate();
    }
  }
  signal.addEventListener('abort', dispose, { once: true });
  try {
    port = new Worker(url, { type: 'module' });
    port.addEventListener('error', () => failure.reject(new Error('PDF 工作线程启动失败')), { signal: stop });
    worker = new PDFWorker({ port });
    task = getDocument({
      data, worker, BinaryDataFactory: EmbeddedPDFData, useWorkerFetch: false,
      isEvalSupported: false, enableXfa: false,
    });
    const doc = await Promise.race([task.promise, failure.promise]);
    if (stop.aborted) return;
    // Render the page and selectable text only. No action/link/form layer,
    // scripting manager, automatic URL detection or embedded PDF editors.
    viewer = new PDFViewer({
      container, viewer: pages, eventBus, linkService, findController, abortSignal: stop,
      annotationMode: AnnotationMode.DISABLE, annotationEditorMode: AnnotationEditorType.DISABLE,
      enableAutoLinking: false, removePageBorders: true,
    });
    linkService.setViewer(viewer);
    linkService.setDocument(doc);
    const ready = Promise.withResolvers();
    eventBus.on('pagesinit', ready.resolve, { once: true });
    viewer.setDocument(doc);
    viewer.pagesPromise.catch(ready.reject);
    await Promise.race([ready.promise, failure.promise]);
    if (stop.aborted) return;

    // PDF.js creates this with the same ID in every viewer. It retains a
    // direct reference, so use the equivalent hidden class instead.
    const copy = container.querySelector('#hiddenCopyElement');
    if (copy) {
      copy.removeAttribute('id');
      copy.classList.add('hiddenCanvasElement');
    }
    const first = viewer.getPageView(0);
    const pageWidth = first.width / first.scale;
    let zoom = 1;
    function fit() {
      if (container.clientWidth > 0) viewer.currentScale = zoom * Math.min(1.25, container.clientWidth * .96 / pageWidth);
    }
    fit();
    observer = new ResizeObserver(fit);
    observer.observe(container);
    const marks = annotate(ctx, viewer, eventBus, stop);
    const find = search(container, eventBus, stop);
    return { ...marks, find, zoom(scale) { zoom = scale; fit(); } };
  } catch (error) {
    if (stop.aborted) return;
    dispose();
    throw error;
  }
}

function search(container, eventBus, signal) {
  const output = document.createElement('output');
  output.className = 'dc-pdf-results';
  container.after(output);
  signal.addEventListener('abort', () => output.remove());
  let query = '';
  function report({ state, matchesCount: { current, total } }) {
    if (!query || state === FindState.PENDING) return;
    if (state === FindState.NOT_FOUND) output.textContent = '没有找到文字';
    else if (current) output.textContent = `${current} / ${total}`;
  }
  eventBus.on('updatefindmatchescount', report, { signal });
  eventBus.on('updatefindcontrolstate', report, { signal });
  return (value, step) => {
    query = value.trim();
    output.textContent = '';
    if (!query) return eventBus.dispatch('findbarclose');
    eventBus.dispatch('find', { type: 'again', query, highlightAll: true, findPrevious: step < 0 });
  };
}

function place(node, box) {
  const [left, top, width, height] = box.map(n => `${n * 100}%`);
  Object.assign(node.style, { left, top, width, height });
}

function annotate(ctx, viewer, eventBus, signal) {
  const { container } = viewer;
  const byPage = new Map();
  let selected, drag, pendingJump, drawing = false;

  function reveal(anchor) {
    const view = viewer.getPageView(anchor.page - 1);
    const [x, y] = center(anchor.boxes[0]);
    const rect = view.div.getBoundingClientRect();
    const pane = container.getBoundingClientRect();
    container.scrollBy(rect.left - pane.left + x * rect.width - container.clientWidth / 2,
      rect.top - pane.top + y * rect.height - container.clientHeight / 2);
  }

  function render(number) {
    const page = viewer.getPageView(number - 1)?.div;
    if (!page) return;
    page.querySelectorAll('.dc-pdf-mark').forEach(el => el.remove());
    for (const mark of byPage.get(number) ?? []) {
      const { stroke, fill } = ink(mark, selected);
      for (const box of mark.anchor.boxes) {
        const el = document.createElement('div');
        el.className = 'dc-pdf-box dc-pdf-mark';
        el.classList.toggle('quoted', !!mark.anchor.quote);
        el.classList.toggle('focus', mark.id === selected);
        el.style.color = stroke;
        el.style.outlineColor = stroke;
        el.style.backgroundColor = fill + '40';
        place(el, box);
        page.append(el);
      }
    }
  }
  // Until loaded, mixed-size pages have page one's placeholder dimensions.
  eventBus.on('pagerender', ({ pageNumber }) => {
    if (pendingJump?.page === pageNumber) {
      reveal(pendingJump);
      pendingJump = null;
    }
  }, { signal });
  // PDF.js discards page children when zooming or evicting a cached page.
  eventBus.on('pagerendered', ({ pageNumber, error }) => {
    if (error) ctx.hint(`第 ${pageNumber} 页渲染失败。`);
    if (byPage.has(pageNumber)) render(pageNumber);
  }, { signal });

  // Hit-test in page space so overlays never block native text selection.
  function hitTest(number, [u, v]) {
    const hits = byPage.get(number)?.filter(m => m.anchor.boxes.some(([x, y, w, h]) =>
      u >= x && u <= x + w && v >= y && v <= y + h));
    return hits?.find(m => m.id === selected) ?? hits?.at(-1);
  }
  let hovered = null;
  function hover(id = null) {
    if (id === hovered) return;
    hovered = id;
    ctx.hover?.(id);
  }
  function cancel() {
    drag?.preview?.remove();
    drag = null;
  }
  ctx.modes({
    划词() {
      cancel();
      drawing = false;
      container.classList.remove('drawing');
      ctx.hint('在同一页内划选文字。扫描件请用框选。');
    },
    框选() {
      drawing = true;
      container.classList.add('drawing');
      ctx.hint('拖动框选页面区域，按 Esc 取消。');
    },
  });
  window.addEventListener('keydown', e => { if (e.key === 'Escape') cancel(); }, { signal });
  container.addEventListener('pointerleave', () => hover(), { signal });
  container.addEventListener('pointercancel', cancel, { signal });
  // Native text selection can end outside the viewer without pointer capture.
  window.addEventListener('pointerup', e => { if (drag?.pointer === e.pointerId) cancel(); }, { signal });
  container.addEventListener('lostpointercapture', cancel, { signal });
  container.addEventListener('pointerdown', e => {
    hover();
    const page = e.target.closest('.page');
    if (!page || e.button !== 0 || !e.isPrimary) return;
    const start = point(page.getBoundingClientRect(), e.clientX, e.clientY);
    drag = { page, start, pointer: e.pointerId };
    if (!drawing) return;
    e.preventDefault();
    container.setPointerCapture(e.pointerId);
    const preview = drag.preview = document.createElement('div');
    preview.className = 'dc-pdf-box';
    page.append(preview);
  }, { signal });
  container.addEventListener('pointermove', e => {
    if (drag) {
      if (!drag.preview || drag.pointer !== e.pointerId) return;
      const end = point(drag.page.getBoundingClientRect(), e.clientX, e.clientY);
      place(drag.preview, rectangle(drag.start, end) ?? [0, 0, 0, 0]);
      return;
    }
    if (e.buttons || e.pointerType === 'touch') return;
    const page = e.target.closest('.page');
    if (!page) return hover();
    const pos = point(page.getBoundingClientRect(), e.clientX, e.clientY);
    hover(hitTest(Number(page.dataset.pageNumber), pos)?.id);
  }, { signal });
  container.addEventListener('pointerup', e => {
    if (drag?.pointer !== e.pointerId) return;
    const { page, start, preview } = drag;
    cancel();
    const number = Number(page.dataset.pageNumber);
    const bounds = page.getBoundingClientRect();
    const end = point(bounds, e.clientX, e.clientY);
    const dx = Math.abs(start[0] - end[0]) * bounds.width;
    const dy = Math.abs(start[1] - end[1]) * bounds.height;
    if (preview && dx >= 3 && dy >= 3) {
      ctx.add({ kind: 'pdf', page: number, boxes: [rectangle(start, end)] });
      return;
    }
    const selection = window.getSelection();
    if (!drawing && selection?.rangeCount && !selection.isCollapsed) {
      const range = selection.getRangeAt(0);
      if (!page.contains(range.startContainer) || !page.contains(range.endContainer)) {
        ctx.hint('请按页分别划选文字。');
        return;
      }
      const quote = selection.toString().trim();
      const boxes = textBoxes(bounds, range.getClientRects());
      if (!quote || !boxes.length) return;
      if (boxes.length > 4096 || new TextEncoder().encode(quote).length > 65536) {
        ctx.hint('文字过长，请分段划选。');
        return;
      }
      selection.removeAllRanges();
      ctx.add({ kind: 'pdf', page: number, boxes, quote });
      return;
    }
    if (dx > 3 || dy > 3) return;
    const hit = hitTest(number, end);
    if (hit) ctx.select(hit.id);
  }, { signal });

  return {
    paint(items, id) {
      const dirty = new Set(byPage.keys());
      byPage.clear();
      selected = id;
      for (const item of items) {
        const { kind, page } = item.anchor;
        if (kind !== 'pdf') continue;
        if (!byPage.has(page)) byPage.set(page, []);
        byPage.get(page).push(item);
        dirty.add(page);
      }
      dirty.forEach(render);
    },
    jump({ anchor }) {
      const view = viewer.getPageView(anchor.page - 1);
      if (!view) return ctx.hint(`找不到第 ${anchor.page} 页。`);
      const pageOnly = anchor.kind === 'page';
      pendingJump = pageOnly || view.pdfPage ? null : anchor;
      viewer.currentPageNumber = anchor.page;
      if (!pageOnly) reveal(anchor);
    },
  };
}
