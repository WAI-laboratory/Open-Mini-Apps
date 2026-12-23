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

// Projection constants from the original renderer shader.
export const ORIGINAL_SCALE_X = 0.977;
export const ORIGINAL_SCALE_Y = 1.303;
export const LANDSCAPE_ASPECT = CANVAS_WIDTH / CANVAS_HEIGHT;
export const PORTRAIT_WIDTH = 240;
export const PORTRAIT_MAX_HEIGHT = 512;
const CAMERA_TILT = 0.707;
const CAMERA_OFFSET = 22.627;

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

/**
 * CSS size to show a framebuffer inside a stage box without stretching:
 * fit the framebuffer aspect inside the box (letterbox the remaining side).
 */
export function canvasCssSize(stageCssWidth, stageCssHeight, viewport) {
  const boxWidth = Number(stageCssWidth) || 0;
  const boxHeight = Number(stageCssHeight) || 0;
  const viewWidth = viewport?.width || CANVAS_WIDTH;
  const viewHeight = viewport?.height || CANVAS_HEIGHT;
  if (!(boxWidth > 0) || !(boxHeight > 0)) {
    return { width: boxWidth, height: boxHeight };
  }
  const aspect = viewWidth / viewHeight;
  if (boxWidth / boxHeight > aspect) {
    const height = boxHeight;
    return { width: height * aspect, height };
  }
  const width = boxWidth;
  return { width, height: width / aspect };
}

/**
 * Lens-shift needed to keep the horizon behind the overlaid HUD:
 * shiftY = max(0, (1 - scaleY) - 2 * hudOverlapCss / canvasCssHeight).
 */
export function shiftYFor(scaleY, hudOverlapCss, canvasCssHeight) {
  const overlap = Math.max(0, Number(hudOverlapCss) || 0);
  const height = Number(canvasCssHeight);
  if (!(height > 0) || !(scaleY > 0)) return 0;
  return Math.max(0, (1 - scaleY) - (2 * overlap) / height);
}

/**
 * Choose the framebuffer size and projection scale for a CSS stage box.
 * - aspect >= 16:9: original 320x180 view and constants exactly.
 * - 1 <= aspect < 16:9: 320 wide, height follows the box (round(320*h/w)).
 * - aspect < 1: 240 wide, height round(240*h/w), capped at 512 so taller
 *   boxes letterbox the canvas instead of stretching it.
 * `shiftY` is the vertical lens shift for the HUD overlap in CSS pixels
 * (canvas CSS height defaults to the fitted size for the same box).
 */
export function viewportFor(stageCssWidth, stageCssHeight, hudOverlapCss = 0, canvasCssHeight = null) {
  const cssWidth = Number(stageCssWidth) || 0;
  const cssHeight = Number(stageCssHeight) || 0;
  if (!(cssWidth > 0) || !(cssHeight > 0)) {
    return { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, scaleX: ORIGINAL_SCALE_X, scaleY: ORIGINAL_SCALE_Y, shiftY: 0 };
  }
  const aspect = cssWidth / cssHeight;
  let width;
  let height;
  if (aspect >= LANDSCAPE_ASPECT) {
    return {
      width: CANVAS_WIDTH,
      height: CANVAS_HEIGHT,
      scaleX: ORIGINAL_SCALE_X,
      scaleY: ORIGINAL_SCALE_Y,
      shiftY: 0,
    };
  }
  if (aspect >= 1) {
    width = CANVAS_WIDTH;
    height = Math.round((width * cssHeight) / cssWidth);
  } else {
    width = PORTRAIT_WIDTH;
    height = Math.min(Math.round((width * cssHeight) / cssWidth), PORTRAIT_MAX_HEIGHT);
  }
  const scaleX = aspect >= 1 ? ORIGINAL_SCALE_X : (ORIGINAL_SCALE_X * CANVAS_WIDTH) / width;
  const scaleY = (ORIGINAL_SCALE_Y * CANVAS_HEIGHT) / height;
  const fittedHeight = Number(canvasCssHeight) > 0
    ? Number(canvasCssHeight)
    : canvasCssSize(cssWidth, cssHeight, { width, height }).height;
  const shiftY = shiftYFor(scaleY, hudOverlapCss, fittedHeight);
  return { width, height, scaleX, scaleY, shiftY };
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
 * Project a world point into framebuffer pixels using the renderer's actual
 * clip-space matrix. `camera` is the simulation camera; the renderer shifts it
 * by (0, -10, -30) before uploading the `cam` uniform.
 */
export function projectToCanvas(x, y, z, cameraX, cameraY, cameraZ, viewport) {
  const view = viewport || { width: CANVAS_WIDTH, height: CANVAS_HEIGHT, scaleX: ORIGINAL_SCALE_X, scaleY: ORIGINAL_SCALE_Y, shiftY: 0 };
  const worldX = x + cameraX;
  const worldY = y + cameraY - 10;
  const worldZ = z + cameraZ - 30;
  const projectedY = CAMERA_TILT * (worldY - worldZ) - CAMERA_OFFSET;
  const w = CAMERA_OFFSET - CAMERA_TILT * (worldY + worldZ);
  const ndcX = (view.scaleX * worldX) / w;
  const ndcY = (view.scaleY * projectedY) / w + (view.shiftY || 0);
  return {
    x: ((ndcX + 1) * 0.5) * view.width,
    y: ((1 - ndcY) * 0.5) * view.height,
  };
}

/**
 * Screen-space aim origin for the player: the projected centre of the player
 * sprite at y = player.y. In portrait this replaces the original hard-coded
 * 320x180 anchor; in landscape the original formula below is used unchanged.
 */
export function playerAimAnchor(playerX, playerY, playerZ, cameraX, cameraY, cameraZ, viewport) {
  return projectToCanvas(playerX + 2, playerY, playerZ, cameraX, cameraY, cameraZ, viewport);
}

/**
 * Aim angle for pointer/mouse input. Landscape viewports keep the original
 * Underrun anchor formula exactly; other viewports aim from the projected
 * player screen position.
 */
export function aimAngleFromViewMouse(mouseX, mouseY, playerX, playerY, playerZ, cameraX, cameraY, cameraZ, viewport) {
  if (!viewport || (viewport.width === CANVAS_WIDTH && viewport.height === CANVAS_HEIGHT)) {
    return aimAngleFromMouse(mouseX, mouseY, playerX, cameraX);
  }
  const anchor = playerAimAnchor(playerX, playerY, playerZ, cameraX, cameraY, cameraZ, viewport);
  return Math.atan2(mouseY - anchor.y, mouseX - anchor.x);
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

/** Map pointer client coordinates into the current framebuffer viewport. */
export function pointerToCanvas(clientX, clientY, rect, viewport = null) {
  const width = rect.width || 1;
  const height = rect.height || 1;
  const viewWidth = viewport?.width || CANVAS_WIDTH;
  const viewHeight = viewport?.height || CANVAS_HEIGHT;
  return {
    x: clamp(((clientX - rect.left) / width) * viewWidth, 0, viewWidth),
    y: clamp(((clientY - rect.top) / height) * viewHeight, 0, viewHeight),
  };
}
