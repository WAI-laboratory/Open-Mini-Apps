import {
  BOARD_MAX_PARTS,
  BOARD_PART_TYPES,
  analogValueForPart,
  computeBoardReadings,
  createBoardIO,
  createPart,
  createRuntime,
  digitalLevel,
  freePins,
  partInputs,
  partPins,
  sanitizeBoard,
  usedPins,
} from '../../apps/circuit-bench/src/board.js';
import {
  CUSTOM_BEHAVIORS,
  CUSTOM_BEHAVIOR_ORDER,
  CUSTOM_MAX,
  cleanCustomName,
  createCustomDef,
  customHintKey,
  sanitizeCustomDefs,
  updateCustomDef,
} from '../../apps/circuit-bench/src/custom-parts.js';
import { boardPresetCopy, getBoardPreset } from '../../apps/circuit-bench/src/board-presets.js';
import { compileSketch, createSketchMachine } from '../../apps/circuit-bench/src/sketch.js';
import { STRINGS } from '../../apps/circuit-bench/src/strings.js';

function startSketch(code: string, parts: any[], runtime = createRuntime()) {
  const io = createBoardIO(parts, runtime);
  const machine = createSketchMachine(compileSketch(code), io);
  machine.start(0);
  return { machine, runtime, io };
}

const customDef = (name: string, behavior: string, extra: any = {}) => {
  const def = createCustomDef({ name, behavior, ...extra }, []);
  if (!def) throw new Error(`bad custom def: ${name}`);
  return def;
};

