import {
  ANALOG_PINS,
  BOARD_MAX_PARTS,
  BOARD_PART_TYPES,
  DIGITAL_PINS,
  PWM_PINS,
  analogValueForPart,
  cloneParts,
  computeBoardReadings,
  createBoardIO,
  createPart,
  createRuntime,
  freePins,
  partPins,
  pinLabel,
  pinIsPwm,
  resetRuntime,
  sanitizeBoard,
  silenceRuntime,
  usedPins,
} from '../../apps/circuit-bench/src/board.js';
import {
  BOARD_PRESETS,
  BOARD_PRESET_IDS,
  DEFAULT_BOARD_PRESET,
  boardPresetCopy,
  getBoardPreset,
} from '../../apps/circuit-bench/src/board-presets.js';
import { SketchError, SketchRuntimeError, compileSketch, createSketchMachine } from '../../apps/circuit-bench/src/sketch.js';
import { STRINGS } from '../../apps/circuit-bench/src/strings.js';

const close = (actual: number, expected: number, digits = 6) => expect(actual).toBeCloseTo(expected, digits);

function startSketch(code: string, parts: any[], runtime = createRuntime()) {
  const io = createBoardIO(parts, runtime);
  const machine = createSketchMachine(compileSketch(code), io);
  machine.start(0);
  return { machine, runtime, io };
}

/** Advances a sketch in 10 ms slices for a simulated duration. */
function runSketchFor(code: string, parts: any[], runtime: any, ms: number) {
  const machine = createSketchMachine(compileSketch(code), createBoardIO(parts, runtime));
  machine.start(0);
  for (let t = 10; t <= ms; t += 10) {
    let guard = 0;
    while (machine.ready(t) && guard < 40) {
      machine.advance(t);
      guard += 1;
    }
  }
  return machine;
}

const blinkParts = () => cloneParts(getBoardPreset('blink').parts);
const buttonParts = () => cloneParts(getBoardPreset('button').parts);

