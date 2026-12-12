import { add, bounds, connected, inSlice, inside, line, MAX_OPERATION, MAX_VOXELS, mirrored, pack,
  region, regionSize, selectVoxels, shapeVoxels, SIDES, transformVoxels, unpack } from './model.js';

export class Editor {
  constructor(world, history) {
    this.world = world;
    this.history = history;
    this.selection = null;
    this.anchor = null;
    this.placement = null;
    this.clipboard = null;
    this.symmetry = 0;
  }

  stamp(points, color, kind, slice) {
    const method = kind === 'brush' ? 'build' : kind;
    for (const point of points) for (const p of mirrored(point, this.symmetry, this.world.size)) {
      if (!inside(p, this.world.size) || !inSlice(p, slice)) continue;
      const existing = this.world.get(p);
      if (method === 'build' && existing === undefined) this.history.write(p, color);
      if (method === 'paint' && existing !== undefined) this.history.write(p, color);
      if (method === 'erase') this.history.write(p, undefined);
    }
  }

  brush(point, axis, size) {
    const bbox = bounds(point, point);
    for (let i = 0; i < 3; i++) {
      if (i === axis) continue;
      bbox.min[i] -= Math.floor((size - 1) / 2);
      bbox.max[i] += Math.floor(size / 2);
    }
    return [...region(bbox)];
  }

  shape(kind, a, b, height, hollow, color, slice) {
    const box = bounds(a, b);
    if (kind === 'cube') {
      const edge = Math.max(...regionSize(box), height);
      box.max = box.min.map((v) => v + edge - 1);
    } else if (kind !== 'line' && box.max[1] === box.min[1]) box.max[1] += height - 1;
    if (!inside(box.min, this.world.size) || !inside(box.max, this.world.size)) return 'outside';
    const points = kind === 'line' ? [...line(a, b)] : shapeVoxels(kind, box, hollow);
    if (!points) return 'operationLimit';
    const cells = new Map();
    for (const p of points) for (const q of mirrored(p, this.symmetry, this.world.size)) {
      if (inSlice(q, slice)) cells.set(pack(q), color);
    }
    this.placement = { cells: [...cells].map(([key, value]) => [unpack(key), value]) };
    this.anchor = null;
    return '';
  }

  copy() {
    if (!this.selection) return 'noSelection';
    const cells = selectVoxels(this.world, this.selection);
    if (!cells.length) return 'noSelection';
    this.clipboard = { cells, box: this.selection };
    return '';
  }

  placeAt(source, point, turns = 0) {
    const offset = point.map((v, i) => v - source.box.min[i]);
    const cells = transformVoxels(source.cells, source.box, { turns, offset });
    if (cells.some(([p]) => !inside(p, this.world.size))) return 'outside';
    this.placement = { cells };
    return '';
  }

  apply(cells, removals = []) {
    const remove = new Set(removals.map(pack));
    const changes = new Map();
    for (const [p, color] of cells) {
      if (!inside(p, this.world.size)) return 'outside';
      changes.set(pack(p), color);
    }
    let next = this.world.voxels.size - remove.size;
    for (const key of changes.keys()) if (remove.has(key) || !this.world.voxels.has(key)) next++;
    if (next > MAX_VOXELS) return 'worldLimit';
    this.history.begin();
    for (const key of remove) this.history.write(unpack(key), undefined);
    for (const [key, color] of changes) this.history.write(unpack(key), color);
    return '';
  }

  transform(action, options) {
    if (!this.selection) return 'noSelection';
    const cells = selectVoxels(this.world, this.selection);
    if (!cells.length) return 'noSelection';
    const targets = transformVoxels(cells, this.selection, options);
    const cellKeys = new Set(cells.map(([p]) => pack(p)));
    if (targets.some(([p]) => this.world.get(p) !== undefined && (action === 'duplicate' || !cellKeys.has(pack(p))))) {
      return 'overlap';
    }
    const error = this.apply(targets, action === 'duplicate' ? [] : cells.map(([p]) => p));
    if (error) return error;
    this.selection = targets.reduce((box, [p]) => box
      ? { min: box.min.map((v, i) => Math.min(v, p[i])), max: box.max.map((v, i) => Math.max(v, p[i])) }
      : bounds(p, p), null);
    return '';
  }

  fill(position, color, slice) {
    let points;
    if (this.selection && position.every((v, i) => v >= this.selection.min[i] && v <= this.selection.max[i])) {
      if (regionSize(this.selection).reduce((a, b) => a * b, 1) > MAX_OPERATION) return 'operationLimit';
      points = [...region(this.selection)].filter((p) => inSlice(p, slice));
    } else {
      points = connected(this.world, position, slice);
      if (!points) return 'operationLimit';
    }
    const targets = [];
    for (const p of points) for (const q of mirrored(p, this.symmetry, this.world.size)) {
      if (inSlice(q, slice)) targets.push([q, color]);
    }
    return this.apply(targets);
  }

  extrude(hit, depth, direction, slice) {
    const side = direction === 'face' ? hit.normal : SIDES[Number(direction)];
    const surface = this.selection ? selectVoxels(this.world, this.selection) : [[hit.cell, hit.color]];
    const targets = [];
    for (const [p, color] of surface) {
      if (this.world.get(add(p, side)) !== undefined) continue;
      const next = p.slice();
      for (let i = 0; i < depth; i++) {
        for (let j = 0; j < 3; j++) next[j] += side[j];
        if (!inside(next, this.world.size) || !inSlice(next, slice) || this.world.get(next) !== undefined) break;
        if (targets.length >= MAX_OPERATION) return 'operationLimit';
        targets.push([next.slice(), color]);
      }
    }
    return this.apply(targets);
  }
}
