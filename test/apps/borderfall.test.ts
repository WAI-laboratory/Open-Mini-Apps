import {
  BUILDING_CAPS,
  NUKE_TYPES,
  areAllied,
  answerAllianceRequest,
  breakPlayerAlliance,
  buildAt,
  canLaunchNuke,
  canPlaceBuilding,
  canPlayerAttack,
  buildingProgress,
  costFor,
  createGame,
  effectiveLevel,
  expansionTarget,
  isComplete,
  landShare,
  launchPlayerNuke,
  maxTroopsFor,
  playerPendingRequest,
  populationOf,
  restoreSerialized,
  serializeState,
  startPlayerAttack,
  startPlayerBoat,
  step,
  troopGrowthFor,
  upgradeBuilding,
  upgradeCostFor,
  validateSave,
  winThreshold,
} from '../../apps/borderfall/src/engine.js';
import {
  MAP_TYPES,
  MAP_SIZES,
  canSpawnAt,
  generateWorld,
  pickAiSpawns,
  suggestSpawn,
  waterLineClear,
} from '../../apps/borderfall/src/world.js';
import {
  MAX_TERRAIN_PIXELS,
  createTerrainFields,
  isLandAt,
  paintTerrainPixels,
  terrainScaleFor,
} from '../../apps/borderfall/src/terrain.js';
import { paletteFor } from '../../apps/borderfall/src/render.js';
import { CAMPAIGNS, STRINGS } from '../../apps/borderfall/src/strings.js';

jest.setTimeout(45000);

const neighbors = (world: { width: number; height: number; terrain: Uint8Array }, tile: number): number[] => {
  const x = tile % world.width;
  const y = Math.floor(tile / world.width);
  const out: number[] = [];
  if (x > 0) out.push(tile - 1);
  if (x + 1 < world.width) out.push(tile + 1);
  if (y > 0) out.push(tile - world.width);
  if (y + 1 < world.height) out.push(tile + world.width);
  return out;
};

const claimable = (world: { terrain: Uint8Array }, tile: number): boolean =>
  tile >= 0 && (world.terrain[tile] === 1 || world.terrain[tile] === 2);

function borderTarget(state: any, attacker: number, defender: number): number {
  const world = state.world;
  for (let tile = 0; tile < state.owner.length; tile += 1) {
    if (state.owner[tile] !== defender || !claimable(world, tile)) continue;
    if (neighbors(world, tile).some((next) => state.owner[next] === attacker)) return tile;
  }
  return -1;
}

function passLandRush(state: any): void {
  for (let i = 0; i < 80; i += 1) step(state);
}

/** Two adjacent land tiles, one per side, with predictable armies. */
function duelState({ humanTroops = 220_000, enemyTroops = 40_000, enemyTiles = 3 } = {}) {
  const world = generateWorld({ seed: 314, type: 'world', size: 'duel' });
  const state: any = createGame({
    world,
    humanSpawn: -1,
    opponents: 1,
    difficulty: 'normal',
    startingGold: 5_000_000,
    seed: 314,
  });
  state.phase = 'playing';
  state.tick = 100;
  state.owner.fill(-1);
  let left = -1;
  let right = -1;
  for (let tile = 0; tile < state.owner.length && left < 0; tile += 1) {
    if (!claimable(world, tile)) continue;
    const next = neighbors(world, tile).find((candidate) => claimable(world, candidate));
    if (next !== undefined) {
      left = tile;
      right = next;
    }
  }
  if (left < 0) throw new Error('test map needs two adjacent land tiles');
  const enemyLand = [right, ...neighbors(world, right).filter((tile) => claimable(world, tile) && tile !== left)].slice(0, enemyTiles);
  state.owner[left] = 0;
  for (const tile of enemyLand) state.owner[tile] = 1;
  state.players[0].capital = left;
  state.players[0].tiles = 1;
  state.players[0].troops = humanTroops;
  state.players[0].gold = 5_000_000;
  state.players[1].capital = right;
  state.players[1].tiles = enemyLand.length;
  state.players[1].troops = enemyTroops;
  state.players[1].gold = 100_000;
  state.players[0].alive = true;
  state.players[1].alive = true;
  state.attacks = [];
  state.boats = [];
  state.missiles = [];
  state.buildings = [];
  state.alliances = [];
  state.allianceRequests = [];
  return { state, left, right };
}

