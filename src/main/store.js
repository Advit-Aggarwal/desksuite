'use strict';

// Recent files and unsaved drafts, kept as small JSON files in the app's data folder.
const { app } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_RECENT = 12;

function dataDir() {
  return path.join(app.getPath('userData'), 'desksuite');
}

function recentFile() {
  return path.join(dataDir(), 'recent.json');
}

function draftsDir() {
  return path.join(dataDir(), 'drafts');
}

async function readJson(file, fallback) {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJson(file, value) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  // Write to a temporary file first so a crash never leaves half a file behind.
  const temp = `${file}.${process.pid}.tmp`;
  await fs.writeFile(temp, JSON.stringify(value, null, 2), 'utf8');
  await fs.rename(temp, file);
}

async function exists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function listRecent() {
  const entries = await readJson(recentFile(), []);
  const checked = await Promise.all(
    entries.map(async (entry) => ({ ...entry, exists: await exists(entry.path) })),
  );
  return checked;
}

async function addRecent(filePath, kind) {
  const entries = await readJson(recentFile(), []);
  const next = [
    { path: filePath, name: path.basename(filePath), kind, openedAt: Date.now() },
    ...entries.filter((entry) => entry.path.toLowerCase() !== filePath.toLowerCase()),
  ].slice(0, MAX_RECENT);
  await writeJson(recentFile(), next);
}

async function removeRecent(filePath) {
  const entries = await readJson(recentFile(), []);
  await writeJson(recentFile(), entries.filter((entry) => entry.path !== filePath));
}

function newDraftId() {
  return crypto.randomUUID();
}

function isDraftId(id) {
  return typeof id === 'string' && /^[0-9a-f-]{36}$/i.test(id);
}

function draftPath(id) {
  if (!isDraftId(id)) throw new Error('Invalid draft id');
  return path.join(draftsDir(), `${id}.json`);
}

async function saveDraft(id, kind, title, html, page) {
  await writeJson(draftPath(id), { id, kind, title, html, page, savedAt: Date.now() });
}

async function readDraft(id) {
  return readJson(draftPath(id), null);
}

async function deleteDraft(id) {
  if (!isDraftId(id)) return;
  await fs.rm(draftPath(id), { force: true });
}

async function listDrafts() {
  let names = [];
  try {
    names = await fs.readdir(draftsDir());
  } catch {
    return [];
  }
  const drafts = await Promise.all(
    names
      .filter((name) => name.endsWith('.json'))
      .map((name) => readJson(path.join(draftsDir(), name), null)),
  );
  return drafts
    .filter(Boolean)
    .map(({ id, kind, title, savedAt }) => ({ id, kind, title, savedAt }))
    .sort((a, b) => b.savedAt - a.savedAt);
}

module.exports = {
  listRecent,
  addRecent,
  removeRecent,
  newDraftId,
  saveDraft,
  readDraft,
  deleteDraft,
  listDrafts,
};
