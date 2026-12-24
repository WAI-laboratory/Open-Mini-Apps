/**
 * Photon Lab physics: a port of Quantum Game's optics engine to plain ES modules
 * with no dependencies. MIT License, Copyright (c) 2015-2017 Piotr Migdał and
 * Patryk Hes (https://github.com/stared/quantum-game).
 *
 * A photon's state is a list of amplitudes. Each entry sits on a board square
 * (i to the right, j downward) and has a "to" key: its direction (> ^ < v)
 * followed by its polarization (- or |). Every optical element is a sparse
 * complex matrix from incoming keys to outgoing keys.
 */

export const TAU = 2 * Math.PI;
export const EPSILON = 1e-5;
export const EPSILON_DETECTION = 0.01;
export const MAX_ITERATIONS = 1000;

export const DIRECTIONS = ['>', '^', '<', 'v'];
export const POLARIZATIONS = ['-', '|'];
export const VELOCITY_I = { '>': 1, '^': 0, '<': -1, v: 0 };
export const VELOCITY_J = { '>': 0, '^': -1, '<': 0, v: 1 };

const range = (n) => Array.from({ length: n }, (_, k) => k);

// MARK: - Sparse complex tensors: Map<from, Map<to, {re, im}>>

function fromObject(object) {
  const map = new Map();
  for (const [key, inner] of Object.entries(object)) map.set(key, new Map(Object.entries(inner)));
  return map;
}

function product(a, b) {
  const out = new Map();
  for (const [k1, v1] of a) {
    for (const [k2, v2] of b) {
      const inner = new Map();
      for (const [i1, w1] of v1) {
        for (const [i2, w2] of v2) {
          inner.set(`${i1}${i2}`, { re: w1.re * w2.re - w1.im * w2.im, im: w1.re * w2.im + w1.im * w2.re });
        }
      }
      out.set(`${k1}${k2}`, inner);
    }
  }
  return out;
}

const byConstant = (t, z) => product(t, fromObject({ '': { '': { re: z.re, im: z.im } } }));

function sum(a, b) {
  const out = new Map();
  for (const key of new Set([...a.keys(), ...b.keys()])) {
    const inner = new Map();
    for (const source of [a.get(key), b.get(key)]) {
      if (!source) continue;
      for (const [to, value] of source) {
        const existing = inner.get(to);
        inner.set(to, existing ? { re: existing.re + value.re, im: existing.im + value.im } : { re: value.re, im: value.im });
      }
    }
    out.set(key, inner);
  }
  return out;
}

const sumList = (list) => list.reduce((acc, t) => sum(acc, t));

function fill(keys, value) {
  const out = new Map();
  for (const key of keys) out.set(key, new Map([[key, { ...value }]]));
  return out;
}

// MARK: - Direction

const directionToAngle = (d) => ({ '>': 0, '^': 90, '<': 180, v: 270 })[d];
const angleToDirection = (a) => ({ 0: '>', 90: '^', 180: '<', 270: 'v' })[a];
const pointReflection = (d) => angleToDirection((directionToAngle(d) + 180) % 360);
/** Reflection off a plane at rotation × 45° (- / | \). */
export const planeReflection = (d, rotation) => angleToDirection((2 * rotation * 45 - directionToAngle(d) + 360) % 360);

function directionTensor(build) {
  const object = {};
  DIRECTIONS.forEach((from, index) => {
    object[from] = build(from, index) || {};
  });
  return fromObject(object);
}

const direction = {
  identity: fill(DIRECTIONS, { re: 1, im: 0 }),
  zero: fill(DIRECTIONS, { re: 0, im: 0 }),
  cube: directionTensor((from) => ({ [pointReflection(from)]: { re: 1, im: 0 } })),
  mirror: range(4).map((rotation) =>
    directionTensor((from) => {
      const to = planeReflection(from, rotation);
      return from === to ? {} : { [to]: { re: 1, im: 0 } };
    }),
  ),
  diode: range(4).map((rotation) => directionTensor((from) => (from === DIRECTIONS[rotation] ? { [from]: { re: 1, im: 0 } } : {}))),
  absorbOneDirReflectOther: range(4).map((rotation) =>
    directionTensor((from, index) => (rotation !== index ? { [pointReflection(from)]: { re: 1, im: 0 } } : {})),
  ),
};

