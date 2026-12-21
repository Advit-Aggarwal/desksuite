// GridBook's formula language: addresses, a tokenizer, a parser, the evaluator
// and the function library. Written for DeskSuite; no third-party engine.

// ---------------------------------------------------------------------------
// Addresses
// ---------------------------------------------------------------------------

export const MAX_ROWS = 10000;
export const MAX_COLS = 260; // A to IZ

export function colName(index) {
  let name = '';
  let n = index + 1;
  while (n > 0) {
    const rem = (n - 1) % 26;
    name = String.fromCharCode(65 + rem) + name;
    n = Math.floor((n - 1) / 26);
  }
  return name;
}

export function colIndex(name) {
  let n = 0;
  for (const ch of name.toUpperCase()) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export const cellName = (row, col) => `${colName(col)}${row + 1}`;

export function parseCellName(text) {
  const match = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(String(text).trim());
  if (!match) return null;
  const col = colIndex(match[1]);
  const row = Number(match[2]) - 1;
  if (row < 0 || row >= MAX_ROWS || col < 0 || col >= MAX_COLS) return null;
  return { row, col };
}

// "B2:D9" or "B2" -> a rectangle.
export function parseRangeName(text) {
  const [a, b] = String(text).trim().split(':');
  const start = parseCellName(a);
  const end = b === undefined ? start : parseCellName(b);
  if (!start || !end) return null;
  return {
    r1: Math.min(start.row, end.row),
    c1: Math.min(start.col, end.col),
    r2: Math.max(start.row, end.row),
    c2: Math.max(start.col, end.col),
  };
}

export function quoteSheet(name) {
  return /^[A-Za-z_][\w.]*$/.test(name) && !parseCellName(name) ? name : `'${name.replace(/'/g, "''")}'`;
}

// ---------------------------------------------------------------------------
// Values
// ---------------------------------------------------------------------------

export class FormulaError {
  constructor(code) {
    this.code = code;
  }
  toString() {
    return this.code;
  }
}

export const ERR = {
  DIV0: new FormulaError('#DIV/0!'),
  NA: new FormulaError('#N/A'),
  NAME: new FormulaError('#NAME?'),
  REF: new FormulaError('#REF!'),
  VALUE: new FormulaError('#VALUE!'),
  NUM: new FormulaError('#NUM!'),
  NULL: new FormulaError('#NULL!'),
  CYCLE: new FormulaError('#CYCLE!'),
};
const ERRORS_BY_CODE = Object.fromEntries(Object.values(ERR).map((e) => [e.code, e]));

export const isError = (v) => v instanceof FormulaError;

// A rectangle of cells, read lazily so ranges like A:A stay cheap.
export class RangeValue {
  constructor(book, sheet, r1, c1, r2, c2) {
    Object.assign(this, { book, sheet, r1, c1, r2, c2 });
  }
  get height() {
    return this.r2 - this.r1 + 1;
  }
  get width() {
    return this.c2 - this.c1 + 1;
  }
  at(dr, dc) {
    return this.book.valueAt(this.sheet, this.r1 + dr, this.c1 + dc);
  }
  // Every cell in reading order, clipped to the part of the sheet in use.
  *values() {
    const { rows, cols } = this.book.extent(this.sheet);
    const r2 = Math.min(this.r2, rows - 1);
    const c2 = Math.min(this.c2, cols - 1);
    for (let r = this.r1; r <= r2; r += 1) {
      for (let c = this.c1; c <= c2; c += 1) yield this.book.valueAt(this.sheet, r, c);
    }
  }
}

// Excel's date numbers: days since 30 December 1899.
const EPOCH = Date.UTC(1899, 11, 30);
const DAY_MS = 86400000;
export const dateToSerial = (date) =>
  (Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes(), date.getSeconds()) - EPOCH) / DAY_MS;
export const serialToDate = (serial) => {
  const d = new Date(EPOCH + Math.round(serial * DAY_MS));
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds());
};

// ---------------------------------------------------------------------------
// Tokenizer
// ---------------------------------------------------------------------------

const SHEET = String.raw`(?:'(?:[^']|'')+'|[A-Za-z_\u00C0-\uFFFF][\w.\u00C0-\uFFFF]*)!`;
const CELL = String.raw`\$?[A-Za-z]{1,3}\$?\d+`;
const REF_RE = new RegExp(
  String.raw`^(${SHEET})?(${CELL}(?::${CELL})?|\$?[A-Za-z]{1,3}:\$?[A-Za-z]{1,3}|\$?\d+:\$?\d+)(?![\w.(!])`,
);
const NUMBER_RE = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/;
const IDENT_RE = /^[A-Za-z_][\w.]*/;
const ERROR_RE = /^#(?:DIV\/0!|N\/A|NAME\?|REF!|VALUE!|NUM!|NULL!|CYCLE!)/;
const OPERATORS = ['<=', '>=', '<>', '+', '-', '*', '/', '^', '&', '=', '<', '>', '%', '(', ')', ',', ';'];

