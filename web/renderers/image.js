import { createImageAnnotator } from '@annotorious/annotorious';
import '@annotorious/annotorious/annotorious.css';
import Panzoom from '@panzoom/panzoom';
import { center, imageAnnotation, imageBox, ink } from './media.js';
import './media.css';

export async function mount(ctx) {
  const { signal, root } = ctx;
  if (signal.aborted) return;
  const stage = document.createElement('div');
  stage.className = 'dc-image';
  const frame = document.createElement('div');
  const img = new Image();
  img.alt = ctx.file;
  img.draggable = false;
  let pan, anno, observer;
  function dispose() {
    observer?.disconnect();
    pan?.destroy();
    anno?.destroy();
    stage.remove();
    img.removeAttribute('src');
    signal.removeEventListener('abort', dispose);
  }
  signal.addEventListener('abort', dispose, { once: true });
  try {
    img.src = ctx.url;
    await img.decode();
    if (signal.aborted) return;
    frame.append(img);
    stage.append(frame);
    root.append(stage);

    // Panzoom translates in pre-scale pixels about the frame's center. Keep
    // the same point centered when the splitter changes the fitted size.
    let width = 0;
    function fit() {
      const scale = Math.min(1, stage.clientWidth * .96 / img.naturalWidth,
        stage.clientHeight * .96 / img.naturalHeight);
      if (!scale) return;
      const next = img.naturalWidth * scale;
      frame.style.width = `${next}px`;
      if (width && width !== next) {
        const { x, y } = pan.getPan();
        pan.pan(x * next / width, y * next / width, { force: true });
      }
      width = next;
    }
    fit();
    anno = createImageAnnotator(img, { userSelectAction: 'SELECT', disableUndoRedoKeys: true });
    pan = Panzoom(frame, { canvas: true, noBind: true, disableZoom: true, minScale: .1, maxScale: 10 });
    observer = new ResizeObserver(fit);
    observer.observe(stage);
    // Panzoom initializes its translation in a timer. Finish that before the
    // parent can issue a jump to a reference in a newly opened image.
    await new Promise(resolve => setTimeout(resolve, 0));
  } catch (error) {
    if (signal.aborted) return;
    dispose();
    throw error;
  }
  if (signal.aborted) return;

  let marks = new Map(), geometry;
  anno.on('createAnnotation', a => {
    if (signal.aborted) return;
    // Only parent-owned marks persist, including when the composer is cancelled.
    anno.removeAnnotation(a.id);
    const box = imageBox(a.target.selector.geometry, img);
    if (box) ctx.add({ kind: 'image', boxes: [box] });
  });
  anno.on('selectionChanged', items => {
    const id = items[0]?.id;
    if (!signal.aborted && marks.has(id)) ctx.select(id);
  });

  const layer = anno.element.querySelector('svg');
  let start, hovered = null;
  function hover(id = null) {
    if (id === hovered) return;
    hovered = id;
    ctx.hover?.(id);
  }
  layer.addEventListener('pointerleave', () => hover(), { signal });
  layer.addEventListener('pointerdown', e => {
    hover();
    if (e.button !== 0 || !e.isPrimary) return e.stopImmediatePropagation();
    start = e;
    if (anno.isDrawingEnabled()) layer.setPointerCapture(e.pointerId);
  }, { signal, capture: true });
  for (const type of ['pointerup', 'pointercancel']) {
    window.addEventListener(type, e => {
      if (start?.pointerId === e.pointerId) start = null;
    }, { signal, capture: true });
  }
  layer.addEventListener('pointercancel', () => anno.cancelDrawing(), { signal });
  window.addEventListener('keydown', e => {
    if (e.key === 'Escape') anno.cancelDrawing();
  }, { signal });
  // Route the end of a pan to the stage instead of clicking a rectangle.
  layer.addEventListener('pointermove', e => {
    // Annotorious has already hit-tested this move synchronously in SVG space.
    if (!start && !e.buttons && e.pointerType !== 'touch') {
      const id = anno.state.hover.current;
      hover(marks.has(id) ? id : null);
    }
    if (e.buttons && !anno.isDrawingEnabled() && start?.pointerId === e.pointerId &&
        Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) > 3) {
      stage.setPointerCapture(e.pointerId);
      start = null;
    }
  }, { signal });
  ctx.modes({
    框选() {
      pan.destroy();
      pan.setOptions({ cursor: 'crosshair' });
      anno.setDrawingEnabled(true);
      ctx.hint('拖动框选图片区域，按 Esc 取消。');
    },
    移动() {
      anno.cancelDrawing();
      anno.setDrawingEnabled(false);
      pan.setOptions({ cursor: 'grab' });
      pan.bind();
      ctx.hint('拖动平移图片，点击标注定位。批注见顶部「标注」。');
    },
  });

  return {
    paint(items, selected) {
      marks = new Map(items.filter(m => m.anchor.kind === 'image').map(m => [m.id, m]));
      // Focus changes only affect ink. Replacing the store also resets the
      // selection and can feed lifecycle events back into the parent.
      const next = JSON.stringify([...marks.values()].map(m => [m.id, m.anchor.boxes[0]]));
      if (next !== geometry) {
        geometry = next;
        anno.setAnnotations([...marks.values()].map(m => imageAnnotation(m, img)));
      }
      anno.setStyle(a => {
        const mark = marks.get(a.id);
        if (mark) return { ...ink(mark, selected), fillOpacity: .24, strokeWidth: 2 };
      });
    },
    jump({ anchor }) {
      const [x, y] = center(anchor.boxes[0]);
      pan.pan((.5 - x) * img.clientWidth, (.5 - y) * img.clientHeight, { force: true });
    },
    zoom(scale) { pan.zoom(scale, { force: true }); },
  };
}
