import {
  Sheet, Undo2, Redo2, Scissors, Copy, ClipboardPaste, Bold, Italic, Underline, Strikethrough, Baseline, PaintBucket,
  AlignLeft, AlignCenter, AlignRight, ArrowUpToLine, ArrowDownToLine, FoldVertical, WrapText, Sigma, Eraser,
  ArrowDownAZ, ArrowDownZA, Percent, DollarSign, Plus, Minus, BetweenHorizontalStart, BetweenHorizontalEnd,
  BetweenVerticalStart, BetweenVerticalEnd, Trash2, Grid3x3, SquareFunction, CalendarDays, Clock, ZoomIn, ZoomOut,
  Printer, FileDown, Save, SaveAll, FolderOpen, FilePlus, House, FileSpreadsheet, RectangleVertical, RectangleHorizontal,
  Eye, Calculator, ArrowDown, ArrowRight, CopyX, Hash, Sheet as SheetIcon, PanelTop, Square, SquareDashed,
} from 'lucide';
import { icon, toast, el } from '../shared/ui.js';
import { desk } from '../shared/bridge.js';
import {
  tool, select, group, divider, colourTool, openPopover, openPopoverAt, closePopover, menu, updaters,
  refreshControls, onControlChange, popoverOpen,
} from '../shared/ribbon.js';
import {
  MAX_ROWS, MAX_COLS, cellName, colName, parseRangeName, FUNCTIONS, FUNCTION_NAMES, isError,
  dateToSerial, serialToDate,
} from './formula.js';
import { Workbook, NUMBER_FORMATS, parseDelimited, shiftFormula, displayValue, CURRENCY } from './workbook.js';
import { GridView, DEFAULT_FONT, DEFAULT_SIZE, textWidth } from './grid.js';

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------

const book = new Workbook();
const state = {
  title: 'Untitled',
  filePath: null,
  format: 'gridbook',
  dirty: false,
  autosave: true,
  zoom: 100,
  formulaBar: true,
};
let loading = true;
let clipboard = null; // { sheet, rect, cells, text, cut }
const viewBySheet = new Map(); // sheet object -> { scrollTop, scrollLeft, sel, active }

const FONTS = [
  'Calibri', 'Aptos', 'Arial', 'Bahnschrift', 'Cambria', 'Candara', 'Consolas', 'Constantia', 'Corbel',
  'Courier New', 'Georgia', 'Segoe UI', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana',
];
const SIZES = [8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 36, 48, 72];
const TEXT_COLOURS = [
  '#1d1d21', '#4a4c57', '#7b7e8b', '#b0263a', '#c2571a', '#a07a0c', '#2e7d4f', '#1f7a80',
  '#2457b8', '#4b3fb0', '#7a3fa8', '#a3346f', '#6b4a2e', '#3c5a7a', '#5d6b2f', '#ffffff',
];
const FILLS = [
  '#f2f2f2', '#d9d9d9', '#bfbfbf', '#808080', '#fde9d9', '#fbd4b4', '#fff2cc', '#ffe699',
  '#e2efda', '#c6e0b4', '#ddebf7', '#bdd7ee', '#e4dfec', '#ccc0da', '#fce4ec', '#d0e0e3',
];
const BORDER = '1 #1d1d21';
const THICK = '2 #1d1d21';

// ---------------------------------------------------------------------------
// The grid
// ---------------------------------------------------------------------------

const grid = new GridView(document.getElementById('sheet-area'), book, {
  onSelect: () => {
    updateNameBox();
    updateFormulaBar();
    updateStatus();
    refreshControls();
  },
  beforeSelect: () => {
    if (editing) commitEdit();
    sink.focus();
  },
  onEdit: (r, c) => {
    grid.setActive(r, c);
    grid.select({ r, c });
    startEdit({ mode: 'edit' });
  },
  pointing: () => canPoint(),
  point: (rect) => pointAt(rect),
  onFill: (source, target) => fill(source, target),
  onResize: (axis, index, size) => {
    const lines = axis === 'col' && grid.isWholeCols() && index >= grid.sel.c1 && index <= grid.sel.c2
      ? range(grid.sel.c1, grid.sel.c2)
      : axis === 'row' && grid.isWholeRows() && index >= grid.sel.r1 && index <= grid.sel.r2
        ? range(grid.sel.r1, grid.sel.r2)
        : [index];
    book.change(axis === 'col' ? 'Column width' : 'Row height', () => {
      for (const i of lines) (axis === 'col' ? book.sheet.cols : book.sheet.rows).set(i, size);
    });
  },
  onAutoFit: (axis, index) => autoFit(axis, index),
  onContextMenu: (kind, x, y) => openContextMenu(kind, x, y),
});

const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);

// A hidden text box that takes the keyboard and the clipboard while no cell is being edited.
const sink = el('textarea', { class: 'key-sink', 'aria-label': 'Sheet', spellcheck: 'false' });
grid.host.append(sink);

book.onChange(() => {
  if (loading) return;
  grid.layout();
  updateFormulaBar();
  updateStatus();
  refreshControls();
  renderSheetTabs();
  markChanged();
});

// The used part of a selection: whole rows or columns stop where the data ends.
function usedRect(rect = grid.sel) {
  const { rows, cols } = book.extent(book.active);
  return {
    r1: rect.r1,
    c1: rect.c1,
    r2: grid.isWholeCols() || rect.r2 === MAX_ROWS - 1 ? Math.max(rect.r1, Math.min(rect.r2, rows - 1)) : rect.r2,
    c2: grid.isWholeRows() || rect.c2 === MAX_COLS - 1 ? Math.max(rect.c1, Math.min(rect.c2, cols - 1)) : rect.c2,
  };
}

// For formatting, whole rows/columns reach a little past the data so new entries match.
function styleRect(rect = grid.sel) {
  const { rows, cols } = book.extent(book.active);
  return {
    r1: rect.r1,
    c1: rect.c1,
    r2: rect.r2 === MAX_ROWS - 1 ? Math.max(rect.r1, Math.min(MAX_ROWS - 1, rows + 100)) : rect.r2,
    c2: rect.c2 === MAX_COLS - 1 ? Math.max(rect.c1, Math.min(MAX_COLS - 1, cols + 26)) : rect.c2,
  };
}

function forEachCell(rect, fn) {
  for (let r = rect.r1; r <= rect.r2; r += 1) for (let c = rect.c1; c <= rect.c2; c += 1) fn(r, c);
}

const activeStyle = () => book.style(book.active, grid.active.r, grid.active.c);

// ---------------------------------------------------------------------------
// Editing a cell: in the cell itself or in the formula bar
// ---------------------------------------------------------------------------

const formulaInput = document.getElementById('formula-input');
const nameBox = document.getElementById('name-box');
const editor = el('textarea', { class: 'cell-editor', spellcheck: 'true', 'aria-label': 'Cell contents', hidden: true });
grid.canvas.append(editor);
const suggest = el('div', { class: 'suggest', role: 'listbox', hidden: true });
grid.canvas.append(suggest);
const pointBox = el('div', { class: 'point-box', hidden: true });
grid.canvas.append(pointBox);

let editing = null; // { r, c, sheet, mode: 'enter'|'edit', point, original }

// What the cell shows while you edit it: formulas as typed, percentages and dates readable.
function editText(r, c) {
  const input = book.input(book.active, r, c);
  if (input === null) return '';
  if (input.startsWith('=')) return input;
  const style = book.style(book.active, r, c);
  const value = book.valueAt(book.active, r, c);
  if (typeof value === 'number') {
    if (style.numFmt === 'percent') return `${Number((value * 100).toPrecision(12))}%`;
    if (style.numFmt === 'date' || style.numFmt === 'longdate') return displayValue(value, { numFmt: 'date' });
  }
  return input;
}

function placeEditor() {
  if (!editing) return;
  const rect = grid.cellRect(editing.r, editing.c);
  const style = book.style(book.active, editing.r, editing.c);
  editor.style.transform = `translate(${rect.x}px, ${rect.y}px)`;
  editor.style.font = `${style.italic ? 'italic ' : ''}${style.bold ? '700 ' : '400 '}${(style.size || DEFAULT_SIZE) * (4 / 3) * grid.zoom}px '${style.font || DEFAULT_FONT}', 'Segoe UI', sans-serif`;
  editor.style.minHeight = `${rect.h}px`;
  editor.style.height = `${rect.h}px`;
  const needed = textWidth(editor.value + 'MM', style, grid.zoom) + 12;
  editor.style.width = `${Math.min(Math.max(rect.w, needed), 900)}px`;
  editor.style.height = `${Math.max(rect.h, editor.scrollHeight)}px`;
}

function startEdit({ initial = null, mode = 'enter', fromBar = false } = {}) {
  const { r, c } = grid.active;
  if (grid.isWholeCols() || grid.isWholeRows()) grid.select({ r, c });
  editing = { r, c, sheet: book.active, mode, point: null, original: editText(r, c) };
  editor.value = initial ?? editing.original;
  editor.hidden = false;
  placeEditor();
  formulaInput.value = editor.value;
  if (fromBar) {
    formulaInput.focus();
  } else {
    editor.focus();
    editor.setSelectionRange(editor.value.length, editor.value.length);
  }
  updateStatus();
  updateSuggest();
}

function endEdit() {
  editing = null;
  editor.hidden = true;
  suggest.hidden = true;
  pointBox.hidden = true;
  updateFormulaBar();
  updateStatus();
}

function commitEdit(move = null) {
  if (!editing) return;
  const { r, c, sheet, original } = editing;
  let text = editor.value;
  // Close brackets the way a spreadsheet does: =SUM(A1:A3 becomes =SUM(A1:A3).
  if (text.startsWith('=')) {
    const open = (text.match(/\(/g) || []).length - (text.match(/\)/g) || []).length;
    if (open > 0) text += ')'.repeat(open);
  }
  endEdit();
  if (text !== original) {
    book.active = sheet;
    book.change('Typing', () => book.enter(sheet, r, c, text));
  }
  if (move) moveActive(move.dr, move.dc);
  sink.focus();
}

function cancelEdit() {
  endEdit();
  sink.focus();
}

editor.addEventListener('input', () => {
  if (editing) editing.point = null;
  pointBox.hidden = true;
  formulaInput.value = editor.value;
  placeEditor();
  updateSuggest();
});