describe('Board Lab expanded parts', () => {
  test('all 22 built-in parts allocate free pins and keep them unique', () => {
    expect(BOARD_PART_TYPES).toHaveLength(22);
    expect(BOARD_PART_TYPES).toEqual(expect.arrayContaining([
      'relay', 'switch', 'pir', 'soil', 'gas', 'flame', 'force', 'seg7', 'stepper',
    ]));
    for (const type of ['relay', 'switch', 'pir', 'soil', 'gas', 'flame', 'force', 'seg7', 'stepper']) {
      const made = createPart(type, []);
      expect(made.ok).toBe(true);
      if (!made.ok) continue;
      for (const entry of partPins(made.part)) expect(Number.isInteger(entry.pin)).toBe(true);
    }
    expect((createPart('relay', []) as any).part).toMatchObject({ type: 'relay', pin: 7 });
    expect((createPart('switch', []) as any).part).toMatchObject({ type: 'switch', pin: 2, wiring: 'gnd' });
    expect((createPart('pir', []) as any).part).toMatchObject({ type: 'pir', pin: 2 });
    expect((createPart('seg7', []) as any).part.pins).toEqual({ data: 4, clock: 5, latch: 6 });
    expect((createPart('stepper', []) as any).part.pins).toEqual({ in1: 8, in2: 7, in3: 4, in4: 5 });

    const parts: any[] = [];
    for (const type of ['relay', 'switch', 'pir', 'soil', 'gas', 'seg7', 'stepper']) {
      const made = createPart(type, parts);
      expect(made.ok).toBe(true);
      if (made.ok) parts.push(made.part);
    }
    expect(usedPins(parts).size).toBe(parts.reduce((sum, part) => sum + partPins(part).length, 0));
  });

  test('sanitizeBoard accepts valid new parts and drops bad wiring', () => {
    const clean = sanitizeBoard({
      code: '',
      parts: [
        { id: 'rly1', type: 'relay', pin: 7 },
        { id: 'sw1', type: 'switch', pin: 3, wiring: '5v' },
        { id: 'seg1', type: 'seg7', pins: { data: 4, clock: 5, latch: 5 } },
        { id: 'seg2', type: 'seg7', pins: { data: 4, clock: 5, latch: 6 } },
        { id: 'stp1', type: 'stepper', pins: { in1: 8, in2: 9, in3: 10, in4: 11 } },
        { id: 'soil1', type: 'soil', pin: 14, moisture: 9 },
        { id: 'gas1', type: 'gas', pin: 8 },
        { id: 'pir1', type: 'pir', pin: 2 },
      ],
    }) as any;
    expect(clean.parts.map((part: any) => part.id)).toEqual(['rly1', 'sw1', 'seg2', 'stp1', 'soil1', 'pir1']);
    expect(clean.parts[0]).toMatchObject({ type: 'relay', pin: 7 });
    expect(clean.parts[1].wiring).toBe('5v');
    expect(clean.parts[2].pins).toEqual({ data: 4, clock: 5, latch: 6 });
    expect(clean.parts[3].pins).toEqual({ in1: 8, in2: 9, in3: 10, in4: 11 });
    expect(clean.parts[4].moisture).toBe(1);
    expect(clean.parts[5]).toMatchObject({ type: 'pir', pin: 2 });
  });

  test('slide switch and PIR sensor drive digital inputs', () => {
    const parts = [
      { id: 'sw1', type: 'switch', pin: 2, wiring: 'gnd' },
      { id: 'sw2', type: 'switch', pin: 3, wiring: '5v' },
      { id: 'pir1', type: 'pir', pin: 4 },
    ];
    const runtime = createRuntime();
    runtime.modes[2] = 2; // INPUT_PULLUP
    runtime.modes[3] = 0; // INPUT
    expect(digitalLevel(parts, runtime, 2)).toEqual({ level: 1, floating: false });
    runtime.pressed.sw1 = true;
    expect(digitalLevel(parts, runtime, 2)).toEqual({ level: 0, floating: false });
    expect(digitalLevel(parts, runtime, 3)).toEqual({ level: 0, floating: false });
    runtime.pressed.sw2 = true;
    expect(digitalLevel(parts, runtime, 3)).toEqual({ level: 1, floating: false });
    expect(digitalLevel(parts, runtime, 4)).toEqual({ level: 0, floating: false });
    runtime.pressed.pir1 = true;
    expect(digitalLevel(parts, runtime, 4)).toEqual({ level: 1, floating: false });
    runtime.pressed.sw1 = false;
    runtime.modes[2] = 0;
    expect(digitalLevel(parts, runtime, 2)).toEqual({ level: 0, floating: true });

    const readings = computeBoardReadings(parts, runtime, 0).readings;
    expect(readings.sw1).toEqual({ on: false });
    expect(readings.sw2).toEqual({ on: true });
    expect(readings.pir1).toEqual({ motion: true });
  });

  test('new analog sensors map 0–1 sliders to 10-bit values', () => {
    const parts = [
      { id: 'soil1', type: 'soil', pin: 14, moisture: 0.5 },
      { id: 'gas1', type: 'gas', pin: 15, gas: 1 },
      { id: 'flame1', type: 'flame', pin: 16, flame: 0.25 },
      { id: 'force1', type: 'force', pin: 17, force: 0 },
    ];
    expect(parts.map((part) => analogValueForPart(part))).toEqual([512, 1023, 256, 0]);
    expect(partInputs(parts[0])[0].key).toBe('moisture');
    const readings = computeBoardReadings(parts, createRuntime(), 0).readings;
    expect(readings.soil1).toEqual({ value: 512, fraction: 0.5 });
    expect(readings.force1).toEqual({ value: 0, fraction: 0 });

    const runtime = createRuntime();
    startSketch(`void setup() {
  Serial.begin(9600);
  Serial.print(analogRead(A0));
  Serial.print(",");
  Serial.print(analogRead(A1));
  Serial.print(",");
  Serial.print(analogRead(A2));
  Serial.print(",");
  Serial.println(analogRead(A3));
}
void loop() { delay(50); }`, parts, runtime);
    expect(runtime.serial).toBe('512,1023,256,0\n');
  });

  test('relay turns on with digitalWrite and off with LOW', () => {
    const parts = [{ id: 'rly1', type: 'relay', pin: 7 }];
    const runtime = createRuntime();
    const { machine } = startSketch(`void setup() {
  pinMode(7, OUTPUT);
  digitalWrite(7, HIGH);
}
void loop() {
  delay(100);
  digitalWrite(7, LOW);
  delay(100);
}`, parts, runtime);
    expect(computeBoardReadings(parts, runtime, 0).readings.rly1).toMatchObject({ on: true, duty: 255 });
    machine.advance(100);
    expect(computeBoardReadings(parts, runtime, 100).readings.rly1).toMatchObject({ on: false, duty: 0 });
  });

  test('shiftOut loads a 74HC595 display on the rising latch edge', () => {
    const parts = [{ id: 'seg1', type: 'seg7', pins: { data: 4, clock: 5, latch: 6 } }];
    const runtime = createRuntime();
    const { machine } = startSketch(`const int DATA = 4;
const int CLOCK = 5;
const int LATCH = 6;
void setup() {
  pinMode(DATA, OUTPUT);
  pinMode(CLOCK, OUTPUT);
  pinMode(LATCH, OUTPUT);
  digitalWrite(LATCH, LOW);
  shiftOut(DATA, CLOCK, MSBFIRST, 0x3F);
  digitalWrite(LATCH, HIGH);
}
void loop() {
  shiftOut(DATA, CLOCK, LSBFIRST, 0xFC);
  delay(100);
  digitalWrite(LATCH, LOW);
  digitalWrite(LATCH, HIGH);
  delay(100);
}`, parts, runtime);
    expect(computeBoardReadings(parts, runtime, 0).readings.seg1).toEqual({ value: 0x3f, lit: true });
    expect(runtime.modes[4]).toBe(1);
    expect(runtime.modes[5]).toBe(1);
    expect(runtime.modes[6]).toBe(1);
    // LSBFIRST 0xFC has the same Q0..Q7 value as MSBFIRST 0x3F, but only appears after latch rises.
    machine.advance(100);
    expect(computeBoardReadings(parts, runtime, 100).readings.seg1.value).toBe(0x3f);
    machine.advance(200);
    expect(computeBoardReadings(parts, runtime, 200).readings.seg1.value).toBe(0x3f);
  });

  test('a 7-segment display stays dark before its first latch pulse', () => {
    const parts = [{ id: 'seg1', type: 'seg7', pins: { data: 4, clock: 5, latch: 6 } }];
    const readings = computeBoardReadings(parts, createRuntime(), 0).readings;
    expect(readings.seg1).toEqual({ value: null, lit: false });
  });

  test('Stepper library attaches 4 pins and turns the rotor by steps', () => {
    const parts = [{ id: 'stp1', type: 'stepper', pins: { in1: 8, in2: 9, in3: 10, in4: 11 } }];
    const runtime = createRuntime();
    const { machine } = startSketch(`#include <Stepper.h>
Stepper motor(2048, 8, 9, 10, 11);
void setup() {
  motor.setSpeed(10);
}
void loop() {
  motor.step(512);
  delay(200);
}`, parts, runtime);
    let reading = computeBoardReadings(parts, runtime, 0).readings.stp1;
    expect(reading).toMatchObject({ attached: true });
    expect(reading.angle).toBeCloseTo(90, 6);
    expect([runtime.modes[8], runtime.modes[9], runtime.modes[10], runtime.modes[11]]).toEqual([1, 1, 1, 1]);
    machine.advance(200);
    expect(computeBoardReadings(parts, runtime, 200).readings.stp1.angle).toBeCloseTo(180, 6);
    machine.advance(600);
    expect(computeBoardReadings(parts, runtime, 600).readings.stp1.angle).toBeCloseTo(0, 1);
    expect(runtime.warnings).toEqual([]);
  });

  test('Stepper needs four control pins and reports a useful error', () => {
    expect(() => startSketch(`#include <Stepper.h>
Stepper bad(2048, 8, 9, 10);
void setup() {}
void loop() { delay(10); }`, [])).toThrow(/4 control pins/);
  });
});

