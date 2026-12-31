/**
 * A small, deterministic 2D circle solver built for Merge Drop.
 *
 * The repository has no physics dependency and the game only needs circles in
 * a fixed rectangle, so a focused solver is smaller, easier to reason about and
 * easier to keep identical across devices than a general engine. It is still a
 * real rigid-body simulation: mass, restitution, friction, angular motion,
 * iterative contact resolution and sleeping bodies.
 *
 * No DOM, no timers, no storage.
 */

import { PHYSICS, ballFor } from './rules.js';

const SLEEP_SPEED_SQ = PHYSICS.sleepSpeed * PHYSICS.sleepSpeed;

export function makeBody({
  id,
  value,
  x,
  y,
  vx = 0,
  vy = 0,
  angle = 0,
  angularVelocity = 0,
  graceUntil = 0,
  chainId = 0,
  chainStep = 0,
  chainAt = 0,
  bornAt = 0,
}) {
  const spec = ballFor(value);
  if (!spec) throw new Error(`Unknown ball value ${value}`);
  return {
    id,
    value,
    radius: spec.radius,
    mass: spec.mass,
    x,
    y,
    vx,
    vy,
    angle,
    angularVelocity,
    asleep: false,
    sleepTime: 0,
    graceUntil,
    chainId,
    chainStep,
    chainAt,
    bornAt,
    pending: false,
  };
}

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function wake(body) {
  body.asleep = false;
  body.sleepTime = 0;
}

