import { read, utils } from "xlsx";
import { AllCommunityModule, createGrid, themeQuartz } from "ag-grid-community";
import {
  bindSelection, cellAnchor, cellText, contains, decodeRange, gridHitTest, rectangle, sheetMarks,
} from "./excel-selection.js";
import "./excel.css";

const rowHeight = 30;
const theme = themeQuartz.withParams({
  accentColor: "#14765e", foregroundColor: "#192538", borderColor: "#dfe5ed",
  headerBackgroundColor: "#f3f6fa", headerTextColor: "#526888",
  fontFamily: "inherit", fontSize: 13, spacing: 5,
  columnBorder: true, headerColumnBorder: true, wrapperBorder: false, wrapperBorderRadius: 0,
});

function element(tag, className) {
  const node = document.createElement(tag);
  node.className = className;
  if (tag === "button") node.type = "button";
  return node;
}

function sheetOptions(ws, last, rules, onCellKeyDown) {
  const rowCount = last.r + 1;
  const columns = Array.from({ length: last.c + 1 }, (_, c) => ({
    headerName: utils.encode_col(c), colId: String(c), width: 136,
    valueGetter: ({ node }) => cellText(ws, node.rowIndex, c),
    tooltipValueGetter: ({ value }) => value,
    cellClassRules: rules,
  }));
  return {
    theme, rowHeight, headerHeight: 32,
    animateRows: false, suppressRowHoverHighlight: true,
    enableBrowserTooltips: true,
    defaultColDef: {
      editable: false, sortable: false, filter: false, resizable: true,
      suppressMovable: true, lockPinned: true, cellDataType: false,
    },
    columnDefs: [{
      headerName: "", colId: "row", pinned: "left", width: rowCount > 99999 ? 80 : 60,
      resizable: false, suppressNavigable: true, cellClass: "xl-row",
      valueGetter: ({ node }) => node.rowIndex + 1,
    }, ...columns],
    // Don't turn a sparse !ref into a dense matrix, or allocate a RowNode for
    // every possible Excel row. The grid only needs a bounded cache of indices.
    rowModelType: "infinite", infiniteInitialRowCount: rowCount, maxBlocksInCache: 4,
    datasource: {
      getRows({ startRow, endRow, successCallback }) {
        const length = Math.min(rowCount, endRow) - startRow;
        successCallback(Array.from({ length }, (_, i) => ({ r: startRow + i })), rowCount);
      },
    },
    onCellKeyDown,
  };
}

