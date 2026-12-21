'use strict';

const { app, BrowserWindow, Menu, dialog, ipcMain, nativeTheme, shell } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const store = require('./store');

const APP_DIR = path.join(__dirname, '..', '..', 'app');
const MAX_FILE_BYTES = 50 * 1024 * 1024;
// The apps and their files. GridBook also opens and saves CSV (values of one sheet).
const KINDS = {
  inkwell: {
    name: 'Inkwell',
    noun: 'document',
    filters: [{ name: 'Inkwell document', extensions: ['html', 'htm'] }],
    extensions: ['html', 'htm'],
    size: { width: 1180, height: 820 },
  },
  gridbook: {
    name: 'GridBook',
    noun: 'workbook',
    filters: [
      { name: 'GridBook workbook', extensions: ['gridbook'] },
      { name: 'CSV, values of the current sheet', extensions: ['csv'] },
    ],
    extensions: ['gridbook', 'csv'],
    size: { width: 1280, height: 840 },
  },
};
const OPEN_FILTERS = [
  { name: 'DeskSuite files', extensions: ['html', 'htm', 'gridbook', 'csv'] },
  { name: 'Inkwell documents', extensions: ['html', 'htm'] },
  { name: 'GridBook workbooks and CSV', extensions: ['gridbook', 'csv'] },
];

const extOf = (filePath) => path.extname(filePath).slice(1).toLowerCase();
const kindOfPath = (filePath) => (KINDS.gridbook.extensions.includes(extOf(filePath)) ? 'gridbook' : 'inkwell');

// Colours the native window buttons share with the dark title bar.
const CHROME = { background: '#17181c', symbols: '#c9cbd3', height: 40 };

// One record per open document window, keyed by its webContents id.
const documents = new Map();
let launcher = null;

nativeTheme.themeSource = 'dark';

function baseWindowOptions() {
  return {
    backgroundColor: CHROME.background,
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: CHROME.background, symbolColor: CHROME.symbols, height: CHROME.height },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  };
}

// Keep every window on its own page: links in documents open in the system browser.
function lockNavigation(win) {
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (url !== win.webContents.getURL()) {
      event.preventDefault();
      openExternalSafely(url);
    }
  });
}

function openExternalSafely(url) {
  try {
    const { protocol } = new URL(url);
    if (['http:', 'https:', 'mailto:'].includes(protocol)) shell.openExternal(url);
  } catch {
    // Not a URL: ignore.
  }
}

// Right-click menu for documents: spelling suggestions first, then the clipboard.
function addEditingMenu(win) {
  win.webContents.on('context-menu', (_event, params) => {
    const items = [];
    if (params.misspelledWord) {
      const suggestions = params.dictionarySuggestions.slice(0, 6);
      if (suggestions.length === 0) items.push({ label: 'No spelling suggestions', enabled: false });
      for (const suggestion of suggestions) {
        items.push({ label: suggestion, click: () => win.webContents.replaceMisspelling(suggestion) });
      }
      items.push(
        { label: 'Add to dictionary', click: () => win.webContents.session.addWordToSpellCheckerDictionary(params.misspelledWord) },
        { type: 'separator' },
      );
    }
    const { canCut, canCopy, canPaste, canSelectAll } = params.editFlags;
    items.push(
      { label: 'Cut', role: 'cut', enabled: canCut },
      { label: 'Copy', role: 'copy', enabled: canCopy },
      { label: 'Paste', role: 'paste', enabled: canPaste },
      { label: 'Paste as plain text', role: 'pasteAndMatchStyle', enabled: canPaste },
      { type: 'separator' },
      { label: 'Select all', role: 'selectAll', enabled: canSelectAll },
    );
    Menu.buildFromTemplate(items).popup({ window: win });
  });
}

