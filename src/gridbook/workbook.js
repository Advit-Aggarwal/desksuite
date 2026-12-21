// The workbook: sheets of cells, what each cell shows, undo, and file formats.
import {
  MAX_ROWS, MAX_COLS, cellName, parseCellName, colName, parse, evaluate, isError, ERR, FormulaError,
  RangeValue, FUNCTIONS, formatGeneral, serialToDate, dateToSerial, shiftFormula, adjustForStructure,
  renameSheetInFormula, dropSheetInFormula,
} from './formula.js';

export const DEFAULT_COL_WIDTH = 88;
export const DEFAULT_ROW_HEIGHT = 24;

const key = (r, c) => `${r},${c}`;
const unkey = (k) => k.split(',').map(Number);

export function newSheet(name) {
  return { name, cells: new Map(), cols: new Map(), rows: new Map() };
}

// ---------------------------------------------------------------------------
// Typed input -> stored input. Numbers, percentages, money and dates are
// recognised the way a spreadsheet user expects; a leading ' keeps text as is.
// ---------------------------------------------------------------------------

const CURRENCY_SIGNS = '$€£¥₹';

export function readInput(text) {
  const raw = String(text);
  if (raw === '') return { input: null };
  if (raw.startsWith("'")) return { input: raw };
  if (raw.startsWith('=') && raw.length > 1) return { input: raw };
  const trimmed = raw.trim();
  const plain = trimmed.replace(/,/g, '');
  if (/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i.test(plain)) return { input: String(Number(plain)) };
  const pct = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*%$/.exec(plain);
  if (pct) return { input: String(Number(pct[1]) / 100), numFmt: 'percent' };
  const money = new RegExp(`^([+-]?)[${CURRENCY_SIGNS}]\\s?(\\d+\\.?\\d*)$`).exec(plain);
  if (money) return { input: String(Number(`${money[1]}${money[2]}`)), numFmt: 'currency' };
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(trimmed);
  if (iso || dmy) {
    const usOrder = (navigator.language || '').toLowerCase() === 'en-us';
    const [y, m, d] = iso ? [iso[1], iso[2], iso[3]] : usOrder ? [dmy[3], dmy[1], dmy[2]] : [dmy[3], dmy[2], dmy[1]];
    const date = new Date(Number(y), Number(m) - 1, Number(d));
    if (date.getMonth() === Number(m) - 1) return { input: String(Math.floor(dateToSerial(date))), numFmt: 'date' };
  }
  if (/^(true|false)$/i.test(trimmed)) return { input: trimmed.toUpperCase() };
  return { input: raw };
}

// ---------------------------------------------------------------------------
// Number formats
// ---------------------------------------------------------------------------

const REGION_CURRENCY = { IN: 'INR', US: 'USD', GB: 'GBP', JP: 'JPY', CN: 'CNY', CA: 'CAD', AU: 'AUD', CH: 'CHF', SG: 'SGD', AE: 'AED' };
const EURO = new Set(['DE', 'FR', 'ES', 'IT', 'NL', 'BE', 'AT', 'IE', 'PT', 'FI', 'GR']);
function localCurrency() {
  const region = (navigator.language || 'en-US').split('-')[1]?.toUpperCase();
  if (EURO.has(region)) return 'EUR';
  return REGION_CURRENCY[region] || 'USD';
}
export const CURRENCY = localCurrency();

export const NUMBER_FORMATS = [
  ['general', 'General'],
  ['number', 'Number'],
  ['currency', 'Currency'],
  ['percent', 'Percentage'],
  ['date', 'Short date'],
  ['longdate', 'Long date'],
  ['time', 'Time'],
  ['scientific', 'Scientific'],
  ['text', 'Text'],
];

const DEFAULT_DECIMALS = { number: 2, currency: 2, percent: 0, scientific: 2 };

