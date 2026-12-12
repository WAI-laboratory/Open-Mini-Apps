import { inside, pack } from './model.js';

export const PALETTES = {
  nature: [0xf4e6c6, 0xeeb16f, 0xc77756, 0x82543f, 0xb4c875, 0x7fa65d, 0x437455, 0x5baab0, 0x3e6376, 0x2b403e],
  pastel: [0xffedda, 0xfac8b2, 0xeab3c8, 0xd8bee8, 0xb6c5ef, 0xabcfe4, 0xa7daca, 0xc8e2b0, 0xf8e4a3, 0xb69f94],
  retro: [0xffdf9f, 0xe8b861, 0xd67842, 0xa9423a, 0x633c4a, 0x3a5b72, 0x518c85, 0x88aa75, 0xc5bd7c, 0x513c36],
  cyberpunk: [0xf9d34e, 0xff893c, 0xff4f78, 0xe346a8, 0x9464de, 0x554da0, 0x219bcd, 0x40dec9, 0x315177, 0x28283f],
  earth: [0xf0deb7, 0xd5b084, 0xbd885e, 0xa86c53, 0x825646, 0x6f4a38, 0x604332, 0xb0ac74, 0x797956, 0x4d5441],
  mono: [0xf8f8f3, 0xe2e3df, 0xc5c9c8, 0xaab0af, 0x8d9394, 0x737c7e, 0x5b6367, 0x444b51, 0x30363b, 0x1d2228],
  pixel: [0xfff5cf, 0xffc44f, 0xf58c45, 0xde514e, 0xad4e91, 0x5a5dba, 0x448acb, 0x4ab4aa, 0x7aba55, 0x323345],
  village: [0xf1e8ce, 0xe0be85, 0xbc8865, 0x9e5542, 0x6a4939, 0xe1a8ad, 0xad656e, 0xa7b477, 0x60795e, 0x4a4e53],
  desert: [0xffecd0, 0xeed4a7, 0xe5b580, 0xd99a64, 0xc78155, 0xb7644e, 0x8b4e47, 0x6b4541, 0x829b6d, 0x4f7f70],
  ocean: [0xecf3d8, 0xb9e0c7, 0x88d3c7, 0x52bdb9, 0x4199ab, 0x387ba2, 0x32578b, 0x34416f, 0xf4bb9f, 0xd87f79],
};

function random(seed) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.codePointAt(0), 16777619);
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ state >>> 15, state | 1);
    value ^= value + Math.imul(value ^ value >>> 7, value | 61);
    return ((value ^ value >>> 14) >>> 0) / 4294967296;
  };
}

function smallTree(set, x, y, z, kind = 0) {
  const bark = 0x865d42;
  const leaf = [0x438365, 0x6e9c54, 0xd2ad58][kind];
  for (let i = 0; i < 4; i++) set(x, y + i, z, bark);
  for (let h = 2; h < 6; h++) {
    const radius = h === 3 ? 2 : h === 5 ? 0 : 1;
    for (let a = -radius; a <= radius; a++) {
      for (let b = -radius; b <= radius; b++) {
        if (Math.abs(a) + Math.abs(b) <= radius + 1) set(x + a, y + h, z + b, leaf + ((a + b + h) % 2 ? 0x081000 : 0));
      }
    }
  }
}

