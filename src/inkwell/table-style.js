import { Extension } from '@tiptap/core';
import { TableCell, TableHeader } from '@tiptap/extension-table';
import { CellSelection } from '@tiptap/pm/tables';

// Cell shading and borders. Each cell carries its own look, which is how word
// processors store table formatting, so a saved file keeps it as inline styles.

const PX_PER_PT = 4 / 3;

// Browsers report inline colours as rgb(); keep hex so the pickers can show the current choice.
function readColour(value) {
  if (!value) return null;
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/.exec(value);
  if (!rgb) return value;
  if (rgb[4] !== undefined && Number(rgb[4]) === 0) return null;
  return `#${rgb.slice(1, 4).map((n) => Number(n).toString(16).padStart(2, '0')).join('')}`;
}

function parseWidth(element) {
  const raw = element.style.borderWidth;
  if (!raw) return null;
  const value = parseFloat(raw);
  if (Number.isNaN(value)) return null;
  return raw.endsWith('px') ? Math.round((value / PX_PER_PT) * 4) / 4 : value;
}

const cellAttributes = {
  backgroundColor: {
    default: null,
    parseHTML: (element) => readColour(element.style.backgroundColor),
    renderHTML: (attrs) => (attrs.backgroundColor ? { style: `background-color: ${attrs.backgroundColor}` } : {}),
  },
  borderColor: {
    default: null,
    parseHTML: (element) => readColour(element.style.borderColor),
    renderHTML: (attrs) => (attrs.borderColor ? { style: `border-color: ${attrs.borderColor}` } : {}),
  },
  // Width in points; 0 means no visible border (the screen still shows a faint guide).
  borderWidth: {
    default: null,
    parseHTML: parseWidth,
    renderHTML: (attrs) => {
      if (attrs.borderWidth == null) return {};
      if (attrs.borderWidth === 0) return { style: 'border-width: 0', 'data-no-border': '' };
      return { style: `border-width: ${attrs.borderWidth}pt` };
    },
  },
};

export const StyledTableCell = TableCell.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes };
  },
});

export const StyledTableHeader = TableHeader.extend({
  addAttributes() {
    return { ...this.parent?.(), ...cellAttributes };
  },
});

const isCell = (node) => node.type.name === 'tableCell' || node.type.name === 'tableHeader';

function tableAround($pos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    const node = $pos.node(depth);
    if (node.type.name === 'table') return { node, pos: $pos.before(depth) };
  }
  return null;
}

function cellAround($pos) {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (isCell($pos.node(depth))) return { node: $pos.node(depth), pos: $pos.before(depth) };
  }
  return null;
}

export const TableStyle = Extension.create({
  name: 'tableStyle',

  addCommands() {
    return {
      // scope: 'cells' = the selected cells (or the cell with the cursor); 'table' = every cell.
      setCellStyle:
        (attrs, scope = 'cells') =>
        ({ state, tr, dispatch }) => {
          const { selection } = state;
          const targets = [];
          if (scope === 'table') {
            const table = tableAround(selection.$from);
            if (!table) return false;
            table.node.descendants((node, offset) => {
              if (isCell(node)) {
                targets.push({ node, pos: table.pos + 1 + offset });
                return false;
              }
              return true;
            });
          } else if (selection instanceof CellSelection) {
            selection.forEachCell((node, pos) => targets.push({ node, pos }));
          } else {
            const cell = cellAround(selection.$from);
            if (cell) targets.push(cell);
          }
          if (!targets.length) return false;
          if (dispatch) {
            for (const { node, pos } of targets) {
              tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
            }
          }
          return true;
        },
    };
  },
});

// The style of the cell holding the cursor (the first selected cell for a block selection).
export function currentCellStyle(editor) {
  const { selection } = editor.state;
  const $pos = selection instanceof CellSelection ? selection.$anchorCell : selection.$from;
  const cell = selection instanceof CellSelection ? { node: $pos.nodeAfter } : cellAround($pos);
  if (!cell?.node) return {};
  const { backgroundColor, borderColor, borderWidth } = cell.node.attrs;
  return { backgroundColor, borderColor, borderWidth };
}

