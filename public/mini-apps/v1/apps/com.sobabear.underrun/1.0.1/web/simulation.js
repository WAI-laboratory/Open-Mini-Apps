/**
 * Underrun game simulation.
 *
 * Adapted from UNDERRUN by Dominic Szablewski (phoboslab.org), MIT License.
 * Original source: https://github.com/phoboslab/underrun
 * Copyright (c) 2018 Dominic Szablewski.
 *
 * The original used globals for entities, timers and WebGL pushes. This port
 * keeps the same values, collision boxes, physics, spawn order and entity
 * behaviour, but wraps them in a Simulation owned by the app shell so it can be
 * paused, tested in Node and rendered on demand.
 */
import { createRng } from './random.js';
import { decodeLevel, levelSeed, LEVEL_WIDTH, LEVEL_HEIGHT } from './levels.js';
import { aimAngleFromViewMouse, playerSpriteForAngle, clampMove, CANVAS_WIDTH, CANVAS_HEIGHT } from './controls.js';

const NOOP_AUDIO = { play() {} };
const NOOP_EVENT = () => {};

function finite(value, fallback) {
  return Number.isFinite(value) ? value : fallback;
}

function normalizeInput(raw) {
  const move = clampMove(finite(raw?.move?.x, 0), finite(raw?.move?.z, 0));
  const mouse = raw?.mouse
    && Number.isFinite(raw.mouse.x)
    && Number.isFinite(raw.mouse.y)
    ? { x: raw.mouse.x, y: raw.mouse.y }
    : null;
  const aimAngle = Number.isFinite(raw?.aimAngle) ? raw.aimAngle : null;
  return {
    move,
    mouse,
    aimAngle,
    shoot: Boolean(raw?.shoot),
  };
}

class Entity {
  constructor(world, x, y, z, friction, sprite) {
    this.world = world;
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.ax = 0;
    this.ay = 0;
    this.az = 0;
    this.friction = friction;
    this.sprite = sprite;
    this.health = 5;
    this.dead = false;
    world.spawn(this);
  }

  update(dt) {
    const lastX = this.x;
    const lastZ = this.z;

    this.vx += this.ax * dt - this.vx * Math.min(this.friction * dt, 1);
    this.vy += this.ay * dt - this.vy * Math.min(this.friction * dt, 1);
    this.vz += this.az * dt - this.vz * Math.min(this.friction * dt, 1);

    this.x += this.vx * dt;
    this.y += this.vy * dt;
    this.z += this.vz * dt;

    // Horizontal wall pass, then vertical wall pass. The 6x4 foot box and
    // tile lookup match the original game exactly.
    if (this.collides(this.x, lastZ)) {
      this.onWallCollision();
      this.x = lastX;
      this.vx = 0;
    }
    if (this.collides(this.x, this.z)) {
      this.onWallCollision();
      this.z = lastZ;
      this.vz = 0;
    }
  }

  collides(x, z) {
    const tiles = this.world.tiles;
    return tiles[(x >> 3) + (z >> 3) * LEVEL_WIDTH] > 7
      || tiles[((x + 6) >> 3) + (z >> 3) * LEVEL_WIDTH] > 7
      || tiles[((x + 6) >> 3) + ((z + 4) >> 3) * LEVEL_WIDTH] > 7
      || tiles[(x >> 3) + ((z + 4) >> 3) * LEVEL_WIDTH] > 7;
  }

  spawnParticles(amount) {
    for (let i = 0; i < amount; i += 1) {
      const particle = new ParticleEntity(this.world, this.x, 0, this.z);
      particle.vx = (this.world.random() - 0.5) * 128;
      particle.vy = this.world.random() * 96;
      particle.vz = (this.world.random() - 0.5) * 128;
    }
  }

  onWallCollision() {}

  check() {}

  receiveDamage(from, amount) {
    this.health -= amount;
    if (this.health <= 0) this.kill();
  }

