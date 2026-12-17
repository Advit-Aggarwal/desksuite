// Horizontal and vertical rulers with draggable margins, like a word processor's.
// The rulers are laid out in mm, so they line up with the page at every zoom level.
import { sheetSize, MIN_TEXT_MM, cm } from './page.js';

const SIDES = {
  left: { axis: 'h', label: 'Left margin' },
  right: { axis: 'h', label: 'Right margin' },
  top: { axis: 'v', label: 'Top margin' },
  bottom: { axis: 'v', label: 'Bottom margin' },
};

export function createRulers({ horizontal, vertical, getPage, onPreview, onCommit }) {
  const tip = document.createElement('div');
  tip.className = 'ruler-tip';
  tip.hidden = true;
  document.body.append(tip);

  function build(el, axis) {
    el.replaceChildren();
    const lead = document.createElement('div');
    lead.className = 'ruler-margin lead';
    const trail = document.createElement('div');
    trail.className = 'ruler-margin trail';
    const labels = document.createElement('div');
    labels.className = 'ruler-labels';
    el.append(lead, trail, labels);
    for (const side of axis === 'h' ? ['left', 'right'] : ['top', 'bottom']) {
      const handle = document.createElement('div');
      handle.className = `ruler-handle ${side}`;
      handle.dataset.side = side;
      handle.tabIndex = 0;
      handle.setAttribute('role', 'slider');
      handle.setAttribute('aria-label', SIDES[side].label);
      el.append(handle);
      wireHandle(handle, el, side);
    }
  }

  function render() {
    const page = getPage();
    const { w, h } = sheetSize(page);
    const m = page.margins;
    layout(horizontal, 'h', w, m.left, m.right);
    layout(vertical, 'v', h, m.top, m.bottom);
  }

  // Place the margin shading, handles and centimetre numbers for one ruler.
  function layout(el, axis, length, lead, trail) {
    const pos = axis === 'h' ? 'left' : 'top';
    const size = axis === 'h' ? 'width' : 'height';
    el.style.setProperty('--origin', `${lead}mm`);
    const leadEl = el.querySelector('.ruler-margin.lead');
    const trailEl = el.querySelector('.ruler-margin.trail');
    leadEl.style[size] = `${lead}mm`;
    trailEl.style[size] = `${trail}mm`;
    const [first, second] = el.querySelectorAll('.ruler-handle');
    first.style[pos] = `${lead}mm`;
    second.style[pos] = `${length - trail}mm`;
    first.setAttribute('aria-valuetext', cm(lead));
    second.setAttribute('aria-valuetext', cm(trail));
    first.title = `${SIDES[first.dataset.side].label}: ${cm(lead)} (drag, or use the arrow keys)`;
    second.title = `${SIDES[second.dataset.side].label}: ${cm(trail)} (drag, or use the arrow keys)`;

    // Numbers count centimetres from the margin, the way rulers usually do.
    const labels = el.querySelector('.ruler-labels');
    labels.replaceChildren();
    for (let at = lead % 10; at <= length; at += 10) {
      const value = Math.round((at - lead) / 10);
      if (value === 0) continue;
      const label = document.createElement('span');
      label.textContent = String(Math.abs(value));
      label.style[pos] = `${at}mm`;
      labels.append(label);
    }
  }

  function showTip(handle, side, value) {
    const box = handle.getBoundingClientRect();
    tip.textContent = `${SIDES[side].label}: ${cm(value)}`;
    tip.hidden = false;
    if (SIDES[side].axis === 'h') {
      tip.style.left = `${box.left + box.width / 2}px`;
      tip.style.top = `${box.bottom + 8}px`;
      tip.classList.remove('side');
    } else {
      tip.style.left = `${box.right + 8}px`;
      tip.style.top = `${box.top + box.height / 2}px`;
      tip.classList.add('side');
    }
  }

  // Work out a margin from a pointer position, keeping a usable text area.
  function marginFromPointer(el, side, event) {
    const page = getPage();
    const { w, h } = sheetSize(page);
    const rect = el.getBoundingClientRect();
    const horizontalAxis = SIDES[side].axis === 'h';
    const length = horizontalAxis ? w : h;
    const fraction = horizontalAxis ? (event.clientX - rect.left) / rect.width : (event.clientY - rect.top) / rect.height;
    const at = fraction * length;
    const m = page.margins;
    const opposite = { left: m.right, right: m.left, top: m.bottom, bottom: m.top }[side];
    const raw = side === 'left' || side === 'top' ? at : length - at;
    const max = Math.min(80, length - opposite - MIN_TEXT_MM);
    return Math.round(Math.max(0, Math.min(max, raw)) * 2) / 2;
  }

  function wireHandle(handle, el, side) {
    let dragging = false;
    let latest = null;

    handle.addEventListener('pointerdown', (event) => {
      event.preventDefault();
      dragging = true;
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('dragging');
      document.body.classList.add(SIDES[side].axis === 'h' ? 'resizing-h' : 'resizing-v');
    });
    handle.addEventListener('pointermove', (event) => {
      if (!dragging) {
        return;
      }
      latest = { ...getPage().margins, [side]: marginFromPointer(el, side, event) };
      onPreview(latest);
      render();
      showTip(handle, side, latest[side]);
    });
    const finish = () => {
      if (!dragging) return;
      dragging = false;
      handle.classList.remove('dragging');
      document.body.classList.remove('resizing-h', 'resizing-v');
      tip.hidden = true;
      if (latest) onCommit(latest);
      latest = null;
    };
    handle.addEventListener('pointerup', finish);
    handle.addEventListener('pointercancel', finish);
    handle.addEventListener('mouseenter', () => !dragging && showTip(handle, side, getPage().margins[side]));
    handle.addEventListener('mouseleave', () => !dragging && (tip.hidden = true));

    // Arrow keys nudge the margin by 1 mm (5 mm with Shift).
    handle.addEventListener('keydown', (event) => {
      const grows = { left: 'ArrowRight', right: 'ArrowLeft', top: 'ArrowDown', bottom: 'ArrowUp' }[side];
      const shrinks = { left: 'ArrowLeft', right: 'ArrowRight', top: 'ArrowUp', bottom: 'ArrowDown' }[side];
      if (event.key !== grows && event.key !== shrinks) return;
      event.preventDefault();
      const page = getPage();
      const { w, h } = sheetSize(page);
      const length = SIDES[side].axis === 'h' ? w : h;
      const m = page.margins;
      const opposite = { left: m.right, right: m.left, top: m.bottom, bottom: m.top }[side];
      const step = (event.shiftKey ? 5 : 1) * (event.key === grows ? 1 : -1);
      const next = Math.max(0, Math.min(Math.min(80, length - opposite - MIN_TEXT_MM), m[side] + step));
      const margins = { ...m, [side]: Math.round(next * 10) / 10 };
      onCommit(margins);
      render();
      showTip(handle, side, margins[side]);
    });
    handle.addEventListener('blur', () => (tip.hidden = true));
  }

  build(horizontal, 'h');
  build(vertical, 'v');
  render();
  return { render };
}