formulaInput.addEventListener('input', () => {
  if (!editing) {
    startEdit({ initial: formulaInput.value, mode: 'edit', fromBar: true });
    return;
  }
  editing.point = null;
  editor.value = formulaInput.value;
  placeEditor();
  updateSuggest();
});
formulaInput.addEventListener('focus', () => {
  if (!editing) startEdit({ mode: 'edit', fromBar: true });
});

// ---- Pointing: while a formula waits for a reference, clicks and arrow keys add one ----

function activeField() {
  return document.activeElement === formulaInput ? formulaInput : editor;
}

function canPoint() {
  if (!editing) return false;
  if (editing.point) return true;
  const field = activeField();
  const text = field.value;
  if (!text.startsWith('=')) return false;
  if (field.selectionStart !== field.selectionEnd) return false;
  const before = text.slice(0, field.selectionStart).trimEnd();
  return /[=(,+\-*/^&<>:;]$/.test(before);
}

function pointAt(rect) {
  const field = activeField();
  const name = rect.r1 === rect.r2 && rect.c1 === rect.c2 ? cellName(rect.r1, rect.c1) : `${cellName(rect.r1, rect.c1)}:${cellName(rect.r2, rect.c2)}`;
  const start = editing.point ? editing.point.start : field.selectionStart;
  const end = editing.point ? editing.point.end : field.selectionStart;
  const text = field.value.slice(0, start) + name + field.value.slice(end);
  editor.value = text;
  formulaInput.value = text;
  editing.point = { start, end: start + name.length, rect };
  field.focus();
  field.setSelectionRange(start + name.length, start + name.length);
  const box = grid.rangeRect(rect);
  pointBox.hidden = false;
  pointBox.style.transform = `translate(${box.x}px, ${box.y}px)`;
  pointBox.style.width = `${box.w}px`;
  pointBox.style.height = `${box.h}px`;
  placeEditor();
  updateStatus();
  suggest.hidden = true;
}

// ---- Function suggestions and argument hints ----

let suggestIndex = 0;
let suggestions = [];

function updateSuggest() {
  const field = activeField();
  const text = field.value;
  suggestions = [];
  suggest.hidden = true;
  if (!editing || !text.startsWith('=')) return;
  const before = text.slice(0, field.selectionStart);
  const word = /(?:^|[^A-Za-z0-9_.$])([A-Za-z][A-Za-z0-9.]*)$/.exec(before.slice(1).replace(/^/, ' '));
  const rect = grid.cellRect(editing.r, editing.c);
  suggest.style.transform = `translate(${rect.x}px, ${rect.y + Math.max(rect.h, editor.offsetHeight) + 2}px)`;
  if (word && !/^[A-Za-z]{1,3}\d+$/.test(word[1])) {
    const prefix = word[1].toUpperCase();
    suggestions = FUNCTION_NAMES.filter((name) => name.startsWith(prefix)).slice(0, 8);
    if (suggestions.length) {
      suggestIndex = 0;
      suggest.replaceChildren(...suggestions.map((name, i) => {
        const item = el('div', { class: `suggest-item${i === 0 ? ' on' : ''}`, role: 'option' },
          el('strong', { text: name }), el('span', { text: FUNCTIONS[name].about }));
        item.addEventListener('mousedown', (event) => {
          event.preventDefault();
          acceptSuggestion(name);
        });
        return item;
      }), el('div', { class: 'suggest-hint', text: 'Tab to insert' }));
      suggest.hidden = false;
      return;
    }
  }
  // Inside a function's brackets: show what it expects.
  let depth = 0;
  for (let i = before.length - 1; i > 0; i -= 1) {
    const ch = before[i];
    if (ch === ')') depth += 1;
    else if (ch === '(') {
      if (depth === 0) {
        const name = /([A-Za-z][A-Za-z0-9.]*)$/.exec(before.slice(0, i))?.[1]?.toUpperCase();
        if (name && FUNCTIONS[name]) {
          suggest.replaceChildren(el('div', { class: 'suggest-args' }, el('strong', { text: `${name}(` }), el('span', { text: `${FUNCTIONS[name].args})` })));
          suggest.hidden = false;
        }
        return;
      }
      depth -= 1;
    }
  }
}

function acceptSuggestion(name) {
  const field = activeField();
  const before = field.value.slice(0, field.selectionStart);
  const after = field.value.slice(field.selectionStart);
  const start = before.search(/[A-Za-z][A-Za-z0-9.]*$/);
  const text = `${before.slice(0, start)}${name}(${after}`;
  editor.value = text;
  formulaInput.value = text;
  const caret = start + name.length + 1;
  field.focus();
  field.setSelectionRange(caret, caret);
  placeEditor();
  updateSuggest();
}

function moveSuggest(step) {
  suggestIndex = (suggestIndex + step + suggestions.length) % suggestions.length;
  [...suggest.querySelectorAll('.suggest-item')].forEach((item, i) => item.classList.toggle('on', i === suggestIndex));
}

// F4: cycle the reference at the cursor through A1, $A$1, A$1 and $A1.
function cycleAbsolute(field) {
  const text = field.value;
  const caret = field.selectionStart;
  const re = /\$?[A-Za-z]{1,3}\$?\d+/g;
  let m;
  while ((m = re.exec(text))) {
    const start = m.index;
    const end = start + m[0].length;
    if (caret < start || caret > end) continue;
    const parts = /^(\$?)([A-Za-z]{1,3})(\$?)(\d+)$/.exec(m[0]);
    const state = `${parts[1] ? 1 : 0}${parts[3] ? 1 : 0}`;
    const next = { '00': ['$', '$'], '11': ['', '$'], '01': ['$', ''], '10': ['', ''] }[state];
    const ref = `${next[0]}${parts[2]}${next[1]}${parts[4]}`;
    field.value = text.slice(0, start) + ref + text.slice(end);
    field.setSelectionRange(start + ref.length, start + ref.length);
    if (editing?.point && editing.point.start === start) editing.point.end = start + ref.length;
    if (field === editor) formulaInput.value = editor.value;
    else editor.value = formulaInput.value;
    placeEditor();
    return;
  }
}

// ---- Keys while editing ----

const ARROWS = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

function editingKeydown(event) {
  if (!editing) return;
  if (!suggest.hidden && suggestions.length) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      moveSuggest(event.key === 'ArrowDown' ? 1 : -1);
      return;
    }
    if (event.key === 'Tab') {
      event.preventDefault();
      acceptSuggestion(suggestions[suggestIndex]);
      return;
    }
  }
  if (event.key === 'Enter' && event.altKey) {
    event.preventDefault();
    const field = activeField();
    field.setRangeText('\n', field.selectionStart, field.selectionEnd, 'end');
    field.dispatchEvent(new Event('input'));
    return;
  }
  if (event.key === 'Enter') {
    event.preventDefault();
    commitEdit({ dr: event.shiftKey ? -1 : 1, dc: 0 });
    return;
  }
  if (event.key === 'Tab') {
    event.preventDefault();
    commitEdit({ dr: 0, dc: event.shiftKey ? -1 : 1 });
    return;
  }
  if (event.key === 'Escape') {
    event.preventDefault();
    cancelEdit();
    return;
  }
  if (event.key === 'F4') {
    event.preventDefault();
    cycleAbsolute(activeField());
    return;
  }
  if (event.key === 'F2') {
    event.preventDefault();
    editing.mode = editing.mode === 'enter' ? 'edit' : 'enter';
    updateStatus();
    return;
  }
  const arrow = ARROWS[event.key];
  if (arrow && editing.mode === 'enter') {
    if (canPoint()) {
      event.preventDefault();
      const base = editing.point ? { r: editing.point.rect.r2, c: editing.point.rect.c2 } : { r: editing.r, c: editing.c };
      const r = Math.max(0, Math.min(MAX_ROWS - 1, base.r + arrow[0]));
      const c = Math.max(0, Math.min(MAX_COLS - 1, base.c + arrow[1]));
      if (event.shiftKey && editing.point) {
        const { rect } = editing.point;
        pointAt({ r1: Math.min(rect.r1, r), c1: Math.min(rect.c1, c), r2: Math.max(rect.r1, r), c2: Math.max(rect.c1, c) });
      } else {
        pointAt({ r1: r, c1: c, r2: r, c2: c });
      }
      return;
    }
    event.preventDefault();
    commitEdit({ dr: arrow[0], dc: arrow[1] });
  }
}
editor.addEventListener('keydown', editingKeydown);
formulaInput.addEventListener('keydown', editingKeydown);
editor.addEventListener('keyup', updateSuggest);
editor.addEventListener('click', () => {
  if (editing) editing.mode = 'edit';
  updateSuggest();
  updateStatus();
});

// ---------------------------------------------------------------------------
// Moving around
// ---------------------------------------------------------------------------

function moveActive(dr, dc) {
  const { sel } = grid;
  const multi = sel.r1 !== sel.r2 || sel.c1 !== sel.c2;
  let { r, c } = grid.active;
  if (multi && !grid.isWholeCols() && !grid.isWholeRows()) {
    // Enter and Tab move within the selected block.
    r += dr;
    c += dc;
    if (c > sel.c2) { c = sel.c1; r += 1; }
    if (c < sel.c1) { c = sel.c2; r -= 1; }
    if (r > sel.r2) { r = sel.r1; c = dc ? c : c + 1 > sel.c2 ? sel.c1 : c + 1; }
    if (r < sel.r1) { r = sel.r2; }
    grid.setActive(r, c);
    grid.drawSelection();
    grid.scrollIntoView(r, c);
    grid.handlers.onSelect();
    return;
  }
  r = Math.max(0, Math.min(MAX_ROWS - 1, r + dr));
  c = Math.max(0, Math.min(MAX_COLS - 1, c + dc));
  grid.setActive(r, c);
  grid.select({ r, c });
}

const filled = (r, c) => book.input(book.active, r, c) !== null;

// Ctrl+arrow: jump to the edge of the block of data, like Excel.
function jump(from, dr, dc) {
  let { r, c } = from;
  const inside = (rr, cc) => rr >= 0 && cc >= 0 && rr < MAX_ROWS && cc < MAX_COLS;
  const { rows, cols } = book.extent(book.active);
  if (!inside(r + dr, c + dc)) return { r, c };
  if (filled(r, c) && filled(r + dr, c + dc)) {
    while (inside(r + dr, c + dc) && filled(r + dr, c + dc)) { r += dr; c += dc; }
    return { r, c };
  }
  r += dr;
  c += dc;
  while (inside(r, c) && !filled(r, c)) {
    if ((dr > 0 && r >= rows) || (dc > 0 && c >= cols)) return { r: dr ? MAX_ROWS - 1 : r, c: dc ? MAX_COLS - 1 : c };
    r += dr;
    c += dc;
  }
  return inside(r, c) ? { r, c } : { r: r - dr, c: c - dc };
}