// MARK: - Polarization

const polarization = {
  identity: fill(POLARIZATIONS, { re: 1, im: 0 }),
  zero: fill(POLARIZATIONS, { re: 0, im: 0 }),
  reflectPhaseFromDenser: fromObject({ '-': { '-': { re: 1, im: 0 } }, '|': { '|': { re: -1, im: 0 } } }),
  rotation: (alpha) =>
    fromObject({
      '-': { '-': { re: Math.cos(alpha), im: 0 }, '|': { re: Math.sin(alpha), im: 0 } },
      '|': { '-': { re: -Math.sin(alpha), im: 0 }, '|': { re: Math.cos(alpha), im: 0 } },
    }),
  projection: (alpha) =>
    fromObject({
      '-': { '-': { re: Math.cos(alpha) ** 2, im: 0 }, '|': { re: Math.cos(alpha) * Math.sin(alpha), im: 0 } },
      '|': { '-': { re: Math.cos(alpha) * Math.sin(alpha), im: 0 }, '|': { re: Math.sin(alpha) ** 2, im: 0 } },
    }),
  globalPhase: (phi) => fill(POLARIZATIONS, { re: Math.cos(phi), im: Math.sin(phi) }),
  globalAbsorption: (transmission) => fill(POLARIZATIONS, { re: Math.sqrt(transmission), im: 0 }),
};

// MARK: - Optical elements

const identity = product(direction.identity, polarization.identity);
const zero = product(direction.zero, polarization.zero);
const pipes = [
  product(sum(direction.diode[0], direction.diode[2]), polarization.identity),
  product(sum(direction.diode[1], direction.diode[3]), polarization.identity),
];

/** The angle of a polarizer as seen by light moving in direction `lightDirection`. */
const covariantAngle = (elementRotation, lightDirection) =>
  ((1 - (lightDirection & 2)) * (1 - 2 * (lightDirection & 1)) * (-elementRotation - 2 * lightDirection) * TAU) / 8;

const thinMirror = range(4).map((r) => product(direction.mirror[r], polarization.reflectPhaseFromDenser));

function polarizerFor(rotation, axes) {
  return sumList(
    direction.diode.map((go, i) => product(go, axes.includes(i) ? polarization.projection(covariantAngle(rotation, i)) : polarization.zero)),
  );
}

export const TRANSITIONS = {
  identity,
  zero,
  detector: range(4).map((r) => product(direction.absorbOneDirReflectOther[r], polarization.reflectPhaseFromDenser)),
  cornerCube: product(direction.cube, polarization.identity),
  thinMirror,
  thinSplitter: range(4).map((r) =>
    sum(byConstant(r % 2 === 1 ? identity : pipes[(r / 2 + 1) % 2], { re: Math.SQRT1_2, im: 0 }), byConstant(thinMirror[r], { re: 0, im: -Math.SQRT1_2 })),
  ),
  polarizingSplitter: range(2).map((rotation) => {
    const mirrorRotation = 2 * rotation + 1;
    const object = {};
    for (const d of DIRECTIONS) {
      object[`${d}-`] = { [`${d}-`]: { re: 1, im: 0 } };
      object[`${d}|`] = { [`${planeReflection(d, mirrorRotation)}|`]: { re: 1, im: 0 } };
    }
    return fromObject(object);
  }),
  glass: product(direction.identity, polarization.globalPhase(TAU / 4)),
  vacuumJar: product(direction.identity, polarization.globalPhase(-TAU / 4)),
  absorber: product(direction.identity, polarization.globalAbsorption(0.5)),
  sugarSolution: product(direction.identity, polarization.rotation(TAU / 8)),
  doubleSugarSolution: product(direction.identity, polarization.rotation(TAU / 4)),
  polarizer: range(4).map((r) => polarizerFor(r, [0, 1, 2, 3])),
  polarizerNS: range(4).map((r) => polarizerFor(r, [1, 3])),
  polarizerWE: range(4).map((r) => polarizerFor(r, [0, 2])),
  faradayRotator: range(4).map((r) =>
    sum(product(direction.diode[r], polarization.rotation(TAU / 8)), product(direction.diode[(r + 2) % 4], polarization.rotation(-TAU / 8))),
  ),
};

