/**
 * Pocket Pinball physics.
 *
 * A small, purpose-built 2D solver for a pinball table: circles, capsules and
 * line-segment walls, rotating capsule flippers and fixed substeps. It is not a
 * general rigid-body engine; every shortcut here exists because a pinball table
 * is a set of convex, static surfaces plus a handful of moving capsules.
 *
 * Units are table units (the playfield is roughly 400 x 720). Gravity points
 * down the inclined playfield. The simulation runs at a fixed 240 Hz with a
 * maximum ball speed below `12 units per step`, which keeps the 9-unit ball out
 * of walls even at full speed: no continuous-cast ray test needed, but the
 * small step is the reason tunneling does not happen.
 *
 * DOM-free and deterministic given a seed, so Jest can run entire games.
 */

export const PHYSICS_STEP = 1 / 240;
export const GRAVITY = 900;
export const MAX_BALL_SPEED = 1780;
export const BALL_RADIUS = 9;
export const LAUNCH_MIN_SPEED = 760;
export const LAUNCH_MAX_SPEED = 1500;

export const clamp = (value, min, max) => (value < min ? min : value > max ? max : value);
export const lerp = (a, b, t) => a + (b - a) * t;

/** Deterministic xorshift PRNG so tests and replays are stable. */
export function createRng(seed = 1) {
  let s = (seed || 1) >>> 0;
  return function next() {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4294967296;
  };
}

export function launchSpeedFor(power) {
  const p = clamp(Number(power) || 0, 0, 1);
  return LAUNCH_MIN_SPEED + (LAUNCH_MAX_SPEED - LAUNCH_MIN_SPEED) * p;
}

export function distanceToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lengthSq = dx * dx + dy * dy;
  let t = lengthSq > 0 ? ((px - x1) * dx + (py - y1) * dy) / lengthSq : 0;
  t = clamp(t, 0, 1);
  const x = x1 + dx * t;
  const y = y1 + dy * t;
  return { x, y, t, distance: Math.hypot(px - x, py - y) };
}

let nextColliderId = 1;

/** A static capsule: a wall segment with a thickness radius. */
export function wall(x1, y1, x2, y2, options = {}) {
  return {
    id: options.id || `wall-${nextColliderId++}`,
    type: 'wall',
    x1,
    y1,
    x2,
    y2,
    radius: options.radius ?? 4,
    restitution: options.restitution ?? 0.42,
    friction: options.friction ?? 0.14,
    kick: options.kick || 0,
    enabled: options.enabled !== false,
    oneWay: options.oneWay || null,
    tag: options.tag || 'wall',
    data: options.data || null,
  };
}

/** A circular static collider (bumper, post, saucer rim). */
export function post(x, y, radius, options = {}) {
  return {
    id: options.id || `post-${nextColliderId++}`,
    type: 'circle',
    x,
    y,
    radius,
    restitution: options.restitution ?? 0.62,
    friction: options.friction ?? 0.1,
    kick: options.kick || 0,
    enabled: options.enabled !== false,
    tag: options.tag || 'post',
    data: options.data || null,
  };
}

export function createFlipper(side, config) {
  const raised = false;
  const restAngle = config.restAngle;
  return {
    side,
    pivotX: config.pivotX,
    pivotY: config.pivotY,
    length: config.length,
    radius: config.radius ?? 4.6,
    restAngle,
    upAngle: config.upAngle,
    upSpeed: config.upSpeed ?? 17,
    downSpeed: config.downSpeed ?? 12,
    angle: restAngle,
    prevAngle: restAngle,
    omega: 0,
    raised,
    restitution: config.restitution ?? 0.34,
    friction: 0.18,
  };
}

export function flipperPoint(flipper, t = 1) {
  return {
    x: flipper.pivotX + Math.cos(flipper.angle) * flipper.length * t,
    y: flipper.pivotY + Math.sin(flipper.angle) * flipper.length * t,
  };
}

function ensureBallShape(ball) {
  if (!ball.px && ball.px !== 0) ball.px = ball.x;
  if (!ball.py && ball.py !== 0) ball.py = ball.y;
  return ball;
}

