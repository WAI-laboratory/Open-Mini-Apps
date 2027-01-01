/**
 * Night Street — runtime-baked neon sign atlas.
 * Uses the device's system fonts and a hidden 2D canvas; no image assets.
 */
import { NEON_WORDS } from './street.js';

export const SIGN_FONT = '"Avenir Next", "Apple SD Gothic Neo", "Noto Sans KR", "Noto Sans CJK KR", ui-rounded, system-ui, sans-serif';

export function createSignAtlas() {
  const width = 2048;
  const fontSize = 62;
  const lineHeight = 64;
  const verticalWidth = 92;
  const horizontalHeight = 94;
  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = 16;
  measureCanvas.height = 16;
  const measure = measureCanvas.getContext('2d');
  if (!measure) throw new Error('2D canvas unavailable for the sign atlas');

  const font = `800 ${fontSize}px ${SIGN_FONT}`;
  measure.font = font;

  // First pack the tall vertical tiles, then horizontal tiles.
  const packed = [];
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;
  const place = (tile) => {
    if (cursorX + tile.w > width) {
      cursorX = 0;
      cursorY += rowHeight + 6;
      rowHeight = 0;
    }
    tile.x = cursorX;
    tile.y = cursorY;
    cursorX += tile.w + 6;
    rowHeight = Math.max(rowHeight, tile.h);
    packed.push(tile);
  };

  for (const word of NEON_WORDS) {
    const chars = [...word];
    place({ word, vertical: true, w: verticalWidth, h: chars.length * lineHeight + 28 });
  }
  for (const word of NEON_WORDS) {
    const textWidth = Math.ceil(measure.measureText(word).width);
    place({ word, vertical: false, w: Math.max(72, textWidth + 40), h: horizontalHeight });
  }
  const usedHeight = cursorY + rowHeight + 6;
  let height = 64;
  while (height < usedHeight) height *= 2;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = Math.min(2048, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable for the sign atlas');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#ffffff';

  const tiles = new Map();
  for (const tile of packed) {
    if (tile.vertical) {
      const chars = [...tile.word];
      for (let i = 0; i < chars.length; i += 1) {
        ctx.fillText(chars[i], tile.x + tile.w / 2, tile.y + 14 + lineHeight * (i + 0.5) + 1);
      }
    } else {
      ctx.fillText(tile.word, tile.x + tile.w / 2, tile.y + tile.h / 2 + 3);
    }
    tiles.set(`${tile.vertical ? 'v' : 'h'}:${tile.word}`, {
      u0: tile.x / canvas.width,
      v0: tile.y / canvas.height,
      u1: (tile.x + tile.w) / canvas.width,
      v1: (tile.y + tile.h) / canvas.height,
      aspect: tile.w / tile.h,
    });
  }

  return { canvas, tiles, width: canvas.width, height: canvas.height };
}