/**
 * The pieces. `maxRotation` is how many orientations a piece has; `angle` is
 * how far (counterclockwise, in degrees) one turn rotates its drawing.
 */
export const TILES = {
  Source: { maxRotation: 4, angle: 90, transition: () => zero, source: true },
  Detector: { maxRotation: 4, angle: 90, transition: (r) => TRANSITIONS.detector[r], detector: true },
  DetectorFour: { maxRotation: 1, angle: 0, transition: () => zero, detector: true },
  ThinMirror: { maxRotation: 4, angle: 45, transition: (r) => TRANSITIONS.thinMirror[r] },
  ThinSplitter: { maxRotation: 4, angle: 45, transition: (r) => TRANSITIONS.thinSplitter[r] },
  PolarizingSplitter: { maxRotation: 2, angle: 90, transition: (r) => TRANSITIONS.polarizingSplitter[r] },
  Polarizer: { maxRotation: 4, angle: 45, transition: (r) => TRANSITIONS.polarizer[r] },
  PolarizerNS: { maxRotation: 4, angle: 45, transition: (r) => TRANSITIONS.polarizerNS[r] },
  PolarizerWE: { maxRotation: 4, angle: 45, transition: (r) => TRANSITIONS.polarizerWE[r] },
  SugarSolution: { maxRotation: 1, angle: 0, transition: () => TRANSITIONS.sugarSolution },
  DoubleSugarSolution: { maxRotation: 1, angle: 0, transition: () => TRANSITIONS.doubleSugarSolution },
  FaradayRotator: { maxRotation: 4, angle: 90, transition: (r) => TRANSITIONS.faradayRotator[r] },
  Glass: { maxRotation: 1, angle: 0, transition: () => TRANSITIONS.glass },
  VacuumJar: { maxRotation: 1, angle: 0, transition: () => TRANSITIONS.vacuumJar },
  Absorber: { maxRotation: 1, angle: 0, transition: () => TRANSITIONS.absorber },
  CornerCube: { maxRotation: 1, angle: 0, transition: () => TRANSITIONS.cornerCube },
  Rock: { maxRotation: 1, angle: 0, transition: () => zero },
  Mine: { maxRotation: 1, angle: 0, transition: () => zero, alarm: true },
};

// MARK: - Simulation

const intensity = (z) => z.re * z.re + z.im * z.im;
const cellKey = (i, j) => `${i},${j}`;

function intensityByCell(state) {
  const out = new Map();
  for (const e of state) {
    const key = cellKey(e.i, e.j);
    out.set(key, (out.get(key) || 0) + intensity(e));
  }
  return out;
}

/**
 * Sends one photon through the board and records where its amplitude goes.
 * Returns `history` (the state after every step) and `absorbed` (per step, the
 * squares that took some probability, with how much).
 */
