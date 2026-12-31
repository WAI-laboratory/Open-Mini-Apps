import {
  BATTERY_RINT,
  LED_COLORS,
  LED_RD,
  NODE_COUNT,
  adjacent,
  cloneComponents,
  componentOnEdge,
  defaultComponent,
  edgeKey,
  formatEditable,
  formatSI,
  nextId,
  nodeIndex,
  parseValue,
  sanitizeCircuit,
  solveCircuit,
} from '../../apps/circuit-bench/src/circuit.js';
import { PRESETS, PRESET_IDS, circuitFromPreset, getPreset } from '../../apps/circuit-bench/src/presets.js';
import { STRINGS } from '../../apps/circuit-bench/src/strings.js';

const N = (col: number, row: number) => nodeIndex(col, row);
const close = (actual: number, expected: number, digits = 6) => expect(actual).toBeCloseTo(expected, digits);

function makeBattery(a: number, b: number, value = 5) {
  return { id: 'B1', type: 'battery', a, b, value };
}

function makeWire(id: string, a: number, b: number) {
  return { id, type: 'wire', a, b };
}

/** Sum of currents leaving every node must be zero (KCL), including wire flows. */
function expectKcl(result: any) {
  const leaving = new Array(NODE_COUNT).fill(0);
  for (const reading of Object.values(result.components) as any[]) {
    leaving[reading.a] += reading.current;
    leaving[reading.b] -= reading.current;
  }
  for (const value of leaving) expect(Math.abs(value)).toBeLessThan(1e-9);
}

describe('Circuit Bench grid and values', () => {
  test('grid nodes are 9 by 9 and adjacency is orthogonal only', () => {
    expect(NODE_COUNT).toBe(81);
    expect(adjacent(N(0, 0), N(1, 0))).toBe(true);
    expect(adjacent(N(0, 0), N(0, 1))).toBe(true);
    expect(adjacent(N(0, 0), N(1, 1))).toBe(false);
    expect(adjacent(N(0, 0), N(2, 0))).toBe(false);
    expect(adjacent(-1, 0)).toBe(false);
    expect(adjacent(80, 81)).toBe(false);
    expect(edgeKey(N(1, 1), N(1, 0))).toBe(edgeKey(N(1, 0), N(1, 1)));
  });

  test('parses SI values and units', () => {
    expect(parseValue('4.7k')).toBe(4700);
    expect(parseValue('4.7kΩ')).toBe(4700);
    expect(parseValue('1 M')).toBe(1e6);
    expect(parseValue('1kohm')).toBe(1000);
    expect(parseValue('330', 'resistor')).toBe(330);
    expect(parseValue('1e3')).toBe(1000);
    expect(parseValue('2.2u')).toBeCloseTo(2.2e-6, 12);
    expect(parseValue('10m')).toBeCloseTo(0.01, 12);
    expect(parseValue('10M')).toBe(1e7);
    expect(parseValue('9V', 'battery')).toBe(9);
    expect(parseValue('1.5 v', 'battery')).toBe(1.5);
    expect(parseValue('5volts', 'battery')).toBe(5);
    expect(parseValue('abc')).toBeNaN();
    expect(parseValue('')).toBeNaN();
    expect(parseValue('1kΩx')).toBeNaN();
    expect(parseValue('-5')).toBeNaN();
  });

  test('enforces part ranges', () => {
    expect(parseValue('0.05', 'resistor')).toBeNaN();
    expect(parseValue('20M', 'resistor')).toBeNaN();
    expect(parseValue('10M', 'resistor')).toBe(1e7);
    expect(parseValue('0.2V', 'battery')).toBeNaN();
    expect(parseValue('25V', 'battery')).toBeNaN();
    expect(parseValue('24V', 'battery')).toBe(24);
  });

  test('formats readings and editable values', () => {
    expect(formatSI(0.0091427, 'A')).toBe('9.14 mA');
    expect(formatSI(4700, 'Ω')).toBe('4.7 kΩ');
    expect(formatSI(0, 'V')).toBe('0 V');
    expect(formatSI(-2.877, 'V')).toBe('-2.88 V');
    expect(formatSI(1.5, 'V')).toBe('1.5 V');
    expect(formatSI(Number.NaN, 'V')).toBe('—');
    expect(formatEditable(4700)).toBe('4.7k');
    expect(formatEditable(1000)).toBe('1k');
    expect(formatEditable(330)).toBe('330');
    expect(formatEditable(0.5)).toBe('0.5');
  });
});