export function displayValue(value, style = {}) {
  if (value === null || value === undefined) return '';
  if (isError(value)) return value.code;
  if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE';
  if (typeof value === 'string') return value;
  const fmt = style.numFmt || 'general';
  const decimals = style.decimals ?? DEFAULT_DECIMALS[fmt];
  const locale = navigator.language || 'en-US';
  try {
    switch (fmt) {
      case 'number':
        return value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      case 'currency':
        return value.toLocaleString(locale, { style: 'currency', currency: CURRENCY, minimumFractionDigits: decimals, maximumFractionDigits: decimals });
      case 'percent':
        return (value * 100).toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) + '%';
      case 'scientific':
        return value.toExponential(decimals).toUpperCase();
      case 'date':
        return serialToDate(value).toLocaleDateString(locale);
      case 'longdate':
        return serialToDate(value).toLocaleDateString(locale, { day: 'numeric', month: 'long', year: 'numeric' });
      case 'time':
        return serialToDate(value).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' });
      default:
        if (decimals !== undefined) return value.toLocaleString(locale, { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: false });
        return formatGeneral(value);
    }
  } catch {
    return formatGeneral(value);
  }
}

// ---------------------------------------------------------------------------
// Workbook
// ---------------------------------------------------------------------------

export class Workbook {
  constructor() {
    this.sheets = [newSheet('Sheet1')];
    this.active = 0;
    this.page = { size: 'A4', orientation: 'portrait', gridlines: true };
    this.cache = new Map();
    this.parsed = new Map();
    this.evaluating = new Set();
    this.listeners = new Set();
    this.history = [];
    this.future = [];
  }

  get sheet() {
    return this.sheets[this.active];
  }

  sheetIndex(name) {
    const lower = String(name).toLowerCase();
    return this.sheets.findIndex((s) => s.name.toLowerCase() === lower);
  }

  // Size of the used part of a sheet (one past the last row and column in use).
  extent(sheetIndex) {
    const sheet = this.sheets[sheetIndex];
    if (!sheet) return { rows: 0, cols: 0 };
    if (!sheet._extent) {
      let rows = 0;
      let cols = 0;
      for (const k of sheet.cells.keys()) {
        const [r, c] = unkey(k);
        if (sheet.cells.get(k).input !== null && sheet.cells.get(k).input !== undefined) {
          rows = Math.max(rows, r + 1);
          cols = Math.max(cols, c + 1);
        }
      }
      sheet._extent = { rows, cols };
    }
    return sheet._extent;
  }

  cell(sheetIndex, r, c) {
    return this.sheets[sheetIndex]?.cells.get(key(r, c)) || null;
  }

  input(sheetIndex, r, c) {
    return this.cell(sheetIndex, r, c)?.input ?? null;
  }

  style(sheetIndex, r, c) {
    return this.cell(sheetIndex, r, c)?.style || {};
  }

  // ---- Values ----

  valueAt(sheetIndex, r, c) {
    const k = `${sheetIndex}:${r},${c}`;
    if (this.cache.has(k)) return this.cache.get(k);
    const input = this.input(sheetIndex, r, c);
    let value;
    if (input === null) value = null;
    else if (typeof input === 'string' && input.startsWith('=')) {
      if (this.evaluating.has(k)) throw ERR.CYCLE;
      this.evaluating.add(k);
      try {
        value = this.computeFormula(sheetIndex, input);
      } catch (e) {
        value = isError(e) ? e : ERR.VALUE;
        if (e === ERR.CYCLE) {
          this.evaluating.delete(k);
          this.cache.set(k, ERR.CYCLE);
          return ERR.CYCLE;
        }
      } finally {
        this.evaluating.delete(k);
      }
    } else if (input.startsWith("'")) value = input.slice(1);
    else if (this.style(sheetIndex, r, c).numFmt === 'text') value = input;
    else if (/^(TRUE|FALSE)$/.test(input)) value = input === 'TRUE';
    else if (input.trim() !== '' && !Number.isNaN(Number(input))) value = Number(input);
    else value = input;
    this.cache.set(k, value);
    return value;
  }

