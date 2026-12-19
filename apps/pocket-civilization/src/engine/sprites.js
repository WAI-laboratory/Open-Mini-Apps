// The same pixel art marks a villager or a building on the map and in the inspector shortcuts.
function stamp(ctx, rows, colors, x, y, size) {
  const scale = size / rows.length;
  const left = x - rows[0].length * scale / 2;
  const top = y - size / 2;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    for (let j = 0; j < row.length; j += 1) {
      const color = colors[row[j]];
      if (!color) continue;
      ctx.fillStyle = color;
      const px = Math.round(left + j * scale);
      const py = Math.round(top + i * scale);
      ctx.fillRect(px, py, Math.round(left + (j + 1) * scale) - px, Math.round(top + (i + 1) * scale) - py);
    }
  }
}

const cottage = [
  '.........kk..',
  '.....kkk.kb..',
  '....krrrkkb..',
  '...krllrddkk.',
  '..krlrrlrddk.',
  '.krlllrlrdddk',
  'krrrrrrrrdddk',
  'kkkkkkkkkkkkk',
  '.kwywywwwwbk.',
  '.kwyywkkwwbk.',
  '.kwwwwkbywbk.',
  '.kbbbwkkbbbk.',
  '.kkkkkkkkkkk.',
];
const field = [
  '.............',
  '..t...t..t...',
  '.gyg.gyg.yg..',
  '.tyt.tyt.tyt.',
  'kbgbbbgbbgbbk',
  'kddtddtddtddk',
  'kbgyggyggygyk',
  'kbbtbbtbbtbbk',
  'kddgddgddgddk',
  'kbbbbbbbbbbbk',
  'kkkkkkkkkkkkk',
  '.............',
  '.............',
];
const palette = {
  k: '#352a31', b: '#92573a', w: '#ffdea2', y: '#ffe966', g: '#9db439', t: '#eef361',
  l: '#ff9d4f', r: '#df5e36', d: '#8d3432',
};

export function drawHomestead(ctx, type, x, y, size) {
  stamp(ctx, type === 'farm' ? field : cottage, palette, x, y, size);
}

const coat = ['#eb634a', '#58c8e2', '#ffbc45', '#ad91fc', '#8fe17b'];
const skin = ['#ffce92', '#ea9964', '#c88556'];
const hair = ['#7c4323', '#4c3532', '#c58339'];
export function drawVillager(ctx, human, x, y, size, step = 0, uniform) {
  const colors = {
    k: '#302536', h: hair[human.id % hair.length], s: skin[human.id % skin.length],
    c: uniform || coat[human.id % coat.length], b: '#674134', g: '#ffdf65', w: '#fff0c6',
  };
  stamp(ctx, [
    human.occupation === 'leader' ? '.g.g.g.' : '.......',
    '.kkkkk.',
    'khhhhhk',
    'khssssk',
    'ksksksk',
    '.ksssk.',
    '.kwwwk.',
    'kscccsk',
    '.kcbck.',
    '.kccck.',
    step < 0 ? '..k.kk.' : step > 0 ? '.kk.k..' : '.kk.kk.',
    step < 0 ? '.kk....' : step > 0 ? '....kk.' : '.......',
  ], colors, x, y, size);
}