export class PhysicsWorld {
  constructor(table, { seed = 1, onEvent = null } = {}) {
    this.table = table;
    this.width = table.width;
    this.height = table.height;
    this.colliders = table.colliders.map((collider) => ({ ...collider }));
    this.sensors = table.sensors.map((sensor) => ({ ...sensor }));
    this.flippers = table.flippers.map((config) => createFlipper(config.side, config));
    this.balls = [];
    this.events = [];
    this.onEvent = onEvent;
    this.rng = createRng(seed);
    this.time = 0;
    this.stepIndex = 0;
    this.pressure = 0;
    this.contacts = new Map();
    this.sensorState = new Map();
    this.saucerLocks = new Map();
    this.nextBallId = 1;
    this.launcher = table.plunger;
    this.launcherBallId = null;
    this.drainY = table.drainY ?? this.height - 4;
    this.rescue = table.rescue || { x: this.width / 2, y: this.height * 0.62 };
    this.accidentals = 0;
  }

  setTable(table) {
    const seed = this.rng;
    this.table = table;
    this.width = table.width;
    this.height = table.height;
    this.colliders = table.colliders.map((collider) => ({ ...collider }));
    this.sensors = table.sensors.map((sensor) => ({ ...sensor }));
    this.flippers = table.flippers.map((config) => createFlipper(config.side, config));
    this.balls = [];
    this.contacts.clear();
    this.sensorState.clear();
    this.saucerLocks.clear();
    this.launcher = table.plunger;
    this.launcherBallId = null;
    this.drainY = table.drainY ?? this.height - 4;
    this.rescue = table.rescue || { x: this.width / 2, y: this.height * 0.62 };
    this.time = 0;
    this.stepIndex = 0;
    this.pressure = 0;
    this.rng = seed;
  }

  setDifficulty(pressure) {
    this.pressure = clamp(pressure, 0, 1);
  }

  createBall(x, y, options = {}) {
    const ball = {
      id: options.id || `ball-${this.nextBallId++}`,
      x,
      y,
      px: x,
      py: y,
      vx: options.vx || 0,
      vy: options.vy || 0,
      r: options.r || BALL_RADIUS,
      mass: 1,
      spin: 0,
      roll: 0,
      inLauncher: Boolean(options.inLauncher),
      launcherBall: Boolean(options.launcherBall),
      held: null,
      hidden: false,
      alive: true,
      age: 0,
      slowTime: 0,
      searching: false,
      searchTime: 0,
      rescues: 0,
      lastDrain: false,
    };
    this.balls.push(ball);
    return ball;
  }

  removeBall(id) {
    const index = this.balls.findIndex((ball) => ball.id === id);
    if (index === -1) return null;
    const [ball] = this.balls.splice(index, 1);
    for (const key of [...this.contacts.keys()]) {
      if (key.startsWith(`${ball.id}:`)) this.contacts.delete(key);
    }
    for (const key of [...this.sensorState.keys()]) {
      if (key.startsWith(`${ball.id}:`)) this.sensorState.delete(key);
    }
    return ball;
  }

  clearBalls() {
    this.balls = [];
    this.contacts.clear();
    this.sensorState.clear();
    this.saucerLocks.clear();
    this.launcherBallId = null;
  }

  spawnLauncherBall() {
    const { x, y } = this.launcher;
    const ball = this.createBall(x, y, { inLauncher: true, launcherBall: true });
    this.launcherBallId = ball.id;
    return ball;
  }

  get launcherBall() {
    return this.balls.find((ball) => ball.id === this.launcherBallId) || null;
  }

  get ballInLauncher() {
    const ball = this.launcherBall;
    return Boolean(ball && ball.inLauncher);
  }

  launch(power) {
    const ball = this.launcherBall;
    if (!ball || !ball.inLauncher) return null;
    ball.inLauncher = false;
    ball.x = this.launcher.x;
    ball.y = this.launcher.y - 2;
    ball.px = ball.x;
    ball.py = ball.y;
    ball.vx = (this.rng() - 0.5) * 8;
    ball.vy = -launchSpeedFor(power);
    ball.age = 0;
    ball.slowTime = 0;
    ball.rescues = 0;
    ball.searching = false;
    this.contacts.clear();
    this.sensorState.clear();
    return ball;
  }

  setFlipper(side, raised) {
    const flipper = this.flippers.find((item) => item.side === side);
    if (flipper) flipper.raised = raised;
  }

  pressFlipper(side) {
    this.setFlipper(side, true);
  }

