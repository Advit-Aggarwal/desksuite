import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, Color, FontFamily, FontSize, LineHeight } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import Subscript from '@tiptap/extension-subscript';
import Superscript from '@tiptap/extension-superscript';
import { TableKit } from '@tiptap/extension-table';
import { TaskList, TaskItem } from '@tiptap/extension-list';
import {
  Feather, Undo2, Redo2, Bold, Italic, Underline, Strikethrough, Baseline, Highlighter, RemoveFormatting,
  List, ListOrdered, IndentIncrease, IndentDecrease, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  ImagePlus, Link, Minus, SeparatorHorizontal, Quote, ZoomIn, ZoomOut, Printer, FileDown, Save, FolderOpen,
  FilePlus, SaveAll, House, RectangleVertical, RectangleHorizontal, Scaling,
  Superscript as SuperscriptIcon, Subscript as SubscriptIcon, CaseSensitive, ListChecks, Table as TableIcon,
  CalendarClock, Omega, Search, Replace, Ruler, ChevronUp, ChevronDown, X, Trash2,
  BetweenHorizontalStart, BetweenHorizontalEnd, BetweenVerticalStart, BetweenVerticalEnd,
  TableCellsMerge, TableCellsSplit, PanelTop, PaintBucket, Grid3x3, Scissors, Copy, ClipboardPaste, ChevronRight, ArrowLeft, PanelLeft, RotateCcw, Paintbrush, ALargeSmall,
} from 'lucide';
import { icon, toast, el } from '../shared/ui.js';
import { PageBreak } from './page-break.js';
import { desk } from '../shared/bridge.js';
import { PAGE_SIZES, MARGIN_PRESETS, normalisePage, sheetSize, marginPreset, describePage } from './page.js';
import { createRulers } from './ruler.js';
import { FindReplace, findState } from './find-replace.js';
import { Indent, ChangeCase } from './extras.js';
import { createFormatPainter, cycleCase } from './format-tools.js';
import { StyledTableCell, StyledTableHeader, TableStyle, currentCellStyle } from './table-style.js';

// ---------------------------------------------------------------------------
// Document state
// ---------------------------------------------------------------------------

const state = {
  title: 'Untitled',
  filePath: null,
  dirty: false,
  page: normalisePage(null),
  ruler: localStorage.getItem('inkwell.ruler') !== 'off',
  zoom: 100,
  autosave: true,
  saving: false,
};

const FONTS = [
  'Cambria', 'Calibri', 'Arial', 'Bahnschrift', 'Candara', 'Comic Sans MS', 'Consolas', 'Constantia', 'Corbel',
  'Courier New', 'Georgia', 'Palatino Linotype', 'Segoe UI', 'Sitka Text', 'Tahoma', 'Times New Roman',
  'Trebuchet MS', 'Verdana',
];
const DEFAULT_FONT = 'Cambria';
const SIZES = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
const DEFAULT_SIZE = 12;
const LINE_SPACINGS = [['1', '1.0'], ['1.15', '1.15'], ['1.45', '1.45 (default)'], ['1.5', '1.5'], ['2', '2.0'], ['2.5', '2.5']];

const TEXT_COLOURS = [
  '#1d1d21', '#4a4c57', '#7b7e8b', '#b0263a', '#c2571a', '#a07a0c', '#2e7d4f', '#1f7a80',
  '#2457b8', '#4b3fb0', '#7a3fa8', '#a3346f', '#6b4a2e', '#3c5a7a', '#5d6b2f', '#8a8d99',
];
const HIGHLIGHTS = [
  '#fff3a3', '#ffd9a8', '#ffc4c4', '#f9c8e6', '#e3cdfb', '#cad6ff', '#c3ecf3', '#c9f0cf',
];

const SYMBOLS = [
  '©', '®', '™', '°', '±', '×', '÷', '≈', '≠', '≤', '≥', '∞', '√', 'π', 'Ω', 'µ',
  '€', '£', '¥', '₹', '¢', '§', '¶', '†', '•', '…', '—', '–', '«', '»', '“', '”',
  '←', '→', '↑', '↓', '↔', '✓', '✗', '★', '☆', '♥', '½', '¼', '¾', '²', '³', 'α',
];

// ---------------------------------------------------------------------------
// Editor
// ---------------------------------------------------------------------------

const editor = new Editor({
  element: document.getElementById('page'),
  extensions: [
    StarterKit.configure({
      heading: { levels: [1, 2, 3] },
      link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      codeBlock: false,
    }),
    TextStyle,
    Color,
    FontFamily,
    FontSize,
    LineHeight,
    Highlight.configure({ multicolor: true }),
    TextAlign.configure({ types: ['heading', 'paragraph'] }),
    Image.configure({ allowBase64: true }),
    CharacterCount,
    Placeholder.configure({ placeholder: 'Start typing your document…' }),
    PageBreak,
    // A character can be raised or lowered, not both: choosing one removes the other.
    Subscript.extend({ excludes: 'superscript' }),
    Superscript.extend({ excludes: 'subscript' }),
    TableKit.configure({ table: { resizable: true, cellMinWidth: 40 }, tableCell: false, tableHeader: false }),
    StyledTableCell,
    StyledTableHeader,
    TableStyle,
    TaskList,
    TaskItem.configure({ nested: true }),
    FindReplace,
    Indent,
    ChangeCase,
  ],
  editorProps: {
    attributes: { spellcheck: 'true', 'aria-label': 'Document', role: 'textbox', 'aria-multiline': 'true' },
  },
  autofocus: 'start',
});

const painter = createFormatPainter(editor, { onChange: () => refreshToolbar(), notify: (message) => toast(message) });

function runCaseCycle() {
  const name = cycleCase(editor);
  if (name) toast(name, { ms: 1200 });
}

// ---------------------------------------------------------------------------
// Toolbar building blocks
// ---------------------------------------------------------------------------

// Toolbars are drawn by script. Normally there is one, but the design preview can
// show several copies side by side, so draw into every .toolbar on the page.
const toolbarHosts = () => [...document.querySelectorAll('.toolbar')];
const toolbar = document.getElementById('toolbar');
const updaters = [];

function tool({ label, iconDef, shortcut, run, active, enabled, text }) {
  const button = el('button', {
    class: `tool${text ? ' labelled' : ''}`,
    type: 'button',
    title: shortcut ? `${label} (${shortcut})` : label,
    'aria-label': label,
  });
  if (iconDef) button.append(icon(iconDef, 17));
  if (text) button.append(el('span', { text }));
  // Keep the editor's selection when a toolbar button is pressed.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => run(button));
  if (active || enabled) {
    updaters.push(() => {
      if (active) button.setAttribute('aria-pressed', String(Boolean(active())));
      if (enabled) button.disabled = !enabled();
    });
  }
  return button;
}

