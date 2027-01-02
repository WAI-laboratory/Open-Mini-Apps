/**
 * Pure grid planning, cell labels and dimension helpers for Value & Grid Studio.
 * No DOM here: everything is covered by test/apps/value-grid.test.ts.
 */

export const DIMENSION_LIMITS = Object.freeze({
  cm: Object.freeze({ min: 5, max: 500 }),
  in: Object.freeze({ min: 2, max: 200 }),
});

const MIN_COLUMNS = 2;
const MAX_COLUMNS = 12;
const MAX_ROWS = 40;
const DEFAULT_COLUMNS = 6;
const CM_PER_INCH = 2.54;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function gridPlan(width, height, columns) {
  if (![width, height].every((value) => Number.isFinite(value) && value > 0)) return null;
  const requested = Number.isFinite(columns) ? Math.round(columns) : DEFAULT_COLUMNS;
  const cols = clamp(requested, MIN_COLUMNS, MAX_COLUMNS);
  const rows = clamp(Math.round((cols * height) / width), 1, MAX_ROWS);
  return {
    columns: cols,
    rows,
    cellWidth: width / cols,
    cellHeight: height / rows,
  };
}

export function cellLabel(column, row) {
  let index = Math.max(0, Math.floor(Number.isFinite(column) ? column : 0));
  let letters = '';
  do {
    letters = String.fromCharCode(65 + (index % 26)) + letters;
    index = Math.floor(index / 26) - 1;
  } while (index >= 0);
  const rowNumber = Math.max(0, Math.floor(Number.isFinite(row) ? row : 0)) + 1;
  return `${letters}${rowNumber}`;
}

export function parseDimension(raw, unit) {
  if (!Object.hasOwn(DIMENSION_LIMITS, unit)) return null;
  const limits = DIMENSION_LIMITS[unit];
  const text = String(raw ?? '').trim().replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value < limits.min || value > limits.max) return null;
  return value;
}

export function convertDimension(value, from, to) {
  if (!Object.hasOwn(DIMENSION_LIMITS, to)) return value;
  const target = DIMENSION_LIMITS[to];
  let converted = value;
  if (from !== to) converted = from === 'in' ? value * CM_PER_INCH : value / CM_PER_INCH;
  const rounded = Math.round(converted * 100) / 100;
  if (!Number.isFinite(rounded)) return target.min;
  return clamp(rounded, target.min, target.max);
}

export function formatCompact(value, digits = 2) {
  if (!Number.isFinite(value)) return '0';
  const places = Number.isFinite(digits) ? clamp(Math.round(digits), 0, 10) : 2;
  const fixed = value.toFixed(places);
  if (Number(fixed) === 0) return '0';
  return fixed.includes('.') ? fixed.replace(/0+$/, '').replace(/\.$/, '') : fixed;
}
