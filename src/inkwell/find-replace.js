import { Extension } from '@tiptap/core';
import { Plugin, PluginKey, TextSelection } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

// Find and replace over the document itself, so highlights follow edits and
// replacements are ordinary undoable changes.
export const findKey = new PluginKey('findReplace');

function search(doc, query, matchCase) {
  const results = [];
  if (!query) return results;
  const needle = matchCase ? query : query.toLowerCase();
  doc.descendants((node, pos) => {
    if (!node.isText) return;
    const text = matchCase ? node.text : node.text.toLowerCase();
    let at = text.indexOf(needle);
    while (at !== -1) {
      results.push({ from: pos + at, to: pos + at + needle.length });
      at = text.indexOf(needle, at + needle.length);
    }
  });
  return results;
}

const empty = { query: '', matchCase: false, results: [], current: -1 };

export const FindReplace = Extension.create({
  name: 'findReplace',

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: findKey,
        state: {
          init: () => empty,
          apply(tr, prev) {
            const meta = tr.getMeta(findKey);
            if (!meta && !tr.docChanged) return prev;
            const next = { ...prev, ...meta };
            if (meta?.query !== undefined || meta?.matchCase !== undefined || tr.docChanged) {
              next.results = search(tr.doc, next.query, next.matchCase);
              if (meta?.current === undefined) {
                next.current = next.results.length ? Math.min(Math.max(prev.current, 0), next.results.length - 1) : -1;
                if (meta?.query !== undefined) next.current = -1;
              }
            }
            return next;
          },
        },
        props: {
          decorations(state) {
            const { results, current } = findKey.getState(state);
            if (!results.length) return DecorationSet.empty;
            return DecorationSet.create(
              state.doc,
              results.map((r, i) => Decoration.inline(r.from, r.to, { class: i === current ? 'find-match current' : 'find-match' })),
            );
          },
        },
      }),
    ];
  },

  addCommands() {
    const select = (index) => ({ state, dispatch, view }) => {
      const { results } = findKey.getState(state);
      if (!results.length) return false;
      const current = ((index % results.length) + results.length) % results.length;
      const { from, to } = results[current];
      if (dispatch) {
        dispatch(state.tr.setMeta(findKey, { current }).setSelection(TextSelection.create(state.doc, from, to)).scrollIntoView());
        // Scroll the match into the middle of the window rather than the very edge.
        requestAnimationFrame(() => view.domAtPos(from).node?.parentElement?.scrollIntoView({ block: 'center' }));
      }
      return true;
    };
    return {
      setSearch:
        (query, matchCase = false) =>
        ({ state, dispatch }) => {
          if (dispatch) dispatch(state.tr.setMeta(findKey, { query, matchCase }));
          return true;
        },
      clearSearch:
        () =>
        ({ state, dispatch }) => {
          if (dispatch) dispatch(state.tr.setMeta(findKey, { query: '', current: -1 }));
          return true;
        },
      findNext:
        () =>
        (props) =>
          select(findKey.getState(props.state).current + 1)(props),
      findPrevious:
        () =>
        (props) => {
          const { current } = findKey.getState(props.state);
          return select(current < 0 ? -1 : current - 1)(props);
        },
      replaceCurrent:
        (replacement) =>
        ({ state, dispatch }) => {
          const { results, current } = findKey.getState(state);
          if (current < 0 || !results[current]) return false;
          const { from, to } = results[current];
          if (dispatch) {
            const tr = state.tr.insertText(replacement, from, to);
            dispatch(tr.setMeta(findKey, { current }));
          }
          return true;
        },
      replaceAll:
        (replacement) =>
        ({ state, dispatch }) => {
          const { results } = findKey.getState(state);
          if (!results.length) return false;
          if (dispatch) {
            const tr = state.tr;
            // Replace from the end so earlier positions stay valid.
            for (let i = results.length - 1; i >= 0; i -= 1) tr.insertText(replacement, results[i].from, results[i].to);
            dispatch(tr.setMeta(findKey, { current: -1 }));
          }
          return true;
        },
    };
  },
});

export function findState(editor) {
  return findKey.getState(editor.state);
}
