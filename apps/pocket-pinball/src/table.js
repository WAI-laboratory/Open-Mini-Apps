/**
 * Turns a table description from tables.js into collision geometry.
 *
 * The outer shell, shooter lane, slingshots and flippers are shared: a pinball
 * table needs a predictable drain and a familiar flipper feel. Everything that
 * makes a table different (bumpers, target banks, saucers, lanes, palette,
 * missions) comes from the data object.
 */

import { post, wall } from './physics.js';

export const TABLE_WIDTH = 400;
export const TABLE_HEIGHT = 720;
export const LEFT_WALL = 12;
export const RIGHT_WALL = 388;
export const LANE_DIVIDER = 344;
export const DRAIN_Y = 716;
export const FLIPPER_LENGTH = 68;

const OUTER_TOP = 22;
const TOP_LANE_Y = 132;

function sampleQuadratic(x0, y0, cx, cy, x1, y1, steps = 12) {
  const points = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps;
    const u = 1 - t;
    points.push({
      x: u * u * x0 + 2 * u * t * cx + t * t * x1,
      y: u * u * y0 + 2 * u * t * cy + t * t * y1,
    });
  }
  return points;
}

function addPath(colliders, points, options = {}) {
  for (let i = 0; i < points.length - 1; i += 1) {
    const a = points[i];
    const b = points[i + 1];
    colliders.push(
      wall(a.x, a.y, b.x, b.y, {
        radius: options.radius ?? 4.5,
        restitution: options.restitution ?? 0.44,
        friction: options.friction ?? 0.12,
        tag: options.tag || 'wall',
        id: options.id ? `${options.id}-${i}` : undefined,
      }),
    );
  }
}

function addSensor(sensors, sensor) {
  sensors.push(sensor);
}