function openLauncher() {
  if (launcher && !launcher.isDestroyed()) {
    launcher.focus();
    return launcher;
  }
  launcher = new BrowserWindow({
    ...baseWindowOptions(),
    width: 980,
    height: 660,
    minWidth: 720,
    minHeight: 480,
    title: 'DeskSuite',
  });
  lockNavigation(launcher);
  launcher.loadFile(path.join(APP_DIR, 'launcher', 'index.html'));
  launcher.once('ready-to-show', () => launcher.show());
  launcher.on('closed', () => {
    launcher = null;
  });
  return launcher;
}

// ---- Document files ----

const PAGE_SIZES = ['A4', 'Letter'];
const MARGIN_PRESETS = {
  normal: [25.4, 25.4, 25.4, 25.4],
  narrow: [12.7, 12.7, 12.7, 12.7],
  wide: [25.4, 50.8, 25.4, 50.8],
};

function clampMargin(value) {
  const number = Number(value);
  if (!Number.isFinite(number)) return 25.4;
  return Math.round(Math.min(80, Math.max(0, number)) * 10) / 10;
}

// Page setup travels inside the file, e.g.
// <meta name="inkwell-page" content="A4 portrait 25.4 25.4 25.4 25.4"> (margins in mm: top right bottom left).
// Files from 0.1 used "A4 normal"; those still open.
function cleanPage(page) {
  const size = PAGE_SIZES.includes(page?.size) ? page.size : 'A4';
  const orientation = page?.orientation === 'landscape' ? 'landscape' : 'portrait';
  let margins = page?.margins;
  if (typeof margins === 'string') margins = MARGIN_PRESETS[margins];
  if (Array.isArray(margins)) margins = { top: margins[0], right: margins[1], bottom: margins[2], left: margins[3] };
  if (!margins || typeof margins !== 'object') margins = { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4 };
  return {
    size,
    orientation,
    margins: {
      top: clampMargin(margins.top),
      right: clampMargin(margins.right),
      bottom: clampMargin(margins.bottom),
      left: clampMargin(margins.left),
    },
  };
}

function pageOf(fileText) {
  const match = /<meta\s+name="inkwell-page"\s+content="([^"]*)"/i.exec(fileText);
  if (!match) return cleanPage(null);
  const parts = match[1].trim().split(/\s+/);
  if (parts.length === 2) return cleanPage({ size: parts[0], margins: parts[1] });
  const [size, orientation, ...margins] = parts;
  return cleanPage({ size, orientation, margins: margins.map(Number) });
}