describe('Borderfall world', () => {
  test('the same seed produces the same terrain', () => {
    const a = generateWorld({ seed: 99, type: 'world', size: 'duel' });
    const b = generateWorld({ seed: 99, type: 'world', size: 'duel' });
    expect(a.terrain).toEqual(b.terrain);
    expect(a.elevation).toEqual(b.elevation);
    expect(a.landTiles).toBe(b.landTiles);
    expect(a.name).toBe(b.name);
  });

  test('every map type produces claimable land, spawns and AI capitals', () => {
    for (const type of Object.keys(MAP_TYPES)) {
      const world = generateWorld({ seed: 77, type, size: 'duel' });
      expect(world.width).toBe(MAP_SIZES.duel.width);
      expect(world.height).toBe(MAP_SIZES.duel.height);
      expect(world.landTiles).toBeGreaterThan(800);
      const human = suggestSpawn(world, 77);
      expect(canSpawnAt(world, human)).toBe(true);
      const ai = pickAiSpawns(world, human, 3, 77);
      expect(new Set(ai).size).toBe(ai.length);
      for (const tile of ai) expect(canSpawnAt(world, tile)).toBe(true);
    }
  });

  test('maps keep water at the edges and a mix of terrain', () => {
    const world = generateWorld({ seed: 8, type: 'highlands', size: 'small' });
    for (let x = 0; x < world.width; x += 1) {
      expect(world.terrain[x]).toBe(0);
      expect(world.terrain[(world.height - 1) * world.width + x]).toBe(0);
    }
    const counts = [0, 0, 0, 0];
    for (const tile of world.terrain) counts[tile] += 1;
    expect(counts[1]).toBeGreaterThan(0);
    expect(counts[2]).toBeGreaterThan(0);
    expect(counts[3]).toBeGreaterThan(0);
  });

  test('water routes need clear sea and a coastal destination', () => {
    const world = generateWorld({ seed: 2, type: 'archipelago', size: 'small' });
    let water = -1;
    let coast = -1;
    for (let tile = 0; tile < world.terrain.length; tile += 1) {
      if (world.terrain[tile] === 0) water = tile;
      if (coast < 0 && claimable(world, tile) && neighbors(world, tile).some((n) => world.terrain[n] === 0)) coast = tile;
    }
    expect(water).toBeGreaterThanOrEqual(0);
    expect(coast).toBeGreaterThanOrEqual(0);
    let clearRoute = false;
    for (let tile = 0; tile < world.terrain.length && !clearRoute; tile += 1) {
      if (world.terrain[tile] !== 0) continue;
      clearRoute = waterLineClear(world, tile, coast);
    }
    expect(clearRoute).toBe(true);
    expect(waterLineClear(world, coast, coast)).toBe(false);
  });
});

