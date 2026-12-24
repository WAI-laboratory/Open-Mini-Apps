/**
 * Merge Drop canvas renderer and visual effects.
 *
 * Draws in the logical 372 × 532 stage: a 340 × 460 container with 16 units of
 * side margin and 64 units of air for the waiting ball. Ball sprites are
 * pre-rendered, particles are pooled, and only the picture changes with screen
 * size — never the simulation.
 */

import { BALLS, CONTAINER, MAX_VALUE, ballFor } from './rules.js';
import { THEMES, themeFor } from './themes.js';

export const STAGE = Object.freeze({
  width: 372,
  height: 532,
  offsetX: 16,
  offsetY: 64,
});

const PAD = 8;

function clamp(value, low, high) {
  return value < low ? low : value > high ? high : value;
}

function roundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function easeOutBack(t) {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

export function createRenderer(canvas, { formatNumber = (n) => String(n), labels = {} } = {}) {
  const ctx = canvas.getContext('2d', { alpha: true });
  const balls = BALLS;
  const sprites = new Map();
  let cssWidth = 0;
  let cssHeight = 0;
  let dpr = 1;
  let scale = 1;
  let originX = 0;
  let originY = 0;
  let spriteQuality = 0;
  let clock = 0;
  let shake = 0;
  let reduceMotion = false;
  let activeTheme = THEMES.midnight;
  const drawOrder = [];

  // Fixed ambient particles; positions wrap, nothing is allocated per frame.
  const ambient = Array.from({ length: 22 }, (_, i) => ({
    x: ((i * 0.61803398875 + 0.13) % 1) * STAGE.width,
    y: ((i * 0.41421356237 + 0.07) % 1) * STAGE.height,
    phase: i * 1.37,
    size: 0.7 + (i % 4) * 0.48,
    drift: 6 + (i % 5) * 2.6,
    angle: i * 0.83,
  }));

  const particles = Array.from({ length: 240 }, () => ({
    active: false,
    x: 0,
    y: 0,
    vx: 0,
    vy: 0,
    life: 0,
    maxLife: 1,
    size: 2,
    color: '#ffffff',
    gravity: 1,
    spin: 0,
    angle: 0,
  }));
  let particleCursor = 0;
  const waves = Array.from({ length: 18 }, () => ({ active: false, x: 0, y: 0, age: 0, life: 1, from: 0, to: 1, color: '#ffffff', width: 2 }));
  let waveCursor = 0;
  const floats = Array.from({ length: 18 }, () => ({ active: false, x: 0, y: 0, age: 0, life: 1, text: '', color: '#ffffff', size: 14 }));
  let floatCursor = 0;
  let combo = null;

  function resize(width, height) {
    cssWidth = Math.max(1, width);
    cssHeight = Math.max(1, height);
    dpr = Math.min(2, typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1);
    const backingWidth = Math.round(cssWidth * dpr);
    const backingHeight = Math.round(cssHeight * dpr);
    if (canvas.width !== backingWidth) canvas.width = backingWidth;
    if (canvas.height !== backingHeight) canvas.height = backingHeight;
    canvas.style.width = `${cssWidth}px`;
    canvas.style.height = `${cssHeight}px`;
    scale = Math.min(cssWidth / STAGE.width, cssHeight / STAGE.height);
    originX = (cssWidth - STAGE.width * scale) / 2;
    originY = (cssHeight - STAGE.height * scale) / 2;
    const quality = Math.min(2.4, Math.max(1, dpr * scale));
    if (Math.abs(quality - spriteQuality) > 0.04) {
      spriteQuality = quality;
      sprites.clear();
      for (const ball of balls) sprites.set(ball.value, makeSprite(ball, quality));
    }
  }

  function makeSprite(ball, quality) {
    const diameter = ball.radius * 2 + PAD * 2;
    const sprite = document.createElement('canvas');
    sprite.width = Math.max(2, Math.ceil(diameter * quality));
    sprite.height = sprite.width;
    const sctx = sprite.getContext('2d');
    sctx.scale(quality, quality);
    const c = ball.radius + PAD;
    const r = ball.radius;

    // Soft contact shadow, baked into the sprite so drawing stays one call.
    sctx.save();
    sctx.beginPath();
    sctx.ellipse(c, c + r * 0.18, r * 0.92, r * 0.86, 0, 0, Math.PI * 2);
    sctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
    sctx.shadowBlur = Math.max(3, r * 0.18);
    sctx.shadowOffsetY = Math.max(2, r * 0.08);
    sctx.fillStyle = 'rgba(4, 9, 18, 0.55)';
    sctx.fill();
    sctx.restore();

    const gradient = sctx.createRadialGradient(c - r * 0.36, c - r * 0.44, r * 0.08, c + r * 0.12, c + r * 0.16, r * 1.18);
    gradient.addColorStop(0, ball.light);
    gradient.addColorStop(0.46, ball.base);
    gradient.addColorStop(1, ball.deep);
    sctx.beginPath();
    sctx.arc(c, c, r, 0, Math.PI * 2);
    sctx.fillStyle = gradient;
    sctx.fill();

    // Rim, inner light and a broad specular highlight.
    sctx.beginPath();
    sctx.arc(c, c, r - 0.5, 0, Math.PI * 2);
    sctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
    sctx.lineWidth = Math.max(0.8, r * 0.035);
    sctx.stroke();

    sctx.beginPath();
    sctx.ellipse(c - r * 0.3, c - r * 0.42, r * 0.42, r * 0.23, -0.6, 0, Math.PI * 2);
    sctx.fillStyle = 'rgba(255, 255, 255, 0.34)';
    sctx.fill();

    sctx.beginPath();
    sctx.ellipse(c + r * 0.18, c + r * 0.58, r * 0.5, r * 0.15, 0.12, 0, Math.PI * 2);
    sctx.fillStyle = 'rgba(255, 255, 255, 0.1)';
    sctx.fill();

    if (ball.value === MAX_VALUE) {
      // The largest ball gets a quiet, static double rim; the living shimmer is
      // drawn on top each frame.
      sctx.beginPath();
      sctx.arc(c, c, r - Math.max(2, r * 0.06), 0, Math.PI * 2);
      sctx.strokeStyle = 'rgba(255, 250, 210, 0.45)';
      sctx.lineWidth = Math.max(1, r * 0.025);
      sctx.stroke();
    }

    const digits = String(ball.value).length;
    const font = r * (digits >= 4 ? 0.6 : digits === 3 ? 0.72 : digits === 2 ? 0.82 : 0.94);
    sctx.font = `800 ${font.toFixed(2)}px -apple-system, BlinkMacSystemFont, "SF Pro Display", system-ui, sans-serif`;
    sctx.textAlign = 'center';
    sctx.textBaseline = 'middle';
    sctx.fillStyle = ball.ink;
    sctx.shadowColor = 'rgba(255, 255, 255, 0.22)';
    sctx.shadowBlur = 1;
    sctx.shadowOffsetY = 1;
    sctx.fillText(String(ball.value), c, c + r * 0.035);
    return sprite;
  }

  function reset() {
    for (const particle of particles) particle.active = false;
    for (const wave of waves) wave.active = false;
    for (const item of floats) item.active = false;
    particleCursor = 0;
    waveCursor = 0;
    floatCursor = 0;
    combo = null;
    shake = 0;
    clock = 0;
  }

  function handle(events) {
    for (const event of events) {
      if (event.type === 'drop') {
        puff(event.x, STAGE.offsetY + 5, 5, ballFor(event.value).base, 0.55);
        ring(event.x, STAGE.offsetY + 5, 3, 20, ballFor(event.value).base, 0.35, 1.5);
      } else if (event.type === 'merge' || event.type === 'clear2048') {
        const spec = ballFor(event.type === 'clear2048' ? MAX_VALUE : event.value);
        const strength = Math.log2(Math.max(2, event.value || 2));
        const count = Math.round((reduceMotion ? 5 : 9) + strength * 1.35 + Math.min(5, event.multiplier) * 1.6);
        burst(event.x, event.y, spec, count, 90 + strength * 9, event.multiplier);
        ring(event.x, event.y, spec.radius, spec.radius * (event.value >= 512 ? 3.2 : 2.2), spec.base, 0.55, event.value >= 512 ? 2.6 : 1.8);
        if (!reduceMotion && event.multiplier >= 2) ring(event.x, event.y, spec.radius * 0.6, spec.radius * 3.7, '#ffffff', 0.22, 1.1);
        floatText(event.x, event.y - spec.radius * 0.55 - Math.min(3, event.multiplier - 1) * 22, `+${formatNumber(event.gained)}`, spec.light, event.value >= 512 ? 17 : 14);
        if (event.multiplier >= 2) setCombo(event.multiplier, event.value);
        if (event.type === 'clear2048') {
          floatText(event.x, event.y - spec.radius - 24, labels.clear || '2048 CLEAR', '#fff4b8', 20);
          ring(event.x, event.y, spec.radius, CONTAINER.width * 0.9, '#ffe9a3', 0.7, 3);
        }
        if (!reduceMotion) shake = Math.max(shake, Math.min(6, 1.1 + event.multiplier * 1.05 + strength * 0.14));
      } else if (event.type === 'impact') {
        if (event.speed > 420) {
          const spec = ballFor(event.value) || balls[0];
          sparks(event.x, event.y, spec, event.speed > 900 ? 3 : 1, event.speed);
          if (!reduceMotion && event.speed > 950) shake = Math.max(shake, 0.9);
        } else if (event.speed > 220) {
          sparks(event.x, event.y, ballFor(event.value) || balls[0], 1, event.speed);
        }
      }
    }
  }

  function setCombo(multiplier, value) {
    combo = {
      age: 0,
      life: 1.05,
      multiplier,
      text: labels.combo ? labels.combo(multiplier) : `CHAIN ×${multiplier}`,
      color: value >= 512 ? '#fff0b8' : '#eaf5ff',
    };
  }

  function burst(x, y, spec, count, power, multiplier) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = power * (0.35 + Math.random() * 0.9);
      spawnParticle({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - power * 0.22,
        life: 0.38 + Math.random() * 0.55 + multiplier * 0.02,
        size: 1.2 + Math.random() * (2.4 + multiplier * 0.4),
        color: Math.random() < 0.32 ? spec.light : spec.base,
        gravity: 460,
      });
    }
  }

  function sparks(x, y, spec, count, speed) {
    for (let i = 0; i < count; i += 1) {
      const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.2;
      const force = speed * (0.07 + Math.random() * 0.08);
      spawnParticle({
        x,
        y,
        vx: Math.cos(angle) * force,
        vy: Math.sin(angle) * force,
        life: 0.22 + Math.random() * 0.28,
        size: 0.9 + Math.random() * 1.5,
        color: spec.light,
        gravity: 380,
      });
    }
  }

  function puff(x, y, count, color, power) {
    for (let i = 0; i < count; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      spawnParticle({
        x,
        y,
        vx: Math.cos(angle) * 28 * power,
        vy: Math.sin(angle) * 22 * power + 8,
        life: 0.28 + Math.random() * 0.28,
        size: 1 + Math.random() * 1.8,
        color,
        gravity: 100,
      });
    }
  }

  function spawnParticle({ x, y, vx, vy, life, size, color, gravity }) {
    const particle = particles[particleCursor];
    particleCursor = (particleCursor + 1) % particles.length;
    particle.active = true;
    particle.x = x;
    particle.y = y;
    particle.vx = vx;
    particle.vy = vy;
    particle.life = life;
    particle.maxLife = life;
    particle.size = size;
    particle.color = color;
    particle.gravity = gravity;
    particle.angle = Math.random() * Math.PI;
    particle.spin = (Math.random() - 0.5) * 7;
  }

  function ring(x, y, from, to, color, life, width) {
    const wave = waves[waveCursor];
    waveCursor = (waveCursor + 1) % waves.length;
    wave.active = true;
    wave.x = x;
    wave.y = y;
    wave.age = 0;
    wave.life = life;
    wave.from = from;
    wave.to = to;
    wave.color = color;
    wave.width = width;
  }

  function floatText(x, y, text, color, size) {
    const item = floats[floatCursor];
    floatCursor = (floatCursor + 1) % floats.length;
    item.active = true;
    item.x = x;
    item.y = y;
    item.age = 0;
    item.life = 0.95;
    item.text = text;
    item.color = color;
    item.size = size;
  }

  function updateEffects(dt) {
    clock += dt;
    for (const particle of particles) {
      if (!particle.active) continue;
      particle.life -= dt;
      if (particle.life <= 0) {
        particle.active = false;
        continue;
      }
      particle.vy += particle.gravity * dt;
      particle.vx *= 1 - 0.8 * dt;
      particle.x += particle.vx * dt;
      particle.y += particle.vy * dt;
      particle.angle += particle.spin * dt;
    }
    for (const wave of waves) {
      if (!wave.active) continue;
      wave.age += dt;
      if (wave.age >= wave.life) wave.active = false;
    }
    for (const item of floats) {
      if (!item.active) continue;
      item.age += dt;
      item.y -= 25 * dt;
      if (item.age >= item.life) item.active = false;
    }
    if (combo) {
      combo.age += dt;
      if (combo.age >= combo.life) combo = null;
    }
    shake = Math.max(0, shake - dt * 22);
  }

  function applyTransform() {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const sx = dpr * scale;
    const shakeX = reduceMotion ? 0 : (Math.random() - 0.5) * shake;
    const shakeY = reduceMotion ? 0 : (Math.random() - 0.5) * shake;
    ctx.setTransform(sx, 0, 0, sx, dpr * originX + shakeX * sx, dpr * originY + shakeY * sx);
  }

  function draw(game, { aimX, now = 0, paused = false, over = false } = {}) {
    applyTransform();
    const top = STAGE.offsetY;
    const left = STAGE.offsetX;
    const width = CONTAINER.width;
    const height = CONTAINER.height;

    drawGlow(left + width / 2, top + height * 0.55, Math.max(width, height) * 0.8, over);
    drawAmbient(now);
    drawContainer(left, top, width, height);

    const aiming = !paused && !over && game && !game.needsNewGame;
    if (aiming) drawAim(left, top, height, aimX, now);

    drawOrder.length = 0;
    if (game) {
      for (const body of game.world.bodies) drawOrder.push(body);
      drawOrder.sort((a, b) => a.y - b.y || a.id - b.id);
      for (const body of drawOrder) drawBall(body, game.time, now);
    }

    drawEffectsClipped(left, top, width, height);
    if (game) drawOverflow(game, top, left, width, now);
    if (aiming) drawWaitingBall(game.current, left + clamp(aimX, 0, width), top, now);
    if (game && game.over) drawFrozenVeil(top, height);
  }

  function drawEffectsClipped(left, top, width, height) {
    ctx.save();
    roundRect(ctx, left, top, width, height, 22);
    ctx.clip();
    drawEffects();
    ctx.restore();
  }

  function drawGlow(x, y, radius, over) {
    const gradient = ctx.createRadialGradient(x, y, 10, x, y, radius);
    gradient.addColorStop(0, activeTheme.stage.glow);
    gradient.addColorStop(0.55, activeTheme.stage.glowSoft);
    gradient.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.save();
    ctx.globalAlpha = over ? 0.42 : 1;
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, STAGE.width, STAGE.height);
    ctx.restore();
  }

  function drawAmbient(now) {
    const t = reduceMotion ? 0 : now;
    const color = activeTheme.stage.ambient;
    ctx.save();
    ctx.fillStyle = color;
    ctx.strokeStyle = color;
    if (activeTheme.ambient === 'petals') {
      for (const mote of ambient) {
        const y = ((mote.y + t * mote.drift) % (STAGE.height + 24)) - 12;
        const x = mote.x + Math.sin(t * 0.28 + mote.phase) * 13;
        ctx.globalAlpha = 0.35 + (mote.size % 0.8) * 0.5;
        ctx.beginPath();
        ctx.ellipse(x, y, mote.size * 2.1, mote.size * 0.85, mote.angle + t * 0.1, 0, Math.PI * 2);
        ctx.fill();
      }
    } else if (activeTheme.ambient === 'bubbles') {
      for (const mote of ambient) {
        const y = STAGE.height - (((mote.y + t * mote.drift) % (STAGE.height + 24)) - 12);
        const x = mote.x + Math.sin(t * 0.22 + mote.phase) * 8;
        ctx.globalAlpha = 0.18 + mote.size * 0.16;
        ctx.beginPath();
        ctx.arc(x, y, mote.size * 2.4, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else {
      for (const mote of ambient) {
        const alpha = 0.1 + (0.5 + 0.5 * Math.sin(t * 0.55 + mote.phase)) * 0.28;
        ctx.globalAlpha = alpha;
        ctx.beginPath();
        ctx.arc(mote.x, mote.y, mote.size * 0.8, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }

  function drawContainer(left, top, width, height) {
    const stage = activeTheme.stage;
    const panelGradient = ctx.createLinearGradient(0, top, 0, top + height);
    panelGradient.addColorStop(0, stage.panelTop);
    panelGradient.addColorStop(0.45, stage.panelMid);
    panelGradient.addColorStop(1, stage.panelBottom);
    ctx.save();
    ctx.beginPath();
    roundRect(ctx, left, top, width, height, 22);
    ctx.fillStyle = panelGradient;
    ctx.fill();

    // Inner floor shade and a faint vignette keep the balls readable.
    const inner = ctx.createLinearGradient(0, top + height * 0.62, 0, top + height);
    inner.addColorStop(0, 'rgba(0, 0, 0, 0)');
    inner.addColorStop(1, stage.floor);
    ctx.fillStyle = inner;
    ctx.fill();

    // Open top: sides and floor only.
    ctx.beginPath();
    ctx.moveTo(left + 0.5, top + 20);
    ctx.lineTo(left + 0.5, top + height - 24);
    ctx.quadraticCurveTo(left + 0.5, top + height, left + 24, top + height);
    ctx.lineTo(left + width - 24, top + height);
    ctx.quadraticCurveTo(left + width, top + height, left + width, top + height - 24);
    ctx.lineTo(left + width - 0.5, top + 20);
    ctx.strokeStyle = stage.wall;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(left + 1, top + 26);
    ctx.lineTo(left + 1, top + height - 26);
    ctx.strokeStyle = stage.wallSoft;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Small rim caps make the open top obvious.
    ctx.beginPath();
    ctx.moveTo(left, top + 16);
    ctx.lineTo(left, top + 4);
    ctx.quadraticCurveTo(left, top, left + 5, top);
    ctx.strokeStyle = stage.rim;
    ctx.lineWidth = 2.2;
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(left + width, top + 16);
    ctx.lineTo(left + width, top + 4);
    ctx.quadraticCurveTo(left + width, top, left + width - 5, top);
    ctx.stroke();
    ctx.restore();
  }

  function drawAim(left, top, height, aimX, now) {
    if (!Number.isFinite(aimX)) return;
    const stage = activeTheme.stage;
    const x = left + aimX;
    ctx.save();
    const gradient = ctx.createLinearGradient(0, top, 0, top + height);
    gradient.addColorStop(0, stage.aimStart);
    gradient.addColorStop(0.5, stage.aimMid);
    gradient.addColorStop(1, stage.aimEnd);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 8]);
    ctx.beginPath();
    ctx.moveTo(x, top - 2);
    ctx.lineTo(x, top + height - 8);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.ellipse(x, top + height - 6, 17, 3.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = stage.aimFloor;
    ctx.fill();
    ctx.restore();
  }

  function drawWaitingBall(value, x, top, now) {
    const spec = ballFor(value);
    if (!spec) return;
    const bob = reduceMotion ? 0 : Math.sin(now * 2.15) * 1.4;
    const y = top - spec.radius - 3;
    const glow = ctx.createRadialGradient(x, y, spec.radius * 0.25, x, y, spec.radius * 1.85);
    glow.addColorStop(0, `${spec.base}55`);
    glow.addColorStop(1, `${spec.base}00`);
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(x, y, spec.radius * 1.85, 0, Math.PI * 2);
    ctx.fill();
    drawSprite(value, x, y, 1, 1, bob);
    // A small flight of downward chevrons under the waiting ball.
    if (!reduceMotion) {
      const pulse = (now % 1.15) / 1.15;
      ctx.save();
      ctx.globalAlpha = 0.24 * (1 - pulse);
      ctx.strokeStyle = activeTheme.stage.rim;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 5, y + spec.radius + 7 + pulse * 8);
      ctx.lineTo(x, y + spec.radius + 11 + pulse * 8);
      ctx.lineTo(x + 5, y + spec.radius + 7 + pulse * 8);
      ctx.stroke();
      ctx.restore();
    }
  }

  function drawBall(body, gameTime, now) {
    let scaleX = 1;
    let scaleY = 1;
    const age = gameTime - body.bornAt;
    if (body.bornAt > 0 && age >= 0 && age < 0.32) {
      const t = clamp(age / 0.32, 0, 1);
      const pop = 0.62 + 0.38 * easeOutBack(t);
      const wobble = Math.sin(Math.PI * t);
      scaleX = pop * (1 + wobble * 0.07);
      scaleY = pop * (1 - wobble * 0.055);
    }
    drawSprite(body.value, body.x + STAGE.offsetX, body.y + STAGE.offsetY, scaleX, scaleY, 0);

    const spec = ballFor(body.value);
    if (!spec) return;
    if (body.radius >= 28 && !reduceMotion) {
      const angle = body.angle;
      ctx.beginPath();
      ctx.arc(body.x + STAGE.offsetX, body.y + STAGE.offsetY, body.radius - 3, angle - 0.55, angle + 0.55);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }
    if (body.value === MAX_VALUE) {
      const spin = reduceMotion ? 0 : now * 0.7;
      const cx = body.x + STAGE.offsetX;
      const cy = body.y + STAGE.offsetY;
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 0; i < 3; i += 1) {
        ctx.beginPath();
        ctx.arc(cx, cy, body.radius + 1.8, spin + i * 2.094, spin + i * 2.094 + 1.15);
        ctx.strokeStyle = `hsla(${(i * 110 + now * 34) % 360}, 90%, 72%, 0.5)`;
        ctx.lineWidth = 2.6;
        ctx.stroke();
      }
      ctx.restore();
    }
  }

  function drawSprite(value, x, y, scaleX = 1, scaleY = 1, rotation = 0) {
    const spec = ballFor(value);
    const sprite = sprites.get(value);
    if (!spec || !sprite) return;
    const size = spec.radius * 2 + PAD * 2;
    ctx.save();
    ctx.translate(x, y + rotation);
    if (scaleX !== 1 || scaleY !== 1) ctx.scale(scaleX, scaleY);
    ctx.drawImage(sprite, -size / 2, -size / 2, size, size);
    ctx.restore();
  }

  function drawOverflow(game, top, left, width, now) {
    const y = top + CONTAINER.overflowY;
    const danger = game.danger > 0.15;
    const pulse = reduceMotion ? 1 : 0.65 + Math.sin(now * 7.5) * 0.35;
    const alpha = danger ? 0.42 + pulse * 0.5 : 0.18;
    ctx.save();
    ctx.setLineDash(danger ? [9, 6] : [4, 9]);
    ctx.lineDashOffset = danger && !reduceMotion ? -now * 22 : 0;
    ctx.beginPath();
    ctx.moveTo(left + 16, y);
    ctx.lineTo(left + width - 16, y);
    ctx.strokeStyle = danger ? `rgba(255, 116, 101, ${alpha})` : activeTheme.stage.overflow;
    ctx.lineWidth = danger ? 2 : 1;
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.font = '700 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = danger ? `rgba(255, 170, 158, ${alpha})` : activeTheme.stage.overflowText;
    ctx.fillText(labels.overflow || 'OVERFLOW', left + width - 17, y - 8);

    if (danger) {
      const text = game.overflowLeft.toFixed(1);
      const pillWidth = 44;
      const pillHeight = 20;
      const x = left + width / 2 - pillWidth / 2;
      const pillY = y - pillHeight / 2;
      ctx.beginPath();
      roundRect(ctx, x, pillY, pillWidth, pillHeight, 10);
      ctx.fillStyle = 'rgba(42, 11, 14, 0.86)';
      ctx.fill();
      ctx.strokeStyle = `rgba(255, 126, 111, ${0.35 + pulse * 0.45})`;
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = '800 11px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffd7d1';
      ctx.fillText(text, left + width / 2, y + 0.5);
    }
    ctx.restore();
  }

  function drawFrozenVeil(top, height) {
    ctx.save();
    ctx.fillStyle = activeTheme.stage.veil;
    roundRect(ctx, STAGE.offsetX, top, CONTAINER.width, height, 22);
    ctx.fill();
    ctx.restore();
  }

  function drawEffects() {
    for (const wave of waves) {
      if (!wave.active) continue;
      const t = wave.age / wave.life;
      const radius = wave.from + (wave.to - wave.from) * (1 - Math.pow(1 - t, 2));
      ctx.beginPath();
      ctx.arc(wave.x + STAGE.offsetX, wave.y + STAGE.offsetY, radius, 0, Math.PI * 2);
      ctx.globalAlpha = (1 - t) * 0.8;
      ctx.strokeStyle = wave.color;
      ctx.lineWidth = Math.max(0.6, wave.width * (1 - t * 0.6));
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    for (const particle of particles) {
      if (!particle.active) continue;
      const alpha = clamp(particle.life / particle.maxLife, 0, 1);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = particle.color;
      ctx.beginPath();
      ctx.arc(particle.x + STAGE.offsetX, particle.y + STAGE.offsetY, particle.size, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const item of floats) {
      if (!item.active) continue;
      const t = item.age / item.life;
      ctx.globalAlpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      ctx.font = `800 ${item.size}px -apple-system, BlinkMacSystemFont, system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(5, 10, 18, 0.55)';
      ctx.strokeText(item.text, item.x + STAGE.offsetX, item.y + STAGE.offsetY);
      ctx.fillStyle = item.color;
      ctx.fillText(item.text, item.x + STAGE.offsetX, item.y + STAGE.offsetY);
    }
    ctx.globalAlpha = 1;

    if (combo) {
      const t = combo.age / combo.life;
      const intro = reduceMotion ? 1 : Math.min(1, combo.age / 0.16);
      const scale = 0.8 + 0.2 * intro + (reduceMotion ? 0 : Math.sin(intro * Math.PI) * 0.06);
      const alpha = t < 0.7 ? 1 : (1 - t) / 0.3;
      const y = STAGE.offsetY + 98;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(STAGE.offsetX + CONTAINER.width / 2, y);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 22px -apple-system, BlinkMacSystemFont, system-ui, sans-serif';
      ctx.lineWidth = 5;
      ctx.strokeStyle = 'rgba(5, 10, 18, 0.55)';
      ctx.strokeText(combo.text, 0, 0);
      ctx.fillStyle = combo.color;
      ctx.shadowColor = 'rgba(255, 214, 120, 0.45)';
      ctx.shadowBlur = 14;
      ctx.fillText(combo.text, 0, 0);
      ctx.restore();
    }
  }

  return {
    resize,
    reset,
    handle,
    updateEffects,
    draw,
    setReducedMotion(value) {
      reduceMotion = Boolean(value);
    },
    setTheme(id) {
      activeTheme = themeFor(id);
    },
    get stage() {
      return STAGE;
    },
    get size() {
      return { width: cssWidth, height: cssHeight, dpr, scale };
    },
  };
}

export function ballCss(ball) {
  return {
    '--ball-light': ball.light,
    '--ball': ball.base,
    '--ball-deep': ball.deep,
    '--ball-ink': ball.ink,
  };
}
