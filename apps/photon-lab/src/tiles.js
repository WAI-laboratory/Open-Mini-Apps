/**
 * Drawings of the pieces, adapted from Quantum Game's artwork (MIT License,
 * Copyright (c) 2015-2017 Piotr Migdał and Patryk Hes). Each piece is drawn in
 * a 100 × 100 box centered on 0, facing right, then turned by its rotation.
 */
import { TILES } from './optics.js';

const NS = 'http://www.w3.org/2000/svg';

export function s(tag, attrs, ...children) {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value !== null && value !== undefined && value !== false) node.setAttribute(name, String(value));
  }
  for (const child of children.flat()) if (child) node.append(child);
  return node;
}

const line = (x1, y1, x2, y2, cls) => s('line', { x1, y1, x2, y2, class: cls });

/** Vertical stripes inside a circle of radius r: a polarizer's filter. */
function stripes(r) {
  const out = [];
  for (let x = -r + 4; x < r; x += 6) {
    const half = Math.sqrt(r * r - x * x);
    out.push(line(x, -half, x, half, 'stripe'));
  }
  return out;
}

const SUGAR = [
  s('rect', { class: 'glass', width: 40, height: 35, x: -20, y: -5 }),
  s('rect', { class: 'glass-edge', fill: 'none', width: 40, height: 50, x: -20, y: -20 }),
  s('circle', { class: 'lemon', cx: 20, cy: -20, r: 10 }),
];

