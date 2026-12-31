export const SIZES = [16, 32, 64, 128];
export const MAX_VOXELS = 100_000;
export const MAX_OPERATION = 20_000;
export const CHUNK_SIZE = 16;
export const SIDES = [[-1, 0, 0], [1, 0, 0], [0, -1, 0], [0, 1, 0], [0, 0, -1], [0, 0, 1]];

export const pack = ([x, y, z]) => x | (y << 7) | (z << 14);
export const unpack = (key) => [key & 127, (key >> 7) & 127, key >> 14];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const inside = (p, size) => p.length === 3 && p.every((v) => Number.isInteger(v) && v >= 0 && v < size);
export const inSlice = (p, slice) => !slice || p[slice.axis] === slice.level;
export const chunkAt = ([x, y, z]) => (x >> 4) | ((y >> 4) << 4) | ((z >> 4) << 8);
export const chunkOrigin = (id) => [(id & 15) * 16, ((id >> 4) & 15) * 16, (id >> 8) * 16];
export const hex = (color) => '#' + color.toString(16).padStart(6, '0');
export const parseColor = (value) => typeof value === 'string' && /^#[\da-f]{6}$/i.test(value) ? parseInt(value.slice(1), 16) : null;
export const colorValid = (value) => Number.isInteger(value) && value >= 0 && value <= 0xffffff;

export class VoxelWorld {
  constructor(size, voxels = []) {
    this.size = size;
    this.voxels = new Map();
    this.chunks = new Map();
    this.dirty = new Set();
    this.columns = new Uint16Array(size * size);
    for (const [key, color] of voxels) this.set(unpack(key), color);
  }

  get(p) {
    return inside(p, this.size) ? this.voxels.get(pack(p)) : undefined;
  }

  set(p, color) {
    if (!inside(p, this.size) || (color !== undefined && !colorValid(color))) return false;
    const key = pack(p);
    const previous = this.voxels.get(key);
    if (previous === color || (previous === undefined && this.voxels.size >= MAX_VOXELS)) return false;
    const chunk = chunkAt(p);
    let cells = this.chunks.get(chunk);
    if (color === undefined) {
      this.voxels.delete(key);
      cells.delete(key);
      if (!cells.size) this.chunks.delete(chunk);
    } else {
      this.voxels.set(key, color);
      if (!cells) this.chunks.set(chunk, cells = new Set());
      cells.add(key);
    }
    this.dirty.add(chunk);
    if ((previous === undefined) !== (color === undefined)) {
      this.columns[p[0] + p[2] * this.size] += color === undefined ? -1 : 1;
      for (const side of SIDES) {
        const next = add(p, side);
        if (inside(next, this.size) && chunkAt(next) !== chunk) this.dirty.add(chunkAt(next));
      }
    }
    return true;
  }
}

export class History {
  constructor(world, maxChanges = 300_000) {
    this.world = world;
    this.maxChanges = maxChanges;
    this.past = [];
    this.future = [];
    this.changeCount = 0;
    this.pending = null;
  }

  begin() {
    if (!this.pending) this.pending = new Map();
  }

  write(p, color) {
    this.begin();
    const before = this.world.get(p);
    if (!this.world.set(p, color)) return false;
    const key = pack(p);
    const first = this.pending.has(key) ? this.pending.get(key)[0] : before;
    if (first === color) this.pending.delete(key);
    else this.pending.set(key, [first, color]);
    return true;
  }

  commit() {
    const changes = this.pending;
    this.pending = null;
    if (!changes?.size) return false;
    this.future.length = 0;
    this.past.push(changes);
    this.changeCount += changes.size;
    while (this.past.length > 1 && (this.changeCount > this.maxChanges || this.past.length > 100)) {
      this.changeCount -= this.past.shift().size;
    }
    return true;
  }

  apply(changes, index) {
    // Remove cells first so a move or replacement also works at the world limit.
    for (const [key, values] of changes) if (values[index] === undefined) this.world.set(unpack(key), undefined);
    for (const [key, values] of changes) if (values[index] !== undefined) this.world.set(unpack(key), values[index]);
  }

  cancel() {
    if (this.pending) this.apply(this.pending, 0);
    this.pending = null;
  }

  undo() {
    const changes = this.past.pop();
    if (!changes) return false;
    this.apply(changes, 0);
    this.future.push(changes);
    this.changeCount -= changes.size;
    return true;
  }