function wrapAsPage(title, bodyHtml, page) {
  const safeTitle = String(title).replace(/[<>&"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const { size, orientation, margins } = cleanPage(page);
  const marginText = [margins.top, margins.right, margins.bottom, margins.left].join(' ');
  return [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<meta name="generator" content="Inkwell (DeskSuite)">',
    `<meta name="inkwell-page" content="${size} ${orientation} ${marginText}">`,
    `<title>${safeTitle}</title>`,
    '</head>',
    '<body>',
    bodyHtml,
    '</body>',
    '</html>',
    '',
  ].join('\n');
}

function bodyOf(fileText) {
  const match = /<body[^>]*>([\s\S]*?)<\/body>/i.exec(fileText);
  return match ? match[1].trim() : fileText;
}

async function readDocument(filePath) {
  const stats = await fs.stat(filePath);
  if (stats.size > MAX_FILE_BYTES) throw new Error('This file is larger than 50 MB.');
  const text = await fs.readFile(filePath, 'utf8');
  return { html: bodyOf(text), page: pageOf(text) };
}

function titleFromPath(filePath) {
  return path.basename(filePath, path.extname(filePath));
}

async function readText(filePath) {
  const stats = await fs.stat(filePath);
  if (stats.size > MAX_FILE_BYTES) throw new Error('This file is larger than 50 MB.');
  return fs.readFile(filePath, 'utf8');
}

// What a document window writes to its file, by app and file type.
function fileContents(doc, filePath, payload) {
  if (doc.kind === 'gridbook') {
    return extOf(filePath) === 'csv' ? String(payload.csv ?? '') : String(payload.content ?? '');
  }
  return wrapAsPage(titleFromPath(filePath), String(payload.html ?? ''), payload.page);
}

// ---- Document windows ----

function findWindowForPath(filePath) {
  for (const [id, doc] of documents) {
    if (doc.filePath && doc.filePath.toLowerCase() === filePath.toLowerCase()) {
      return BrowserWindow.getAllWindows().find((w) => w.webContents.id === id);
    }
  }
  return null;
}

async function openDocumentWindow({ filePath = null, draftId = null, kind = null } = {}) {
  const docKind = kind || (filePath ? kindOfPath(filePath) : 'inkwell');
  const info = KINDS[docKind];
  if (filePath) {
    const existing = findWindowForPath(filePath);
    if (existing) {
      existing.focus();
      return existing;
    }
  }

  const win = new BrowserWindow({
    ...baseWindowOptions(),
    ...info.size,
    minWidth: 760,
    minHeight: 520,
    title: info.name,
  });
  const id = win.webContents.id;
  documents.set(id, {
    kind: docKind,
    filePath,
    draftId: draftId || (filePath ? null : store.newDraftId()),
    fromDraft: Boolean(draftId),
    dirty: false,
    closing: false,
  });
  if (filePath) await store.addRecent(filePath, docKind);

  lockNavigation(win);
  addEditingMenu(win);
  win.loadFile(path.join(APP_DIR, docKind, 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.on('close', (event) => onDocumentClose(win, event));
  win.on('closed', () => {
    documents.delete(id);
    if (BrowserWindow.getAllWindows().length === 0) app.quit();
  });
  if (launcher && !launcher.isDestroyed()) launcher.close();
  return win;
}

function onDocumentClose(win, event) {
  const doc = documents.get(win.webContents.id);
  if (!doc || doc.closing || !doc.dirty) return;
  event.preventDefault();
  const choice = dialog.showMessageBoxSync(win, {
    type: 'question',
    buttons: ['Save', "Don't save", 'Cancel'],
    defaultId: 0,
    cancelId: 2,
    title: KINDS[doc.kind].name,
    message: `Save changes to "${doc.title || 'Untitled'}" before closing?`,
    detail: doc.filePath ? doc.filePath : `This ${KINDS[doc.kind].noun} has not been saved yet.`,
  });
  if (choice === 0) {
    win.webContents.send('doc:save-and-close');
  } else if (choice === 1) {
    doc.closing = true;
    if (doc.draftId) store.deleteDraft(doc.draftId);
    win.close();
  }
}

function docFor(event) {
  const doc = documents.get(event.sender.id);
  if (!doc) throw new Error('No document for this window');
  return doc;
}

function windowFor(event) {
  return BrowserWindow.fromWebContents(event.sender);
}

// ---- Launcher requests ----

ipcMain.handle('suite:list', async () => ({
  recent: await store.listRecent(),
  drafts: await store.listDrafts(),
}));

ipcMain.handle('suite:new', async (_event, kind) => {
  if (!KINDS[kind]) return { ok: false, reason: 'This app is not available yet.' };
  await openDocumentWindow({ kind });
  return { ok: true };
});

ipcMain.handle('suite:open-dialog', async (event) => {
  const result = await dialog.showOpenDialog(windowFor(event), {
    title: 'Open',
    properties: ['openFile'],
    filters: OPEN_FILTERS,
  });
  if (result.canceled || result.filePaths.length === 0) return { ok: false };
  await openDocumentWindow({ filePath: result.filePaths[0] });
  return { ok: true };
});

ipcMain.handle('suite:open-path', async (_event, filePath) => {
  if (typeof filePath !== 'string') return { ok: false };
  try {
    await fs.access(filePath);
  } catch {
    await store.removeRecent(filePath);
    return { ok: false, reason: 'That file was moved or deleted. It has been removed from Recent.' };
  }
  await openDocumentWindow({ filePath });
  return { ok: true };
});

ipcMain.handle('suite:open-draft', async (_event, draftId) => {
  const draft = await store.readDraft(draftId);
  if (!draft) return { ok: false, reason: 'That draft is no longer available.' };
  await openDocumentWindow({ draftId, kind: KINDS[draft.kind] ? draft.kind : 'inkwell' });
  return { ok: true };
});

ipcMain.handle('suite:discard-draft', async (_event, draftId) => {
  await store.deleteDraft(draftId);
  return { ok: true };
});

ipcMain.handle('suite:show-launcher', () => {
  openLauncher();
  return { ok: true };
});

// ---- Document requests ----

ipcMain.handle('doc:init', async (event) => {
  const doc = docFor(event);
  if (doc.kind === 'gridbook') return initWorkbook(doc);
  if (doc.filePath) {
    try {
      const { html, page } = await readDocument(doc.filePath);
      return { title: titleFromPath(doc.filePath), filePath: doc.filePath, html, page };
    } catch (err) {
      return { title: titleFromPath(doc.filePath), filePath: doc.filePath, html: '', page: cleanPage(null), error: `Couldn't open this file: ${err.message}` };
    }
  }
  if (doc.fromDraft) {
    const draft = await store.readDraft(doc.draftId);
    if (draft) return { title: draft.title || 'Untitled', filePath: null, html: draft.html, page: cleanPage(draft.page), recovered: true };
  }
  return { title: 'Untitled', filePath: null, html: '', page: cleanPage(null) };
});

async function initWorkbook(doc) {
  if (doc.filePath) {
    const title = titleFromPath(doc.filePath);
    const format = extOf(doc.filePath) === 'csv' ? 'csv' : 'gridbook';
    try {
      return { title, filePath: doc.filePath, format, content: await readText(doc.filePath) };
    } catch (err) {
      return { title, filePath: doc.filePath, format, content: '', error: `Couldn't open this file: ${err.message}` };
    }
  }
  if (doc.fromDraft) {
    const draft = await store.readDraft(doc.draftId);
    if (draft) return { title: draft.title || 'Untitled', filePath: null, format: 'gridbook', content: draft.html, recovered: true };
  }
  return { title: 'Untitled', filePath: null, format: 'gridbook', content: '' };
}

ipcMain.on('doc:state', (event, state) => {
  const doc = documents.get(event.sender.id);
  if (!doc) return;
  doc.dirty = Boolean(state.dirty);
  doc.title = String(state.title || 'Untitled');
  const win = windowFor(event);
  if (win) win.setTitle(`${doc.dirty ? '• ' : ''}${doc.title} - ${KINDS[doc.kind].name}`);
});

ipcMain.handle('doc:save', async (event, payload) => {
  const { saveAs, as } = payload;
  const doc = docFor(event);
  const info = KINDS[doc.kind];
  let filePath = doc.filePath;
  if (!filePath || saveAs) {
    // "as" picks the file type to offer first, e.g. 'csv' for Export as CSV.
    const filters = as
      ? [...info.filters.filter((f) => f.extensions.includes(as)), ...info.filters.filter((f) => !f.extensions.includes(as))]
      : info.filters;
    const result = await dialog.showSaveDialog(windowFor(event), {
      title: saveAs ? 'Save As' : 'Save',
      defaultPath: `${doc.title && doc.title !== 'Untitled' ? doc.title : 'Untitled'}.${filters[0].extensions[0]}`,
      filters,
    });
    if (result.canceled || !result.filePath) return { ok: false, canceled: true };
    filePath = result.filePath;
    if (!info.extensions.includes(extOf(filePath))) filePath = `${filePath}.${info.extensions[0]}`;
  }
  try {
    await fs.writeFile(filePath, fileContents(doc, filePath, payload), 'utf8');
  } catch (err) {
    return { ok: false, error: `Couldn't save: ${err.message}` };
  }
  if (doc.draftId) await store.deleteDraft(doc.draftId);
  doc.draftId = null;
  doc.fromDraft = false;
  doc.filePath = filePath;
  await store.addRecent(filePath, doc.kind);
  return { ok: true, filePath, title: titleFromPath(filePath), format: extOf(filePath) };
});

// Autosave: a saved document is written back to its own file; an untitled one
// is kept as a draft that the launcher offers to reopen.
ipcMain.handle('doc:autosave', async (event, payload) => {
  const { html, page, title, toFile, content } = payload;
  const doc = docFor(event);
  try {
    if (doc.filePath) {
      if (!toFile) return { ok: true, target: 'none' };
      await fs.writeFile(doc.filePath, fileContents(doc, doc.filePath, payload), 'utf8');
      return { ok: true, target: 'file' };
    }
    if (doc.kind === 'gridbook') {
      await store.saveDraft(doc.draftId, 'gridbook', title || 'Untitled', String(content ?? ''), null);
      return { ok: true, target: 'draft' };
    }
    await store.saveDraft(doc.draftId, 'inkwell', title || 'Untitled', String(html ?? ''), cleanPage(page));
    return { ok: true, target: 'draft' };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('doc:close-now', (event) => {
  const doc = docFor(event);
  doc.closing = true;
  windowFor(event).close();
  return { ok: true };
});

// Cut, copy and paste for the in-page menus (the page itself may not read the clipboard).
const CLIPBOARD_ACTIONS = new Set(['cut', 'copy', 'paste', 'pasteAndMatchStyle']);
ipcMain.handle('doc:clipboard', (event, action) => {
  if (!CLIPBOARD_ACTIONS.has(action)) return { ok: false };
  event.sender[action]();
  return { ok: true };
});

ipcMain.handle('doc:print', (event) => {
  return new Promise((resolve) => {
    event.sender.print({ printBackground: true }, (success, failureReason) => {
      resolve({ ok: success, reason: success ? null : failureReason });
    });
  });
});

ipcMain.handle('doc:export-pdf', async (event, { page }) => {
  const { size, orientation } = cleanPage(page);
  const doc = docFor(event);
  const result = await dialog.showSaveDialog(windowFor(event), {
    title: 'Export as PDF',
    defaultPath: `${doc.title || 'Untitled'}.pdf`,
    filters: [{ name: 'PDF', extensions: ['pdf'] }],
  });
  if (result.canceled || !result.filePath) return { ok: false, canceled: true };
  try {
    const pdf = await event.sender.printToPDF({
      pageSize: size,
      landscape: orientation === 'landscape',
      printBackground: true,
      margins: { marginType: 'none' },
    });
    await fs.writeFile(result.filePath, pdf);
    return { ok: true, filePath: result.filePath };
  } catch (err) {
    return { ok: false, error: `Couldn't export: ${err.message}` };
  }
});

ipcMain.handle('doc:pick-image', async (event) => {
  const result = await dialog.showOpenDialog(windowFor(event), {
    title: 'Insert picture',
    properties: ['openFile'],
    filters: [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] }],
  });
  if (result.canceled || result.filePaths.length === 0) return { ok: false };
  const filePath = result.filePaths[0];
  const stats = await fs.stat(filePath);
  if (stats.size > 15 * 1024 * 1024) return { ok: false, error: 'Pictures larger than 15 MB are not supported.' };
  const ext = path.extname(filePath).slice(1).toLowerCase();
  const mime = ext === 'jpg' ? 'jpeg' : ext;
  const data = await fs.readFile(filePath);
  return { ok: true, src: `data:image/${mime};base64,${data.toString('base64')}`, name: path.basename(filePath) };
});

// ---- App lifecycle ----

// Only one copy runs; a second launch just brings the existing windows forward.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [first] = BrowserWindow.getAllWindows();
    if (first) {
      if (first.isMinimized()) first.restore();
      first.focus();
    } else {
      openLauncher();
    }
  });
  app.whenReady().then(openLauncher);
  app.on('window-all-closed', () => app.quit());
}