function readRef(sheetText, body) {
  const sheet = sheetText ? sheetText.slice(0, -1).replace(/^'|'$/g, '').replace(/''/g, "'") : null;
  const part = (text) => {
    const m = /^(\$?)([A-Za-z]{1,3})?(\$?)(\d+)?$/.exec(text);
    return {
      col: m[2] ? colIndex(m[2]) : null,
      row: m[4] ? Number(m[4]) - 1 : null,
      absCol: m[1] === '$' && Boolean(m[2]),
      absRow: m[2] ? m[3] === '$' : m[1] === '$',
    };
  };
  const [a, b] = body.split(':');
  const start = part(a);
  const end = b === undefined ? null : part(b);
  return { sheet, start, end };
}

export function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const rest = text.slice(i);
    const space = /^\s+/.exec(rest);
    if (space) {
      i += space[0].length;
      continue;
    }
    let m;
    if (rest[0] === '"') {
      let j = 1;
      let value = '';
      while (j < rest.length) {
        if (rest[j] === '"') {
          if (rest[j + 1] === '"') {
            value += '"';
            j += 2;
            continue;
          }
          break;
        }
        value += rest[j];
        j += 1;
      }
      if (j >= rest.length) throw ERR.VALUE;
      tokens.push({ type: 'str', value, start: i, end: i + j + 1 });
      i += j + 1;
    } else if ((m = ERROR_RE.exec(rest))) {
      tokens.push({ type: 'err', value: ERRORS_BY_CODE[m[0]], start: i, end: i + m[0].length });
      i += m[0].length;
    } else if ((m = REF_RE.exec(rest))) {
      tokens.push({ type: 'ref', value: readRef(m[1], m[2]), start: i, end: i + m[0].length });
      i += m[0].length;
    } else if ((m = NUMBER_RE.exec(rest))) {
      tokens.push({ type: 'num', value: Number(m[0]), start: i, end: i + m[0].length });
      i += m[0].length;
    } else if ((m = IDENT_RE.exec(rest))) {
      const after = text.slice(i + m[0].length).trimStart()[0];
      const upper = m[0].toUpperCase();
      let type = 'name';
      if (after === '(') type = 'fn';
      else if (upper === 'TRUE' || upper === 'FALSE') type = 'bool';
      tokens.push({ type, value: type === 'bool' ? upper === 'TRUE' : upper, start: i, end: i + m[0].length });
      i += m[0].length;
    } else {
      const op = OPERATORS.find((o) => rest.startsWith(o));
      if (!op) throw ERR.NAME;
      tokens.push({ type: 'op', value: op === ';' ? ',' : op, start: i, end: i + op.length });
      i += op.length;
    }
  }
  return tokens;
}

// ---------------------------------------------------------------------------
// Parser (precedence from lowest: comparison, &, + -, * /, ^, unary, %)
// ---------------------------------------------------------------------------

export function parse(formulaBody) {
  const tokens = tokenize(formulaBody);
  let pos = 0;
  const peek = () => tokens[pos];
  const isOp = (value) => peek()?.type === 'op' && peek().value === value;
  const take = () => tokens[pos++];
  const expect = (value) => {
    if (!isOp(value)) throw ERR.NAME;
    take();
  };

  const binaryLevel = (ops, next) => () => {
    let node = next();
    while (peek()?.type === 'op' && ops.includes(peek().value)) {
      const op = take().value;
      node = { t: 'bin', op, a: node, b: next() };
    }
    return node;
  };

  const primary = () => {
    const token = take();
    if (!token) throw ERR.NAME;
    switch (token.type) {
      case 'num':
        return { t: 'num', v: token.value };
      case 'str':
        return { t: 'str', v: token.value };
      case 'bool':
        return { t: 'bool', v: token.value };
      case 'err':
        return { t: 'err', v: token.value };
      case 'ref':
        return { t: 'ref', ref: token.value };
      case 'name':
        return { t: 'err', v: ERR.NAME };
      case 'fn': {
        expect('(');
        const args = [];
        if (!isOp(')')) {
          do {
            if (isOp(',') || isOp(')')) args.push({ t: 'blank' });
            else args.push(comparison());
          } while (isOp(',') && take());
        }
        expect(')');
        return { t: 'fn', name: token.value, args };
      }
      case 'op':
        if (token.value === '(') {
          const inner = comparison();
          expect(')');
          return inner;
        }
        throw ERR.NAME;
      default:
        throw ERR.NAME;
    }
  };

  const percent = () => {
    let node = primary();
    while (isOp('%')) {
      take();
      node = { t: 'pct', a: node };
    }
    return node;
  };
  const unary = () => {
    if (isOp('-')) {
      take();
      return { t: 'neg', a: unary() };
    }
    if (isOp('+')) {
      take();
      return unary();
    }
    return percent();
  };
  const power = binaryLevel(['^'], unary);
  const term = binaryLevel(['*', '/'], power);
  const additive = binaryLevel(['+', '-'], term);
  const concat = binaryLevel(['&'], additive);
  const comparison = binaryLevel(['=', '<>', '<', '>', '<=', '>='], concat);

  const tree = comparison();
  if (pos < tokens.length) throw ERR.NAME;
  return tree;
}