function select({ label, className, options, onChange, current }) {
  const node = el('select', { class: `select ${className}`, 'aria-label': label, title: label });
  for (const [value, text] of options) node.append(el('option', { value, text }));
  node.addEventListener('change', () => {
    onChange(node.value);
    editor.commands.focus();
  });
  updaters.push(() => {
    const value = current();
    if (value != null && [...node.options].some((option) => option.value === value)) {
      node.value = value;
    } else if (value != null) {
      // A value the list doesn't have (for example a size from a pasted document).
      let extra = node.querySelector('option[data-extra]');
      if (!extra) {
        extra = el('option', { 'data-extra': '' });
        node.prepend(extra);
      }
      extra.value = value;
      extra.textContent = value;
      node.value = value;
    }
  });
  return node;
}

const group = (...children) => el('div', { class: 'group' }, ...children);
const divider = () => el('span', { class: 'divider', 'aria-hidden': 'true' });

// ---------------------------------------------------------------------------
// Popover for colours and links
// ---------------------------------------------------------------------------

const popover = document.getElementById('popover');
let popoverOwner = null;

function openPopover(anchor, content, label) {
  if (popoverOwner === anchor && !popover.hidden) {
    closePopover();
    return;
  }
  popover.replaceChildren(content);
  popover.setAttribute('aria-label', label);
  popover.hidden = false;
  popoverOwner = anchor;
  const box = anchor.getBoundingClientRect();
  const width = popover.offsetWidth;
  popover.style.left = `${Math.min(box.left, window.innerWidth - width - 8)}px`;
  popover.style.top = `${box.bottom + 6}px`;
}

function closePopover() {
  popover.hidden = true;
  popoverOwner = null;
}

document.addEventListener('mousedown', (event) => {
  if (!popover.hidden && !popover.contains(event.target) && !popoverOwner?.contains(event.target)) closePopover();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !popover.hidden) {
    closePopover();
    editor.commands.focus();
  }
});

function colourPicker({ title, colours, current, apply, reset, resetLabel }) {
  const swatches = el('div', { class: 'swatches' });
  for (const colour of colours) {
    const swatch = el('button', {
      class: 'swatch',
      type: 'button',
      title: colour,
      'aria-label': `Use ${colour}`,
      'aria-pressed': String(current === colour),
    });
    swatch.style.setProperty('--c', colour);
    swatch.addEventListener('mousedown', (event) => event.preventDefault());
    swatch.addEventListener('click', () => {
      apply(colour);
      closePopover();
    });
    swatches.append(swatch);
  }
  const resetButton = el('button', { class: 'btn reset', type: 'button', text: resetLabel });
  resetButton.addEventListener('mousedown', (event) => event.preventDefault());
  resetButton.addEventListener('click', () => {
    reset();
    closePopover();
  });
  return el('div', {}, el('p', { class: 'popover-title', text: title }), swatches, resetButton);
}

function colourTool({ label, iconDef, text, colours, title, getColour, apply, reset, resetLabel, fallback }) {
  const button = tool({
    label,
    iconDef,
    text,
    run: (anchor) =>
      openPopover(
        anchor,
        colourPicker({ title, colours, current: getColour(), apply, reset, resetLabel }),
        title,
      ),
  });
  button.classList.add('swatch-tool');
  button.append(el('span', { class: 'stripe', 'aria-hidden': 'true' }));
  updaters.push(() => button.style.setProperty('--stripe', getColour() || fallback));
  return button;
}

function normaliseUrl(raw) {
  const value = raw.trim();
  if (!value) return null;
  if (/^(https?:|mailto:)/i.test(value)) return value;
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `mailto:${value}`;
  if (/^[\w-]+(\.[\w-]+)+/.test(value)) return `https://${value}`;
  return null;
}

function openLinkEditor(anchor) {
  const existing = editor.getAttributes('link').href || '';
  const input = el('input', { type: 'text', value: existing, placeholder: 'https://example.com', 'aria-label': 'Link address' });
  const error = el('p', { class: 'error', hidden: true });
  const apply = el('button', { class: 'btn primary', type: 'submit', text: existing ? 'Update link' : 'Add link' });
  const remove = el('button', { class: 'btn', type: 'button', text: 'Remove link', hidden: !existing });
  const form = el(
    'form',
    { class: 'link-form' },
    el('label', { text: 'Link address' }),
    input,
    error,
    el('p', { class: 'hint', text: 'Select text first to turn it into a link. Ctrl+click a link to open it.' }),
    el('div', { class: 'row' }, remove, apply),
  );
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const url = normaliseUrl(input.value);
    if (!url) {
      error.textContent = 'Enter a web address (https://…) or an email address.';
      error.hidden = false;
      input.focus();
      return;
    }
    const chain = editor.chain().focus().extendMarkRange('link');
    if (editor.state.selection.empty && !existing) {
      chain.insertContent({ type: 'text', text: url, marks: [{ type: 'link', attrs: { href: url } }] }).run();
    } else {
      chain.setLink({ href: url }).run();
    }
    closePopover();
  });
  input.addEventListener('input', () => {
    error.hidden = true;
  });
  remove.addEventListener('click', () => {
    editor.chain().focus().extendMarkRange('link').unsetLink().run();
    closePopover();
  });
  openPopover(anchor, form, 'Link');
  input.focus();
  input.select();
}

// Ctrl+click opens a link in the system browser.
document.getElementById('page').addEventListener('click', (event) => {
  const link = event.target.closest('a[href]');
  if (link && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    window.open(link.href, '_blank');
  }
});

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

const can = () => editor.can().chain().focus();

function currentStyle() {
  if (editor.isActive('heading', { level: 1 })) return 'h1';
  if (editor.isActive('heading', { level: 2 })) return 'h2';
  if (editor.isActive('heading', { level: 3 })) return 'h3';
  if (editor.isActive('blockquote')) return 'quote';
  return 'p';
}

function setStyle(value) {
  const chain = editor.chain().focus();
  if (editor.isActive('blockquote') && value !== 'quote') chain.lift('blockquote');
  if (value === 'p') chain.setParagraph();
  else if (value === 'quote') chain.setParagraph().setBlockquote();
  else chain.setHeading({ level: Number(value[1]) });
  chain.run();
}

