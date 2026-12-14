import { Node, mergeAttributes } from '@tiptap/core';

// A block that forces the next content onto a new printed page.
export const PageBreak = Node.create({
  name: 'pageBreak',
  group: 'block',
  atom: true,
  selectable: true,

  parseHTML() {
    return [{ tag: 'div[data-page-break]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return ['div', mergeAttributes(HTMLAttributes, { 'data-page-break': '', class: 'page-break' })];
  },

  addCommands() {
    return {
      setPageBreak:
        () =>
        ({ commands }) =>
          // Add an empty line after the break so typing continues below it
          // instead of replacing the selected break.
          commands.insertContent([{ type: this.name }, { type: 'paragraph' }]),
    };
  },

  addKeyboardShortcuts() {
    return {
      'Mod-Enter': () => this.editor.commands.setPageBreak(),
    };
  },
});