export async function mount(ctx) {
  const { root, signal } = ctx;
  const response = await fetch(ctx.url, { signal });
  if (!response.ok) throw new Error(`无法读取工作簿（${response.status}）`);
  const bytes = await response.arrayBuffer();
  signal.throwIfAborted();
  const book = read(bytes, { type: "array", cellHTML: false });
  if (!book.SheetNames.length) throw new Error("工作簿中没有工作表");

  const viewer = element("div", "dc-excel");
  const grid = element("div", "dc-excel-grid");
  const bar = element("div", "dc-excel-bar");
  const tabs = element("div", "dc-excel-sheets");
  const address = element("button", "dc-excel-address");
  tabs.setAttribute("aria-label", "工作表");
  address.title = "使用所选单元格添加标注或引用";
  bar.append(tabs, address);
  viewer.append(grid, bar);
  root.append(viewer);

  let api, controller, sheet, selection, resetSelection;
  let marks = [], selectedId, markAt;
  const buttons = new Map();
  const worksheet = () => book.Sheets[sheet];
  const dimensions = (name) => decodeRange(book.Sheets[name]?.["!ref"] ?? "A1")?.e;

  let hovered = null;
  function hover(id = null) {
    if (id === hovered) return;
    hovered = id;
    ctx.hover?.(id);
  }
  grid.addEventListener("pointermove", e => {
    if (e.buttons || e.pointerType === "touch" || grid.hasPointerCapture?.(e.pointerId)) return;
    // Unlike a drag endpoint, a hover must not clamp headers or empty space to a cell.
    const cell = e.target.closest(".ag-cell[col-id]");
    const col = cell?.getAttribute("col-id");
    const row = cell?.closest(".ag-row[row-index]");
    if (!row || !/^\d+$/.test(col)) return hover();
    hover(markAt(+row.getAttribute("row-index"), +col)?.id);
  }, { signal });
  for (const type of ["pointerdown", "pointerleave", "pointercancel"]) {
    grid.addEventListener(type, () => hover(), { signal });
  }
  function select({ r, c }) {
    const item = markAt(r, c);
    if (!item) return false;
    ctx.select(item.id);
    return true;
  }
  function preview(range) {
    selection = range;
    address.textContent = range ? utils.encode_range(range) : "";
    api.refreshCells();
  }
  function add(range) {
    ctx.add(cellAnchor(sheet, worksheet(), range));
  }
  const rules = {
    "xl-number": ({ node, column }) => worksheet()[utils.encode_cell({ r: node.rowIndex, c: +column.getColId() })]?.t === "n",
    "xl-range": ({ node, column }) => contains(selection, node.rowIndex, +column.getColId()),
    "xl-left": ({ column }) => selection?.s.c === +column.getColId(),
    "xl-right": ({ column }) => selection?.e.c === +column.getColId(),
    "xl-top": ({ node }) => selection?.s.r === node.rowIndex,
    "xl-bottom": ({ node }) => selection?.e.r === node.rowIndex,
  };
  for (const color of ["ai", "human", "focus"]) {
    rules[`xl-${color}`] = ({ node, column }) => markAt(node.rowIndex, +column.getColId())?.color === color;
  }
  function onCellKeyDown({ event, rowIndex, column }) {
    if (event.key !== "Enter" || column.getColId() === "row") return;
    const cell = { r: rowIndex, c: +column.getColId() };
    if (!select(cell)) add(rectangle(cell, cell));
  }
  function closeSheet() {
    hover();
    controller?.abort();
    api?.destroy();
  }
  function showSheet(name) {
    if (sheet === name) return;
    const last = dimensions(name);
    if (!last || !book.Sheets[name]) throw new Error(`无法读取工作表：${name}`);
    closeSheet();
    buttons.get(sheet)?.setAttribute("aria-pressed", "false");
    sheet = name;
    const button = buttons.get(name);
    button.setAttribute("aria-pressed", "true");
    button.scrollIntoView({ block: "nearest", inline: "nearest" });
    selection = null;
    address.textContent = "";
    markAt = sheetMarks(marks, selectedId, sheet);
    controller = new AbortController();
    api = createGrid(grid, sheetOptions(worksheet(), last, rules, onCellKeyDown), {
      modules: [AllCommunityModule],
    });
    resetSelection = bindSelection(grid, {
      signal: controller.signal, hitTest: gridHitTest(grid, api, last, rowHeight),
      preview, add, select,
    });
  }
  function cleanup() {
    closeSheet();
    viewer.remove();
  }
  signal.addEventListener("abort", cleanup, { once: true });
  for (const name of book.SheetNames) {
    const button = element("button", "dc-excel-sheet");
    button.textContent = name;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => showSheet(name), { signal });
    tabs.append(button);
    buttons.set(name, button);
  }
  address.addEventListener("click", () => { if (selection) add(selection); }, { signal });
  showSheet(book.SheetNames[0]);
  ctx.hint("拖动框选，靠近边缘自动滚动；单击起点后按 Shift 点击终点。双击标注单格。");
  return {
    paint(items, id) {
      if (signal.aborted) return;
      marks = items;
      selectedId = id;
      markAt = sheetMarks(marks, selectedId, sheet);
      api.refreshCells();
    },
    jump({ anchor }) {
      if (signal.aborted || anchor.kind !== "cells") return;
      const range = decodeRange(anchor.range);
      const last = buttons.has(anchor.sheet) && dimensions(anchor.sheet);
      if (!range || !last || range.e.r > last.r || range.e.c > last.c) {
        ctx.hint("当前工作簿中找不到引用的工作表或单元格范围。");
        return;
      }
      showSheet(anchor.sheet);
      resetSelection();
      api.ensureIndexVisible(range.s.r, "middle");
      api.ensureColumnVisible(String(range.s.c), "middle");
    },
  };
}
