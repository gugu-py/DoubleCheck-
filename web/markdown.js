import MarkdownIt from "markdown-it";
// Never turn agent-supplied HTML into DOM. Only the renderer emits controls.
export function render(markdown, sources) {
  const md = new MarkdownIt({ html: false, breaks: false });
  const escape = md.utils.escapeHtml;
  // Keep the native table layout inside a pane-local scrollport.
  md.renderer.rules.table_open = () => '<div class="tableScroll" tabindex="0" role="region" aria-label="表格"><table>\n';
  md.renderer.rules.table_close = () => '</table></div>\n';
  const refs = [];
  const inline = new MarkdownIt({ html: false }).disable([
    "link",
    "image",
    "autolink",
  ]);
  function anchor(id, loc = "") {
    const src = sources.find((s) => s.id === id);
    if (!src) return;
    const pos = loc.split("@"),
      nums = pos[1]?.split(",").map(Number) || [];
    let ref = { id, loc };
    if (loc) {
      if (pos[0] === "text") {
        const [start, end] = nums;
        if (
          !src.text ||
          nums.length !== 2 ||
          start >= end ||
          end > src.text.length
        )
          return;
        Object.assign(ref, { start, end });
      } else {
        const [x, y, r, b] = nums,
          page = +pos[0];
        if (
          !src.path ||
          nums.length !== 4 ||
          x >= r ||
          y >= b ||
          r > 1000 ||
          b > 1000 ||
          !Number.isSafeInteger(page) ||
          page < 1 ||
          (src.path !== ".pdf" && page !== 1)
        )
          return;
        Object.assign(ref, { page, x, y, r, b });
      }
    }
    return refs.push(ref) - 1;
  }
  md.inline.ruler.before("html_inline", "dc", (state, silent) => {
    if (state.src[state.pos] !== "<") return false;
    const input = state.src.slice(state.pos, state.posMax);
    const wrapped =
      /^<dc ref="([\w.-]+)(?:#((?:\d+|text)@\d+(?:,\d+)+))?">([^<\n]+)<\/dc>/.exec(
        input,
      );
    const match =
      wrapped || /^<!--dc:([\w.-]+)#((?:\d+|text)@\d+(?:,\d+)+)-->/.exec(input);
    if (!match) return false;
    if (!silent) state.push("dc", "", 0).meta = match;
    state.pos += match[0].length;
    return true;
  });
  md.renderer.rules.dc = (tokens, i) => {
    const [, id, loc, phrase] = tokens[i].meta,
      k = anchor(id, loc);
    // An independent, HTML-disabled inline parser keeps nested controls out of citations.
    const body = phrase ? inline.renderInline(phrase) : "";
    if (k === undefined)
      return body + '<small title="缺少来源或坐标无效">〔未定位〕</small>';
    const src = sources.find((s) => s.id === id),
      label = src.path === ".pdf" ? "P." + refs[k].page : src.title;
    if (phrase)
      return `<a class="phrase" data-ref="${k}" href="#${id}" title="${escape(src.title)}${refs[k].page ? " · P." + refs[k].page : ""}">${body}</a>`;
    return `<button class="cite" data-ref="${k}" title="${escape(src.title)}">${escape(label)}</button>`;
  };
  md.renderer.rules.link_open = (tokens, i, opts, env, self) => {
    const token = tokens[i],
      href = token.attrGet("href");
    if (href.startsWith("#")) {
      const k = anchor(href.slice(1));
      if (k !== undefined) token.attrSet("data-ref", String(k));
    } else {
      token.attrSet("target", "_blank");
      token.attrSet("rel", "noopener noreferrer");
    }
    return self.renderToken(tokens, i, opts);
  };
  md.renderer.rules.image = (tokens, i) => escape(tokens[i].content || "图片");
  return { html: md.render(markdown), refs };
}
