// Ribbon building blocks shared by the DeskSuite apps: toolbar buttons, drop-downs,
// colour buttons, the popover they open, and menus. Styles are in ribbon.css.
import { icon, el } from './ui.js';

// Functions that bring each control up to date with the current selection.
export const updaters = [];
export function refreshControls() {
  for (const update of updaters) update();
}

// Called after a drop-down changes, so typing can carry on where it was.
let afterChange = () => {};
export function onControlChange(callback) {
  afterChange = callback;
}

export function tool({ label, iconDef, shortcut, run, active, enabled, text }) {
  const button = el('button', {
    class: `tool${text ? ' labelled' : ''}`,
    type: 'button',
    title: shortcut ? `${label} (${shortcut})` : label,
    'aria-label': label,
  });
  if (iconDef) button.append(icon(iconDef, 17));
  if (text) button.append(el('span', { text }));
  // Keep focus (and the selection) where it is when a button is pressed.
  button.addEventListener('mousedown', (event) => event.preventDefault());
  button.addEventListener('click', () => run(button));
  if (active || enabled) {
    updaters.push(() => {
      if (active) button.setAttribute('aria-pressed', String(Boolean(active())));
      if (enabled) button.disabled = !enabled();
    });
  }
  return button;
}

export function select({ label, className, options, onChange, current }) {
  const node = el('select', { class: `select ${className}`, 'aria-label': label, title: label });
  for (const [value, text] of options) node.append(el('option', { value, text }));
  node.addEventListener('change', () => {
    onChange(node.value);
    afterChange();
  });
  if (current) {
    updaters.push(() => {
      const value = current();
      if (value != null && [...node.options].some((option) => option.value === value)) {
        node.value = value;
      } else if (value != null) {
        let extra = node.querySelector('option[data-extra]');
        if (!extra) {
          extra = el('option', { 'data-extra': '' });
          node.prepend(extra);
        }
        extra.value = value;
        extra.textContent = value;
        node.value = value;
      }
    });
  }
  return node;
}

export const group = (...children) => el('div', { class: 'group' }, ...children);
export const divider = () => el('span', { class: 'divider', 'aria-hidden': 'true' });

// ---- Popover ----

const popover = document.getElementById('popover');
let popoverOwner = null;

export function openPopover(anchor, content, label) {
  if (popoverOwner === anchor && !popover.hidden) {
    closePopover();
    return;
  }
  popover.replaceChildren(content);
  popover.setAttribute('aria-label', label);
  popover.hidden = false;
  popoverOwner = anchor;
  const box = anchor.getBoundingClientRect();
  place(box.left, box.bottom + 6);
}

// Open at a point, e.g. where the pointer was right-clicked.
export function openPopoverAt(x, y, content, label) {
  popover.replaceChildren(content);
  popover.setAttribute('aria-label', label);
  popover.hidden = false;
  popoverOwner = null;
  place(x, y);
}

function place(x, y) {
  const width = popover.offsetWidth;
  const height = popover.offsetHeight;
  popover.style.left = `${Math.max(8, Math.min(x, window.innerWidth - width - 8))}px`;
  popover.style.top = `${Math.max(8, Math.min(y, window.innerHeight - height - 8))}px`;
}

export function closePopover() {
  popover.hidden = true;
  popoverOwner = null;
}

export const popoverOpen = () => !popover.hidden;

document.addEventListener('mousedown', (event) => {
  if (!popover.hidden && !popover.contains(event.target) && !popoverOwner?.contains(event.target)) closePopover();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !popover.hidden) {
    closePopover();
    afterChange();
  }
});

const keepFocus = (node) => {
  node.addEventListener('mousedown', (event) => event.preventDefault());
  return node;
};

export function colourPicker({ title, colours, current, apply, reset, resetLabel }) {
  const swatches = el('div', { class: 'swatches' });
  for (const colour of colours) {
    const swatch = keepFocus(el('button', {
      class: 'swatch',
      type: 'button',
      title: colour,
      'aria-label': `Use ${colour}`,
      'aria-pressed': String(current === colour),
      onclick: () => {
        apply(colour);
        closePopover();
        afterChange();
      },
    }));
    swatch.style.setProperty('--c', colour);
    swatches.append(swatch);
  }
  const resetButton = keepFocus(el('button', {
    class: 'btn reset',
    type: 'button',
    text: resetLabel,
    onclick: () => {
      reset();
      closePopover();
      afterChange();
    },
  }));
  return el('div', {}, el('p', { class: 'popover-title', text: title }), swatches, resetButton);
}

export function colourTool({ label, iconDef, text, colours, title, getColour, apply, reset, resetLabel, fallback }) {
  const button = tool({
    label,
    iconDef,
    text,
    run: (anchor) => openPopover(anchor, colourPicker({ title, colours, current: getColour(), apply, reset, resetLabel }), title),
  });
  button.classList.add('swatch-tool');
  button.append(el('span', { class: 'stripe', 'aria-hidden': 'true' }));
  updaters.push(() => button.style.setProperty('--stripe', getColour() || fallback));
  return button;
}

// A list of choices: [label, action, hint?, iconDef?] or '-' for a separator.
export function menu(items, { title } = {}) {
  const list = el('div', { class: 'menu-list context-menu', role: 'menu' });
  for (const item of items) {
    if (!item) continue;
    if (item === '-') {
      list.append(el('div', { class: 'menu-sep', role: 'separator' }));
      continue;
    }
    const [label, action, hint, iconDef, disabled] = item;
    const button = keepFocus(el('button', {
      class: 'menu-item',
      type: 'button',
      role: 'menuitem',
      disabled: disabled ? '' : null,
    },
    el('span', { class: 'menu-icon', 'aria-hidden': 'true' }, iconDef ? icon(iconDef, 15) : null),
    el('span', { class: 'menu-label', text: label }),
    hint ? el('span', { class: 'menu-sample', text: hint }) : null));
    button.addEventListener('click', () => {
      closePopover();
      action();
      afterChange();
    });
    list.append(button);
  }
  return title ? el('div', {}, el('p', { class: 'popover-title', text: title }), list) : list;
}