function currentFont() {
  const family = editor.getAttributes('textStyle').fontFamily;
  if (!family) return DEFAULT_FONT;
  return family.replace(/["']/g, '').split(',')[0].trim();
}

function currentSize() {
  const size = editor.getAttributes('textStyle').fontSize;
  if (!size) return String(DEFAULT_SIZE);
  return String(parseFloat(size));
}

function currentLineHeight() {
  return editor.getAttributes('paragraph').lineHeight || editor.getAttributes('heading').lineHeight || '1.45';
}

async function insertPicture() {
  const result = await desk.doc.pickImage();
  if (result.error) toast(result.error, { error: true });
  if (!result.ok) return;
  editor.chain().focus().setImage({ src: result.src, alt: result.name.replace(/\.[^.]+$/, '') }).run();
}

// ---------------------------------------------------------------------------
// Indent, change case, tables, date and symbols
// ---------------------------------------------------------------------------

const inList = () => editor.isActive('listItem') || editor.isActive('taskItem');
const listItemType = () => (editor.isActive('taskItem') ? 'taskItem' : 'listItem');

function indent() {
  if (inList()) editor.chain().focus().sinkListItem(listItemType()).run();
  else editor.chain().focus().indentParagraph().run();
}
function outdent() {
  if (inList()) editor.chain().focus().liftListItem(listItemType()).run();
  else editor.chain().focus().outdentParagraph().run();
}
const canIndent = () => (inList() ? editor.can().sinkListItem(listItemType()) : editor.can().indentParagraph());
const canOutdent = () => (inList() ? editor.can().liftListItem(listItemType()) : editor.can().outdentParagraph());

function menuList(items) {
  const list = el('div', { class: 'menu-list', role: 'menu' });
  for (const [label, action, sample] of items) {
    const item = el('button', { class: 'menu-item', type: 'button', role: 'menuitem' }, el('span', { text: label }), sample ? el('span', { class: 'menu-sample', text: sample }) : null);
    item.addEventListener('mousedown', (event) => event.preventDefault());
    item.addEventListener('click', () => {
      action();
      closePopover();
    });
    list.append(item);
  }
  return list;
}

function openCaseMenu(anchor) {
  if (editor.state.selection.empty) {
    toast('Select some text first, then choose a case.');
    return;
  }
  const run = (mode) => () => editor.chain().focus().changeCase(mode).run();
  openPopover(
    anchor,
    el(
      'div',
      {},
      el('p', { class: 'popover-title', text: 'Change case' }),
      menuList([
        ['Sentence case', run('sentence'), 'Like this.'],
        ['lowercase', run('lower'), 'like this'],
        ['UPPERCASE', run('upper'), 'LIKE THIS'],
        ['Capitalise Each Word', run('title'), 'Like This'],
        ['tOGGLE cASE', run('toggle'), 'lIKE tHIS'],
      ]),
    ),
    'Change case',
  );
}

function openTablePicker(anchor) {
  const MAX = 8;
  const label = el('p', { class: 'popover-title', text: 'Insert table' });
  const grid = el('div', { class: 'table-grid', role: 'grid', 'aria-label': 'Choose table size' });
  const cells = [];
  const mark = (rows, cols) => {
    for (const cell of cells) cell.classList.toggle('on', cell.dataset.r <= rows && cell.dataset.c <= cols);
    label.textContent = rows ? `${cols} × ${rows} table` : 'Insert table';
  };
  for (let r = 1; r <= MAX; r += 1) {
    for (let c = 1; c <= MAX; c += 1) {
      const cell = el('button', { class: 'table-cell', type: 'button', 'data-r': r, 'data-c': c, 'aria-label': `${c} columns by ${r} rows` });
      cell.addEventListener('mouseenter', () => mark(r, c));
      cell.addEventListener('focus', () => mark(r, c));
      cell.addEventListener('mousedown', (event) => event.preventDefault());
      cell.addEventListener('click', () => {
        editor.chain().focus().insertTable({ rows: r, cols: c, withHeaderRow: false }).run();
        closePopover();
      });
      cells.push(cell);
      grid.append(cell);
    }
  }
  grid.addEventListener('mouseleave', () => mark(0, 0));
  openPopover(anchor, el('div', {}, label, grid), 'Insert table');
}

function openDateMenu(anchor) {
  const now = new Date();
  const formats = [
    now.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }),
    now.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
    now.toLocaleDateString(undefined, { day: '2-digit', month: '2-digit', year: 'numeric' }),
    now.toISOString().slice(0, 10),
    now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    `${now.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, ${now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`,
  ];
  openPopover(
    anchor,
    el('div', {}, el('p', { class: 'popover-title', text: 'Insert date and time' }), menuList(formats.map((text) => [text, () => editor.chain().focus().insertContent(text).run()]))),
    'Insert date and time',
  );
}

function openSymbolPicker(anchor) {
  const grid = el('div', { class: 'symbol-grid' });
  for (const symbol of SYMBOLS) {
    const button = el('button', { class: 'symbol', type: 'button', text: symbol, title: `Insert ${symbol}`, 'aria-label': `Insert ${symbol}` });
    button.addEventListener('mousedown', (event) => event.preventDefault());
    button.addEventListener('click', () => {
      editor.chain().focus().insertContent(symbol).run();
      closePopover();
    });
    grid.append(button);
  }
  openPopover(anchor, el('div', {}, el('p', { class: 'popover-title', text: 'Insert symbol' }), grid), 'Insert symbol');
}

// ---------------------------------------------------------------------------
// Table look: shading and borders (Table tab and right-click menu)
// ---------------------------------------------------------------------------

const CELL_SHADES = [
  '#f2f2f2', '#d9d9d9', '#bfbfbf', '#808080', '#fde9d9', '#fbd4b4', '#fff2cc', '#ffe699',
  '#e2efda', '#c6e0b4', '#ddebf7', '#bdd7ee', '#e4dfec', '#ccc0da', '#fce4ec', '#d0e0e3',
];
const BORDER_COLOURS = [
  '#1d1d21', '#4a4c57', '#7b7e8b', '#9ea1ad', '#c4c6cf', '#ffffff', '#b0263a', '#c2571a',
  '#a07a0c', '#2e7d4f', '#1f7a80', '#2457b8', '#4b3fb0', '#7a3fa8', '#a3346f', '#6b4a2e',
];
// ¾ pt is the plain 1-pixel line a new table starts with.
const BORDER_WIDTHS = [[0, 'None'], [0.75, '¾ pt'], [1.5, '1½ pt'], [2.25, '2¼ pt'], [3, '3 pt'], [4.5, '4½ pt'], [6, '6 pt']];

const keepSelection = (node) => {
  node.addEventListener('mousedown', (event) => event.preventDefault());
  return node;
};

function panelHeader(title, onBack) {
  const header = el('div', { class: 'panel-head' });
  if (onBack) {
    header.append(keepSelection(el('button', { class: 'panel-back', type: 'button', 'aria-label': 'Back', title: 'Back', onclick: onBack }, icon(ArrowLeft, 15))));
  }
  header.append(el('p', { class: 'popover-title', text: title }));
  return header;
}

function shadingPanel(onBack) {
  const current = currentCellStyle(editor).backgroundColor;
  const picker = colourPicker({
    title: 'Cell shading',
    colours: CELL_SHADES,
    current,
    apply: (colour) => editor.chain().focus().setCellStyle({ backgroundColor: colour }).run(),
    reset: () => editor.chain().focus().setCellStyle({ backgroundColor: null }).run(),
    resetLabel: 'No shading',
  });
  if (onBack) picker.firstChild.replaceWith(panelHeader('Cell shading', onBack));
  return picker;
}

// Borders are set from the Table tab: where they go, then colour and width.
let borderScope = 'table';

