# DeskSuite

A local office suite for your desktop. It runs offline, keeps your files on your own disk, and is built only from free, open-source parts.

| App | For | Status |
|---|---|---|
| **Inkwell** | Documents | Available (0.2.0) |
| **GridBook** | Spreadsheets | Planned |
| **SlideStage** | Presentations | Planned |

DeskSuite is an independent project. It is not affiliated with, and doesn't copy the design of, any commercial office suite.

## Design preview

`npm run dev` rebuilds the pages into `app/` as you edit. You can also open `app/inkwell/index.html` or `app/launcher/index.html` through any local web server. In a browser the pages use sample content, and actions that need the desktop app (saving, opening, PDF) say so.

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
- Cut, copy and paste
- Format painter: click to copy the look of the text at the cursor, then select text or click a word to paint it on. Double-click to keep painting until Esc. It paints only the text you pick; select a whole paragraph to copy its paragraph style (heading or normal text, alignment, indent) as well
- Paragraph styles: normal text, three heading levels, quote
- Font (any of 18 fonts that come with Windows) and size (8–72 pt)
- Bold, italic, underline, strikethrough, subscript, superscript
- Text colour and highlight colour
- Change case (sentence case, lowercase, UPPERCASE, Capitalise Each Word, tOGGLE cASE), from a menu, or one click at a time with the Cycle case button (Shift+F3)
- Clear formatting
- Bulleted, numbered and checklist lists, with list levels
- Paragraph indent (Ctrl+M / Ctrl+Shift+M)
- Find and Replace (Ctrl+F / Ctrl+H): every match is highlighted, with match case, Replace and Replace all
- Alignment: left, centre, right, justify
- Line spacing

**Insert tab:** tables (pick a size on a grid), pictures (embedded in the file), links, quotes, horizontal lines, page breaks, checklists, date and time, symbols

**Table tab** (shows up when the cursor is in a table): every table tool in one place.
- Add rows and columns, merge and split cells
- Header row and header column
- Cell shading
- Borders for the whole table or the selected cells: colour, and width from none to 6 pt
- Delete rows, columns or the table

Drag column borders to resize them. Right-click a cell for the everyday ones: cut, copy, paste, insert, delete, merge, shading, and a shortcut to the Table tab.

**Layout tab:** page size (A4 or Letter), portrait or landscape, and margins (normal, narrow or wide). Page setup is saved with the document.

**Rulers:** a horizontal and a vertical ruler in centimetres, counted from the margin. Drag the edge of the shaded margin to set any margin, or focus a margin edge and use the arrow keys (Shift for bigger steps). Hide the rulers from the View tab.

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

**Also:** a live word and character count, and spell check (Windows' own). Right-click a misspelt word for suggestions or to add it to the dictionary. Outside tables, the right-click menu also has cut, copy, paste, paste as plain text and select all.

### Shortcuts

| Keys | Action |
|---|---|
| Ctrl+N / Ctrl+O | New / Open |
| Ctrl+S / Ctrl+Shift+S | Save / Save as |
| Ctrl+P | Print |
| Ctrl+B / I / U | Bold / Italic / Underline |
| Ctrl+Shift+X | Strikethrough |
| Ctrl+K | Link |
| Ctrl+F / Ctrl+H | Find / Replace |
| Ctrl+, / Ctrl+. | Subscript / superscript |
| Shift+F3 | Cycle case |
| Ctrl+M / Ctrl+Shift+M | Indent / outdent |
| Ctrl+Shift+8 / Ctrl+Shift+7 | Bulleted / numbered list |
| Ctrl+Shift+L / E / R / J | Align left / centre / right / justify |
| Ctrl+Enter | Page break |
| Ctrl+= / Ctrl+- / Ctrl+0 | Zoom in / out / reset |
| Ctrl+click a link | Open it in your browser |

### File format

Inkwell saves plain `.html` files, so any browser can open them. Page size, orientation and margins (in mm) are stored in a `<meta name="inkwell-page">` tag. Files from 0.1 open as before. `.docx` import and export are planned for a later version.

## Roadmap

| Version | Planned |
|---|---|
| 0.2 | Inkwell: rulers and custom margins, landscape, tables, find and replace, checklists, indent, change case, sub/superscript, symbols, date, spell-check suggestions, table shading and borders, format painter (done) |
| 0.2.x | Inkwell: open and save `.docx`, headers and footers, page numbers |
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