describe('Board Lab parts and pins', () => {
  test('pin labels and PWM groups match the board layout', () => {
    expect(DIGITAL_PINS).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(PWM_PINS).toEqual([3, 5, 6, 9, 10, 11]);
    expect(ANALOG_PINS).toEqual([14, 15, 16, 17, 18, 19]);
    expect(pinLabel(9)).toBe('D9');
    expect(pinLabel(14)).toBe('A0');
    expect(pinIsPwm(9)).toBe(true);
    expect(pinIsPwm(8)).toBe(false);
  });

  test('createPart chooses sensible free pins and respects limits', () => {
    const parts: any[] = [];
    for (const type of ['led', 'button', 'pot', 'ldr', 'temp', 'buzzer', 'sonar', 'lcd']) {
      const made = createPart(type, parts);
      expect(made.ok).toBe(true);
      if (made.ok) parts.push(made.part);
    }
    expect(parts.length).toBe(BOARD_MAX_PARTS);
    expect(parts.find((p) => p.type === 'led')).toMatchObject({ type: 'led', pin: 9, color: 'red', resistor: 220 });
    expect(parts.find((p) => p.type === 'button')).toMatchObject({ pin: 2, wiring: 'gnd' });
    expect(parts.find((p) => p.type === 'pot')).toMatchObject({ pin: 14, position: 0.5 });
    expect(parts.find((p) => p.type === 'ldr')).toMatchObject({ pin: 15, light: 0.5 });
    expect(parts.find((p) => p.type === 'temp')).toMatchObject({ pin: 16, celsius: 25 });
    expect(parts.find((p) => p.type === 'buzzer')).toMatchObject({ pin: 8 });
    expect(usedPins(parts).size).toBe(parts.reduce((sum, p) => sum + partPins(p).length, 0));
    expect(createPart('led', parts)).toEqual({ ok: false, error: 'full' });
    expect(createPart('nope', [])).toEqual({ ok: false, error: 'unknown' });
    const servo = createPart('servo', [{ id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 220 }]);
    expect(servo.ok).toBe(true);
    if (servo.ok) expect(servo.part).toMatchObject({ type: 'servo', pin: 6 });
    const motor = createPart('motor', [{ id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 220 }]);
    expect(motor.ok).toBe(true);
    if (motor.ok) expect(motor.part).toMatchObject({ type: 'motor', pin: 6 });
    expect(BOARD_PART_TYPES).toHaveLength(22);
  });

  test('RGB LED needs three free PWM pins', () => {
    const made = createPart('rgb', []);
    expect(made.ok).toBe(true);
    if (made.ok) expect(made.part.pins).toEqual({ r: 9, g: 6, b: 5 });
    const almostFull = [
      { id: 'a', type: 'led', pin: 9, color: 'red', resistor: 220 },
      { id: 'b', type: 'led', pin: 6, color: 'red', resistor: 220 },
      { id: 'c', type: 'led', pin: 5, color: 'red', resistor: 220 },
      { id: 'd', type: 'servo', pin: 10 },
    ];
    expect(createPart('rgb', almostFull)).toEqual({ ok: false, error: 'no-pins' });
    expect(freePins(almostFull, 'rgb', 'r')).toEqual([3, 11]);
    expect(freePins(almostFull, 'led')).toEqual([2, 3, 4, 7, 8, 11, 12, 13]);
  });

  test('sanitizeBoard drops bad wiring and clamps inputs', () => {
    const clean = sanitizeBoard({
      presetId: 'blink',
      modified: 1,
      code: 'void loop() {}',
      parts: [
        { id: 'led1', type: 'led', pin: 9, color: 'purple', resistor: -5 },
        { id: 'led2', type: 'led', pin: 9, color: 'green', resistor: 220 }, // duplicate pin
        { id: 'btn1', type: 'button', pin: 14 }, // analog pin not allowed for a button
        { id: 'pot1', type: 'pot', pin: 14, position: 4 },
        { id: 'ldr1', type: 'ldr', pin: 15, light: -2 },
        { id: 'tmp1', type: 'temp', pin: 16, celsius: 90 },
        { id: 'rgb1', type: 'rgb', pins: { r: 3, g: 3, b: 5 } }, // duplicate PWM pin
        { id: 'rgb2', type: 'rgb', pins: { r: 3, g: 5, b: 6 } },
        { id: 'rgb3', type: 'rgb', pins: { r: 9, g: 9, b: 9 } }, // all taken and repeated
        { id: 'bad', type: 'lcd', pin: 8 },
      ],
    });
    expect(clean).not.toBeNull();
    expect(clean.presetId).toBe('blink');
    expect(clean.modified).toBe(true);
    expect(clean.parts.map((part: any) => part.id)).toEqual(['led1', 'pot1', 'ldr1', 'tmp1', 'rgb2']);
    expect(clean.parts[0]).toMatchObject({ color: 'red', resistor: 220 });
    expect(clean.parts[1].position).toBe(1);
    expect(clean.parts[2].light).toBe(0);
    expect(clean.parts[3].celsius).toBe(50);
    expect(sanitizeBoard(null)).toBeNull();
    expect(sanitizeBoard({ code: 1, parts: [] })).toBeNull();
    expect(sanitizeBoard({ code: 'x', parts: [], presetId: 'Bad Id' }).presetId).toBe('custom');
  });

  test('sanitizeBoard limits the new sensors and keeps the LCD on its pins', () => {
    const clean = sanitizeBoard({
      code: '',
      parts: [
        { type: 'sonar', pins: { trig: 7, echo: 7 }, distance: 50 }, // one pin for both terminals
        { type: 'sonar', pins: { trig: 7, echo: 8 }, distance: 9999 },
        { type: 'dht', pin: 2, celsius: -100, humidity: 'wet' },
        { type: 'lcd', pins: { sda: 14, scl: 15 } }, // wrong I2C pins
        { type: 'lcd', pins: { sda: 18, scl: 19 } },
        { type: 'pixels', pin: 6 },
      ],
    });
    expect(clean.parts.map((part: any) => part.type)).toEqual(['sonar', 'dht', 'lcd', 'pixels']);
    expect(clean.parts[0].distance).toBe(400);
    expect(clean.parts[1]).toMatchObject({ celsius: -40, humidity: 50 });
  });

  test('resetRuntime and silenceRuntime clear the right state', () => {
    const runtime = createRuntime();
    runtime.modes[9] = 1;
    runtime.outputs[9] = 255;
    runtime.tones[8] = { freq: 440, until: 0 };
    runtime.serial = 'hello\n';
    runtime.warnings.push({ code: 'bad-pin', pin: 99 });
    runtime.pressed.btn1 = true;
    const version = runtime.serialVersion;
    silenceRuntime(runtime);
    expect(runtime.outputs).toEqual({});
    expect(runtime.tones).toEqual({});
    expect(runtime.modes[9]).toBe(1);
    expect(runtime.serial).toBe('hello\n');
    resetRuntime(runtime);
    expect(runtime.outputs).toEqual({});
    expect(runtime.serial).toBe('');
    expect(runtime.serialVersion).toBeGreaterThan(version);
    expect(runtime.warnings).toEqual([]);
    expect(runtime.pressed).toEqual({});
  });
});

