import { defaultCamera, clamp } from './camera.js';
import { MAX_VOXELS, SIZES, colorValid, inside, pack, unpack } from './model.js';

export const APP_ID = 'com.sobabear.voxelstudio';
export const FORMAT = 'voxel-studio';
export const VERSION = 1;
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const PROJECT_KEYS = Array.from({ length: 24 }, (_, i) => 'voxel-project-' + (i + 1));
export const LIBRARY_KEY = 'voxel-library';
export const LIGHTS = ['studio', 'morning', 'sunset', 'night', 'pastel', 'dramatic'];
export const defaultPalette = () => ({ set: 'nature', active: 0xeeb16f, recent: [], favorites: [], custom: [] });

export function newProject(name, size, voxels = [], now = Date.now()) {
  return {
    version: VERSION, name, size, created: now, modified: now, thumbnail: '',
    camera: defaultCamera(size), palette: defaultPalette(),
    view: { grid: true, axes: true, plane: 0, slice: null },
    presentation: { light: 'studio', direction: 0, background: null, ground: true, spin: 1 },
    voxels,
  };
}

function vector(value, fallback, min, max) {
  return Array.isArray(value) && value.length === 3 && value.every(Number.isFinite)
    ? value.map((part) => clamp(part, min, max)) : fallback;
}

function colors(values, limit) {
  return Array.isArray(values) ? [...new Set(values.slice(0, limit).filter(colorValid))] : [];
}

export function readSettings(value, size) {
  const base = newProject('', size);
  const camera = value.camera || {};
  const palette = value.palette || {};
  const view = value.view || {};
  const settings = value.presentation || {};
  return {
    camera: {
      yaw: Number.isFinite(camera.yaw) ? camera.yaw % (Math.PI * 2) : base.camera.yaw,
      pitch: Number.isFinite(camera.pitch) ? clamp(camera.pitch, -Math.PI / 2, Math.PI / 2) : base.camera.pitch,
      span: Number.isFinite(camera.span) ? clamp(camera.span, 0.8, size * 2.5) : base.camera.span,
      target: vector(camera.target, base.camera.target, -size, size * 2),
      projection: camera.projection === 'perspective' ? 'perspective' : 'orthographic',
      angle: ['iso', 'top', 'front', 'side', 'free'].includes(camera.angle) ? camera.angle : base.camera.angle,
    },
    palette: {
      set: typeof palette.set === 'string' ? palette.set.slice(0, 30) : base.palette.set,
      active: colorValid(palette.active) ? palette.active : base.palette.active,
      recent: colors(palette.recent, 12),
      favorites: colors(palette.favorites, 24),
      custom: colors(palette.custom, 24),
    },
    view: {
      grid: view.grid !== false,
      axes: view.axes !== false,
      plane: Number.isInteger(view.plane) ? clamp(view.plane, 0, size - 1) : 0,
      slice: [0, 1, 2].includes(view.slice?.axis) && Number.isInteger(view.slice.level)
        ? { axis: view.slice.axis, level: clamp(view.slice.level, 0, size - 1) } : null,
    },
    presentation: {
      light: LIGHTS.includes(settings.light) ? settings.light : 'studio',
      direction: Number.isFinite(settings.direction) ? clamp(settings.direction, -180, 180) : 0,
      background: colorValid(settings.background) ? settings.background : null,
      ground: settings.ground !== false,
      spin: Number.isFinite(settings.spin) ? clamp(settings.spin, 0.25, 3) : 1,
    },
  };
}

export function cleanName(name, fallback) {
  return typeof name === 'string' ? name.trim().slice(0, 64) || fallback : fallback;
}

function validDate(value, fallback) {
  return Number.isSafeInteger(value) && value > 0 && value <= 8.64e15 ? value : fallback;
}

export function exportProject(project, world) {
  const { name, size, created, modified, camera, palette, view, presentation } = project;
  return JSON.stringify({
    format: FORMAT, version: VERSION, name, size, created, modified, camera, palette, view, presentation,
    voxels: Array.from(world.voxels, ([key, color]) => [...unpack(key), color]),
  });
}

export function importProject(text, fallback, now = Date.now()) {
  const value = JSON.parse(text);
  if (value?.format !== FORMAT || value.version !== VERSION || !SIZES.includes(value.size)
    || !Array.isArray(value.voxels) || value.voxels.length > Math.min(MAX_VOXELS, value.size ** 3)) throw new Error('Invalid project');
  const project = newProject(cleanName(value.name, fallback), value.size, [], now);
  project.created = validDate(value.created, now);
  project.modified = validDate(value.modified, now);
  const seen = new Set();
  for (const entry of value.voxels) {
    if (!Array.isArray(entry) || entry.length !== 4) throw new Error('Invalid voxel');
    const p = entry.slice(0, 3);
    if (!inside(p, value.size) || !colorValid(entry[3])) throw new Error('Invalid voxel');
    const key = pack(p);
    if (seen.has(key)) throw new Error('Duplicate voxel');
    seen.add(key);
    project.voxels.push([key, entry[3]]);
  }
  return Object.assign(project, readSettings(value, value.size));
}

/** IndexedDB stores packed coordinates and colors without JSON stringification. */
export function saveRecord(project, world) {
  const cells = new Uint32Array(world.voxels.size * 2);
  let index = 0;
  for (const [key, color] of world.voxels) {
    cells[index++] = key;
    cells[index++] = color;
  }
  return { ...project, ...readSettings(project, project.size), voxels: cells };
}

export function loadRecord(record) {
  if (record?.version !== VERSION || !SIZES.includes(record.size) || !(record.voxels instanceof Uint32Array)
    || record.voxels.length % 2 || record.voxels.length > MAX_VOXELS * 2) return null;
  const voxels = [];
  for (let i = 0; i < record.voxels.length; i += 2) {
    const key = record.voxels[i];
    const color = record.voxels[i + 1];
    if (!inside(unpack(key), record.size) || !colorValid(color)) return null;
    voxels.push([key, color]);
  }
  return { ...record, ...readSettings(record, record.size), voxels };
}
