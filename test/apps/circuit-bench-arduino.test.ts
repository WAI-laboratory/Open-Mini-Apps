/**
 * Acceptance tests for plans/006-circuit-bench-arduino.md.
 * Expected values follow an
 * Arduino Uno (16-bit int, 32-bit long, integer division). Do not change them to make code pass.
 */
import * as board from '../../apps/circuit-bench/src/board.js';
import { SketchError, compileSketch, createSketchMachine } from '../../apps/circuit-bench/src/sketch.js';

const { computeBoardReadings, createBoardIO, createRuntime, sanitizeBoard } = board as any;
const FRAME = 1000 / 60;

function boot(code: string, parts: any[] = [], runtime: any = createRuntime()) {
  const machine: any = createSketchMachine(compileSketch(code), createBoardIO(parts, runtime));
  machine.start(0);
  return { machine, runtime, parts };
}

/** Same calls as the requestAnimationFrame clock in board-view.js. */
function play(session: any, frames: number, from = 0) {
  for (let i = from + 1; i <= from + frames; i += 1) {
    const now = i * FRAME;
    if (session.machine.poll) session.machine.poll(now);
    if (session.machine.ready(now)) session.machine.advance(now);
  }
  return session;
}

const wrap = (body: string, globals = '') =>
  `${globals}\nvoid setup() {\n  Serial.begin(9600);\n  ${body}\n}\nvoid loop() {\n  delay(1000);\n}\n`;
const serialOf = (body: string, globals = '', parts: any[] = []) => play(boot(wrap(body, globals), parts), 30).runtime.serial;

describe('P1 numbers behave like an Uno', () => {
  test.each([
    ['int x = 7 / 2; Serial.print(x);', '3'],
    ['Serial.print(7 / 2);', '3'],
    ['Serial.print(-7 / 2);', '-3'],
    ['Serial.print(7 / 2.0);', '3.50'],
    ['float f = 3; Serial.print(f);', '3.00'],
    ['float f = 7 / 2; Serial.print(f);', '3.00'],
    ['Serial.print(3.14159, 1);', '3.1'],
    ['Serial.print(3.14159, 4);', '3.1416'],
    ['int x = 3.9; Serial.print(x);', '3'],
    ['int x = 5; x /= 2; Serial.print(x);', '2'],
    ['int x = 5; x *= 1.5; Serial.print(x);', '7'],
    ['Serial.print(map(512, 0, 1023, 0, 255));', '127'],
    ['byte b = 255; b++; Serial.print(b);', '0'],
    ['uint8_t b = 0; b--; Serial.print(b);', '255'],
    ['int b = 32767; b++; Serial.print(b);', '-32768'],
    ['unsigned long b = 0; b--; Serial.print(b);', '4294967295'],
    ['long x = 100000L; Serial.print(x);', '100000'],
    ['unsigned long x = 1000UL; Serial.print(x);', '1000'],
    ['bool b = 5; Serial.print(b);', '1'],
    ['Serial.print((int)3.7);', '3'],
    ['Serial.print(int(3.7));', '3'],
    ['Serial.print((float)7 / 2);', '3.50'],
    ['float a = -3.5; Serial.print(abs(a));', '3.50'],
    ['Serial.print(max(2, 9));', '9'],
    ['Serial.print(sqrt(16));', '4.00'],
    ['Serial.print(0b101);', '5'],
    ['Serial.print(B101);', '5'],
  ])('%s', (body, expected) => expect(serialOf(body)).toBe(expected));
});

