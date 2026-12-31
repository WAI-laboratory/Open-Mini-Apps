/**
 * Canvas renderer for Board Lab's workbench: the virtual board, jumper wires,
 * eight part slots and live part visuals. Drawing only; it never mutates state.
 */
import { LED_COLORS, formatSI } from './circuit.js';
import { ANALOG_PINS, BOARD_MAX_PARTS, DIGITAL_PINS, isAnalogSensorPart, partInputs, partPins, pinLabel } from './board.js';

export const BOARD_VIEW_W = 360;
export const BOARD_VIEW_H = 516;

const SLOT_LEFT = 10;
const SLOT_TOP = 176;
const SLOT_W = 168;
const SLOT_H = 76;
const SLOT_GAP_X = 4;
const SLOT_GAP_Y = 10;
const TAU = Math.PI * 2;
const SANS = '-apple-system, BlinkMacSystemFont, system-ui, "Segoe UI", sans-serif';
const MONO = 'ui-monospace, SFMono-Regular, Menlo, monospace';

// Digital pins use the bare numbers printed on a real board.
const PINS = [
  ...DIGITAL_PINS.map((pin) => ({ pin, label: String(pin), kind: 'digital' })),
  ...ANALOG_PINS.map((pin) => ({ pin, label: pinLabel(pin), kind: 'analog' })),
  { pin: null, label: '5V', kind: 'power' },
  { pin: null, label: 'GND', kind: 'ground' },
];

const PIN_X0 = 17.5;
const PIN_STEP = 17.1;
const PIN_Y = 124;

const PIN_COLORS = {
  digital: '#E8F2F4',
  analog: '#8FE8DB',
  power: '#FFB3A8',
  ground: '#B8C6CC',
};

export function slotRect(index) {
  const col = index % 2;
  const row = Math.floor(index / 2);
  return {
    x: SLOT_LEFT + col * (SLOT_W + SLOT_GAP_X),
    y: SLOT_TOP + row * (SLOT_H + SLOT_GAP_Y),
    w: SLOT_W,
    h: SLOT_H,
  };
}

export function slotIndexAt(point) {
  for (let i = 0; i < BOARD_MAX_PARTS; i += 1) {
    const rect = slotRect(i);
    if (point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h) return i;
  }
  return -1;
}

