import { TextSelection } from '@tiptap/pm/state';
import { Extension } from '@tiptap/core';

// Paragraph indent in steps of 1.27 cm, stored on paragraphs and headings.
const MAX_INDENT = 8;
export const Indent = Extension.create({
  name: 'indent',

  addGlobalAttributes() {
    return [
      {
        types: ['paragraph', 'heading'],
        attributes: {
          indent: {
            default: 0,
            parseHTML: (element) => {
              const value = parseFloat(element.style.marginLeft);
              return Number.isFinite(value) && value > 0 ? Math.min(MAX_INDENT, Math.round(value / 1.27)) : 0;
            },
            renderHTML: (attributes) => (attributes.indent ? { style: `margin-left: ${(attributes.indent * 1.27).toFixed(2)}cm` } : {}),
          },
        },
      },
    ];
  },

  addCommands() {
    const change = (delta) => ({ state, dispatch }) => {
      const { from, to } = state.selection;
      const tr = state.tr;
      let changed = false;
      state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== 'paragraph' && node.type.name !== 'heading') return;
        const indent = Math.max(0, Math.min(MAX_INDENT, (node.attrs.indent || 0) + delta));
        if (indent !== node.attrs.indent) {
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent });
          changed = true;
        }
      });
      if (changed && dispatch) dispatch(tr);
      return changed;
    };
    return {
      indentParagraph: () => change(1),
      outdentParagraph: () => change(-1),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-m': () => this.editor.commands.indentParagraph(),
      'Mod-Shift-m': () => this.editor.commands.outdentParagraph(),
    };
  },
});

// Change the case of the selected text, keeping its formatting.
export const ChangeCase = Extension.create({
  name: 'changeCase',

  addCommands() {
    return {
      changeCase:
        (mode) =>
        ({ state, dispatch }) => {
          const { from, to, empty } = state.selection;
          if (empty) return false;
          const transform = {
            upper: (text) => text.toUpperCase(),
            lower: (text) => text.toLowerCase(),
            title: (text) => text.toLowerCase().replace(/(^|[\s\-(“"'])(\p{L})/gu, (_m, gap, letter) => gap + letter.toUpperCase()),
            sentence: (text) => text.toLowerCase().replace(/(^\s*|[.!?]\s+)(\p{L})/gu, (_m, gap, letter) => gap + letter.toUpperCase()),
            toggle: (text) => [...text].map((c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())).join(''),
          }[mode];
          if (!transform) return false;
          const pieces = [];
          state.doc.nodesBetween(from, to, (node, pos) => {
            if (!node.isText) return;
            const start = Math.max(from, pos);
            const end = Math.min(to, pos + node.nodeSize);
            pieces.push({ start, end, text: node.text.slice(start - pos, end - pos), marks: node.marks });
          });
          // Title and sentence case look at the whole selection, so transform it as one string.
          const joined = transform(pieces.map((p) => p.text).join(''));
          if (dispatch) {
            const tr = state.tr;
            let offset = 0;
            const changes = pieces.map((p) => {
              const next = joined.slice(offset, offset + p.text.length);
              offset += p.text.length;
              return { ...p, next };
            });
            for (let i = changes.length - 1; i >= 0; i -= 1) {
              const c = changes[i];
              if (c.next !== c.text) tr.replaceWith(c.start, c.end, state.schema.text(c.next, c.marks));
            }
            // Keep the same text selected, so the case can be changed again straight away.
            const end = Math.min(to, tr.doc.content.size);
            tr.setSelection(TextSelection.create(tr.doc, from, end));
            dispatch(tr);
          }
          return true;
        },
    };
  },
});