// ---------------------------------------------------------------------------
// Rewriting references (copying, filling, inserting and deleting rows/columns,
// renaming sheets). `change` receives each reference and returns a new one, or
// null to make it #REF!.
// ---------------------------------------------------------------------------

function writeRef({ sheet, start, end }) {
  const part = (p) =>
    `${p.col !== null ? `${p.absCol ? '$' : ''}${colName(p.col)}` : ''}${p.row !== null ? `${p.absRow ? '$' : ''}${p.row + 1}` : ''}`;
  return `${sheet ? `${quoteSheet(sheet)}!` : ''}${part(start)}${end ? `:${part(end)}` : ''}`;
}

export function rewriteFormula(input, change) {
  if (typeof input !== 'string' || !input.startsWith('=')) return input;
  let tokens;
  try {
    tokens = tokenize(input.slice(1));
  } catch {
    return input;
  }
  let out = '=';
  let last = 0;
  const body = input.slice(1);
  for (const token of tokens) {
    if (token.type !== 'ref') continue;
    out += body.slice(last, token.start);
    const next = change(structuredClone(token.value));
    out += next ? writeRef(next) : '#REF!';
    last = token.end;
  }
  return out + body.slice(last);
}

// Copying a formula dRows down and dCols across: relative parts move, $ parts stay.
export function shiftFormula(input, dRows, dCols) {
  return rewriteFormula(input, (ref) => {
    for (const p of [ref.start, ref.end].filter(Boolean)) {
      if (p.row !== null && !p.absRow) p.row += dRows;
      if (p.col !== null && !p.absCol) p.col += dCols;
      if (p.row !== null && (p.row < 0 || p.row >= MAX_ROWS)) return null;
      if (p.col !== null && (p.col < 0 || p.col >= MAX_COLS)) return null;
    }
    return ref;
  });
}

// Rows (axis 'row') or columns ('col') inserted (count > 0) or deleted (count < 0)
// at `at` on sheet `target`. `own` is the sheet holding the formula.
export function adjustForStructure(input, own, target, axis, at, count) {
  return rewriteFormula(input, (ref) => {
    if ((ref.sheet ?? own) !== target) return ref;
    const points = [ref.start, ref.end].filter(Boolean);
    if (points.some((p) => p[axis] === null)) return ref; // whole rows/columns on the other axis
    if (count > 0) {
      for (const p of points) if (p[axis] >= at) p[axis] += count;
      return ref;
    }
    const removed = -count;
    const last = at + removed - 1;
    if (!ref.end) {
      const p = ref.start;
      if (p[axis] >= at && p[axis] <= last) return null;
      if (p[axis] > last) p[axis] -= removed;
      return ref;
    }
    const lo = ref.start[axis];
    const hi = ref.end[axis];
    if (lo >= at && hi <= last) return null;
    const shift = (v) => (v > last ? v - removed : v >= at ? at : v);
    ref.start[axis] = shift(lo);
    ref.end[axis] = hi > last ? hi - removed : Math.max(at - 1, ref.start[axis]);
    return ref;
  });
}

export function renameSheetInFormula(input, own, from, to) {
  return rewriteFormula(input, (ref) => {
    if (ref.sheet === from) ref.sheet = to;
    return ref;
  });
}

export function dropSheetInFormula(input, gone) {
  return rewriteFormula(input, (ref) => (ref.sheet === gone ? null : ref));
}

// ---------------------------------------------------------------------------
// Evaluation
// ---------------------------------------------------------------------------

export function toNumber(v) {
  if (isError(v)) throw v;
  if (typeof v === 'number') return v;
  if (typeof v === 'boolean') return v ? 1 : 0;
  if (v === null || v === undefined || v === '') return 0;
  if (v instanceof RangeValue) throw ERR.VALUE;
  const n = Number(String(v).replace(/,/g, '').trim());
  if (String(v).trim() === '' || Number.isNaN(n)) throw ERR.VALUE;
  return n;
}

