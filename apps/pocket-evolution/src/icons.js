/**
 * Pocket Evolution — a small set of original line icons.
 * All icons are built as SVG nodes in the page; nothing is loaded remotely.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICONS = {
  play: [{ tag: 'path', d: 'M8.6 5.4v13.2L18.8 12z', fill: 'currentColor', stroke: 'none' }],
  pause: [
    { tag: 'rect', x: 7.2, y: 5, width: 3.4, height: 14, rx: 1.5, fill: 'currentColor', stroke: 'none' },
    { tag: 'rect', x: 13.4, y: 5, width: 3.4, height: 14, rx: 1.5, fill: 'currentColor', stroke: 'none' },
  ],
  tools: [
    { tag: 'path', d: 'M4 19.5c3.7.2 5.1-2.9 7.1-5.5c1.3-1.7 2.1-3 3.8-4.6' },
    { tag: 'path', d: 'M14.2 5.2c1.2-1.2 3-1.1 4.2 0c1.2 1.2 1.2 3 0 4.2s-3 1.2-4.2 0c-1.1-1.2-1.2-2.9 0-4.2z' },
    { tag: 'path', d: 'M4.2 18.1l1.7 1.7' },
  ],
  dna: [
    { tag: 'path', d: 'M8 3.6c0 5.2 8 3.4 8 8.4s-8 3.2-8 8.4' },
    { tag: 'path', d: 'M16 3.6c0 5.2-8 3.4-8 8.4s8 3.2 8 8.4' },
    { tag: 'path', d: 'M9.4 7.2h5.2M9.6 11.9h4.8M9.4 16.7h5.2' },
  ],
  plus: [{ tag: 'path', d: 'M12 5v14M5 12h14' }],
  minus: [{ tag: 'path', d: 'M5 12h14' }],
  chart: [
    { tag: 'path', d: 'M4 19.2h16' },
    { tag: 'path', d: 'M6.5 16.2v-4.6M11 16.2V7.4M15.5 16.2v-6.9M20 16.2V4.9' },
  ],
  globe: [
    { tag: 'circle', cx: 12, cy: 12, r: 8.2 },
    { tag: 'path', d: 'M3.8 12h16.4M12 3.8c2.3 2.4 3.5 5.2 3.5 8.2s-1.2 5.8-3.5 8.2M12 3.8C9.7 6.2 8.5 9 8.5 12s1.2 5.8 3.5 8.2' },
  ],
  menu: [{ tag: 'path', d: 'M5 7.5h14M5 12h14M5 16.5h14' }],
  close: [{ tag: 'path', d: 'M6 6l12 12M18 6L6 18' }],
  chevronDown: [{ tag: 'path', d: 'M6.5 9.5l5.5 5.5l5.5-5.5' }],
  chevronRight: [{ tag: 'path', d: 'M9.5 6.5l5.5 5.5l-5.5 5.5' }],
  target: [
    { tag: 'circle', cx: 12, cy: 12, r: 7.2 },
    { tag: 'circle', cx: 12, cy: 12, r: 2.2 },
    { tag: 'path', d: 'M12 2.6v3M12 18.4v3M2.6 12h3M18.4 12h3' },
  ],
  trash: [
    { tag: 'path', d: 'M5.5 7.2h13M9.2 7.2V5.4c0-.9.7-1.6 1.6-1.6h2.4c.9 0 1.6.7 1.6 1.6v1.8M7.4 7.2l.8 12c.1 1 .9 1.7 1.9 1.7h3.8c1 0 1.8-.7 1.9-1.7l.8-12' },
    { tag: 'path', d: 'M10 11v6M14 11v6' },
  ],
  download: [
    { tag: 'path', d: 'M12 3.8v11.4M7.6 11l4.4 4.4l4.4-4.4' },
    { tag: 'path', d: 'M4.5 18.8h15' },
  ],
  upload: [
    { tag: 'path', d: 'M12 15.2V3.8M7.6 8.2L12 3.8l4.4 4.4' },
    { tag: 'path', d: 'M4.5 18.8h15' },
  ],
  copy: [
    { tag: 'rect', x: 8.2, y: 8.2, width: 11.2, height: 11.2, rx: 2.2 },
    { tag: 'path', d: 'M5.8 15.8H5.2c-1 0-1.7-.8-1.7-1.7V5.2c0-1 .8-1.7 1.7-1.7h8.9c1 0 1.7.8 1.7 1.7v.6' },
  ],
  image: [
    { tag: 'rect', x: 3.8, y: 4.8, width: 16.4, height: 14.4, rx: 2.6 },
    { tag: 'circle', cx: 8.6, cy: 9.4, r: 1.4 },
    { tag: 'path', d: 'M4.6 16.2l4.1-4.1l3.3 3.3l2.6-2.5l4.6 4.2' },
  ],
  reset: [
    { tag: 'path', d: 'M19.2 8.1A8.2 8.2 0 1 0 20 12' },
    { tag: 'path', d: 'M20 4.5V9h-4.5' },
  ],
  clock: [
    { tag: 'circle', cx: 12, cy: 12, r: 8.4 },
    { tag: 'path', d: 'M12 7.2V12l3.3 2' },
  ],
  sun: [
    { tag: 'circle', cx: 12, cy: 12, r: 3.8 },
    { tag: 'path', d: 'M12 2.6v2.1M12 19.3v2.1M4.4 4.4l1.5 1.5M18.1 18.1l1.5 1.5M2.6 12h2.1M19.3 12h2.1M4.4 19.6l1.5-1.5M18.1 5.9l1.5-1.5' },
  ],
  drop: [{ tag: 'path', d: 'M12 3.2c3.1 3.6 5.7 6.7 5.7 9.6a5.7 5.7 0 0 1-11.4 0c0-2.9 2.6-6 5.7-9.6z' }],
  mountain: [{ tag: 'path', d: 'M3.2 19.2L9 7.8l3.4 6.1l2.3-3.8l6.1 9.1z' }],
  tree: [
    { tag: 'path', d: 'M12 3.2l5.1 6.7h-3.2l4.1 5.1H5.9l4.1-5.1H6.9z' },
    { tag: 'path', d: 'M12 15v5.2M9.4 20.2h5.2' },
  ],
  sprout: [
    { tag: 'path', d: 'M12 20.4V10.6' },
    { tag: 'path', d: 'M12 12.2c-3.8 0-6.4-2.3-6.4-6.1c3.8 0 6.4 2.3 6.4 6.1z' },
    { tag: 'path', d: 'M12 10.6c0-3.4 2.3-5.6 5.7-5.6c0 3.4-2.3 5.6-5.7 5.6z' },
  ],
  eraser: [
    { tag: 'path', d: 'M4.1 15.8l7.9-9.2c.7-.8 1.9-.9 2.7-.2l3.1 2.7c.8.7.9 1.9.2 2.7l-5.8 6.7H7.4z' },
    { tag: 'path', d: 'M11.2 19.2h8.5' },
    { tag: 'path', d: 'M9.1 10.8l6.3 5.4' },
  ],
  flame: [{ tag: 'path', d: 'M12.2 2.8c.5 3.4-3.7 4.7-3.7 8.2c0 1.2.5 2.3 1.4 3c0-2 1.8-2.8 2.6-4.6c2.5 2.2 4 4 4 6.2a6.1 6.1 0 0 1-12.2 0c0-4.2 3.9-6.7 4.5-10.8z' }],
  snow: [
    { tag: 'path', d: 'M12 2.8v18.4M4 7.2l16 9.6M20 7.2L4 16.8' },
    { tag: 'path', d: 'M9.4 4.4L12 6.9l2.6-2.5M9.4 19.6L12 17.1l2.6 2.5' },
  ],
  virus: [
    { tag: 'circle', cx: 12, cy: 12, r: 5.3 },
    { tag: 'path', d: 'M12 3.1v3M12 17.9v3M3.1 12h3M17.9 12h3M5.7 5.7l2.1 2.1M16.2 16.2l2.1 2.1M18.3 5.7l-2.1 2.1M7.8 16.2l-2.1 2.1' },
    { tag: 'circle', cx: 10.4, cy: 10.6, r: 0.8, fill: 'currentColor', stroke: 'none' },
    { tag: 'circle', cx: 13.6, cy: 13.1, r: 0.8, fill: 'currentColor', stroke: 'none' },
  ],
  meteor: [
    { tag: 'circle', cx: 15.5, cy: 8.7, r: 4.2 },
    { tag: 'path', d: 'M10.8 13.1L3.2 20.7M8.1 8.9L3.6 6.7M14.4 4.2l-.5-3M18.8 12.9l2.7 1.6' },
  ],
  leaf: [
    { tag: 'path', d: 'M19.4 4.4C11.6 4.8 6.2 8.4 6.2 14c0 3 2.2 5.2 5 5.2c5.5 0 8.2-6.4 8.2-14.8z' },
    { tag: 'path', d: 'M4.4 20.2c2.8-5 6.4-8.1 11.6-10.2' },
  ],
  eye: [
    { tag: 'path', d: 'M2.8 12c2.2-4 5.3-6 9.2-6s7 2 9.2 6c-2.2 4-5.3 6-9.2 6s-7-2-9.2-6z' },
    { tag: 'circle', cx: 12, cy: 12, r: 2.8 },
  ],
  shield: [
    { tag: 'path', d: 'M12 3.2l7.2 2.6v5.4c0 4.3-2.8 7.6-7.2 9.6c-4.4-2-7.2-5.3-7.2-9.6V5.8z' },
    { tag: 'path', d: 'M9.1 12l2 2l3.8-4.1' },
  ],
  thermometer: [
    { tag: 'path', d: 'M10.1 13.7V5.5a2.4 2.4 0 0 1 4.8 0v8.2a4.9 4.9 0 1 1-4.8 0z' },
    { tag: 'path', d: 'M12.5 9.2v6.4' },
  ],
  speed: [
    { tag: 'path', d: 'M4.2 17.3a8.5 8.5 0 1 1 15.6 0' },
    { tag: 'path', d: 'M12 12.7l4.1-3.4' },
    { tag: 'circle', cx: 12, cy: 13, r: 1.4, fill: 'currentColor', stroke: 'none' },
  ],
  check: [{ tag: 'path', d: 'M4.8 12.4l4.6 4.5L19.2 6.7' }],
  arrowRight: [{ tag: 'path', d: 'M4.2 12h15.2M13.2 5.8L19.4 12l-6.2 6.2' }],
  dots: [
    { tag: 'circle', cx: 6, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' },
    { tag: 'circle', cx: 12, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' },
    { tag: 'circle', cx: 18, cy: 12, r: 1.2, fill: 'currentColor', stroke: 'none' },
  ],
  edit: [
    { tag: 'path', d: 'M4.6 19.4l.9-4.2L15.8 4.9c.8-.8 2.1-.8 2.9 0l.4.4c.8.8.8 2.1 0 2.9L8.8 18.5z' },
    { tag: 'path', d: 'M14.4 6.3l3.3 3.3M4.8 15.4l3.8 3.8' },
  ],
  settings: [
    { tag: 'circle', cx: 12, cy: 12, r: 3.2 },
    { tag: 'path', d: 'M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M18.5 5.5l-1.7 1.7M7.2 16.8l-1.7 1.7' },
  ],
  camera: [
    { tag: 'path', d: 'M4 8.4h3.1l1.4-2h7l1.4 2H20a1.4 1.4 0 0 1 1.4 1.4v8.2A1.4 1.4 0 0 1 20 19.4H4a1.4 1.4 0 0 1-1.4-1.4V9.8A1.4 1.4 0 0 1 4 8.4z' },
    { tag: 'circle', cx: 12, cy: 13.4, r: 3.1 },
  ],
  share: [
    { tag: 'circle', cx: 6.2, cy: 12, r: 2.2 },
    { tag: 'circle', cx: 17.8, cy: 6, r: 2.2 },
    { tag: 'circle', cx: 17.8, cy: 18, r: 2.2 },
    { tag: 'path', d: 'M8.2 10.9l7.6-3.8M8.2 13.1l7.6 3.8' },
  ],
  book: [
    { tag: 'path', d: 'M4.2 5.2c3.1-.7 5.5-.2 7.8 1.2c2.3-1.4 4.7-1.9 7.8-1.2v13.6c-3.1-.7-5.5-.2-7.8 1.2c-2.3-1.4-4.7-1.9-7.8-1.2z' },
    { tag: 'path', d: 'M12 6.4v13.6' },
  ],
  info: [
    { tag: 'circle', cx: 12, cy: 12, r: 8.4 },
    { tag: 'path', d: 'M12 10.8v5.2' },
    { tag: 'circle', cx: 12, cy: 7.9, r: 0.9, fill: 'currentColor', stroke: 'none' },
  ],
  lock: [
    { tag: 'rect', x: 5.2, y: 10.2, width: 13.6, height: 10, rx: 2.4 },
    { tag: 'path', d: 'M8.2 10.2V7.8a3.8 3.8 0 0 1 7.6 0v2.4' },
  ],
  sparkle: [
    { tag: 'path', d: 'M12 2.8l1.5 5.3l5.3 1.5l-5.3 1.5L12 16.4l-1.5-5.3L5.2 9.6l5.3-1.5z' },
    { tag: 'path', d: 'M18.6 15.2l.7 2.1l2.1.7l-2.1.7l-.7 2.1l-.7-2.1l-2.1-.7l2.1-.7z' },
  ],
  map: [
    { tag: 'path', d: 'M3.6 6.5l5.5-2.4v13.4l-5.5 2.4zM9.1 4.1l5.8 2.4v13.4l-5.8-2.4zM14.9 6.5l5.5-2.4v13.4l-5.5 2.4z' },
  ],
  pulse: [
    { tag: 'path', d: 'M2.8 12h4.1l2-4.6l3.8 9.4l2.4-5.2l1.7 2.4h4.4' },
  ],
};

export function icon(name, size = 20, className = '') {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  if (className) svg.setAttribute('class', className);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.65');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const shapes = ICONS[name] || ICONS.sparkle;
  for (const shape of shapes) {
    const node = document.createElementNS(SVG_NS, shape.tag);
    for (const [key, value] of Object.entries(shape)) {
      if (key === 'tag') continue;
      node.setAttribute(key, String(value));
    }
    svg.append(node);
  }
  return svg;
}

export function iconNames() {
  return Object.keys(ICONS);
}