  redo() {
    const changes = this.future.pop();
    if (!changes) return false;
    this.apply(changes, 1);
    this.past.push(changes);
    this.changeCount += changes.size;
    return true;
  }
}

export function bounds(a, b) {
  return { min: a.map((v, axis) => Math.min(v, b[axis])), max: a.map((v, axis) => Math.max(v, b[axis])) };
}

export function regionSize(box) {
  return box.max.map((value, axis) => value - box.min[axis] + 1);
}

export function* region(box) {
  for (let z = box.min[2]; z <= box.max[2]; z++) {
    for (let y = box.min[1]; y <= box.max[1]; y++) {
      for (let x = box.min[0]; x <= box.max[0]; x++) yield [x, y, z];
    }
  }
}

export function selectVoxels(world, box) {
  const selected = [];
  for (const [key, color] of world.voxels) {
    const p = unpack(key);
    if (p.every((v, axis) => v >= box.min[axis] && v <= box.max[axis])) selected.push([p, color]);
  }
  return selected;
}

export function voxelBounds(voxels) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const key of voxels.keys()) {
    const p = unpack(key);
    for (let axis = 0; axis < 3; axis++) {
      min[axis] = Math.min(min[axis], p[axis]);
      max[axis] = Math.max(max[axis], p[axis]);
    }
  }
  return min[0] === Infinity ? null : { min, max };
}

export function transformVoxels(cells, box, { turns = 0, mirror = -1, offset = [0, 0, 0] } = {}) {
  const [width, , depth] = regionSize(box);
  const rotation = ((turns % 4) + 4) % 4;
  const dimensions = regionSize(box);
  const origin = add(box.min, offset);
  return cells.map(([p, color]) => {
    const local = p.map((value, axis) => value - box.min[axis]);
    if (mirror >= 0) local[mirror] = dimensions[mirror] - 1 - local[mirror];
    let [x, y, z] = local;
    if (rotation === 1) [x, z] = [depth - 1 - z, x];
    else if (rotation === 2) [x, z] = [width - 1 - x, depth - 1 - z];
    else if (rotation === 3) [x, z] = [z, width - 1 - x];
    return [add(origin, [x, y, z]), color];
  });
}

export function* mirrored(p, axes, size) {
  const points = [p];
  for (let axis = 0; axis < 3; axis++) {
    if (!(axes & (1 << axis))) continue;
    for (const point of points.slice()) {
      const copy = point.slice();
      copy[axis] = size - 1 - copy[axis];
      points.push(copy);
    }
  }
  yield* points;
}

export function* line(a, b) {
  const change = b.map((v, axis) => v - a[axis]);
  const steps = Math.max(...change.map(Math.abs));
  yield a;
  for (let i = 1; i <= steps; i++) yield a.map((v, axis) => Math.round(v + change[axis] * i / steps));
}

export function connected(world, start, slice, limit = MAX_OPERATION) {
  const color = world.get(start);
  if (color === undefined || !inSlice(start, slice)) return [];
  const cells = [start];
  const seen = new Set([pack(start)]);
  for (let i = 0; i < cells.length; i++) {
    for (const side of SIDES) {
      const p = add(cells[i], side);
      if (!inSlice(p, slice) || world.get(p) !== color || seen.has(pack(p))) continue;
      if (cells.length === limit) return null;
      cells.push(p);
      seen.add(pack(p));
    }
  }
  return cells;
}

export function shapeVoxels(kind, box, hollow = false) {
  const size = regionSize(box);
  if (size.reduce((a, b) => a * b, 1) > MAX_OPERATION) return null;
  const has = (p) => {
    if (p.some((v, i) => v < box.min[i] || v > box.max[i])) return false;
    const [x, y, z] = p.map((v, i) => 2 * (v - box.min[i] + 0.5) / size[i] - 1);
    const taper = 1 - (p[1] - box.min[1]) / size[1];
    if (kind === 'sphere') return x * x + y * y + z * z <= 1;
    if (kind === 'cylinder') return x * x + z * z <= 1;
    if (kind === 'cone') return x * x + z * z <= taper * taper + 0.5 / Math.min(size[0], size[2]) ** 2;
    if (kind === 'pyramid') return Math.max(Math.abs(x), Math.abs(z)) <= Math.max(taper, 1 / Math.min(size[0], size[2]));
    return true;
  };
  const cells = [];
  for (const p of region(box)) {
    if (has(p) && (!hollow || SIDES.some((side) => !has(add(p, side))))) cells.push(p);
  }
  return cells;
}
