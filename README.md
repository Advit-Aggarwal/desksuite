# DeskSuite

A local office suite for your desktop. It runs offline, keeps your files on your own disk, and is built only from free, open-source parts.

| App | For | Status |
|---|---|---|
| **Inkwell** | Documents | Available (0.1.0) |
| **GridBook** | Spreadsheets | Planned |
| **SlideStage** | Presentations | Planned |

DeskSuite is an independent project. It is not affiliated with, and doesn't copy the design of, any commercial office suite.

## Run it

You need Node.js 24 or newer.

```bash
npm install
npm start
```

`npm start` builds the pages into `app/` and opens the DeskSuite start screen. If npm refuses Electron's install script, the included `.npmrc` already allows it.

## The start screen

- Make a new document, or open one.
- **Recent** lists the files you've opened or saved. Files that were moved or deleted are marked, and removed when you click them.
- **Unsaved drafts** lists documents you never saved, if any were left open. Open a draft to keep working on it, or discard it.

## Inkwell

**Home tab**
- Undo and redo
- Paragraph styles: normal text, three heading levels, quote
- Font (any of 18 fonts that come with Windows) and size (8–72 pt)
- Bold, italic, underline, strikethrough
- Text colour and highlight colour
- Clear formatting
- Bulleted and numbered lists, with list levels
- Alignment: left, centre, right, justify
- Line spacing

**Insert tab:** pictures (embedded in the file), links, quotes, horizontal lines, page breaks

**Layout tab:** page size (A4 or Letter) and margins (normal, narrow or wide). These are saved with the document.

**View tab:** zoom from 50% to 200%, fit to page width, and Ctrl + mouse wheel. Faint lines on the page show where each printed page ends.

**File tab**
- New, Open, Save and Save as
- Print
- Export as PDF
- Back to the start screen

**Saving**
- **AutoSave** writes a saved document back to its file a moment after you stop typing. Switch it off in the title bar.
- A document you haven't saved yet is kept as a draft, so it survives a crash.
- Closing with unsaved changes asks whether to save them.

**Also:** a live word and character count, and spell check (Windows' own).

### Shortcuts

| Keys | Action |
|---|---|
| Ctrl+N / Ctrl+O | New / Open |
| Ctrl+S / Ctrl+Shift+S | Save / Save as |
| Ctrl+P | Print |
| Ctrl+B / I / U | Bold / Italic / Underline |
| Ctrl+Shift+X | Strikethrough |
| Ctrl+K | Link |
| Ctrl+Shift+8 / Ctrl+Shift+7 | Bulleted / numbered list |
| Ctrl+Shift+L / E / R / J | Align left / centre / right / justify |
| Ctrl+Enter | Page break |
| Ctrl+= / Ctrl+- / Ctrl+0 | Zoom in / out / reset |
| Ctrl+click a link | Open it in your browser |

### File format

Inkwell saves plain `.html` files, so any browser can open them. Page size and margins are stored in a `<meta name="inkwell-page">` tag. `.docx` import and export are planned for a later version.

## Roadmap

| Version | Planned |
|---|---|
| 0.2 | Inkwell: open and save `.docx`, tables, spell-check suggestions, headers and footers |
| 0.3 | GridBook: grid, formulas, formatting, multiple sheets, CSV |
| 0.4 | SlideStage: slides, text boxes, shapes, pictures, presenting |
| Later | `.xlsx` and `.pptx`, charts, styles, comments, templates |

## How it's built

```
src/
  main/       Electron main process: windows, files, recent list, drafts, print and PDF
    main.js
    preload.js   the only bridge to the pages (window.desk)
    store.js     recent files and drafts, kept in the app's data folder
  shared/     dark theme, Figtree font, shared helpers
  launcher/   start screen
  inkwell/    document editor
scripts/build.mjs   bundles each page into app/ with esbuild
```

**Security**
- Every window runs with `contextIsolation`, `sandbox` and no Node access.
- Pages can only load their own scripts.
- Pages can't open other pages. Links open in your browser, and only `http`, `https` and `mailto` links are allowed.

## Built with (all free and open source)

| Part | License |
|---|---|
| [Electron](https://www.electronjs.org/) | MIT |
| [TipTap](https://tiptap.dev/) and ProseMirror, the editor engine | MIT |
| [Lucide](https://lucide.dev/) icons | ISC |
| [esbuild](https://esbuild.github.io/) | MIT |
| [Figtree](https://github.com/erikdkennedy/figtree), the interface font | SIL Open Font License 1.1 (see `src/shared/fonts/OFL.txt`) |

## License

MIT. See [LICENSE](LICENSE). The Figtree font keeps its own license, the SIL Open Font License.