  releaseFlipper(side) {
    this.setFlipper(side, false);
  }

  releaseAllFlippers() {
    for (const flipper of this.flippers) flipper.raised = false;
  }

  setColliderEnabled(id, enabled) {
    const collider = this.colliders.find((item) => item.id === id);
    if (collider) collider.enabled = enabled;
    if (!enabled) {
      for (const key of [...this.contacts.keys()]) {
        if (key.endsWith(`:${id}`)) this.contacts.delete(key);
      }
    }
  }

  collider(id) {
    return this.colliders.find((item) => item.id === id) || null;
  }

  sensor(id) {
    return this.sensors.find((item) => item.id === id) || null;
  }

  /**
   * Advances one fixed step. Returns the events collected during it. Events are
   * plain objects; the game layer decides whether they score.
   */
  stepFixed(dt = PHYSICS_STEP) {
    const events = [];
    this.events = events;
    this.stepIndex += 1;
    this.time += dt;

    this.updateFlippers(dt);

    for (const ball of this.balls) {
      ensureBallShape(ball);
      ball.px = ball.x;
      ball.py = ball.y;
      if (ball.inLauncher || ball.held) {
        ball.age += dt;
        continue;
      }
      ball.age += dt;
      const gravity = GRAVITY * (1 + this.pressure * 0.1);
      ball.vy += gravity * dt;
      // Clamp before integrating as well as after: a ball that was placed or
      // impulse-boosted above the limit can then never move more than a
      // fraction of its diameter in one 240 Hz step.
      this.clampSpeed(ball);
      // A touch of rolling drag keeps the ball from running forever at the
      // same height without making the table feel floaty.
      ball.vx *= 1 - 0.05 * dt;
      ball.vy *= 1 - 0.012 * dt;
      ball.x += ball.vx * dt;
      ball.y += ball.vy * dt;
      ball.roll += (ball.vx * dt) / ball.r;
      ball.spin *= 1 - 0.4 * dt;

      if (!Number.isFinite(ball.x) || !Number.isFinite(ball.y) || !Number.isFinite(ball.vx) || !Number.isFinite(ball.vy)) {
        this.rescueBall(ball, events, 'invalid');
        continue;
      }

      this.clampSpeed(ball);
    }

    // Two relaxation passes. Most contacts resolve in the first; the second
    // prevents a ball wedged between a wall and a flipper from sinking.
    for (let pass = 0; pass < 2; pass += 1) {
      for (const ball of this.balls) {
        if (ball.held || ball.inLauncher) continue;
        for (const collider of this.colliders) {
          if (!collider.enabled) continue;
          let hit = null;
          if (collider.type === 'circle') hit = this.collideCircle(ball, collider);
          else hit = this.collideSegment(ball, collider);
          if (hit) this.noteContact(ball, collider, hit, events, pass);
        }
        for (const flipper of this.flippers) {
          const hit = this.collideFlipper(ball, flipper);
          if (hit) this.noteFlipperContact(ball, flipper, hit, events, pass);
        }
      }
      this.collideBalls();
    }

    // Iterate backwards because a drain removes the ball from this.balls.
    for (let index = this.balls.length - 1; index >= 0; index -= 1) {
      const ball = this.balls[index];
      if (ball.held || ball.inLauncher) {
        if (ball.held) this.updateHeldBall(ball, dt, events);
        continue;
      }
      this.checkSensors(ball, events);
      this.checkLauncherRecapture(ball);
      this.clampSpeed(ball);
      if (ball.y - ball.r > this.drainY || ball.x < -30 || ball.x > this.width + 30 || ball.y < -80) {
        this.drainBall(ball, events);
        continue;
      }
      this.checkStuck(ball, dt, events);
    }

    this.cleanupContacts();
    if (events.length) {
      for (const event of events) {
        if (this.onEvent) this.onEvent(event);
      }
    }
    return events;
  }

  updateFlippers(dt) {
    for (const flipper of this.flippers) {
      flipper.prevAngle = flipper.angle;
      const target = flipper.raised ? flipper.upAngle : flipper.restAngle;
      const speed = flipper.raised ? flipper.upSpeed : flipper.downSpeed;
      const delta = target - flipper.angle;
      const maxDelta = speed * dt;
      if (Math.abs(delta) <= maxDelta) flipper.angle = target;
      else flipper.angle += Math.sign(delta) * maxDelta;
      flipper.omega = (flipper.angle - flipper.prevAngle) / dt;
    }
  }

