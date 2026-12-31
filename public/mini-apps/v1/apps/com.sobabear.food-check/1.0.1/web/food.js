import { ADDITIVES } from './additives.js';

export const OFF_API_ORIGIN = 'https://world.openfoodfacts.org';
export const OFF_IMAGE_ORIGIN = 'https://images.openfoodfacts.org';

const ALLERGEN_NAMES = Object.freeze({
  milk: { en: 'Milk', ko: '우유' },
  nuts: { en: 'Nuts', ko: '견과류' },
  soybeans: { en: 'Soybeans', ko: '대두' },
  gluten: { en: 'Gluten', ko: '글루텐' },
  eggs: { en: 'Eggs', ko: '달걀' },
  peanuts: { en: 'Peanuts', ko: '땅콩' },
  'sesame-seeds': { en: 'Sesame seeds', ko: '참깨' },
  fish: { en: 'Fish', ko: '생선' },
  crustaceans: { en: 'Crustaceans', ko: '갑각류' },
  molluscs: { en: 'Molluscs', ko: '연체동물' },
  celery: { en: 'Celery', ko: '셀러리' },
  mustard: { en: 'Mustard', ko: '겨자' },
  lupin: { en: 'Lupin', ko: '루핀' },
  wheat: { en: 'Wheat', ko: '밀' },
  'sulphur-dioxide-and-sulphites': { en: 'Sulphites', ko: '아황산류' },
});

const ALLERGEN_ALIASES = Object.freeze({
  'tree-nuts': 'nuts',
  egg: 'eggs',
  soy: 'soybeans',
  soya: 'soybeans',
  soja: 'soybeans',
  sesame: 'sesame-seeds',
  sulphites: 'sulphur-dioxide-and-sulphites',
  sulfites: 'sulphur-dioxide-and-sulphites',
  'sulfur-dioxide-and-sulphites': 'sulphur-dioxide-and-sulphites',
});

const ANALYSIS_TAGS = Object.freeze([
  'palm-oil',
  'palm-oil-free',
  'vegan',
  'non-vegan',
  'vegetarian',
  'non-vegetarian',
]);

function cleanShort(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim();
}

function cleanLong(value) {
  if (typeof value !== 'string') return '';
  return value.replace(/\r\n?/g, '\n').trim();
}

function finiteNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value.trim().replace(',', '.'));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function nonNegative(value) {
  const number = finiteNumber(value);
  return number !== null && number >= 0 ? number : null;
}

function round3(value) {
  return Math.round(value * 1000) / 1000;
}

function tagId(tag) {
  return String(tag || '')
    .split(':')
    .pop()
    .trim()
    .toLowerCase();
}

function uniqueStrings(values) {
  if (!Array.isArray(values)) return [];
  const seen = new Set();
  const out = [];
  for (const value of values) {
    if (typeof value !== 'string') continue;
    const text = value.trim();
    if (!text || seen.has(text)) continue;
    seen.add(text);
    out.push(text);
  }
  return out;
}

/** Expands an 8-digit UPC-E to 12-digit UPC-A. Returns null when it is not UPC-E shaped. */
export function expandUpcE(input) {
  const code = String(input ?? '').replace(/[\s-]+/g, '');
  if (!/^\d{8}$/.test(code) || !['0', '1'].includes(code[0])) return null;
  const ns = code[0];
  const d1 = code[1];
  const d2 = code[2];
  const d3 = code[3];
  const d4 = code[4];
  const d5 = code[5];
  const d6 = code[6];
  const check = code[7];
  let upca;
  if (d6 <= '2') upca = `${ns}${d1}${d2}${d6}0000${d3}${d4}${d5}${check}`;
  else if (d6 === '3') upca = `${ns}${d1}${d2}${d3}00000${d4}${d5}${check}`;
  else if (d6 === '4') upca = `${ns}${d1}${d2}${d3}${d4}00000${d5}${check}`;
  else upca = `${ns}${d1}${d2}${d3}${d4}${d5}0000${d6}${check}`;
  return upca.length === 12 ? upca : null;
}

/**
 * Cleans a scanned or typed barcode into the 8–14 digit code Open Food Facts expects.
 * UPC-A (12 digits) and UPC-E become the equivalent 13-digit EAN code.
 * @returns {{ok: true, code: string} | {ok: false, reason: 'empty' | 'characters' | 'length'}}
 */