describe('Board Lab sketch basics', () => {
  test('blink turns an LED on and off on schedule', () => {
    const parts = blinkParts();
    const runtime = createRuntime();
    const { machine } = startSketch(getBoardPreset('blink').code, parts, runtime);
    let reading = computeBoardReadings(parts, runtime, 0);
    expect(reading.readings.led1.lit).toBe(true);
    close(reading.readings.led1.current, (5 - 1.8) / (220 + 20), 6);
    close(reading.readings.led1.brightness, (5 - 1.8) / 240 / 0.02, 6);
    expect(reading.warnings).toEqual([]);
    expect(reading.builtin.lit).toBe(false);
    expect(machine.ready(499)).toBe(false);
    expect(machine.ready(500)).toBe(true);
    machine.advance(500);
    reading = computeBoardReadings(parts, runtime, 500);
    expect(reading.readings.led1.lit).toBe(false);
    expect(reading.readings.led1.current).toBe(0);
    machine.advance(1000);
    expect(computeBoardReadings(parts, runtime, 1000).readings.led1.lit).toBe(true);
  });

  test('button uses INPUT_PULLUP and serial reports changes', () => {
    const parts = buttonParts();
    const runtime = createRuntime();
    runtime.pressed.btn1 = true;
    const { machine } = startSketch(getBoardPreset('button').code, parts, runtime);
    let reading = computeBoardReadings(parts, runtime, 0);
    expect(reading.readings.led1.lit).toBe(true);
    expect(reading.readings.btn1.pressed).toBe(true);
    expect(runtime.serial).toBe('Button pressed\n');
    expect(reading.warnings).toEqual([]);
    runtime.pressed.btn1 = false;
    machine.advance(30);
    reading = computeBoardReadings(parts, runtime, 30);
    expect(reading.readings.led1.lit).toBe(false);
    expect(runtime.serial).toBe('Button pressed\nButton released\n');
    expect(computeBoardReadings(parts, runtime, 30).builtin.lit).toBe(false);
  });

  test('floating inputs and non-PWM analogWrite raise warnings', () => {
    const runtime = createRuntime();
    const { machine } = startSketch(
      `void setup() {
  pinMode(2, INPUT);
  pinMode(4, OUTPUT);
}
void loop() {
  digitalRead(2);
  analogWrite(4, 200);
  delay(10);
}`,
      [],
      runtime,
    );
    expect(machine.ready(10)).toBe(true);
    expect(runtime.warnings).toContainEqual({ code: 'floating-input', pin: 2 });
    expect(runtime.warnings).toContainEqual({ code: 'no-pwm', pin: 4 });
    expect(runtime.outputs[4]).toBe(255);
  });

  test('writes to pins without pinMode OUTPUT are flagged and stay dark', () => {
    const parts = blinkParts();
    const runtime = createRuntime();
    startSketch(`void loop() {
  digitalWrite(9, HIGH);
  delay(100);
}`, parts, runtime);
    const reading = computeBoardReadings(parts, runtime, 0);
    expect(reading.readings.led1.lit).toBe(false);
    expect(runtime.warnings).toContainEqual({ code: 'not-output', pin: 9 });
  });

  test('serial print formats integers, floats, HEX, BIN and newlines', () => {
    const runtime = createRuntime();
    const { machine } = startSketch(
      `void setup() {
  Serial.begin(9600);
  Serial.print("x=");
  Serial.println(7);
  Serial.println(3.14159);
  Serial.println(255, HEX);
  Serial.println(5, BIN);
  Serial.println("A" + 2);
  Serial.println();
}
void loop() {
  delay(100);
}`,
      [],
      runtime,
    );
    expect(runtime.serial).toBe('x=7\n3.14\nFF\n101\nA2\n\n');
    expect(machine.waitUntil).toBe(100);
  });

  test('analog sensors, map, round and float math work together', () => {
    const parts = [
      { id: 'pot1', type: 'pot', pin: 14, position: 0.5 },
      { id: 'ldr1', type: 'ldr', pin: 15, light: 0.25 },
      { id: 'tmp1', type: 'temp', pin: 16, celsius: 25 },
    ];
    expect(analogValueForPart(parts[0])).toBe(512);
    expect(analogValueForPart(parts[1])).toBe(256);
    expect(analogValueForPart(parts[2])).toBe(153);
    const runtime = createRuntime();
    startSketch(
      `void setup() {
  Serial.begin(9600);
}
void loop() {
  int a = analogRead(A0);
  int b = analogRead(A1);
  int c = analogRead(A2);
  int angle = round(map(a, 0, 1023, 0, 180));
  float volts = c * 5.0 / 1023.0;
  float temp = (volts - 0.5) * 100.0;
  Serial.print(a);
  Serial.print(",");
  Serial.print(b);
  Serial.print(",");
  Serial.print(angle);
  Serial.print(",");
  Serial.println(temp);
  delay(100);
}`,
      parts,
      runtime,
    );
    expect(runtime.serial).toBe('512,256,90,24.78\n');
  });

  test('analogRead on an empty or wrong pin warns instead of crashing', () => {
    const runtime = createRuntime();
    startSketch(`void loop() {
  int a = analogRead(A0);
  int b = analogRead(9);
  Serial.println(a + b);
  delay(10);
}`, [], runtime);
    expect(runtime.warnings).toContainEqual({ code: 'no-sensor', pin: 14 });
    expect(runtime.warnings).toContainEqual({ code: 'not-analog', pin: 9 });
    expect(runtime.serial).toBe('0\n');
  });
});

