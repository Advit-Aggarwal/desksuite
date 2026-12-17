// Page setup: size, orientation and margins (all in millimetres).

export const PAGE_SIZES = {
  A4: { w: 210, h: 297, label: 'A4' },
  Letter: { w: 215.9, h: 279.4, label: 'Letter' },
};

export const MARGIN_PRESETS = {
  normal: { top: 25.4, right: 25.4, bottom: 25.4, left: 25.4, label: 'Normal' },
  narrow: { top: 12.7, right: 12.7, bottom: 12.7, left: 12.7, label: 'Narrow' },
  wide: { top: 25.4, right: 50.8, bottom: 25.4, left: 50.8, label: 'Wide' },
};

// The text area never gets narrower or shorter than this.
export const MIN_TEXT_MM = 40;

const round = (value) => Math.round(value * 10) / 10;

export function normalisePage(page) {
  const size = PAGE_SIZES[page?.size] ? page.size : 'A4';
  const orientation = page?.orientation === 'landscape' ? 'landscape' : 'portrait';
  let margins = page?.margins;
  if (typeof margins === 'string') margins = MARGIN_PRESETS[margins];
  if (!margins || typeof margins !== 'object') margins = MARGIN_PRESETS.normal;
  const clamp = (value) => {
    const number = Number(value);
    return Number.isFinite(number) ? round(Math.min(80, Math.max(0, number))) : 25.4;
  };
  return {
    size,
    orientation,
    margins: { top: clamp(margins.top), right: clamp(margins.right), bottom: clamp(margins.bottom), left: clamp(margins.left) },
  };
}

// Width and height of the sheet in mm, after orientation.
export function sheetSize(page) {
  const { w, h } = PAGE_SIZES[page.size];
  return page.orientation === 'landscape' ? { w: h, h: w } : { w, h };
}

// The preset these margins match, or null for custom margins.
export function marginPreset(margins) {
  for (const [name, preset] of Object.entries(MARGIN_PRESETS)) {
    if (['top', 'right', 'bottom', 'left'].every((side) => Math.abs(preset[side] - margins[side]) < 0.05)) return name;
  }
  return null;
}

export function describePage(page) {
  const preset = marginPreset(page.margins);
  const margins = preset ? `${MARGIN_PRESETS[preset].label} margins` : 'Custom margins';
  const orientation = page.orientation === 'landscape' ? 'Landscape' : 'Portrait';
  return `${PAGE_SIZES[page.size].label} · ${orientation} · ${margins}`;
}

export const cm = (mm) => `${(mm / 10).toFixed(2)} cm`;