function borderColourTool() {
  return colourTool({
    label: 'Border colour',
    iconDef: Grid3x3,
    text: 'Border colour',
    colours: BORDER_COLOURS,
    title: 'Border colour',
    getColour: () => currentCellStyle(editor).borderColor,
    apply: (colour) => editor.chain().focus().setCellStyle({ borderColor: colour }, borderScope).run(),
    reset: () => editor.chain().focus().setCellStyle({ borderColor: null }, borderScope).run(),
    resetLabel: 'Automatic',
    fallback: '#9ea1ad',
  });
}

function formatPainterTool() {
  const button = tool({
    label: 'Format painter: click to use once, double-click to keep on',
    iconDef: Paintbrush,
    run: () => {},
    active: () => painter.active,
  });
  // Three events arrive for a double-click: click, click, dblclick.
  button.addEventListener('click', (event) => {
    if (event.detail <= 1) painter.toggle();
  });
  button.addEventListener('dblclick', () => painter.keep());
  return button;
}

function shadingTool() {
  return colourTool({
    label: 'Cell shading',
    iconDef: PaintBucket,
    text: 'Shading',
    colours: CELL_SHADES,
    title: 'Cell shading',
    getColour: () => currentCellStyle(editor).backgroundColor,
    apply: (colour) => editor.chain().focus().setCellStyle({ backgroundColor: colour }).run(),
    reset: () => editor.chain().focus().setCellStyle({ backgroundColor: null }).run(),
    resetLabel: 'No shading',
    fallback: 'transparent',
  });
}

// Right-click menu inside a table: the Table tab's actions where the pointer is.
let contextPoint = null;

function placePopoverAt(x, y) {
  const width = popover.offsetWidth;
  const height = popover.offsetHeight;
  popover.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
  popover.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
}

function showContextContent(content, label) {
  popover.replaceChildren(content);
  popover.setAttribute('aria-label', label);
  popover.hidden = false;
  popoverOwner = null;
  placePopoverAt(contextPoint.x, contextPoint.y);
}

function contextMenu(entries) {
  const list = el('div', { class: 'menu-list context-menu', role: 'menu' });
  for (const entry of entries) {
    if (!entry) continue;
    if (entry === '-') {
      list.append(el('div', { class: 'menu-sep', role: 'separator' }));
      continue;
    }
    const { label, iconDef, hint, run, disabled, more } = entry;
    const item = keepSelection(el('button', {
      class: 'menu-item',
      type: 'button',
      role: 'menuitem',
      disabled: disabled ? '' : null,
    },
    el('span', { class: 'menu-icon', 'aria-hidden': 'true' }, iconDef ? icon(iconDef, 15) : null),
    el('span', { class: 'menu-label', text: label }),
    hint ? el('span', { class: 'menu-sample', text: hint }) : null,
    more ? icon(ChevronRight, 14) : null));
    if (more) item.setAttribute('aria-haspopup', 'true');
    item.addEventListener('click', () => {
      if (more) {
        more();
        return;
      }
      run();
      closePopover();
    });
    list.append(item);
  }
  return list;
}

function subMenu(title, entries) {
  const back = () => openTableMenu(contextPoint.x, contextPoint.y);
  showContextContent(el('div', {}, panelHeader(title, back), contextMenu(entries)), title);
}

// Right-click keeps to everyday actions; everything else is on the Table tab.
function openTableMenu(x, y) {
  contextPoint = { x, y };
  const chain = () => editor.chain().focus();
  const back = () => openTableMenu(x, y);
  const hasText = !editor.state.selection.empty;
  showContextContent(contextMenu([
    { label: 'Cut', iconDef: Scissors, hint: 'Ctrl+X', disabled: !hasText, run: () => desk.doc.clipboard('cut') },
    { label: 'Copy', iconDef: Copy, hint: 'Ctrl+C', disabled: !hasText, run: () => desk.doc.clipboard('copy') },
    { label: 'Paste', iconDef: ClipboardPaste, hint: 'Ctrl+V', run: () => desk.doc.clipboard('paste') },
    '-',
    { label: 'Insert', iconDef: BetweenHorizontalEnd, more: () => subMenu('Insert', [
      { label: 'Row above', iconDef: BetweenHorizontalStart, run: () => chain().addRowBefore().run() },
      { label: 'Row below', iconDef: BetweenHorizontalEnd, run: () => chain().addRowAfter().run() },
      { label: 'Column left', iconDef: BetweenVerticalStart, run: () => chain().addColumnBefore().run() },
      { label: 'Column right', iconDef: BetweenVerticalEnd, run: () => chain().addColumnAfter().run() },
    ]) },
    { label: 'Delete', iconDef: Trash2, more: () => subMenu('Delete', [
      { label: 'Row', iconDef: Trash2, run: () => chain().deleteRow().run() },
      { label: 'Column', iconDef: Trash2, run: () => chain().deleteColumn().run() },
      { label: 'Table', iconDef: Trash2, run: () => chain().deleteTable().run() },
    ]) },
    editor.can().mergeCells() ? { label: 'Merge cells', iconDef: TableCellsMerge, run: () => chain().mergeCells().run() } : null,
    { label: 'Cell shading', iconDef: PaintBucket, more: () => showContextContent(shadingPanel(back), 'Cell shading') },
    '-',
    { label: 'More table options', iconDef: TableIcon, run: () => { showTab('table'); editor.commands.focus(); } },
  ]), 'Table menu');
}

editor.view.dom.addEventListener('contextmenu', (event) => {
  const cell = event.target.closest?.('td, th');
  if (!cell || !editor.view.dom.contains(cell)) return;
  event.preventDefault();
  // Keep a block of selected cells; otherwise put the cursor where the click landed.
  if (!cell.classList.contains('selectedCell')) {
    const hit = editor.view.posAtCoords({ left: event.clientX, top: event.clientY });
    const { from, to } = editor.state.selection;
    if (hit && (hit.pos < from || hit.pos > to)) editor.chain().focus().setTextSelection(hit.pos).run();
  }
  openTableMenu(event.clientX, event.clientY);
});

// ---------------------------------------------------------------------------
// Find and replace panel
// ---------------------------------------------------------------------------

const findPanel = el('section', { class: 'find-panel', role: 'search', 'aria-label': 'Find and replace', hidden: true });
const findInput = el('input', { type: 'text', placeholder: 'Find in document', 'aria-label': 'Find', spellcheck: 'false' });
const replaceInput = el('input', { type: 'text', placeholder: 'Replace with', 'aria-label': 'Replace with', spellcheck: 'false' });
const matchCase = el('input', { type: 'checkbox', 'aria-label': 'Match case' });
const findCount = el('span', { class: 'find-count', 'aria-live': 'polite' });
const iconButton = (label, def, run) => {
  const button = el('button', { class: 'tool', type: 'button', title: label, 'aria-label': label }, icon(def, 16));
  button.addEventListener('click', run);
  return button;
};
const replaceRow = el(
  'div',
  { class: 'find-row' },
  replaceInput,
  el('button', { class: 'btn', type: 'button', text: 'Replace', onclick: () => replaceOne() }),
  el('button', { class: 'btn', type: 'button', text: 'Replace all', onclick: () => replaceEvery() }),
);
findPanel.append(
  el(
    'div',
    { class: 'find-row' },
    findInput,
    findCount,
    iconButton('Previous match (Shift+Enter)', ChevronUp, () => step(-1)),
    iconButton('Next match (Enter)', ChevronDown, () => step(1)),
    iconButton('Close (Esc)', X, () => closeFind()),
  ),
  replaceRow,
  el('label', { class: 'find-option' }, matchCase, el('span', { text: 'Match case' })),
);
document.body.append(findPanel);

