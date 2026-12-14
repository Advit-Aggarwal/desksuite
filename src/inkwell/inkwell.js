import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { TextStyle, Color, FontFamily, FontSize, LineHeight } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Highlight from '@tiptap/extension-highlight';
import Image from '@tiptap/extension-image';
import { CharacterCount, Placeholder } from '@tiptap/extensions';
import {
  Feather, Undo2, Redo2, Bold, Italic, Underline, Strikethrough, Baseline, Highlighter, RemoveFormatting,
  List, ListOrdered, IndentIncrease, IndentDecrease, AlignLeft, AlignCenter, AlignRight, AlignJustify,
  ImagePlus, Link, Minus, SeparatorHorizontal, Quote, ZoomIn, ZoomOut, Printer, FileDown, Save, FolderOpen,
  FilePlus, SaveAll, House, RectangleVertical, Scaling,
} from 'lucide';
import { icon, toast, el } from '../shared/ui.js';
import { PageBreak } from './page-break.js';

const desk = window.desk;

// ---------------------------------------------------------------------------
// Document state
// ---------------------------------------------------------------------------

const state = {
  title: 'Untitled',
  filePath: null,
  dirty: false,
  page: { size: 'A4', margins: 'normal' },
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

const PAGE_SIZES = {
  A4: { w: '210mm', h: '297mm', label: 'A4' },
  Letter: { w: '215.9mm', h: '279.4mm', label: 'Letter' },
};
const MARGINS = {
  normal: { y: '25.4mm', x: '25.4mm', label: 'Normal margins' },
  narrow: { y: '12.7mm', x: '12.7mm', label: 'Narrow margins' },
  wide: { y: '25.4mm', x: '50.8mm', label: 'Wide margins' },
};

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
  ],
  editorProps: {
    attributes: { spellcheck: 'true', 'aria-label': 'Document', role: 'textbox', 'aria-multiline': 'true' },
  },
  autofocus: 'start',
});

// ---------------------------------------------------------------------------
// Toolbar building blocks
// ---------------------------------------------------------------------------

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

function colourTool({ label, iconDef, colours, title, getColour, apply, reset, resetLabel, fallback }) {
  const button = tool({
    label,
    iconDef,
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
      tool({ label: 'Clear formatting', iconDef: RemoveFormatting, run: () => editor.chain().focus().unsetAllMarks().clearNodes().run() }),
    ),
    divider(),
    group(
      tool({ label: 'Bulleted list', iconDef: List, shortcut: 'Ctrl+Shift+8', run: () => editor.chain().focus().toggleBulletList().run(), active: () => editor.isActive('bulletList') }),
      tool({ label: 'Numbered list', iconDef: ListOrdered, shortcut: 'Ctrl+Shift+7', run: () => editor.chain().focus().toggleOrderedList().run(), active: () => editor.isActive('orderedList') }),
      tool({ label: 'Decrease list level', iconDef: IndentDecrease, shortcut: 'Shift+Tab', run: () => editor.chain().focus().liftListItem('listItem').run(), enabled: () => editor.can().liftListItem('listItem') }),
      tool({ label: 'Increase list level', iconDef: IndentIncrease, shortcut: 'Tab', run: () => editor.chain().focus().sinkListItem('listItem').run(), enabled: () => editor.can().sinkListItem('listItem') }),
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
  ],

  insert: () => [
    group(
      tool({ label: 'Picture', iconDef: ImagePlus, text: 'Picture…', run: () => insertPicture() }),
      tool({ label: 'Link', iconDef: Link, text: 'Link', shortcut: 'Ctrl+K', run: (button) => openLinkEditor(button), active: () => editor.isActive('link') }),
    ),
    divider(),
    group(
      tool({ label: 'Quote', iconDef: Quote, text: 'Quote', run: () => editor.chain().focus().toggleBlockquote().run(), active: () => editor.isActive('blockquote') }),
      tool({ label: 'Horizontal line', iconDef: Minus, text: 'Line', run: () => editor.chain().focus().setHorizontalRule().run() }),
      tool({ label: 'Page break', iconDef: SeparatorHorizontal, text: 'Page break', shortcut: 'Ctrl+Enter', run: () => editor.chain().focus().setPageBreak().run() }),
    ),
  ],

  layout: () => [
    group(
      tool({ label: 'A4 page (210 × 297 mm)', iconDef: RectangleVertical, text: 'A4', run: () => setPage({ size: 'A4' }), active: () => state.page.size === 'A4' }),
      tool({ label: 'Letter page (8.5 × 11 in)', iconDef: RectangleVertical, text: 'Letter', run: () => setPage({ size: 'Letter' }), active: () => state.page.size === 'Letter' }),
    ),
    divider(),
    group(
      tool({ label: 'Normal margins (2.54 cm)', iconDef: Scaling, text: 'Normal', run: () => setPage({ margins: 'normal' }), active: () => state.page.margins === 'normal' }),
      tool({ label: 'Narrow margins (1.27 cm)', iconDef: Scaling, text: 'Narrow', run: () => setPage({ margins: 'narrow' }), active: () => state.page.margins === 'narrow' }),
      tool({ label: 'Wide margins (5.08 cm at the sides)', iconDef: Scaling, text: 'Wide', run: () => setPage({ margins: 'wide' }), active: () => state.page.margins === 'wide' }),
    ),
  ],

  view: () => [
    group(
      tool({ label: 'Zoom out', iconDef: ZoomOut, shortcut: 'Ctrl+-', run: () => setZoom(state.zoom - 10) }),
      tool({ label: 'Zoom in', iconDef: ZoomIn, shortcut: 'Ctrl+=', run: () => setZoom(state.zoom + 10) }),
      tool({ label: 'Actual size', text: '100%', shortcut: 'Ctrl+0', run: () => setZoom(100), active: () => state.zoom === 100 }),
      tool({ label: 'Fit page width', text: 'Page width', run: () => fitWidth() }),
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
  toolbar.replaceChildren(...TABS[name]());
  refreshToolbar();
}

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('mousedown', (event) => event.preventDefault());
  tab.addEventListener('click', () => showTab(tab.dataset.tab));
}

function refreshToolbar() {
  for (const update of updaters) update();
}

// ---------------------------------------------------------------------------
// Page setup and zoom
// ---------------------------------------------------------------------------

function applyPage() {
  const size = PAGE_SIZES[state.page.size];
  const margins = MARGINS[state.page.margins];
  const root = document.documentElement.style;
  root.setProperty('--page-w', size.w);
  root.setProperty('--page-h', size.h);
  root.setProperty('--margin-y', margins.y);
  root.setProperty('--margin-x', margins.x);
  document.getElementById('page-setup').textContent =
    `@page { size: ${state.page.size === 'Letter' ? 'letter' : 'A4'}; margin: ${margins.y} ${margins.x}; }`;
  document.getElementById('page-info').textContent = `${size.label} · ${margins.label}`;
}

function setPage(change) {
  state.page = { ...state.page, ...change };
  applyPage();
  markChanged();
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
  const result = await desk.doc.exportPdf(state.page.size);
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
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  const handlers = {
    s: () => save({ saveAs: event.shiftKey }),
    o: () => desk.suite.openDialog(),
    n: () => desk.suite.newDocument('inkwell'),
    p: () => print(),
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
  state.page = doc.page || state.page;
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