/** Value fraction (0..1) for a sensor from a pointer position inside its slot. */
export function sensorFractionAt(rect, point) {
  const left = rect.x + 62;
  const right = rect.x + rect.w - 10;
  return Math.min(1, Math.max(0, (point.x - left) / (right - left)));
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function fillRound(ctx, x, y, w, h, r, fill, stroke, lineWidth = 1) {
  roundRect(ctx, x, y, w, h, r);
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

function text(ctx, value, x, y, font, color, align = 'left', baseline = 'middle') {
  ctx.font = font;
  ctx.fillStyle = color;
  ctx.textAlign = align;
  ctx.textBaseline = baseline;
  ctx.fillText(value, x, y);
}

function rgba(hex, alpha) {
  const value = parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

function pinX(index) {
  return PIN_X0 + index * PIN_STEP;
}

function pinIndexOf(pin) {
  return PINS.findIndex((entry) => entry.pin === pin);
}

function pinActivity(pin, parts, runtime, readings, builtin) {
  if (pin === 13 && builtin && builtin.level > 0) return builtin.level;
  if (!Number.isInteger(pin)) return 0;
  if (pin >= 14) {
    const lcd = parts.find((part) => part.type === 'lcd' && partPins(part).some((entry) => entry.pin === pin));
    if (lcd) return readings[lcd.id] && readings[lcd.id].backlight ? 0.6 : 0;
    const sensor = parts.find((part) => part.pin === pin && isAnalogSensorPart(part));
    if (!sensor) return 0;
    const reading = readings[sensor.id];
    return reading ? Math.min(1, (reading.value ?? reading.raw ?? 0) / 1023) : 0;
  }
  const mode = runtime.modes[pin];
  if (mode === 1) return Math.min(1, (runtime.outputs[pin] || 0) / 255);
  const button = parts.find((part) => (
    part.type === 'button'
    || part.type === 'switch'
    || (part.type === 'custom' && (part.behavior === 'button' || part.behavior === 'switch'))
  ) && part.pin === pin);
  if (button && runtime.pressed[button.id]) return 0.8;
  const pir = parts.find((part) => part.type === 'pir' && part.pin === pin);
  if (pir && runtime.pressed[pir.id]) return 0.8;
  const buzzer = parts.find((part) => (part.type === 'buzzer' || (part.type === 'custom' && part.behavior === 'buzzer')) && part.pin === pin);
  if (buzzer && readings[buzzer.id] && readings[buzzer.id].active) return 1;
  const relay = parts.find((part) => part.type === 'relay' && part.pin === pin);
  if (relay && readings[relay.id] && readings[relay.id].on) return 0.8;
  return 0;
}

function drawBoard(ctx, model) {
  const { parts, runtime, readings, builtin, t } = model;
  const bx = 8;
  const by = 8;
  const bw = 344;
  const bh = 130;
  const gradient = ctx.createLinearGradient(0, by, 0, by + bh);
  gradient.addColorStop(0, '#157068');
  gradient.addColorStop(1, '#0b4b47');
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
  ctx.shadowBlur = 14;
  ctx.shadowOffsetY = 5;
  fillRound(ctx, bx, by, bw, bh, 13, gradient, 'rgba(255, 255, 255, 0.16)', 1.2);
  ctx.restore();

  // Subtle PCB traces.
  ctx.save();
  ctx.strokeStyle = 'rgba(234, 246, 244, 0.16)';
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const traces = [
    [[112, 52], [100, 52], [100, 86], [128, 86]],
    [[240, 58], [256, 58], [256, 86], [232, 86]],
    [[80, 72], [92, 72], [92, 100], [50, 100]],
    [[284, 68], [274, 68], [274, 102], [312, 102]],
  ];
  for (const points of traces) {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i += 1) ctx.lineTo(points[i][0], points[i][1]);
    ctx.stroke();
  }
  ctx.restore();

  // USB connector on the top edge.
  fillRound(ctx, 146, 8, 68, 20, 5, '#cbd5db', 'rgba(15, 23, 42, 0.35)', 1);
  fillRound(ctx, 164, 14, 32, 7, 3, '#334155', 'rgba(0,0,0,0.3)', 1);

  // Board title.
  text(ctx, 'BENCH MINI', 18, 26, `800 10px ${SANS}`, '#F2FBFA');
  text(ctx, 'CIRCUIT BENCH · 5V', 18, 37, `600 5.6px ${MONO}`, 'rgba(234, 246, 244, 0.62)');

  // Reset button.
  const resetX = 48;
  const resetY = 58;
  ctx.beginPath();
  ctx.arc(resetX, resetY, 10, 0, TAU);
  ctx.fillStyle = '#1f2933';
  ctx.fill();
  ctx.strokeStyle = 'rgba(203, 213, 225, 0.7)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(resetX, resetY, 6, 0, TAU);
  ctx.fillStyle = '#334155';
  ctx.fill();
  text(ctx, 'RESET', resetX, 74, `700 5.2px ${SANS}`, 'rgba(234, 246, 244, 0.6)', 'center');

  // MCU chip.
  for (let i = 0; i < 6; i += 1) {
    const legY = 52 + i * 6.5;
    ctx.fillStyle = '#b8c4ca';
    ctx.fillRect(136, legY, 8, 2);
    ctx.fillRect(216, legY, 8, 2);
  }
  fillRound(ctx, 144, 44, 72, 50, 6, '#1b2228', '#3d4953', 1.2);
  fillRound(ctx, 148, 48, 64, 42, 4, null, 'rgba(255,255,255,0.06)', 1);
  ctx.beginPath();
  ctx.arc(153, 53, 1.8, 0, TAU);
  ctx.fillStyle = '#64748b';
  ctx.fill();
  text(ctx, 'CB-MINI', 180, 64, `800 8px ${SANS}`, '#DCE7EA', 'center');
  text(ctx, '8-BIT MCU', 180, 74, `600 5.4px ${MONO}`, '#8FA6B0', 'center');
  text(ctx, '5V LOGIC', 180, 83, `600 5.4px ${MONO}`, '#6E8792', 'center');

  // Power LED.
  ctx.save();
  ctx.shadowColor = 'rgba(94, 224, 122, 0.9)';
  ctx.shadowBlur = 7;
  ctx.beginPath();
  ctx.arc(300, 30, 3.2, 0, TAU);
  ctx.fillStyle = '#5EE07A';
  ctx.fill();
  ctx.restore();
  text(ctx, 'ON', 309, 30, `700 5.6px ${MONO}`, 'rgba(234, 246, 244, 0.65)');

  // Built-in L LED on D13.
  const lit = Boolean(builtin && builtin.lit);
  const level = builtin ? builtin.level : 0;
  if (level > 0.02) {
    const glow = ctx.createRadialGradient(300, 54, 1, 300, 54, 17);
    glow.addColorStop(0, `rgba(255, 90, 79, ${0.3 + level * 0.5})`);
    glow.addColorStop(1, 'rgba(255, 90, 79, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(300, 54, 17, 0, TAU);
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(300, 54, 4.5, 0, TAU);
  ctx.fillStyle = lit ? '#FF5A4F' : '#4b2224';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.25)';
  ctx.lineWidth = 1;
  ctx.stroke();
  text(ctx, 'L', 310, 54, `800 6.5px ${MONO}`, '#E8F2F4');
  text(ctx, 'D13', 319, 54, `600 5.6px ${MONO}`, 'rgba(234, 246, 244, 0.55)');

  // Pin labels and pads.
  for (let i = 0; i < PINS.length; i += 1) {
    const entry = PINS[i];
    const x = pinX(i);
    const activity = pinActivity(entry.pin, parts, runtime, readings, builtin);
    if (activity > 0.03) {
      const color = entry.kind === 'analog' ? '111, 217, 200' : '255, 200, 87';
      const glow = ctx.createRadialGradient(x, PIN_Y, 1, x, PIN_Y, 15);
      glow.addColorStop(0, `rgba(${color}, ${0.35 + activity * 0.45})`);
      glow.addColorStop(1, `rgba(${color}, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, PIN_Y, 15, 0, TAU);
      ctx.fill();
    }
    text(ctx, entry.label, x, 110, `700 ${entry.label.length > 2 ? 7.4 : 8.8}px ${MONO}`, PIN_COLORS[entry.kind], 'center');
    const padFill = entry.kind === 'power' ? '#f0b7a9' : entry.kind === 'ground' ? '#c3cdd1' : '#E8C46A';
    fillRound(ctx, x - 5.5, PIN_Y - 5.5, 11, 11, 2.5, padFill, 'rgba(8, 19, 25, 0.55)', 1);
    ctx.beginPath();
    ctx.arc(x, PIN_Y, 2.2, 0, TAU);
    ctx.fillStyle = '#0B1A21';
    ctx.fill();
  }
}

function wireDestination(part, terminalIndex, terminalCount, rect) {
  return { x: rect.x + rect.w / 2 + (terminalIndex - (terminalCount - 1) / 2) * 22, y: rect.y + 2 };
}

function wireColor(part, terminal) {
  if (part.type === 'rgb') return terminal === 'r' ? '#FF7A6E' : terminal === 'g' ? '#5EE07A' : '#6AA9FF';
  if (partInputs(part).length) return '#6FD9C8';
  if (part.type === 'servo' || part.type === 'motor' || part.type === 'pixels' || part.type === 'stepper') return '#FFB020';
  return '#E7C36B';
}

function drawWires(ctx, model) {
  const { parts, readings, runtime, builtin } = model;
  ctx.save();
  ctx.lineCap = 'round';
  parts.forEach((part, slotIndex) => {
    const rect = slotRect(slotIndex);
    const terminals = partPins(part);
    terminals.forEach((entry, terminalIndex) => {
      const index = pinIndexOf(entry.pin);
      if (index < 0) return;
      const sx = pinX(index);
      const sy = 136;
      const dest = wireDestination(part, terminalIndex, terminals.length, rect);
      let activity = pinActivity(entry.pin, parts, runtime, readings, builtin);
      const reading = readings[part.id];
      if (part.type === 'rgb') activity = reading ? reading[terminalIndex === 0 ? 'red' : terminalIndex === 1 ? 'green' : 'blue'] : 0;
      if (part.type === 'led' || (part.type === 'custom' && part.behavior === 'lamp')) activity = reading ? reading.brightness : 0;
      if (part.type === 'motor' || (part.type === 'custom' && part.behavior === 'motor')) activity = reading ? reading.speed : 0;
      if (part.type === 'buzzer' || (part.type === 'custom' && part.behavior === 'buzzer')) activity = reading && reading.active ? 1 : 0;
      if (part.type === 'pixels') activity = reading ? reading.count / 8 : 0;
      if (part.type === 'sonar' || part.type === 'dht') activity = 0.4;
      if (part.type === 'servo' || (part.type === 'custom' && part.behavior === 'servo')) activity = reading && reading.attached ? 0.55 : 0;
      if (part.type === 'relay') activity = reading && reading.on ? 1 : 0;
      if (part.type === 'button' || (part.type === 'custom' && part.behavior === 'button')) activity = reading && reading.pressed ? 0.8 : 0;
      if (part.type === 'switch' || (part.type === 'custom' && part.behavior === 'switch')) activity = reading && reading.on ? 0.8 : 0;
      if (part.type === 'pir') activity = reading && reading.motion ? 1 : 0;
      if (part.type === 'seg7') activity = reading && reading.lit ? 0.55 : 0.08;
      if (part.type === 'stepper') activity = reading && reading.attached ? 0.45 : 0;
      const color = wireColor(part, entry.terminal);
      const alpha = 0.36 + Math.min(1, activity) * 0.46;
      ctx.strokeStyle = hexToRgba(color, alpha);
      ctx.lineWidth = 1.7 + Math.min(1, activity) * 0.7;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.bezierCurveTo(sx, sy + 24, dest.x, dest.y - 24, dest.x, dest.y);
      ctx.stroke();
    });
  });
  ctx.restore();
}

function hexToRgba(hex, alpha) {
  return rgba(hex, alpha);
}

function ledInfo(part) {
  return LED_COLORS[part.color] || LED_COLORS.red;
}

function drawGlow(ctx, x, y, radius, hex, strength) {
  if (strength <= 0.01) return;
  const glow = ctx.createRadialGradient(x, y, 1, x, y, radius);
  glow.addColorStop(0, rgba(hex, Math.min(0.85, 0.18 + strength * 0.6)));
  glow.addColorStop(1, rgba(hex, 0));
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, radius, 0, TAU);
  ctx.fill();
}

function drawLedGraphic(ctx, part, reading, gx, gy) {
  const info = ledInfo(part);
  const lit = Boolean(reading && reading.lit);
  const brightness = reading ? reading.brightness : 0;
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.48)';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(gx - 5, gy + 10);
  ctx.lineTo(gx - 6, gy + 20);
  ctx.moveTo(gx + 5, gy + 10);
  ctx.lineTo(gx + 6, gy + 20);
  ctx.stroke();
  drawGlow(ctx, gx, gy - 2, 27, info.hex, brightness);
  ctx.beginPath();
  ctx.arc(gx, gy - 2, 11, 0, TAU);
  ctx.fillStyle = lit ? info.hex : '#15262e';
  ctx.fill();
  ctx.strokeStyle = lit ? 'rgba(255, 255, 255, 0.8)' : 'rgba(220, 231, 234, 0.85)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx - 3.5, gy - 6, 3.2, 0, TAU);
  ctx.fillStyle = lit ? 'rgba(255, 255, 255, 0.42)' : 'rgba(220, 231, 234, 0.14)';
  ctx.fill();
}

function drawRgbGraphic(ctx, reading, gx, gy) {
  const hex = reading && reading.lit ? reading.hex : '#15262e';
  const strength = reading ? Math.max(reading.red, reading.green, reading.blue) : 0;
  if (reading && reading.lit) drawGlow(ctx, gx, gy - 2, 28, hex, strength);
  ctx.lineCap = 'round';
  ctx.lineWidth = 1.8;
  const leads = [
    [gx - 7, '#FF7A6E'],
    [gx, '#5EE07A'],
    [gx + 7, '#6AA9FF'],
  ];
  leads.forEach(([x, color], index) => {
    ctx.strokeStyle = rgba(color, 0.55);
    ctx.beginPath();
    ctx.moveTo(gx + (index - 1) * 4, gy + 10);
    ctx.lineTo(x, gy + 20);
    ctx.stroke();
  });
  ctx.beginPath();
  ctx.arc(gx, gy - 2, 12, 0, TAU);
  ctx.fillStyle = hex;
  ctx.fill();
  ctx.strokeStyle = reading && reading.lit ? 'rgba(255,255,255,0.82)' : 'rgba(220, 231, 234, 0.85)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx - 3.5, gy - 6, 3.4, 0, TAU);
  ctx.fillStyle = reading && reading.lit ? 'rgba(255,255,255,0.4)' : 'rgba(220,231,234,0.14)';
  ctx.fill();
}

function drawButtonGraphic(ctx, reading, gx, gy) {
  const pressed = Boolean(reading && reading.pressed);
  fillRound(ctx, gx - 17, gy - 4, 34, 22, 6, '#1a2c34', 'rgba(220, 231, 234, 0.55)', 1.5);
  ctx.beginPath();
  ctx.arc(gx, gy + 1 + (pressed ? 2.5 : 0), pressed ? 9.5 : 10.5, 0, TAU);
  ctx.fillStyle = pressed ? '#FFB020' : '#5A6E78';
  ctx.fill();
  ctx.strokeStyle = pressed ? '#FFE1A6' : 'rgba(220, 231, 234, 0.5)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  if (pressed) drawGlow(ctx, gx, gy + 2, 23, '#FFB020', 0.7);
  ctx.fillStyle = '#C9D6DB';
  ctx.beginPath();
  ctx.arc(gx - 9, gy + 12, 1.6, 0, TAU);
  ctx.arc(gx + 9, gy + 12, 1.6, 0, TAU);
  ctx.fill();
}

function drawPotGraphic(ctx, part, gx, gy, accent) {
  const position = part.position;
  const angle = -Math.PI * 0.75 + position * Math.PI * 1.5;
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.32)';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i += 1) {
    const a = -Math.PI * 0.75 + (i / 4) * Math.PI * 1.5;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * 18, gy + Math.sin(a) * 18);
    ctx.lineTo(gx + Math.cos(a) * 21, gy + Math.sin(a) * 21);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(gx, gy, 14, 0, TAU);
  ctx.fillStyle = '#15262e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.8)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.strokeStyle = accent;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(gx + Math.cos(angle) * 3, gy + Math.sin(angle) * 3);
  ctx.lineTo(gx + Math.cos(angle) * 11, gy + Math.sin(angle) * 11);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx, gy, 2.2, 0, TAU);
  ctx.fillStyle = accent;
  ctx.fill();
}

function drawLdrGraphic(ctx, part, gx, gy) {
  const light = Math.min(1, Math.max(0, part.light));
  drawGlow(ctx, gx, gy, 26, '#FFD166', light * 0.55);
  ctx.beginPath();
  ctx.arc(gx, gy, 13, 0, TAU);
  ctx.fillStyle = `rgba(255, 209, 102, ${0.06 + light * 0.28})`;
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.85)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.strokeStyle = '#FFD166';
  ctx.lineWidth = 1.6;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(gx - 6, gy - 6);
  for (let i = 0; i < 7; i += 1) {
    ctx.lineTo(gx - 6 + i * 2.2, gy + (i % 2 === 0 ? -2 : 2));
  }
  ctx.lineTo(gx + 7, gy + 6);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 209, 102, 0.9)';
  ctx.lineWidth = 1.3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * TAU + 0.2;
    const inner = 16;
    const outer = inner + 2 + light * 4;
    ctx.globalAlpha = 0.25 + light * 0.75;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * inner, gy + Math.sin(a) * inner);
    ctx.lineTo(gx + Math.cos(a) * outer, gy + Math.sin(a) * outer);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function inputFraction(part) {
  const [input] = partInputs(part);
  return (part[input.key] - input.min) / (input.max - input.min);
}

function fitText(ctx, value, maxWidth) {
  const label = String(value);
  if (ctx.measureText(label).width <= maxWidth) return label;
  let cut = label;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
  return `${cut}…`;
}

function drawTempGraphic(ctx, part, gx, gy) {
  const fraction = Math.min(1, Math.max(0, inputFraction(part)));
  const color = part.celsius > 30 ? '#FF8A5B' : part.celsius > 15 ? '#FFD166' : '#6FD9C8';
  ctx.lineCap = 'round';
  ctx.fillStyle = '#15262e';
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.8)';
  ctx.lineWidth = 1.8;
  fillRound(ctx, gx - 4.5, gy - 18, 9, 25, 4.5, '#15262e', 'rgba(220, 231, 234, 0.8)', 1.8);
  ctx.beginPath();
  ctx.arc(gx, gy + 10, 8, 0, TAU);
  ctx.fillStyle = '#15262e';
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.8)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  const fillTop = gy + 8 - fraction * 24;
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(gx, gy + 8);
  ctx.lineTo(gx, Math.min(gy + 8, fillTop));
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx, gy + 10, 5, 0, TAU);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.45)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 3; i += 1) {
    const ty = gy - 10 + i * 7;
    ctx.beginPath();
    ctx.moveTo(gx + 8, ty);
    ctx.lineTo(gx + 12, ty);
    ctx.stroke();
  }
}

function drawBuzzerGraphic(ctx, reading, gx, gy, time) {
  const active = Boolean(reading && reading.active);
  const strength = reading ? Math.min(1, (reading.freq || 440) / 900) : 0;
  if (active) drawGlow(ctx, gx, gy, 25, '#D7A7FF', 0.35 + strength * 0.3);
  ctx.beginPath();
  ctx.arc(gx, gy, 13, 0, TAU);
  ctx.fillStyle = '#15262e';
  ctx.fill();
  ctx.strokeStyle = active ? '#D7A7FF' : 'rgba(220, 231, 234, 0.8)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx, gy, 3.2, 0, TAU);
  ctx.fillStyle = active ? '#D7A7FF' : '#0c1a20';
  ctx.fill();
  if (active) {
    ctx.strokeStyle = '#D7A7FF';
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i += 1) {
      const pulse = (time * 2.4 + i * 0.5) % 1;
      ctx.globalAlpha = 0.35 + (1 - pulse) * 0.55;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(gx + 4, gy, 16 + pulse * 9, -0.55, 0.55);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function drawServoGraphic(ctx, reading, gx, gy) {
  const attached = Boolean(reading && reading.attached);
  const angle = attached ? reading.angle : 90;
  fillRound(ctx, gx - 12, gy - 4, 30, 22, 4, '#1a2c34', attached ? 'rgba(220, 231, 234, 0.72)' : 'rgba(220, 231, 234, 0.35)', 1.6);
  ctx.fillStyle = 'rgba(220, 231, 234, 0.5)';
  ctx.fillRect(gx - 17, gy + 12, 8, 3);
  ctx.fillRect(gx + 12, gy + 12, 8, 3);
  const hubX = gx + 4;
  const hubY = gy - 2;
  const rad = (angle * Math.PI) / 180;
  const armAngle = Math.PI + rad;
  const armX = hubX + Math.cos(armAngle) * 22;
  const armY = hubY + Math.sin(armAngle) * 22;
  ctx.strokeStyle = attached ? '#FFB020' : 'rgba(220, 231, 234, 0.35)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hubX, hubY);
  ctx.lineTo(armX, armY);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(armX, armY, 2.4, 0, TAU);
  ctx.fillStyle = attached ? '#FFD27A' : 'rgba(220, 231, 234, 0.35)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(hubX, hubY, 5.5, 0, TAU);
  ctx.fillStyle = '#233842';
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.7)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
}

function drawMotorGraphic(ctx, reading, gx, gy, time, reduceMotion) {
  const speed = reading ? reading.speed : 0;
  const active = speed > 0.01;
  if (active) drawGlow(ctx, gx, gy, 24, '#FFB020', 0.25 + speed * 0.35);
  ctx.beginPath();
  ctx.arc(gx, gy, 14, 0, TAU);
  ctx.fillStyle = '#15262e';
  ctx.fill();
  ctx.strokeStyle = active ? '#FFB020' : 'rgba(220, 231, 234, 0.8)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  const rotation = reduceMotion ? 0.35 : time * speed * 9;
  ctx.strokeStyle = active ? '#FFD27A' : 'rgba(220, 231, 234, 0.35)';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    const a = rotation + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * 3, gy + Math.sin(a) * 3);
    ctx.lineTo(gx + Math.cos(a) * 10.5, gy + Math.sin(a) * 11.5);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(gx, gy, 2.8, 0, TAU);
  ctx.fillStyle = active ? '#FFB020' : 'rgba(220, 231, 234, 0.4)';
  ctx.fill();
}

function drawRelayGraphic(ctx, reading, gx, gy) {
  const on = Boolean(reading && reading.on);
  if (on) drawGlow(ctx, gx + 2, gy, 25, '#6AA9FF', 0.4);
  fillRound(ctx, gx - 20, gy - 13, 40, 28, 5, '#173a61', on ? '#6AA9FF' : 'rgba(220,231,234,0.45)', 1.4);
  ctx.beginPath();
  ctx.arc(gx - 12, gy - 6, 3, 0, TAU);
  ctx.fillStyle = on ? '#FF6B5E' : '#4b2224';
  ctx.fill();
  if (on) drawGlow(ctx, gx - 12, gy - 6, 11, '#FF6B5E', 0.8);
  ctx.strokeStyle = on ? '#FFD27A' : 'rgba(220,231,234,0.5)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 3; i += 1) {
    ctx.beginPath();
    ctx.arc(gx - 13 + i * 4, gy + 5, 2.2, 0, Math.PI * 1.5);
    ctx.stroke();
  }
  const x1 = gx + 3;
  const x2 = gx + 16;
  ctx.beginPath();
  ctx.moveTo(x1, gy - 9);
  ctx.lineTo(x1, gy + 8);
  ctx.moveTo(x2, gy - 9);
  ctx.lineTo(x2, gy + 8);
  ctx.stroke();
  ctx.strokeStyle = on ? '#FFD27A' : '#C9D6DB';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(x1, gy - 7);
  ctx.lineTo(x2, on ? gy - 7 : gy - 15);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x1, gy - 7, 2, 0, TAU);
  ctx.arc(x2, gy - 7, 2, 0, TAU);
  ctx.fillStyle = '#E8F2F4';
  ctx.fill();
}

function drawSwitchGraphic(ctx, reading, gx, gy) {
  const on = Boolean(reading && reading.on);
  fillRound(ctx, gx - 18, gy - 8, 36, 24, 5, '#1a2c34', 'rgba(220,231,234,0.55)', 1.5);
  fillRound(ctx, gx - 13, gy + 5, 26, 4, 2, '#0c1a20', null);
  const knobX = gx + (on ? 8 : -8);
  if (on) drawGlow(ctx, knobX, gy + 2, 17, '#FFB020', 0.5);
  fillRound(ctx, knobX - 6.5, gy - 6, 13, 19, 3.5, on ? '#FFB020' : '#5A6E78', on ? '#FFE1A6' : 'rgba(220,231,234,0.5)', 1.4);
}

function drawPirGraphic(ctx, reading, gx, gy) {
  const motion = Boolean(reading && reading.motion);
  if (motion) drawGlow(ctx, gx, gy, 26, '#FFB020', 0.5);
  fillRound(ctx, gx - 16, gy - 12, 32, 27, 8, '#e8eef0', motion ? '#FFB020' : 'rgba(220,231,234,0.6)', 1.4);
  ctx.strokeStyle = 'rgba(90,110,120,0.55)';
  ctx.lineWidth = 1;
  for (let i = -1; i <= 1; i += 1) {
    ctx.beginPath();
    ctx.moveTo(gx - 8 + i * 4, gy - 8);
    ctx.lineTo(gx - 8 + i * 4, gy - 2);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(gx, gy + 5, 6, 0, TAU);
  ctx.fillStyle = '#22343c';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(gx, gy + 5, 2, 0, TAU);
  ctx.fillStyle = motion ? '#FFD27A' : '#6b7f88';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(gx + 11, gy - 8, 2, 0, TAU);
  ctx.fillStyle = '#FF6B5E';
  ctx.fill();
  if (motion) {
    ctx.strokeStyle = '#FFD27A';
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i += 1) {
      ctx.globalAlpha = 0.85 - i * 0.3;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(gx + 12, gy + 3, 8 + i * 4.5, -0.6, 0.6);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function drawSoilGraphic(ctx, part, gx, gy) {
  const fraction = Math.min(1, Math.max(0, part.moisture));
  drawGlow(ctx, gx, gy + 3, 24, '#6FD9C8', 0.15 + fraction * 0.35);
  fillRound(ctx, gx - 15, gy - 18, 30, 15, 3, '#1d4f7a', 'rgba(220,231,234,0.45)', 1.2);
  fillRound(ctx, gx - 11, gy - 13, 22, 5, 2.5, 'rgba(220,231,234,0.16)', null);
  fillRound(ctx, gx - 11, gy - 13, Math.max(3, 22 * fraction), 5, 2.5, '#6FD9C8', null);
  ctx.strokeStyle = '#c3cdd1';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(gx - 7, gy - 3);
  ctx.lineTo(gx - 7, gy + 17);
  ctx.moveTo(gx + 7, gy - 3);
  ctx.lineTo(gx + 7, gy + 17);
  ctx.stroke();
}

function drawGasGraphic(ctx, part, gx, gy) {
  const fraction = Math.min(1, Math.max(0, part.gas));
  const color = fraction > 0.5 ? '#FF8A5B' : '#6FD9C8';
  drawGlow(ctx, gx, gy, 25, color, 0.15 + fraction * 0.45);
  fillRound(ctx, gx - 16, gy - 16, 32, 34, 6, '#1c3a46', fraction > 0.5 ? '#FF8A5B' : 'rgba(220,231,234,0.45)', 1.3);
  ctx.save();
  ctx.beginPath();
  ctx.arc(gx - 2, gy, 11, 0, TAU);
  ctx.clip();
  ctx.fillStyle = '#0e222b';
  ctx.fillRect(gx - 14, gy - 12, 24, 24);
  ctx.strokeStyle = rgba(color, 0.55);
  ctx.lineWidth = 0.9;
  for (let i = -8; i <= 8; i += 4) {
    ctx.beginPath();
    ctx.moveTo(gx - 2 + i, gy - 11);
    ctx.lineTo(gx - 2 + i, gy + 11);
    ctx.moveTo(gx - 13, gy + i);
    ctx.lineTo(gx + 9, gy + i);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(gx - 2, gy, 11, 0, TAU);
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.3;
  ctx.stroke();
  ctx.fillStyle = '#c3cdd1';
  for (let i = 0; i < 3; i += 1) ctx.fillRect(gx + 4, gy - 8 + i * 7, 4, 2);
}

function drawFlameGraphic(ctx, part, gx, gy) {
  const fraction = Math.min(1, Math.max(0, part.flame));
  if (fraction > 0.05) drawGlow(ctx, gx, gy - 4, 27, '#FF8A5B', 0.2 + fraction * 0.55);
  fillRound(ctx, gx - 13, gy + 11, 26, 9, 3, '#1a2c34', 'rgba(220,231,234,0.45)', 1.2);
  ctx.beginPath();
  ctx.moveTo(gx, gy - 20);
  ctx.bezierCurveTo(gx + 10, gy - 8, gx + 13, gy + 2, gx + 5, gy + 8);
  ctx.bezierCurveTo(gx - 6, gy + 12, gx - 14, gy + 2, gx - 8, gy - 8);
  ctx.bezierCurveTo(gx - 4, gy - 12, gx - 2, gy - 16, gx, gy - 20);
  ctx.closePath();
  ctx.fillStyle = fraction > 0.05 ? rgba('#FF8A5B', 0.25 + fraction * 0.65) : 'rgba(220,231,234,0.12)';
  ctx.fill();
  ctx.strokeStyle = fraction > 0.05 ? '#FFD27A' : 'rgba(220,231,234,0.55)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  if (fraction > 0.05) {
    ctx.beginPath();
    ctx.moveTo(gx, gy - 6);
    ctx.bezierCurveTo(gx + 5, gy, gx + 4, gy + 6, gx, gy + 7);
    ctx.bezierCurveTo(gx - 5, gy + 5, gx - 4, gy, gx, gy - 6);
    ctx.fillStyle = 'rgba(255,230,150,0.8)';
    ctx.fill();
  }
  ctx.beginPath();
  ctx.arc(gx, gy + 15, 2.2, 0, TAU);
  ctx.fillStyle = fraction > 0.2 ? '#FFD27A' : '#26333b';
  ctx.fill();
}

function drawForceGraphic(ctx, part, gx, gy) {
  const fraction = Math.min(1, Math.max(0, part.force));
  drawGlow(ctx, gx, gy, 24, '#FFB020', 0.15 + fraction * 0.45);
  ctx.beginPath();
  ctx.arc(gx, gy, 15, 0, TAU);
  ctx.fillStyle = '#1a2c34';
  ctx.fill();
  ctx.strokeStyle = 'rgba(220,231,234,0.6)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  const radius = 4 + fraction * 8;
  ctx.beginPath();
  ctx.arc(gx, gy, radius, 0, TAU);
  ctx.fillStyle = fraction > 0.05 ? rgba('#FFB020', 0.35 + fraction * 0.55) : '#32444d';
  ctx.fill();
  ctx.strokeStyle = '#FFD27A';
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(220,231,234,0.45)';
  ctx.lineWidth = 1.1;
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * 18, gy + Math.sin(a) * 18);
    ctx.lineTo(gx + Math.cos(a) * 21, gy + Math.sin(a) * 21);
    ctx.stroke();
  }
}

function drawSeg7Graphic(ctx, reading, gx, gy) {
  fillRound(ctx, gx - 19, gy - 19, 38, 40, 4, '#140d10', 'rgba(220,231,234,0.3)', 1);
  const value = reading ? reading.value : null;
  const on = (bit) => value !== null && value !== undefined && (value & bit) !== 0;
  if (value) drawGlow(ctx, gx, gy - 2, 25, '#FF6B5E', 0.3);
  const x0 = gx - 10;
  const x1 = gx + 10;
  const yT = gy - 12;
  const yM = gy + 1;
  const yB = gy + 14;
  const seg = (ax, ay, bx, by, lit) => {
    ctx.strokeStyle = lit ? '#FF6B5E' : 'rgba(255,107,94,0.14)';
    ctx.lineWidth = 3;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.lineTo(bx, by);
    ctx.stroke();
  };
  seg(x0 + 2, yT, x1 - 2, yT, on(1));
  seg(x1, yT + 2, x1, yM - 2, on(2));
  seg(x1, yM + 2, x1, yB - 2, on(4));
  seg(x0 + 2, yB, x1 - 2, yB, on(8));
  seg(x0, yM + 2, x0, yB - 2, on(16));
  seg(x0, yT + 2, x0, yM - 2, on(32));
  seg(x0 + 2, yM, x1 - 2, yM, on(64));
}

function drawStepperGraphic(ctx, reading, gx, gy) {
  const attached = Boolean(reading && reading.attached);
  const angle = attached ? reading.angle : 0;
  if (attached) drawGlow(ctx, gx, gy, 25, '#FFB020', 0.25);
  ctx.beginPath();
  ctx.arc(gx, gy, 15, 0, TAU);
  ctx.fillStyle = '#15262e';
  ctx.fill();
  ctx.strokeStyle = attached ? '#FFB020' : 'rgba(220,231,234,0.8)';
  ctx.lineWidth = 1.8;
  ctx.stroke();
  for (let i = 0; i < 4; i += 1) {
    const a = (i * Math.PI) / 2 + Math.PI / 4;
    ctx.beginPath();
    ctx.arc(gx + Math.cos(a) * 12, gy + Math.sin(a) * 12, 2, 0, TAU);
    ctx.fillStyle = attached ? 'rgba(255,210,122,0.8)' : 'rgba(220,231,234,0.3)';
    ctx.fill();
  }
  const rad = (angle * Math.PI) / 180;
  ctx.strokeStyle = attached ? '#FFD27A' : 'rgba(220,231,234,0.35)';
  ctx.lineWidth = 2.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < 4; i += 1) {
    const a = rad + (i * Math.PI) / 2;
    ctx.beginPath();
    ctx.moveTo(gx + Math.cos(a) * 3, gy + Math.sin(a) * 3);
    ctx.lineTo(gx + Math.cos(a) * 9.5, gy + Math.sin(a) * 9.5);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(gx, gy, 3, 0, TAU);
  ctx.fillStyle = attached ? '#FFB020' : 'rgba(220,231,234,0.4)';
  ctx.fill();
}

function drawAnalogGaugeGraphic(ctx, part, gx, gy) {
  const fraction = Math.min(1, Math.max(0, part.value));
  drawGlow(ctx, gx, gy, 24, '#6FD9C8', 0.12 + fraction * 0.35);
  const start = Math.PI * 0.8;
  const angle = start + fraction * Math.PI * 1.4;
  ctx.strokeStyle = 'rgba(220,231,234,0.25)';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(gx, gy + 2, 15, start, Math.PI * 2.2);
  ctx.stroke();
  ctx.strokeStyle = '#6FD9C8';
  ctx.beginPath();
  ctx.arc(gx, gy + 2, 15, start, angle);
  ctx.stroke();
  ctx.strokeStyle = '#D8FFF7';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(gx, gy + 2);
  ctx.lineTo(gx + Math.cos(angle) * 12, gy + 2 + Math.sin(angle) * 12);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(gx, gy + 2, 2.4, 0, TAU);
  ctx.fillStyle = '#6FD9C8';
  ctx.fill();
}

function drawCustomGraphic(ctx, part, reading, gx, gy, time, reduceMotion) {
  if (part.behavior === 'button') drawButtonGraphic(ctx, reading, gx, gy);
  else if (part.behavior === 'switch') drawSwitchGraphic(ctx, reading, gx, gy);
  else if (part.behavior === 'analog') drawAnalogGaugeGraphic(ctx, part, gx, gy);
  else if (part.behavior === 'lamp') drawLedGraphic(ctx, { color: part.color }, reading, gx, gy);
  else if (part.behavior === 'relay') drawRelayGraphic(ctx, reading, gx, gy);
  else if (part.behavior === 'motor') drawMotorGraphic(ctx, reading, gx, gy, time, reduceMotion);
  else if (part.behavior === 'buzzer') drawBuzzerGraphic(ctx, reading, gx, gy, time);
  else if (part.behavior === 'servo') drawServoGraphic(ctx, reading, gx, gy);
}

function drawSonarGraphic(ctx, gx, gy) {
  fillRound(ctx, gx - 23, gy - 12, 46, 24, 4, '#1d4f7a', 'rgba(220, 231, 234, 0.5)', 1.2);
  for (const x of [gx - 12, gx + 12]) {
    ctx.beginPath();
    ctx.arc(x, gy, 8.5, 0, TAU);
    ctx.fillStyle = '#c3cdd1';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(x, gy, 5.5, 0, TAU);
    ctx.fillStyle = '#26333b';
    ctx.fill();
  }
}

function drawDhtGraphic(ctx, gx, gy) {
  fillRound(ctx, gx - 13, gy - 19, 26, 36, 4, '#e8eef0', 'rgba(220, 231, 234, 0.6)', 1.2);
  ctx.fillStyle = '#7c919b';
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 3; col += 1) ctx.fillRect(gx - 9 + col * 6.5, gy - 14 + row * 5.6, 5, 2.6);
  }
}

function drawPixelsGraphic(ctx, reading, rect) {
  const step = (rect.w - 28) / 7;
  reading.colors.forEach((color, index) => {
    const x = rect.x + 14 + index * step;
    const y = rect.y + 56;
    const lit = color !== '#000000';
    if (lit) drawGlow(ctx, x, y, 14, color, 0.8);
    fillRound(ctx, x - 7, y - 7, 14, 14, 3, '#e8eef0', null);
    ctx.beginPath();
    ctx.arc(x, y, 5, 0, TAU);
    ctx.fillStyle = lit ? color : '#31424b';
    ctx.fill();
  });
}

function drawLcdGraphic(ctx, reading, rect) {
  const x = rect.x + 7;
  const w = rect.w - 14;
  fillRound(ctx, x, rect.y + 23, w, 46, 5, reading.backlight ? '#2f6fd0' : '#1a2f4d', 'rgba(220, 231, 234, 0.4)', 1.2);
  const cell = (w - 8) / 16;
  reading.lines.forEach((line, row) => {
    for (let col = 0; col < 16; col += 1) {
      const cx = x + 4 + col * cell;
      const cy = rect.y + 27 + row * 19.5;
      ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
      ctx.fillRect(cx + 0.4, cy, cell - 0.8, 18);
      text(ctx, line[col], cx + cell / 2, cy + 9.5, `700 13px ${MONO}`, reading.backlight ? '#FFFFFF' : 'rgba(220, 231, 234, 0.35)', 'center');
    }
  });
}

const SEG7_DIGITS = {
  0x3f: '0', 0x06: '1', 0x5b: '2', 0x4f: '3', 0x66: '4',
  0x6d: '5', 0x7d: '6', 0x07: '7', 0x7f: '8', 0x6f: '9',
};

function seg7Text(value) {
  if (value === null || value === undefined || value === 0) return '—';
  if (Object.hasOwn(SEG7_DIGITS, value)) return SEG7_DIGITS[value];
  return `0x${value.toString(16).toUpperCase().padStart(2, '0')}`;
}

function partLines(part, reading, t) {
  if (part.type === 'led') {
    const resistor = Number(part.resistor) > 0 ? formatSI(part.resistor, 'Ω') : t('board.noResistor');
    const live = reading && reading.lit ? `${formatSI(reading.current, 'A')} · ${Math.round(reading.brightness * 100)}%` : t('off');
    return [`${pinLabel(part.pin)} · ${resistor}`, live];
  }
  if (part.type === 'rgb') {
    const live = reading && reading.lit ? reading.hex.toUpperCase() : t('off');
    return [`R ${pinLabel(part.pins.r)} · G ${pinLabel(part.pins.g)} · B ${pinLabel(part.pins.b)}`, live];
  }
  if (part.type === 'button') {
    return [pinLabel(part.pin), reading && reading.pressed ? t('board.row.pressed') : t('board.row.released')];
  }
  if (part.type === 'switch') {
    return [pinLabel(part.pin), reading && reading.on ? t('on') : t('off')];
  }
  if (part.type === 'pir') {
    return [pinLabel(part.pin), reading && reading.motion ? t('board.row.motionDetected') : t('board.row.clear')];
  }
  if (part.type === 'relay') {
    return [pinLabel(part.pin), reading && reading.on ? t('on') : t('off')];
  }
  if (part.type === 'pot') {
    return [pinLabel(part.pin), `${Math.round(part.position * 100)}% · ${reading ? reading.value : 0}`];
  }
  if (part.type === 'ldr') {
    return [pinLabel(part.pin), `${Math.round(part.light * 100)}% · ${reading ? reading.value : 0}`];
  }
  if (['soil', 'gas', 'flame', 'force'].includes(part.type)) {
    const [input] = partInputs(part);
    return [pinLabel(part.pin), `${Math.round(part[input.key] * 100)}% · ${reading ? reading.value : 0}`];
  }
  if (part.type === 'seg7') {
    return [partPins(part).map((entry) => pinLabel(entry.pin)).join('·'), seg7Text(reading ? reading.value : null)];
  }
  if (part.type === 'stepper') {
    return [partPins(part).map((entry) => pinLabel(entry.pin)).join('·'), reading && reading.attached ? `${Math.round(reading.angle)}°` : t('off')];
  }
  if (part.type === 'sonar') return [`T ${pinLabel(part.pins.trig)} · E ${pinLabel(part.pins.echo)}`, `${part.distance} cm`];
  if (part.type === 'dht') return [pinLabel(part.pin), `${part.celsius.toFixed(1)} °C · ${part.humidity}%`];
  if (part.type === 'lcd') return ['A4 · A5 · 0x27', ''];
  if (part.type === 'temp') {
    return [pinLabel(part.pin), `${Math.round(part.celsius)} °C · ${reading ? reading.raw : 0}`];
  }
  if (part.type === 'buzzer') {
    return [pinLabel(part.pin), reading && reading.active ? `${Math.round(reading.freq)} Hz` : t('board.row.silent')];
  }
  if (part.type === 'servo') {
    return [pinLabel(part.pin), reading && reading.attached ? `${Math.round(reading.angle)}°` : t('board.row.notAttached')];
  }
  if (part.type === 'motor') {
    return [pinLabel(part.pin), reading && reading.speed > 0.01 ? `${Math.round(reading.speed * 100)}%` : t('off')];
  }
  if (part.type === 'custom') {
    const pin = pinLabel(part.pin);
    if (part.behavior === 'button') return [pin, reading && reading.pressed ? t('board.row.pressed') : t('board.row.released')];
    if (part.behavior === 'switch') return [pin, reading && reading.on ? t('on') : t('off')];
    if (part.behavior === 'analog') return [pin, `${Math.round(part.value * 100)}% · ${reading ? reading.value : 0}`];
    if (part.behavior === 'lamp') return [pin, reading && reading.lit ? `${Math.round(reading.brightness * 100)}%` : t('off')];
    if (part.behavior === 'relay') return [pin, reading && reading.on ? t('on') : t('off')];
    if (part.behavior === 'motor') return [pin, reading && reading.speed > 0.01 ? `${Math.round(reading.speed * 100)}%` : t('off')];
    if (part.behavior === 'buzzer') return [pin, reading && reading.active ? `${Math.round(reading.freq)} Hz` : t('board.row.silent')];
    if (part.behavior === 'servo') return [pin, reading && reading.attached ? `${Math.round(reading.angle)}°` : t('board.row.notAttached')];
  }
  return [pinLabel(part.pin), ''];
}

function drawPartSlot(ctx, model, part, index) {
  const { readings, selectedPartId, time, reduceMotion, t } = model;
  const rect = slotRect(index);
  const selected = part.id === selectedPartId;
  const reading = readings[part.id];
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.28)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 3;
  fillRound(ctx, rect.x, rect.y, rect.w, rect.h, 12, selected ? 'rgba(31, 38, 36, 0.92)' : 'rgba(10, 22, 29, 0.88)', selected ? '#FFB020' : 'rgba(220, 231, 234, 0.14)', selected ? 1.7 : 1.1);
  ctx.restore();

  // The LCD and the light strip use the whole card, with their name and pins on one line.
  if (part.type === 'lcd' || part.type === 'pixels') {
    text(ctx, t(`board.part.${part.type}`), rect.x + 10, rect.y + 13, `700 10px ${SANS}`, selected ? '#FFE2AC' : '#F2F7F8');
    text(ctx, partLines(part, reading, t)[0], rect.x + rect.w - 10, rect.y + 13, `600 8.2px ${MONO}`, '#9DB4BD', 'right');
    if (reading) (part.type === 'lcd' ? drawLcdGraphic : drawPixelsGraphic)(ctx, reading, rect);
    return;
  }

  const gx = rect.x + 34;
  const gy = rect.y + 38;
  if (part.type === 'led') drawLedGraphic(ctx, part, reading, gx, gy);
  else if (part.type === 'rgb') drawRgbGraphic(ctx, reading, gx, gy);
  else if (part.type === 'button') drawButtonGraphic(ctx, reading, gx, gy);
  else if (part.type === 'switch') drawSwitchGraphic(ctx, reading, gx, gy);
  else if (part.type === 'pir') drawPirGraphic(ctx, reading, gx, gy);
  else if (part.type === 'relay') drawRelayGraphic(ctx, reading, gx, gy);
  else if (part.type === 'soil') drawSoilGraphic(ctx, part, gx, gy);
  else if (part.type === 'gas') drawGasGraphic(ctx, part, gx, gy);
  else if (part.type === 'flame') drawFlameGraphic(ctx, part, gx, gy);
  else if (part.type === 'force') drawForceGraphic(ctx, part, gx, gy);
  else if (part.type === 'seg7') drawSeg7Graphic(ctx, reading, gx, gy);
  else if (part.type === 'stepper') drawStepperGraphic(ctx, reading, gx, gy);
  else if (part.type === 'pot') drawPotGraphic(ctx, part, gx, gy, '#6FD9C8');
  else if (part.type === 'ldr') drawLdrGraphic(ctx, part, gx, gy);
  else if (part.type === 'temp') drawTempGraphic(ctx, part, gx, gy);
  else if (part.type === 'sonar') drawSonarGraphic(ctx, gx, gy - 4);
  else if (part.type === 'dht') drawDhtGraphic(ctx, gx, gy);
  else if (part.type === 'buzzer') drawBuzzerGraphic(ctx, reading, gx, gy, time);
  else if (part.type === 'servo') drawServoGraphic(ctx, reading, gx, gy);
  else if (part.type === 'motor') drawMotorGraphic(ctx, reading, gx, gy, time, reduceMotion);
  else if (part.type === 'custom') drawCustomGraphic(ctx, part, reading, gx, gy, time, reduceMotion);

  const [line1, line2] = partLines(part, reading, t);
  const inputs = partInputs(part);
  const title = part.type === 'custom' ? part.name : t(`board.part.${part.type}`);
  ctx.font = `700 10px ${SANS}`;
  text(ctx, fitText(ctx, title, rect.w - 72), rect.x + 62, rect.y + 20, `700 10px ${SANS}`, selected ? '#FFE2AC' : '#F2F7F8');
  text(ctx, line1, rect.x + 62, rect.y + 37, `600 8.2px ${MONO}`, '#9DB4BD');
  const active = Boolean(reading && (
    reading.lit || reading.pressed || reading.on || reading.motion || reading.active
    || (reading.attached && part.type !== 'stepper')
    || reading.speed > 0.01
    || inputs.length
  ));
  text(ctx, line2, rect.x + 62, rect.y + 53, `700 8.4px ${MONO}`, active ? '#FFD27A' : '#C9D8DD');

  if (inputs.length) {
    const fraction = inputFraction(part);
    const barX = rect.x + 62;
    const barY = rect.y + 64;
    const barW = rect.w - 72;
    fillRound(ctx, barX, barY, barW, 4, 2, 'rgba(220, 231, 234, 0.16)', null);
    fillRound(ctx, barX, barY, Math.max(4, barW * Math.min(1, Math.max(0, fraction))), 4, 2, '#6FD9C8', null);
    ctx.beginPath();
    ctx.arc(barX + barW * Math.min(1, Math.max(0, fraction)), barY + 2, 4.2, 0, TAU);
    ctx.fillStyle = '#D8FFF7';
    ctx.fill();
  }
}

function drawEmptySlot(ctx, index, t) {
  const rect = slotRect(index);
  ctx.save();
  roundRect(ctx, rect.x, rect.y, rect.w, rect.h, 12);
  ctx.fillStyle = 'rgba(10, 22, 29, 0.32)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.16)';
  ctx.lineWidth = 1.2;
  ctx.setLineDash([4, 4]);
  ctx.stroke();
  ctx.restore();
  const cx = rect.x + rect.w / 2;
  const cy = rect.y + rect.h / 2;
  ctx.strokeStyle = 'rgba(220, 231, 234, 0.35)';
  ctx.lineWidth = 1.6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 36, cy);
  ctx.lineTo(cx - 28, cy);
  ctx.moveTo(cx - 32, cy - 4);
  ctx.lineTo(cx - 32, cy + 4);
  ctx.stroke();
  text(ctx, t('board.emptySlot'), cx + 2, cy, `600 9px ${SANS}`, 'rgba(220, 231, 234, 0.38)', 'center');
}

/**
 * Draws one workbench frame. `model` contains:
 *   parts, readings, runtime, selectedPartId, time, reduceMotion, t
 */
export function renderBoardWorkbench(canvas, model) {
  if (!canvas) return;
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const cssWidth = canvas.clientWidth || 328;
  const cssHeight = canvas.clientHeight || Math.round((cssWidth * BOARD_VIEW_H) / BOARD_VIEW_W);
  const pixelWidth = Math.round(cssWidth * dpr);
  const pixelHeight = Math.round(cssHeight * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const scaleX = pixelWidth / BOARD_VIEW_W;
  const scaleY = pixelHeight / BOARD_VIEW_H;
  ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
  ctx.clearRect(0, 0, BOARD_VIEW_W, BOARD_VIEW_H);

  // Faint workbench dotted grid.
  ctx.fillStyle = 'rgba(173, 207, 214, 0.08)';
  for (let y = 16; y < BOARD_VIEW_H; y += 24) {
    for (let x = 16; x < BOARD_VIEW_W; x += 24) {
      ctx.beginPath();
      ctx.arc(x, y, 1, 0, TAU);
      ctx.fill();
    }
  }

  drawBoard(ctx, model);
  drawWires(ctx, model);

  for (let i = 0; i < BOARD_MAX_PARTS; i += 1) {
    if (i < model.parts.length) drawPartSlot(ctx, model, model.parts[i], i);
    else drawEmptySlot(ctx, i, model.t);
  }
}