// The block of data around a cell (empty rows and columns mark its edges).
function currentRegion({ r, c }) {
  let rect = { r1: r, c1: c, r2: r, c2: c };
  const anyIn = (r1, c1, r2, c2) => {
    for (let rr = Math.max(0, r1); rr <= Math.min(MAX_ROWS - 1, r2); rr += 1) {
      for (let cc = Math.max(0, c1); cc <= Math.min(MAX_COLS - 1, c2); cc += 1) if (filled(rr, cc)) return true;
    }
    return false;
  };
  for (let grew = true; grew;) {
    grew = false;
    const { r1, c1, r2, c2 } = rect;
    if (r1 > 0 && anyIn(r1 - 1, c1 - 1, r1 - 1, c2 + 1)) { rect.r1 -= 1; grew = true; }
    if (r2 < MAX_ROWS - 1 && anyIn(r2 + 1, c1 - 1, r2 + 1, c2 + 1)) { rect.r2 += 1; grew = true; }
    if (c1 > 0 && anyIn(r1 - 1, c1 - 1, r2 + 1, c1 - 1)) { rect.c1 -= 1; grew = true; }
    if (c2 < MAX_COLS - 1 && anyIn(r1 - 1, c2 + 1, r2 + 1, c2 + 1)) { rect.c2 += 1; grew = true; }
  }
  return rect;
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function applyStyle(patch, label = 'Format') {
  book.change(label, () => forEachCell(styleRect(), (r, c) => book.setStyle(book.active, r, c, patch)));
}

function toggleStyle(name) {
  applyStyle({ [name]: !activeStyle()[name] }, name);
}

function setBorders(kind) {
  const rect = styleRect();
  const s = book.active;
  book.change('Borders', () => {
    if (kind === 'none') {
      forEachCell(rect, (r, c) => book.setStyle(s, r, c, { bt: null, bb: null, bl: null, br: null }));
      for (let c = rect.c1; c <= rect.c2; c += 1) {
        if (rect.r1 > 0) book.setStyle(s, rect.r1 - 1, c, { bb: null });
        book.setStyle(s, rect.r2 + 1, c, { bt: null });
      }
      for (let r = rect.r1; r <= rect.r2; r += 1) {
        if (rect.c1 > 0) book.setStyle(s, r, rect.c1 - 1, { br: null });
        book.setStyle(s, r, rect.c2 + 1, { bl: null });
      }
      return;
    }
    const line = kind === 'thick' ? THICK : BORDER;
    forEachCell(rect, (r, c) => {
      const patch = {};
      if (kind === 'all') {
        patch.bb = BORDER;
        patch.br = BORDER;
        if (r === rect.r1) patch.bt = BORDER;
        if (c === rect.c1) patch.bl = BORDER;
      }
      if (kind === 'outside' || kind === 'thick') {
        if (r === rect.r1) patch.bt = line;
        if (r === rect.r2) patch.bb = line;
        if (c === rect.c1) patch.bl = line;
        if (c === rect.c2) patch.br = line;
      }
      if (kind === 'bottom' && r === rect.r2) patch.bb = BORDER;
      if (kind === 'top' && r === rect.r1) patch.bt = BORDER;
      if (kind === 'left' && c === rect.c1) patch.bl = BORDER;
      if (kind === 'right' && c === rect.c2) patch.br = BORDER;
      if (Object.keys(patch).length) book.setStyle(s, r, c, patch);
    });
  });
}

function setNumberFormat(numFmt) {
  applyStyle({ numFmt: numFmt === 'general' ? null : numFmt, decimals: null }, 'Number format');
}

function decimalsOf() {
  const style = activeStyle();
  if (style.decimals !== undefined) return style.decimals;
  const fmt = style.numFmt || 'general';
  if (fmt === 'number' || fmt === 'currency' || fmt === 'scientific') return 2;
  if (fmt === 'percent') return 0;
  const value = book.valueAt(book.active, grid.active.r, grid.active.c);
  if (typeof value !== 'number') return 0;
  const text = String(value);
  return text.includes('.') ? text.split('.')[1].length : 0;
}

function changeDecimals(step) {
  const next = Math.max(0, Math.min(10, decimalsOf() + step));
  const fmt = activeStyle().numFmt;
  applyStyle({ decimals: next, numFmt: !fmt || fmt === 'general' ? 'number' : fmt }, 'Decimals');
}

function clearCells(what) {
  const rect = what === 'formats' ? styleRect() : usedRect();
  book.change('Clear', () => forEachCell(rect, (r, c) => {
    const cell = book.cell(book.active, r, c);
    if (!cell) return;
    if (what !== 'formats') book.setInput(book.active, r, c, null);
    if (what !== 'contents') {
      const keepInput = book.input(book.active, r, c);
      book.sheet.cells.delete(`${r},${c}`);
      if (keepInput !== null) book.setInput(book.active, r, c, keepInput);
    }
  }));
}

function insertLines(axis, where) {
  const { sel } = grid;
  const count = axis === 'row' ? sel.r2 - sel.r1 + 1 : sel.c2 - sel.c1 + 1;
  const at = axis === 'row' ? (where === 'after' ? sel.r2 + 1 : sel.r1) : (where === 'after' ? sel.c2 + 1 : sel.c1);
  const n = axis === 'row' && grid.isWholeCols() ? 1 : axis === 'col' && grid.isWholeRows() ? 1 : count;
  book.change(axis === 'row' ? 'Insert rows' : 'Insert columns', () => book.restructure(book.active, axis, at, n));
}

function deleteLines(axis) {
  const { sel } = grid;
  const at = axis === 'row' ? sel.r1 : sel.c1;
  const n = axis === 'row' ? sel.r2 - sel.r1 + 1 : sel.c2 - sel.c1 + 1;
  if (n >= (axis === 'row' ? MAX_ROWS : MAX_COLS)) {
    clearCells('all');
    return;
  }
  book.change(axis === 'row' ? 'Delete rows' : 'Delete columns', () => book.restructure(book.active, axis, at, -n));
}

function autoFit(axis, index) {
  const { rows, cols } = book.extent(book.active);
  if (axis === 'col') {
    let width = 24;
    for (let r = 0; r < rows; r += 1) {
      const text = book.text(book.active, r, index);
      if (text) width = Math.max(width, textWidth(text, book.style(book.active, r, index)) + 14);
    }
    book.change('Fit column', () => book.sheet.cols.set(index, Math.ceil(Math.min(width, 600))));
  } else {
    let height = 20;
    for (let c = 0; c < cols; c += 1) {
      const style = book.style(book.active, index, c);
      height = Math.max(height, (style.size || DEFAULT_SIZE) * (4 / 3) * 1.45);
    }
    book.change('Fit row', () => book.sheet.rows.set(index, Math.ceil(height)));
  }
}

// AutoSum and friends: add up the numbers above (or to the left).
function autoSum(fn = 'SUM') {
  if (editing) commitEdit();
  const { sel } = grid;
  const s = book.active;
  const isNum = (r, c) => typeof book.valueAt(s, r, c) === 'number';
  if (sel.r1 !== sel.r2 || sel.c1 !== sel.c2) {
    const rect = usedRect();
    book.change(fn, () => {
      for (let c = rect.c1; c <= rect.c2; c += 1) {
        book.setInput(s, rect.r2 + 1, c, `=${fn}(${cellName(rect.r1, c)}:${cellName(rect.r2, c)})`);
      }
    });
    return;
  }
  const { r, c } = grid.active;
  let top = r - 1;
  while (top >= 0 && isNum(top, c)) top -= 1;
  if (top < r - 1) {
    book.change(fn, () => book.setInput(s, r, c, `=${fn}(${cellName(top + 1, c)}:${cellName(r - 1, c)})`));
    return;
  }
  let left = c - 1;
  while (left >= 0 && isNum(r, left)) left -= 1;
  if (left < c - 1) {
    book.change(fn, () => book.setInput(s, r, c, `=${fn}(${cellName(r, left + 1)}:${cellName(r, c - 1)})`));
    return;
  }
  startEdit({ initial: `=${fn}()`, mode: 'enter' });
  editor.setSelectionRange(editor.value.length - 1, editor.value.length - 1);
}

// Sort the rows of the selection (or the block of data around the cursor) by the active column.
function sortRows(descending) {
  const s = book.active;
  let rect = grid.sel.r1 === grid.sel.r2 && grid.sel.c1 === grid.sel.c2 ? currentRegion(grid.active) : usedRect();
  if (rect.r2 <= rect.r1) {
    toast('Select the rows to sort, or a cell inside a table of data.');
    return;
  }
  const keyCol = Math.min(Math.max(grid.active.c, rect.c1), rect.c2);
  // A first row of headings stays put.
  const firstAllText = range(rect.c1, rect.c2).every((c) => typeof book.valueAt(s, rect.r1, c) === 'string');
  const belowHasOther = range(rect.c1, rect.c2).some((c) => {
    const v = book.valueAt(s, rect.r1 + 1, c);
    return v !== null && typeof v !== 'string';
  });
  const header = grid.sel.r1 === grid.sel.r2 && firstAllText && belowHasOther;
  if (header) rect = { ...rect, r1: rect.r1 + 1 };
  // A totals row (a formula over a range, like =SUM(D2:D9)) stays at the bottom.
  const isTotal = (r) => range(rect.c1, rect.c2).some((c) => /^=.*[A-Za-z]+\$?\d+:\$?[A-Za-z]+\$?\d+/.test(book.input(s, r, c) || ''));
  const totals = grid.sel.r1 === grid.sel.r2 && rect.r2 > rect.r1 && isTotal(rect.r2);
  if (totals) rect = { ...rect, r2: rect.r2 - 1 };
  const rows = range(rect.r1, rect.r2).map((r) => ({ r, key: book.valueAt(s, r, keyCol) }));
  const rank = (v) => (v === null || v === '' ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  rows.sort((a, b) => {
    const ra = rank(a.key);
    const rb = rank(b.key);
    if (ra === 3 || rb === 3) return ra - rb;
    if (ra !== rb) return descending ? rb - ra : ra - rb;
    let cmp;
    if (ra === 1) cmp = String(a.key).localeCompare(String(b.key), undefined, { sensitivity: 'base', numeric: true });
    else cmp = a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    return descending ? -cmp : cmp;
  });
  const snapshot = rows.map(({ r }) => range(rect.c1, rect.c2).map((c) => {
    const cell = book.cell(s, r, c);
    return cell ? { input: cell.input, style: { ...cell.style } } : null;
  }));
  book.change('Sort', () => {
    rows.forEach(({ r: from }, i) => {
      const to = rect.r1 + i;
      range(rect.c1, rect.c2).forEach((c, j) => {
        const data = snapshot[i][j];
        book.sheet.cells.delete(`${to},${c}`);
        if (data) {
          const input = typeof data.input === 'string' && data.input.startsWith('=') ? shiftFormula(data.input, to - from, 0) : data.input;
          book.sheet.cells.set(`${to},${c}`, { input, style: data.style });
        }
      });
    });
  });
  const kept = [header && 'the headings', totals && 'the totals row'].filter(Boolean).join(' and ');
  toast(`Sorted ${rect.r2 - rect.r1 + 1} rows by column ${colName(keyCol)}${kept ? `, keeping ${kept} in place` : ''}.`);
}

function removeDuplicates() {
  const s = book.active;
  const rect = grid.sel.r1 === grid.sel.r2 && grid.sel.c1 === grid.sel.c2 ? currentRegion(grid.active) : usedRect();
  const seen = new Set();
  const keep = [];
  for (let r = rect.r1; r <= rect.r2; r += 1) {
    const signature = JSON.stringify(range(rect.c1, rect.c2).map((c) => book.text(s, r, c).toLowerCase()));
    if (!seen.has(signature)) {
      seen.add(signature);
      keep.push(r);
    }
  }
  const removed = rect.r2 - rect.r1 + 1 - keep.length;
  if (!removed) {
    toast('No duplicate rows found.');
    return;
  }
  const rows = keep.map((r) => range(rect.c1, rect.c2).map((c) => book.cell(s, r, c)));
  book.change('Remove duplicates', () => {
    forEachCell(rect, (r, c) => book.sheet.cells.delete(`${r},${c}`));
    rows.forEach((cells, i) => cells.forEach((cell, j) => {
      if (cell) book.sheet.cells.set(`${rect.r1 + i},${rect.c1 + j}`, { input: cell.input, style: { ...cell.style } });
    }));
  });
  toast(`Removed ${removed} duplicate ${removed === 1 ? 'row' : 'rows'}.`);
}

// ---- Fill: drag the corner handle, or Ctrl+D / Ctrl+R ----

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function nameSeries(text, step) {
  for (const list of [WEEKDAYS, MONTHS]) {
    for (const len of [0, 3]) {
      const names = len ? list.map((n) => n.slice(0, len)) : list;
      const i = names.findIndex((n) => n.toLowerCase() === text.toLowerCase());
      if (i >= 0) {
        const next = names[(((i + step) % names.length) + names.length) % names.length];
        if (text === text.toUpperCase()) return next.toUpperCase();
        if (text === text.toLowerCase()) return next.toLowerCase();
        return next;
      }
    }
  }
  return null;
}

function fill(source, target) {
  const s = book.active;
  const vertical = target.r1 !== source.r1 || target.r2 !== source.r2;
  const forward = vertical ? target.r2 > source.r2 : target.c2 > source.c2;
  const lines = vertical ? range(source.c1, source.c2) : range(source.r1, source.r2);
  const srcIdx = vertical ? range(source.r1, source.r2) : range(source.c1, source.c2);
  const newIdx = vertical
    ? (forward ? range(source.r2 + 1, target.r2) : range(target.r1, source.r1 - 1).reverse())
    : (forward ? range(source.c2 + 1, target.c2) : range(target.c1, source.c1 - 1).reverse());
  const at = (line, idx) => (vertical ? [idx, line] : [line, idx]);

  book.change('Fill', () => {
    for (const line of lines) {
      const cells = srcIdx.map((idx) => {
        const [r, c] = at(line, idx);
        return { r, c, input: book.input(s, r, c), style: { ...book.style(s, r, c) }, value: book.valueAt(s, r, c) };
      });
      const plainNumbers = cells.every((x) => x.input !== null && !x.input.startsWith('=') && typeof x.value === 'number');
      let step = null;
      if (plainNumbers && cells.length >= 2) step = (cells[cells.length - 1].value - cells[0].value) / (cells.length - 1);
      newIdx.forEach((idx, k) => {
        const n = k + 1;
        const [r, c] = at(line, idx);
        const pattern = forward ? cells[k % cells.length] : cells[cells.length - 1 - (k % cells.length)];
        let input = pattern.input;
        if (step !== null) {
          const base = forward ? cells[cells.length - 1].value : cells[0].value;
          input = String(Number((base + (forward ? step : -step) * n).toPrecision(15)));
        } else if (cells.length === 1 && input !== null && !input.startsWith('=')) {
          const sign = forward ? 1 : -1;
          const fmt = pattern.style.numFmt;
          const series = typeof pattern.value === 'string' ? nameSeries(pattern.value, sign * n) : null;
          const numbered = typeof pattern.value === 'string' ? /^(.*?)(\d+)$/.exec(pattern.value) : null;
          if (typeof pattern.value === 'number' && (fmt === 'date' || fmt === 'longdate')) input = String(pattern.value + sign * n);
          else if (series) input = series;
          else if (numbered) input = `${numbered[1]}${Math.max(0, Number(numbered[2]) + sign * n)}`;
        } else if (input !== null && input.startsWith('=')) {
          input = shiftFormula(input, r - pattern.r, c - pattern.c);
        }
        book.sheet.cells.delete(`${r},${c}`);
        if (input !== null || Object.keys(pattern.style).length) book.sheet.cells.set(`${r},${c}`, { input, style: pattern.style });
      });
    }
  });
  const all = {
    r1: Math.min(source.r1, target.r1),
    c1: Math.min(source.c1, target.c1),
    r2: Math.max(source.r2, target.r2),
    c2: Math.max(source.c2, target.c2),
  };
  grid.selectRange(all, grid.active);
}

function fillFromEdge(direction) {
  const { sel } = grid;
  if (direction === 'down') {
    if (sel.r1 === sel.r2) {
      if (sel.r1 === 0) return;
      fill({ ...sel, r1: sel.r1 - 1, r2: sel.r1 - 1 }, { ...sel, r1: sel.r1 - 1 });
    } else fill({ ...sel, r2: sel.r1 }, sel);
  } else if (sel.c1 === sel.c2) {
    if (sel.c1 === 0) return;
    fill({ ...sel, c1: sel.c1 - 1, c2: sel.c1 - 1 }, { ...sel, c1: sel.c1 - 1 });
  } else fill({ ...sel, c2: sel.c1 }, sel);
}

// ---- Clipboard ----

function copySelection(cut) {
  const rect = usedRect();
  const s = book.active;
  const cells = [];
  const lines = [];
  for (let r = rect.r1; r <= rect.r2; r += 1) {
    const row = [];
    const texts = [];
    for (let c = rect.c1; c <= rect.c2; c += 1) {
      const cell = book.cell(s, r, c);
      row.push(cell ? { input: cell.input, style: { ...cell.style } } : null);
      const text = book.text(s, r, c);
      texts.push(/[\t\n"]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
    }
    cells.push(row);
    lines.push(texts.join('\t'));
  }
  const text = lines.join('\r\n');
  clipboard = { sheet: s, rect, cells, text, cut };
  grid.setMarquee(rect);
  return text;
}

function pasteText(text) {
  const s = book.active;
  const start = { r: grid.sel.r1, c: grid.sel.c1 };
  const normalised = text.replace(/\r\n/g, '\n').replace(/\n$/, '');
  const internal = clipboard && clipboard.text.replace(/\r\n/g, '\n') === normalised ? clipboard : null;
  if (internal) {
    const h = internal.cells.length;
    const w = internal.cells[0]?.length || 0;
    // One copied cell (or block) fills a bigger selection by repeating.
    const selH = grid.sel.r2 - grid.sel.r1 + 1;
    const selW = grid.sel.c2 - grid.sel.c1 + 1;
    const reps = selH % h === 0 && selW % w === 0 && !grid.isWholeCols() && !grid.isWholeRows() ? [selH / h, selW / w] : [1, 1];
    book.change(internal.cut ? 'Move' : 'Paste', () => {
      if (internal.cut) {
        forEachCell(internal.rect, (r, c) => book.sheets[internal.sheet].cells.delete(`${r},${c}`));
      }
      for (let rr = 0; rr < reps[0]; rr += 1) {
        for (let cc = 0; cc < reps[1]; cc += 1) {
          internal.cells.forEach((row, dr) => row.forEach((data, dc) => {
            const r = start.r + rr * h + dr;
            const c = start.c + cc * w + dc;
            if (r >= MAX_ROWS || c >= MAX_COLS) return;
            book.sheet.cells.delete(`${r},${c}`);
            if (!data) return;
            const input = !internal.cut && typeof data.input === 'string' && data.input.startsWith('=')
              ? shiftFormula(data.input, r - (internal.rect.r1 + dr), c - (internal.rect.c1 + dc))
              : data.input;
            book.sheet.cells.set(`${r},${c}`, { input, style: { ...data.style } });
          }));
        }
      }
    });
    grid.selectRange({ r1: start.r, c1: start.c, r2: start.r + h * reps[0] - 1, c2: start.c + w * reps[1] - 1 }, start);
    if (internal.cut) {
      clipboard = null;
      grid.setMarquee(null);
    }
    return;
  }
  // From another program: tab-separated rows (what spreadsheets and tables copy).
  const parsed = parseTabs(normalised);
  book.change('Paste', () => {
    parsed.forEach((row, dr) => row.forEach((value, dc) => {
      if (start.r + dr < MAX_ROWS && start.c + dc < MAX_COLS) book.enter(s, start.r + dr, start.c + dc, value);
    }));
  });
  const h = parsed.length;
  const w = Math.max(...parsed.map((row) => row.length));
  grid.selectRange({ r1: start.r, c1: start.c, r2: start.r + h - 1, c2: start.c + w - 1 }, start);
}

// Rows split on new lines, cells on tabs; a cell in quotes may hold tabs or new lines.
function parseTabs(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === '\t') {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  row.push(field);
  rows.push(row);
  return rows;
}

document.addEventListener('copy', (event) => {
  if (editing || document.activeElement !== sink) return;
  event.preventDefault();
  event.clipboardData.setData('text/plain', copySelection(false));
});
document.addEventListener('cut', (event) => {
  if (editing || document.activeElement !== sink) return;
  event.preventDefault();
  event.clipboardData.setData('text/plain', copySelection(true));
});
document.addEventListener('paste', (event) => {
  if (editing || document.activeElement !== sink) return;
  event.preventDefault();
  pasteText(event.clipboardData.getData('text/plain'));
});

async function clipboardAction(action) {
  if (!editing) sink.focus();
  await desk.doc.clipboard(action);
}

// ---------------------------------------------------------------------------
// Keyboard on the sheet
// ---------------------------------------------------------------------------

sink.addEventListener('keydown', (event) => {
  if (editing) return;
  const ctrl = event.ctrlKey || event.metaKey;
  const key = event.key;
  const arrow = ARROWS[key];
  if (arrow) {
    event.preventDefault();
    const from = event.shiftKey ? grid.focusCell || grid.active : grid.active;
    const to = ctrl ? jump(from, arrow[0], arrow[1]) : { r: from.r + arrow[0], c: from.c + arrow[1] };
    if (event.shiftKey) grid.select(grid.anchor, to);
    else {
      const r = Math.max(0, Math.min(MAX_ROWS - 1, to.r));
      const c = Math.max(0, Math.min(MAX_COLS - 1, to.c));
      grid.setActive(r, c);
      grid.select({ r, c });
    }
    return;
  }
  if (key === 'Enter' || key === 'Tab') {
    event.preventDefault();
    const back = event.shiftKey ? -1 : 1;
    moveActive(key === 'Enter' ? back : 0, key === 'Tab' ? back : 0);
    return;
  }
  if (key === 'PageDown' || key === 'PageUp') {
    event.preventDefault();
    const rows = Math.max(1, Math.floor(grid.viewport.clientHeight / (24 * grid.zoom)) - 1);
    moveActive(key === 'PageDown' ? rows : -rows, 0);
    return;
  }
  if (key === 'Home') {
    event.preventDefault();
    const r = ctrl ? 0 : grid.active.r;
    grid.setActive(r, 0);
    grid.select({ r, c: 0 });
    return;
  }
  if (key === 'End' && ctrl) {
    event.preventDefault();
    const { rows, cols } = book.extent(book.active);
    grid.setActive(Math.max(0, rows - 1), Math.max(0, cols - 1));
    grid.select(grid.active);
    return;
  }
  if (key === 'F2') {
    event.preventDefault();
    startEdit({ mode: 'edit' });
    return;
  }
  if (key === 'F9') {
    event.preventDefault();
    recalculate();
    return;
  }
  if (key === 'Delete') {
    event.preventDefault();
    clearCells('contents');
    return;
  }
  if (key === 'Backspace') {
    event.preventDefault();
    book.change('Clear', () => book.setInput(book.active, grid.active.r, grid.active.c, null));
    startEdit({ initial: '', mode: 'enter' });
    return;
  }
  if (key === 'Escape') {
    clipboard = null;
    grid.setMarquee(null);
    return;
  }
  if (event.altKey && key === '=') {
    event.preventDefault();
    autoSum('SUM');
    return;
  }
  if (ctrl) {
    const lower = key.toLowerCase();
    const actions = {
      b: () => toggleStyle('bold'),
      i: () => toggleStyle('italic'),
      u: () => toggleStyle('underline'),
      5: () => toggleStyle('strike'),
      a: () => grid.selectRange({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, grid.active),
      d: () => fillFromEdge('down'),
      r: () => fillFromEdge('right'),
      ';': () => book.change('Date', () => book.enter(book.active, grid.active.r, grid.active.c, new Date().toISOString().slice(0, 10))),
      ' ': () => grid.selectLine('col', grid.active.c, grid.active.c),
    };
    if (actions[lower] && !event.shiftKey) {
      event.preventDefault();
      actions[lower]();
    }
    return;
  }
  if (event.shiftKey && key === ' ') {
    event.preventDefault();
    grid.selectLine('row', grid.active.r, grid.active.r);
    return;
  }
  // Any character starts typing into the cell, replacing what was there.
  if (key.length === 1 && !event.altKey) {
    event.preventDefault();
    startEdit({ initial: key, mode: 'enter' });
  }
});

// Text that arrives without a key press (typing tools, IME, on-screen keyboards)
// still starts editing the active cell.
sink.addEventListener('input', () => {
  const text = sink.value;
  sink.value = '';
  if (!text || editing) return;
  startEdit({ initial: text, mode: 'enter' });
});

function recalculate() {
  book.invalidate();
  grid.render();
  updateStatus();
  toast('Recalculated.', { ms: 1000 });
}

// ---------------------------------------------------------------------------
// Formula bar, name box, status bar
// ---------------------------------------------------------------------------

function selectionName() {
  const { sel } = grid;
  if (grid.isWholeCols() && grid.isWholeRows()) return 'All';
  if (grid.isWholeCols()) return `${colName(sel.c1)}:${colName(sel.c2)}`;
  if (grid.isWholeRows()) return `${sel.r1 + 1}:${sel.r2 + 1}`;
  if (sel.r1 === sel.r2 && sel.c1 === sel.c2) return cellName(sel.r1, sel.c1);
  return `${cellName(sel.r1, sel.c1)}:${cellName(sel.r2, sel.c2)}`;
}

function updateNameBox() {
  if (document.activeElement !== nameBox) nameBox.value = selectionName();
}

function updateFormulaBar() {
  if (editing) return;
  formulaInput.value = editText(grid.active.r, grid.active.c);
}

nameBox.addEventListener('focus', () => nameBox.select());
nameBox.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    const rect = parseRangeName(nameBox.value);
    if (!rect) {
      toast('Type a cell like B4 or a range like A1:C9.', { error: true });
      return;
    }
    sink.focus();
    grid.setActive(rect.r1, rect.c1);
    grid.select({ r: rect.r1, c: rect.c1 }, { r: rect.r2, c: rect.c2 });
  } else if (event.key === 'Escape') {
    nameBox.value = selectionName();
    sink.focus();
  }
});

const statsEl = document.getElementById('sel-stats');
const modeEl = document.getElementById('mode');

function updateStatus() {
  modeEl.textContent = !editing ? 'Ready' : editing.point ? 'Point' : editing.mode === 'edit' ? 'Edit' : 'Enter';
  const rect = usedRect();
  const cells = (rect.r2 - rect.r1 + 1) * (rect.c2 - rect.c1 + 1);
  if (cells <= 1 || cells > 200000) {
    statsEl.textContent = '';
    return;
  }
  let sum = 0;
  let numbers = 0;
  let count = 0;
  forEachCell(rect, (r, c) => {
    const v = book.valueAt(book.active, r, c);
    if (v === null) return;
    count += 1;
    if (typeof v === 'number') {
      sum += v;
      numbers += 1;
    }
  });
  const fmt = (n) => displayValue(n, { ...activeStyle(), numFmt: activeStyle().numFmt === 'text' ? null : activeStyle().numFmt });
  statsEl.textContent = numbers
    ? `Average: ${fmt(sum / numbers)}    Count: ${count}    Sum: ${fmt(sum)}`
    : count > 1 ? `Count: ${count}` : '';
}

// ---------------------------------------------------------------------------
// Sheet tabs
// ---------------------------------------------------------------------------

const sheetTabs = document.getElementById('sheet-tabs');

function saveView() {
  viewBySheet.set(book.sheet, {
    scrollTop: grid.viewport.scrollTop,
    scrollLeft: grid.viewport.scrollLeft,
    sel: { ...grid.sel },
    active: { ...grid.active },
  });
}

function showSheet(index) {
  if (editing) commitEdit();
  saveView();
  book.active = index;
  grid.layout();
  const view = viewBySheet.get(book.sheet);
  if (view) {
    grid.viewport.scrollTop = view.scrollTop;
    grid.viewport.scrollLeft = view.scrollLeft;
    grid.selectRange(view.sel, view.active);
  } else {
    grid.viewport.scrollTop = 0;
    grid.viewport.scrollLeft = 0;
    grid.setActive(0, 0);
    grid.select({ r: 0, c: 0 });
  }
  renderSheetTabs();
  sink.focus();
}

function renderSheetTabs() {
  const tabs = book.sheets.map((sheet, i) => {
    const tab = el('button', {
      class: 'sheet-tab',
      type: 'button',
      role: 'tab',
      'aria-selected': String(i === book.active),
      title: `${sheet.name} (double-click to rename)`,
      text: sheet.name,
    });
    tab.addEventListener('mousedown', (event) => {
      if (event.button === 0 && i !== book.active) showSheet(i);
    });
    tab.addEventListener('dblclick', () => renameSheetInline(i, tab));
    tab.addEventListener('contextmenu', (event) => {
      event.preventDefault();
      if (i !== book.active) showSheet(i);
      openPopoverAt(event.clientX, event.clientY - 8, menu([
        ['Rename', () => renameSheetInline(i, sheetTabs.querySelectorAll('.sheet-tab')[i])],
        ['Duplicate', () => { let at; book.change('Duplicate sheet', () => { at = book.duplicateSheet(i); }); showSheet(at); }],
        ['Move left', () => book.change('Move sheet', () => book.moveSheet(i, i - 1)), null, null, i === 0],
        ['Move right', () => book.change('Move sheet', () => book.moveSheet(i, i + 1)), null, null, i === book.sheets.length - 1],
        '-',
        ['Delete', () => deleteSheet(i), null, Trash2, book.sheets.length === 1],
      ]), 'Sheet');
    });
    return tab;
  });
  const add = el('button', { class: 'sheet-add', type: 'button', title: 'New sheet', 'aria-label': 'New sheet' }, icon(Plus, 15));
  add.addEventListener('click', () => addSheet());
  sheetTabs.replaceChildren(...tabs, add);
}

function addSheet() {
  let index;
  book.change('New sheet', () => {
    index = book.addSheet();
  });
  showSheet(index);
}

function deleteSheet(i) {
  const name = book.sheets[i].name;
  const used = book.sheets[i].cells.size > 0;
  if (used && !window.confirm(`Delete the sheet "${name}"? Undo (Ctrl+Z) brings it back.`)) return;
  let error;
  book.change('Delete sheet', () => {
    error = book.deleteSheet(i);
  });
  if (error) toast(error, { error: true });
  showSheet(book.active);
}

function renameSheetInline(i, tab) {
  const input = el('input', { class: 'sheet-rename', value: book.sheets[i].name, 'aria-label': 'Sheet name', maxlength: '31' });
  tab.replaceWith(input);
  input.focus();
  input.select();
  let done = false;
  const finish = (save) => {
    if (done) return;
    done = true;
    if (save && input.value.trim() !== book.sheets[i].name) {
      let error;
      book.change('Rename sheet', () => {
        error = book.renameSheet(i, input.value);
      });
      if (error) toast(error, { error: true });
    }
    renderSheetTabs();
    sink.focus();
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') finish(true);
    if (event.key === 'Escape') finish(false);
  });
  input.addEventListener('blur', () => finish(true));
}

// ---------------------------------------------------------------------------
// Right-click menus
// ---------------------------------------------------------------------------

function openContextMenu(kind, x, y) {
  if (editing) commitEdit();
  const clip = [
    ['Cut', () => clipboardAction('cut'), 'Ctrl+X', Scissors],
    ['Copy', () => clipboardAction('copy'), 'Ctrl+C', Copy],
    ['Paste', () => clipboardAction('paste'), 'Ctrl+V', ClipboardPaste],
    '-',
  ];
  let items;
  if (kind === 'rows') {
    items = [...clip,
      ['Insert rows above', () => insertLines('row', 'before'), null, BetweenHorizontalStart],
      ['Insert rows below', () => insertLines('row', 'after'), null, BetweenHorizontalEnd],
      ['Delete rows', () => deleteLines('row'), null, Trash2],
      '-',
      ['Clear contents', () => clearCells('contents'), 'Delete', Eraser],
      ['Fit row height', () => range(grid.sel.r1, grid.sel.r2).forEach((r) => autoFit('row', r)), null, FoldVertical],
    ];
  } else if (kind === 'cols') {
    items = [...clip,
      ['Insert columns left', () => insertLines('col', 'before'), null, BetweenVerticalStart],
      ['Insert columns right', () => insertLines('col', 'after'), null, BetweenVerticalEnd],
      ['Delete columns', () => deleteLines('col'), null, Trash2],
      '-',
      ['Clear contents', () => clearCells('contents'), 'Delete', Eraser],
      ['Fit column width', () => range(grid.sel.c1, grid.sel.c2).forEach((c) => autoFit('col', c)), null, FoldVertical],
    ];
  } else {
    items = [...clip,
      ['Insert row above', () => insertLines('row', 'before'), null, BetweenHorizontalStart],
      ['Insert column left', () => insertLines('col', 'before'), null, BetweenVerticalStart],
      ['Delete row', () => deleteLines('row'), null, Trash2],
      ['Delete column', () => deleteLines('col'), null, Trash2],
      '-',
      ['Clear contents', () => clearCells('contents'), 'Delete', Eraser],
      ['Sort A to Z', () => sortRows(false), null, ArrowDownAZ],
      ['Sort Z to A', () => sortRows(true), null, ArrowDownZA],
    ];
  }
  openPopoverAt(x, y, menu(items), 'Cell menu');
}

// ---------------------------------------------------------------------------
// Ribbon
// ---------------------------------------------------------------------------

onControlChange(() => {
  if (!editing) sink.focus();
});

const toolbar = document.getElementById('toolbar');

function openFunctionPicker(anchor) {
  const search = el('input', { class: 'fn-search', type: 'search', placeholder: 'Search functions', 'aria-label': 'Search functions' });
  const list = el('div', { class: 'fn-list', role: 'listbox' });
  const insert = (name) => {
    closePopover();
    if (editing) {
      const field = activeField();
      const prefix = field.value.startsWith('=') ? '' : '=';
      field.setRangeText(`${prefix}${name}(`, field.selectionStart, field.selectionEnd, 'end');
      field.dispatchEvent(new Event('input'));
      field.focus();
    } else {
      startEdit({ initial: `=${name}(`, mode: 'enter' });
    }
  };
  const draw = () => {
    const q = search.value.trim().toLowerCase();
    const names = FUNCTION_NAMES.filter((n) => !q || n.toLowerCase().includes(q) || FUNCTIONS[n].about.toLowerCase().includes(q));
    list.replaceChildren(...names.map((name) => {
      const item = el('button', { class: 'fn-item', type: 'button' },
        el('strong', { text: `${name}(${FUNCTIONS[name].args})` }), el('span', { text: FUNCTIONS[name].about }));
      item.addEventListener('click', () => insert(name));
      return item;
    }));
  };
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') list.querySelector('.fn-item')?.click();
  });
  draw();
  openPopover(anchor, el('div', { class: 'fn-picker' }, el('p', { class: 'popover-title', text: 'Insert function' }), search, list), 'Insert function');
  search.focus();
}

