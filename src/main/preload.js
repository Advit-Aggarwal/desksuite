'use strict';

// The only bridge between the pages and the main process. Pages never see Node.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desk', {
  platform: process.platform,
  suite: {
    list: () => ipcRenderer.invoke('suite:list'),
    newDocument: (kind) => ipcRenderer.invoke('suite:new', kind),
    openDialog: () => ipcRenderer.invoke('suite:open-dialog'),
    openPath: (filePath) => ipcRenderer.invoke('suite:open-path', filePath),
    openDraft: (draftId) => ipcRenderer.invoke('suite:open-draft', draftId),
    discardDraft: (draftId) => ipcRenderer.invoke('suite:discard-draft', draftId),
    showLauncher: () => ipcRenderer.invoke('suite:show-launcher'),
  },
  doc: {
    init: () => ipcRenderer.invoke('doc:init'),
    setState: (state) => ipcRenderer.send('doc:state', state),
    save: (html, page, saveAs = false) => ipcRenderer.invoke('doc:save', { html, page, saveAs }),
    autosave: (html, page, title, toFile) => ipcRenderer.invoke('doc:autosave', { html, page, title, toFile }),
    // GridBook: the workbook as JSON, plus CSV of the current sheet for .csv files.
    saveWorkbook: (content, csv, { saveAs = false, as = null } = {}) => ipcRenderer.invoke('doc:save', { content, csv, saveAs, as }),
    autosaveWorkbook: (content, csv, title, toFile) => ipcRenderer.invoke('doc:autosave', { content, csv, title, toFile }),
    closeNow: () => ipcRenderer.invoke('doc:close-now'),
    print: () => ipcRenderer.invoke('doc:print'),
    exportPdf: (page) => ipcRenderer.invoke('doc:export-pdf', { page }),
    pickImage: () => ipcRenderer.invoke('doc:pick-image'),
    clipboard: (action) => ipcRenderer.invoke('doc:clipboard', action),
    onSaveAndClose: (callback) => {
      ipcRenderer.on('doc:save-and-close', () => callback());
    },
  },
});