export function simulate(tiles, width, height) {
  const grid = new Map(tiles.map((t) => [cellKey(t.i, t.j), t]));
  const initial = tiles
    .filter((t) => TILES[t.name] && TILES[t.name].source)
    .map((t) => ({ i: t.i, j: t.j, to: `${DIRECTIONS[t.rotation || 0]}|`, re: 1, im: 0 }));
  const history = [initial];
  const absorbed = [[]];
  let state = initial;
  for (let step = 0; step < MAX_ITERATIONS && state.length; step += 1) {
    const displaced = state.map((e) => ({ ...e, i: e.i + VELOCITY_I[e.to[0]], j: e.j + VELOCITY_J[e.to[0]] }));
    const bins = new Map();
    for (const e of displaced) {
      if (e.i < 0 || e.i >= width || e.j < 0 || e.j >= height) continue;
      const tile = grid.get(cellKey(e.i, e.j));
      const matrix = tile && TILES[tile.name] ? TILES[tile.name].transition(tile.rotation || 0) : identity;
      const row = matrix.get(e.to);
      if (!row) continue;
      for (const [to, change] of row) {
        const key = `${e.i}_${e.j}_${to}`;
        const re = e.re * change.re - e.im * change.im;
        const im = e.re * change.im + e.im * change.re;
        const bin = bins.get(key);
        if (bin) {
          bin.re += re;
          bin.im += im;
        } else {
          bins.set(key, { i: e.i, j: e.j, to, re, im });
        }
      }
    }
    const next = [...bins.values()].filter((e) => intensity(e) > EPSILON);
    const before = intensityByCell(displaced);
    const after = intensityByCell(next);
    const lost = [];
    for (const [key, probability] of before) {
      const delta = probability - (after.get(key) || 0);
      if (delta > EPSILON) {
        const [i, j] = key.split(',').map(Number);
        lost.push({ i, j, probability: delta });
      }
    }
    history.push(next);
    absorbed.push(lost);
    state = next;
  }
  return { history, absorbed };
}

/**
 * Scores a board against a level's goal, following Quantum Game's rules:
 * enough total probability at detectors, every detector fed at least 1%, and
 * under 1% chance of setting off an alarm.
 */
export function evaluate(tiles, { width, height, required = 1, feed }) {
  const { history, absorbed } = simulate(tiles, width, height);
  const grid = new Map(tiles.map((t) => [cellKey(t.i, t.j), t]));
  const totals = new Map();
  for (const step of absorbed) {
    for (const a of step) totals.set(cellKey(a.i, a.j), (totals.get(cellKey(a.i, a.j)) || 0) + a.probability);
  }
  const absorption = [...totals].map(([key, probability]) => {
    const [i, j] = key.split(',').map(Number);
    const tile = grid.get(key);
    return { i, j, probability, name: tile ? tile.name : null };
  });
  const isDetector = (a) => a.name && TILES[a.name].detector;
  const atDetectors = absorption.filter(isDetector);
  const detected = atDetectors.reduce((s, a) => s + a.probability, 0);
  const fed = atDetectors.filter((a) => a.probability > EPSILON_DETECTION).length;
  const alarm = absorption.filter((a) => a.name === 'Mine').reduce((s, a) => s + a.probability, 0);
  const toFeed = feed === undefined ? tiles.filter((t) => t.frozen && TILES[t.name] && TILES[t.name].detector).length : feed;
  const enoughProbability = detected > required - EPSILON_DETECTION;
  const enoughDetectors = fed >= toFeed;
  const quiet = alarm < EPSILON_DETECTION;
  let reason = 'won';
  if (!quiet) reason = 'alarm';
  else if (enoughProbability && !enoughDetectors) reason = 'detectors';
  else if (!enoughProbability) reason = detected > EPSILON_DETECTION ? 'probability' : 'none';
  return {
    won: reason === 'won',
    reason,
    detected,
    required,
    fed,
    toFeed,
    missing: Math.max(0, toFeed - fed),
    alarm,
    absorption,
    history,
  };
}

/** Where the single photon of one run was caught, or null if it left the board. */
export function sampleClick(absorption, random = Math.random) {
  let r = random();
  for (const a of absorption) {
    r -= a.probability;
    if (r < 0) return a;
  }
  return null;
}

/**
 * Beam pieces for drawing: for each step, the squares light leaves and the
 * direction it goes, with its intensity summed over polarizations.
 */
export function beamSegments(history) {
  return history.map((state) => {
    const merged = new Map();
    for (const e of state) {
      const key = `${e.i}_${e.j}_${e.to[0]}`;
      const seg = merged.get(key) || { i: e.i, j: e.j, dir: e.to[0], intensity: 0, horizontal: 0 };
      seg.intensity += intensity(e);
      if (e.to[1] === '-') seg.horizontal += intensity(e);
      merged.set(key, seg);
    }
    return [...merged.values()];
  });
}