const DRAW = {
  Source: () => [
    s('rect', { class: 'metal metal-edge', rx: 6, x: -40, y: -14, width: 46, height: 28 }),
    s('rect', { class: 'metal', x: 4, y: -7, width: 12, height: 14 }),
    s('circle', { class: 'laser', cx: 22, cy: 0, r: 6 }),
    line(-30, 0, -6, 0, 'source-line'),
  ],
  Detector: () => [
    s('path', { class: 'wire', d: 'M18 0 a3 3 0 1 1 6 0 a3 3 0 1 0 6 0 a3 3 0 1 1 6 0' }),
    s('rect', { class: 'metal', x: -16, y: -18, width: 36, height: 36, rx: 7 }),
    line(-16, -20, -16, 20, 'window'),
    s('circle', { class: 'lamp', cx: 2, cy: 0, r: 8 }),
  ],
  DetectorFour: () => [
    s('rect', { class: 'metal', x: -18, y: -18, width: 36, height: 36, rx: 7 }),
    s('rect', { class: 'window-box', x: -18, y: -18, width: 36, height: 36, rx: 7 }),
    s('circle', { class: 'lamp', cx: 0, cy: 0, r: 8 }),
  ],
  ThinMirror: () => [s('rect', { class: 'mirror', x: -32, y: -4, width: 64, height: 8 }), line(-32, -4, 32, -4, 'gold-edge'), line(-32, 4, 32, 4, 'gold-edge')],
  ThinSplitter: () => [s('rect', { class: 'glass glass-edge', x: -32, y: -7, width: 64, height: 14 })],
  PolarizingSplitter: () => [s('rect', { class: 'glass glass-edge', x: -25, y: -25, width: 50, height: 50 }), line(-25, 25, 25, -25, 'glass-edge')],
  Polarizer: () => [s('circle', { class: 'filter', r: 25 }), stripes(25), s('circle', { class: 'metal-edge', fill: 'none', r: 25 })],
  SugarSolution: () => [s('path', { class: 'straw', d: 'M -30 -25 L -15 -35 L 10 20' }), ...SUGAR.map((n) => n.cloneNode())],
  DoubleSugarSolution: () => [
    s('path', { class: 'straw', d: 'M -35 -25 L -20 -35 L 5 20' }),
    s('path', { class: 'straw', d: 'M -25 -25 L -10 -35 L 15 20' }),
    ...SUGAR.map((n) => n.cloneNode()),
  ],
  FaradayRotator: () => [
    [-10, 0, 10, 20].map((x) => line(x, 10, x, -10, 'coil coil-back')),
    s('rect', { class: 'glass glass-edge', x: -30, y: -10, width: 60, height: 20 }),
    [-20, -10, 0, 10].map((x) => line(x, -10, x + 10, 10, 'coil')),
    line(-20, -10, -20, -25, 'coil'),
    line(20, -10, 20, -25, 'coil'),
  ],
  Glass: () => [s('rect', { class: 'glass glass-edge', x: -20, y: -20, width: 40, height: 40, rx: 5 })],
  VacuumJar: () => [
    s('rect', { class: 'glass-edge', fill: 'none', x: -20, y: -20, width: 40, height: 40, rx: 5 }),
    line(-46, -46, -20, -20, 'thin'),
    line(46, -46, 20, -20, 'thin'),
    line(-46, 46, -20, 20, 'thin'),
    line(46, 46, 20, 20, 'thin'),
  ],
  Absorber: () => [s('rect', { class: 'absorber', x: -20, y: -20, width: 40, height: 40, rx: 5 })],
  CornerCube: () => [
    s(
      'g',
      { transform: 'scale(1.2)' },
      s('path', { class: 'silver metal-edge', d: 'M 0 0 l 10 -17.3 l 10 17.3 l -10 17.3 z' }),
      s('path', { class: 'dark-silver metal-edge', d: 'M 0 0 l 10 -17.3 l -20 0 l -10 17.3 z' }),
      s('path', { class: 'dark-silver metal-edge', d: 'M 0 0 l -20 0 l 10 17.3 l 20 0 z' }),
    ),
  ],
  Rock: () => [
    s('path', { class: 'rock', d: 'M-80 -150 l-100 100 v150 l150 100 l100 -100 h100 l50 -150 l-100 -100 l-100 50 z', transform: 'scale(0.14)' }),
    s('circle', { class: 'eye', cx: -10, cy: -10, r: 7 }),
    s('circle', { class: 'iris', cx: -11, cy: -8, r: 2 }),
    s('circle', { class: 'eye', cx: 5, cy: -5, r: 7 }),
    s('circle', { class: 'iris', cx: 4, cy: -3, r: 2 }),
  ],
  Mine: () => [
    s('path', { class: 'alarm', d: 'M -20 14 v -12 a 20 20 0 0 1 40 0 v 12 z' }),
    s('rect', { class: 'metal', x: -26, y: 14, width: 52, height: 10, rx: 3 }),
    s('circle', { class: 'eye', cx: 0, cy: -2, r: 6 }),
    line(0, -30, 0, -38, 'alarm-ray'),
    line(-22, -22, -28, -28, 'alarm-ray'),
    line(22, -22, 28, -28, 'alarm-ray'),
  ],
};
DRAW.PolarizerNS = DRAW.Polarizer;
DRAW.PolarizerWE = DRAW.Polarizer;

/** Parts that show which way a piece works and don't turn with it. */
const FIXED_PART = {
  PolarizerNS: () => [s('path', { class: 'polarizer-side', d: 'M -25 0 v 10 a 25 25 0 0 0 50 0 v -10 a 25 25 0 0 1 -50 0' })],
  PolarizerWE: () => [s('path', { class: 'polarizer-side', d: 'M 0 -25 h 10 a 25 25 0 0 1 0 50 h -10 a 25 25 0 0 0 0 -50' })],
};

/** A piece as an SVG group in a 100 × 100 box centered on 0. */
export function drawTile(name, rotation = 0) {
  const type = TILES[name];
  const draw = DRAW[name];
  if (!type || !draw) return s('g');
  return s(
    'g',
    { class: `piece piece-${name}` },
    FIXED_PART[name] ? FIXED_PART[name]() : null,
    s('g', { class: 'turn', transform: `rotate(${-type.angle * rotation})` }, draw()),
  );
}

/** A standalone icon of a piece, for the tray and help. */
export function tileIcon(name, rotation = 0, extraClass = '') {
  return s('svg', { viewBox: '-50 -50 100 100', class: `tile-icon ${extraClass}`, 'aria-hidden': 'true', focusable: 'false' }, drawTile(name, rotation));
}