  kill() {
    if (!this.dead) {
      this.dead = true;
      this.world.queueRemove(this);
    }
  }

  render(renderer) {
    renderer.pushSprite(this.x - 1, this.y, this.z, this.sprite);
  }
}

class PlayerEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 5, 18);
    this.bob = 0;
    this.lastShot = 0;
    this.lastDamage = 0;
    this.frame = 0;
    this.aimAngle = 0;
  }

  update(dt, input) {
    const speed = 128;
    this.ax = input.move.x * speed;
    this.az = input.move.z * speed;

    if (input.aimAngle !== null) {
      this.aimAngle = input.aimAngle;
    } else if (input.mouse) {
      this.aimAngle = aimAngleFromViewMouse(
        input.mouse.x,
        input.mouse.y,
        this.x,
        this.y,
        this.z,
        this.world.camera.x,
        this.world.camera.y,
        this.world.camera.z,
        this.world.viewport,
      );
    }
    this.sprite = playerSpriteForAngle(this.aimAngle);

    this.bob += dt * 1.75 * (Math.abs(this.vx) + Math.abs(this.vz));
    this.y = Math.sin(this.bob) * 0.25;

    this.lastDamage -= dt;
    this.lastShot -= dt;

    if (input.shoot && this.lastShot < 0) {
      this.world.play('shoot');
      new PlayerPlasmaEntity(
        this.world,
        this.x,
        this.z,
        this.aimAngle + this.world.random() * 0.2 - 0.11,
      );
      this.lastShot = 0.1;
    }

    super.update(dt);
  }

  render(renderer) {
    this.frame += 1;
    if (this.lastDamage < 0 || this.frame % 6 < 4) super.render(renderer);
    renderer.pushLight(this.x, 4, this.z + 6, 1, 0.5, 0, 0.04);
  }

  receiveDamage(from, amount) {
    if (this.lastDamage < 0) {
      this.world.play('hurt');
      super.receiveDamage(from, amount);
      this.lastDamage = 2;
      this.world.emit('damage', { health: Math.max(0, this.health) });
    }
  }

  kill() {
    if (this.dead) return;
    super.kill();
    this.y = 10;
    this.z += 5;
    this.world.phase = 'dying';
    this.world.emit('playerDied');
  }
}

class PlayerPlasmaEntity extends Entity {
  constructor(world, x, z, angle) {
    super(world, x, 0, z, 0, 26);
    const speed = 96;
    this.vx = Math.cos(angle) * speed;
    this.vz = Math.sin(angle) * speed;
  }

  render(renderer) {
    super.render(renderer);
    renderer.pushLight(this.x, 4, this.z + 6, 0.9, 0.2, 0.1, 0.04);
  }

  onWallCollision() {
    this.kill();
  }

  check(other) {
    if (other instanceof SpiderEntity || other instanceof SentryEntity) {
      this.world.play('hit');
      other.receiveDamage(this, 1);
      this.kill();
    }
  }
}

class SentryPlasmaEntity extends Entity {
  constructor(world, x, z, angle) {
    super(world, x, 0, z, 0, 26);
    const speed = 64;
    this.vx = Math.cos(angle) * speed;
    this.vz = Math.sin(angle) * speed;
  }

  render(renderer) {
    super.render(renderer);
    renderer.pushLight(this.x, 4, this.z + 6, 1.5, 0.2, 0.1, 0.04);
  }

  onWallCollision() {
    this.kill();
  }

  check(other) {
    if (other instanceof PlayerEntity) {
      other.receiveDamage(this, 1);
      this.kill();
    }
  }
}

class SpiderEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 5, 27);
    this.animationTime = 0;
    this.selectTargetCounter = 0;
    this.targetX = x;
    this.targetZ = z;
  }

  update(dt, input) {
    const txd = this.x - this.targetX;
    const tzd = this.z - this.targetZ;
    const xd = this.x - this.world.player.x;
    const zd = this.z - this.world.player.z;
    const dist = Math.sqrt(xd * xd + zd * zd);

    this.selectTargetCounter -= dt;
    if (this.selectTargetCounter < 0 && dist < 64) {
      this.selectTargetCounter = this.world.random() * 0.5 + 0.3;
      this.targetX = this.world.player.x;
      this.targetZ = this.world.player.z;
    }

    this.ax = Math.abs(txd) > 2 ? (txd > 0 ? -160 : 160) : 0;
    this.az = Math.abs(tzd) > 2 ? (tzd > 0 ? -160 : 160) : 0;

    super.update(dt, input);
    this.animationTime += dt;
    this.sprite = 27 + ((this.animationTime * 15) | 0) % 3;
  }

  receiveDamage(from, amount) {
    super.receiveDamage(from, amount);
    this.vx = from.vx;
    this.vz = from.vz;
    this.spawnParticles(5);
  }

  check(other) {
    if (other instanceof SpiderEntity) {
      const axis = Math.abs(other.x - this.x) > Math.abs(other.z - this.z) ? 'x' : 'z';
      const amount = this[axis] > other[axis] ? 0.6 : -0.6;
      this[`v${axis}`] += amount;
      other[`v${axis}`] -= amount;
    } else if (other instanceof PlayerEntity) {
      this.vx *= -1.5;
      this.vz *= -1.5;
      other.receiveDamage(this, 1);
    }
  }

  kill() {
    super.kill();
    new ExplosionEntity(this.world, this.x, this.z);
    this.world.camera.shake = 1;
    this.world.play('explode');
    this.world.emit('kill', { kind: 'spider' });
  }
}

class SentryEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 5, 32);
    this.selectTargetCounter = 0;
    this.targetX = x;
    this.targetZ = z;
    this.health = 20;
  }

  update(dt, input) {
    const txd = this.x - this.targetX;
    const tzd = this.z - this.targetZ;
    const xd = this.x - this.world.player.x;
    const zd = this.z - this.world.player.z;
    const dist = Math.sqrt(xd * xd + zd * zd);

    this.selectTargetCounter -= dt;
    if (this.selectTargetCounter < 0) {
      if (dist < 64) {
        this.selectTargetCounter = this.world.random() * 0.5 + 0.3;
        this.targetX = this.world.player.x;
        this.targetZ = this.world.player.z;
      }
      if (dist < 48) {
        const angle = Math.atan2(this.world.player.z - this.z, this.world.player.x - this.x);
        new SentryPlasmaEntity(
          this.world,
          this.x,
          this.z,
          angle + this.world.random() * 0.2 - 0.11,
        );
      }
    }

    if (dist > 24) {
      this.ax = Math.abs(txd) > 2 ? (txd > 0 ? -48 : 48) : 0;
      this.az = Math.abs(tzd) > 2 ? (tzd > 0 ? -48 : 48) : 0;
    } else {
      this.ax = 0;
      this.az = 0;
    }

    super.update(dt, input);
  }

  receiveDamage(from, amount) {
    super.receiveDamage(from, amount);
    this.vx = from.vx * 0.1;
    this.vz = from.vz * 0.1;
    this.spawnParticles(3);
  }

  kill() {
    super.kill();
    new ExplosionEntity(this.world, this.x, this.z);
    this.world.camera.shake = 3;
    this.world.play('explode');
    this.world.emit('kill', { kind: 'sentry' });
  }
}

class CpuEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 5, 18);
    this.animationTime = 0;
  }

  render(renderer, dt) {
    this.animationTime += dt;
    renderer.pushBlock(this.x, this.z, 4, 17);
    const intensity = this.health === 5
      ? 0.02 + Math.sin(this.animationTime * 10 + this.world.random() * 2) * 0.01
      : 0.01;
    renderer.pushLight(this.x + 4, 4, this.z + 12, 0.2, 0.4, 1, intensity);
  }

  check(other) {
    if (this.health !== 5 || !(other instanceof PlayerEntity)) return;
    this.health = 10;
    this.world.cpusRebooted += 1;
    this.world.play('beep');
    const remaining = this.world.cpusTotal - this.world.cpusRebooted;
    this.world.emit('reboot', {
      done: this.world.cpusRebooted,
      total: this.world.cpusTotal,
      remaining,
    });
    if (remaining === 0) {
      this.world.phase = 'cleared';
      this.world.emit('levelCleared', { final: this.world.levelId === 3 });
    }
  }
}

class HealthEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 5, 31);
  }

  check(other) {
    if (!(other instanceof PlayerEntity)) return;
    this.kill();
    if (other.health < 5) other.health += 1;
    this.world.play('pickup');
    this.world.emit('pickup', { health: other.health });
  }
}

class ParticleEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 1, 30);
    this.lifetime = 3;
  }

  update(dt, input) {
    this.ay = -320;
    if (this.y < 0) {
      this.y = 0;
      this.vy = -this.vy * 0.96;
    }
    super.update(dt, input);
    this.lifetime -= dt;
    if (this.lifetime < 0) this.kill();
  }
}

class ExplosionEntity extends Entity {
  constructor(world, x, z) {
    super(world, x, 0, z, 0, 26);
    this.lifetime = 1;
  }

  update(dt, input) {
    super.update(dt, input);
    this.lifetime -= dt;
    if (this.lifetime < 0) this.kill();
  }

  render(renderer) {
    renderer.pushLight(this.x, 4, this.z + 6, 1, 0.7, 0.3, 0.08 * (1 - this.lifetime));
  }
}

export class Simulation {
  constructor({ renderer = null, audio = NOOP_AUDIO, onEvent = NOOP_EVENT } = {}) {
    this.renderer = renderer;
    this.audio = audio;
    this.onEvent = onEvent;
    this.rng = createRng();
    this.levelId = 0;
    this.tiles = new Uint8Array(LEVEL_WIDTH * LEVEL_HEIGHT);
    this.entities = [];
    this.player = null;
    this.cpusTotal = 0;
    this.cpusRebooted = 0;
    this.phase = 'idle';
    this.camera = { x: 0, y: 0, z: 0, shake: 0 };
    this.viewport = null;
    this.removeQueue = new Set();
    this.lastInput = normalizeInput(null);
  }

  setViewport(viewport) {
    this.viewport = viewport || null;
  }

  loadLevel(levelId, pixels, { intro = true } = {}) {
    this.levelId = levelId;
    this.rng.reseed(levelSeed(levelId));
    const decoded = decodeLevel(pixels, levelId, this.rng);
    this.tiles = decoded.tiles;
    this.entities = [];
    this.player = null;
    this.removeQueue.clear();
    this.cpusTotal = decoded.cpusTotal;
    this.cpusRebooted = 0;
    this.phase = 'playing';

    if (this.renderer) {
      this.renderer.beginGeometry();
      for (const part of decoded.geometry) {
        if (part.kind === 'floor') this.renderer.pushFloor(part.x, part.z, part.tile);
        else this.renderer.pushBlock(part.x, part.z, 4, part.tile);
      }
      this.renderer.commitGeometry();
    }

    for (const spawn of decoded.spawns) this.spawnFromDescriptor(spawn);
    if (!this.player) throw new Error('Level has no player start tile');
    this.resetCamera(intro);
  }

  spawnFromDescriptor(spawn) {
    const { x, z } = spawn;
    let entity;
    if (spawn.type === 'player') {
      entity = new PlayerEntity(this, x, z);
      this.player = entity;
    } else if (spawn.type === 'cpu') {
      entity = new CpuEntity(this, x, z);
    } else if (spawn.type === 'sentry') {
      entity = new SentryEntity(this, x, z);
    } else if (spawn.type === 'spider') {
      entity = new SpiderEntity(this, x, z);
    } else if (spawn.type === 'health') {
      entity = new HealthEntity(this, x, z);
    }
    return entity;
  }