  clampSpeed(ball) {
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed > MAX_BALL_SPEED) {
      const scale = MAX_BALL_SPEED / speed;
      ball.vx *= scale;
      ball.vy *= scale;
    }
  }

  collideSegment(ball, collider) {
    if (collider.oneWay) {
      const direction = ball.vx * collider.oneWay.x + ball.vy * collider.oneWay.y;
      if (direction >= 0) return null;
    }
    const wallX = collider.x2 - collider.x1;
    const wallY = collider.y2 - collider.y1;
    const wallLengthSq = wallX * wallX + wallY * wallY;
    let along = wallLengthSq > 0 ? ((ball.x - collider.x1) * wallX + (ball.y - collider.y1) * wallY) / wallLengthSq : 0;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    const closestX = collider.x1 + wallX * along;
    const closestY = collider.y1 + wallY * along;
    const radius = ball.r + collider.radius;
    let nx = ball.x - closestX;
    let ny = ball.y - closestY;
    let dist = Math.hypot(nx, ny);
    if (dist >= radius) return null;
    if (dist < 0.0001) {
      // Dead centre on the wall: use the wall normal so the ball has a way out.
      const dx = collider.x2 - collider.x1;
      const dy = collider.y2 - collider.y1;
      const length = Math.hypot(dx, dy) || 1;
      nx = -dy / length;
      ny = dx / length;
      if (nx * (ball.x - (collider.x1 + collider.x2) / 2) + ny * (ball.y - (collider.y1 + collider.y2) / 2) < 0) {
        nx = -nx;
        ny = -ny;
      }
      dist = 0;
    } else {
      nx /= dist;
      ny /= dist;
    }
    const penetration = radius - dist;
    ball.x += nx * (penetration + 0.02);
    ball.y += ny * (penetration + 0.02);

    const vn = ball.vx * nx + ball.vy * ny;
    if (vn < 0) {
      const restitution = collider.restitution ?? 0.42;
      const impulse = -(1 + restitution) * vn;
      ball.vx += nx * impulse;
      ball.vy += ny * impulse;
      // The tangent opposes sliding, with the impulse bounded by the normal
      // impulse so a grazing ball keeps most of its speed.
      const tx = -ny;
      const ty = nx;
      const vt = ball.vx * tx + ball.vy * ty;
      const friction = clamp(collider.friction ?? 0.14, 0, 0.8);
      const frictionImpulse = clamp(-vt * friction, -impulse * 0.7, impulse * 0.7);
      ball.vx += tx * frictionImpulse;
      ball.vy += ty * frictionImpulse;
      ball.spin += vt * 0.0009;
      if (collider.kick && vn < -12) {
        const kick = collider.kick * (1 + this.pressure * 0.12);
        const normalSpeed = ball.vx * nx + ball.vy * ny;
        if (normalSpeed < kick) {
          ball.vx += nx * (kick - normalSpeed);
          ball.vy += ny * (kick - normalSpeed);
        }
      }
      return { nx, ny, x: closestX, y: closestY, speed: Math.abs(vn), normalSpeed: vn };
    }
    return vn < 0 ? { nx, ny, x: closestX, y: closestY, speed: Math.abs(vn) } : null;
  }

  collideCircle(ball, collider) {
    let dx = ball.x - collider.x;
    let dy = ball.y - collider.y;
    let dist = Math.hypot(dx, dy);
    const radius = ball.r + collider.radius;
    if (dist >= radius) return null;
    if (dist < 0.0001) {
      dx = 0;
      dy = -1;
      dist = 0;
    } else {
      dx /= dist;
      dy /= dist;
    }
    ball.x += dx * (radius - dist + 0.02);
    ball.y += dy * (radius - dist + 0.02);
    const vn = ball.vx * dx + ball.vy * dy;
    if (vn >= 0) return null;
    const restitution = collider.restitution ?? 0.62;
    const impulse = -(1 + restitution) * vn;
    ball.vx += dx * impulse;
    ball.vy += dy * impulse;
    const tx = -dy;
    const ty = dx;
    const vt = ball.vx * tx + ball.vy * ty;
    const friction = clamp(collider.friction ?? 0.1, 0, 0.8);
    const frictionImpulse = clamp(-vt * friction, -impulse * 0.6, impulse * 0.6);
    ball.vx += tx * frictionImpulse;
    ball.vy += ty * frictionImpulse;
    if (collider.kick && vn < -12) {
      const kick = collider.kick * (1 + this.pressure * 0.12);
      const normalSpeed = ball.vx * dx + ball.vy * dy;
      if (normalSpeed < kick) {
        ball.vx += dx * (kick - normalSpeed);
        ball.vy += dy * (kick - normalSpeed);
      }
    }
    return { nx: dx, ny: dy, x: collider.x, y: collider.y, speed: Math.abs(vn), normalSpeed: vn };
  }

  collideFlipper(ball, flipper) {
    const tipX = flipper.pivotX + Math.cos(flipper.angle) * flipper.length;
    const tipY = flipper.pivotY + Math.sin(flipper.angle) * flipper.length;
    const armX = tipX - flipper.pivotX;
    const armY = tipY - flipper.pivotY;
    const armLengthSq = armX * armX + armY * armY;
    let along = armLengthSq > 0 ? ((ball.x - flipper.pivotX) * armX + (ball.y - flipper.pivotY) * armY) / armLengthSq : 0;
    along = along < 0 ? 0 : along > 1 ? 1 : along;
    const closestX = flipper.pivotX + armX * along;
    const closestY = flipper.pivotY + armY * along;
    const radius = ball.r + flipper.radius;
    let nx = ball.x - closestX;
    let ny = ball.y - closestY;
    let dist = Math.hypot(nx, ny);
    if (dist >= radius) return null;
    if (dist < 0.001) {
      const length = Math.hypot(armX, armY) || 1;
      nx = -armY / length;
      ny = armX / length;
      dist = 0;
    } else {
      nx /= dist;
      ny /= dist;
    }
    ball.x += nx * (radius - dist + 0.02);
    ball.y += ny * (radius - dist + 0.02);

    // Surface velocity of a rotating capsule at the closest point:
    // v = omega x r (2D: (-omega*ry, omega*rx)).
    const rx = closestX - flipper.pivotX;
    const ry = closestY - flipper.pivotY;
    const surfaceX = -flipper.omega * ry;
    const surfaceY = flipper.omega * rx;
    const relativeX = ball.vx - surfaceX;
    const relativeY = ball.vy - surfaceY;
    const vn = relativeX * nx + relativeY * ny;
    if (vn >= 0) return null;

    const restitution = flipper.raised ? 0.36 : 0.28;
    const impulse = -(1 + restitution) * vn;
    ball.vx += nx * impulse;
    ball.vy += ny * impulse;

    const tx = -ny;
    const ty = nx;
    const vt = (ball.vx - surfaceX) * tx + (ball.vy - surfaceY) * ty;
    const friction = flipper.raised ? 0.2 : 0.16;
    const frictionImpulse = clamp(-vt * friction, -impulse * 0.45, impulse * 0.45);
    ball.vx += tx * frictionImpulse;
    ball.vy += ty * frictionImpulse;
    ball.spin += vt * 0.0012;
    return {
      nx,
      ny,
      x: closestX,
      y: closestY,
      speed: Math.abs(vn),
      normalSpeed: vn,
      surfaceSpeed: Math.hypot(surfaceX, surfaceY),
      side: flipper.side,
    };
  }

  collideBalls() {
    for (let i = 0; i < this.balls.length; i += 1) {
      const a = this.balls[i];
      if (a.held || a.inLauncher) continue;
      for (let j = i + 1; j < this.balls.length; j += 1) {
        const b = this.balls[j];
        if (b.held || b.inLauncher) continue;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        const minDistance = a.r + b.r;
        if (dist >= minDistance) continue;
        if (dist < 0.0001) {
          dx = 1;
          dy = 0;
          dist = 0.0001;
        }
        const nx = dx / dist;
        const ny = dy / dist;
        const overlap = minDistance - dist;
        a.x -= nx * overlap * 0.5;
        a.y -= ny * overlap * 0.5;
        b.x += nx * overlap * 0.5;
        b.y += ny * overlap * 0.5;
        const relative = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
        if (relative < 0) {
          const impulse = -(1 + 0.86) * relative * 0.5;
          a.vx -= nx * impulse;
          a.vy -= ny * impulse;
          b.vx += nx * impulse;
          b.vy += ny * impulse;
        }
      }
    }
  }

  noteContact(ball, collider, hit, events, pass) {
    if (pass > 0) return;
    const key = `${ball.id}:${collider.id}`;
    const previous = this.contacts.get(key);
    if (previous && previous.touching) return;
    this.contacts.set(key, { touching: true, time: this.time });
    if (collider.tag === 'wall') {
      if (hit.speed > 260) events.push({ type: 'wallHit', ballId: ball.id, x: hit.x, y: hit.y, speed: hit.speed, wall: collider.id });
      return;
    }
    events.push({
      type: 'hit',
      tag: collider.tag,
      id: collider.id,
      ballId: ball.id,
      x: hit.x,
      y: hit.y,
      nx: hit.nx,
      ny: hit.ny,
      speed: hit.speed,
      data: collider.data,
    });
  }

  noteFlipperContact(ball, flipper, hit, events, pass) {
    if (pass > 0) return;
    const key = `${ball.id}:flipper:${flipper.side}`;
    const previous = this.contacts.get(key);
    if (previous && previous.touching) return;
    this.contacts.set(key, { touching: true, time: this.time });
    if (hit.speed > 80) {
      events.push({
        type: 'flipperHit',
        side: flipper.side,
        ballId: ball.id,
        x: hit.x,
        y: hit.y,
        speed: hit.speed,
        surfaceSpeed: hit.surfaceSpeed,
      });
    }
  }

  cleanupContacts() {
    // Mark every contact that was not touched this step as separated. The
    // current step's contacts were just written with `time === this.time`.
    for (const [key, contact] of this.contacts) {
      if (contact.touching && contact.time !== this.time) contact.touching = false;
    }
  }

  checkSensors(ball, events) {
    for (const sensor of this.sensors) {
      if (sensor.enabled === false) continue;
      const key = `${ball.id}:${sensor.id}`;
      const inside = this.pointInSensor(ball.x, ball.y, sensor);
      const wasInside = this.sensorState.get(key) || false;
      if (inside && !wasInside) {
        this.sensorState.set(key, true);
        if (sensor.requireUp && ball.vy > 20) continue;
        if (sensor.kind === 'saucer') {
          if (!ball.held && !this.saucerLocks.has(sensor.id)) this.captureSaucer(ball, sensor, events);
          continue;
        }
        const speed = Math.hypot(ball.vx, ball.vy);
        if (sensor.kind === 'spinner') {
          if (ball.vy > 25) continue; // the spinner reads the upward pass
          const revs = clamp(Math.round(speed / 26), 1, 12);
          events.push({ type: 'sensor', kind: 'spinner', id: sensor.id, ballId: ball.id, x: sensor.x, y: sensor.y, revs, speed, data: sensor.data });
        } else {
          events.push({ type: 'sensor', kind: sensor.kind, id: sensor.id, ballId: ball.id, x: sensor.x, y: sensor.y, speed, data: sensor.data });
        }
      } else if (!inside && wasInside) {
        this.sensorState.set(key, false);
      }
    }
  }

  pointInSensor(x, y, sensor) {
    if (sensor.shape === 'rect') {
      return Math.abs(x - sensor.x) <= sensor.w / 2 && Math.abs(y - sensor.y) <= sensor.h / 2;
    }
    return Math.hypot(x - sensor.x, y - sensor.y) <= sensor.r;
  }

  captureSaucer(ball, sensor, events) {
    ball.held = {
      kind: 'saucer',
      sensorId: sensor.id,
      timer: sensor.hold ?? 0.85,
      total: sensor.hold ?? 0.85,
      x: sensor.x,
      y: sensor.y,
      eject: sensor.eject || { x: 0, y: 1 },
      side: sensor.side || null,
    };
    ball.x = sensor.x;
    ball.y = sensor.y;
    ball.vx = 0;
    ball.vy = 0;
    ball.hidden = true;
    this.saucerLocks.set(sensor.id, ball.id);
    events.push({ type: 'sensor', kind: 'saucer', id: sensor.id, ballId: ball.id, x: sensor.x, y: sensor.y, speed: 0, data: sensor.data });
  }

  updateHeldBall(ball, dt, events) {
    const held = ball.held;
    held.timer -= dt;
    if (held.timer > 0) return;
    const eject = held.eject || { x: 0, y: 1 };
    // `spread` (radians) fans the ejection so a kicker never repeats one shot.
    const angle = Math.atan2(eject.y, eject.x) + (eject.spread ? (this.rng() - 0.5) * eject.spread : 0);
    const speed = eject.speed || 430;
    const saucer = this.sensor(held.sensorId);
    const clearance = (saucer ? saucer.r : 18) + ball.r + 5;
    ball.held = null;
    ball.hidden = false;
    // Move clear of the capture sensor so the ball cannot be swallowed in a
    // loop on the very next physics step.
    ball.x = held.x + Math.cos(angle) * clearance;
    ball.y = held.y + Math.sin(angle) * clearance;
    ball.px = ball.x;
    ball.py = ball.y;
    ball.vx = Math.cos(angle) * speed;
    ball.vy = Math.sin(angle) * speed;
    ball.age = 0;
    ball.slowTime = 0;
    this.saucerLocks.delete(held.sensorId);
    for (const key of [...this.sensorState.keys()]) {
      if (key.includes(`:${held.sensorId}`)) this.sensorState.delete(key);
    }
    events.push({ type: 'saucerEject', id: held.sensorId, ballId: ball.id, x: ball.x, y: ball.y });
  }

  checkLauncherRecapture(ball) {
    if (!ball.launcherBall || ball.inLauncher) return;
    if (ball.y > this.launcher.y - 26 && ball.x > this.launcher.x - 30 && ball.x < this.launcher.x + 30 && Math.hypot(ball.vx, ball.vy) < 90) {
      ball.inLauncher = true;
      ball.x = this.launcher.x;
      ball.y = this.launcher.y;
      ball.vx = 0;
      ball.vy = 0;
      ball.age = 0;
      this.events.push({ type: 'launcherReady', ballId: ball.id });
    }
  }

  drainBall(ball, events) {
    if (!ball.alive) return;
    ball.alive = false;
    events.push({ type: 'drain', ballId: ball.id, x: ball.x, y: ball.y, speed: Math.hypot(ball.vx, ball.vy) });
    this.removeBall(ball.id);
  }

  checkStuck(ball, dt, events) {
    const speed = Math.hypot(ball.vx, ball.vy);
    if (speed < 14 && ball.age > 1.2) {
      ball.slowTime += dt;
    } else {
      ball.slowTime = Math.max(0, ball.slowTime - dt * 2);
      if (speed > 80) {
        ball.searching = false;
        ball.searchTime = 0;
      }
    }
    if (!ball.searching && ball.slowTime > 2.2) {
      ball.searching = true;
      ball.searchTime = 0;
      events.push({ type: 'ballSearch', ballId: ball.id, x: ball.x, y: ball.y });
    }
    if (ball.searching) {
      ball.searchTime += dt;
      if (ball.searchTime > 0.9) {
        ball.searching = false;
        ball.searchTime = 0;
        ball.slowTime = 0;
        ball.rescues += 1;
        if (ball.rescues >= 3) {
          this.rescueBall(ball, events, 'search');
          ball.rescues = 0;
        } else {
          const angle = this.rng() * Math.PI * 2;
          ball.vx = Math.cos(angle) * 220;
          ball.vy = Math.sin(angle) * 220 - 80;
          events.push({ type: 'ballNudge', ballId: ball.id, x: ball.x, y: ball.y });
        }
      }
    }
  }

  rescueBall(ball, events, reason) {
    ball.held = null;
    ball.hidden = false;
    ball.x = this.rescue.x;
    ball.y = this.rescue.y;
    ball.px = ball.x;
    ball.py = ball.y;
    ball.vx = -70;
    ball.vy = 0;
    ball.slowTime = 0;
    ball.searching = false;
    ball.searchTime = 0;
    ball.inLauncher = false;
    events.push({ type: 'ballRescued', ballId: ball.id, x: ball.x, y: ball.y, reason });
  }

  /** Number of balls currently on the playfield (not held by the plunger). */
  get ballsInPlay() {
    return this.balls.filter((ball) => !ball.inLauncher && ball.alive).length;
  }
}