function openBordersMenu(anchor) {
  openPopover(anchor, menu([
    ['All borders', () => setBorders('all'), null, Grid3x3],
    ['Outside borders', () => setBorders('outside'), null, Square],
    ['Thick outside border', () => setBorders('thick'), null, Square],
    '-',
    ['Bottom border', () => setBorders('bottom')],
    ['Top border', () => setBorders('top')],
    ['Left border', () => setBorders('left')],
    ['Right border', () => setBorders('right')],
    '-',
    ['No border', () => setBorders('none'), null, SquareDashed],
  ], { title: 'Borders' }), 'Borders');
}

function openClearMenu(anchor) {
  openPopover(anchor, menu([
    ['Clear all', () => clearCells('all')],
    ['Clear formats', () => clearCells('formats')],
    ['Clear contents', () => clearCells('contents'), 'Delete'],
  ], { title: 'Clear' }), 'Clear');
}

function openAutoSumMenu(anchor) {
  openPopover(anchor, menu([
    ['Sum', () => autoSum('SUM'), 'Alt+='],
    ['Average', () => autoSum('AVERAGE')],
    ['Count numbers', () => autoSum('COUNT')],
    ['Max', () => autoSum('MAX')],
    ['Min', () => autoSum('MIN')],
  ], { title: 'AutoSum' }), 'AutoSum');
}

