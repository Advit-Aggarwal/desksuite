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

const DAY = 24 * 60 * 60 * 1000;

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
    newDocument: async () => {
      window.location.href = '../inkwell/index.html';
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
    init: async () => ({ title: 'Field trip plan', filePath: null, html: SAMPLE_DOC, page: { size: 'A4', margins: 'normal' } }),
    setState: () => {},
    save: async () => ({ ...previewOnly('Saving'), canceled: true }),
    autosave: async () => ({ ok: true, target: 'none' }),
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