  computeFormula(sheetIndex, input) {
    let tree = this.parsed.get(input);
    if (!tree) {
      try {
        tree = parse(input.slice(1));
      } catch (e) {
        tree = { t: 'err', v: isError(e) ? e : ERR.NAME };
      }
      this.parsed.set(input, tree);
    }
    let value = evaluate(tree, { book: this, sheet: sheetIndex });
    if (value instanceof RangeValue) {
      if (value.height === 1 && value.width === 1) value = value.at(0, 0);
      else throw ERR.VALUE;
    }
    if (typeof value === 'number' && !Number.isFinite(value)) throw ERR.NUM;
    return value ?? 0;
  }

  // Formulas that give dates (TODAY(), DATE(...)) show as dates unless formatted otherwise.
  impliedFormat(sheetIndex, r, c) {
    const input = this.input(sheetIndex, r, c);
    if (typeof input !== 'string' || !input.startsWith('=')) return null;
    const tree = this.parsed.get(input);
    if (tree?.t === 'fn' && FUNCTIONS[tree.name]?.date) return tree.name === 'NOW' ? 'datetime' : 'date';
    return null;
  }

  text(sheetIndex, r, c) {
    const value = this.valueAt(sheetIndex, r, c);
    const style = this.style(sheetIndex, r, c);
    if (!style.numFmt && typeof value === 'number') {
      const implied = this.impliedFormat(sheetIndex, r, c);
      if (implied === 'date') return displayValue(value, { numFmt: 'date' });
      if (implied === 'datetime') return `${displayValue(value, { numFmt: 'date' })} ${displayValue(value, { numFmt: 'time' })}`;
    }
    return displayValue(value, style);
  }

  invalidate() {
    this.cache.clear();
    for (const s of this.sheets) s._extent = null;
  }

  // ---- Changes (every change goes through here so undo works) ----

  onChange(listener) {
    this.listeners.add(listener);
  }

  snapshot() {
    return JSON.stringify(this.toJSON());
  }

  // Run a change as one undo step.
  change(label, run) {
    const before = this.snapshot();
    run();
    this.invalidate();
    const after = this.snapshot();
    if (after === before) return false;
    this.history.push({ label, before });
    if (this.history.length > 200) this.history.shift();
    this.future = [];
    for (const listener of this.listeners) listener(label);
    return true;
  }

  undo() {
    const step = this.history.pop();
    if (!step) return false;
    this.future.push({ label: step.label, before: this.snapshot() });
    this.load(JSON.parse(step.before), { keepHistory: true });
    for (const listener of this.listeners) listener('undo');
    return true;
  }

  redo() {
    const step = this.future.pop();
    if (!step) return false;
    this.history.push({ label: step.label, before: this.snapshot() });
    this.load(JSON.parse(step.before), { keepHistory: true });
    for (const listener of this.listeners) listener('redo');
    return true;
  }

  // Low-level setters, used inside change().
  setInput(sheetIndex, r, c, input) {
    const sheet = this.sheets[sheetIndex];
    const k = key(r, c);
    const existing = sheet.cells.get(k);
    if (input === null || input === '') {
      if (existing) {
        if (existing.style && Object.keys(existing.style).length) existing.input = null;
        else sheet.cells.delete(k);
      }
      return;
    }
    if (existing) existing.input = input;
    else sheet.cells.set(k, { input, style: {} });
  }

  setStyle(sheetIndex, r, c, patch) {
    const sheet = this.sheets[sheetIndex];
    const k = key(r, c);
    let cell = sheet.cells.get(k);
    if (!cell) {
      cell = { input: null, style: {} };
      sheet.cells.set(k, cell);
    }
    const next = { ...cell.style };
    for (const [name, value] of Object.entries(patch)) {
      if (value === null || value === undefined || value === false) delete next[name];
      else next[name] = value;
    }
    cell.style = next;
    if (cell.input === null && !Object.keys(next).length) sheet.cells.delete(k);
  }

  // Typed text into a cell, recognising numbers, dates and so on.
  enter(sheetIndex, r, c, text) {
    const { input, numFmt } = readInput(text);
    this.setInput(sheetIndex, r, c, input);
    if (numFmt && !this.style(sheetIndex, r, c).numFmt) this.setStyle(sheetIndex, r, c, { numFmt });
  }