export class PhysicsWorld {
  /**
   * @param {number} width inside width
   * @param {number} height inside height
   */
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.bodies = [];
    /** Strong collisions from the last step, for sound and sparks. Reused. */
    this.impacts = [];
  }

  add(body) {
    this.bodies.push(body);
    return body;
  }

  remove(body) {
    const index = this.bodies.indexOf(body);
    if (index >= 0) this.bodies.splice(index, 1);
    return index >= 0;
  }

  clear() {
    this.bodies.length = 0;
    this.impacts.length = 0;
  }

  /** Wakes sleeping bodies close to a change, such as a merge removing a support. */
  wakeAround(x, y, radius) {
    for (const body of this.bodies) {
      if (!body.asleep) continue;
      const dx = body.x - x;
      const dy = body.y - y;
      const reach = radius + body.radius;
      if (dx * dx + dy * dy <= reach * reach) wake(body);
    }
  }

  /**
   * Advances exactly one fixed step.
   * @returns {Array<{x:number,y:number,speed:number,value:number,wall?:boolean}>}
   */
  step(dt) {
    const bodies = this.bodies;
    const impacts = this.impacts;
    impacts.length = 0;
    const gravity = PHYSICS.gravity * dt;

    for (const body of bodies) {
      if (body.pending) continue;
      if (!body.asleep) {
        body.vy += gravity;
        // Keep the simulation inside sane values even if a device stalls.
        const speedSq = body.vx * body.vx + body.vy * body.vy;
        if (speedSq > PHYSICS.maxSpeed * PHYSICS.maxSpeed) {
          const scale = PHYSICS.maxSpeed / Math.sqrt(speedSq);
          body.vx *= scale;
          body.vy *= scale;
        }
        body.x += body.vx * dt;
        body.y += body.vy * dt;
        body.angle += body.angularVelocity * dt;
        body.angularVelocity *= 0.999;
        // Slow rolls on a pile lose energy instead of drifting forever.
        if (body.vx * body.vx + body.vy * body.vy < 2500) body.vx *= 0.994;
      }
    }

    for (let iteration = 0; iteration < PHYSICS.solverIterations; iteration += 1) {
      for (const body of bodies) {
        if (!body.pending) this.solveWalls(body, impacts);
      }
      for (let i = 0; i < bodies.length; i += 1) {
        const a = bodies[i];
        if (a.pending) continue;
        for (let j = i + 1; j < bodies.length; j += 1) {
          const b = bodies[j];
          if (b.pending) continue;
          this.solvePair(a, b, impacts, iteration === 0);
        }
      }
    }

    // A dense stack can leave a few pixels of penetration after the velocity
    // solver. Relax positions only, without adding energy, so nothing appears
    // to sit inside anything else.
    for (let iteration = 0; iteration < PHYSICS.relaxIterations; iteration += 1) {
      for (const body of bodies) {
        if (!body.pending) this.solveWalls(body, null);
      }
      for (let i = 0; i < bodies.length; i += 1) {
        const a = bodies[i];
        if (a.pending) continue;
        for (let j = i + 1; j < bodies.length; j += 1) {
          const b = bodies[j];
          if (b.pending) continue;
          this.solvePair(a, b, impacts, false, true);
        }
      }
    }

    for (const body of bodies) {
      if (body.pending) continue;
      this.sanitize(body);
      if (body.asleep) continue;
      const speedSq = body.vx * body.vx + body.vy * body.vy;
      const roll = Math.abs(body.angularVelocity) * body.radius;
      if (speedSq < SLEEP_SPEED_SQ && roll < PHYSICS.sleepSpeed * 1.6) {
        body.sleepTime += dt;
        if (body.sleepTime >= PHYSICS.sleepTime) {
          body.asleep = true;
          body.vx = 0;
          body.vy = 0;
          body.angularVelocity = 0;
        }
      } else {
        body.sleepTime = 0;
      }
    }

    // Pair resolution can push a body a fraction into a wall after that wall's
    // turn. One final positional pass guarantees the container never leaks.
    for (const body of bodies) {
      if (!body.pending) this.solveWalls(body, null);
    }

    return impacts;
  }

  sanitize(body) {
    if (!Number.isFinite(body.x) || !Number.isFinite(body.vx) || !Number.isFinite(body.angle) || !Number.isFinite(body.angularVelocity)) {
      body.x = Number.isFinite(body.x) ? clamp(body.x, body.radius, this.width - body.radius) : this.width / 2;
      body.vx = 0;
      body.angle = 0;
      body.angularVelocity = 0;
    }
    if (!Number.isFinite(body.y) || !Number.isFinite(body.vy)) {
      body.y = this.height - body.radius;
      body.vy = 0;
    }
    if (body.y > this.height + 80) {
      body.y = this.height - body.radius;
      body.vy = 0;
    }
    if (body.x < body.radius) body.x = body.radius;
    if (body.x > this.width - body.radius) body.x = this.width - body.radius;
  }

  solveWalls(body, impacts) {
    const restitution = PHYSICS.wallRestitution;
    const r = body.radius;
    if (body.x - r < 0) {
      body.x = r;
      if (body.vx < 0) body.vx = -body.vx * restitution;
      body.vy *= 0.995;
      if (body.asleep) wake(body);
    } else if (body.x + r > this.width) {
      body.x = this.width - r;
      if (body.vx > 0) body.vx = -body.vx * restitution;
      body.vy *= 0.995;
      if (body.asleep) wake(body);
    }
    if (body.y + r > this.height) {
      body.y = this.height - r;
      if (body.vy > 0) {
        const speed = body.vy;
        body.vy = speed > 24 ? -speed * restitution : 0;
        // A little floor friction lets balls settle instead of skating forever.
        body.vx *= 0.9;
        body.angularVelocity = body.angularVelocity * 0.82 + (body.vx / Math.max(1, r)) * 0.16;
        if (speed > 150 && impacts && impacts.length < 8) {
          impacts.push({ x: body.x, y: this.height, speed, value: body.value, wall: true });
        }
      }
      if (body.asleep) wake(body);
    }
  }

  solvePair(a, b, impacts, firstPass, relax = false) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const minimum = a.radius + b.radius;
    const distanceSq = dx * dx + dy * dy;
    if (distanceSq >= minimum * minimum) return;

    let distance = Math.sqrt(distanceSq);
    let nx;
    let ny;
    if (distance < 0.0001) {
      // Coincident centres are rare, but must resolve to a deterministic side.
      nx = a.id < b.id ? 1 : -1;
      ny = 0;
      distance = 0.0001;
    } else {
      nx = dx / distance;
      ny = dy / distance;
    }
    const overlap = minimum - distance;
    if (a.asleep || b.asleep) {
      if (a.asleep && b.asleep) return;
      const approach = -((b.vx - a.vx) * nx + (b.vy - a.vy) * ny);
      if (approach < 60 && overlap < 3) {
        // A sleeper is a static support for a slow neighbour. This lets a
        // resting stack fall asleep without waking the whole pile, while a
        // dropped or newly merged ball still wakes it on real contact.
        const sleeping = a.asleep ? a : b;
        const awake = a.asleep ? b : a;
        const direction = a.asleep ? 1 : -1;
        const push = Math.min(overlap, 24);
        awake.x += nx * direction * push;
        awake.y += ny * direction * push;
        const normalSpeed = awake.vx * nx * direction + awake.vy * ny * direction;
        if (normalSpeed < 0) {
          awake.vx -= nx * direction * normalSpeed;
          awake.vy -= ny * direction * normalSpeed;
        }
        return;
      }
      if (a.asleep) wake(a);
      else wake(b);
    }

    const invA = 1 / a.mass;
    const invB = 1 / b.mass;
    const invSum = invA + invB;
    // The clamp keeps a deeply overlapping merge from teleporting the stack.
    const correction = Math.min(overlap * (relax ? 0.9 : 0.78), relax ? 24 : 16) / invSum;
    a.x -= nx * correction * invA;
    a.y -= ny * correction * invA;
    b.x += nx * correction * invB;
    b.y += ny * correction * invB;

    if (relax) return;

    const rvx = b.vx - a.vx;
    const rvy = b.vy - a.vy;
    const normalSpeed = rvx * nx + rvy * ny;
    if (normalSpeed >= 0) return;

    if (firstPass && -normalSpeed > 120 && impacts.length < 8) {
      impacts.push({
        x: (a.x + b.x) / 2,
        y: (a.y + b.y) / 2,
        speed: -normalSpeed,
        value: Math.max(a.value, b.value),
      });
    }

    const impulse = (-(1 + PHYSICS.ballRestitution) * normalSpeed) / invSum;
    a.vx -= nx * impulse * invA;
    a.vy -= ny * impulse * invA;
    b.vx += nx * impulse * invB;
    b.vy += ny * impulse * invB;

    const tx = -ny;
    const ty = nx;
    const tangentSpeed = rvx * tx + rvy * ty;
    const maxFriction = impulse * PHYSICS.friction;
    const frictionImpulse = clamp(-tangentSpeed / invSum, -maxFriction, maxFriction);
    a.vx -= tx * frictionImpulse * invA;
    a.vy -= ty * frictionImpulse * invA;
    b.vx += tx * frictionImpulse * invB;
    b.vy += ty * frictionImpulse * invB;

    // Angular motion is visual, but tying it to the tangent gives rolling.
    a.angularVelocity -= (tangentSpeed / Math.max(1, a.radius)) * 0.055;
    b.angularVelocity += (tangentSpeed / Math.max(1, b.radius)) * 0.055;
  }
}
