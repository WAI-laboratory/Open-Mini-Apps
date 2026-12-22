/**
 * Pure input, aiming and display helpers for Underrun.
 * No DOM access here, so every rule can be unit-tested in Node.
 *
 * The mouse aim anchor and player sprite rotation helper are adapted from
 * UNDERRUN by Dominic Szablewski (phoboslab.org), MIT License,
 * Copyright (c) 2018 Dominic Szablewski. See THIRD_PARTY_NOTICES.txt.
 */

export const CANVAS_WIDTH = 320;
export const CANVAS_HEIGHT = 180;
export const STICK_DEADZONE = 0.18;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * Convert a thumb offset (pixels from the stick centre) into a normalised
 * vector. Returns active:false inside the dead zone so a resting thumb never
 * fires or drifts.
 */
export function stickVector(dx, dy, radius) {
  if (!(radius > 0)) return { x: 0, y: 0, active: false, strength: 0 };
  const length = Math.hypot(dx, dy);
  const raw = Math.min(1, length / radius);
  if (raw < STICK_DEADZONE) return { x: 0, y: 0, active: false, strength: 0 };
  const strength = (raw - STICK_DEADZONE) / (1 - STICK_DEADZONE);
  const nx = length > 0 ? dx / length : 0;
  const ny = length > 0 ? dy / length : 0;
  return { x: nx * strength, y: ny * strength, active: true, strength };
}

/** Keyboard movement as { x, z } where +x is right and +z is down. */
export function keyboardMove(pressed) {
  const left = pressed.has('ArrowLeft') || pressed.has('KeyA');
  const right = pressed.has('ArrowRight') || pressed.has('KeyD');
  const up = pressed.has('ArrowUp') || pressed.has('KeyW');
  const down = pressed.has('ArrowDown') || pressed.has('KeyS');
  let x = (right ? 1 : 0) - (left ? 1 : 0);
  let z = (down ? 1 : 0) - (up ? 1 : 0);
  if (x !== 0 && z !== 0) {
    const inv = Math.SQRT1_2;
    x *= inv;
    z *= inv;
  }
  return { x, z };
}

/** Clamp an analog move vector to the unit disc so diagonals never outrun lanes. */
export function clampMove(x, z) {
  const length = Math.hypot(x, z);
  if (length <= 1) return { x, z };
  return { x: x / length, z: z / length };
}

/**
 * Original Underrun aims from the player's screen anchor to the pointer.
 * Coordinates are in the 320x180 canvas space.
 */
export function aimAngleFromMouse(mouseX, mouseY, playerX, cameraX) {
  return Math.atan2(
    mouseY - (-34 + CANVAS_HEIGHT * 0.8),
    mouseX - (playerX + 6 + cameraX + CANVAS_WIDTH * 0.5),
  );
}

/** Angle from a right-stick vector, or null when the stick is resting. */
export function aimAngleFromStick(vector) {
  if (!vector || !vector.active) return null;
  return Math.atan2(vector.y, vector.x);
}

/** Player sprite (18..25) for an aim angle. */
export function playerSpriteForAngle(angle) {
  return 18 + (Math.trunc((angle / Math.PI) * 4 + 10.5) % 8);
}

export function formatTime(ms) {
  const totalSeconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function formatScore(value) {
  const safe = Math.max(0, Math.round(Number(value) || 0));
  return String(safe).padStart(6, '0');
}

/** Map a pointer's client coordinates into the 320x180 canvas. */
export function pointerToCanvas(clientX, clientY, rect) {
  const width = rect.width || 1;
  const height = rect.height || 1;
  return {
    x: clamp(((clientX - rect.left) / width) * CANVAS_WIDTH, 0, CANVAS_WIDTH),
    y: clamp(((clientY - rect.top) / height) * CANVAS_HEIGHT, 0, CANVAS_HEIGHT),
  };
}