describe('Circuit Bench presets', () => {
  test('every preset uses neighboring dots, unique edges and valid parts', () => {
    expect(PRESET_IDS).toEqual(['led', 'series', 'parallel', 'divider', 'two-led', 'bridge', 'blank']);
    for (const preset of PRESETS) {
      const edges = new Set<string>();
      const ids = new Set<string>();
      for (const part of preset.components) {
        expect(adjacent(part.a, part.b)).toBe(true);
        const key = edgeKey(part.a, part.b);
        expect(edges.has(key)).toBe(false);
        edges.add(key);
        expect(ids.has(part.id)).toBe(false);
        ids.add(part.id);
        if (part.type === 'battery') expect(part.value).toBeGreaterThanOrEqual(0.5);
        if (part.type === 'resistor') expect(part.value).toBeGreaterThan(0);
        if (part.type === 'led') expect(Object.prototype.hasOwnProperty.call(LED_COLORS, part.color)).toBe(true);
      }
      if (preset.id === 'blank') expect(preset.components).toHaveLength(0);
      else expect(preset.components.some((part) => part.type === 'battery')).toBe(true);
    }
  });

  test('preset clones are independent', () => {
    const first = circuitFromPreset('led') as any;
    const second = circuitFromPreset('led') as any;
    first.components[0].value = 12;
    expect(second.components[0].value).toBe(5);
    expect(getPreset('nope')).toBeNull();
    expect(circuitFromPreset('nope')).toBeNull();
  });

  test('English and Korean copy stay in step with presets and part names', () => {
    expect(Object.keys(STRINGS.ko).sort()).toEqual(Object.keys(STRINGS.en).sort());
    for (const table of [STRINGS.en, STRINGS.ko]) {
      for (const value of Object.values(table)) expect(typeof value === 'string' && value.length > 0).toBe(true);
      for (const preset of PRESETS) {
        for (const key of [preset.nameKey, preset.chipKey, preset.descKey]) expect(table[key]).toBeTruthy();
      }
      for (const type of ['probe', 'wire', 'battery', 'resistor', 'led', 'switch']) expect(table[`tool.${type}`]).toBeTruthy();
      for (const type of ['battery', 'resistor', 'led', 'switch', 'wire']) expect(table[`part.${type}`]).toBeTruthy();
      for (const color of Object.keys(LED_COLORS)) expect(table[`ledColor.${color}`]).toBeTruthy();
    }
  });

  test('helpers assign ids, default values and find parts on edges', () => {
    const parts: any[] = [];
    const id = nextId('resistor', parts);
    expect(id).toBe('R1');
    const resistor = defaultComponent('resistor', N(0, 0), N(1, 0), id);
    expect(resistor).toEqual({ id: 'R1', type: 'resistor', a: N(0, 0), b: N(1, 0), value: 330 });
    parts.push(resistor);
    expect(nextId('resistor', parts)).toBe('R2');
    expect(componentOnEdge(parts, N(1, 0), N(0, 0))).toBe(resistor);
    expect(componentOnEdge(parts, N(0, 0), N(0, 1))).toBeNull();
    const copy = cloneComponents(parts);
    copy[0].value = 1000;
    expect(parts[0].value).toBe(330);
    expect(defaultComponent('battery', 0, 1, 'B1')).toMatchObject({ value: 5 });
    expect(defaultComponent('led', 0, 1, 'D1')).toMatchObject({ color: 'red' });
    expect(defaultComponent('switch', 0, 1, 'S1')).toMatchObject({ closed: true });
    expect(defaultComponent('wire', 0, 1, 'W1')).not.toHaveProperty('value');
  });
});

