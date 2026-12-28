<script>
  import { onMount } from "svelte";
  let { html, current, hover = $bindable(), root = $bindable(), follow } = $props();

  onMount(() => {
    document.title =
      (root.querySelector("h1")?.textContent || "对拍") + " · DoubleCheck";
  });
  $effect(() => {
    root?.querySelectorAll("[data-ref]").forEach((el) => {
      const k = +el.dataset.ref;
      el.classList.toggle("chosen", k === current);
      el.classList.toggle("hover", k === hover);
    });
  });
  function readClick(e) {
    const el = e.target.closest("[data-ref]");
    if (el && getSelection().isCollapsed) {
      e.preventDefault();
      follow(+el.dataset.ref);
    }
  }
</script>

<div class="scroll">
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions, a11y_mouse_events_have_key_events, a11y_click_events_have_key_events -->
  <article
    bind:this={root}
    onclick={readClick}
    onmouseover={(e) => (hover = Number(e.target.closest("[data-ref]")?.dataset.ref ?? -1))}
    onmouseleave={() => (hover = -1)}
  >
    {@html html}
  </article>
</div>
