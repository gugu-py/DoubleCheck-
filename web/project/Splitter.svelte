<script>
  let { ratio = $bindable() } = $props();
  let drag = $state.raw(null);

  function start(e) {
    if (e.button !== 0 || drag) return;
    const handle = e.currentTarget;
    const width = handle.previousElementSibling.offsetWidth + handle.nextElementSibling.offsetWidth;
    if (!width) return;
    e.preventDefault();
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(e.pointerId);
    drag = { id: e.pointerId, x: e.clientX, ratio, width };
  }
  function move(e) {
    if (drag?.id !== e.pointerId) return;
    const next = drag.ratio + 100 * (e.clientX - drag.x) / drag.width;
    ratio = Math.max(20, Math.min(80, Math.round(next)));
  }
</script>

<input type="range" min="20" max="80" step="1" value={ratio}
  aria-label="交付物栏宽度" aria-valuetext={`${ratio}%`} title="左右拖动调整栏宽，双击恢复默认"
  class={{ dragging: !!drag }} onpointerdown={start} onpointermove={move}
  onpointerup={() => drag = null} onpointercancel={() => drag = null}
  onlostpointercapture={() => drag = null} ondblclick={() => ratio = 45}
  oninput={e => ratio = e.currentTarget.valueAsNumber} />

<style>
  input {
    position: relative; z-index: 3; justify-self: center; align-self: stretch;
    appearance: none; width: 11px; height: 100%; margin: 0; padding: 0; cursor: col-resize;
    touch-action: none; user-select: none;
    background: linear-gradient(var(--grip, var(--muted)) 0 0) center / 3px 32px no-repeat,
                linear-gradient(var(--grip, var(--line)) 0 0) center / 1px 100% no-repeat;
  }
  input::-webkit-slider-thumb { appearance: none; width: 0; }
  input::-moz-range-thumb { border: none; width: 0; background: transparent; }
  input::-moz-range-track { background: transparent; }
  input:hover, input:focus-visible, input.dragging { --grip: var(--blue); background-color: color-mix(in srgb, var(--blue) 12%, transparent); }
  @media (max-width: 760px) { input { display: none; } }
</style>