describe('Circuit Bench solver', () => {
  test('LED loop matches Ohm law and the LED model', () => {
    const circuit = circuitFromPreset('led') as any;
    const result = solveCircuit(circuit);
    expect(result.ok).toBe(true);
    expect(result.status).toBe('flowing');
    expect(result.warnings).toEqual([]);
    const expectedCurrent = (5 - LED_COLORS.red.vf) / (330 + LED_RD + BATTERY_RINT);
    const battery = result.components.B1;
    const resistor = result.components.R1;
    const led = result.components.D1;
    close(Math.abs(battery.outputCurrent), expectedCurrent, 9);
    close(Math.abs(resistor.current), expectedCurrent, 9);
    close(Math.abs(led.current), expectedCurrent, 9);
    close(resistor.voltage, expectedCurrent * 330, 8);
    close(led.voltage, LED_COLORS.red.vf + expectedCurrent * LED_RD, 8);
    close(battery.terminalVoltage, 5 - expectedCurrent * BATTERY_RINT, 9);
    expect(led.lit).toBe(true);
    expect(led.on).toBe(true);
    close(led.brightness, expectedCurrent / 0.02, 6);
    close(result.totals.sourcePower, result.totals.loadPower, 9);
    close(result.nodes[N(1, 4)], battery.terminalVoltage, 9);
    close(result.nodes[N(1, 5)], 0, 12);
    expectKcl(result);
  });

  test('every preset solves, balances power and satisfies KCL', () => {
    for (const preset of PRESETS) {
      const result = solveCircuit(circuitFromPreset(preset.id));
      expect(result.ok).toBe(true);
      expectKcl(result);
      if (preset.id === 'blank') {
        expect(result.status).toBe('idle');
        expect(result.warnings.map((w: any) => w.code)).toEqual(['no-battery']);
        continue;
      }
      expect(result.status).toBe('flowing');
      expect(result.warnings).toEqual([]);
      close(result.totals.sourcePower, result.totals.loadPower, 9);
    }
  });

  test('opening the switch stops current and turns the LED off', () => {
    const circuit = circuitFromPreset('led') as any;
    const switchPart = circuit.components.find((part: any) => part.type === 'switch');
    switchPart.closed = false;
    const result = solveCircuit(circuit);
    expect(result.status).toBe('open');
    expect(result.warnings.map((w: any) => w.code)).toEqual(['open-circuit']);
    expect(result.components.D1.lit).toBe(false);
    expect(Math.abs(result.components.D1.current)).toBeLessThan(1e-9);
    expect(Math.abs(result.components.R1.current)).toBeLessThan(1e-9);
    close(result.components.B1.terminalVoltage, 5, 9);
    expect(result.components.B1.supplying).toBe(true);
    expect(result.components.B1.outputCurrent).toBe(0);
    expect(result.totals.sourceCurrent).toBe(0);
    expect(result.nodes[N(1, 4)]).toBeGreaterThan(4.99);
    expectKcl(result);
  });

  test('series loop adds resistance and voltage drops', () => {
    const result = solveCircuit(circuitFromPreset('series'));
    const expected = 9 / (220 + 470 + BATTERY_RINT);
    close(Math.abs(result.components.B1.outputCurrent), expected, 9);
    close(result.components.R1.voltage, expected * 220, 8);
    close(result.components.R2.voltage, expected * 470, 8);
    close(Math.abs(result.components.R1.voltage) + Math.abs(result.components.R2.voltage), result.components.B1.terminalVoltage, 9);
    expect(result.components.R2.voltage).toBeGreaterThan(result.components.R1.voltage);
  });

  test('parallel branches share the rail and split current', () => {
    const result = solveCircuit(circuitFromPreset('parallel'));
    const equivalent = 1 / (1 / 1000 + 1 / 2200);
    const total = 9 / (equivalent + BATTERY_RINT);
    const rail = total * equivalent;
    close(Math.abs(result.components.B1.outputCurrent), total, 9);
    close(result.components.R1.voltage, rail, 8);
    close(result.components.R2.voltage, rail, 8);
    close(Math.abs(result.components.R1.current), rail / 1000, 9);
    close(Math.abs(result.components.R2.current), rail / 2200, 9);
    close(Math.abs(result.components.R1.current) + Math.abs(result.components.R2.current), total, 9);
    expect(Math.abs(result.components.R1.current)).toBeGreaterThan(Math.abs(result.components.R2.current));
  });

  test('voltage divider leaves about 2.88 V at the open tap', () => {
    const result = solveCircuit(circuitFromPreset('divider'));
    const current = 9 / (10000 + 4700 + BATTERY_RINT);
    close(result.nodes[N(7, 4)], current * 4700, 6);
    close(result.nodes[N(5, 4)], current * 4700, 6);
    // The tap is open, so R1 and R2 are in series and the dangling tap wire carries no current.
    close(Math.abs(result.components.R1.current), current, 9);
    close(Math.abs(result.components.R2.current), current, 9);
    const tapWire = (Object.values(result.components) as any[]).find((part) => part.type === 'wire' && (part.a === N(7, 4) || part.b === N(7, 4)));
    expect(tapWire).toBeTruthy();
    expect(Math.abs(tapWire.current)).toBeLessThan(1e-9);
    close(result.nodes[N(7, 4)], 2.88, 2);
  });

  test('two LED branches show different currents and brightness', () => {
    const result = solveCircuit(circuitFromPreset('two-led'));
    const gRed = 1 / (220 + LED_RD);
    const gGreen = 1 / (330 + LED_RD);
    const vTerminal = (5 + BATTERY_RINT * (LED_COLORS.red.vf * gRed + LED_COLORS.green.vf * gGreen)) / (1 + BATTERY_RINT * (gRed + gGreen));
    const red = (vTerminal - LED_COLORS.red.vf) * gRed;
    const green = (vTerminal - LED_COLORS.green.vf) * gGreen;
    close(result.components.D1.current, red, 9);
    close(result.components.D2.current, green, 9);
    expect(result.components.D1.lit).toBe(true);
    expect(result.components.D2.lit).toBe(true);
    expect(result.components.D1.brightness).toBeGreaterThan(result.components.D2.brightness);
    expect(result.warnings).toEqual([]);
  });

  test('balanced bridge has equal midpoints and no bridge current', () => {
    const result = solveCircuit(circuitFromPreset('bridge'));
    close(result.nodes[N(2, 4)], result.nodes[N(5, 4)], 8);
    close(result.nodes[N(2, 4)], 6.75, 2);
    expect(Math.abs(result.components.R5.current)).toBeLessThan(1e-7);
    close(result.components.R5.power, 0, 12);
    close(Math.abs(result.components.B1.outputCurrent), 9 / (1 / (1 / 4000 + 1 / 8000) + BATTERY_RINT), 8);
    expectKcl(result);
  });

  test('LED without a series resistor warns about overcurrent', () => {
    const result = solveCircuit([makeBattery(N(0, 0), N(0, 1), 9), { id: 'D1', type: 'led', a: N(0, 0), b: N(1, 0), color: 'red' }, makeWire('W1', N(1, 0), N(1, 1)), makeWire('W2', N(1, 1), N(0, 1))]);
    expect(result.ok).toBe(true);
    expect(result.components.D1.lit).toBe(true);
    expect(result.components.D1.current).toBeGreaterThan(0.025);
    expect(result.components.D1.brightness).toBe(1);
    expect(result.warnings.map((w: any) => w.code)).toContain('led-overcurrent');
    expect(result.warnings.find((w: any) => w.code === 'led-overcurrent').id).toBe('D1');
    expectKcl(result);
  });

  test('a wire loop around a battery reports a short circuit', () => {
    const result = solveCircuit([
      makeBattery(N(0, 0), N(0, 1), 9),
      makeWire('W1', N(0, 0), N(1, 0)),
      makeWire('W2', N(1, 0), N(1, 1)),
      makeWire('W3', N(1, 1), N(0, 1)),
    ]);
    expect(result.ok).toBe(true);
    expect(result.status).toBe('short');
    expect(result.warnings.some((w: any) => w.code === 'battery-short')).toBe(true);
    close(Math.abs(result.components.B1.outputCurrent), 9 / BATTERY_RINT, 6);
    close(result.components.B1.terminalVoltage, 0, 9);
    close(Math.abs(result.components.W1.current), 9 / BATTERY_RINT, 6);
    expectKcl(result);
  });

  test('a reversed LED stays off and leaves an open circuit', () => {
    const result = solveCircuit([
      makeBattery(N(0, 0), N(0, 1), 5),
      { id: 'R1', type: 'resistor', a: N(0, 0), b: N(1, 0), value: 100 },
      makeWire('W1', N(1, 0), N(2, 0)),
      { id: 'D1', type: 'led', a: N(2, 1), b: N(2, 0), color: 'red' },
      makeWire('W2', N(2, 1), N(1, 1)),
      makeWire('W3', N(1, 1), N(0, 1)),
    ]);
    expect(result.status).toBe('open');
    expect(result.components.D1.lit).toBe(false);
    expect(result.warnings.map((w: any) => w.code)).toEqual(['open-circuit']);
    expect(Math.abs(result.components.R1.current)).toBeLessThan(1e-6);
    expectKcl(result);
  });

  test('series LEDs converge with the combined forward drop', () => {
    const result = solveCircuit([
      makeBattery(N(0, 0), N(0, 1), 5),
      { id: 'R1', type: 'resistor', a: N(0, 0), b: N(1, 0), value: 100 },
      { id: 'D1', type: 'led', a: N(1, 0), b: N(2, 0), color: 'red' },
      makeWire('W1', N(2, 0), N(2, 1)),
      { id: 'D2', type: 'led', a: N(2, 1), b: N(2, 2), color: 'blue' },
      makeWire('W2', N(2, 2), N(1, 2)),
      makeWire('W3', N(1, 2), N(0, 2)),
      makeWire('W4', N(0, 2), N(0, 1)),
    ]);
    const expected = (5 - LED_COLORS.red.vf - LED_COLORS.blue.vf) / (100 + 2 * LED_RD + BATTERY_RINT);
    expect(result.ok).toBe(true);
    expect(result.components.D1.lit).toBe(true);
    expect(result.components.D2.lit).toBe(true);
    close(result.components.D1.current, expected, 9);
    close(result.components.D2.current, expected, 9);
    expectKcl(result);
  });

  test('a resistor above 1/4 W warns, and a circuit with no battery is idle', () => {
    const hot = solveCircuit([makeBattery(N(0, 0), N(0, 1), 9), { id: 'R1', type: 'resistor', a: N(0, 0), b: N(1, 0), value: 10 }, makeWire('W1', N(1, 0), N(1, 1)), makeWire('W2', N(1, 1), N(0, 1))]);
    expect(hot.warnings.some((w: any) => w.code === 'resistor-overpower')).toBe(true);
    expect(hot.warnings.find((w: any) => w.code === 'resistor-overpower').id).toBe('R1');

    const idle = solveCircuit([{ id: 'R1', type: 'resistor', a: N(0, 0), b: N(1, 0), value: 1000 }]);
    expect(idle.status).toBe('idle');
    expect(idle.warnings.map((w: any) => w.code)).toEqual(['no-battery']);
    expect(idle.nodes.every((v: number) => v === 0)).toBe(true);

    const empty = solveCircuit([]);
    expect(empty.ok).toBe(true);
    expect(empty.totals.partCount).toBe(0);
    expect(empty.status).toBe('idle');
    expect(solveCircuit(null as any).ok).toBe(false);
  });

  test('parallel batteries share a load without singular matrices', () => {
    const result = solveCircuit([
      makeBattery(N(0, 0), N(0, 1), 9),
      { id: 'B2', type: 'battery', a: N(1, 0), b: N(1, 1), value: 9 },
      makeWire('W1', N(0, 0), N(1, 0)),
      makeWire('W2', N(0, 1), N(1, 1)),
      { id: 'R1', type: 'resistor', a: N(1, 0), b: N(2, 0), value: 100 },
      makeWire('W3', N(2, 0), N(2, 1)),
      makeWire('W4', N(2, 1), N(1, 1)),
    ]);
    expect(result.ok).toBe(true);
    close(Math.abs(result.components.R1.current), 9 / 100.025, 6);
    close(Math.abs(result.components.B1.outputCurrent) + Math.abs(result.components.B2.outputCurrent), Math.abs(result.components.R1.current), 7);
    expectKcl(result);
  });
});