export function toText(v) {
  if (isError(v)) throw v;
  if (v === null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
  if (typeof v === 'number') return formatGeneral(v);
  if (v instanceof RangeValue) throw ERR.VALUE;
  return String(v);
}

export function toBool(v) {
  if (isError(v)) throw v;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0;
  if (v === null || v === undefined || v === '') return false;
  const upper = String(v).toUpperCase();
  if (upper === 'TRUE') return true;
  if (upper === 'FALSE') return false;
  throw ERR.VALUE;
}

export function formatGeneral(n) {
  if (!Number.isFinite(n)) return '#NUM!';
  if (Number.isInteger(n) && Math.abs(n) < 1e15) return String(n);
  const abs = Math.abs(n);
  if (abs !== 0 && (abs >= 1e11 || abs < 1e-9)) return n.toExponential(5).replace(/\.?0+e/, 'E').replace('e', 'E');
  return String(Number(n.toPrecision(11)));
}

// Excel orders blank < numbers < text < logical, text case-insensitively.
function compare(a, b) {
  const rank = (v) => (v === null || v === '' ? 0 : typeof v === 'number' ? 1 : typeof v === 'string' ? 2 : 3);
  if (a === null || a === '') a = typeof b === 'number' ? 0 : typeof b === 'boolean' ? false : '';
  if (b === null || b === '') b = typeof a === 'number' ? 0 : typeof a === 'boolean' ? false : '';
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === 'string') {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

function scalar(v) {
  if (v instanceof RangeValue) {
    if (v.height === 1 && v.width === 1) return v.at(0, 0);
    throw ERR.VALUE;
  }
  return v;
}

export function evaluate(node, ctx) {
  switch (node.t) {
    case 'num':
    case 'str':
    case 'bool':
      return node.v;
    case 'blank':
      return null;
    case 'err':
      throw node.v;
    case 'ref':
      return resolveRef(node.ref, ctx);
    case 'neg':
      return -toNumber(scalar(evaluate(node.a, ctx)));
    case 'pct':
      return toNumber(scalar(evaluate(node.a, ctx))) / 100;
    case 'fn': {
      const entry = FUNCTIONS[node.name];
      if (!entry) throw ERR.NAME;
      return entry.fn(node.args, ctx);
    }
    case 'bin': {
      const a = scalar(evaluate(node.a, ctx));
      const b = scalar(evaluate(node.b, ctx));
      if (isError(a)) throw a;
      if (isError(b)) throw b;
      switch (node.op) {
        case '+':
          return toNumber(a) + toNumber(b);
        case '-':
          return toNumber(a) - toNumber(b);
        case '*':
          return toNumber(a) * toNumber(b);
        case '/': {
          const d = toNumber(b);
          if (d === 0) throw ERR.DIV0;
          return toNumber(a) / d;
        }
        case '^': {
          const r = toNumber(a) ** toNumber(b);
          if (!Number.isFinite(r)) throw ERR.NUM;
          return r;
        }
        case '&':
          return toText(a) + toText(b);
        case '=':
          return compare(a, b) === 0;
        case '<>':
          return compare(a, b) !== 0;
        case '<':
          return compare(a, b) < 0;
        case '>':
          return compare(a, b) > 0;
        case '<=':
          return compare(a, b) <= 0;
        case '>=':
          return compare(a, b) >= 0;
        default:
          throw ERR.NAME;
      }
    }
    default:
      throw ERR.NAME;
  }
}

function resolveRef(ref, ctx) {
  const sheet = ref.sheet === null ? ctx.sheet : ctx.book.sheetIndex(ref.sheet);
  if (sheet < 0) throw ERR.REF;
  const { start, end } = ref;
  if (!end) return ctx.book.valueAt(sheet, start.row, start.col);
  const r1 = start.row ?? 0;
  const r2 = end.row ?? MAX_ROWS - 1;
  const c1 = start.col ?? 0;
  const c2 = end.col ?? MAX_COLS - 1;
  return new RangeValue(ctx.book, sheet, Math.min(r1, r2), Math.min(c1, c2), Math.max(r1, r2), Math.max(c1, c2));
}

// ---------------------------------------------------------------------------
// Function library
// ---------------------------------------------------------------------------

const arg = (node, ctx) => (node ? evaluate(node, ctx) : null);
const argScalar = (node, ctx) => scalar(arg(node, ctx));
const numArg = (node, ctx, fallback) => (node && node.t !== 'blank' ? toNumber(argScalar(node, ctx)) : fallback);
const textArg = (node, ctx, fallback = '') => (node && node.t !== 'blank' ? toText(argScalar(node, ctx)) : fallback);

// Every value the arguments name: ranges are spread out.
function* flatten(args, ctx) {
  for (const node of args) {
    const value = arg(node, ctx);
    if (value instanceof RangeValue) {
      for (const v of value.values()) yield { v, fromRange: true };
    } else {
      yield { v: value, fromRange: false };
    }
  }
}

// Numbers for SUM-style functions: in ranges only real numbers count; typed
// arguments are converted.
function numbers(args, ctx) {
  const out = [];
  for (const { v, fromRange } of flatten(args, ctx)) {
    if (isError(v)) throw v;
    if (fromRange) {
      if (typeof v === 'number') out.push(v);
    } else if (v !== null) {
      out.push(toNumber(v));
    }
  }
  return out;
}

function criteriaTest(criterion) {
  if (typeof criterion === 'number' || typeof criterion === 'boolean') return (v) => compare(v, criterion) === 0;
  const text = String(criterion ?? '');
  const m = /^(<=|>=|<>|<|>|=)?(.*)$/s.exec(text);
  const op = m[1] || '=';
  const raw = m[2];
  const asNumber = raw.trim() !== '' && !Number.isNaN(Number(raw)) ? Number(raw) : null;
  if (asNumber !== null) {
    return (v) => {
      if (typeof v !== 'number') return op === '<>';
      const c = compare(v, asNumber);
      return { '=': c === 0, '<>': c !== 0, '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op];
    };
  }
  if ((op === '=' || op === '<>') && /[*?]/.test(raw)) {
    const pattern = new RegExp(`^${raw.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'is');
    return (v) => pattern.test(toText(v)) === (op === '=');
  }
  return (v) => {
    const c = compare(v === null ? '' : typeof v === 'string' ? v : toText(v), raw);
    return { '=': c === 0, '<>': c !== 0, '<': c < 0, '>': c > 0, '<=': c <= 0, '>=': c >= 0 }[op];
  };
}

function rangeArg(node, ctx) {
  const v = arg(node, ctx);
  if (!(v instanceof RangeValue)) throw ERR.VALUE;
  return v;
}

function conditional(args, ctx, reduce) {
  const range = rangeArg(args[0], ctx);
  const test = criteriaTest(argScalar(args[1], ctx));
  const values = args[2] ? rangeArg(args[2], ctx) : range;
  const picked = [];
  const { rows, cols } = ctx.book.extent(range.sheet);
  for (let dr = 0; dr < Math.min(range.height, rows - range.r1); dr += 1) {
    for (let dc = 0; dc < Math.min(range.width, cols - range.c1); dc += 1) {
      if (test(range.at(dr, dc))) picked.push(values.at(dr, dc));
    }
  }
  return reduce(picked);
}

const round = (n, digits, mode) => {
  const f = 10 ** digits;
  const x = n * f;
  const r = mode === 'up' ? Math.sign(x) * Math.ceil(Math.abs(x) - 1e-9) : mode === 'down' ? Math.trunc(x) : Math.sign(x) * Math.round(Math.abs(x) + 1e-9);
  return r / f;
};

function lookupMatch(lookup, cells, exact) {
  // cells: array of values. Exact: first equal (with wildcards for text). Approximate: last <= in sorted data.
  if (exact) {
    const test = typeof lookup === 'string' && /[*?]/.test(lookup) ? criteriaTest(lookup) : (v) => compare(v, lookup) === 0;
    return cells.findIndex((v) => v !== null && test(v));
  }
  let found = -1;
  for (let i = 0; i < cells.length; i += 1) {
    if (cells[i] === null) continue;
    if (compare(cells[i], lookup) <= 0) found = i;
    else break;
  }
  return found;
}

const statsOf = (args, ctx) => {
  const list = numbers(args, ctx);
  if (!list.length) throw ERR.DIV0;
  return list;
};

function textFormat(value, pattern) {
  return formatPattern(value, pattern);
}

export const FUNCTIONS = {
  // Maths
  SUM: { args: 'number1, [number2], …', about: 'Adds numbers and ranges.', fn: (a, c) => numbers(a, c).reduce((s, n) => s + n, 0) },
  AVERAGE: { args: 'number1, [number2], …', about: 'The mean of the numbers.', fn: (a, c) => { const l = statsOf(a, c); return l.reduce((s, n) => s + n, 0) / l.length; } },
  MIN: { args: 'number1, [number2], …', about: 'The smallest number.', fn: (a, c) => { const l = numbers(a, c); return l.length ? Math.min(...l) : 0; } },
  MAX: { args: 'number1, [number2], …', about: 'The largest number.', fn: (a, c) => { const l = numbers(a, c); return l.length ? Math.max(...l) : 0; } },
  MEDIAN: { args: 'number1, [number2], …', about: 'The middle number.', fn: (a, c) => { const l = statsOf(a, c).sort((x, y) => x - y); const m = l.length >> 1; return l.length % 2 ? l[m] : (l[m - 1] + l[m]) / 2; } },
  COUNT: { args: 'value1, [value2], …', about: 'Counts cells that hold numbers.', fn: (a, c) => { let n = 0; for (const { v, fromRange } of flatten(a, c)) { if (typeof v === 'number') n += 1; else if (!fromRange && v !== null && !isError(v)) { try { toNumber(v); n += 1; } catch { /* not a number */ } } } return n; } },
  COUNTA: { args: 'value1, [value2], …', about: 'Counts cells that are not empty.', fn: (a, c) => { let n = 0; for (const { v } of flatten(a, c)) if (v !== null && v !== undefined) n += 1; return n; } },
  COUNTBLANK: { args: 'range', about: 'Counts empty cells.', fn: (a, c) => { const r = rangeArg(a[0], c); let n = 0; for (let dr = 0; dr < r.height; dr += 1) for (let dc = 0; dc < r.width; dc += 1) { const v = r.at(dr, dc); if (v === null || v === '') n += 1; } return n; } },
  PRODUCT: { args: 'number1, [number2], …', about: 'Multiplies numbers.', fn: (a, c) => numbers(a, c).reduce((s, n) => s * n, 1) },
  ROUND: { args: 'number, digits', about: 'Rounds to a number of digits.', fn: (a, c) => round(numArg(a[0], c), numArg(a[1], c, 0)) },
  ROUNDUP: { args: 'number, digits', about: 'Rounds away from zero.', fn: (a, c) => round(numArg(a[0], c), numArg(a[1], c, 0), 'up') },
  ROUNDDOWN: { args: 'number, digits', about: 'Rounds towards zero.', fn: (a, c) => round(numArg(a[0], c), numArg(a[1], c, 0), 'down') },
  INT: { args: 'number', about: 'Rounds down to a whole number.', fn: (a, c) => Math.floor(numArg(a[0], c)) },
  ABS: { args: 'number', about: 'The number without its sign.', fn: (a, c) => Math.abs(numArg(a[0], c)) },
  MOD: { args: 'number, divisor', about: 'The remainder after dividing.', fn: (a, c) => { const d = numArg(a[1], c); if (d === 0) throw ERR.DIV0; const n = numArg(a[0], c); return n - d * Math.floor(n / d); } },
  POWER: { args: 'number, power', about: 'A number raised to a power.', fn: (a, c) => numArg(a[0], c) ** numArg(a[1], c) },
  SQRT: { args: 'number', about: 'The square root.', fn: (a, c) => { const n = numArg(a[0], c); if (n < 0) throw ERR.NUM; return Math.sqrt(n); } },
  PI: { args: '', about: 'The number π.', fn: () => Math.PI },
  RAND: { args: '', about: 'A random number from 0 to 1.', fn: () => Math.random() },
  RANDBETWEEN: { args: 'bottom, top', about: 'A random whole number in a range.', fn: (a, c) => { const lo = Math.ceil(numArg(a[0], c)); const hi = Math.floor(numArg(a[1], c)); return lo + Math.floor(Math.random() * (hi - lo + 1)); } },
  SUMPRODUCT: { args: 'range1, [range2], …', about: 'Multiplies matching cells, then adds.', fn: (a, c) => { const ranges = a.map((n) => rangeArg(n, c)); const [first] = ranges; if (ranges.some((r) => r.height !== first.height || r.width !== first.width)) throw ERR.VALUE; let total = 0; for (let dr = 0; dr < first.height; dr += 1) for (let dc = 0; dc < first.width; dc += 1) { let p = 1; for (const r of ranges) { const v = r.at(dr, dc); if (isError(v)) throw v; p *= typeof v === 'number' ? v : 0; } total += p; } return total; } },
  // Conditions
  IF: { args: 'test, value_if_true, [value_if_false]', about: 'One value if a test is true, another if not.', fn: (a, c) => (toBool(argScalar(a[0], c)) ? arg(a[1], c) ?? 0 : a[2] ? arg(a[2], c) ?? 0 : false) },
  IFS: { args: 'test1, value1, [test2, value2], …', about: 'The value for the first true test.', fn: (a, c) => { for (let i = 0; i + 1 < a.length; i += 2) if (toBool(argScalar(a[i], c))) return arg(a[i + 1], c); throw ERR.NA; } },
  IFERROR: { args: 'value, value_if_error', about: 'A fallback when a formula gives an error.', fn: (a, c) => { try { const v = argScalar(a[0], c); if (isError(v)) throw v; return v; } catch (e) { if (isError(e)) return arg(a[1], c); throw e; } } },
  AND: { args: 'test1, [test2], …', about: 'TRUE if every test is true.', fn: (a, c) => { for (const { v } of flatten(a, c)) if (v !== null && !toBool(v)) return false; return true; } },
  OR: { args: 'test1, [test2], …', about: 'TRUE if any test is true.', fn: (a, c) => { for (const { v } of flatten(a, c)) if (v !== null && toBool(v)) return true; return false; } },
  NOT: { args: 'test', about: 'Reverses TRUE and FALSE.', fn: (a, c) => !toBool(argScalar(a[0], c)) },
  ISBLANK: { args: 'value', about: 'TRUE if the cell is empty.', fn: (a, c) => { const v = argScalar(a[0], c); return v === null; } },
  ISNUMBER: { args: 'value', about: 'TRUE for a number.', fn: (a, c) => typeof argScalar(a[0], c) === 'number' },
  ISTEXT: { args: 'value', about: 'TRUE for text.', fn: (a, c) => typeof argScalar(a[0], c) === 'string' },
  ISERROR: { args: 'value', about: 'TRUE for any error.', fn: (a, c) => { try { return isError(argScalar(a[0], c)); } catch (e) { if (isError(e)) return true; throw e; } } },
  SUMIF: { args: 'range, criteria, [sum_range]', about: 'Adds the cells that match a condition.', fn: (a, c) => conditional(a, c, (l) => l.reduce((s, v) => s + (typeof v === 'number' ? v : 0), 0)) },
  COUNTIF: { args: 'range, criteria', about: 'Counts the cells that match a condition.', fn: (a, c) => conditional(a, c, (l) => l.length) },
  AVERAGEIF: { args: 'range, criteria, [average_range]', about: 'Averages the cells that match a condition.', fn: (a, c) => conditional(a, c, (l) => { const n = l.filter((v) => typeof v === 'number'); if (!n.length) throw ERR.DIV0; return n.reduce((s, v) => s + v, 0) / n.length; }) },
  // Lookup
  VLOOKUP: { args: 'value, table, column, [approximate]', about: 'Finds a value in the first column and returns one from the same row.', fn: (a, c) => { const want = argScalar(a[0], c); const t = rangeArg(a[1], c); const col = numArg(a[2], c); if (col < 1 || col > t.width) throw ERR.REF; const approx = a[3] ? toBool(argScalar(a[3], c)) : true; const rows = Math.min(t.height, c.book.extent(t.sheet).rows - t.r1); const firstCol = Array.from({ length: Math.max(rows, 0) }, (_, i) => t.at(i, 0)); const i = lookupMatch(want, firstCol, !approx); if (i < 0) throw ERR.NA; return t.at(i, col - 1); } },
  HLOOKUP: { args: 'value, table, row, [approximate]', about: 'Finds a value in the first row and returns one from the same column.', fn: (a, c) => { const want = argScalar(a[0], c); const t = rangeArg(a[1], c); const row = numArg(a[2], c); if (row < 1 || row > t.height) throw ERR.REF; const approx = a[3] ? toBool(argScalar(a[3], c)) : true; const cols = Math.min(t.width, c.book.extent(t.sheet).cols - t.c1); const firstRow = Array.from({ length: Math.max(cols, 0) }, (_, i) => t.at(0, i)); const i = lookupMatch(want, firstRow, !approx); if (i < 0) throw ERR.NA; return t.at(row - 1, i); } },
  XLOOKUP: { args: 'value, look_in, return_from, [if_not_found]', about: 'Finds a value and returns the matching one from another range.', fn: (a, c) => { const want = argScalar(a[0], c); const look = rangeArg(a[1], c); const back = rangeArg(a[2], c); const list = []; const n = Math.max(look.height, look.width); for (let i = 0; i < n; i += 1) list.push(look.height >= look.width ? look.at(i, 0) : look.at(0, i)); const i = lookupMatch(want, list, true); if (i < 0) { if (a[3]) return arg(a[3], c); throw ERR.NA; } return back.height >= back.width ? back.at(i, 0) : back.at(0, i); } },
  INDEX: { args: 'range, row, [column]', about: 'The value at a row and column of a range.', fn: (a, c) => { const r = rangeArg(a[0], c); const row = numArg(a[1], c, 1); const col = numArg(a[2], c, 1); if (r.height === 1 && !a[2]) return r.at(0, row - 1); if (row < 1 || col < 1 || row > r.height || col > r.width) throw ERR.REF; return r.at(row - 1, col - 1); } },
  MATCH: { args: 'value, range, [match_type]', about: 'The position of a value in a range.', fn: (a, c) => { const want = argScalar(a[0], c); const r = rangeArg(a[1], c); const type = numArg(a[2], c, 1); const n = Math.max(r.height, r.width); const list = Array.from({ length: n }, (_, i) => (r.height >= r.width ? r.at(i, 0) : r.at(0, i))); const i = lookupMatch(want, list, type === 0); if (i < 0) throw ERR.NA; return i + 1; } },
  // Text
  CONCAT: { args: 'text1, [text2], …', about: 'Joins text.', fn: (a, c) => { let s = ''; for (const { v } of flatten(a, c)) s += toText(v); return s; } },
  CONCATENATE: { args: 'text1, [text2], …', about: 'Joins text.', fn: (a, c) => a.map((n) => textArg(n, c)).join('') },
  TEXTJOIN: { args: 'delimiter, skip_empty, text1, …', about: 'Joins text with a separator.', fn: (a, c) => { const d = textArg(a[0], c); const skip = toBool(argScalar(a[1], c)); const parts = []; for (const { v } of flatten(a.slice(2), c)) { const t = toText(v); if (!(skip && t === '')) parts.push(t); } return parts.join(d); } },
  LEN: { args: 'text', about: 'The number of characters.', fn: (a, c) => textArg(a[0], c).length },
  LEFT: { args: 'text, [count]', about: 'Characters from the start.', fn: (a, c) => textArg(a[0], c).slice(0, numArg(a[1], c, 1)) },
  RIGHT: { args: 'text, [count]', about: 'Characters from the end.', fn: (a, c) => { const t = textArg(a[0], c); const n = numArg(a[1], c, 1); return n <= 0 ? '' : t.slice(-n); } },
  MID: { args: 'text, start, count', about: 'Characters from the middle.', fn: (a, c) => { const s = numArg(a[1], c); if (s < 1) throw ERR.VALUE; return textArg(a[0], c).substr(s - 1, numArg(a[2], c)); } },
  UPPER: { args: 'text', about: 'Text in capitals.', fn: (a, c) => textArg(a[0], c).toUpperCase() },
  LOWER: { args: 'text', about: 'Text in small letters.', fn: (a, c) => textArg(a[0], c).toLowerCase() },
  PROPER: { args: 'text', about: 'Capitalises each word.', fn: (a, c) => textArg(a[0], c).toLowerCase().replace(/(^|[^\p{L}])(\p{L})/gu, (_m, g, l) => g + l.toUpperCase()) },
  TRIM: { args: 'text', about: 'Removes extra spaces.', fn: (a, c) => textArg(a[0], c).replace(/ +/g, ' ').trim() },
  SUBSTITUTE: { args: 'text, old, new', about: 'Replaces text.', fn: (a, c) => { const old = textArg(a[1], c); return old ? textArg(a[0], c).split(old).join(textArg(a[2], c)) : textArg(a[0], c); } },
  FIND: { args: 'find, within, [start]', about: 'Where text appears (case-sensitive).', fn: (a, c) => { const i = textArg(a[1], c).indexOf(textArg(a[0], c), numArg(a[2], c, 1) - 1); if (i < 0) throw ERR.VALUE; return i + 1; } },
  SEARCH: { args: 'find, within, [start]', about: 'Where text appears (any case).', fn: (a, c) => { const i = textArg(a[1], c).toLowerCase().indexOf(textArg(a[0], c).toLowerCase(), numArg(a[2], c, 1) - 1); if (i < 0) throw ERR.VALUE; return i + 1; } },
  TEXT: { args: 'value, format', about: 'A number shown in a format, as text.', fn: (a, c) => textFormat(argScalar(a[0], c), textArg(a[1], c)) },
  VALUE: { args: 'text', about: 'Text that looks like a number, as a number.', fn: (a, c) => toNumber(argScalar(a[0], c)) },
  // Dates
  TODAY: { args: '', about: "Today's date.", date: true, fn: () => Math.floor(dateToSerial(new Date())) },
  NOW: { args: '', about: 'The date and time now.', date: true, fn: () => dateToSerial(new Date()) },
  DATE: { args: 'year, month, day', about: 'A date from its parts.', date: true, fn: (a, c) => dateToSerial(new Date(numArg(a[0], c), numArg(a[1], c) - 1, numArg(a[2], c))) },
  YEAR: { args: 'date', about: 'The year of a date.', fn: (a, c) => serialToDate(numArg(a[0], c)).getFullYear() },
  MONTH: { args: 'date', about: 'The month of a date (1–12).', fn: (a, c) => serialToDate(numArg(a[0], c)).getMonth() + 1 },
  DAY: { args: 'date', about: 'The day of the month.', fn: (a, c) => serialToDate(numArg(a[0], c)).getDate() },
  WEEKDAY: { args: 'date', about: 'Day of the week, 1 (Sunday) to 7.', fn: (a, c) => serialToDate(numArg(a[0], c)).getDay() + 1 },
  DAYS: { args: 'end_date, start_date', about: 'Days between two dates.', fn: (a, c) => Math.round(numArg(a[0], c) - numArg(a[1], c)) },
};

export const FUNCTION_NAMES = Object.keys(FUNCTIONS).sort();

// ---------------------------------------------------------------------------
// Custom number patterns for TEXT(): 0 # , . % and date parts d m y h s.
// ---------------------------------------------------------------------------

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function formatPattern(value, pattern) {
  if (/[dmyhs]/i.test(pattern.replace(/"[^"]*"/g, ''))) {
    const d = serialToDate(toNumber(value));
    const pad = (n) => String(n).padStart(2, '0');
    return pattern.replace(/yyyy|yy|mmmm|mmm|mm|m|dddd|ddd|dd|d|hh|h|ss|s/gi, (t) => {
      switch (t.toLowerCase()) {
        case 'yyyy': return String(d.getFullYear());
        case 'yy': return pad(d.getFullYear() % 100);
        case 'mmmm': return MONTHS[d.getMonth()];
        case 'mmm': return MONTHS[d.getMonth()].slice(0, 3);
        case 'mm': return pad(d.getMonth() + 1);
        case 'm': return String(d.getMonth() + 1);
        case 'dddd': return DAYS[d.getDay()];
        case 'ddd': return DAYS[d.getDay()].slice(0, 3);
        case 'dd': return pad(d.getDate());
        case 'd': return String(d.getDate());
        case 'hh': return pad(d.getHours());
        case 'h': return String(d.getHours());
        case 'ss': return pad(d.getSeconds());
        default: return String(d.getSeconds());
      }
    });
  }
  let n = toNumber(value);
  const percent = pattern.includes('%');
  if (percent) n *= 100;
  const decimals = (pattern.split('.')[1] || '').replace(/[^0#]/g, '').length;
  const grouping = pattern.includes(',');
  const text = Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals, useGrouping: grouping });
  const prefix = pattern.match(/^[^0#.,]*/)[0].replace(/"/g, '');
  return `${n < 0 ? '-' : ''}${prefix}${text}${percent ? '%' : ''}`;
}