describe('Board Lab outputs', () => {
  test('PWM dims an LED and RGB channels mix a color', () => {
    const parts = [
      { id: 'led1', type: 'led', pin: 3, color: 'red', resistor: 220 },
      { id: 'rgb1', type: 'rgb', pins: { r: 9, g: 6, b: 5 } },
    ];
    const runtime = createRuntime();
    const { machine } = startSketch(`void setup() {
  pinMode(3, OUTPUT);
  pinMode(9, OUTPUT);
  pinMode(6, OUTPUT);
  pinMode(5, OUTPUT);
  analogWrite(3, 200);
  analogWrite(9, 255);
  analogWrite(6, 128);
  analogWrite(5, 0);
}
void loop() {
  delay(50);
}`, parts, runtime);
    expect(machine.waitUntil).toBe(50);
    const reading = computeBoardReadings(parts, runtime, 0);
    expect(reading.readings.led1.lit).toBe(true);
    expect(reading.readings.led1.brightness).toBeGreaterThan(0.2);
    expect(reading.readings.led1.brightness).toBeLessThan(1);
    expect(reading.readings.rgb1.lit).toBe(true);
    expect(reading.readings.rgb1.hex).toBe('#ff8000');
    close(reading.readings.rgb1.red, 1, 5);
    close(reading.readings.rgb1.green, 128 / 255, 5);
    expect(reading.warnings).toEqual([]);
  });

  test('an LED without a resistor warns about overcurrent', () => {
    const parts = [{ id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 0 }];
    const runtime = createRuntime();
    startSketch(`void setup() {
  pinMode(9, OUTPUT);
  digitalWrite(9, HIGH);
}
void loop() {
  delay(100);
}`, parts, runtime);
    const reading = computeBoardReadings(parts, runtime, 0);
    expect(reading.warnings).toContainEqual({ code: 'led-overcurrent', partId: 'led1' });
    expect(reading.readings.led1.lit).toBe(true);
    expect(reading.readings.led1.brightness).toBe(1);
  });

  test('servo attach/write drives the servo part and tone controls the buzzer', () => {
    const parts = [
      { id: 'srv1', type: 'servo', pin: 9 },
      { id: 'buz1', type: 'buzzer', pin: 8 },
      { id: 'mot1', type: 'motor', pin: 6 },
    ];
    const runtime = createRuntime();
    const { machine } = startSketch(`#include <Servo.h>
Servo arm;
void setup() {
  arm.attach(9);
  pinMode(6, OUTPUT);
  analogWrite(6, 128);
}
void loop() {
  arm.write(90);
  tone(8, 440, 40);
  delay(100);
  arm.write(180);
  noTone(8);
  analogWrite(6, 0);
  delay(100);
}`, parts, runtime);
    let reading = computeBoardReadings(parts, runtime, 0);
    expect(reading.readings.srv1).toMatchObject({ attached: true, angle: 90 });
    expect(reading.readings.buz1).toEqual({ active: true, freq: 440 });
    close(reading.readings.mot1.speed, 128 / 255, 5);
    expect(reading.warnings).toEqual([]);
    // Tone duration expires at 40 ms even while delay(100) is still waiting.
    expect(computeBoardReadings(parts, runtime, 50).readings.buz1.active).toBe(false);
    machine.advance(100);
    reading = computeBoardReadings(parts, runtime, 100);
    expect(reading.readings.srv1.angle).toBe(180);
    expect(reading.readings.buz1.active).toBe(false);
    expect(reading.readings.mot1.speed).toBe(0);
    expect(machine.waitUntil).toBe(200);
  });

  test('servo write before attach and invalid pins warn cleanly', () => {
    const runtime = createRuntime();
    startSketch(`#include <Servo.h>
Servo arm;
void setup() {
  arm.write(45);
  pinMode(99, OUTPUT);
  digitalWrite(99, HIGH);
  tone(99, 440);
  tone(8, 0);
}
void loop() {
  delay(20);
}`, [], runtime);
    expect(runtime.warnings).toContainEqual({ code: 'servo-no-attach' });
    expect(runtime.warnings.filter((w: any) => w.code === 'bad-pin').length).toBe(1);
  });

  test('built-in LED on pin 13 follows LED_BUILTIN', () => {
    const runtime = createRuntime();
    startSketch(`void setup() {
  pinMode(LED_BUILTIN, OUTPUT);
  digitalWrite(13, HIGH);
}
void loop() {
  delay(100);
}`, [], runtime);
    const reading = computeBoardReadings([], runtime, 0);
    expect(reading.builtin.lit).toBe(true);
    expect(reading.builtin.level).toBe(1);
  });
});

