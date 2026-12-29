/**
 * Daily Sense — hand-built outline icons, one family (24 px grid, 1.8 px
 * round stroke, currentColor). Decorative beside a visible text label, so
 * they are hidden from the accessibility tree.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const SHAPES = {
  time: [
    ['circle', { cx: 12, cy: 12, r: 8.5 }],
    ['path', { d: 'M12 7.5V12l3 2' }],
  ],
  half: [
    ['rect', { x: 3, y: 8.5, width: 18, height: 7, rx: 2 }],
    ['path', { d: 'M12 5.5v13' }],
  ],
  color: [
    ['circle', { cx: 12, cy: 12, r: 8.5 }],
    ['circle', { cx: 8.6, cy: 9.6, r: 1.35, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 15.4, cy: 9.6, r: 1.35, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 12, cy: 15.4, r: 1.35, fill: 'currentColor', stroke: 'none' }],
  ],
  count: [
    ['circle', { cx: 7.5, cy: 7.5, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 12, cy: 7.5, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 16.5, cy: 7.5, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 7.5, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 12, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 16.5, cy: 12, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 7.5, cy: 16.5, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 12, cy: 16.5, r: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['circle', { cx: 16.5, cy: 16.5, r: 1.4, fill: 'currentColor', stroke: 'none' }],
  ],
};

export function challengeIcon(id, { size = 18 } = {}) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('class', 'ds-icon');
  for (const [tag, attrs] of SHAPES[id] || []) {
    const shape = document.createElementNS(SVG_NS, tag);
    for (const [name, value] of Object.entries(attrs)) shape.setAttribute(name, String(value));
    svg.append(shape);
  }
  return svg;
}