describe('Circuit Bench stored-data sanitizing', () => {
  test('drops invalid parts, duplicates and unsafe values', () => {
    const clean = sanitizeCircuit({
      sourceId: 'led',
      modified: true,
      components: [
        { id: 'R1', type: 'resistor', a: N(0, 0), b: N(1, 0), value: 1000 },
        { id: 'R2', type: 'resistor', a: N(1, 0), b: N(0, 0), value: 2200 }, // duplicate edge reversed
        { id: 'R3', type: 'resistor', a: N(0, 0), b: N(1, 1), value: 330 }, // diagonal
        { id: 'D1', type: 'led', a: N(1, 0), b: N(1, 1), color: 'toString' },
        { id: 'B1', type: 'battery', a: N(0, 0), b: N(0, 1), value: 100 }, // out of range
        { id: 'X1', type: 'capacitor', a: N(0, 1), b: N(1, 1) },
        { id: 'R1', type: 'resistor', a: N(0, 1), b: N(1, 1), value: 470 }, // duplicate id → renamed
        { id: 'bad id!', type: 'switch', a: N(1, 1), b: N(2, 1), closed: 1 },
        { id: 'W1', type: 'wire', a: N(2, 1), b: N(99, 0) },
      ],
    });
    expect(clean.sourceId).toBe('led');
    expect(clean.modified).toBe(true);
    expect(clean.components.map((part: any) => part.type)).toEqual(['resistor', 'led', 'resistor', 'switch']);
    expect(clean.components[1].color).toBe('red');
    expect(clean.components[2].id).toBe('R2');
    expect(clean.components[3].id).toBe('S1');
    expect(clean.components[3].closed).toBe(true);
    expect(new Set(clean.components.map((part: any) => part.id)).size).toBe(4);
  });

  test('returns null for non-circuit data and falls back to custom source ids', () => {
    expect(sanitizeCircuit(null)).toBeNull();
    expect(sanitizeCircuit({ components: 'nope' })).toBeNull();
    const clean = sanitizeCircuit({ sourceId: 'Bad Id!', components: [] });
    expect(clean.sourceId).toBe('custom');
    expect(clean.components).toEqual([]);
  });
});