describe('Board Lab sketch parser and errors', () => {
  test('supports #define, user functions, for loops, else-if and return values', () => {
    const runtime = createRuntime();
    const { machine } = startSketch(`#include <Servo.h>
#define LED 9
#define HALF 25

int add(int a, int b) {
  return a + b;
}

void setup() {
  pinMode(LED, OUTPUT);
  if (add(2, 3) == 5) {
    digitalWrite(LED, HIGH);
  } else {
    digitalWrite(LED, LOW);
  }
  Serial.begin(9600);
  Serial.println(add(10, 5));
}
void loop() {
  for (int i = 0; i < 2; i++) {
    delay(HALF);
  }
  digitalWrite(LED, LOW);
  delay(100);
}`, blinkParts(), runtime);
    expect(runtime.serial).toBe('15\n');
    expect(runtime.outputs[9]).toBe(255);
    expect(machine.waitUntil).toBe(25);
    machine.advance(25);
    expect(machine.waitUntil).toBe(50);
    machine.advance(50);
    expect(runtime.outputs[9]).toBe(0);
    expect(machine.waitUntil).toBe(150);
  });

  test('compile errors carry helpful line numbers', () => {
    expect(() => compileSketch('void setup() {}')).toThrow(SketchError);
    expect(() => compileSketch('void setup() {}\n')).toThrow(/Define void loop/);
    expect(() => compileSketch('struct P { int x; };\nvoid loop() {}')).toThrow(/"struct" is not supported/);
    expect(() => compileSketch('void f(int &x) {}\nvoid loop() {}')).toThrow(/Reference parameters/);
    expect(() => compileSketch('void loop() {\n  int x = ;\n}')).toThrow(SketchError);
    expect(() => compileSketch('Servo arm = 5;\nvoid loop() {}')).toThrow(/Declare a Servo/);
    try {
      compileSketch('void loop() {\n  int x = ;\n}');
    } catch (error: any) {
      expect(error.line).toBe(2);
    }
  });

  test('runtime errors report line numbers and stop execution', () => {
    try {
      startSketch('void loop() {\n  digitalWrite(NOPE, HIGH);\n  delay(10);\n}', []);
      throw new Error('should have thrown');
    } catch (error: any) {
      expect(error).toBeInstanceOf(SketchError);
      expect(error.message).toMatch(/Unknown name "NOPE"/);
      expect(error.line).toBe(2);
    }
    try {
      startSketch('void loop() {\n  int x = 1 / 0;\n}', []);
      throw new Error('should have thrown');
    } catch (error: any) {
      expect(error).toBeInstanceOf(SketchRuntimeError);
      expect(error.message).toMatch(/Division by zero/);
      expect(error.line).toBe(2);
    }
    expect(() => startSketch('int f(int n) {\n  return f(n + 1);\n}\nvoid loop() {\n  f(0);\n}', [])).toThrow(/Too many nested calls/);
    expect(() => startSketch('void loop() {\n  break;\n}', [])).toThrow(/break\/continue/);
  });

  test('a while loop without delay hands the frame back', () => {
    expect(() => startSketch('void loop() {\n  while (true) {\n  }\n}', [])).not.toThrow();
  });

  test('a loop with millis() and no delay still yields between frames', () => {
    const runtime = createRuntime();
    const { machine } = startSketch(`int last = 0;
void setup() {
  pinMode(9, OUTPUT);
  Serial.begin(9600);
}
void loop() {
  if (millis() - last >= 100) {
    digitalWrite(9, !digitalRead(9));
    Serial.println(millis());
    last = millis();
  }
}`, blinkParts(), runtime);
    // The clock starts at 0, so the first slice ends before the first toggle.
    expect(runtime.outputs[9] ?? 0).toBe(0);
    expect(runtime.serial).toBe('');
    machine.advance(101);
    expect(runtime.outputs[9]).toBe(255);
    expect(runtime.serial).toBe('100\n');
    machine.advance(150);
    // The next toggle is due at 200 ms.
    expect(runtime.outputs[9]).toBe(255);
    machine.advance(202);
    expect(runtime.outputs[9]).toBe(0);
  });
});

