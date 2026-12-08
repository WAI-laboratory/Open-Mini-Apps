/**
 * Fluid Playground — validation and restoration for saved preferences.
 *
 * Anything read from storage or a saved world goes through sanitize before it
 * reaches the engine: clamped numbers, valid colors, known modes. This keeps a
 * corrupt or older record from breaking the canvas.
 */

import {
  BUILTIN_PRESETS,
  DEFAULT_LOOK,
  DEFAULT_PRESET_ID,
  DEFAULT_SETTINGS,
  LIMITS,
  MAX_CUSTOM_PRESETS,
  MAX_PALETTE,
  MIN_PALETTE,
  MODE_IDS,
  QUALITY_IDS,
  SYMMETRY_IDS,
  clamp,
  companionColor,
  isHexColor,
  isLightColor,
  lookSnapshot,
} from './presets.js';

export const STORE_SCHEMA = 1;
export const STORE_KEYS = ['settings', 'customPresets', 'onboardingDone'];

const BUILTIN_IDS = new Set(BUILTIN_PRESETS.map((preset) => preset.id));
const NAME_MAX = 32;
const CUSTOM_ID = /^custom-[a-z0-9-]{4,28}$/;

function cleanPalette(value, fallback) {
  if (!Array.isArray(value)) return [...fallback];
  const palette = value.filter(isHexColor).slice(0, MAX_PALETTE);
  return palette.length >= MIN_PALETTE ? palette : [...fallback];
}

function cleanName(value) {
  return typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX) : '';
}

export function sanitizeLook(value, base = DEFAULT_LOOK) {
  const source = value && typeof value === 'object' ? value : {};
  const look = lookSnapshot(base);
  look.palette = cleanPalette(source.palette, base.palette);
  look.background = isHexColor(source.background) ? source.background : base.background;
  look.background2 = isHexColor(source.background2) ? source.background2 : companionColor(look.background);
  for (const key of ['brush', 'force', 'swirl', 'velocityFade', 'colorFade', 'pressure', 'bloom', 'bloomThreshold', 'speed', 'stars', 'vignette']) {
    const [min, max] = LIMITS[key];
    const raw = source[key];
    const number = Number(raw);
    look[key] = raw === undefined || raw === null || !Number.isFinite(number)
      ? clamp(base[key], min, max)
      : clamp(number, min, max);
  }
  look.rainbow = Boolean(source.rainbow ?? base.rainbow);
  return look;
}

/** The full settings object, safe to hand to the engine and the UI. */
export function sanitizeSettings(value, { customPresets = [] } = {}) {
  const source = value && typeof value === 'object' ? value : {};
  const customIds = new Set(customPresets.map((preset) => preset.id));
  let presetId = typeof source.presetId === 'string' ? source.presetId : DEFAULT_PRESET_ID;
  if (!BUILTIN_IDS.has(presetId) && !customIds.has(presetId) && presetId !== 'surprise' && presetId !== 'custom') {
    presetId = 'custom';
  }
  const look = sanitizeLook(source, DEFAULT_LOOK);
  return {
    ...look,
    presetId,
    mode: MODE_IDS.includes(source.mode) ? source.mode : DEFAULT_SETTINGS.mode,
    symmetry: SYMMETRY_IDS.includes(source.symmetry) ? source.symmetry : DEFAULT_SETTINGS.symmetry,
    quality: QUALITY_IDS.includes(source.quality) ? source.quality : DEFAULT_SETTINGS.quality,
  };
}

export function findPreset(id, customPresets = []) {
  const builtin = BUILTIN_PRESETS.find((preset) => preset.id === id);
  if (builtin) return { ...builtin, custom: false };
  const custom = customPresets.find((preset) => preset.id === id);
  if (custom) return { ...custom, custom: true };
  return null;
}

/** Switches the visual world, keeping mode, symmetry and quality. */
export function settingsFromPreset(current, preset, { customPresets = [] } = {}) {
  const look = lookSnapshot(preset.look || preset);
  return sanitizeSettings(
    {
      ...current,
      ...look,
      presetId: preset.id,
      mode: current.mode,
      symmetry: current.symmetry,
      quality: current.quality,
    },
    { customPresets },
  );
}

export function settingsWithLook(current, look, presetId, { customPresets = [] } = {}) {
  return sanitizeSettings({ ...current, ...lookSnapshot(look), presetId }, { customPresets });
}

export function seedForSettings(settings, customPresets = []) {
  const preset = findPreset(settings.presetId, customPresets);
  return preset && preset.seed ? preset.seed : 'custom';
}

export function isLightLook(look) {
  return isLightColor(look.background);
}

export function defaultCustomName(index) {
  return `My world ${Math.max(1, Math.round(index) || 1)}`;
}

/** A saved world: its look plus the composition used to open it. */
export function makeCustomPreset(settings, name, { id, seed = 'custom', createdAt = Date.now() } = {}) {
  const safeName = cleanName(name) || defaultCustomName(1);
  return {
    id: CUSTOM_ID.test(id || '') ? id : `custom-${Math.floor(createdAt).toString(36)}`,
    name: safeName,
    seed: typeof seed === 'string' ? seed.slice(0, 24) : 'custom',
    createdAt: Number(createdAt) || Date.now(),
    look: lookSnapshot(settings),
  };
}

export function nextCustomId(existing = [], now = Date.now()) {
  const used = new Set(existing.map((preset) => preset.id));
  let stamp = Math.floor(now).toString(36);
  let id = `custom-${stamp}`;
  let suffix = 2;
  while (used.has(id)) {
    id = `custom-${stamp}-${suffix}`.slice(0, 27);
    suffix += 1;
  }
  return id;
}

export function sanitizeCustomPresets(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  const used = new Set();
  for (const entry of value) {
    if (!entry || typeof entry !== 'object') continue;
    const name = cleanName(entry.name);
    if (!name) continue;
    let id = typeof entry.id === 'string' && CUSTOM_ID.test(entry.id) ? entry.id : '';
    if (!id || used.has(id)) {
      id = nextCustomId(out, Number(entry.createdAt) || Date.now() + out.length);
    }
    used.add(id);
    out.push({
      id,
      name,
      seed: typeof entry.seed === 'string' ? entry.seed.slice(0, 24) : 'custom',
      createdAt: Number(entry.createdAt) || Date.now(),
      look: sanitizeLook(entry.look, DEFAULT_LOOK),
    });
    if (out.length >= MAX_CUSTOM_PRESETS) break;
  }
  return out;
}

/** A short, human label for the active world, used by the top pill. */
export function activeWorldLabel(settings, customPresets = []) {
  if (settings.presetId === 'surprise') return { kind: 'surprise' };
  if (settings.presetId === 'custom') return { kind: 'unsaved' };
  const preset = findPreset(settings.presetId, customPresets);
  if (preset) return { kind: preset.custom ? 'custom' : 'builtin', preset };
  return { kind: 'unsaved' };
}

export function isKnownName(name) {
  return cleanName(name).length > 0;
}