function updateFindCount() {
  const { results, current } = findState(editor);
  if (!findInput.value) findCount.textContent = '';
  else if (!results.length) findCount.textContent = 'No results';
  else findCount.textContent = current >= 0 ? `${current + 1} of ${results.length}` : `${results.length} found`;
  findCount.classList.toggle('none', Boolean(findInput.value) && !results.length);
}

function runSearch() {
  editor.commands.setSearch(findInput.value, matchCase.checked);
  updateFindCount();
}

function step(direction) {
  if (direction > 0) editor.commands.findNext();
  else editor.commands.findPrevious();
  updateFindCount();
}

function replaceOne() {
  if (findState(editor).current < 0) {
    step(1);
    return;
  }
  editor.commands.replaceCurrent(replaceInput.value);
  editor.commands.findNext();
  updateFindCount();
}

function replaceEvery() {
  const count = findState(editor).results.length;
  if (!count) return;
  editor.commands.replaceAll(replaceInput.value);
  updateFindCount();
  toast(count === 1 ? 'Replaced 1 match.' : `Replaced ${count} matches.`);
}

function openFind(withReplace) {
  const toolbarBox = document.getElementById('toolbar').getBoundingClientRect();
  findPanel.style.top = `${toolbarBox.bottom + 10}px`;
  findPanel.hidden = false;
  replaceRow.hidden = !withReplace;
  const { from, to, empty } = editor.state.selection;
  const selected = empty ? '' : editor.state.doc.textBetween(from, to, ' ');
  if (selected && !selected.includes('\n') && selected.length < 100) findInput.value = selected;
  findInput.focus();
  findInput.select();
  runSearch();
}

function closeFind() {
  findPanel.hidden = true;
  editor.commands.clearSearch();
  editor.commands.focus();
}

findInput.addEventListener('input', runSearch);
matchCase.addEventListener('change', runSearch);
findPanel.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.preventDefault();
    closeFind();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    if (event.target === replaceInput) replaceOne();
    else step(event.shiftKey ? -1 : 1);
  }
});
editor.on('update', () => !findPanel.hidden && updateFindCount());

// ---------------------------------------------------------------------------
// Tabs
// ---------------------------------------------------------------------------

