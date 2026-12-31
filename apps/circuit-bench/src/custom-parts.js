/**
 * Declarative user-made parts. A custom part picks one of a small set of safe
 * behaviors and one free pin; definitions are plain JSON and never run code.
 */
import { LED_COLORS } from './circuit.js';

export const CUSTOM_MAX = 24;
export const CUSTOM_NAME_MAX = 24;

export const CUSTOM_BEHAVIORS = {
  button: { kind: 'input', pinKind: 'digital', icon: 'button' },
  switch: { kind: 'input', pinKind: 'digital', icon: 'switch' },
  analog: { kind: 'input', pinKind: 'analog', icon: 'sensor' },
  lamp: { kind: 'output', pinKind: 'digital', icon: 'led', color: true },
  relay: { kind: 'output', pinKind: 'digital', icon: 'relay' },
  motor: { kind: 'output', pinKind: 'digital', icon: 'motor' },
  buzzer: { kind: 'output', pinKind: 'digital', icon: 'buzzer' },
  servo: { kind: 'output', pinKind: 'digital', icon: 'servo' },
};
export const CUSTOM_BEHAVIOR_ORDER = Object.keys(CUSTOM_BEHAVIORS);
export const CUSTOM_COLORS = Object.keys(LED_COLORS);

const ID_PATTERN = /^[a-z][a-z0-9-]{1,31}$/;

export function cleanCustomName(raw) {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, CUSTOM_NAME_MAX)
    .trim();
}

export function customBehavior(value) {
  return typeof value === 'string' && Object.hasOwn(CUSTOM_BEHAVIORS, value) ? value : null;
}

export function customColor(value, behavior) {
  return CUSTOM_BEHAVIORS[behavior] && CUSTOM_BEHAVIORS[behavior].color && Object.hasOwn(LED_COLORS, value) ? value : 'red';
}

export function validCustomId(value) {
  return typeof value === 'string' && ID_PATTERN.test(value);
}

export function nextCustomId(existing = []) {
  const ids = new Set(existing.map((def) => def && def.id));
  let id = '';
  do {
    id = `my-${Math.random().toString(36).slice(2, 8)}`;
  } while (!ID_PATTERN.test(id) || ids.has(id));
  return id;
}

function cleanFields(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = cleanCustomName(raw.name);
  const behavior = customBehavior(raw.behavior);
  if (!name || !behavior) return null;
  return { name, behavior, color: customColor(raw.color, behavior) };
}

/** Makes a new definition, keeping raw.id when it is valid and unused. */
export function createCustomDef(raw, existing = []) {
  const fields = cleanFields(raw);
  if (!fields) return null;
  const usableId = validCustomId(raw.id) && !existing.some((def) => def && def.id === raw.id);
  return { id: usableId ? raw.id : nextCustomId(existing), ...fields };
}

/** Updates name, behavior and color while keeping the definition's id. */
export function updateCustomDef(def, raw) {
  const fields = cleanFields(raw);
  if (!fields || !def || !validCustomId(def.id)) return null;
  return { id: def.id, ...fields };
}

/** Validates untrusted stored definitions, dropping bad entries and duplicate ids. */
export function sanitizeCustomDefs(raw) {
  if (!Array.isArray(raw)) return [];
  const defs = [];
  const ids = new Set();
  for (const item of raw.slice(0, CUSTOM_MAX * 2)) {
    const fields = cleanFields(item);
    if (!fields) continue;
    if (defs.length >= CUSTOM_MAX) break;
    const id = validCustomId(item.id) && !ids.has(item.id) ? item.id : nextCustomId(defs);
    ids.add(id);
    defs.push({ id, ...fields });
  }
  return defs;
}

export function customIconName(defOrPart) {
  const behavior = customBehavior(defOrPart && defOrPart.behavior);
  return behavior ? CUSTOM_BEHAVIORS[behavior].icon : 'info';
}

export function customBehaviorLabelKey(behavior) {
  return `board.custom.behavior.${customBehavior(behavior) || 'button'}`;
}

export function customHintKey(behavior) {
  return `board.custom.hint.${customBehavior(behavior) || 'button'}`;
}
