import { CHUNK_SIZE, chunkOrigin, inSlice, unpack } from './model.js';

const STRIDE = 9;
export { STRIDE };
export const rgb = (color) => [(color >> 16) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];

function vertex(out, p, color, normal) {
  out.push(p[0], p[1], p[2], color[0], color[1], color[2], normal[0], normal[1], normal[2]);
}

export function quad(out, axis, sign, level, u, v, width, height, color) {
  const normal = [0, 0, 0];
  normal[axis] = sign;
  const point = (a, b) => {
    const p = [0, 0, 0];
    p[axis] = level;
    p[(axis + 1) % 3] = u + a * width;
    p[(axis + 2) % 3] = v + b * height;
    return p;
  };
  const corners = [point(0, 0), point(1, 0), point(1, 1), point(0, 1)];
  const indices = sign > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  for (const index of indices) vertex(out, corners[index], color, normal);
}

export function wire(box, color) {
  const buffer = [];
  const points = Array.from({ length: 8 }, (_, n) => box.min.map((v, i) => n & (1 << i) ? box.max[i] + 1.012 : v - 0.012));
  const c = rgb(color);
  for (let n = 0; n < 8; n++) {
    for (const bit of [1, 2, 4]) {
      if (n & bit) continue;
      vertex(buffer, points[n], c, [0, 0, 0]);
      vertex(buffer, points[n | bit], c, [0, 0, 0]);
    }
  }
  return buffer;
}

/** Cull hidden faces across chunk seams, then merge coplanar faces of the same color. */
export function meshChunk(world, id, slice = null) {
  const chunk = world.chunks.get(id);
  if (!chunk) return [];
  const origin = chunkOrigin(id);
  const masks = new Map();
  for (const key of chunk) {
    const p = unpack(key);
    if (!inSlice(p, slice)) continue;
    const color = world.voxels.get(key) + 1;
    for (let axis = 0; axis < 3; axis++) {
      const u = (axis + 1) % 3, v = (axis + 2) % 3;
      for (const sign of [-1, 1]) {
        const neighbor = p.slice();
        neighbor[axis] += sign;
        if (inSlice(neighbor, slice) && world.get(neighbor) !== undefined) continue;
        const level = p[axis] - origin[axis] + (sign > 0 ? 1 : 0);
        const id = (axis * 2 + (sign > 0 ? 1 : 0)) * (CHUNK_SIZE + 1) + level;
        let mask = masks.get(id);
        if (!mask) masks.set(id, mask = new Uint32Array(CHUNK_SIZE ** 2));
        mask[p[u] - origin[u] + CHUNK_SIZE * (p[v] - origin[v])] = color;
      }
    }
  }
  const buffer = [];
  for (const [index, mask] of masks) {
    const side = Math.floor(index / (CHUNK_SIZE + 1));
    const axis = side >> 1;
    const sign = side % 2 ? 1 : -1;
    const level = origin[axis] + index % (CHUNK_SIZE + 1);
    for (let v = 0; v < CHUNK_SIZE; v++) {
      for (let u = 0; u < CHUNK_SIZE; u++) {
        const value = mask[v * CHUNK_SIZE + u];
        if (!value) continue;
        let width = 1, height = 1;
        while (u + width < CHUNK_SIZE && mask[v * CHUNK_SIZE + u + width] === value) width++;
        rows: while (v + height < CHUNK_SIZE) {
          for (let x = u; x < u + width; x++) if (mask[(v + height) * CHUNK_SIZE + x] !== value) break rows;
          height++;
        }
        for (let y = v; y < v + height; y++) mask.fill(0, y * CHUNK_SIZE + u, y * CHUNK_SIZE + u + width);
        quad(buffer, axis, sign, level, u + origin[(axis + 1) % 3], v + origin[(axis + 2) % 3], width, height, rgb(value - 1));
      }
    }
  }
  return buffer;
}