const TABS = {
  file: () => [
    el(
      'div',
      { class: 'group file-actions' },
      tool({ label: 'New document', iconDef: FilePlus, text: 'New', shortcut: 'Ctrl+N', run: () => desk.suite.newDocument('inkwell') }),
      tool({ label: 'Open document', iconDef: FolderOpen, text: 'Open…', shortcut: 'Ctrl+O', run: () => desk.suite.openDialog() }),
      tool({ label: 'Save', iconDef: Save, text: 'Save', shortcut: 'Ctrl+S', run: () => save() }),
      tool({ label: 'Save as', iconDef: SaveAll, text: 'Save as…', shortcut: 'Ctrl+Shift+S', run: () => save({ saveAs: true }) }),
    ),
    divider(),
    group(
      tool({ label: 'Print', iconDef: Printer, text: 'Print…', shortcut: 'Ctrl+P', run: () => print() }),
      tool({ label: 'Export as PDF', iconDef: FileDown, text: 'Export PDF…', run: () => exportPdf() }),
    ),
    divider(),
    group(tool({ label: 'Back to DeskSuite start', iconDef: House, text: 'Start', run: () => desk.suite.showLauncher() })),
  ],

  home: () => [
    group(
      tool({ label: 'Undo', iconDef: Undo2, shortcut: 'Ctrl+Z', run: () => editor.chain().focus().undo().run(), enabled: () => editor.can().undo() }),
      tool({ label: 'Redo', iconDef: Redo2, shortcut: 'Ctrl+Y', run: () => editor.chain().focus().redo().run(), enabled: () => editor.can().redo() }),
    ),
    divider(),
    group(
      tool({ label: 'Cut', iconDef: Scissors, shortcut: 'Ctrl+X', run: () => desk.doc.clipboard('cut'), enabled: () => !editor.state.selection.empty }),
      tool({ label: 'Copy', iconDef: Copy, shortcut: 'Ctrl+C', run: () => desk.doc.clipboard('copy'), enabled: () => !editor.state.selection.empty }),
      tool({ label: 'Paste', iconDef: ClipboardPaste, shortcut: 'Ctrl+V', run: () => desk.doc.clipboard('paste') }),
      formatPainterTool(),
    ),
    divider(),
    group(
      select({
        label: 'Paragraph style',
        className: 'style',
        options: [['p', 'Normal text'], ['h1', 'Heading 1'], ['h2', 'Heading 2'], ['h3', 'Heading 3'], ['quote', 'Quote']],
        onChange: setStyle,
        current: currentStyle,
      }),
      select({
        label: 'Font',
        className: 'font',
        options: FONTS.map((font) => [font, font]),
        onChange: (font) => editor.chain().focus().setFontFamily(font === DEFAULT_FONT ? null : font).run(),
        current: currentFont,
      }),
      select({
        label: 'Font size',
        className: 'size',
        options: SIZES.map((size) => [String(size), String(size)]),
        onChange: (size) => {
          if (Number(size) === DEFAULT_SIZE) editor.chain().focus().unsetFontSize().run();
          else editor.chain().focus().setFontSize(`${size}pt`).run();
        },
        current: currentSize,
      }),
    ),
    divider(),
    group(
      tool({ label: 'Bold', iconDef: Bold, shortcut: 'Ctrl+B', run: () => editor.chain().focus().toggleBold().run(), active: () => editor.isActive('bold') }),
      tool({ label: 'Italic', iconDef: Italic, shortcut: 'Ctrl+I', run: () => editor.chain().focus().toggleItalic().run(), active: () => editor.isActive('italic') }),
      tool({ label: 'Underline', iconDef: Underline, shortcut: 'Ctrl+U', run: () => editor.chain().focus().toggleUnderline().run(), active: () => editor.isActive('underline') }),
      tool({ label: 'Strikethrough', iconDef: Strikethrough, shortcut: 'Ctrl+Shift+X', run: () => editor.chain().focus().toggleStrike().run(), active: () => editor.isActive('strike') }),
      tool({ label: 'Subscript', iconDef: SubscriptIcon, shortcut: 'Ctrl+,', run: () => editor.chain().focus().toggleSubscript().run(), active: () => editor.isActive('subscript') }),
      tool({ label: 'Superscript', iconDef: SuperscriptIcon, shortcut: 'Ctrl+.', run: () => editor.chain().focus().toggleSuperscript().run(), active: () => editor.isActive('superscript') }),
      colourTool({
        label: 'Text colour',
        iconDef: Baseline,
        title: 'Text colour',
        colours: TEXT_COLOURS,
        getColour: () => editor.getAttributes('textStyle').color,
        apply: (colour) => editor.chain().focus().setColor(colour).run(),
        reset: () => editor.chain().focus().unsetColor().run(),
        resetLabel: 'Automatic',
        fallback: '#e8e9ed',
      }),
      colourTool({
        label: 'Highlight',
        iconDef: Highlighter,
        title: 'Highlight colour',
        colours: HIGHLIGHTS,
        getColour: () => editor.getAttributes('highlight').color,
        apply: (colour) => editor.chain().focus().setHighlight({ color: colour }).run(),
        reset: () => editor.chain().focus().unsetHighlight().run(),
        resetLabel: 'No highlight',
        fallback: 'transparent',
      }),
      tool({ label: 'Change case', iconDef: CaseSensitive, run: (button) => openCaseMenu(button) }),
      tool({ label: 'Cycle case: Sentence, lower, UPPER, Capitalized, tOGGLE', iconDef: ALargeSmall, shortcut: 'Shift+F3', run: runCaseCycle }),
      tool({ label: 'Clear formatting', iconDef: RemoveFormatting, run: () => editor.chain().focus().unsetAllMarks().clearNodes().run() }),
    ),
    divider(),
    group(
      tool({ label: 'Bulleted list', iconDef: List, shortcut: 'Ctrl+Shift+8', run: () => editor.chain().focus().toggleBulletList().run(), active: () => editor.isActive('bulletList') }),
      tool({ label: 'Numbered list', iconDef: ListOrdered, shortcut: 'Ctrl+Shift+7', run: () => editor.chain().focus().toggleOrderedList().run(), active: () => editor.isActive('orderedList') }),
      tool({ label: 'Checklist', iconDef: ListChecks, run: () => editor.chain().focus().toggleTaskList().run(), active: () => editor.isActive('taskList') }),
      tool({ label: 'Decrease indent', iconDef: IndentDecrease, shortcut: 'Ctrl+Shift+M', run: () => outdent(), enabled: () => canOutdent() }),
      tool({ label: 'Increase indent', iconDef: IndentIncrease, shortcut: 'Ctrl+M', run: () => indent(), enabled: () => canIndent() }),
    ),
    divider(),
    group(
      tool({ label: 'Align left', iconDef: AlignLeft, shortcut: 'Ctrl+Shift+L', run: () => editor.chain().focus().setTextAlign('left').run(), active: () => editor.isActive({ textAlign: 'left' }) || !['center', 'right', 'justify'].some((a) => editor.isActive({ textAlign: a })) }),
      tool({ label: 'Centre', iconDef: AlignCenter, shortcut: 'Ctrl+Shift+E', run: () => editor.chain().focus().setTextAlign('center').run(), active: () => editor.isActive({ textAlign: 'center' }) }),
      tool({ label: 'Align right', iconDef: AlignRight, shortcut: 'Ctrl+Shift+R', run: () => editor.chain().focus().setTextAlign('right').run(), active: () => editor.isActive({ textAlign: 'right' }) }),
      tool({ label: 'Justify', iconDef: AlignJustify, shortcut: 'Ctrl+Shift+J', run: () => editor.chain().focus().setTextAlign('justify').run(), active: () => editor.isActive({ textAlign: 'justify' }) }),
      select({
        label: 'Line spacing',
        className: 'size',
        options: LINE_SPACINGS,
        onChange: (value) => {
          if (value === '1.45') editor.chain().focus().unsetLineHeight().run();
          else editor.chain().focus().setLineHeight(value).run();
        },
        current: currentLineHeight,
      }),
    ),
    divider(),
    group(
      tool({ label: 'Find', iconDef: Search, shortcut: 'Ctrl+F', run: () => openFind(false) }),
      tool({ label: 'Replace', iconDef: Replace, shortcut: 'Ctrl+H', run: () => openFind(true) }),
    ),
  ],

  insert: () => [
    group(
      tool({ label: 'Table', iconDef: TableIcon, text: 'Table', run: (button) => openTablePicker(button) }),
      tool({ label: 'Picture', iconDef: ImagePlus, text: 'Picture…', run: () => insertPicture() }),
      tool({ label: 'Link', iconDef: Link, text: 'Link', shortcut: 'Ctrl+K', run: (button) => openLinkEditor(button), active: () => editor.isActive('link') }),
    ),
    divider(),
    group(
      tool({ label: 'Quote', iconDef: Quote, text: 'Quote', run: () => editor.chain().focus().toggleBlockquote().run(), active: () => editor.isActive('blockquote') }),
      tool({ label: 'Horizontal line', iconDef: Minus, text: 'Line', run: () => editor.chain().focus().setHorizontalRule().run() }),
      tool({ label: 'Page break', iconDef: SeparatorHorizontal, text: 'Page break', shortcut: 'Ctrl+Enter', run: () => editor.chain().focus().setPageBreak().run() }),
    ),
    divider(),
    group(
      tool({ label: 'Checklist', iconDef: ListChecks, text: 'Checklist', run: () => editor.chain().focus().toggleTaskList().run(), active: () => editor.isActive('taskList') }),
      tool({ label: 'Date and time', iconDef: CalendarClock, text: 'Date & time', run: (button) => openDateMenu(button) }),
      tool({ label: 'Symbol', iconDef: Omega, text: 'Symbol', run: (button) => openSymbolPicker(button) }),
    ),
  ],

  layout: () => [
    group(
      tool({ label: 'A4 page (210 × 297 mm)', iconDef: RectangleVertical, text: 'A4', run: () => setPage({ size: 'A4' }), active: () => state.page.size === 'A4' }),
      tool({ label: 'Letter page (8.5 × 11 in)', iconDef: RectangleVertical, text: 'Letter', run: () => setPage({ size: 'Letter' }), active: () => state.page.size === 'Letter' }),
    ),
    divider(),
    group(
      tool({ label: 'Portrait', iconDef: RectangleVertical, text: 'Portrait', run: () => setPage({ orientation: 'portrait' }), active: () => state.page.orientation === 'portrait' }),
      tool({ label: 'Landscape', iconDef: RectangleHorizontal, text: 'Landscape', run: () => setPage({ orientation: 'landscape' }), active: () => state.page.orientation === 'landscape' }),
    ),
    divider(),
    group(
      ...Object.entries(MARGIN_PRESETS).map(([name, preset]) =>
        tool({
          label: `${preset.label} margins (${(preset.left / 10).toFixed(2)} cm at the sides)`,
          iconDef: Scaling,
          text: preset.label,
          run: () => setPage({ margins: { top: preset.top, right: preset.right, bottom: preset.bottom, left: preset.left } }),
          active: () => marginPreset(state.page.margins) === name,
        }),
      ),
      el('span', { class: 'hint', text: 'Or drag the edges on the ruler' }),
    ),
  ],

  view: () => [
    group(
      tool({ label: 'Zoom out', iconDef: ZoomOut, shortcut: 'Ctrl+-', run: () => setZoom(state.zoom - 10) }),
      tool({ label: 'Zoom in', iconDef: ZoomIn, shortcut: 'Ctrl+=', run: () => setZoom(state.zoom + 10) }),
      tool({ label: 'Actual size', text: '100%', shortcut: 'Ctrl+0', run: () => setZoom(100), active: () => state.zoom === 100 }),
      tool({ label: 'Fit page width', text: 'Page width', run: () => fitWidth() }),
    ),
    divider(),
    group(
      tool({ label: 'Show ruler', iconDef: Ruler, text: 'Ruler', run: () => setRuler(!state.ruler), active: () => state.ruler }),
      tool({ label: 'Find and replace', iconDef: Search, text: 'Find', shortcut: 'Ctrl+F', run: () => openFind(false) }),
    ),
  ],

  table: () => [
    group(
      tool({ label: 'Insert row above', iconDef: BetweenHorizontalStart, text: 'Row above', run: () => editor.chain().focus().addRowBefore().run() }),
      tool({ label: 'Insert row below', iconDef: BetweenHorizontalEnd, text: 'Row below', run: () => editor.chain().focus().addRowAfter().run() }),
      tool({ label: 'Insert column left', iconDef: BetweenVerticalStart, text: 'Column left', run: () => editor.chain().focus().addColumnBefore().run() }),
      tool({ label: 'Insert column right', iconDef: BetweenVerticalEnd, text: 'Column right', run: () => editor.chain().focus().addColumnAfter().run() }),
    ),
    divider(),
    group(
      tool({ label: 'Merge cells', iconDef: TableCellsMerge, text: 'Merge', run: () => editor.chain().focus().mergeCells().run(), enabled: () => editor.can().mergeCells() }),
      tool({ label: 'Split cell', iconDef: TableCellsSplit, text: 'Split', run: () => editor.chain().focus().splitCell().run(), enabled: () => editor.can().splitCell() }),
    ),
    divider(),
    group(
      tool({ label: 'Header row', iconDef: PanelTop, text: 'Header row', run: () => editor.chain().focus().toggleHeaderRow().run() }),
      tool({ label: 'Header column', iconDef: PanelLeft, text: 'Header column', run: () => editor.chain().focus().toggleHeaderColumn().run() }),
      shadingTool(),
    ),
    divider(),
    group(
      select({
        label: 'Apply borders to',
        className: 'border-scope',
        options: [['table', 'Borders: whole table'], ['cells', 'Borders: selected cells']],
        onChange: (value) => {
          borderScope = value;
        },
        current: () => borderScope,
      }),
      borderColourTool(),
      select({
        label: 'Border width',
        className: 'border-width',
        options: BORDER_WIDTHS.map(([value, text]) => [String(value), value === 0 ? 'No border' : `${text} line`]),
        onChange: (value) => editor.chain().focus().setCellStyle({ borderWidth: Number(value) }, borderScope).run(),
        current: () => String(currentCellStyle(editor).borderWidth ?? 0.75),
      }),
      tool({ label: 'Reset borders', iconDef: RotateCcw, text: 'Reset', run: () => editor.chain().focus().setCellStyle({ borderColor: null, borderWidth: null }, borderScope).run() }),
    ),
    divider(),
    group(
      tool({ label: 'Delete row', iconDef: Trash2, text: 'Delete row', run: () => editor.chain().focus().deleteRow().run() }),
      tool({ label: 'Delete column', iconDef: Trash2, text: 'Delete column', run: () => editor.chain().focus().deleteColumn().run() }),
      tool({ label: 'Delete table', iconDef: Trash2, text: 'Delete table', run: () => editor.chain().focus().deleteTable().run() }),
    ),
  ],
};