export function buildTable(config) {
  const width = TABLE_WIDTH;
  const height = TABLE_HEIGHT;
  const colliders = [];
  const sensors = [];

  // Outer cabinet. The right side includes the shooter lane; the playfield's
  // right edge is the lane divider.
  const outer = [
    { x: LEFT_WALL, y: 600 },
    { x: LEFT_WALL, y: 160 },
    ...sampleQuadratic(LEFT_WALL, 160, LEFT_WALL, OUTER_TOP, 110, OUTER_TOP),
    { x: 290, y: OUTER_TOP },
    ...sampleQuadratic(290, OUTER_TOP, RIGHT_WALL, OUTER_TOP, RIGHT_WALL, 160),
    { x: RIGHT_WALL, y: 700 },
    { x: LANE_DIVIDER, y: 700 },
  ];
  addPath(colliders, outer, { id: 'outer', radius: 4.5, restitution: 0.44 });

  const divider = [
    { x: LANE_DIVIDER, y: 700 },
    { x: LANE_DIVIDER, y: 238 },
  ];
  addPath(colliders, divider, { id: 'divider', radius: 4.5, restitution: 0.4 });

  const gate = [
    { x: LANE_DIVIDER + 2, y: 238 },
    { x: RIGHT_WALL, y: 238 },
  ];
  addPath(colliders, gate, {
    id: 'lane-gate',
    radius: 3,
    restitution: 0.2,
    // A ball travelling up (negative y) may pass; a ball falling back down is
    // stopped. This is the one-way flap at the top of the shooter lane.
    tag: 'gate',
  });
  for (const collider of colliders) {
    if (collider.id && collider.id.startsWith('lane-gate')) collider.oneWay = { x: 0, y: -1 };
  }

  const leftFunnel = [
    { x: LEFT_WALL, y: 600 },
    { x: 48, y: 690 },
  ];
  addPath(colliders, leftFunnel, { id: 'left-funnel', radius: 4.5, restitution: 0.36 });
  const rightFunnel = [
    { x: LANE_DIVIDER, y: 600 },
    { x: 310, y: 690 },
  ];
  addPath(colliders, rightFunnel, { id: 'right-funnel', radius: 4.5, restitution: 0.36 });

  const topDividers = [];
  const lanes = [...config.topLanes].sort((a, b) => a.x - b.x);
  // Four rollover zones span the playfield width. The dividers between them
  // are real walls; the sensors are the zones, so a ball that falls anywhere
  // in the top band always lights exactly one lane.
  const laneBounds = [LEFT_WALL + 2];
  for (let i = 0; i < lanes.length - 1; i += 1) {
    const x = (lanes[i].x + lanes[i + 1].x) / 2;
    laneBounds.push(x);
    const dividerWall = [
      { x, y: 96 },
      { x, y: 154 },
    ];
    addPath(colliders, dividerWall, { id: `top-divider-${i}`, radius: 2.6, restitution: 0.5 });
    topDividers.push({ x, y1: 96, y2: 154 });
  }
  laneBounds.push(LANE_DIVIDER - 2);

  // Slingshots: the inner face is a live kicker, the rest is cabinet.
  const slings = [
    {
      side: 'left',
      points: [
        { x: 74, y: 520 },
        { x: 132, y: 570 },
        { x: 64, y: 588 },
      ],
    },
    {
      side: 'right',
      points: [
        { x: 306, y: 520 },
        { x: 248, y: 570 },
        { x: 314, y: 588 },
      ],
    },
  ];
  const slingVisuals = [];
  for (const sling of slings) {
    const [a, b, c] = sling.points;
    colliders.push(
      wall(a.x, a.y, b.x, b.y, {
        radius: 5,
        restitution: 0.58,
        friction: 0.08,
        kick: 450,
        tag: 'sling',
        data: { side: sling.side },
        id: `sling-${sling.side}-kick`,
      }),
    );
    colliders.push(
      wall(b.x, b.y, c.x, c.y, {
        radius: 4.5,
        restitution: 0.42,
        tag: 'wall',
        id: `sling-${sling.side}-bottom`,
      }),
    );
    colliders.push(
      wall(c.x, c.y, a.x, a.y, {
        radius: 4.5,
        restitution: 0.42,
        tag: 'wall',
        id: `sling-${sling.side}-outside`,
      }),
    );
    slingVisuals.push(sling);
  }

  // Bumpers.
  const bumpers = config.bumpers.map((bumper, index) => {
    colliders.push(
      post(bumper.x, bumper.y, bumper.r, {
        id: bumper.id,
        radius: bumper.r,
        restitution: 0.46,
        friction: 0.08,
        kick: 390,
        tag: 'bumper',
        data: { ...bumper, index },
      }),
    );
    return { ...bumper, index };
  });

  // Stand-up targets.
  const standups = (config.standups || []).map((target) => {
    colliders.push(
      post(target.x, target.y, target.r || 10, {
        id: target.id,
        restitution: 0.52,
        friction: 0.12,
        tag: 'target',
        data: { ...target },
      }),
    );
    return { ...target };
  });

  // Drop target banks. The game disables these colliders when a target falls.
  const dropBanks = (config.dropBanks || []).map((bank) => ({
    ...bank,
    targets: bank.targets.map((target) => {
      colliders.push(
        post(target.x, target.y, target.r || 9, {
          id: target.id,
          restitution: 0.42,
          friction: 0.12,
          tag: 'drop',
          data: { ...target, bank: bank.id },
        }),
      );
      return { ...target, dropId: target.id };
    }),
  }));

  // A large special stand-up (Cyber City's energy core).
  let core = null;
  if (config.core) {
    core = { ...config.core };
    colliders.push(
      post(core.x, core.y, core.r, {
        id: core.id,
        restitution: 0.58,
        friction: 0.1,
        tag: 'core',
        data: { ...core },
      }),
    );
  }

  // Mini pop bumpers: smaller and softer than the A/B/C bumpers, and kept
  // apart from them so bumper missions still mean "the three big ones".
  const minis = (config.minis || []).map((mini, index) => {
    colliders.push(
      post(mini.x, mini.y, mini.r || 11, {
        id: mini.id,
        restitution: 0.5,
        friction: 0.08,
        kick: 300,
        tag: 'mini',
        data: { ...mini, index },
      }),
    );
    return { ...mini, r: mini.r || 11, index };
  });

  // Rubber posts.
  const posts = (config.posts || []).map((item, index) => {
    colliders.push(
      post(item.x, item.y, item.r || 7, {
        id: item.id || `post-${index}`,
        restitution: 0.7,
        friction: 0.1,
        tag: 'post',
        data: { ...item },
      }),
    );
    return { ...item, id: item.id || `post-${index}` };
  });

  // Saucers are sensors, not solids: the ball drops into a hole.
  const saucers = (config.saucers || []).map((saucer) => {
    addSensor(sensors, {
      id: saucer.id,
      kind: 'saucer',
      shape: 'circle',
      x: saucer.x,
      y: saucer.y,
      r: saucer.r,
      hold: saucer.hold,
      eject: saucer.eject,
      side: saucer.kind,
      data: { ...saucer },
    });
    return { ...saucer };
  });

  // Top lanes.
  const topLanes = lanes.map((lane, index) => {
    const left = laneBounds[index];
    const right = laneBounds[index + 1];
    addSensor(sensors, {
      id: lane.id,
      kind: 'lane',
      shape: 'rect',
      x: (left + right) / 2,
      y: TOP_LANE_Y,
      w: Math.max(20, right - left - 2),
      h: 34,
      data: { ...lane, index },
    });
    return { ...lane, index };
  });

  // Rollover stars: plain sensors, lit by a ball rolling over them.
  const stars = (config.stars || []).map((star, index) => {
    addSensor(sensors, {
      id: star.id,
      kind: 'star',
      shape: 'circle',
      x: star.x,
      y: star.y,
      r: star.r || 12,
      data: { ...star, index },
    });
    return { ...star, r: star.r || 12, index };
  });

  // Inlane rollovers, used for the multiplier.
  addSensor(sensors, {
    id: 'inlane-left',
    kind: 'inlane',
    shape: 'circle',
    x: 100,
    y: 606,
    r: 16,
    data: { side: 'left' },
  });
  addSensor(sensors, {
    id: 'inlane-right',
    kind: 'inlane',
    shape: 'circle',
    x: 300,
    y: 606,
    r: 16,
    data: { side: 'right' },
  });

  // Orbit entrance / exit sensors. Entrance requires an upward pass.
  addSensor(sensors, {
    id: 'orbit-left-in',
    kind: 'orbitIn',
    shape: 'rect',
    x: 58,
    y: 430,
    w: 104,
    h: 132,
    requireUp: true,
    data: { side: 'left' },
  });
  addSensor(sensors, {
    id: 'orbit-right-in',
    kind: 'orbitIn',
    shape: 'rect',
    x: 310,
    y: 430,
    w: 66,
    h: 132,
    requireUp: true,
    data: { side: 'right' },
  });
  // One wide gate across the top: a ball that entered either orbit and then
  // reaches the upper playfield has completed the loop. The side is decided by
  // the entrance it came from, so a right-side exit from a left shot still counts.
  addSensor(sensors, {
    id: 'orbit-top-out',
    kind: 'orbitOut',
    shape: 'rect',
    x: 180,
    y: 132,
    w: 336,
    h: 128,
    data: { side: 'top' },
  });

  // Spinner.
  const spinner = config.spinner ? { ...config.spinner } : null;
  if (spinner) {
    addSensor(sensors, {
      id: spinner.id,
      kind: 'spinner',
      shape: 'rect',
      x: spinner.x,
      y: spinner.y,
      w: spinner.w + 8,
      h: spinner.h + 6,
      data: { ...spinner },
    });
  }

  // Flippers: shared geometry. The gap is deliberately a little wider than a
  // ball so a dead centre drain is possible, just like a real table.
  const flippers = [
    {
      side: 'left',
      pivotX: 120,
      pivotY: 628,
      length: FLIPPER_LENGTH,
      radius: 4.6,
      restAngle: 0.38,
      upAngle: -0.48,
      upSpeed: 18,
      downSpeed: 12,
    },
    {
      side: 'right',
      pivotX: 280,
      pivotY: 628,
      length: FLIPPER_LENGTH,
      radius: 4.6,
      restAngle: Math.PI - 0.38,
      upAngle: Math.PI + 0.48,
      upSpeed: 18,
      downSpeed: 12,
    },
  ];

  const plunger = {
    x: (LANE_DIVIDER + RIGHT_WALL) / 2,
    y: 684,
    top: 640,
  };

  const table = {
    ...config,
    width,
    height,
    drainY: DRAIN_Y,
    rescue: { x: 200, y: 512 },
    plunger,
    colliders,
    sensors,
    flippers,
    elements: {
      bumpers,
      minis,
      standups,
      dropBanks,
      core,
      posts,
      stars,
      saucers,
      topLanes,
      spinner,
    },
    visual: {
      outer,
      divider,
      gate,
      leftFunnel,
      rightFunnel,
      topDividers,
      slings: slingVisuals,
      bumpers,
      minis,
      standups,
      dropBanks,
      core,
      posts,
      stars,
      saucers,
      topLanes,
      spinner,
    },
  };
  return table;
}

export function sensorBoundingList(table) {
  return table.sensors.map((sensor) => ({
    id: sensor.id,
    kind: sensor.kind,
    x: sensor.x,
    y: sensor.y,
    r: sensor.r,
    w: sensor.w,
    h: sensor.h,
  }));
}