  // ---- Rows, columns, sheets ----

  // Insert (count > 0) or delete (count < 0) rows or columns at index `at`.
  restructure(sheetIndex, axis, at, count) {
    const sheet = this.sheets[sheetIndex];
    const moved = new Map();
    for (const [k, cell] of sheet.cells) {
      const [r, c] = unkey(k);
      const pos = axis === 'row' ? r : c;
      if (count < 0 && pos >= at && pos < at - count) continue;
      const next = pos >= at ? pos + count : pos;
      if (next < 0 || next >= (axis === 'row' ? MAX_ROWS : MAX_COLS)) continue;
      moved.set(axis === 'row' ? key(next, c) : key(r, next), cell);
    }
    sheet.cells = moved;
    const sizes = axis === 'row' ? sheet.rows : sheet.cols;
    const resized = new Map();
    for (const [i, size] of sizes) {
      if (count < 0 && i >= at && i < at - count) continue;
      resized.set(i >= at ? i + count : i, size);
    }
    if (axis === 'row') sheet.rows = resized;
    else sheet.cols = resized;
    // Every formula in the book keeps pointing at the same cells.
    const target = sheet.name;
    this.sheets.forEach((s) => {
      for (const cell of s.cells.values()) {
        if (typeof cell.input === 'string' && cell.input.startsWith('=')) {
          cell.input = adjustForStructure(cell.input, s.name, target, axis, at, count);
        }
      }
    });
  }

  addSheet(name) {
    let n = this.sheets.length + 1;
    let candidate = name || `Sheet${n}`;
    while (this.sheetIndex(candidate) >= 0) candidate = `Sheet${++n}`;
    this.sheets.push(newSheet(candidate));
    return this.sheets.length - 1;
  }

  renameSheet(index, name) {
    const clean = String(name).trim().replace(/[\\/?*[\]:]/g, '').slice(0, 31);
    if (!clean) return 'A sheet needs a name.';
    const clash = this.sheetIndex(clean);
    if (clash >= 0 && clash !== index) return `There is already a sheet called "${clean}".`;
    const from = this.sheets[index].name;
    for (const s of this.sheets) {
      for (const cell of s.cells.values()) {
        if (typeof cell.input === 'string' && cell.input.startsWith('=')) cell.input = renameSheetInFormula(cell.input, s.name, from, clean);
      }
    }
    this.sheets[index].name = clean;
    return null;
  }

  deleteSheet(index) {
    if (this.sheets.length <= 1) return 'A workbook needs at least one sheet.';
    const [gone] = this.sheets.splice(index, 1);
    for (const s of this.sheets) {
      for (const cell of s.cells.values()) {
        if (typeof cell.input === 'string' && cell.input.startsWith('=')) cell.input = dropSheetInFormula(cell.input, gone.name);
      }
    }
    this.active = Math.min(this.active, this.sheets.length - 1);
    return null;
  }

  duplicateSheet(index) {
    const source = this.sheets[index];
    const copy = sheetFromJSON(sheetToJSON(source));
    let n = 2;
    while (this.sheetIndex(`${source.name} (${n})`) >= 0) n += 1;
    copy.name = `${source.name} (${n})`;
    this.sheets.splice(index + 1, 0, copy);
    return index + 1;
  }

  moveSheet(index, to) {
    if (to < 0 || to >= this.sheets.length) return;
    const [s] = this.sheets.splice(index, 1);
    this.sheets.splice(to, 0, s);
    this.active = to;
  }

  // ---- Files ----

  toJSON() {
    return {
      format: 'gridbook',
      version: 1,
      active: this.active,
      page: this.page,
      sheets: this.sheets.map(sheetToJSON),
    };
  }

