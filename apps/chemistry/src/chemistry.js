/**
 * Chemistry calculations: formula parsing, molar mass, dilution, pH and the
 * ideal gas law. Pure functions; element data is in elements.js.
 */
import { ELEMENTS } from './elements.js';

export const BY_SYMBOL = new Map(ELEMENTS.map((element) => [element.symbol, element]));
export const R_ATM = 0.082057366; // L·atm/(mol·K)

export function element(symbol) {
  return BY_SYMBOL.get(symbol) || null;
}

function addCounts(target, source, multiplier = 1) {
  for (const [symbol, count] of source) target.set(symbol, (target.get(symbol) || 0) + count * multiplier);
}

function parseSegment(text, start = 0, stop = null) {
  const counts = new Map();
  let i = start;
  while (i < text.length) {
    if (stop && text[i] === stop) return { counts, next: i + 1 };
    if (text[i] === '(') {
      const inner = parseSegment(text, i + 1, ')');
      if (!inner) return null;
      i = inner.next;
      let digits = '';
      while (i < text.length && /\d/.test(text[i])) digits += text[i++];
      if (digits === '0') return null;
      addCounts(counts, inner.counts, digits ? Number(digits) : 1);
      continue;
    }
    if (text[i] === ')' || text[i] === '·' || text[i] === '.') return stop && text[i] === stop ? { counts, next: i + 1 } : { counts, next: i };
    if (text[i] === '[' || text[i] === ']' || text[i] === '+' || text[i] === '-') return null;
    const match = /^[A-Z][a-z]?/.exec(text.slice(i));
    if (!match) return null;
    const symbol = match[0];
    if (!BY_SYMBOL.has(symbol)) return null;
    i += symbol.length;
    let digits = '';
    while (i < text.length && /\d/.test(text[i])) digits += text[i++];
    if (digits === '0') return null;
    counts.set(symbol, (counts.get(symbol) || 0) + (digits ? Number(digits) : 1));
  }
  if (stop) return null;
  return { counts, next: i };
}

/**
 * Parses a formula such as H2SO4, Ca(OH)2, Al2(SO4)3 or CuSO4·5H2O.
 * Charges, brackets and coefficients before the whole formula are rejected.
 */
export function parseFormula(formula) {
  const text = String(formula ?? '').replace(/\s+/g, '');
  if (!text) return { ok: false, error: 'empty' };
  if (!/^[A-Za-z0-9().·]+$/.test(text)) return { ok: false, error: 'syntax' };
  const parts = text.split(/[·.]/);
  const totals = new Map();
  for (let index = 0; index < parts.length; index += 1) {
    let part = parts[index];
    if (!part) return { ok: false, error: 'syntax' };
    let coefficient = 1;
    if (index > 0) {
      const match = /^(\d+)(.*)$/.exec(part);
      if (match) {
        coefficient = Number(match[1]);
        part = match[2];
        if (!part || coefficient < 1) return { ok: false, error: 'syntax' };
      }
    }
    const parsed = parseSegment(part);
    if (!parsed) return { ok: false, error: 'syntax' };
    addCounts(totals, parsed.counts, coefficient);
  }
  let mass = 0;
  const breakdown = [];
  for (const [symbol, count] of totals) {
    const data = BY_SYMBOL.get(symbol);
    const subtotal = data.atomic_mass * count;
    mass += subtotal;
    breakdown.push({ symbol, name: data.name, count, atomicMass: data.atomic_mass, subtotal });
  }
  breakdown.sort((a, b) => b.subtotal - a.subtotal);
  return { ok: true, counts: Object.fromEntries(totals), breakdown, mass };
}

export function formatMolarMass(formula) {
  const parsed = parseFormula(formula);
  return parsed.ok ? `${Number(parsed.mass.toFixed(4))} g/mol` : null;
}

/**
 * Solves C1V1 = C2V2 with exactly three of the four values.
 * Units are arbitrary but must be consistent on each side.
 */
export function solveDilution({ c1, v1, c2, v2 }) {
  const values = { c1, v1, c2, v2 };
  const missing = Object.keys(values).filter((key) => !Number.isFinite(values[key]));
  if (missing.length !== 1) return { ok: false, error: 'three' };
  const [key] = missing;
  if (key === 'c1') values.c1 = (values.c2 * values.v2) / values.v1;
  if (key === 'v1') values.v1 = (values.c2 * values.v2) / values.c1;
  if (key === 'c2') values.c2 = (values.c1 * values.v1) / values.v2;
  if (key === 'v2') values.v2 = (values.c1 * values.v1) / values.c2;
  if (!Object.values(values).every((value) => Number.isFinite(value) && value > 0)) return { ok: false, error: 'math' };
  return { ok: true, values, solved: key };
}

export function molarity({ mass, molarMass, volumeL }) {
  if (![mass, molarMass, volumeL].every((value) => Number.isFinite(value)) || mass <= 0 || molarMass <= 0 || volumeL <= 0) return { ok: false, error: 'input' };
  const moles = mass / molarMass;
  return { ok: true, values: { mass, molarMass, volumeL, moles }, molarity: moles / volumeL };
}

export function phFromConcentration(h) {
  return Number.isFinite(h) && h > 0 ? -Math.log10(h) : null;
}

export function concentrationFromPh(ph) {
  return Number.isFinite(ph) ? 10 ** -ph : null;
}

export function pOHFromPh(ph) {
  return Number.isFinite(ph) ? 14 - ph : null;
}

export function bufferPh(pka, base, acid) {
  if (![pka, base, acid].every((value) => Number.isFinite(value)) || base <= 0 || acid <= 0) return null;
  return pka + Math.log10(base / acid);
}

/**
 * Ideal gas law PV = nRT. Units: P atm, V L, n mol, T K.
 * Exactly three values must be present; the missing one is solved.
 */
export function solveGas({ p, v, n, t, r = R_ATM }) {
  const values = { p, v, n, t };
  const missing = Object.keys(values).filter((key) => !Number.isFinite(values[key]));
  if (missing.length !== 1) return { ok: false, error: 'three' };
  const [key] = missing;
  if (key === 'p') values.p = (values.n * r * values.t) / values.v;
  if (key === 'v') values.v = (values.n * r * values.t) / values.p;
  if (key === 'n') values.n = (values.p * values.v) / (r * values.t);
  if (key === 't') values.t = (values.p * values.v) / (values.n * r);
  if (!Object.values(values).every((value) => Number.isFinite(value) && value > 0)) return { ok: false, error: 'math' };
  return { ok: true, values, solved: key };
}

export function celsiusToKelvin(celsius) {
  return Number.isFinite(celsius) ? celsius + 273.15 : null;
}

export function kelvinToCelsius(kelvin) {
  return Number.isFinite(kelvin) ? kelvin - 273.15 : null;
}