const alignActive = (value, name = 'align') => () => (activeStyle()[name] || null) === value;

const TABS = {
  file: () => [
    group(
      tool({ label: 'New workbook', iconDef: FilePlus, text: 'New', shortcut: 'Ctrl+N', run: () => desk.suite.newDocument('gridbook') }),
      tool({ label: 'Open', iconDef: FolderOpen, text: 'Open', shortcut: 'Ctrl+O', run: () => desk.suite.openDialog() }),
      tool({ label: 'Save', iconDef: Save, text: 'Save', shortcut: 'Ctrl+S', run: () => save() }),
      tool({ label: 'Save as', iconDef: SaveAll, text: 'Save as', shortcut: 'Ctrl+Shift+S', run: () => save({ saveAs: true }) }),
    ),
    divider(),
    group(
      tool({ label: 'Export the current sheet as CSV', iconDef: FileSpreadsheet, text: 'Export CSV', run: () => exportCsv() }),
      tool({ label: 'Print', iconDef: Printer, text: 'Print', shortcut: 'Ctrl+P', run: () => print() }),
      tool({ label: 'Export as PDF', iconDef: FileDown, text: 'Export PDF', run: () => exportPdf() }),
    ),
    divider(),
    group(tool({ label: 'Back to the start screen', iconDef: House, text: 'Start', run: () => desk.suite.showLauncher() })),
  ],

  home: () => [
    group(
      tool({ label: 'Undo', iconDef: Undo2, shortcut: 'Ctrl+Z', run: () => undo(), enabled: () => book.history.length > 0 }),
      tool({ label: 'Redo', iconDef: Redo2, shortcut: 'Ctrl+Y', run: () => redo(), enabled: () => book.future.length > 0 }),
    ),
    divider(),
    group(
      tool({ label: 'Cut', iconDef: Scissors, shortcut: 'Ctrl+X', run: () => clipboardAction('cut') }),
      tool({ label: 'Copy', iconDef: Copy, shortcut: 'Ctrl+C', run: () => clipboardAction('copy') }),
      tool({ label: 'Paste', iconDef: ClipboardPaste, shortcut: 'Ctrl+V', run: () => clipboardAction('paste') }),
    ),
    divider(),
    group(
      select({ label: 'Font', className: 'font', options: FONTS.map((f) => [f, f]), onChange: (f) => applyStyle({ font: f === DEFAULT_FONT ? null : f }, 'Font'), current: () => activeStyle().font || DEFAULT_FONT }),
      select({ label: 'Font size', className: 'size', options: SIZES.map((s) => [String(s), String(s)]), onChange: (s) => applyStyle({ size: Number(s) === DEFAULT_SIZE ? null : Number(s) }, 'Font size'), current: () => String(activeStyle().size || DEFAULT_SIZE) }),
    ),
    group(
      tool({ label: 'Bold', iconDef: Bold, shortcut: 'Ctrl+B', run: () => toggleStyle('bold'), active: () => activeStyle().bold }),
      tool({ label: 'Italic', iconDef: Italic, shortcut: 'Ctrl+I', run: () => toggleStyle('italic'), active: () => activeStyle().italic }),
      tool({ label: 'Underline', iconDef: Underline, shortcut: 'Ctrl+U', run: () => toggleStyle('underline'), active: () => activeStyle().underline }),
      tool({ label: 'Strikethrough', iconDef: Strikethrough, shortcut: 'Ctrl+5', run: () => toggleStyle('strike'), active: () => activeStyle().strike }),
      colourTool({ label: 'Text colour', iconDef: Baseline, colours: TEXT_COLOURS, title: 'Text colour', getColour: () => activeStyle().color, apply: (c) => applyStyle({ color: c }, 'Text colour'), reset: () => applyStyle({ color: null }, 'Text colour'), resetLabel: 'Automatic', fallback: '#1d1d21' }),
      colourTool({ label: 'Fill colour', iconDef: PaintBucket, colours: FILLS, title: 'Fill colour', getColour: () => activeStyle().fill, apply: (c) => applyStyle({ fill: c }, 'Fill'), reset: () => applyStyle({ fill: null }, 'Fill'), resetLabel: 'No fill', fallback: 'transparent' }),
      tool({ label: 'Borders', iconDef: Grid3x3, run: (b) => openBordersMenu(b) }),
    ),
    divider(),
    group(
      tool({ label: 'Align left', iconDef: AlignLeft, run: () => applyStyle({ align: alignActive('left')() ? null : 'left' }, 'Align'), active: alignActive('left') }),
      tool({ label: 'Centre', iconDef: AlignCenter, run: () => applyStyle({ align: alignActive('center')() ? null : 'center' }, 'Align'), active: alignActive('center') }),
      tool({ label: 'Align right', iconDef: AlignRight, run: () => applyStyle({ align: alignActive('right')() ? null : 'right' }, 'Align'), active: alignActive('right') }),
      tool({ label: 'Top', iconDef: ArrowUpToLine, run: () => applyStyle({ valign: 'top' }, 'Align'), active: alignActive('top', 'valign') }),
      tool({ label: 'Middle', iconDef: FoldVertical, run: () => applyStyle({ valign: 'middle' }, 'Align'), active: alignActive('middle', 'valign') }),
      tool({ label: 'Bottom', iconDef: ArrowDownToLine, run: () => applyStyle({ valign: null }, 'Align'), active: () => !activeStyle().valign }),
      tool({ label: 'Wrap text', iconDef: WrapText, run: () => toggleStyle('wrap'), active: () => activeStyle().wrap }),
    ),
    divider(),
    group(
      select({ label: 'Number format', className: 'numfmt', options: NUMBER_FORMATS, onChange: setNumberFormat, current: () => activeStyle().numFmt || 'general' }),
      tool({ label: `Currency (${CURRENCY})`, iconDef: DollarSign, run: () => setNumberFormat('currency'), active: () => activeStyle().numFmt === 'currency' }),
      tool({ label: 'Percentage', iconDef: Percent, run: () => setNumberFormat('percent'), active: () => activeStyle().numFmt === 'percent' }),
      tool({ label: 'Thousands separator', iconDef: Hash, run: () => setNumberFormat('number'), active: () => activeStyle().numFmt === 'number' }),
      tool({ label: 'More decimal places', text: '.0+', run: () => changeDecimals(1) }),
      tool({ label: 'Fewer decimal places', text: '.0−', run: () => changeDecimals(-1) }),
    ),
    divider(),
    group(
      tool({ label: 'AutoSum: add up the numbers above or to the left', iconDef: Sigma, text: 'AutoSum', shortcut: 'Alt+=', run: () => autoSum('SUM') }),
      tool({ label: 'More AutoSum choices', text: '▾', run: (b) => openAutoSumMenu(b) }),
      tool({ label: 'Sort A to Z', iconDef: ArrowDownAZ, run: () => sortRows(false) }),
      tool({ label: 'Sort Z to A', iconDef: ArrowDownZA, run: () => sortRows(true) }),
      tool({ label: 'Clear', iconDef: Eraser, run: (b) => openClearMenu(b) }),
    ),
  ],

  insert: () => [
    group(
      tool({ label: 'Insert rows above', iconDef: BetweenHorizontalStart, text: 'Rows above', run: () => insertLines('row', 'before') }),
      tool({ label: 'Insert rows below', iconDef: BetweenHorizontalEnd, text: 'Rows below', run: () => insertLines('row', 'after') }),
      tool({ label: 'Insert columns left', iconDef: BetweenVerticalStart, text: 'Columns left', run: () => insertLines('col', 'before') }),
      tool({ label: 'Insert columns right', iconDef: BetweenVerticalEnd, text: 'Columns right', run: () => insertLines('col', 'after') }),
    ),
    divider(),
    group(
      tool({ label: 'Delete rows', iconDef: Trash2, text: 'Delete rows', run: () => deleteLines('row') }),
      tool({ label: 'Delete columns', iconDef: Trash2, text: 'Delete columns', run: () => deleteLines('col') }),
    ),
    divider(),
    group(
      tool({ label: 'New sheet', iconDef: SheetIcon, text: 'Sheet', run: () => addSheet() }),
      tool({ label: 'Insert function', iconDef: SquareFunction, text: 'Function', run: (b) => openFunctionPicker(b) }),
      tool({ label: "Today's date", iconDef: CalendarDays, text: 'Date', shortcut: 'Ctrl+;', run: () => book.change('Date', () => book.enter(book.active, grid.active.r, grid.active.c, new Date().toISOString().slice(0, 10))) }),
      tool({ label: 'The time now', iconDef: Clock, text: 'Time', run: () => book.change('Time', () => { book.setInput(book.active, grid.active.r, grid.active.c, String(dateToSerial(new Date()) % 1)); book.setStyle(book.active, grid.active.r, grid.active.c, { numFmt: 'time' }); }) }),
    ),
  ],

  formulas: () => [
    group(
      tool({ label: 'Insert function', iconDef: SquareFunction, text: 'Insert function', run: (b) => openFunctionPicker(b) }),
      tool({ label: 'AutoSum', iconDef: Sigma, text: 'AutoSum', shortcut: 'Alt+=', run: () => autoSum('SUM') }),
      tool({ label: 'Average', text: 'Average', run: () => autoSum('AVERAGE') }),
      tool({ label: 'Count numbers', text: 'Count', run: () => autoSum('COUNT') }),
      tool({ label: 'Largest', text: 'Max', run: () => autoSum('MAX') }),
      tool({ label: 'Smallest', text: 'Min', run: () => autoSum('MIN') }),
    ),
    divider(),
    group(
      tool({ label: 'Show formulas instead of results', iconDef: Eye, text: 'Show formulas', shortcut: 'Ctrl+`', run: () => toggleShowFormulas(), active: () => grid.showFormulas }),
      tool({ label: 'Recalculate now', iconDef: Calculator, text: 'Recalculate', shortcut: 'F9', run: () => recalculate() }),
    ),
  ],

  data: () => [
    group(
      tool({ label: 'Sort A to Z (smallest first) by the current column', iconDef: ArrowDownAZ, text: 'Sort A to Z', run: () => sortRows(false) }),
      tool({ label: 'Sort Z to A (largest first) by the current column', iconDef: ArrowDownZA, text: 'Sort Z to A', run: () => sortRows(true) }),
    ),
    divider(),
    group(
      tool({ label: 'Fill down from the top cell', iconDef: ArrowDown, text: 'Fill down', shortcut: 'Ctrl+D', run: () => fillFromEdge('down') }),
      tool({ label: 'Fill right from the left cell', iconDef: ArrowRight, text: 'Fill right', shortcut: 'Ctrl+R', run: () => fillFromEdge('right') }),
      tool({ label: 'Remove duplicate rows', iconDef: CopyX, text: 'Remove duplicates', run: () => removeDuplicates() }),
    ),
  ],

  layout: () => [
    group(
      tool({ label: 'A4 page (210 × 297 mm)', iconDef: RectangleVertical, text: 'A4', run: () => setPage({ size: 'A4' }), active: () => book.page.size === 'A4' }),
      tool({ label: 'Letter page (8.5 × 11 in)', iconDef: RectangleVertical, text: 'Letter', run: () => setPage({ size: 'Letter' }), active: () => book.page.size === 'Letter' }),
    ),
    divider(),
    group(
      tool({ label: 'Portrait', iconDef: RectangleVertical, text: 'Portrait', run: () => setPage({ orientation: 'portrait' }), active: () => book.page.orientation === 'portrait' }),
      tool({ label: 'Landscape', iconDef: RectangleHorizontal, text: 'Landscape', run: () => setPage({ orientation: 'landscape' }), active: () => book.page.orientation === 'landscape' }),
    ),
    divider(),
    group(tool({ label: 'Print gridlines', iconDef: Grid3x3, text: 'Print gridlines', run: () => setPage({ gridlines: !book.page.gridlines }), active: () => book.page.gridlines })),
  ],

  view: () => [
    group(
      tool({ label: 'Zoom out', iconDef: ZoomOut, shortcut: 'Ctrl+-', run: () => setZoom(state.zoom - 10) }),
      tool({ label: 'Zoom in', iconDef: ZoomIn, shortcut: 'Ctrl+=', run: () => setZoom(state.zoom + 10) }),
      tool({ label: 'Actual size', text: '100%', shortcut: 'Ctrl+0', run: () => setZoom(100), active: () => state.zoom === 100 }),
    ),
    divider(),
    group(
      tool({ label: 'Show gridlines', iconDef: Grid3x3, text: 'Gridlines', run: () => book.change('Gridlines', () => { book.sheet.gridlines = book.sheet.gridlines === false ? undefined : false; }), active: () => book.sheet.gridlines !== false }),
      tool({ label: 'Show the formula bar', iconDef: PanelTop, text: 'Formula bar', run: () => setFormulaBar(!state.formulaBar), active: () => state.formulaBar }),
      tool({ label: 'Show formulas instead of results', iconDef: Eye, text: 'Show formulas', run: () => toggleShowFormulas(), active: () => grid.showFormulas }),
    ),
  ],
};

