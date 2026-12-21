// The connection to the desktop app. Inside Electron this is the preload bridge.
// In a plain browser (the design preview) it is a stand-in with sample content,
// so every page can be opened and styled without the desktop app.
import { toast } from './ui.js';

// Check for the real bridge: an element with id="desk" also shows up as window.desk.
const electronDesk = window.desk && typeof window.desk.suite === 'object' ? window.desk : null;
const inBrowser = !electronDesk;

const SAMPLE_DOC = `
<h1>Field trip plan</h1>
<p>We leave on <strong>Friday morning</strong> and return on Sunday evening. Everyone should bring
<span style="color: #2457b8">warm clothes</span>, a water bottle and a <mark data-color="#fff3a3" style="background-color: #fff3a3">printed copy</mark> of this plan.</p>
<h2>Packing list</h2>
<ul><li><p>Walking boots</p></li><li><p>Rain jacket</p></li><li><p>Notebook and pencil</p></li></ul>
<h2>Schedule</h2>
<ol><li><p>Friday: travel and check in</p></li><li><p>Saturday: guided walk to the lake</p></li><li><p>Sunday: museum visit, then home</p></li></ol>
<blockquote><p>Keep your phone charged and stay with your group.</p></blockquote>
<p style="text-align: center">See you at the bus stop at 7:30.</p>
`;

// A small budget for the GridBook preview.
const SAMPLE_WORKBOOK = JSON.stringify({
  format: 'gridbook',
  version: 1,
  active: 0,
  sheets: [{
    name: 'Trip budget',
    cols: { A: 150, B: 96, C: 96, D: 110 },
    cells: {
      A1: { v: 'Item', s: { bold: true, fill: '#dde7f7' } }, B1: { v: 'Cost', s: { bold: true, fill: '#dde7f7', align: 'right' } },
      C1: { v: 'People', s: { bold: true, fill: '#dde7f7', align: 'right' } }, D1: { v: 'Total', s: { bold: true, fill: '#dde7f7', align: 'right' } },
      A2: { v: 'Bus tickets' }, B2: { v: '450', s: { numFmt: 'currency' } }, C2: { v: '12' }, D2: { v: '=B2*C2', s: { numFmt: 'currency' } },
      A3: { v: 'Lake walk guide' }, B3: { v: '1200', s: { numFmt: 'currency' } }, C3: { v: '1' }, D3: { v: '=B3*C3', s: { numFmt: 'currency' } },
      A4: { v: 'Museum entry' }, B4: { v: '150', s: { numFmt: 'currency' } }, C4: { v: '12' }, D4: { v: '=B4*C4', s: { numFmt: 'currency' } },
      A5: { v: 'Lunch' }, B5: { v: '220', s: { numFmt: 'currency' } }, C5: { v: '12' }, D5: { v: '=B5*C5', s: { numFmt: 'currency' } },
      A7: { v: 'Total', s: { bold: true } }, D7: { v: '=SUM(D2:D5)', s: { bold: true, numFmt: 'currency' } },
      A8: { v: 'Per person', s: { italic: true } }, D8: { v: '=D7/C2', s: { italic: true, numFmt: 'currency' } },
    },
  }],
});

const DAY = 24 * 60 * 60 * 1000;
const onGridBook = () => window.location.pathname.includes('/gridbook/');

function previewOnly(action) {
  toast(`${action} works in the desktop app. This is the browser preview.`);
  return { ok: false };
}

const browserDesk = {
  platform: 'browser',
  suite: {
    list: async () => ({
      recent: [
        { path: 'C:\\Users\\you\\Documents\\Field trip plan.html', name: 'Field trip plan.html', kind: 'inkwell', openedAt: Date.now() - 20 * 60 * 1000, exists: true },
        { path: 'C:\\Users\\you\\Documents\\College\\Lab report.html', name: 'Lab report.html', kind: 'inkwell', openedAt: Date.now() - DAY, exists: true },
        { path: 'C:\\Users\\you\\Desktop\\Old notes.html', name: 'Old notes.html', kind: 'inkwell', openedAt: Date.now() - 9 * DAY, exists: false },
      ],
      drafts: [{ id: 'sample-draft', kind: 'inkwell', title: 'Untitled', savedAt: Date.now() - 3 * 60 * 1000 }],
    }),
    newDocument: async (kind = 'inkwell') => {
      window.location.href = `../${kind === 'gridbook' ? 'gridbook' : 'inkwell'}/index.html`;
      return { ok: true };
    },
    openDialog: async () => previewOnly('Opening files'),
    openPath: async () => {
      window.location.href = '../inkwell/index.html';
      return { ok: true };
    },
    openDraft: async () => {
      window.location.href = '../inkwell/index.html';
      return { ok: true };
    },
    discardDraft: async () => ({ ok: true }),
    showLauncher: async () => {
      window.location.href = '../launcher/index.html';
      return { ok: true };
    },
  },
  doc: {
    init: async () =>
      onGridBook()
        ? { title: 'Trip budget', filePath: null, format: 'gridbook', content: SAMPLE_WORKBOOK }
        : { title: 'Field trip plan', filePath: null, html: SAMPLE_DOC, page: { size: 'A4', margins: 'normal' } },
    setState: () => {},
    save: async () => ({ ...previewOnly('Saving'), canceled: true }),
    autosave: async () => ({ ok: true, target: 'none' }),
    saveWorkbook: async () => ({ ...previewOnly('Saving'), canceled: true }),
    autosaveWorkbook: async () => ({ ok: true, target: 'none' }),
    closeNow: async () => ({ ok: true }),
    print: async () => {
      window.print();
      return { ok: true };
    },
    exportPdf: async () => ({ ...previewOnly('PDF export'), canceled: true }),
    pickImage: async () => previewOnly('Inserting pictures'),
    clipboard: async (action) => {
      if (action === 'cut' || action === 'copy') return { ok: document.execCommand(action) };
      toast('The browser preview cannot paste from the menu. Press Ctrl+V.');
      return { ok: false };
    },
    onSaveAndClose: () => {},
  },
};

export const desk = electronDesk ?? browserDesk;
export const isBrowserPreview = inBrowser;
