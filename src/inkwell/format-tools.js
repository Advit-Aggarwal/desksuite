// Format painter and the one-click case cycle.

const WORD_CHAR = /[\p{L}\p{N}'’_-]/u;

// The word around the cursor, for tools that act on "this word" when nothing is selected.
export function wordAround(editor) {
  const { $from } = editor.state.selection;
  const block = $from.parent;
  if (!block.isTextblock) return null;
  // One character per inline node, so string offsets line up with document positions.
  const text = block.textBetween(0, block.content.size, null, '￼');
  let start = $from.parentOffset;
  let end = start;
  while (start > 0 && WORD_CHAR.test(text[start - 1])) start -= 1;
  while (end < text.length && WORD_CHAR.test(text[end])) end += 1;
  if (start === end) return null;
  return { from: $from.start() + start, to: $from.start() + end };
}

// ---------------------------------------------------------------------------
// Format painter: copy the look of the text at the cursor, paint it onto the
// next selection (or the word clicked). Click once for one use; double-click to
// keep painting until Esc or another click on the button.
// ---------------------------------------------------------------------------

// Paragraph-level look: the style (Normal text or Heading 1-3) with its alignment and indent.
const PARAGRAPH_TYPES = new Set(['paragraph', 'heading']);
// Matches the heading sizes in inkwell.css.
const HEADING_SIZES = { 1: '22pt', 2: '16pt', 3: '13pt' };

export function createFormatPainter(editor, { onChange, notify }) {
  let format = null;
  let sticky = false;

  const setActive = (next, keep = false) => {
    format = next;
    sticky = Boolean(next) && keep;
    editor.view.dom.classList.toggle('painting', Boolean(next));
    onChange();
  };

  function capture() {
    const { state } = editor;
    const { $from, empty, from } = state.selection;
    const node = empty ? null : state.doc.nodeAt(from);
    const marks = (node?.isText ? node.marks : state.storedMarks || $from.marks()).filter((mark) => mark.type.name !== 'link');
    const block = $from.parent;
    const paragraph = PARAGRAPH_TYPES.has(block.type.name) ? { type: block.type, attrs: { ...block.attrs } } : null;
    return { marks, paragraph };
  }

  // A heading's look as text formatting, for painting it onto part of a paragraph.
  function headingLook(marks, schema) {
    const size = HEADING_SIZES[format.paragraph.attrs.level];
    if (!size) return marks;
    const style = marks.find((mark) => mark.type.name === 'textStyle');
    const sized = schema.marks.textStyle.create({ ...(style?.attrs || {}), fontSize: style?.attrs.fontSize || size });
    const result = marks.filter((mark) => mark.type.name !== 'textStyle').concat(sized);
    if (!result.some((mark) => mark.type.name === 'bold')) result.push(schema.marks.bold.create());
    return result;
  }

  // Text formatting goes on exactly the selected text. The paragraph style
  // (Normal text or a heading, with alignment and indent) changes only for
  // paragraphs the selection covers from start to end, as in Word.
  function paint({ from, to }) {
    if (!format) return;
    const { marks, paragraph } = format;
    editor
      .chain()
      .focus()
      .command(({ tr, state }) => {
        state.doc.nodesBetween(from, to, (node, pos) => {
          if (!node.isTextblock) return true;
          const start = pos + 1;
          const end = pos + node.nodeSize - 1;
          const segFrom = Math.max(from, start);
          const segTo = Math.min(to, end);
          const whole = from <= start && to >= end && end > start;
          let paintMarks = marks;
          if (whole && paragraph && PARAGRAPH_TYPES.has(node.type.name)) {
            // Only where that style is allowed (a list item must start with normal text, for example).
            const $pos = tr.doc.resolve(pos);
            const index = $pos.index();
            if ($pos.parent.canReplaceWith(index, index + 1, paragraph.type)) {
              const attrs = {};
              for (const name of Object.keys(paragraph.type.spec.attrs || {})) {
                attrs[name] = name in paragraph.attrs ? paragraph.attrs[name] : node.attrs[name];
              }
              tr.setNodeMarkup(pos, paragraph.type, attrs);
            } else if (paragraph.type.name === 'heading') {
              paintMarks = headingLook(marks, state.schema);
            }
          } else if (paragraph?.type.name === 'heading' && !(node.type === paragraph.type && node.attrs.level === paragraph.attrs.level)) {
            paintMarks = headingLook(marks, state.schema);
          }
          if (segTo > segFrom) {
            // Links stay where they are; every other text style is replaced.
            for (const type of Object.values(state.schema.marks)) {
              if (type.name !== 'link') tr.removeMark(segFrom, segTo, type);
            }
            for (const mark of paintMarks) tr.addMark(segFrom, segTo, mark);
          }
          return false;
        });
        return true;
      })
      .run();
  }

  // Paint once the mouse is released, so a drag selects first.
  editor.view.dom.addEventListener('mouseup', () => {
    if (!format) return;
    setTimeout(() => {
      const { from, to, empty } = editor.state.selection;
      const range = empty ? wordAround(editor) : { from, to };
      if (!range) return;
      paint(range);
      if (!sticky) setActive(null);
    }, 0);
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && format) setActive(null);
  });

  return {
    get active() {
      return Boolean(format);
    },
    get sticky() {
      return sticky;
    },
    // Button click: start (one use) or stop.
    toggle() {
      if (format) {
        setActive(null);
        return;
      }
      setActive(capture());
      notify('Format copied. Select text to paint it on. Esc cancels.');
    },
    // Button double-click: keep painting until stopped.
    keep() {
      setActive(capture(), true);
      notify('Format painter stays on. Press Esc or click the brush to stop.');
    },
    stop: () => setActive(null),
  };
}

// ---------------------------------------------------------------------------
// Case cycle: each click moves the selection (or the word at the cursor) to the
// next of five cases, skipping any that would not change the text.
// ---------------------------------------------------------------------------

export const CASE_CYCLE = [
  ['sentence', 'Sentence case'],
  ['lower', 'lowercase'],
  ['upper', 'UPPERCASE'],
  ['title', 'Capitalize Each Word'],
  ['toggle', 'tOGGLE cASE'],
];

let lastCycle = null;

export function cycleCase(editor) {
  let { from, to, empty } = editor.state.selection;
  if (empty) {
    const word = wordAround(editor);
    if (!word) return null;
    ({ from, to } = word);
    editor.commands.setTextSelection(word);
  }
  const before = editor.state.doc.textBetween(from, to, '\n');
  const continuing = lastCycle && lastCycle.from === from && lastCycle.to === to && lastCycle.text === before;
  let index = continuing ? lastCycle.index : -1;
  for (let step = 0; step < CASE_CYCLE.length; step += 1) {
    index = (index + 1) % CASE_CYCLE.length;
    editor.chain().focus().changeCase(CASE_CYCLE[index][0]).run();
    const after = editor.state.doc.textBetween(from, to, '\n');
    if (after !== before) {
      lastCycle = { from, to, index, text: after };
      return CASE_CYCLE[index][1];
    }
  }
  return null;
}