describe('Borderfall simulation', () => {
  test('the first expansion points to neutral land reachable on foot', () => {
    const world = generateWorld({ seed: 11, type: 'world', size: 'duel' });
    const state = createGame({ world, humanSpawn: -1, opponents: 1, seed: 11 });
    expect(expansionTarget(state)).toBe(-1);
    passLandRush(state);
    const tile = expansionTarget(state);
    expect(state.owner[tile]).toBe(-1);
    expect(canPlayerAttack(state, tile)).toMatchObject({ ok: true, mode: 'land' });
    state.owner.fill(state.humanId);
    expect(expansionTarget(state)).toBe(-1);
  });

  test('land rush claims land, then growth is bounded by the troop cap', () => {
    const world = generateWorld({ seed: 5, type: 'world', size: 'duel' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 3, difficulty: 'normal', seed: 5 });
    expect(state.phase).toBe('landrush');
    expect(state.players).toHaveLength(4);
    expect(state.owner[state.players[0].capital]).toBe(0);
    passLandRush(state);
    expect(state.phase).toBe('playing');
    const human = state.players[0];
    expect(human.tiles).toBeGreaterThan(80);
    expect(maxTroopsFor(state, human)).toBeGreaterThan(0);
    for (let i = 0; i < 300; i += 1) step(state);
    expect(human.troops).toBeLessThanOrEqual(maxTroopsFor(state, human) + 1);
    expect(troopGrowthFor(state, human)).toBeGreaterThanOrEqual(0);
    expect(populationOf(state, human)).toBeGreaterThan(0);
  });

  test('a neutral attack expands territory and pays losses', () => {
    const world = generateWorld({ seed: 11, type: 'world', size: 'duel' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 1, difficulty: 'normal', startingGold: 500_000, seed: 11 });
    passLandRush(state);
    const human = state.players[0];
    const before = human.tiles;
    let target = -1;
    for (let tile = 0; tile < state.owner.length; tile += 1) {
      if (state.owner[tile] !== -1 || !claimable(world, tile)) continue;
      if (neighbors(world, tile).some((next) => state.owner[next] === human.id)) {
        target = tile;
        break;
      }
    }
    expect(target).toBeGreaterThanOrEqual(0);
    const events: any[] = [];
    const result = startPlayerAttack(state, target, 0.5, events);
    expect(result.ok).toBe(true);
    expect(events.some((event) => event.type === 'attackStarted')).toBe(true);
    for (let i = 0; i < 120 && state.attacks.length; i += 1) step(state);
    expect(human.tiles).toBeGreaterThan(before);
    expect(human.stats.tilesCaptured).toBeGreaterThan(0);
    expect(human.stats.troopsLost).toBeGreaterThan(0);
    expect(human.troops).toBeLessThanOrEqual(maxTroopsFor(state, human) + 1);
  });

  test('attacking an enemy drains its army and takes its last tile', () => {
    const { state, right } = duelState();
    const enemy = state.players[1];
    const events: any[] = [];
    const result = startPlayerAttack(state, right, 0.8, events);
    expect(result.ok).toBe(true);
    for (let i = 0; i < 20 && state.players[1].alive; i += 1) step(state);
    expect(state.owner[right]).toBe(0);
    expect(enemy.alive).toBe(false);
    expect(state.players[0].stats.troopsKilled).toBeGreaterThan(0);
  });

  test('a transport boat crosses water and opens a beachhead', () => {
    const world = generateWorld({ seed: 27, type: 'archipelago', size: 'duel' });
    const coastal: number[] = [];
    for (let tile = 0; tile < world.terrain.length; tile += 1) {
      if (!claimable(world, tile)) continue;
      if (neighbors(world, tile).some((next) => world.terrain[next] === 0)) coastal.push(tile);
    }
    let port = -1;
    let target = -1;
    for (const candidate of coastal) {
      const other = coastal.find((tile) => tile !== candidate && waterLineClear(world, candidate, tile));
      if (other !== undefined) {
        port = candidate;
        target = other;
        break;
      }
    }
    expect(port).toBeGreaterThanOrEqual(0);
    expect(target).toBeGreaterThanOrEqual(0);
    const state: any = createGame({ world, humanSpawn: -1, opponents: 1, difficulty: 'normal', startingGold: 500_000, seed: 27 });
    state.phase = 'playing';
    state.tick = 100;
    state.owner.fill(-1);
    state.owner[port] = 0;
    state.owner[target] = 1;
    state.players[0].capital = port;
    state.players[0].tiles = 1;
    state.players[0].troops = 120_000;
    state.players[1].capital = target;
    state.players[1].tiles = 1;
    state.players[1].troops = 30_000;
    state.attacks = [];
    state.boats = [];
    state.buildings = [{
      id: 1,
      type: 'port',
      owner: 0,
      tile: port,
      level: 1,
      startedAt: 0,
      completeAt: 0,
    }];
    const events: any[] = [];
    const result = startPlayerBoat(state, target, 0.4, events);
    expect(result.ok).toBe(true);
    expect(events.some((event) => event.type === 'boatStarted')).toBe(true);
    for (let i = 0; i < 200 && state.players[1].alive; i += 1) step(state);
    expect(state.owner[target]).toBe(0);
    expect(events.some((event) => event.type === 'boatStarted')).toBe(true);
  });

  test('alliances block attacks, and betrayal marks the traitor', () => {
    const { state, right } = duelState();
    const requestId = state.next.request++;
    state.allianceRequests.push({
      id: requestId,
      from: 1,
      to: 0,
      createdAt: state.tick,
      expiresAt: state.tick + 100,
    });
    expect(playerPendingRequest(state)?.id).toBe(requestId);
    expect(answerAllianceRequest(state, requestId, true).ok).toBe(true);
    expect(areAllied(state, 0, 1)).toBe(true);
    expect(canPlayerAttack(state, right).ok).toBe(false);
    const events: any[] = [];
    expect(breakPlayerAlliance(state, 1, events).ok).toBe(true);
    expect(areAllied(state, 0, 1)).toBe(false);
    expect(state.players[0].traitorUntil).toBeGreaterThan(state.tick);
    expect(events.some((event) => event.type === 'betrayed')).toBe(true);
  });

  test('cities raise the cap, cost more, upgrade and stop at the cap', () => {
    const { state, left } = duelState();
    const human = state.players[0];
    human.gold = 20_000_000;
    const firstCost = costFor(state, human, 'city');
    const result = buildAt(state, 0, 'city', left, []);
    expect(result.ok).toBe(true);
    expect(human.gold).toBe(20_000_000 - firstCost);
    expect(costFor(state, human, 'city')).toBeGreaterThan(firstCost);
    const first = result.building;
    for (let i = 0; i < 30; i += 1) step(state);
    expect(isComplete(state, first)).toBe(true);
    const before = first.level;
    expect(upgradeBuilding(state, 0, first.id).ok).toBe(true);
    expect(first.level).toBe(before + 1);
    expect(upgradeCostFor(first)).toBeGreaterThan(0);
    // The cap is checked before placement, so a full category refuses another.
    for (let i = state.buildings.length; i < BUILDING_CAPS.city; i += 1) {
      state.buildings.push({
        id: 5000 + i,
        type: 'city',
        owner: 0,
        tile: i,
        level: 1,
        startedAt: 0,
        completeAt: 0,
      });
    }
    expect(canPlaceBuilding(state, 0, 'city', left).reason).toBe('limit');
  });

  test('a missile silo launches a nuke, drains troops and leaves fallout', () => {
    const { state, left, right } = duelState({ enemyTroops: 100_000 });
    state.config.nukes = true;
    state.buildings.push({
      id: 999,
      type: 'silo',
      owner: 0,
      tile: left,
      level: 1,
      startedAt: 0,
      completeAt: 0,
    });
    state.players[0].gold = 1_000_000;
    const check = canLaunchNuke(state, 0, 'atom', right);
    expect(check.ok).toBe(true);
    const events: any[] = [];
    const result = launchPlayerNuke(state, 'atom', right, events);
    expect(result.ok).toBe(true);
    const before = state.players[1].troops;
    const allEvents: any[] = [...events];
    for (let i = 0; i < NUKE_TYPES.atom.flightTicks + 2; i += 1) allEvents.push(...step(state));
    expect(state.players[1].troops).toBeLessThan(before);
    expect(state.fallout[right]).toBeGreaterThan(state.tick);
    expect(allEvents.some((event) => event.type === 'nukeImpact')).toBe(true);
  });

  test('sandbox with no rivals does not end at the first tick', () => {
    const world = generateWorld({ seed: 3, type: 'world', size: 'duel' });
    const state: any = createGame({
      world,
      humanSpawn: -1,
      opponents: 0,
      difficulty: 'normal',
      sandbox: true,
      unlimited: true,
      instantBuild: true,
      aggressiveAI: false,
      seed: 3,
    });
    for (let i = 0; i < 120; i += 1) step(state);
    expect(state.phase).toBe('playing');
    expect(state.result).toBeNull();
    expect(state.players[0].gold).toBeGreaterThanOrEqual(2_000_000);
  });

  test('the victory threshold falls after overtime', () => {
    const world = generateWorld({ seed: 1, type: 'world', size: 'duel' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 1, seed: 1 });
    state.tick = 6 * 600;
    const start = winThreshold(state);
    state.tick = 12 * 600;
    expect(start).toBe(80);
    expect(winThreshold(state)).toBeLessThan(start);
    expect(winThreshold(state)).toBeGreaterThanOrEqual(30);
  });

  test('a match survives a JSON save and resume with the same outcome', () => {
    const world = generateWorld({ seed: 21, type: 'world', size: 'duel' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 3, difficulty: 'normal', spectator: true, seed: 21 });
    for (let i = 0; i < 700; i += 1) step(state);
    const raw = JSON.parse(JSON.stringify(serializeState(state)));
    const restored = restoreSerialized(raw);
    expect(restored).not.toBeNull();
    expect(validateSave(restored).ok).toBe(true);
    expect(restored.tick).toBe(state.tick);
    expect(restored.owner.length).toBe(state.owner.length);
    for (let i = 0; i < 100; i += 1) {
      step(state);
      step(restored);
    }
    expect(Array.from(restored.owner)).toEqual(Array.from(state.owner));
    expect(restored.players.map((p: any) => p.troops)).toEqual(state.players.map((p: any) => p.troops));
  });

  test('AI-only matches finish without a human', () => {
    const world = generateWorld({ seed: 42, type: 'world', size: 'medium' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 7, difficulty: 'normal', spectator: true, seed: 42 });
    expect(state.humanId).toBe(-1);
    for (let i = 0; i < 25_000 && state.phase !== 'ended'; i += 1) step(state);
    expect(state.phase).toBe('ended');
    expect(state.result).toBeTruthy();
    expect(['land', 'last']).toContain(state.result.reason);
    expect(state.result.winnerId).toBeGreaterThanOrEqual(0);
    const alive = state.players.filter((player: any) => player.alive);
    expect(alive.length).toBeGreaterThanOrEqual(1);
    if (state.result.reason === 'land') {
      expect(landShare(state, state.result.winnerId)).toBeGreaterThanOrEqual(winThreshold(state) - 0.01);
    } else {
      expect(alive.map((player: any) => player.id)).toEqual([state.result.winnerId]);
    }
  });

  test('a seeded match is deterministic', () => {
    const world = generateWorld({ seed: 55, type: 'world', size: 'small' });
    const a: any = createGame({ world, humanSpawn: -1, opponents: 4, difficulty: 'hard', spectator: true, seed: 55 });
    const b: any = createGame({ world, humanSpawn: -1, opponents: 4, difficulty: 'hard', spectator: true, seed: 55 });
    for (let i = 0; i < 900; i += 1) {
      step(a);
      step(b);
    }
    expect(Array.from(a.owner)).toEqual(Array.from(b.owner));
    expect(a.rng).toBe(b.rng);
  });

  test('upgrading a city keeps its current bonus and restarts the progress bar', () => {
    const world = generateWorld({ seed: 42, type: 'world', size: 'small' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 1, difficulty: 'easy', startingGold: 2_000_000, seed: 42 });
    passLandRush(state);
    const human = state.players[0];
    let built: any = null;
    for (let tile = 0; tile < state.owner.length && !built; tile += 1) {
      if (state.owner[tile] !== 0) continue;
      const result: any = buildAt(state, 0, 'city', tile);
      if (result.ok) built = result.building;
    }
    expect(built).toBeTruthy();
    while (!isComplete(state, built)) step(state);
    const capBefore = maxTroopsFor(state, human);
    human.troops = capBefore;
    expect(upgradeBuilding(state, 0, built.id).ok).toBe(true);
    expect(buildingProgress(state, built)).toBeLessThan(0.1);
    expect(effectiveLevel(state, built)).toBe(1);
    step(state);
    // The cap did not drop while level 2 is under construction, so no troops vanish.
    expect(maxTroopsFor(state, human)).toBeGreaterThanOrEqual(capBefore);
    expect(human.troops).toBeGreaterThan(capBefore * 0.97);
    while (!isComplete(state, built)) step(state);
    expect(effectiveLevel(state, built)).toBe(2);
    expect(maxTroopsFor(state, human)).toBeGreaterThan(capBefore);
  });

  test('troops above a lowered cap bleed away instead of vanishing at once', () => {
    const world = generateWorld({ seed: 7, type: 'world', size: 'duel' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 1, seed: 7 });
    passLandRush(state);
    const human = state.players[0];
    const cap = maxTroopsFor(state, human);
    human.troops = cap * 2;
    step(state);
    expect(human.troops).toBeGreaterThan(cap * 1.9);
    for (let i = 0; i < 600; i += 1) step(state);
    expect(human.troops).toBeLessThan(cap * 1.05);
  });

  test('a transport boat never leaves its owner with negative troops', () => {
    const world = generateWorld({ seed: 3, type: 'archipelago', size: 'small' });
    const state: any = createGame({ world, humanSpawn: -1, opponents: 2, startingGold: 2_000_000, seed: 3 });
    passLandRush(state);
    const human = state.players[0];
    let port: any = null;
    for (let tile = 0; tile < state.owner.length && !port; tile += 1) {
      if (state.owner[tile] !== 0) continue;
      const result: any = buildAt(state, 0, 'port', tile);
      if (result.ok) port = result.building;
    }
    expect(port).toBeTruthy();
    while (!isComplete(state, port)) step(state);
    let target = -1;
    for (let tile = 0; tile < state.owner.length && target < 0; tile += 1) {
      if (state.owner[tile] === 0 || !claimable(world, tile)) continue;
      if (canPlayerAttack(state, tile).mode === 'boat') target = tile;
    }
    expect(target).toBeGreaterThanOrEqual(0);
    human.troops = 800;
    const small: any = startPlayerBoat(state, target, 1);
    expect(small.ok).toBe(false);
    expect(human.troops).toBe(800);
    human.troops = 5_000;
    const ok: any = startPlayerBoat(state, target, 1);
    expect(ok.ok).toBe(true);
    expect(human.troops).toBeGreaterThanOrEqual(500);
  });
});