let activeTab = 'home';
function showTab(name) {
  activeTab = name;
  for (const tab of document.querySelectorAll('.tab')) tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  updaters.length = 0;
  toolbar.replaceChildren(...TABS[name]());
  toolbar.classList.toggle('file-actions', name === 'file');
  refreshControls();
}
document.querySelector('.tabs').addEventListener('mousedown', (event) => {
  const tab = event.target.closest('.tab[data-tab]');
  if (!tab) return;
  event.preventDefault();
  showTab(tab.dataset.tab);
});

function toggleShowFormulas() {
  grid.showFormulas = !grid.showFormulas;
  grid.render();
  refreshControls();
}

function setFormulaBar(show) {
  state.formulaBar = show;
  document.getElementById('formula-bar').hidden = !show;
  refreshControls();
}

function setPage(patch) {
  book.change('Page setup', () => {
    book.page = { ...book.page, ...patch };
  });
}

function undo() {
  if (editing) cancelEdit();
  if (book.undo()) afterHistory();
}

function redo() {
  if (editing) cancelEdit();
  if (book.redo()) afterHistory();
}

function afterHistory() {
  grid.layout();
  grid.drawSelection();
  renderSheetTabs();
  updateFormulaBar();
  updateStatus();
  refreshControls();
  markChanged();
}