let activeTab = 'home';

function showTab(name) {
  activeTab = name;
  for (const tab of document.querySelectorAll('.tab')) {
    tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
  }
  updaters.length = 0;
  for (const host of toolbarHosts()) host.replaceChildren(...TABS[name]());
  refreshToolbar();
}

// Draw the current tab into toolbars that appear later (design preview copies).
new MutationObserver((records) => {
  const added = records.some((record) =>
    [...record.addedNodes].some((node) => node.nodeType === 1 && (node.matches('.toolbar') || node.querySelector('.toolbar'))),
  );
  if (added) showTab(activeTab);
}).observe(document.body, { childList: true, subtree: true });

// One listener for all tabs, so tab bars added later (design preview copies) work too.
document.addEventListener('mousedown', (event) => {
  if (event.target.closest('.tab')) event.preventDefault();
});
document.addEventListener('click', (event) => {
  const tab = event.target.closest('.tab[data-tab]');
  if (tab) showTab(tab.dataset.tab);
});

function refreshToolbar() {
  for (const update of updaters) update();
  // The Table tab only appears while the cursor is in a table.
  const inTable = editor.isActive('table');
  for (const tab of document.querySelectorAll('.tab[data-tab="table"]')) tab.hidden = !inTable;
  if (!inTable && activeTab === 'table') showTab('home');
}

// ---------------------------------------------------------------------------
// Page setup and zoom
// ---------------------------------------------------------------------------

// Apply page size, orientation and margins to the sheet, the rulers and printing.
function applyPage() {
  const { w, h } = sheetSize(state.page);
  const m = state.page.margins;
  const root = document.documentElement.style;
  root.setProperty('--page-w', `${w}mm`);
  root.setProperty('--page-h', `${h}mm`);
  root.setProperty('--mt', `${m.top}mm`);
  root.setProperty('--mr', `${m.right}mm`);
  root.setProperty('--mb', `${m.bottom}mm`);
  root.setProperty('--ml', `${m.left}mm`);
  document.getElementById('page-setup').textContent =
    `@page { size: ${state.page.size === 'Letter' ? 'letter' : 'A4'} ${state.page.orientation}; margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm; }`;
  document.getElementById('page-info').textContent = describePage(state.page);
  rulers?.render();
}

function setPage(change) {
  state.page = normalisePage({ ...state.page, ...change });
  applyPage();
  markChanged();
  refreshToolbar();
}

const rulers = createRulers({
  horizontal: document.getElementById('ruler-h'),
  vertical: document.getElementById('ruler-v'),
  getPage: () => state.page,
  // While dragging, move the margins without counting it as an edit yet.
  onPreview: (margins) => {
    state.page = normalisePage({ ...state.page, margins });
    applyPage();
  },
  onCommit: (margins) => setPage({ margins }),
});