describe('Borderfall terrain layer', () => {
  test('tile-centre water and land samples match terrain for every map size and seed', () => {
    for (const size of Object.keys(MAP_SIZES)) {
      for (const seed of [7, 42, 314]) {
        const world = generateWorld({ seed, type: 'world', size });
        const fields = createTerrainFields(world);
        let mismatches = 0;
        for (let tile = 0; tile < world.terrain.length; tile += 1) {
          const x = (tile % world.width) + 0.5;
          const y = Math.floor(tile / world.width) + 0.5;
          const expected = world.terrain[tile] !== 0;
          if (isLandAt(world, x, y, fields) !== expected) mismatches += 1;
        }
        expect(mismatches).toBe(0);
      }
    }
  });

  test('terrain scale is 4x4 up to 64,000 tiles, 3x3 above, and stays under the pixel cap', () => {
    expect(terrainScaleFor(MAP_SIZES.duel)).toBe(4);
    expect(terrainScaleFor(MAP_SIZES.small)).toBe(4);
    expect(terrainScaleFor(MAP_SIZES.medium)).toBe(4);
    expect(terrainScaleFor(MAP_SIZES.large)).toBe(3);
    const large = generateWorld({ seed: 11, type: 'world', size: 'large' });
    expect(large.width * large.height * terrainScaleFor(large) ** 2).toBeLessThanOrEqual(MAX_TERRAIN_PIXELS);
    expect(terrainScaleFor({ width: 500, height: 500 })).toBe(2);
  });

  test('repainting the same world and palette gives the same pixels', () => {
    const world = generateWorld({ seed: 314, type: 'world', size: 'duel' });
    const palette = paletteFor('dark');
    const first = paintTerrainPixels(world, palette, terrainScaleFor(world));
    const second = paintTerrainPixels(world, palette, terrainScaleFor(world));
    expect(first.width).toBe(second.width);
    expect(first.height).toBe(second.height);
    expect(first.pixels).toEqual(second.pixels);
    const light = paintTerrainPixels(world, paletteFor('light'), terrainScaleFor(world));
    expect(light.pixels).not.toEqual(first.pixels);
  });
});

describe('Borderfall copy and campaigns', () => {
  test('English and Korean string tables cover the same keys', () => {
    const en = Object.keys(STRINGS.en).sort();
    const ko = Object.keys(STRINGS.ko).sort();
    expect(ko).toEqual(en);
    for (const campaign of CAMPAIGNS) {
      expect(STRINGS.en[campaign.nameKey]).toBeTruthy();
      expect(STRINGS.ko[campaign.nameKey]).toBeTruthy();
      expect(STRINGS.en[campaign.blurbKey]).toBeTruthy();
      expect(STRINGS.ko[campaign.blurbKey]).toBeTruthy();
      expect(MAP_TYPES[campaign.mapType]).toBeTruthy();
      expect(MAP_SIZES[campaign.mapSize]).toBeTruthy();
    }
  });
});
