/**
 * Electronics and engineering calculations. Pure functions; values are in SI
 * unless a unit is named in the function. The UI parses SI prefixes.
 */

export const E24 = [1.0, 1.1, 1.2, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.4, 2.7, 3.0, 3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1];

const PREFIX = { p: 1e-12, n: 1e-9, u: 1e-6, m: 1e-3, k: 1e3, K: 1e3, M: 1e6, G: 1e9 };

export function parseSI(text) {
  const raw = String(text ?? '').trim().replace(/\s+/g, '');
  if (!raw) return NaN;
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+))(e[+-]?\d+)?([pnumkKMG])?$/i.exec(raw);
  if (!match) return NaN;
  const value = Number(`${match[1]}${match[2] || ''}`);
  if (!Number.isFinite(value)) return NaN;
  return value * (match[3] ? PREFIX[match[3]] ?? 1 : 1);
}

export function formatSI(value, unit = '', digits = 4) {
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return `0 ${unit}`.trim();
  const abs = Math.abs(value);
  const steps = [
    [1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, 'µ'], [1e-9, 'n'], [1e-12, 'p'],
  ];
  const [scale, prefix] = steps.find(([size]) => abs >= size) || steps[steps.length - 1];
  const shown = value / scale;
  const text = Number(shown.toPrecision(digits)).toString();
  return `${text} ${prefix}${unit}`.trim();
}

export function nearestE24(value) {
  if (!Number.isFinite(value) || value <= 0) return null;
  const exponent = Math.floor(Math.log10(value));
  const decade = 10 ** exponent;
  const normalized = value / decade;
  let best = E24[0];
  for (const candidate of E24) if (Math.abs(candidate - normalized) < Math.abs(best - normalized)) best = candidate;
  return best * decade;
}

/**
 * Solves Ohm's law from exactly two of V, I, R, P.
 * @returns {{ok: true, values: {v,i,r,p}} | {ok: false, error: string}}
 */
export function ohmSolve(input) {
  const keys = ['v', 'i', 'r', 'p'].filter((key) => Number.isFinite(input[key]) && input[key] > 0);
  if (keys.length !== 2) return { ok: false, error: 'two' };
  const [a, b] = keys;
  const v = a === 'v' || b === 'v' ? input.v : undefined;
  const i = a === 'i' || b === 'i' ? input.i : undefined;
  const r = a === 'r' || b === 'r' ? input.r : undefined;
  const p = a === 'p' || b === 'p' ? input.p : undefined;
  let values;
  if (v !== undefined && i !== undefined) values = { v, i, r: v / i, p: v * i };
  else if (v !== undefined && r !== undefined) values = { v, r, i: v / r, p: (v * v) / r };
  else if (v !== undefined && p !== undefined) values = { v, p, i: p / v, r: (v * v) / p };
  else if (i !== undefined && r !== undefined) values = { i, r, v: i * r, p: i * i * r };
  else if (i !== undefined && p !== undefined) values = { i, p, v: p / i, r: p / (i * i) };
  else values = { r, p, v: Math.sqrt(p * r), i: Math.sqrt(p / r) };
  if (!Object.values(values).every((value) => Number.isFinite(value) && value >= 0)) return { ok: false, error: 'math' };
  return { ok: true, values };
}

export const BAND_COLORS = ['black', 'brown', 'red', 'orange', 'yellow', 'green', 'blue', 'violet', 'grey', 'white', 'gold', 'silver'];
const DIGITS = { black: 0, brown: 1, red: 2, orange: 3, yellow: 4, green: 5, blue: 6, violet: 7, grey: 8, white: 9 };
const MULTIPLIERS = { black: 0, brown: 1, red: 2, orange: 3, yellow: 4, green: 5, blue: 6, violet: 7, grey: 8, white: 9, gold: -1, silver: -2 };
const TOLERANCE = { brown: 1, red: 2, green: 0.5, blue: 0.25, violet: 0.1, grey: 0.05, gold: 5, silver: 10 };
const TEMP_COEFF = { brown: 100, red: 50, orange: 15, yellow: 25, blue: 10, violet: 5 };

export function resistorBands(colors) {
  const list = Array.isArray(colors) ? colors : [];
  if (![4, 5, 6].includes(list.length)) return { ok: false, error: 'bands' };
  const digits = list.slice(0, list.length === 4 ? 2 : 3);
  if (digits.some((color) => !(color in DIGITS))) return { ok: false, error: 'color' };
  const multiplier = list[list.length === 4 ? 2 : 3];
  if (!(multiplier in MULTIPLIERS)) return { ok: false, error: 'color' };
  const tolerance = list[list.length === 4 ? 3 : 4];
  if (!(tolerance in TOLERANCE)) return { ok: false, error: 'color' };
  const temp = list.length === 6 ? list[5] : null;
  if (temp && !(temp in TEMP_COEFF)) return { ok: false, error: 'color' };
  const base = digits.reduce((value, color) => value * 10 + DIGITS[color], 0);
  const resistance = base * 10 ** MULTIPLIERS[multiplier];
  return {
    ok: true,
    resistance,
    tolerance: TOLERANCE[tolerance],
    tempCoefficient: temp ? TEMP_COEFF[temp] : null,
    bands: list,
  };
}

export function ledResistor({ supply, forward, currentMa, count = 1, parallel = false }) {
  if (![supply, forward, currentMa].every((value) => Number.isFinite(value)) || supply <= 0 || forward < 0 || currentMa <= 0) return { ok: false, error: 'input' };
  if (!Number.isInteger(count) || count < 1) return { ok: false, error: 'count' };
  const current = currentMa / 1000;
  const voltageDrop = count * forward;
  if (supply <= voltageDrop) return { ok: false, error: 'voltage', voltageDrop };
  const resistance = (supply - voltageDrop) / current;
  const power = (supply - voltageDrop) * current;
  return {
    ok: true,
    resistance,
    nearest: nearestE24(resistance),
    power,
    current,
    voltageDrop,
    parallel,
    strings: parallel ? count : 1,
  };
}

export function voltageDivider({ vin, r1, r2 }) {
  if (![vin, r1, r2].every((value) => Number.isFinite(value)) || vin < 0 || r1 <= 0 || r2 <= 0) return { ok: false, error: 'input' };
  const total = r1 + r2;
  const vout = (vin * r2) / total;
  const current = vin / total;
  return { ok: true, vout, current, power1: current * current * r1, power2: current * current * r2 };
}

export function batteryLife({ capacityMah, currentMa, efficiency = 1 }) {
  if (![capacityMah, currentMa, efficiency].every((value) => Number.isFinite(value)) || capacityMah <= 0 || currentMa <= 0 || efficiency <= 0 || efficiency > 1) return { ok: false, error: 'input' };
  return { ok: true, hours: (capacityMah / currentMa) * efficiency };
}

export function frequencyWavelength({ frequencyHz, velocityFactor = 1 }) {
  if (![frequencyHz, velocityFactor].every((value) => Number.isFinite(value)) || frequencyHz <= 0 || velocityFactor <= 0 || velocityFactor > 1) return { ok: false, error: 'input' };
  const c = 299792458;
  return { ok: true, wavelength: (c / frequencyHz) * velocityFactor, period: 1 / frequencyHz };
}

export function convertTorque(nm) {
  return Number.isFinite(nm) ? { nm, lbft: nm * 0.7375621493 } : null;
}

export function convertPower(watts) {
  return Number.isFinite(watts) ? { watts, hp: watts / 745.6998715822702 } : null;
}

export function convertEnergy(joules) {
  return Number.isFinite(joules) ? { joules, kwh: joules / 3.6e6 } : null;
}
