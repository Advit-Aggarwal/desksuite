# DeskSuite

A local office suite for your desktop. It runs offline, keeps your files on your own disk, and is built only from free, open-source parts.

| App | For | Status |
|---|---|---|
| **Inkwell** | Documents | Available (0.3.0) |
| **GridBook** | Spreadsheets | Available (0.3.0) |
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

- Make a new document or workbook, or open one. Open picks the right app from the file type.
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

### File format (Inkwell)

Inkwell saves plain `.html` files, so any browser can open them. Page size, orientation and margins (in mm) are stored in a `<meta name="inkwell-page">` tag. Files from 0.1 open as before. `.docx` import and export are planned for a later version.

## GridBook

**The sheet**
- 10,000 rows and 260 columns (A to IZ) per sheet; only the cells on screen are drawn, so big sheets scroll smoothly
- Type to fill a cell; numbers, percentages (`12%`), money (`₹1,250`) and dates (`2026-12-19`) are recognised
- Formula bar with a name box (type `B4` or `A1:C9` to go there) and an fx button for the function list
- Click cells while typing a formula to add their addresses; **F4** switches between `A1`, `$A$1`, `A$1` and `$A1`
- Function names are suggested as you type, and the expected arguments are shown inside the brackets
- Drag the fill handle to copy formulas or continue a series: numbers, dates, Mon/Tue…, January/February…, Item 1/Item 2…
- Drag column and row edges to resize; double-click an edge to fit
- Several sheets: add, rename (double-click), duplicate, move, delete; formulas in other sheets follow renames
- The status bar shows the sum, average and count of the selection

**Formulas:** about 70 functions, including SUM, AVERAGE, MIN, MAX, COUNT, COUNTA, ROUND, IF, IFS, IFERROR, AND, OR,
SUMIF, COUNTIF, AVERAGEIF, SUMPRODUCT, VLOOKUP, HLOOKUP, XLOOKUP, INDEX, MATCH, CONCAT, TEXTJOIN, LEFT, RIGHT, MID,
UPPER, LOWER, PROPER, TRIM, SUBSTITUTE, TEXT, VALUE, TODAY, NOW, DATE, YEAR, MONTH, DAY. References can point to
other sheets (`'Sheet 2'!A1`), whole columns (`A:A`) and rows. Errors show as `#DIV/0!`, `#REF!`, `#NAME?` and so on,
and a formula that refers to itself shows `#CYCLE!`. GridBook's formula engine is written for DeskSuite.

**Home tab:** undo and redo; cut, copy and paste; font and size; bold, italic, underline, strikethrough; text colour
and fill colour; borders; alignment and wrap text; number formats (number, currency, percentage, dates, time,
scientific, text) and decimal places; AutoSum (sum, average, count, max, min); sort; clear

**Insert tab:** rows and columns, a new sheet, functions, today's date and the time

**Formulas tab:** insert function, AutoSum and friends, show formulas instead of results, recalculate (F9)

**Data tab:** sort A to Z or Z to A by the current column (headings and a totals row stay in place), fill down,
fill right, remove duplicate rows

**Layout tab:** A4 or Letter, portrait or landscape, print gridlines. **View tab:** zoom, gridlines, formula bar

**Right-click** a cell, a row number or a column letter for the everyday actions.

**Files:** GridBook saves `.gridbook` workbooks (JSON: every sheet, formula and format). It also opens CSV files and
can save or export the current sheet as CSV (values only, as other spreadsheet apps do). Print and Export PDF print
the used part of the current sheet. AutoSave and drafts work as in Inkwell.

### GridBook shortcuts

| Keys | Action |
|---|---|
| Arrows, Tab, Enter | Move (Shift goes back) |
| Shift + arrows | Extend the selection |
| Ctrl + arrows | Jump to the edge of the data |
| Ctrl+Home / Ctrl+End | First cell / last used cell |
| F2 | Edit the cell |
| Delete | Clear the selection |
| Alt+Enter | New line inside a cell |
| Alt+= | AutoSum |
| F4 | Toggle `$` in the reference you are typing |
| Ctrl+D / Ctrl+R | Fill down / fill right |
| Ctrl+; | Today's date |
| Ctrl+` | Show formulas |
| Ctrl+Space / Shift+Space | Select the column / row |
| Ctrl+PageUp / PageDown | Previous / next sheet |
| F9 | Recalculate |

## Roadmap

| Version | Planned |
|---|---|
| 0.2 | Inkwell: rulers and custom margins, landscape, tables, find and replace, checklists, indent, change case, sub/superscript, symbols, date, spell-check suggestions, table shading and borders, format painter (done) |
| 0.2.x | Inkwell: open and save `.docx`, headers and footers, page numbers |
| 0.3 | GridBook: grid, formulas, formatting, multiple sheets, CSV (done) |
| 0.3.x | GridBook: freeze panes, merge cells, find and replace, filters, charts, conditional formatting |
| 0.4 | SlideStage: slides, text boxes, shapes, pictures, presenting |
| Later | `.xlsx` and `.pptx`, charts, styles, comments, templates |

## How it's built

```
src/
  main/       Electron main process: windows, files, recent list, drafts, print and PDF
    main.js
    preload.js   the only bridge to the pages (window.desk)
    store.js     recent files and drafts, kept in the app's data folder
  shared/     dark theme, Figtree font, the shared ribbon (ribbon.css, ribbon.js), helpers
  launcher/   start screen
  inkwell/    document editor
  gridbook/   spreadsheets: formula.js (formula engine), workbook.js (sheets, values, undo, files), grid.js (the sheet on screen)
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
