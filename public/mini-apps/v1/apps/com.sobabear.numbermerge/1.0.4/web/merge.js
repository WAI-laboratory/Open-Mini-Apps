/**
 * Sliding number tiles. No DOM.
 *
 * A game is a square board of tiles {id, value, r, c}. A move slides every tile as far as it
 * goes; two equal tiles that meet become one tile with their sum, once per move. Each move
 * that changes the board adds a 2 (or, one time in ten, a 4) on an empty cell.
 */

export const SIZES = [4, 5, 6];
export const DIRECTIONS = ['left', 'right', 'up', 'down'];

/** One step of a small seeded generator (mulberry32). Returns [value in 0..1, next seed]. */
export function nextRandom(seed) {
  let t = (seed + 0x6d2b79f5) >>> 0;
  const next = t;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return [((t ^ (t >>> 14)) >>> 0) / 4294967296, next];
}

export function emptyCells(game) {
  const taken = new Set(game.tiles.map((t) => t.r * game.size + t.c));
  const cells = [];
  for (let i = 0; i < game.size * game.size; i += 1) if (!taken.has(i)) cells.push([Math.floor(i / game.size), i % game.size]);
  return cells;
}

/** Adds a 2 or 4 on a random empty cell. Returns the game unchanged if the board is full. */
export function spawn(game) {
  const cells = emptyCells(game);
  if (!cells.length) return game;
  const [a, s1] = nextRandom(game.seed);
  const [b, s2] = nextRandom(s1);
  const [r, c] = cells[Math.floor(a * cells.length)];
  const tile = { id: game.nextId, value: b < 0.9 ? 2 : 4, r, c };
  return { ...game, seed: s2, nextId: game.nextId + 1, tiles: [...game.tiles, tile], spawned: tile.id };
}

export function newGame(size = 4, seed = Date.now()) {
  const n = SIZES.includes(size) ? size : 4;
  let game = { size: n, tiles: [], score: 0, moves: 0, nextId: 1, seed: seed >>> 0, over: false, spawned: 0, prev: null };
  game = spawn(game);
  game = spawn(game);
  return game;
}

/** Cells of line `i` in the order tiles travel toward, nearest the wall first. */
function line(size, dir, i) {
  const cells = [];
  for (let k = 0; k < size; k += 1) {
    if (dir === 'left') cells.push([i, k]);
    else if (dir === 'right') cells.push([i, size - 1 - k]);
    else if (dir === 'up') cells.push([k, i]);
    else cells.push([size - 1 - k, i]);
  }
  return cells;
}

export function canMove(game) {
  if (emptyCells(game).length) return true;
  const at = new Map(game.tiles.map((t) => [t.r * game.size + t.c, t.value]));
  for (let r = 0; r < game.size; r += 1) {
    for (let c = 0; c < game.size; c += 1) {
      const v = at.get(r * game.size + c);
      if (c + 1 < game.size && at.get(r * game.size + c + 1) === v) return true;
      if (r + 1 < game.size && at.get((r + 1) * game.size + c) === v) return true;
    }
  }
  return false;
}

/**
 * Slides the board.
 * @returns {{game: object, moved: boolean, gained: number, merges: {id: number, value: number, from: number[], r: number, c: number}[], gone: {id: number, r: number, c: number}[]}}
 *   `merges` are the new tiles made by merging, `gone` the tiles they replaced and where those
 *   slid to, for animation.
 */
export function slide(game, dir) {
  if (!DIRECTIONS.includes(dir) || game.over) return { game, moved: false, gained: 0, merges: [], gone: [] };
  const at = new Map(game.tiles.map((t) => [t.r * game.size + t.c, t]));
  const tiles = [];
  const merges = [];
  const gone = [];
  let nextId = game.nextId;
  let gained = 0;
  let moved = false;
  for (let i = 0; i < game.size; i += 1) {
    const cells = line(game.size, dir, i);
    const row = cells.map(([r, c]) => at.get(r * game.size + c)).filter(Boolean);
    let k = 0;
    let open = null; // the last tile placed in this line, if it can still merge
    for (const tile of row) {
      if (open && open.value === tile.value) {
        const [r, c] = cells[k - 1];
        const merged = { id: nextId, value: tile.value * 2, r, c };
        nextId += 1;
        tiles.splice(tiles.indexOf(open), 1, merged);
        gone.push({ id: open.id, r, c }, { id: tile.id, r, c });
        merges.push({ ...merged, from: [open.id, tile.id] });
        gained += merged.value;
        moved = true;
        open = null;
        continue;
      }
      const [r, c] = cells[k];
      if (r !== tile.r || c !== tile.c) moved = true;
      const placed = { id: tile.id, value: tile.value, r, c };
      tiles.push(placed);
      open = placed;
      k += 1;
    }
  }
  if (!moved) return { game, moved: false, gained: 0, merges: [], gone: [] };
  const previous = { ...game, prev: null };
  let next = { ...game, tiles, nextId, score: game.score + gained, moves: game.moves + 1, spawned: 0, prev: previous };
  next = spawn(next);
  next.over = !canMove(next);
  return { game: next, moved: true, gained, merges, gone };
}