describe('Custom parts', () => {
  test('definitions are cleaned, validated, updated and capped', () => {
    expect(cleanCustomName('  Water\u0000   sensor  ')).toBe('Water sensor');
    expect(cleanCustomName('x'.repeat(80))).toHaveLength(24);
    expect(createCustomDef({ name: '', behavior: 'analog' })).toBeNull();
    expect(createCustomDef({ name: 'Bad', behavior: 'wire' })).toBeNull();
    const def = createCustomDef({ name: ' Water probe ', behavior: 'analog' }, []);
    expect(def).toMatchObject({ name: 'Water probe', behavior: 'analog', color: 'red' });
    expect(def.id).toMatch(/^my-[a-z0-9]{1,6}$/);
    const updated = updateCustomDef(def, { name: 'Soil probe', behavior: 'lamp', color: 'blue' });
    expect(updated).toEqual({ id: def.id, name: 'Soil probe', behavior: 'lamp', color: 'blue' });
    expect(updateCustomDef(def, { name: '', behavior: 'lamp' })).toBeNull();
    const stored = sanitizeCustomDefs([
      null,
      { id: 'my-a1', name: 'One', behavior: 'button', color: 'blue' },
      { id: 'my-a1', name: 'Duplicate id', behavior: 'relay' },
      { id: 'Bad Id', name: 'Fixed', behavior: 'lamp', color: 'green' },
      { id: 'my-x', name: '', behavior: 'lamp' },
      { id: 'my-y', name: 'Nope', behavior: 'unknown' },
    ]);
    expect(stored).toHaveLength(3);
    expect(stored[0]).toMatchObject({ id: 'my-a1', name: 'One', behavior: 'button', color: 'red' });
    expect(stored[1].id).not.toBe('my-a1');
    expect(stored[2]).toMatchObject({ name: 'Fixed', behavior: 'lamp', color: 'green' });
    const many = sanitizeCustomDefs(Array.from({ length: CUSTOM_MAX + 5 }, (_, i) => ({ id: `my-${i}`, name: `Part ${i}`, behavior: 'lamp' })));
    expect(many).toHaveLength(CUSTOM_MAX);
    expect(sanitizeCustomDefs('nope')).toEqual([]);
  });

  test('custom parts reserve pins by behavior and survive sanitizeBoard', () => {
    const analog = customDef('Water probe', 'analog');
    const madeAnalog = createPart('custom', [], analog);
    expect(madeAnalog.ok).toBe(true);
    if (madeAnalog.ok) expect(madeAnalog.part).toMatchObject({ type: 'custom', pin: 14, name: 'Water probe', behavior: 'analog', value: 0.5, customId: analog.id });
    const lamp = customDef('Status lamp', 'lamp', { color: 'green' });
    const madeLamp = createPart('custom', [{ id: 'pot1', type: 'pot', pin: 14, position: 0.5 }], lamp);
    expect(madeLamp.ok).toBe(true);
    if (madeLamp.ok) expect(madeLamp.part).toMatchObject({ pin: 9, color: 'green' });
    expect(createPart('custom', [], { name: 'Bad', behavior: 'nope' })).toEqual({ ok: false, error: 'unknown' });
    expect(freePins([], 'custom', 'pin', null, 'analog')).toEqual([14, 15, 16, 17, 18, 19]);
    expect(freePins([{ id: 'sw1', type: 'switch', pin: 2, wiring: 'gnd' }], 'custom', 'pin', null, 'switch')[0]).toBe(3);

    const full = Array.from({ length: BOARD_MAX_PARTS }, (_, i) => ({ id: `sw${i + 1}`, type: 'switch', pin: 2 + i, wiring: 'gnd' }));
    expect(createPart('custom', full, analog)).toEqual({ ok: false, error: 'full' });
    const noAnalog = [14, 15, 16, 17, 18, 19].map((pin, i) => ({ id: `pot${i + 1}`, type: 'pot', pin, position: 0.5 }));
    expect(createPart('custom', noAnalog, analog)).toEqual({ ok: false, error: 'no-pins' });

    const clean = sanitizeBoard({
      code: '',
      parts: [
        { id: 'my1', type: 'custom', pin: 14, name: '  Water probe  ', behavior: 'analog', value: 9, customId: analog.id },
        { id: 'my2', type: 'custom', pin: 9, name: '', behavior: 'lamp', color: 'green', wiring: '5v' },
        { id: 'my3', type: 'custom', pin: 14, name: 'Shared pin', behavior: 'analog' },
        { id: 'my4', type: 'custom', pin: 8, name: 'Bad pin kind', behavior: 'analog' },
        { id: 'my5', type: 'custom', pin: 2, name: 'Bad behavior', behavior: 'wire' },
        { id: 'my6', type: 'custom', pin: 3, name: 'Tilt switch', behavior: 'switch', wiring: '5v' },
      ],
    }) as any;
    expect(clean.parts.map((part: any) => part.id)).toEqual(['my1', 'my2', 'my6']);
    expect(clean.parts[0]).toMatchObject({ name: 'Water probe', pin: 14, behavior: 'analog', value: 1, customId: analog.id });
    expect(clean.parts[1]).toMatchObject({ name: 'Custom part', color: 'green', behavior: 'lamp' });
    expect(clean.parts[2]).toMatchObject({ name: 'Tilt switch', wiring: '5v', behavior: 'switch' });
    expect(clean.parts[2].value).toBeUndefined();
  });

  test('custom digital inputs use buttons, switches and 5V/GND wiring', () => {
    const button = customDef('Limit switch', 'button');
    const toggle = customDef('Mode switch', 'switch');
    const parts: any[] = [];
    const madeButton = createPart('custom', parts, button);
    if (madeButton.ok) parts.push(madeButton.part);
    const madeToggle = createPart('custom', parts, toggle);
    if (madeToggle.ok) parts.push({ ...madeToggle.part, wiring: '5v' });
    expect(parts.map((part) => part.pin)).toEqual([2, 3]);
    const runtime = createRuntime();
    runtime.modes[2] = 2; // INPUT_PULLUP
    runtime.modes[3] = 0; // INPUT
    expect(digitalLevel(parts, runtime, 2)).toEqual({ level: 1, floating: false });
    runtime.pressed[parts[0].id] = true;
    expect(digitalLevel(parts, runtime, 2)).toEqual({ level: 0, floating: false });
    expect(digitalLevel(parts, runtime, 3)).toEqual({ level: 0, floating: false });
    runtime.pressed[parts[1].id] = true;
    expect(digitalLevel(parts, runtime, 3)).toEqual({ level: 1, floating: false });
    const readings = computeBoardReadings(parts, runtime, 0).readings;
    expect(readings[parts[0].id]).toEqual({ pressed: true });
    expect(readings[parts[1].id]).toEqual({ on: true });
  });

  test('custom analog sensor reads through analogRead', () => {
    const def = customDef('Water probe', 'analog');
    const made = createPart('custom', [], def);
    expect(made.ok).toBe(true);
    if (!made.ok) return;
    const parts = [made.part];
    const runtime = createRuntime();
    startSketch(`void setup() {
  Serial.begin(9600);
  Serial.println(analogRead(A0));
}
void loop() { delay(50); }`, parts, runtime);
    expect(runtime.serial).toBe('512\n');
    parts[0].value = 0.25;
    const readings = computeBoardReadings(parts, runtime, 0).readings;
    expect(readings[parts[0].id]).toEqual({ value: 256, fraction: 0.25 });
    expect(partInputs(parts[0])).toEqual([{ key: 'value', min: 0, max: 1, step: 0.001, initial: 0.5 }]);
  });

  test('custom outputs follow the same IO as built-in parts', () => {
    const parts: any[] = [];
    for (const def of [
      customDef('Desk lamp', 'lamp', { color: 'yellow' }),
      customDef('Pump relay', 'relay'),
      customDef('Fan', 'motor'),
      customDef('Alarm buzzer', 'buzzer'),
      customDef('Arm joint', 'servo'),
    ]) {
      const made = createPart('custom', parts, def);
      expect(made.ok).toBe(true);
      if (made.ok) parts.push(made.part);
    }
    expect(parts.map((part) => part.pin)).toEqual([9, 7, 6, 8, 5]);
    expect(parts[2].pin).toBe(6);
    const [lamp, relay, motor, buzzer, servo] = parts;
    const runtime = createRuntime();
    const { machine } = startSketch(`#include <Servo.h>
Servo arm;
void setup() {
  pinMode(${lamp.pin}, OUTPUT);
  pinMode(${relay.pin}, OUTPUT);
  pinMode(${motor.pin}, OUTPUT);
  analogWrite(${lamp.pin}, 128);
  digitalWrite(${relay.pin}, HIGH);
  analogWrite(${motor.pin}, 64);
  tone(${buzzer.pin}, 440, 100);
  arm.attach(${servo.pin});
  arm.write(135);
}
void loop() {
  delay(100);
}`, parts, runtime);
    let readings = computeBoardReadings(parts, runtime, 0).readings;
    expect(readings[lamp.id].lit).toBe(true);
    expect(readings[lamp.id].brightness).toBeCloseTo(128 / 255, 5);
    expect(readings[lamp.id].hex).toBe('#ffd23f');
    expect(readings[relay.id]).toMatchObject({ on: true, duty: 255 });
    expect(readings[motor.id].speed).toBeCloseTo(64 / 255, 5);
    expect(readings[buzzer.id]).toEqual({ active: true, freq: 440 });
    expect(readings[servo.id]).toMatchObject({ attached: true, angle: 135 });
    machine.advance(100);
    readings = computeBoardReadings(parts, runtime, 100).readings;
    expect(readings[buzzer.id].active).toBe(false);
    expect(runtime.warnings).toEqual([]);
  });

  test('every custom behavior, hint and new part has en/ko copy', () => {
    expect(Object.keys(STRINGS.en).sort()).toEqual(Object.keys(STRINGS.ko).sort());
    expect(CUSTOM_BEHAVIOR_ORDER).toEqual(['button', 'switch', 'analog', 'lamp', 'relay', 'motor', 'buzzer', 'servo']);
    expect(Object.keys(CUSTOM_BEHAVIORS)).toEqual(CUSTOM_BEHAVIOR_ORDER);
    for (const table of [STRINGS.en, STRINGS.ko]) {
      for (const behavior of CUSTOM_BEHAVIOR_ORDER) {
        expect(table[`board.custom.behavior.${behavior}`]).toBeTruthy();
        expect(table[customHintKey(behavior)]).toBeTruthy();
        expect(table[`board.custom.hint.${behavior}`]).toBeTruthy();
      }
      for (const type of ['relay', 'switch', 'pir', 'soil', 'gas', 'flame', 'force', 'seg7', 'stepper']) {
        expect(table[`board.part.${type}`]).toBeTruthy();
        expect(table[`board.hintPart.${type}`]).toBeTruthy();
      }
    }
  });
});