describe('Board Lab presets', () => {
  test('every preset has valid pins, compiles, and runs for three seconds without warnings', () => {
    expect(BOARD_PRESET_IDS).toEqual(['blink', 'button', 'fade', 'night-light', 'knob-servo', 'melody', 'rgb-mixer', 'temp-alarm', 'distance', 'weather', 'rainbow', 'serial-led', 'plant-alarm', 'motion-alarm', 'seven-counter', 'stepper-sweep', 'blank']);
    expect(DEFAULT_BOARD_PRESET).toBe('blink');
    for (const preset of BOARD_PRESETS) {
      expect(preset.parts.length).toBeLessThanOrEqual(BOARD_MAX_PARTS);
      const pins = new Set<number>();
      for (const part of preset.parts) {
        for (const entry of partPins(part)) {
          expect(pins.has(entry.pin)).toBe(false);
          pins.add(entry.pin);
        }
      }
      const runtime = createRuntime();
      const copy = boardPresetCopy(preset.id) as any;
      expect(copy.presetId).toBe(preset.id);
      expect(copy.parts).not.toBe(preset.parts);
      expect(() => compileSketch(preset.code)).not.toThrow();
      expect(() => runSketchFor(preset.code, copy.parts, runtime, 3000)).not.toThrow();
      const reading = computeBoardReadings(copy.parts, runtime, 3000);
      expect(reading.warnings).toEqual([]);
      expect(runtime.warnings).toEqual([]);
    }
    expect(getBoardPreset('nope')).toBeNull();
    expect(boardPresetCopy('nope')).toBeNull();
  });

  test('preset readings show their intended effects', () => {
    // Night light: dim light turns the LED on; bright light turns it off.
    let parts = cloneParts(getBoardPreset('night-light').parts);
    let runtime = createRuntime();
    let machine = createSketchMachine(compileSketch(getBoardPreset('night-light').code), createBoardIO(parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(parts, runtime, 0).readings.led1.lit).toBe(true);
    expect(runtime.serial).toBe('Light: 205\n');
    parts[0].light = 0.8;
    machine.advance(400);
    expect(runtime.serial).toBe('Light: 205\nLight: 818\n');
    expect(computeBoardReadings(parts, runtime, 400).readings.led1.lit).toBe(false);

    // Knob servo: center knob maps to 90 degrees.
    parts = cloneParts(getBoardPreset('knob-servo').parts);
    runtime = createRuntime();
    machine = createSketchMachine(compileSketch(getBoardPreset('knob-servo').code), createBoardIO(parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(parts, runtime, 0).readings.srv1).toMatchObject({ attached: true, angle: 90 });
    expect(runtime.serial).toBe('Angle: 90\n');
    parts[0].position = 1;
    machine.advance(150);
    expect(computeBoardReadings(parts, runtime, 150).readings.srv1.angle).toBe(180);

    // RGB mixer: three knobs mix the LED color.
    parts = cloneParts(getBoardPreset('rgb-mixer').parts);
    runtime = createRuntime();
    machine = createSketchMachine(compileSketch(getBoardPreset('rgb-mixer').code), createBoardIO(parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(parts, runtime, 0).readings.rgb1.hex).toBe('#cb5926');
    expect(runtime.serial).toBe('RGB 203, 89, 38\n');

    // Temperature alarm: 35 °C is above the 30 °C threshold and lights the LED.
    parts = cloneParts(getBoardPreset('temp-alarm').parts);
    runtime = createRuntime();
    machine = createSketchMachine(compileSketch(getBoardPreset('temp-alarm').code), createBoardIO(parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(parts, runtime, 0).readings.led1.lit).toBe(true);
    expect(runtime.serial).toBe('Temp: 35.04 C\n');
    parts[0].celsius = 20;
    machine.advance(500);
    expect(computeBoardReadings(parts, runtime, 500).readings.led1.lit).toBe(false);

    // Melody: tone starts at 262 Hz and expires after its duration.
    parts = cloneParts(getBoardPreset('melody').parts);
    runtime = createRuntime();
    machine = createSketchMachine(compileSketch(getBoardPreset('melody').code), createBoardIO(parts, runtime));
    machine.start(0);
    expect(computeBoardReadings(parts, runtime, 0).readings.buz1).toEqual({ active: true, freq: 262 });
    expect(computeBoardReadings(parts, runtime, 300).readings.buz1.active).toBe(false);
    machine.advance(350);
    expect(computeBoardReadings(parts, runtime, 350).readings.buz1).toEqual({ active: true, freq: 330 });
  });

  test('English and Korean copy includes every board preset and warning', () => {
    expect(Object.keys(STRINGS.en).sort()).toEqual(Object.keys(STRINGS.ko).sort());
    for (const table of [STRINGS.en, STRINGS.ko]) {
      for (const preset of BOARD_PRESETS) {
        for (const key of [preset.nameKey, preset.chipKey, preset.descKey]) expect(table[key]).toBeTruthy();
      }
      for (const type of BOARD_PART_TYPES) expect(table[`board.part.${type}`]).toBeTruthy();
      for (const code of ['bad-pin', 'not-output', 'no-pwm', 'floating-input', 'not-analog', 'no-sensor', 'servo-no-attach', 'led-overcurrent', 'bad-mode', 'no-echo', 'no-dht', 'no-pixels', 'no-lcd', 'lcd-address']) {
        expect(table[`board.warn.${code}`]).toBeTruthy();
      }
    }
  });
});
