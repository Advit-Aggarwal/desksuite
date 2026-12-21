import { FileText, Feather, Sheet, Presentation, LayoutGrid, FileClock, Trash2, FileSpreadsheet } from 'lucide';
import { icon, toast, timeAgo, el } from '../shared/ui.js';
import { desk } from '../shared/bridge.js';

// The suite's apps. A later version switches `ready` on for SlideStage.
const APPS = [
  { id: 'inkwell', name: 'Inkwell', kind: 'Documents', icon: Feather, ready: true, tile: 'oklch(0.74 0.13 285)', ink: 'oklch(0.22 0.05 285)' },
  { id: 'gridbook', name: 'GridBook', kind: 'Spreadsheets', icon: Sheet, ready: true, tile: 'oklch(0.74 0.13 155)', ink: 'oklch(0.22 0.05 155)' },
  { id: 'slidestage', name: 'SlideStage', kind: 'Presentations · soon', icon: Presentation, ready: false },
];

document.getElementById('suite-mark').append(icon(LayoutGrid, 18));

const appList = document.getElementById('app-list');
for (const app of APPS) {
  const button = el(
    'button',
    { class: 'app', type: 'button', disabled: !app.ready, 'aria-current': app.ready ? 'true' : 'false' },
    el('span', { class: 'app-icon' }, icon(app.icon, 18)),
    el('span', { class: 'app-name', text: app.name }),
    el('span', { class: 'app-kind', text: app.kind }),
  );
  if (app.tile) {
    button.style.setProperty('--tile', app.tile);
    button.style.setProperty('--tile-ink', app.ink);
  }
  if (app.ready) button.addEventListener('click', () => newDocument(app.id));
  appList.append(el('li', {}, button));
}

async function newDocument(kind = 'inkwell') {
  const result = await desk.suite.newDocument(kind);
  if (!result.ok && result.reason) toast(result.reason, { error: true });
}

document.getElementById('btn-new').addEventListener('click', () => newDocument('inkwell'));
document.getElementById('btn-new-book').addEventListener('click', () => newDocument('gridbook'));
document.getElementById('btn-open').addEventListener('click', () => desk.suite.openDialog());

function folderOf(filePath) {
  const parts = filePath.split(/[\\/]/);
  parts.pop();
  return parts.join('\\');
}

function recentRow(entry) {
  const row = el(
    'li',
    {
      class: `file-row ${entry.exists ? 'openable' : 'missing'}`,
      tabindex: entry.exists ? '0' : null,
      title: entry.exists ? `Open ${entry.path}` : `${entry.path} was moved or deleted`,
    },
    el('span', { class: `file-icon ${entry.kind || 'inkwell'}` }, icon(entry.kind === 'gridbook' ? FileSpreadsheet : FileText, 18)),
    el(
      'span',
      { class: 'file-main' },
      el('span', { class: 'file-name', text: entry.name }),
      el('span', { class: 'file-where', text: entry.exists ? folderOf(entry.path) : 'Moved or deleted' }),
    ),
    el('span', { class: 'file-side', text: timeAgo(entry.openedAt) }),
  );
  const open = async () => {
    const result = await desk.suite.openPath(entry.path);
    if (!result.ok && result.reason) {
      toast(result.reason, { error: true });
      render();
    }
  };
  if (entry.exists) {
    row.addEventListener('click', open);
    row.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') open();
    });
  }
  return row;
}

function draftRow(draft) {
  const discard = el(
    'button',
    { class: 'btn quiet', type: 'button', 'aria-label': `Discard draft ${draft.title}`, title: 'Discard draft' },
    icon(Trash2, 15),
  );
  const openButton = el('button', { class: 'btn', type: 'button', text: 'Open' });
  const row = el(
    'li',
    { class: 'file-row' },
    el('span', { class: `file-icon ${draft.kind || 'inkwell'}` }, icon(draft.kind === 'gridbook' ? FileSpreadsheet : FileClock, 18)),
    el(
      'span',
      { class: 'file-main' },
      el('span', { class: 'file-name', text: draft.title || 'Untitled' }),
      el('span', { class: 'file-where', text: `Kept ${timeAgo(draft.savedAt).toLowerCase()}` }),
    ),
    el('span', { class: 'file-side' }, openButton, discard),
  );
  openButton.addEventListener('click', async () => {
    const result = await desk.suite.openDraft(draft.id);
    if (!result.ok && result.reason) toast(result.reason, { error: true });
  });
  discard.addEventListener('click', async () => {
    await desk.suite.discardDraft(draft.id);
    toast('Draft discarded.');
    render();
  });
  return row;
}

async function render() {
  const { recent, drafts } = await desk.suite.list();

  const draftList = document.getElementById('draft-list');
  draftList.replaceChildren(...drafts.map(draftRow));
  document.getElementById('drafts-section').hidden = drafts.length === 0;

  const recentList = document.getElementById('recent-list');
  recentList.replaceChildren(...recent.map(recentRow));
  document.getElementById('recent-empty').hidden = recent.length > 0;
}

document.addEventListener('keydown', (event) => {
  if (!(event.ctrlKey || event.metaKey)) return;
  const key = event.key.toLowerCase();
  if (key === 'n') {
    event.preventDefault();
    newDocument('inkwell');
  } else if (key === 'o') {
    event.preventDefault();
    desk.suite.openDialog();
  }
});

window.addEventListener('focus', render);
render();