// ---------------------------------------------------------------------------
// Zoom
// ---------------------------------------------------------------------------

const zoomRange = document.getElementById('zoom-range');
const zoomLabel = document.getElementById('zoom-label');
function setZoom(value) {
  state.zoom = Math.max(50, Math.min(200, Math.round(value / 10) * 10));
  grid.zoom = state.zoom / 100;
  grid.layout();
  placeEditor();
  zoomRange.value = String(state.zoom);
  zoomLabel.textContent = `${state.zoom}%`;
  refreshControls();
}
document.getElementById('zoom-out').append(icon(Minus, 14));
document.getElementById('zoom-in').append(icon(Plus, 14));
document.getElementById('zoom-out').addEventListener('click', () => setZoom(state.zoom - 10));
document.getElementById('zoom-in').addEventListener('click', () => setZoom(state.zoom + 10));
zoomLabel.addEventListener('click', () => setZoom(100));
zoomRange.addEventListener('input', () => setZoom(Number(zoomRange.value)));
grid.viewport.addEventListener('wheel', (event) => {
  if (!event.ctrlKey) return;
  event.preventDefault();
  setZoom(state.zoom + (event.deltaY < 0 ? 10 : -10));
}, { passive: false });

// ---------------------------------------------------------------------------
// Saving, autosave, printing
// ---------------------------------------------------------------------------