  load(data, { keepHistory = false } = {}) {
    if (!data || data.format !== 'gridbook' || !Array.isArray(data.sheets) || !data.sheets.length) {
      throw new Error('This is not a GridBook workbook.');
    }
    this.sheets = data.sheets.map(sheetFromJSON);
    this.active = Math.min(Math.max(0, data.active | 0), this.sheets.length - 1);
    this.page = { size: 'A4', orientation: 'portrait', gridlines: true, ...(data.page || {}) };
    if (!keepHistory) {
      this.history = [];
      this.future = [];
    }
    this.parsed.clear();
    this.invalidate();
  }

  // Values of one sheet as CSV (what Excel writes too: values, not formulas).
  toCSV(sheetIndex = this.active) {
    const { rows, cols } = this.extent(sheetIndex);
    const lines = [];
    for (let r = 0; r < rows; r += 1) {
      const fields = [];
      for (let c = 0; c < cols; c += 1) {
        const value = this.valueAt(sheetIndex, r, c);
        const text = typeof value === 'number' && !this.style(sheetIndex, r, c).numFmt && !this.impliedFormat(sheetIndex, r, c) ? formatGeneral(value) : this.text(sheetIndex, r, c);
        fields.push(/[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text);
      }
      lines.push(fields.join(','));
    }
    return lines.join('\r\n') + (lines.length ? '\r\n' : '');
  }

  // Put CSV (or tab-separated) text into a sheet, starting at row/col.
  importDelimited(sheetIndex, text, row = 0, col = 0) {
    const rows = parseDelimited(text);
    rows.forEach((fields, dr) => {
      fields.forEach((field, dc) => {
        if (row + dr < MAX_ROWS && col + dc < MAX_COLS) this.enter(sheetIndex, row + dr, col + dc, field);
      });
    });
    return rows;
  }
}

function sheetToJSON(sheet) {
  const cells = {};
  for (const [k, cell] of sheet.cells) {
    const [r, c] = unkey(k);
    const entry = {};
    if (cell.input !== null && cell.input !== undefined) entry.v = cell.input;
    if (cell.style && Object.keys(cell.style).length) entry.s = cell.style;
    if (Object.keys(entry).length) cells[cellName(r, c)] = entry;
  }
  return {
    name: sheet.name,
    cells,
    cols: Object.fromEntries([...sheet.cols].map(([c, w]) => [colName(c), w])),
    rows: Object.fromEntries([...sheet.rows].map(([r, h]) => [String(r + 1), h])),
    ...(sheet.gridlines === false ? { gridlines: false } : {}),
  };
}

function sheetFromJSON(data) {
  const sheet = newSheet(String(data.name || 'Sheet'));
  for (const [name, entry] of Object.entries(data.cells || {})) {
    const at = parseCellName(name);
    if (!at) continue;
    sheet.cells.set(key(at.row, at.col), { input: entry.v ?? null, style: entry.s && typeof entry.s === 'object' ? { ...entry.s } : {} });
  }
  for (const [name, width] of Object.entries(data.cols || {})) {
    const at = parseCellName(`${name}1`);
    if (at && Number(width) > 0) sheet.cols.set(at.col, Math.min(1000, Number(width)));
  }
  for (const [row, height] of Object.entries(data.rows || {})) {
    const r = Number(row) - 1;
    if (r >= 0 && r < MAX_ROWS && Number(height) > 0) sheet.rows.set(r, Math.min(600, Number(height)));
  }
  if (data.gridlines === false) sheet.gridlines = false;
  return sheet;
}

// RFC 4180 CSV, also semicolon- or tab-separated; the separator is guessed from the first line.
export function parseDelimited(text) {
  const source = String(text).replace(/^\uFEFF/, '');
  const firstLine = source.split(/\r?\n/, 1)[0] || '';
  const counts = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch] += 1;
  }
  const sep = Object.entries(counts).sort((a, b) => b[1] - a[1])[0][1] > 0 ? Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0] : ',';
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < source.length; i += 1) {
    const ch = source[i];
    if (inQuotes) {
      if (ch === '"') {
        if (source[i + 1] === '"') {
          field += '"';
          i += 1;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') inQuotes = true;
    else if (ch === sep) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export { key, unkey, FormulaError, shiftFormula };