describe('Expanded Board Lab presets', () => {
  test('plant alarm switches the relay from soil moisture', () => {
    const copy = boardPresetCopy('plant-alarm') as any;
    const runtime = createRuntime();
    const machine = createSketchMachine(compileSketch(copy.code), createBoardIO(copy.parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(copy.parts, runtime, 0).readings.rly1.on).toBe(true);
    expect(runtime.serial).toBe('Moisture: 256  Pump: ON\n');
    copy.parts[0].moisture = 0.8;
    machine.advance(400);
    expect(computeBoardReadings(copy.parts, runtime, 400).readings.rly1.on).toBe(false);
    expect(runtime.serial).toContain('Moisture: 818  Pump: OFF\n');
    expect(runtime.warnings).toEqual([]);
  });

  test('motion alarm lights the LED and sounds the buzzer while motion is detected', () => {
    const copy = boardPresetCopy('motion-alarm') as any;
    const runtime = createRuntime();
    const machine = createSketchMachine(compileSketch(copy.code), createBoardIO(copy.parts, runtime));
    machine.start(0);
    let readings = computeBoardReadings(copy.parts, runtime, 0).readings;
    expect(readings.led1.lit).toBe(false);
    expect(readings.buz1.active).toBe(false);
    runtime.pressed.pir1 = true;
    machine.advance(100);
    readings = computeBoardReadings(copy.parts, runtime, 100).readings;
    expect(readings.led1.lit).toBe(true);
    expect(readings.buz1).toEqual({ active: true, freq: 880 });
    expect(runtime.serial).toContain('Motion!\n');
    runtime.pressed.pir1 = false;
    machine.advance(200);
    readings = computeBoardReadings(copy.parts, runtime, 200).readings;
    expect(readings.led1.lit).toBe(false);
    expect(readings.pir1).toEqual({ motion: false });
    expect(runtime.serial).toContain('Clear\n');
    expect(runtime.warnings).toEqual([]);
  });

  test('seven-segment counter advances on button press edges', () => {
    const copy = boardPresetCopy('seven-counter') as any;
    const runtime = createRuntime();
    const machine = createSketchMachine(compileSketch(copy.code), createBoardIO(copy.parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(copy.parts, runtime, 0).readings.seg1.value).toBe(0x3f);
    runtime.pressed.btn1 = true;
    machine.advance(20);
    expect(computeBoardReadings(copy.parts, runtime, 20).readings.seg1.value).toBe(0x06);
    machine.advance(40);
    expect(computeBoardReadings(copy.parts, runtime, 40).readings.seg1.value).toBe(0x06);
    runtime.pressed.btn1 = false;
    machine.advance(60);
    runtime.pressed.btn1 = true;
    machine.advance(80);
    expect(computeBoardReadings(copy.parts, runtime, 80).readings.seg1.value).toBe(0x5b);
    expect(runtime.warnings).toEqual([]);
  });

  test('stepper sweep preset turns 90 degrees per loop', () => {
    const copy = boardPresetCopy('stepper-sweep') as any;
    const runtime = createRuntime();
    const machine = createSketchMachine(compileSketch(copy.code), createBoardIO(copy.parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(copy.parts, runtime, 0).readings.stp1).toMatchObject({ attached: true });
    expect(computeBoardReadings(copy.parts, runtime, 0).readings.stp1.angle).toBeCloseTo(90, 6);
    machine.advance(600);
    expect(computeBoardReadings(copy.parts, runtime, 600).readings.stp1.angle).toBeCloseTo(180, 6);
    expect(runtime.serial).toBe('Stepper ready\nQuarter turns: 1\nQuarter turns: 2\n');
    expect(runtime.warnings).toEqual([]);
  });

  test('new presets are present and use the expected parts', () => {
    expect(getBoardPreset('plant-alarm')?.parts.map((part) => part.type)).toEqual(['soil', 'relay']);
    expect(getBoardPreset('motion-alarm')?.parts.map((part) => part.type)).toEqual(['pir', 'buzzer', 'led']);
    expect(getBoardPreset('seven-counter')?.parts.map((part) => part.type)).toEqual(['button', 'seg7']);
    expect(getBoardPreset('stepper-sweep')?.parts.map((part) => part.type)).toEqual(['stepper']);
  });
});