/** One step back. Undo cannot be repeated past the move before. */
export function undo(game) {
  if (!game.prev) return game;
  return { ...game.prev, prev: null, spawned: 0 };
}

export const highestTile = (game) => game.tiles.reduce((m, t) => Math.max(m, t.value), 0);

/** Restores a saved game, or returns null if it is not usable. */
export function cleanGame(raw) {
  if (!raw || typeof raw !== 'object' || !SIZES.includes(raw.size) || !Array.isArray(raw.tiles)) return null;
  const seen = new Set();
  const tiles = [];
  for (const t of raw.tiles) {
    if (!t || !Number.isInteger(t.r) || !Number.isInteger(t.c) || t.r < 0 || t.c < 0 || t.r >= raw.size || t.c >= raw.size) return null;
    if (!Number.isInteger(t.value) || t.value < 2 || (t.value & (t.value - 1)) !== 0) return null;
    const key = t.r * raw.size + t.c;
    if (seen.has(key)) return null;
    seen.add(key);
    tiles.push({ id: Number(t.id) || 0, value: t.value, r: t.r, c: t.c });
  }
  // Ids must be unique for animation; renumber if they are not.
  let nextId = Math.max(Number(raw.nextId) || 0, ...tiles.map((t) => t.id + 1), 1);
  const ids = new Set();
  for (const t of tiles) {
    if (!t.id || ids.has(t.id)) {
      t.id = nextId;
      nextId += 1;
    }
    ids.add(t.id);
  }
  const game = {
    size: raw.size,
    tiles,
    score: Math.max(0, Math.floor(Number(raw.score) || 0)),
    moves: Math.max(0, Math.floor(Number(raw.moves) || 0)),
    nextId,
    seed: Number(raw.seed) >>> 0,
    over: false,
    spawned: 0,
    prev: null,
  };
  game.over = !canMove(game);
  if (raw.prev) {
    const prev = cleanGame({ ...raw.prev, prev: null });
    if (prev && prev.size === game.size) game.prev = prev;
  }
  return game;
}

/** Best score and tile for each size. */
export function cleanRecords(raw) {
  const records = {};
  for (const size of SIZES) {
    const r = raw && raw[size];
    records[size] = {
      score: Math.max(0, Math.floor(Number(r && r.score) || 0)),
      tile: Math.max(0, Math.floor(Number(r && r.tile) || 0)),
      games: Math.max(0, Math.floor(Number(r && r.games) || 0)),
    };
  }
  return records;
}

export function updateRecords(records, game) {
  const current = records[game.size];
  const score = Math.max(current.score, game.score);
  const tile = Math.max(current.tile, highestTile(game));
  if (score === current.score && tile === current.tile) return records;
  return { ...records, [game.size]: { ...current, score, tile } };
}

export function countGame(records, size) {
  return { ...records, [size]: { ...records[size], games: records[size].games + 1 } };
}

/** Tile values worth a cheer the first time you make them in a game. */
export const MILESTONES = [128, 256, 512, 1024, 2048, 4096, 8192, 16384, 32768, 65536];

/** Turns screen swipe distances into a direction, or null if the swipe is too short or unclear. */
export function swipeDirection(dx, dy, min = 24) {
  const ax = Math.abs(dx);
  const ay = Math.abs(dy);
  if (Math.max(ax, ay) < min) return null;
  if (ax > ay * 1.2) return dx > 0 ? 'right' : 'left';
  if (ay > ax * 1.2) return dy > 0 ? 'down' : 'up';
  return null;
}