const saveStateEl = document.getElementById('save-state');
const autosaveToggle = document.getElementById('autosave-toggle');
let autosaveTimer = 0;
let warnedCsv = false;

function setSaveState(text, kind = '') {
  saveStateEl.textContent = text;
  saveStateEl.className = kind;
}

function publishState() {
  document.getElementById('doc-title').textContent = state.title;
  document.getElementById('doc-dirty').hidden = !state.dirty;
  document.title = `${state.title} - GridBook`;
  desk.doc.setState({ dirty: state.dirty, title: state.title });
}

function markChanged() {
  if (loading) return;
  if (!state.dirty) {
    state.dirty = true;
    publishState();
  }
  setSaveState(state.filePath ? (state.autosave ? 'Saving soon…' : 'Unsaved changes') : 'Not saved yet');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(runAutosave, 1500);
}

const content = () => JSON.stringify(book.toJSON());

function warnAboutCsv() {
  if (state.format !== 'csv' || warnedCsv) return;
  const extras = book.sheets.length > 1 || book.sheets.some((s) => [...s.cells.values()].some((c) => Object.keys(c.style || {}).length || (typeof c.input === 'string' && c.input.startsWith('='))));
  if (extras) {
    warnedCsv = true;
    toast('This file is CSV, so it keeps only the values of the current sheet. Use Save as to keep formulas, formatting and every sheet.', { ms: 7000 });
  }
}

async function runAutosave() {
  const toFile = Boolean(state.filePath) && state.autosave;
  if (toFile) warnAboutCsv();
  const result = await desk.doc.autosaveWorkbook(content(), book.toCSV(), state.title, toFile);
  if (!result.ok) {
    setSaveState('AutoSave failed', 'error');
    toast(`AutoSave couldn't write the file: ${result.error}`, { error: true });
    return;
  }
  if (result.target === 'file') {
    state.dirty = false;
    publishState();
    setSaveState(`Saved at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  } else if (result.target === 'draft') {
    setSaveState('Draft kept · not saved to a file yet');
  }
}

async function save({ saveAs = false, as = null } = {}) {
  if (editing) commitEdit();
  clearTimeout(autosaveTimer);
  setSaveState('Saving…', 'saving');
  const result = await desk.doc.saveWorkbook(content(), book.toCSV(), { saveAs, as });
  if (result.canceled) {
    setSaveState(state.dirty ? 'Unsaved changes' : 'Saved');
    return false;
  }
  if (!result.ok) {
    setSaveState('Not saved', 'error');
    toast(result.error, { error: true });
    return false;
  }
  state.filePath = result.filePath;
  state.title = result.title;
  state.format = result.format === 'csv' ? 'csv' : 'gridbook';
  state.dirty = false;
  publishState();
  updateAutosaveToggle();
  setSaveState(`Saved at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  warnedCsv = false;
  warnAboutCsv();
  return true;
}

function exportCsv() {
  return save({ saveAs: true, as: 'csv' });
}

function updateAutosaveToggle() {
  const label = autosaveToggle.closest('label');
  label.classList.toggle('off-for-untitled', !state.filePath);
  label.title = state.filePath
    ? 'Write changes to the file automatically after you pause'
    : 'AutoSave starts once you save this workbook. Until then GridBook keeps a draft.';
}

autosaveToggle.addEventListener('change', () => {
  state.autosave = autosaveToggle.checked;
  if (state.autosave && state.dirty && state.filePath) runAutosave();
  else if (!state.autosave && state.dirty) setSaveState('Unsaved changes');
});

desk.doc.onSaveAndClose(async () => {
  if (await save()) desk.doc.closeNow();
});

// The printout: the used part of the current sheet as a table.
function buildPrintView() {
  const s = book.active;
  const { rows, cols } = book.extent(s);
  const view = document.getElementById('print-view');
  const sheet = book.sheet;
  const esc = (t) => String(t).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);
  const parts = [`<table class="print-table${book.page.gridlines ? ' lines' : ''}"><colgroup>`];
  for (let c = 0; c < cols; c += 1) parts.push(`<col style="width:${sheet.cols.get(c) ?? 88}px">`);
  parts.push('</colgroup>');
  for (let r = 0; r < rows; r += 1) {
    parts.push(`<tr style="height:${sheet.rows.get(r) ?? 24}px">`);
    for (let c = 0; c < cols; c += 1) {
      const style = book.style(s, r, c);
      const value = book.valueAt(s, r, c);
      const align = style.align || (typeof value === 'number' ? 'right' : typeof value === 'boolean' || isError(value) ? 'center' : 'left');
      const css = [`text-align:${align}`, `vertical-align:${style.valign || 'bottom'}`];
      if (style.bold) css.push('font-weight:700');
      if (style.italic) css.push('font-style:italic');
      if (style.underline || style.strike) css.push(`text-decoration:${[style.underline && 'underline', style.strike && 'line-through'].filter(Boolean).join(' ')}`);
      if (style.color) css.push(`color:${style.color}`);
      if (style.fill) css.push(`background:${style.fill}`);
      if (style.size) css.push(`font-size:${style.size}pt`);
      if (style.font) css.push(`font-family:'${style.font.replace(/'/g, '')}'`);
      if (style.wrap) css.push('white-space:pre-wrap');
      for (const [side, name] of [['bt', 'top'], ['bb', 'bottom'], ['bl', 'left'], ['br', 'right']]) {
        if (style[side]) {
          const [w, colour] = style[side].split(' ');
          css.push(`border-${name}:${w}px solid ${colour}`);
        }
      }
      parts.push(`<td style="${css.join(';')}">${esc(book.text(s, r, c))}</td>`);
    }
    parts.push('</tr>');
  }
  parts.push('</table>');
  view.innerHTML = rows ? parts.join('') : '<p>This sheet is empty.</p>';
  const { size, orientation } = book.page;
  document.getElementById('page-setup').textContent = `@page { size: ${size} ${orientation}; margin: 12mm; }`;
}

async function print() {
  if (editing) commitEdit();
  buildPrintView();
  const result = await desk.doc.print();
  if (!result.ok && result.reason && result.reason !== 'cancelled') toast(`Couldn't print: ${result.reason}`, { error: true });
}

async function exportPdf() {
  if (editing) commitEdit();
  buildPrintView();
  const result = await desk.doc.exportPdf({ size: book.page.size, orientation: book.page.orientation, margins: 'normal' });
  if (result.ok) toast('PDF exported.');
  else if (result.error) toast(result.error, { error: true });
}
window.addEventListener('beforeprint', buildPrintView);

// ---------------------------------------------------------------------------
// Window-level shortcuts
// ---------------------------------------------------------------------------

document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === 'z' && !editing) {
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if (key === 'y' && !editing) {
    event.preventDefault();
    redo();
    return;
  }
  const handlers = {
    s: () => save({ saveAs: event.shiftKey }),
    o: () => desk.suite.openDialog(),
    n: () => desk.suite.newDocument('gridbook'),
    p: () => print(),
    '`': () => toggleShowFormulas(),
    '=': () => setZoom(state.zoom + 10),
    '+': () => setZoom(state.zoom + 10),
    '-': () => setZoom(state.zoom - 10),
    0: () => setZoom(100),
    pageup: () => showSheet(Math.max(0, book.active - 1)),
    pagedown: () => showSheet(Math.min(book.sheets.length - 1, book.active + 1)),
  };
  const handler = handlers[key];
  if (handler && !(editing && ['=', '+', '-', '0'].includes(key))) {
    event.preventDefault();
    handler();
  }
});

// Clicking outside the grid and bars hands the keyboard back to the sheet.
document.addEventListener('mousedown', (event) => {
  if (popoverOpen() && event.target.closest('#popover')) return;
  if (!event.target.closest('input, select, textarea, button, .grid, #popover')) {
    if (!editing) setTimeout(() => sink.focus(), 0);
  }
});

// ---------------------------------------------------------------------------
// Start up
// ---------------------------------------------------------------------------

document.getElementById('btn-home').append(icon(Sheet, 18));
document.getElementById('btn-home').addEventListener('click', () => desk.suite.showLauncher());
document.getElementById('fx-button').append(icon(SquareFunction, 16));
document.getElementById('fx-button').addEventListener('click', (event) => openFunctionPicker(event.currentTarget));

async function start() {
  const doc = await desk.doc.init();
  state.title = doc.title;
  state.filePath = doc.filePath;
  state.format = doc.format || 'gridbook';
  let problem = doc.error || null;
  try {
    if (doc.content && state.format === 'csv') {
      book.importDelimited(0, doc.content);
      book.sheets[0].name = (doc.title || 'Sheet1').slice(0, 31).replace(/[\\/?*[\]:]/g, '') || 'Sheet1';
      book.invalidate();
    } else if (doc.content) {
      book.load(JSON.parse(doc.content));
    }
  } catch (err) {
    problem = `Couldn't read this workbook: ${err.message}`;
  }
  grid.layout();
  grid.select({ r: 0, c: 0 });
  renderSheetTabs();
  publishState();
  updateAutosaveToggle();
  showTab('home');
  if (problem) {
    setSaveState('Could not open', 'error');
    toast(problem, { error: true, ms: 6000 });
  } else if (doc.recovered) {
    state.dirty = true;
    publishState();
    setSaveState('Recovered draft · not saved to a file yet');
    toast('Recovered your unsaved workbook.');
  } else {
    setSaveState(state.filePath ? 'Saved' : 'Not saved yet');
  }
  loading = false;
  sink.focus();
}

start();
