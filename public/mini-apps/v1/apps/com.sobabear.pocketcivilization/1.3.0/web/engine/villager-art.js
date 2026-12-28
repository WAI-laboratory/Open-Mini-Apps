/**
 * Shared, pure resident appearance resolver.
 *
 * The same stored resident (id, sex, occupation, kingdom colour) resolves to
 * the same palette, hair and build everywhere: mid-distance frame cache,
 * near vector drawing, selection and the 40x40 portrait. Identity fields
 * (skin, hair, pants, build variant) depend only on the resident id and sex;
 * occupation changes add or swap role clothing, and a kingdom colour change
 * only re-tints the shared garment.
 */

import { isFemale, OCCUPATIONS } from './entities.js';

export const SKIN_TONES = Object.freeze(['#f1c9a2', '#dfa97e', '#bb8059', '#90603f', '#f4d6b7']);
export const HAIR_TONES = Object.freeze(['#5b3a25', '#392a25', '#8c5b30', '#b88542', '#c9b189', '#6b4a30', '#2e2726', '#a34d2f', '#8b837c']);
export const PANTS_TONES = Object.freeze(['#4b3a2e', '#3c4252', '#524436', '#3d4840']);
export const TUNIC_TONES = Object.freeze(['#c65a3e', '#3f7e89', '#cf983c', '#6a6fa8', '#6c8c4a', '#a4506a', '#8a6a4a', '#b96d3d']);

const OCCUPATION_TUNIC = Object.freeze({
  forager: '#6f8a4d',
  farmer: '#c4903c',
  lumberjack: '#a34f3b',
  miner: '#56616c',
  hunter: '#526b45',
  fisher: '#3e7c92',
  builder: '#aa7542',
  trader: '#b07c3c',
  soldier: '#8b979f',
  scholar: '#6a5d95',
  leader: '#9e3c3b',
  child: '#dfae5a',
});

const OCCUPATION_ACCENT = Object.freeze({
  forager: '#d9b56c',
  farmer: '#7f9957',
  lumberjack: '#d9c08a',
  miner: '#e0ad42',
  hunter: '#cf5a43',
  fisher: '#e9d7a6',
  builder: '#e0c69a',
  trader: '#f0c45a',
  soldier: '#e2c06a',
  scholar: '#eee2c4',
  leader: '#f2cf68',
  child: '#ef7a5c',
});

const OCCUPATION_HEADWEAR = Object.freeze({
  forager: null,
  farmer: '#d9b56c',
  lumberjack: null,
  miner: '#d7a43e',
  hunter: '#4d6a3e',
  fisher: '#3f7a86',
  builder: '#8a6542',
  trader: '#b88a4e',
  soldier: '#c3ccd1',
  scholar: '#4c4a76',
  leader: '#f0c752',
  child: null,
});

