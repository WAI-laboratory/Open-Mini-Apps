/**
 * Pure settings defaults and sanitizing for Value & Grid Studio.
 * No DOM here: everything is covered by test/apps/value-grid.test.ts.
 */

import { DIMENSION_LIMITS } from './grid.js';

const TABS = ['values', 'grid', 'palette'];
const DEFAULTS_BY_UNIT = {
  cm: { canvasWidth: 30, canvasHeight: 40, gridColumns: 6 },
  in: { canvasWidth: 8, canvasHeight: 10, gridColumns: 4 },
};

export function defaultSettings(measurementSystem) {
  const unit = String(measurementSystem ?? '').toLowerCase() === 'us' ? 'in' : 'cm';
  return {
    tab: 'values',
    valueSteps: 4,
    squint: 0,
    unit,
    ...DEFAULTS_BY_UNIT[unit],
  };
}

function cleanDimension(value, limits, fallback) {
  if (!Number.isFinite(value)) return fallback;
  if (value < limits.min || value > limits.max) return fallback;
  return value;
}

export function cleanSettings(raw, measurementSystem) {
  const defaults = defaultSettings(measurementSystem);
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;

  const tab = TABS.includes(raw.tab) ? raw.tab : defaults.tab;

  let valueSteps = defaults.valueSteps;
  if (Number.isFinite(raw.valueSteps)) {
    valueSteps = Math.min(8, Math.max(2, Math.round(raw.valueSteps)));
  }

  let squint = defaults.squint;
  if (Number.isFinite(raw.squint)) {
    squint = Math.min(10, Math.max(0, Math.round(raw.squint)));
  }

  const unit = raw.unit === 'cm' || raw.unit === 'in' ? raw.unit : defaults.unit;
  const unitDefaults = DEFAULTS_BY_UNIT[unit];
  const limits = DIMENSION_LIMITS[unit];
  const canvasWidth = cleanDimension(raw.canvasWidth, limits, unitDefaults.canvasWidth);
  const canvasHeight = cleanDimension(raw.canvasHeight, limits, unitDefaults.canvasHeight);

  let gridColumns = unitDefaults.gridColumns;
  if (Number.isFinite(raw.gridColumns)) {
    gridColumns = Math.min(12, Math.max(2, Math.round(raw.gridColumns)));
  }

  return { tab, valueSteps, squint, unit, canvasWidth, canvasHeight, gridColumns };
}