export function normalizeBarcode(input, options = {}) {
  const format = String(options.format || '')
    .toLowerCase()
    .replace(/[-_]/g, '');
  let code = String(input ?? '').replace(/[\s-]+/g, '');
  if (!code) return { ok: false, reason: 'empty' };
  if (!/^\d+$/.test(code)) return { ok: false, reason: 'characters' };
  if (format === 'upce' && code.length === 8) {
    const expanded = expandUpcE(code);
    if (expanded) code = expanded;
  }
  if (code.length === 12) code = `0${code}`;
  if (code.length < 8 || code.length > 14) return { ok: false, reason: 'length' };
  return { ok: true, code };
}

export function productPageUrl(code) {
  return `${OFF_API_ORIGIN}/product/${encodeURIComponent(String(code))}`;
}

export function isAllowedImageUrl(url) {
  if (typeof url !== 'string' || !url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' && parsed.hostname === 'images.openfoodfacts.org' && !parsed.port && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

function normalizeGrade(value) {
  if (typeof value !== 'string') return null;
  const grade = value.trim().toLowerCase();
  return /^[a-e]$/.test(grade) ? grade : null;
}

function normalizeNova(value) {
  const number = finiteNumber(value);
  return number !== null && Number.isInteger(number) && number >= 1 && number <= 4 ? number : null;
}

function normalizeBasis(value) {
  return typeof value === 'string' && value.trim().toLowerCase() === '100ml' ? '100ml' : '100g';
}

function normalizeNutriments(raw) {
  const n = raw && typeof raw === 'object' ? raw : {};
  const kcal = nonNegative(n['energy-kcal_100g']);
  let energyKcal = kcal;
  if (energyKcal === null) {
    const kj = nonNegative(n['energy-kj_100g']) ?? nonNegative(n.energy_100g);
    if (kj !== null) energyKcal = Math.round(kj / 4.184);
  }
  const sodium = nonNegative(n.sodium_100g);
  let salt = nonNegative(n.salt_100g);
  if (salt === null && sodium !== null) salt = round3(sodium * 2.5);
  return {
    energyKcal,
    fat: nonNegative(n.fat_100g),
    saturatedFat: nonNegative(n['saturated-fat_100g']),
    carbohydrates: nonNegative(n.carbohydrates_100g),
    sugars: nonNegative(n.sugars_100g),
    fiber: nonNegative(n.fiber_100g),
    protein: nonNegative(n.proteins_100g),
    salt,
  };
}

function allergenFromTag(tag) {
  const raw = tagId(tag);
  if (!raw) return null;
  const id = ALLERGEN_ALIASES[raw] || raw;
  const known = ALLERGEN_NAMES[id];
  if (known) return { id, name: { en: known.en, ko: known.ko } };
  const pretty = raw
    .split('-')
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
  return { id, name: { en: pretty || raw, ko: pretty || raw } };
}

function allergensFromTags(tags) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  const seen = new Set();
  for (const tag of tags) {
    const item = allergenFromTag(tag);
    if (!item || seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}

function additivesFromTags(tags) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  const seen = new Set();
  for (const tag of tags) {
    const id = tagId(tag);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const info = ADDITIVES[id] || {};
    const suffix = id.startsWith('e') ? id.slice(1) : id;
    out.push({
      id,
      code: `E${suffix.toUpperCase()}`,
      name: { en: info.en || '', ko: info.ko || '' },
      classes: Array.isArray(info.c) ? [...info.c] : [],
    });
  }
  return out;
}

function analysisFromTags(tags) {
  if (!Array.isArray(tags)) return [];
  const seen = new Set();
  const out = [];
  for (const tag of tags) {
    const id = tagId(tag);
    if (ANALYSIS_TAGS.includes(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

function pickImageUrl(raw) {
  const candidates = [raw.image_front_small_url, raw.image_front_thumb_url, raw.image_front_url];
  for (const candidate of candidates) {
    if (isAllowedImageUrl(candidate)) return candidate;
  }
  return null;
}

/**
 * Turns an Open Food Facts product payload into the small model the app displays.
 * Missing fields stay null or empty; nothing is inferred beyond unit conversion.
 */
export function normalizeProduct(raw, fallbackCode = '') {
  if (!raw || typeof raw !== 'object') return null;
  const code = cleanShort(raw.code) || cleanShort(fallbackCode);
  const additives = additivesFromTags(raw.additives_tags);
  const additivesNumber = finiteNumber(raw.additives_n);
  const additivesCount = additivesNumber !== null && Number.isInteger(additivesNumber) && additivesNumber >= 0 ? additivesNumber : additives.length;
  const updatedSeconds = finiteNumber(raw.last_modified_t);
  return {
    code,
    names: {
      default: cleanShort(raw.product_name),
      en: cleanShort(raw.product_name_en),
      ko: cleanShort(raw.product_name_ko),
    },
    brands: cleanShort(raw.brands),
    quantity: cleanShort(raw.quantity),
    grade: normalizeGrade(raw.nutriscore_grade),
    score: finiteNumber(raw.nutriscore_score),
    nova: normalizeNova(raw.nova_group),
    additives,
    additivesCount,
    allergens: allergensFromTags(raw.allergens_tags),
    traces: allergensFromTags(raw.traces_tags),
    analysis: analysisFromTags(raw.ingredients_analysis_tags),
    ingredients: {
      default: cleanLong(raw.ingredients_text),
      en: cleanLong(raw.ingredients_text_en),
      ko: cleanLong(raw.ingredients_text_ko),
    },
    nutrition: normalizeNutriments(raw.nutriments),
    basis: normalizeBasis(raw.nutrition_data_per),
    imageUrl: pickImageUrl(raw),
    updatedAt: updatedSeconds !== null && updatedSeconds > 0 ? updatedSeconds * 1000 : null,
  };
}

function isKorean(locale) {
  return String(locale || '').toLowerCase().startsWith('ko');
}

export function displayName(product, locale = 'en') {
  const names = product.names || {};
  if (isKorean(locale)) return names.ko || names.default || names.en || '';
  return names.en || names.default || names.ko || '';
}

export function displayBrand(product, name = '') {
  const skip = new Set(
    [product.names?.default, product.names?.en, product.names?.ko, name]
      .filter(Boolean)
      .map((value) => value.trim().toLowerCase()),
  );
  return String(product.brands || '')
    .split(',')
    .map((part) => part.trim())
    .filter((part) => part && !skip.has(part.toLowerCase()))
    .join(', ');
}

export function displayIngredients(product, locale = 'en') {
  const text = product.ingredients || {};
  const picked = isKorean(locale) ? text.ko || text.default || text.en : text.en || text.default || text.ko;
  return picked || '';
}

export function allergenLabel(allergen, locale = 'en') {
  if (!allergen || !allergen.name) return '';
  return isKorean(locale) ? allergen.name.ko || allergen.name.en : allergen.name.en || allergen.name.ko;
}

export function additiveName(additive, locale = 'en') {
  if (!additive || !additive.name) return '';
  return isKorean(locale) ? additive.name.ko || additive.name.en : additive.name.en || additive.name.ko;
}

export function formatAmount(value, locale = 'en', maximumFractionDigits = 2) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  try {
    return new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value);
  } catch {
    const factor = 10 ** maximumFractionDigits;
    return String(Math.round(value * factor) / factor);
  }
}

/**
 * Rows in label order, with saturates and sugars indented beneath their parents.
 * Missing values are left out rather than shown as zero.
 */
export function nutritionRows(product) {
  const n = product.nutrition || {};
  const rows = [
    { key: 'energy', value: n.energyKcal, unit: 'kcal', digits: 0 },
    { key: 'fat', value: n.fat, unit: 'g', digits: 2 },
    { key: 'saturatedFat', value: n.saturatedFat, unit: 'g', digits: 2, indent: true },
    { key: 'carbohydrates', value: n.carbohydrates, unit: 'g', digits: 2 },
    { key: 'sugars', value: n.sugars, unit: 'g', digits: 2, indent: true },
    { key: 'fiber', value: n.fiber, unit: 'g', digits: 2 },
    { key: 'protein', value: n.protein, unit: 'g', digits: 2 },
    { key: 'salt', value: n.salt, unit: 'g', digits: 2 },
  ];
  return rows.filter((row) => typeof row.value === 'number' && Number.isFinite(row.value));
}

/** True when a product has almost nothing beyond its name and barcode. */
export function hasLimitedData(product) {
  const rows = nutritionRows(product);
  return !product.grade && !product.nova && rows.length === 0 && !product.ingredients?.default && !product.ingredients?.en && !product.ingredients?.ko && !product.allergens?.length && !product.additives?.length;
}