function setRuler(show) {
  state.ruler = show;
  localStorage.setItem('inkwell.ruler', show ? 'on' : 'off');
  document.getElementById('zoom-frame').classList.toggle('no-ruler', !show);
  refreshToolbar();
}

const zoomRange = document.getElementById('zoom-range');
const zoomLabel = document.getElementById('zoom-label');

function setZoom(value) {
  state.zoom = Math.max(50, Math.min(200, Math.round(value)));
  document.documentElement.style.setProperty('--zoom', String(state.zoom / 100));
  zoomRange.value = String(state.zoom);
  zoomLabel.textContent = `${state.zoom}%`;
  refreshToolbar();
}

function fitWidth() {
  const deskWidth = document.getElementById('desk').clientWidth - 48;
  const pageWidth = document.getElementById('page').offsetWidth;
  setZoom(Math.floor((deskWidth / pageWidth) * 100));
}

zoomRange.addEventListener('input', () => setZoom(Number(zoomRange.value)));
document.getElementById('zoom-out').append(icon(ZoomOut, 14));
document.getElementById('zoom-in').append(icon(ZoomIn, 14));
document.getElementById('zoom-out').addEventListener('click', () => setZoom(state.zoom - 10));
document.getElementById('zoom-in').addEventListener('click', () => setZoom(state.zoom + 10));
zoomLabel.addEventListener('click', () => setZoom(100));

document.getElementById('desk').addEventListener(
  'wheel',
  (event) => {
    if (!event.ctrlKey) return;
    event.preventDefault();
    setZoom(state.zoom + (event.deltaY < 0 ? 10 : -10));
  },
  { passive: false },
);

// ---------------------------------------------------------------------------
// Saving, autosave and status
// ---------------------------------------------------------------------------

const saveStateEl = document.getElementById('save-state');
const autosaveToggle = document.getElementById('autosave-toggle');
let autosaveTimer = 0;

function setSaveState(text, kind = '') {
  saveStateEl.textContent = text;
  saveStateEl.className = kind;
}

function publishState() {
  document.getElementById('doc-title').textContent = state.title;
  document.getElementById('doc-dirty').hidden = !state.dirty;
  document.title = `${state.title} - Inkwell`;
  desk.doc.setState({ dirty: state.dirty, title: state.title });
}

function markChanged() {
  if (!state.dirty) {
    state.dirty = true;
    publishState();
  }
  setSaveState(state.filePath ? (state.autosave ? 'Saving soon…' : 'Unsaved changes') : 'Not saved yet');
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(runAutosave, 1500);
}

async function runAutosave() {
  const toFile = Boolean(state.filePath) && state.autosave;
  const result = await desk.doc.autosave(editor.getHTML(), state.page, state.title, toFile);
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

async function save({ saveAs = false } = {}) {
  clearTimeout(autosaveTimer);
  setSaveState('Saving…', 'saving');
  const result = await desk.doc.save(editor.getHTML(), state.page, saveAs);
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
  state.dirty = false;
  publishState();
  updateAutosaveToggle();
  setSaveState(`Saved at ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`);
  return true;
}

function updateAutosaveToggle() {
  const label = autosaveToggle.closest('label');
  label.classList.toggle('off-for-untitled', !state.filePath);
  label.title = state.filePath
    ? 'Write changes to the file automatically after you pause'
    : 'AutoSave starts once you save this document. Until then Inkwell keeps a draft.';
}

autosaveToggle.addEventListener('change', () => {
  state.autosave = autosaveToggle.checked;
  if (state.autosave && state.dirty && state.filePath) runAutosave();
  else if (!state.autosave && state.dirty) setSaveState('Unsaved changes');
});

async function print() {
  const result = await desk.doc.print();
  if (!result.ok && result.reason && result.reason !== 'cancelled') toast(`Couldn't print: ${result.reason}`, { error: true });
}

async function exportPdf() {
  const result = await desk.doc.exportPdf(state.page);
  if (result.ok) toast('PDF exported.');
  else if (result.error) toast(result.error, { error: true });
}

desk.doc.onSaveAndClose(async () => {
  if (await save()) desk.doc.closeNow();
});

// ---------------------------------------------------------------------------
// Counts and editor events
// ---------------------------------------------------------------------------

function updateCounts() {
  const words = editor.storage.characterCount.words();
  const characters = editor.storage.characterCount.characters();
  document.getElementById('word-count').textContent = `${words.toLocaleString()} ${words === 1 ? 'word' : 'words'}`;
  document.getElementById('char-count').textContent = `${characters.toLocaleString()} characters`;
}

let loading = true;
editor.on('update', () => {
  updateCounts();
  if (!loading) markChanged();
});
editor.on('selectionUpdate', refreshToolbar);
editor.on('transaction', refreshToolbar);

// ---------------------------------------------------------------------------
// Keyboard shortcuts that belong to the window rather than the text
// ---------------------------------------------------------------------------

document.addEventListener('keydown', (event) => {
  if (event.key === 'F3' && event.shiftKey && !event.ctrlKey && !event.altKey) {
    event.preventDefault();
    runCaseCycle();
    return;
  }
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  const handlers = {
    s: () => save({ saveAs: event.shiftKey }),
    o: () => desk.suite.openDialog(),
    n: () => desk.suite.newDocument('inkwell'),
    p: () => print(),
    f: () => openFind(false),
    h: () => openFind(true),
    k: () => {
      showTab('insert');
      const linkButton = toolbar.querySelector('[aria-label="Link"]');
      openLinkEditor(linkButton);
    },
    '=': () => setZoom(state.zoom + 10),
    '+': () => setZoom(state.zoom + 10),
    '-': () => setZoom(state.zoom - 10),
    0: () => setZoom(100),
  };
  if (key === 'x' && event.shiftKey) {
    event.preventDefault();
    editor.chain().focus().toggleStrike().run();
    return;
  }
  const handler = handlers[key];
  if (handler) {
    event.preventDefault();
    handler();
  }
});

// ---------------------------------------------------------------------------
// Start up
// ---------------------------------------------------------------------------

document.getElementById('btn-home').append(icon(Feather, 18));
document.getElementById('btn-home').addEventListener('click', () => desk.suite.showLauncher());

async function start() {
  const doc = await desk.doc.init();
  state.title = doc.title;
  state.filePath = doc.filePath;
  state.page = normalisePage(doc.page);
  setRuler(state.ruler);
  editor.commands.setContent(doc.html || '', { emitUpdate: false });
  editor.commands.focus('start');
  applyPage();
  updateCounts();
  publishState();
  updateAutosaveToggle();
  showTab('home');
  if (doc.error) {
    setSaveState('Could not open', 'error');
    toast(doc.error, { error: true, ms: 5000 });
  } else if (doc.recovered) {
    state.dirty = true;
    publishState();
    setSaveState('Recovered draft · not saved to a file yet');
    toast('Recovered your unsaved draft.');
  } else {
    setSaveState(state.filePath ? 'Saved' : 'Not saved yet');
  }
  loading = false;
}

start();