  spawn(entity) {
    this.entities.push(entity);
  }

  queueRemove(entity) {
    this.removeQueue.add(entity);
  }

  play(name) {
    this.audio?.play?.(name);
  }

  emit(type, payload = {}) {
    this.onEvent({ type, ...payload });
  }

  random() {
    return this.rng.float();
  }

  resetCamera(intro) {
    const player = this.player;
    this.camera.shake = 0;
    if (intro) {
      this.camera.x = -player.x;
      this.camera.y = -300;
      this.camera.z = -player.z - 100;
    } else {
      this.camera.x = -player.x;
      this.camera.y = -player.y;
      this.camera.z = -player.z;
    }
  }

  snapCamera() {
    this.resetCamera(false);
  }

  update(dt, rawInput) {
    if (this.phase !== 'playing' || !this.player) return;
    const step = Math.min(0.05, Math.max(0, dt));
    if (step === 0) return;
    const input = normalizeInput(rawInput);
    this.lastInput = input;

    // Update every entity and resolve the original 9x9 axis-aligned overlap
    // checks against every later entity. Particles and shots spawned here are
    // appended and can be processed in the same step, like the original loop.
    for (let i = 0; i < this.entities.length; i += 1) {
      const first = this.entities[i];
      if (first.dead) continue;
      first.update(step, input);
      for (let j = i + 1; j < this.entities.length; j += 1) {
        const second = this.entities[j];
        if (first.x >= second.x + 9 || first.x + 9 <= second.x
          || first.z >= second.z + 9 || first.z + 9 <= second.z) continue;
        first.check(second);
        second.check(first);
      }
    }

    // Apply camera damping and shake exactly like the original game.
    const damp = 1 - Math.pow(0.92, step * 60);
    this.camera.x += (-this.player.x - this.camera.x) * damp;
    this.camera.y += (-this.player.y - this.camera.y) * damp;
    this.camera.z += (-this.player.z - this.camera.z) * damp;
    this.camera.shake *= Math.pow(0.9, step * 60);
    this.camera.x += this.camera.shake * (Math.random() - 0.5);
    this.camera.z += this.camera.shake * (Math.random() - 0.5);

    if (this.removeQueue.size > 0) {
      this.entities = this.entities.filter((entity) => !this.removeQueue.has(entity));
      this.removeQueue.clear();
    }
  }

  render(dt = 0) {
    if (!this.renderer || !this.player) return;
    const renderer = this.renderer;
    renderer.beginFrame(this.camera.x, this.camera.z);
    for (const entity of this.entities) {
      if (!entity.dead) entity.render(renderer, dt);
    }
    renderer.endFrame(this.camera.x, this.camera.y - 10, this.camera.z - 30);
  }

  /** Number of living enemies, useful for HUD hints and tests. */
  hostileCount() {
    return this.entities.filter((entity) => !entity.dead
      && (entity instanceof SpiderEntity || entity instanceof SentryEntity)).length;
  }

  /** Remaining offline systems, useful for HUD hints and tests. */
  remainingSystems() {
    return this.entities.filter((entity) => !entity.dead
      && entity instanceof CpuEntity
      && entity.health === 5).length;
  }

  /** Reboot every remaining system in one go (deterministic screenshot/test helper). */
  rebootRemainingSystems() {
    if (this.phase !== 'playing' || !this.player) return 0;
    const cpus = this.entities.filter((entity) => entity instanceof CpuEntity && entity.health === 5);
    let count = 0;
    for (const cpu of cpus) {
      if (this.phase !== 'playing') break;
      cpu.check(this.player);
      count += 1;
    }
    return count;
  }
}

export const SIMULATION_CONSTANTS = {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  LEVEL_WIDTH,
  LEVEL_HEIGHT,
};
