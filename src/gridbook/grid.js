// The sheet on screen. Only the cells in view are drawn, so big sheets scroll
// smoothly. The grid owns the selection; the app decides what actions do.
import { MAX_ROWS, MAX_COLS, colName, isError } from './formula.js';
import { DEFAULT_COL_WIDTH, DEFAULT_ROW_HEIGHT } from './workbook.js';

export const DEFAULT_FONT = 'Calibri';
export const DEFAULT_SIZE = 11; // pt
const PT = 4 / 3;
const RESIZE_ZONE = 4;

const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (ch) => `&#${ch.charCodeAt(0)};`);

const measureCanvas = document.createElement('canvas').getContext('2d');
export function fontOf(style, zoom = 1) {
  const size = (style.size || DEFAULT_SIZE) * PT * zoom;
  return `${style.italic ? 'italic ' : ''}${style.bold ? '700 ' : '400 '}${size}px '${String(style.font || DEFAULT_FONT).replace(/['"<>]/g, '')}', 'Segoe UI', sans-serif`;
}
export function textWidth(text, style, zoom = 1) {
  measureCanvas.font = fontOf(style, zoom);
  return measureCanvas.measureText(text).width;
}

function bsearch(offsets, value, count) {
  let lo = 0;
  let hi = count - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (offsets[mid] <= value) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function borderShadows(style) {
  const sides = [];
  const parse = (value) => {
    const [w, c] = String(value).split(' ');
    return { w: Number(w) || 1, c: c || '#1d1d21' };
  };
  if (style.bt) { const { w, c } = parse(style.bt); sides.push(`inset 0 ${w}px 0 ${c}`); }
  if (style.bb) { const { w, c } = parse(style.bb); sides.push(`inset 0 -${w}px 0 ${c}`); }
  if (style.bl) { const { w, c } = parse(style.bl); sides.push(`inset ${w}px 0 0 ${c}`); }
  if (style.br) { const { w, c } = parse(style.br); sides.push(`inset -${w}px 0 0 ${c}`); }
  return sides.join(', ');
}

export class GridView {
  constructor(host, book, handlers) {
    this.host = host;
    this.book = book;
    this.handlers = handlers;
    this.zoom = 1;
    this.showFormulas = false;
    this.active = { r: 0, c: 0 };
    this.anchor = { r: 0, c: 0 };
    this.sel = { r1: 0, c1: 0, r2: 0, c2: 0 };
    this.colX = new Float64Array(MAX_COLS + 1);
    this.rowY = new Float64Array(MAX_ROWS + 1);

    host.classList.add('grid');
    host.innerHTML = `
      <div class="corner" title="Select all"></div>
      <div class="col-head"><div class="col-head-inner"></div></div>
      <div class="row-head"><div class="row-head-inner"></div></div>
      <div class="viewport">
        <div class="canvas">
          <div class="cells"></div>
          <div class="sel"></div>
          <div class="active-cell"></div>
          <div class="marquee" hidden></div>
          <div class="fill-preview" hidden></div>
          <div class="fill-handle" title="Drag to fill"></div>
        </div>
      </div>`;
    this.$ = (selector) => host.querySelector(selector);
    this.viewport = this.$('.viewport');
    this.canvas = this.$('.canvas');
    this.cellsLayer = this.$('.cells');
    this.colHead = this.$('.col-head-inner');
    this.rowHead = this.$('.row-head-inner');

    let frame = 0;
    this.viewport.addEventListener('scroll', () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => this.render());
    });
    new ResizeObserver(() => this.render()).observe(this.viewport);
    this.bindMouse();
    this.layout();
  }

  get sheetIndex() {
    return this.book.active;
  }

  get sheet() {
    return this.book.sheet;
  }

  // ---- Geometry ----

  layout() {
    const sheet = this.sheet;
    let x = 0;
    for (let c = 0; c < MAX_COLS; c += 1) {
      this.colX[c] = x;
      x += (sheet.cols.get(c) ?? DEFAULT_COL_WIDTH) * this.zoom;
    }
    this.colX[MAX_COLS] = x;
    let y = 0;
    for (let r = 0; r < MAX_ROWS; r += 1) {
      this.rowY[r] = y;
      y += (sheet.rows.get(r) ?? DEFAULT_ROW_HEIGHT) * this.zoom;
    }
    this.rowY[MAX_ROWS] = y;
    this.canvas.style.width = `${x}px`;
    this.canvas.style.height = `${y}px`;
    this.host.style.setProperty('--head-w', `${Math.round(46 * Math.max(0.8, this.zoom))}px`);
    this.host.style.setProperty('--head-h', `${Math.round(24 * Math.max(0.8, this.zoom))}px`);
    this.host.style.setProperty('--head-font', `${Math.round(12 * Math.max(0.85, this.zoom))}px`);
    this.render();
  }

  cellRect(r, c) {
    return { x: this.colX[c], y: this.rowY[r], w: this.colX[c + 1] - this.colX[c], h: this.rowY[r + 1] - this.rowY[r] };
  }

  rangeRect({ r1, c1, r2, c2 }) {
    return { x: this.colX[c1], y: this.rowY[r1], w: this.colX[c2 + 1] - this.colX[c1], h: this.rowY[r2 + 1] - this.rowY[r1] };
  }

  cellAtPoint(clientX, clientY) {
    const box = this.viewport.getBoundingClientRect();
    const x = clientX - box.left + this.viewport.scrollLeft;
    const y = clientY - box.top + this.viewport.scrollTop;
    return {
      r: bsearch(this.rowY, Math.max(0, y), MAX_ROWS),
      c: bsearch(this.colX, Math.max(0, x), MAX_COLS),
    };
  }

  // ---- Selection ----

  select(anchor, focus = anchor, { scroll = true } = {}) {
    const clampCell = ({ r, c }) => ({ r: Math.max(0, Math.min(MAX_ROWS - 1, r)), c: Math.max(0, Math.min(MAX_COLS - 1, c)) });
    this.anchor = clampCell(anchor);
    const f = clampCell(focus);
    this.sel = {
      r1: Math.min(this.anchor.r, f.r),
      c1: Math.min(this.anchor.c, f.c),
      r2: Math.max(this.anchor.r, f.r),
      c2: Math.max(this.anchor.c, f.c),
    };
    this.focusCell = f;
    if (scroll) this.scrollIntoView(f.r, f.c);
    this.drawSelection();
    this.renderHeaders();
    this.handlers.onSelect?.();
  }

  // Keep the active cell (where typing goes) separate from the range corner.
  setActive(r, c) {
    this.active = { r, c };
  }

  selectRange(rect, active = { r: rect.r1, c: rect.c1 }) {
    this.active = active;
    this.anchor = { r: rect.r1, c: rect.c1 };
    this.focusCell = { r: rect.r2, c: rect.c2 };
    this.sel = { ...rect };
    this.drawSelection();
    this.renderHeaders();
    this.handlers.onSelect?.();
  }

  isWholeRows() {
    return this.sel.c1 === 0 && this.sel.c2 === MAX_COLS - 1;
  }

  isWholeCols() {
    return this.sel.r1 === 0 && this.sel.r2 === MAX_ROWS - 1;
  }

  scrollIntoView(r, c) {
    const v = this.viewport;
    const rect = this.cellRect(r, c);
    if (rect.y < v.scrollTop) v.scrollTop = rect.y;
    else if (rect.y + rect.h > v.scrollTop + v.clientHeight) v.scrollTop = rect.y + rect.h - v.clientHeight;
    if (rect.x < v.scrollLeft) v.scrollLeft = rect.x;
    else if (rect.x + rect.w > v.scrollLeft + v.clientWidth) v.scrollLeft = Math.min(rect.x, rect.x + rect.w - v.clientWidth);
  }

  drawSelection() {
    const place = (node, rect, pad = 0) => {
      node.style.transform = `translate(${rect.x - pad}px, ${rect.y - pad}px)`;
      node.style.width = `${rect.w + pad * 2}px`;
      node.style.height = `${rect.h + pad * 2}px`;
    };
    const selRect = this.rangeRect(this.sel);
    const single = this.sel.r1 === this.sel.r2 && this.sel.c1 === this.sel.c2;
    const selNode = this.$('.sel');
    selNode.classList.toggle('single', single);
    place(selNode, selRect);
    place(this.$('.active-cell'), this.cellRect(this.active.r, this.active.c));
    const handle = this.$('.fill-handle');
    handle.style.transform = `translate(${selRect.x + selRect.w - 4}px, ${selRect.y + selRect.h - 4}px)`;
  }

  setMarquee(rect) {
    const node = this.$('.marquee');
    node.hidden = !rect;
    if (!rect) return;
    this.marqueeRange = rect;
    const box = this.rangeRect(rect);
    node.style.transform = `translate(${box.x}px, ${box.y}px)`;
    node.style.width = `${box.w}px`;
    node.style.height = `${box.h}px`;
  }

  // ---- Drawing ----

  render() {
    if (!this.viewport.clientWidth) return;
    const v = this.viewport;
    const r0 = bsearch(this.rowY, v.scrollTop, MAX_ROWS);
    const r1 = Math.min(MAX_ROWS - 1, bsearch(this.rowY, v.scrollTop + v.clientHeight, MAX_ROWS) + 1);
    const c0 = bsearch(this.colX, v.scrollLeft, MAX_COLS);
    const c1 = Math.min(MAX_COLS - 1, bsearch(this.colX, v.scrollLeft + v.clientWidth, MAX_COLS) + 1);
    this.visible = { r0, r1, c0, c1 };
    const s = this.sheetIndex;
    const gridlines = this.sheet.gridlines !== false;
    this.host.classList.toggle('no-gridlines', !gridlines);
    const parts = [];
    for (let r = r0; r <= r1; r += 1) {
      let coveredTo = -1;
      // Text from cells left of the view can spill into it.
      for (let c = Math.max(0, c0 - 8); c <= c1; c += 1) {
        if (c <= coveredTo) continue;
        const cell = this.book.cell(s, r, c);
        const style = cell?.style || {};
        const hasInput = cell && cell.input !== null && cell.input !== undefined;
        if (c < c0 && !hasInput) continue;
        const rect = this.cellRect(r, c);
        let text = '';
        let kind = 'empty';
        if (hasInput) {
          if (this.showFormulas && typeof cell.input === 'string' && cell.input.startsWith('=')) {
            text = cell.input;
            kind = 'text';
          } else {
            const value = this.book.valueAt(s, r, c);
            text = this.book.text(s, r, c);
            kind = isError(value) ? 'error' : typeof value === 'number' ? 'number' : typeof value === 'boolean' ? 'bool' : 'text';
          }
        }
        let width = rect.w;
        const align = style.align || (kind === 'number' ? 'right' : kind === 'bool' || kind === 'error' ? 'center' : 'left');
        if (text && !style.wrap) {
          const needed = textWidth(text, style, this.zoom) + 8 * this.zoom;
          if (needed > rect.w) {
            if (kind === 'number') {
              text = '#'.repeat(Math.max(1, Math.floor((rect.w - 6) / (7 * this.zoom))));
            } else if (align === 'left') {
              // Spill over empty, unformatted cells to the right.
              let next = c + 1;
              while (width < needed && next < MAX_COLS && next <= c1 + 4) {
                const neighbour = this.book.cell(s, r, next);
                if (neighbour && (neighbour.input !== null || (neighbour.style && Object.keys(neighbour.style).length))) break;
                width += this.colX[next + 1] - this.colX[next];
                coveredTo = next;
                next += 1;
              }
            }
          }
        }
        if (c < c0 && coveredTo < c0) continue;
        if (!hasInput && !Object.keys(style).length) {
          parts.push(`<div class="c" style="transform:translate(${rect.x}px,${rect.y}px);width:${rect.w}px;height:${rect.h}px"></div>`);
          continue;
        }
        const css = [
          `transform:translate(${rect.x}px,${rect.y}px)`,
          `width:${width}px`,
          `height:${rect.h}px`,
          `font:${fontOf(style, this.zoom)}`,
          `justify-content:${align === 'center' ? 'center' : align === 'right' ? 'flex-end' : 'flex-start'}`,
          `text-align:${align}`,
          `align-items:${style.valign === 'top' ? 'flex-start' : style.valign === 'middle' ? 'center' : 'flex-end'}`,
        ];
        if (style.fill) css.push(`background:${style.fill}`);
        else if (width > rect.w) css.push('background:#ffffff');
        if (style.color) css.push(`color:${style.color}`);
        else if (kind === 'error') css.push('color:#b0263a');
        const lines = [style.underline && 'underline', style.strike && 'line-through'].filter(Boolean);
        if (lines.length) css.push(`text-decoration:${lines.join(' ')}`);
        const shadow = borderShadows(style);
        if (shadow) css.push(`box-shadow:${shadow}`);
        const cls = `c${style.wrap ? ' wrap' : ''}${width > rect.w ? ' spill' : ''}`;
        parts.push(`<div class="${cls}" style="${css.join(';')}"><span>${escapeHtml(text)}</span></div>`);
      }
    }
    this.cellsLayer.innerHTML = parts.join('');
    this.renderHeaders();
    this.drawSelection();
  }

  renderHeaders() {
    if (!this.visible) return;
    const { r0, r1, c0, c1 } = this.visible;
    const v = this.viewport;
    const wholeCols = this.isWholeCols();
    const wholeRows = this.isWholeRows();
    const cols = [];
    for (let c = c0; c <= c1; c += 1) {
      const on = c >= this.sel.c1 && c <= this.sel.c2;
      cols.push(`<div class="h${on ? ' on' : ''}${on && wholeCols ? ' full' : ''}" style="transform:translateX(${this.colX[c]}px);width:${this.colX[c + 1] - this.colX[c]}px">${colName(c)}</div>`);
    }
    this.colHead.innerHTML = cols.join('');
    this.colHead.style.transform = `translateX(${-v.scrollLeft}px)`;
    const rows = [];
    for (let r = r0; r <= r1; r += 1) {
      const on = r >= this.sel.r1 && r <= this.sel.r2;
      rows.push(`<div class="h${on ? ' on' : ''}${on && wholeRows ? ' full' : ''}" style="transform:translateY(${this.rowY[r]}px);height:${this.rowY[r + 1] - this.rowY[r]}px">${r + 1}</div>`);
    }
    this.rowHead.innerHTML = rows.join('');
    this.rowHead.style.transform = `translateY(${-v.scrollTop}px)`;
  }

  // ---- Mouse ----

  bindMouse() {
    const v = this.viewport;
    let drag = null;
    let autoScroll = 0;

    const stopAutoScroll = () => {
      clearInterval(autoScroll);
      autoScroll = 0;
    };
    const followPointer = (event) => {
      const box = v.getBoundingClientRect();
      const dx = event.clientX < box.left ? -20 : event.clientX > box.right ? 20 : 0;
      const dy = event.clientY < box.top ? -20 : event.clientY > box.bottom ? 20 : 0;
      stopAutoScroll();
      if (dx || dy) {
        autoScroll = setInterval(() => {
          v.scrollLeft += dx;
          v.scrollTop += dy;
          drag?.move(event);
        }, 40);
      }
    };

    const onMove = (event) => {
      if (!drag) return;
      drag.move(event);
      followPointer(event);
    };
    const onUp = (event) => {
      stopAutoScroll();
      if (drag) drag.end?.(event);
      drag = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    const startDrag = (handlers) => {
      drag = handlers;
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    };

    // Cells
    v.addEventListener('mousedown', (event) => {
      if (event.target.closest('.cell-editor, .suggest')) return;
      const hit = this.cellAtPoint(event.clientX, event.clientY);
      if (event.button === 2) {
        const { r1, r2, c1, c2 } = this.sel;
        if (hit.r < r1 || hit.r > r2 || hit.c < c1 || hit.c > c2) {
          this.setActive(hit.r, hit.c);
          this.select(hit, hit, { scroll: false });
        }
        return;
      }
      if (event.button !== 0) return;
      event.preventDefault();

      if (event.target.classList.contains('fill-handle')) {
        const source = { ...this.sel };
        const preview = this.$('.fill-preview');
        let target = null;
        startDrag({
          move: (e) => {
            const at = this.cellAtPoint(e.clientX, e.clientY);
            const down = at.r > source.r2 ? at.r - source.r2 : at.r < source.r1 ? at.r - source.r1 : 0;
            const across = at.c > source.c2 ? at.c - source.c2 : at.c < source.c1 ? at.c - source.c1 : 0;
            if (!down && !across) target = null;
            else if (Math.abs(down) >= Math.abs(across)) {
              target = down > 0 ? { ...source, r2: at.r } : { ...source, r1: at.r };
            } else {
              target = across > 0 ? { ...source, c2: at.c } : { ...source, c1: at.c };
            }
            preview.hidden = !target;
            if (target) {
              const box = this.rangeRect(target);
              preview.style.transform = `translate(${box.x}px, ${box.y}px)`;
              preview.style.width = `${box.w}px`;
              preview.style.height = `${box.h}px`;
            }
          },
          end: () => {
            preview.hidden = true;
            if (target) this.handlers.onFill?.(source, target);
          },
        });
        return;
      }

      // While typing a formula, clicking a cell puts its address in the formula.
      if (this.handlers.pointing?.()) {
        const start = hit;
        this.handlers.point({ r1: hit.r, c1: hit.c, r2: hit.r, c2: hit.c });
        startDrag({
          move: (e) => {
            const at = this.cellAtPoint(e.clientX, e.clientY);
            this.handlers.point({ r1: Math.min(start.r, at.r), c1: Math.min(start.c, at.c), r2: Math.max(start.r, at.r), c2: Math.max(start.c, at.c) });
          },
        });
        return;
      }

      this.handlers.beforeSelect?.();
      if (event.shiftKey) {
        this.select(this.anchor, hit);
      } else {
        this.setActive(hit.r, hit.c);
        this.select(hit, hit);
      }
      startDrag({ move: (e) => this.select(this.anchor, this.cellAtPoint(e.clientX, e.clientY)) });
    });

    v.addEventListener('dblclick', (event) => {
      if (event.target.closest('.cell-editor, .suggest, .fill-handle')) return;
      const hit = this.cellAtPoint(event.clientX, event.clientY);
      this.handlers.onEdit?.(hit.r, hit.c);
    });

    v.addEventListener('contextmenu', (event) => {
      if (event.target.closest('.cell-editor')) return;
      event.preventDefault();
      this.handlers.onContextMenu?.('cells', event.clientX, event.clientY);
    });

    // Headers: select rows or columns, drag edges to resize, double-click an edge to fit.
    const headerHit = (axis, event) => {
      const box = (axis === 'col' ? this.$('.col-head') : this.$('.row-head')).getBoundingClientRect();
      const pos = axis === 'col' ? event.clientX - box.left + v.scrollLeft : event.clientY - box.top + v.scrollTop;
      const offsets = axis === 'col' ? this.colX : this.rowY;
      const count = axis === 'col' ? MAX_COLS : MAX_ROWS;
      const index = bsearch(offsets, Math.max(0, pos), count);
      let edge = null;
      if (offsets[index + 1] - pos <= RESIZE_ZONE) edge = index;
      else if (pos - offsets[index] <= RESIZE_ZONE && index > 0) edge = index - 1;
      return { index, edge, pos };
    };

    for (const axis of ['col', 'row']) {
      const head = axis === 'col' ? this.$('.col-head') : this.$('.row-head');
      head.addEventListener('mousemove', (event) => {
        if (drag) return;
        head.style.cursor = headerHit(axis, event).edge !== null ? (axis === 'col' ? 'col-resize' : 'row-resize') : '';
      });
      head.addEventListener('mousedown', (event) => {
        const hit = headerHit(axis, event);
        if (event.button === 2) {
          const inSel = axis === 'col' ? hit.index >= this.sel.c1 && hit.index <= this.sel.c2 && this.isWholeCols() : hit.index >= this.sel.r1 && hit.index <= this.sel.r2 && this.isWholeRows();
          if (!inSel) this.selectLine(axis, hit.index, hit.index);
          return;
        }
        if (event.button !== 0) return;
        event.preventDefault();
        this.handlers.beforeSelect?.();
        if (hit.edge !== null) {
          const sizes = axis === 'col' ? this.sheet.cols : this.sheet.rows;
          const original = sizes.get(hit.edge);
          const startSize = (original ?? (axis === 'col' ? DEFAULT_COL_WIDTH : DEFAULT_ROW_HEIGHT));
          const startPos = hit.pos;
          let size = startSize;
          startDrag({
            move: (e) => {
              const now = headerHit(axis, e).pos;
              size = Math.max(axis === 'col' ? 12 : 10, Math.round(startSize + (now - startPos) / this.zoom));
              sizes.set(hit.edge, size);
              this.layout();
            },
            end: () => {
              if (original === undefined) sizes.delete(hit.edge);
              else sizes.set(hit.edge, original);
              this.handlers.onResize?.(axis, hit.edge, size);
            },
          });
          return;
        }
        const start = event.shiftKey ? (axis === 'col' ? this.sel.c1 : this.sel.r1) : hit.index;
        this.selectLine(axis, start, hit.index);
        startDrag({ move: (e) => this.selectLine(axis, start, headerHit(axis, e).index) });
      });
      head.addEventListener('dblclick', (event) => {
        const hit = headerHit(axis, event);
        if (hit.edge !== null) this.handlers.onAutoFit?.(axis, hit.edge);
      });
      head.addEventListener('contextmenu', (event) => {
        event.preventDefault();
        this.handlers.onContextMenu?.(axis === 'col' ? 'cols' : 'rows', event.clientX, event.clientY);
      });
    }

    this.$('.corner').addEventListener('mousedown', (event) => {
      event.preventDefault();
      this.handlers.beforeSelect?.();
      this.selectRange({ r1: 0, c1: 0, r2: MAX_ROWS - 1, c2: MAX_COLS - 1 }, { r: 0, c: 0 });
    });
  }

  selectLine(axis, from, to) {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const rect = axis === 'col' ? { r1: 0, c1: lo, r2: MAX_ROWS - 1, c2: hi } : { r1: lo, c1: 0, r2: hi, c2: MAX_COLS - 1 };
    const active = axis === 'col' ? { r: Math.max(0, this.viewport.scrollTop ? bsearch(this.rowY, this.viewport.scrollTop, MAX_ROWS) : 0), c: from } : { r: from, c: 0 };
    this.selectRange(rect, active);
    this.anchor = axis === 'col' ? { r: 0, c: from } : { r: from, c: 0 };
  }
}