export function makeTemplate(kind, size) {
  const cells = new Map();
  const set = (x, y, z, color) => { if (inside([x, y, z], size)) cells.set(pack([x, y, z]), color); };
  const box = (x, y, z, width, height, depth, color) => {
    for (let i = 0; i < width; i++) for (let j = 0; j < height; j++) for (let k = 0; k < depth; k++) set(x+i, y+j, z+k, color);
  };
  const start = Math.floor((size - 16) / 2);
  const at = (x, y, z, color) => set(x + start, y, z + start, color);
  if (kind === 'tree') {
    const mid = size >> 1;
    smallTree(set, mid, 0, mid, 0);
    return [...cells];
  }
  if (kind === 'tower') {
    const mid = (size >> 1) - 2;
    box(mid, 0, mid, 5, 9, 5, 0xad9fb0);
    box(mid - 1, 8, mid - 1, 7, 1, 7, 0x7a768e);
    for (let x = -1; x <= 5; x += 2) for (let z = -1; z <= 5; z += 2) {
      if (x === -1 || x === 5 || z === -1 || z === 5) box(mid+x, 9, mid+z, 1, 2, 1, 0xc2acb4);
    }
    box(mid+2, 3, mid+4, 1, 3, 1, 0x4e536e);
    box(mid+4, 5, mid+2, 1, 2, 1, 0x4e536e);
    return [...cells];
  }
  if (kind === 'island') return makeTerrain(size, { seed: 'Alder', width: 16, height: 4, roughness: .65, water: 0, vegetation: .25, floating: true });

  const noise = random('Alder Cabin');
  const grass = [0x81a662, 0x8bb36a, 0x94b76d, 0x99b76f, 0x7ca363];
  const stones = [0xb0a18a, 0x958973, 0xa59883];
  for (let z = 1; z <= 14; z++) for (let x = 1; x <= 14; x++) {
    if ((Math.abs(x-7.5) + Math.abs(z-7.5)) > 11.5) continue;
    const pond = z > 8 && (x - 11.45) ** 2 / 9 + (z - 11.2) ** 2 / 6 < 1;
    at(x, 0, z, stones[Math.floor(noise() * stones.length)]);
    at(x, 1, z, pond ? 0x3d7f82 : 0x9c7a56);
    at(x, 2, z, pond ? [0x559c9a, 0x5faeab, 0x66b5ac][Math.floor(noise() * 3)] : grass[Math.floor(noise() * grass.length)]);
    if (!pond && x >= 6 && x <= 7 && z >= 9 && z <= 13) at(x, 2, z, [0xcfb587, 0xdcc496][Math.floor(noise() * 2)]);
  }
  for (let z = 4; z <= 9; z++) for (let x = 4; x <= 9; x++) {
    if (x > 4 && x < 9 && z > 4 && z < 9) continue;
    for (let y = 3; y <= 6; y++) {
      const beam = (x === 4 || x === 9) && (z === 4 || z === 9);
      at(x, y, z, beam ? 0x8f5939 : y % 2 ? 0xe0ad72 : 0xe8b87b);
    }
  }
  for (let z = 3; z <= 10; z++) for (let x = 3; x <= 10; x++) {
    const y = 7 + Math.min(x - 3, 10 - x);
    const roof = [0xb75b42, 0xc76b4a, 0xd07b52, 0xbd6245];
    at(x, y, z, roof[Math.floor(noise() * roof.length)]);
    if ((z === 4 || z === 9) && x >= 4 && x <= 9) {
      for (let h = 7; h < y; h++) at(x, h, z, h % 2 ? 0xe8bb83 : 0xe0ad72);
    }
    if (x === 6 || x === 7) at(x, y + 1, z, 0xb96145);
  }
  for (let y = 9; y <= 12; y++) at(8, y, 5, y === 12 ? 0xb3a69e : 0x8a7b75);
  for (let y = 3; y <= 5; y++) at(6, y, 9, 0x6b4639);
  at(6, 4, 10, 0xb99a5c);
  at(8, 5, 9, 0x4e7473);
  at(8, 4, 10, 0xa96c43);
  for (let z = 6; z <= 7; z++) {
    at(9, 5, z, 0x597d79);
    at(10, 4, z, 0x9b6344);
  }
  for (let i = 0; i < 3; i++) at(6, 3, 10 + i, 0xc8b48e);
  smallTree(at, 2, 3, 5, 0);
  smallTree(at, 12, 3, 5, 1);
  smallTree(at, 3, 3, 11, 2);
  for (const [x, z] of [[11, 8], [13, 9], [12, 13], [4, 12], [5, 11], [9, 12], [11, 13], [2, 8]]) {
    at(x, 3, z, z % 2 ? 0xf1d584 : 0xe7a6a0);
  }
  at(11, 3, 11, 0x8ebf7d);
  at(12, 3, 12, 0x8ebf7d);
  return [...cells];
}

export function makeTerrain(size, { seed = '', width = 20, height = 6, roughness = .5, water = 2, vegetation = .18, floating = false } = {}) {
  const rand = random(seed);
  const noise = Array.from({ length: 64 }, () => rand());
  const sample = (x, z, scale) => {
    const u = x / scale, v = z / scale;
    const i = Math.floor(u), j = Math.floor(v);
    const ease = (f) => f * f * (3 - 2 * f);
    const a = ease(u - i), b = ease(v - j);
    const n = (x, z) => noise[(x + z * 13) & 63];
    return (n(i, j) * (1-a) + n(i+1, j) * a) * (1-b) + (n(i, j+1) * (1-a) + n(i+1, j+1) * a) * b;
  };
  const cells = new Map();
  const set = (x, y, z, color) => {
    const p = [x, y, z];
    if (inside(p, size)) cells.set(pack(p), color);
  };
  const extent = Math.min(width, size - 2, 40);
  const start = Math.floor((size - extent) / 2);
  const trees = [];
  for (let z = 0; z < extent; z++) for (let x = 0; x < extent; x++) {
    const radius = Math.hypot(x - (extent - 1) / 2, z - (extent - 1) / 2) / (extent / 2);
    if (floating && radius > .91 + sample(x, z, 3) * .14) continue;
    const elevation = sample(x, z, 9) * (1 - roughness * .55) + sample(x, z, 3) * roughness * .55;
    const top = Math.min(size - 1, 1 + Math.round(height * elevation) + (floating ? 3 : 0));
    const bottom = floating ? Math.floor(radius ** 1.7 * Math.min(5, top)) : 0;
    for (let y = bottom; y <= Math.max(top, water); y++) {
      const color = y > top ? 0x62a9a8 : y === top ? (top <= water + 1 ? 0xd6ba84 : 0x79a563) : y < top - 2 ? 0x927e74 : 0xaf8a64;
      set(x + start, y, z + start, color + (rand() < .27 ? 0x070604 : 0));
    }
    if (top > water + 1 && x % 4 === 2 && z % 4 === 2 && rand() < vegetation) trees.push([x + start, top + 1, z + start, Math.floor(rand() * 3)]);
  }
  for (const params of trees) smallTree(set, ...params);
  return [...cells];
}