function parseHex(hex) {
  const value = parseInt(String(hex).slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function toHex(rgb) {
  const clampByte = (v) => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[rgb[0], rgb[1], rgb[2]].map((v) => clampByte(v).toString(16).padStart(2, '0')).join('')}`;
}

function shiftHex(hex, amount) {
  return toHex(parseHex(hex).map((c) => c + amount));
}

function mixHex(a, b, t) {
  const pa = parseHex(a);
  const pb = parseHex(b);
  return toHex([pa[0] + (pb[0] - pa[0]) * t, pa[1] + (pb[1] - pa[1]) * t, pa[2] + (pb[2] - pa[2]) * t]);
}

function hashInt(a, b, c = 0) {
  let h = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function occupationKey(occupation) {
  return OCCUPATIONS.includes(occupation) ? occupation : 'forager';
}

/**
 * Resolves the shared appearance for one resident.
 * Pure: safe to call from tests, the renderer cache, near drawing and portraits.
 */
export function villagerLook(human, uniform = null) {
  const id = (human?.id | 0) || 0;
  const sex = human?.sex;
  const female = isFemale({ sex });
  const occupation = occupationKey(human?.occupation || 'forager');
  const child = occupation === 'child';
  const male = !female;

  const skinIdx = hashInt(id, 3, 11) % SKIN_TONES.length;
  const hairIdx = hashInt(id, 7, 29) % HAIR_TONES.length;
  const pantsIdx = hashInt(id, 19, 23) % PANTS_TONES.length;
  // Identity keeps its face, hair and build when the job or kingdom changes.
  const buildVariant = hashInt(id, 31, 5);
  const hairStyle = female
    ? ['bun', 'braid', 'loose'][hashInt(id, 41, 3) % 3]
    : ['short', 'crop', 'side'][hashInt(id, 43, 3) % 3];
  const beard = male && !child && buildVariant % 5 === 0;
  const stubble = male && !beard && buildVariant % 7 === 0;

  const uniformColor = typeof uniform === 'string' && uniform ? uniform : null;
  const variantTunic = TUNIC_TONES[hashInt(id, 13, 5) % TUNIC_TONES.length];
  const baseTunic = OCCUPATION_TUNIC[occupation] || OCCUPATION_TUNIC.forager;
  const tunic = uniformColor
    ? mixHex(uniformColor, '#f0d6a6', 0.08)
    : mixHex(baseTunic, variantTunic, child ? 0.12 : 0.16);
  const skin = SKIN_TONES[skinIdx];
  const hair = HAIR_TONES[hairIdx];
  const pants = PANTS_TONES[pantsIdx];
  const accent = OCCUPATION_ACCENT[occupation] || OCCUPATION_ACCENT.forager;
  const headwear = OCCUPATION_HEADWEAR[occupation] ?? null;

  const look = {
    id,
    occupation,
    female,
    child,
    skinIdx,
    hairIdx,
    pantsIdx,
    hairStyle,
    buildVariant,
    beard,
    stubble,
    skin,
    skinLight: shiftHex(skin, 18),
    skinShade: toHex(parseHex(skin).map((c) => c * 0.78)),
    hair,
    hairLight: shiftHex(hair, 26),
    hairDark: shiftHex(hair, -22),
    tunic,
    tunicLight: shiftHex(tunic, 30),
    tunicDark: shiftHex(tunic, -46),
    tunicDeep: shiftHex(tunic, -68),
    pants,
    pantsShade: shiftHex(pants, -22),
    accent,
    accentLight: shiftHex(accent, 28),
    accentDark: shiftHex(accent, -40),
    headwear,
    headwearLight: headwear ? shiftHex(headwear, 28) : null,
    headwearDark: headwear ? shiftHex(headwear, -42) : null,
    uniform: uniformColor,
    boots: '#4a3526',
    bootsLight: '#624936',
    leather: '#8a5f3b',
    leatherDark: '#5f402a',
    steel: '#c7ced2',
    steelLight: '#eef2f3',
    steelDark: '#7f8a91',
    gold: '#f2cf68',
    goldLight: '#fff0a8',
    cream: '#f2e5c4',
    wood: '#9a6a3e',
    capColor: occupation === 'builder' ? '#8a6542' : occupation === 'trader' ? '#b88a4e' : null,
  };
  look.key = lookKeyFor(look);
  return look;
}

/** Single source of the appearance cache key (independent of resident id). */
function lookKeyFor(look) {
  // Silhouette/colour traits drawn in cached frames, including the resolved
  // tunic colour (unaffiliated residents vary this by id) and the exact
  // kingdom tint. Beard/stubble and male hair trims are detail-only.
  return [
    look.occupation, look.female ? 1 : 0, look.skinIdx, look.hairIdx,
    look.pantsIdx, look.uniform || '', look.tunic,
  ].join('|');
}

/** Compact cache key for the look only (independent of pose/selection). */
export function villagerLookKey(look) {
  return look.key || lookKeyFor(look);
}

/**
 * Key for the live HUD portrait: covers stored id, art version and every
 * appearance input of drawVillagerPortrait (sex, occupation, kingdom colour,
 * palette), so job/kingdom changes and reused ids in loaded worlds redraw.
 */
export function villagerPortraitKey(human, uniform = null, art = 0) {
  const look = villagerLook(human, uniform);
  return `${(human?.id | 0)}|${art}|${look.key}`;
}
