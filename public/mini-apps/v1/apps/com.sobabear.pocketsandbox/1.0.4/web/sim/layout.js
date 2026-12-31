/**
 * Pocket Sandbox — sizing and pointer mapping.
 *
 * Simulation resolution follows the visible stage and the device's memory, not
 * the device pixel ratio: a phone with a 3× screen still gets about 2.7 CSS px
 * per cell, which is crisp pixel art without paying for 9× the cells. The cap
 * keeps old phones inside a stable frame budget.
 */

export const MAX_SIM_CELLS = 46_000;
export const DEFAULT_SIZE = Object.freeze({ width: 150, height: 200 });

export function chooseSimulationSize(cssWidth, cssHeight, { deviceMemory = 8, quality = 1 } = {}) {
  const width = Math.max(1, Number(cssWidth) || 0);
  const height = Math.max(1, Number(cssHeight) || 0);
  if (width < 8 || height < 8) return { ...DEFAULT_SIZE };
  const baseCell = deviceMemory > 0 && deviceMemory <= 4 ? 3.3 : 2.7;
  const scale = Math.max(0.7, Math.min(2.2, Number(quality) || 1));
  const cell = baseCell * scale;
  let cellsWide = clamp(Math.round(width / cell), 48, 260);
  let cellsHigh = clamp(Math.round(height / cell), 64, 380);
  while (cellsWide * cellsHigh > MAX_SIM_CELLS) {
    cellsWide = Math.max(36, Math.floor(cellsWide * 0.94));
    cellsHigh = Math.max(48, Math.floor(cellsHigh * 0.94));
  }
  return { width: cellsWide, height: cellsHigh };
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** Maps a pointer event to a cell. Values outside the stage are clamped. */
export function pointToCell(clientX, clientY, rect, width, height) {
  if (!rect || !width || !height) return { x: 0, y: 0, inside: false, fx: 0, fy: 0 };
  const fx = (Number(clientX) - rect.left) / Math.max(1, rect.width);
  const fy = (Number(clientY) - rect.top) / Math.max(1, rect.height);
  const inside = fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1;
  return {
    x: clamp(Math.floor(fx * width), 0, width - 1),
    y: clamp(Math.floor(fy * height), 0, height - 1),
    inside,
    fx: clamp(fx, 0, 1),
    fy: clamp(fy, 0, 1),
  };
}

/** CSS position of a cell center, used by previews and the brush cursor. */
export function cellCenter(x, y, rect, width, height) {
  return {
    x: rect.left + ((x + 0.5) / width) * rect.width,
    y: rect.top + ((y + 0.5) / height) * rect.height,
  };
}

/**
 * Resolution for a stage that changed shape. The app only rebuilds the grid
 * when the new size differs enough to avoid thrashing during browser chrome
 * changes.
 */
export function needsResize(currentWidth, currentHeight, nextWidth, nextHeight) {
  if (!currentWidth || !currentHeight) return true;
  const widthDelta = Math.abs(currentWidth - nextWidth) / currentWidth;
  const heightDelta = Math.abs(currentHeight - nextHeight) / currentHeight;
  return widthDelta > 0.06 || heightDelta > 0.06;
}

/** Milliseconds per simulation tick at 1×; the world runs at 60 ticks/s. */
export const STEP_MS = 1000 / 60;