describe('P1 language', () => {
  test.each([
    ['Serial.print(5 & 3 | 8);', '', '9'],
    ['Serial.print(1 << 3);', '', '8'],
    ['Serial.print(6 ^ 3);', '', '5'],
    ['Serial.print(~0);', '', '-1'],
    ['int x = 1; x <<= 2; x |= 1; Serial.print(x);', '', '5'],
    ['Serial.print(bitRead(5, 2));', '', '1'],
    ['Serial.print(p[1]);', 'int p[] = {2, 3, 4};', '3'],
    ['p[1] += 5; p[0]++; Serial.print(p[0] + p[1]);', 'int p[3] = {2, 3};', '11'],
    ['Serial.print(m[1][0]);', 'const int m[2][2] = {{1, 2}, {3, 4}};', '3'],
    ['Serial.print(sizeof(a) / sizeof(a[0]));', 'int a[4];', '4'],
    ['fill(a, 3); Serial.print(a[2]);', 'int a[3];\nvoid fill(int xs[], int n) { for (int i = 0; i < n; i++) xs[i] = i * 10; }', '20'],
    ['Serial.print(m);', 'char m[] = "hi";', 'hi'],
    ['Serial.print(m);', 'const char* m = "hey";', 'hey'],
    ['switch (2) { case 1: Serial.print("a"); break; case 2: Serial.print("b"); case 3: Serial.print("c"); break; default: Serial.print("d"); }', '', 'bc'],
    ['switch (9) { case 1: Serial.print("a"); break; default: Serial.print("d"); }', '', 'd'],
    ['for (int i = 0; i < 3; i++) { switch (i) { case 1: continue; } Serial.print(i); }', '', '02'],
    ['int i = 0; do { i++; } while (i < 3); Serial.print(i);', '', '3'],
    ['for (int i = 0, j = 3; i < j; i++, j--) Serial.print(i);', '', '01'],
    ['next(); next(); Serial.print(next());', 'int next() { static int n = 0; n++; return n; }', '3'],
    ['Serial.print(x);', 'volatile int x = 1;', '1'],
    ['Serial.print(ON);', 'enum Mode { OFF, ON, AUTO = 7 };', '1'],
    ['Mode m = AUTO; Serial.print(m);', 'enum Mode { OFF, ON, AUTO = 7 };', '7'],
    ['f();', 'void f();\nvoid f() { Serial.print(1); }', '1'],
    ['LOG(N * 2);', '#define LOG Serial.print\n#define N 5 // five', '10'],
    ['Serial.print(X);', '#ifdef NOPE\nint X = 1;\n#else\nint X = 2;\n#endif', '2'],
    ["char c = 'a'; Serial.print(c);", '', 'a'],
    ["char c = 'a'; c++; Serial.print(c);", '', 'b'],
    ["int d = '7' - '0'; Serial.print(d);", '', '7'],
    ['Serial.print(F("flash"));', '', 'flash'],
    ['String a = "abc"; Serial.print(a.length());', '', '3'],
    ['Serial.print(String(5) + "x" + String(2.5, 1));', '', '5x2.5'],
    ['String a = " On "; a.trim(); a.toLowerCase(); if (a == "on") Serial.print(a.indexOf("n"));', '', '1'],
    ['String a = "12,34"; Serial.print(a.substring(3).toInt() + 1);', '', '35'],
    ['Serial.print(sin(0) + cos(0));', '', '1.00'],
    ['int x = 1; { int x = 2; } Serial.print(x);', '', '1'],
  ])('%s', (body, globals, expected) => expect(serialOf(body, globals)).toBe(expected));

  test('mistakes that a real compiler reports are caught before running', () => {
    const compile = (body: string, globals = '') => () => compileSketch(wrap(body, globals));
    expect(compile('if (false) { foo = 1; }')).toThrow(/Unknown name "foo"/);
    expect(compile('if (false) { blnk(); }')).toThrow(/Unknown function "blnk\(\)"/);
    expect(compile('x = 2;', 'const int x = 1;')).toThrow(SketchError);
    expect(compile('int x = 1; int x = 2;')).toThrow(SketchError);
    expect(compile('f(1);', 'void f(int a, int b) {}')).toThrow(SketchError);
    expect(compile('int x = SQ(3);', '#define SQ(x) ((x) * (x))')).toThrow(/#define/);
  });

  test('an array index outside the array stops with its line number', () => {
    expect.assertions(2);
    try {
      boot('int p[2];\nvoid loop() {\n  p[2] = 1;\n  delay(10);\n}');
    } catch (error: any) {
      expect(error.message).toMatch(/index/i);
      expect(error.line).toBe(3);
    }
  });
});

describe('P2 time', () => {
  test('delay() shorter than one frame keeps its rate', () => {
    const { runtime } = play(boot('int n = 0;\nvoid loop() {\n  n++;\n  Serial.println(n);\n  delay(5);\n}'), 600);
    const count = Number(runtime.serial.trim().split('\n').pop());
    expect(count).toBeGreaterThanOrEqual(1990);
    expect(count).toBeLessThanOrEqual(2001);
  });

  test('waiting on millis() without delay() finishes', () => {
    expect(serialOf('unsigned long t = millis(); while (millis() - t < 100) {} Serial.print("ok");')).toBe('ok');
  });

  test('an endless loop never throws and never blocks the page', () => {
    const session = boot('void loop() {\n  while (true) {\n  }\n}');
    const started = Date.now();
    expect(() => play(session, 60)).not.toThrow();
    expect(Date.now() - started).toBeLessThan(1500);
  });

  test('deep recursion shares the frame and still finishes', () => {
    const fib = 'int fib(int n) { if (n < 2) return n; return fib(n - 1) + fib(n - 2); }';
    expect(play(boot(wrap('Serial.print(fib(18));', fib)), 120).runtime.serial).toBe('2584');
  });

  test('an interrupt runs while the sketch is inside delay()', () => {
    const session = boot(
      'void hit() { digitalWrite(13, HIGH); }\nvoid setup() {\n  pinMode(13, OUTPUT);\n  pinMode(2, INPUT_PULLUP);\n  attachInterrupt(digitalPinToInterrupt(2), hit, FALLING);\n}\nvoid loop() { delay(5000); }',
      [{ id: 'btn1', type: 'button', pin: 2, wiring: 'gnd' }],
    );
    play(session, 5);
    expect(session.runtime.outputs[13] || 0).toBe(0);
    session.runtime.pressed.btn1 = true;
    play(session, 1, 5);
    expect(session.runtime.outputs[13]).toBe(255);
  });
});

describe('P2 pins and serial', () => {
  const readTwo = 'void setup() { pinMode(2, INPUT); }\nvoid loop() { Serial.print(digitalRead(2)); delay(100); }';

  test('a button wired to 5V with a pull-down reads HIGH when pressed', () => {
    const session = boot(readTwo, [{ id: 'btn1', type: 'button', pin: 2, wiring: '5v' }]);
    session.runtime.pressed.btn1 = true;
    session.machine.advance(100);
    expect(session.runtime.serial).toBe('01');
    expect(session.runtime.warnings).toEqual([]);
  });

  test('saved boards without wiring keep the 1.0.0 behavior', () => {
    const clean = sanitizeBoard({ code: '', parts: [{ id: 'btn1', type: 'button', pin: 2 }] });
    expect(clean.parts[0].wiring).toBe('gnd');
  });

  test('D10-D13, A4, A5 and analog channel numbers work', () => {
    const runtime = boot(
      wrap('pinMode(10, OUTPUT); analogWrite(10, 90); pinMode(12, OUTPUT); digitalWrite(12, HIGH); Serial.print(analogRead(A5)); Serial.print(analogRead(5));'),
      [{ id: 'pot1', type: 'pot', pin: 19, position: 1 }],
    ).runtime;
    expect(runtime.outputs[10]).toBe(90);
    expect(runtime.outputs[12]).toBe(255);
    expect(runtime.serial).toBe('10231023');
    expect(runtime.warnings).toEqual([]);
  });

  test('typed serial input reaches the sketch', () => {
    const session = boot('void loop() {\n  if (Serial.available() > 0) {\n    char c = Serial.read();\n    Serial.print(c);\n    Serial.print("|");\n    Serial.print(Serial.parseInt());\n    Serial.print("|");\n    Serial.print(Serial.readStringUntil(\'\\n\'));\n    Serial.print("|");\n    Serial.print(Serial.read());\n  }\n  delay(10);\n}');
    (board as any).pushSerialInput(session.runtime, 'a42 go\n');
    play(session, 5);
    expect(session.runtime.serial).toBe('a|42| go|-1');
  });

  test('Serial.write sends one character and Servo reads back', () => {
    expect(serialOf('Serial.write(65);')).toBe('A');
    expect(serialOf('a.attach(9); a.write(90); Serial.print(a.read());', '#include <Servo.h>\nServo a;')).toBe('90');
  });
});

describe('P3 popular modules', () => {
  test('HC-SR04 echo time follows the distance', () => {
    const parts = [{ id: 'son1', type: 'sonar', pins: { trig: 7, echo: 8 }, distance: 100 }];
    const body = 'pinMode(7, OUTPUT); pinMode(8, INPUT); digitalWrite(7, LOW); delayMicroseconds(2); digitalWrite(7, HIGH); delayMicroseconds(10); digitalWrite(7, LOW); long us = pulseIn(8, HIGH); Serial.print(us * 0.0343 / 2);';
    expect(serialOf(body, '', parts)).toBe('100.00');
  });

  test('DHT22 returns the temperature and humidity on its card', () => {
    const parts = [{ id: 'dht1', type: 'dht', pin: 2, celsius: 24, humidity: 55 }];
    const body = 'dht.begin(); Serial.print(dht.readTemperature()); Serial.print(" "); Serial.print(dht.readHumidity());';
    expect(serialOf(body, '#include <DHT.h>\n#define DHTPIN 2\nDHT dht(DHTPIN, DHT22);', parts)).toBe('24.00 55.00');
  });

  test('NeoPixel colors change only after show()', () => {
    const parts = [{ id: 'pix1', type: 'pixels', pin: 6 }];
    const globals = '#include <Adafruit_NeoPixel.h>\nAdafruit_NeoPixel strip(8, 6, NEO_GRB + NEO_KHZ800);';
    const colors = (body: string) => {
      const { runtime } = boot(wrap(body, globals), parts);
      return computeBoardReadings(parts, runtime, 0).readings.pix1.colors;
    };
    const set = 'strip.begin(); strip.setPixelColor(1, strip.Color(255, 0, 16));';
    expect(colors(set)).toEqual(Array(8).fill('#000000'));
    expect(colors(`${set} strip.show();`)[1]).toBe('#ff0010');
  });

  test('16x2 LCD keeps two lines of sixteen characters', () => {
    const parts = [{ id: 'lcd1', type: 'lcd', pins: { sda: 18, scl: 19 } }];
    const globals = '#include <Wire.h>\n#include <LiquidCrystal_I2C.h>\nLiquidCrystal_I2C lcd(0x27, 16, 2);';
    const { runtime } = boot(wrap('lcd.init(); lcd.backlight(); lcd.print("Hello"); lcd.setCursor(2, 1); lcd.print(7 / 2);', globals), parts);
    const reading = computeBoardReadings(parts, runtime, 0).readings.lcd1;
    expect(reading.lines).toEqual(['Hello           ', '  3             ']);
    expect(reading.backlight).toBe(true);
  });
});
