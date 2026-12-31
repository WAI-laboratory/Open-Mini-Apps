/**
 * Starter sketches and virtual wiring for Board Lab. Each preset pairs a short
 * Arduino-style program with the parts it expects on the workbench.
 */
import { cloneParts } from './board.js';

export const BOARD_PRESETS = [
  {
    id: 'blink',
    icon: 'led',
    nameKey: 'board.preset.blink.name',
    chipKey: 'board.preset.blink.chip',
    descKey: 'board.preset.blink.desc',
    parts: [{ id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 220 }],
    code: `const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  digitalWrite(LED, HIGH);
  delay(500);
  digitalWrite(LED, LOW);
  delay(500);
}
`,
  },
  {
    id: 'button',
    icon: 'button',
    nameKey: 'board.preset.button.name',
    chipKey: 'board.preset.button.chip',
    descKey: 'board.preset.button.desc',
    parts: [
      { id: 'btn1', type: 'button', pin: 2 },
      { id: 'led1', type: 'led', pin: 9, color: 'green', resistor: 220 },
    ],
    code: `const int BUTTON = 2;
const int LED = 9;
int last = -1;

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int pressed = digitalRead(BUTTON) == LOW;
  digitalWrite(LED, pressed);
  if (pressed != last) {
    if (pressed) Serial.println("Button pressed");
    else Serial.println("Button released");
    last = pressed;
  }
  delay(30);
}
`,
  },
  {
    id: 'fade',
    icon: 'flow',
    nameKey: 'board.preset.fade.name',
    chipKey: 'board.preset.fade.chip',
    descKey: 'board.preset.fade.desc',
    parts: [{ id: 'led1', type: 'led', pin: 9, color: 'blue', resistor: 220 }],
    code: `const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
}

void loop() {
  for (int i = 0; i <= 255; i += 5) {
    analogWrite(LED, i);
    delay(20);
  }
  for (int i = 255; i >= 0; i -= 5) {
    analogWrite(LED, i);
    delay(20);
  }
}
`,
  },
  {
    id: 'night-light',
    icon: 'ldr',
    nameKey: 'board.preset.night-light.name',
    chipKey: 'board.preset.night-light.chip',
    descKey: 'board.preset.night-light.desc',
    parts: [
      { id: 'ldr1', type: 'ldr', pin: 15, light: 0.2 },
      { id: 'led1', type: 'led', pin: 9, color: 'yellow', resistor: 220 },
    ],
    code: `const int LIGHT = A1;
const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int light = analogRead(LIGHT);
  bool dark = light < 300;
  digitalWrite(LED, dark);
  Serial.print("Light: ");
  Serial.println(light);
  delay(400);
}
`,
  },
  {
    id: 'knob-servo',
    icon: 'servo',
    nameKey: 'board.preset.knob-servo.name',
    chipKey: 'board.preset.knob-servo.chip',
    descKey: 'board.preset.knob-servo.desc',
    parts: [
      { id: 'pot1', type: 'pot', pin: 14, position: 0.5 },
      { id: 'srv1', type: 'servo', pin: 9 },
    ],
    code: `#include <Servo.h>

Servo arm;
const int KNOB = A0;

void setup() {
  Serial.begin(9600);
  arm.attach(9);
}

void loop() {
  int raw = analogRead(KNOB);
  int angle = map(raw, 0, 1023, 0, 180);
  arm.write(angle);
  Serial.print("Angle: ");
  Serial.println(angle);
  delay(150);
}
`,
  },
  {
    id: 'melody',
    icon: 'buzzer',
    nameKey: 'board.preset.melody.name',
    chipKey: 'board.preset.melody.chip',
    descKey: 'board.preset.melody.desc',
    parts: [{ id: 'buz1', type: 'buzzer', pin: 8 }],
    code: `const int BUZZER = 8;

void setup() {
  Serial.begin(9600);
  Serial.println("Playing...");
}

void loop() {
  tone(BUZZER, 262, 300);
  delay(350);
  tone(BUZZER, 330, 300);
  delay(350);
  tone(BUZZER, 392, 300);
  delay(350);
  tone(BUZZER, 523, 450);
  delay(700);
  noTone(BUZZER);
  delay(500);
}
`,
  },
  {
    id: 'rgb-mixer',
    icon: 'rgb',
    nameKey: 'board.preset.rgb-mixer.name',
    chipKey: 'board.preset.rgb-mixer.chip',
    descKey: 'board.preset.rgb-mixer.desc',
    parts: [
      { id: 'rgb1', type: 'rgb', pins: { r: 9, g: 6, b: 5 } },
      { id: 'pot1', type: 'pot', pin: 14, position: 0.8 },
      { id: 'pot2', type: 'pot', pin: 15, position: 0.35 },
      { id: 'pot3', type: 'pot', pin: 16, position: 0.15 },
    ],
    code: `const int RED = 9;
const int GREEN = 6;
const int BLUE = 5;

void setup() {
  pinMode(RED, OUTPUT);
  pinMode(GREEN, OUTPUT);
  pinMode(BLUE, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int r = map(analogRead(A0), 0, 1023, 0, 255);
  int g = map(analogRead(A1), 0, 1023, 0, 255);
  int b = map(analogRead(A2), 0, 1023, 0, 255);
  analogWrite(RED, r);
  analogWrite(GREEN, g);
  analogWrite(BLUE, b);
  Serial.print("RGB ");
  Serial.print(r);
  Serial.print(", ");
  Serial.print(g);
  Serial.print(", ");
  Serial.println(b);
  delay(200);
}
`,
  },
  {
    id: 'temp-alarm',
    icon: 'temp',
    nameKey: 'board.preset.temp-alarm.name',
    chipKey: 'board.preset.temp-alarm.chip',
    descKey: 'board.preset.temp-alarm.desc',
    parts: [
      { id: 'tmp1', type: 'temp', pin: 16, celsius: 35 },
      { id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 330 },
    ],
    code: `const int SENSOR = A2;
const int LED = 9;

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int raw = analogRead(SENSOR);
  float volts = raw * 5.0 / 1023.0;
  float tempC = (volts - 0.5) * 100.0;
  Serial.print("Temp: ");
  Serial.print(tempC);
  Serial.println(" C");
  digitalWrite(LED, tempC > 30);
  delay(500);
}
`,
  },
  {
    id: 'distance',
    icon: 'sonar',
    nameKey: 'board.preset.distance.name',
    chipKey: 'board.preset.distance.chip',
    descKey: 'board.preset.distance.desc',
    parts: [
      { id: 'son1', type: 'sonar', pins: { trig: 7, echo: 8 }, distance: 60 },
      { id: 'buz1', type: 'buzzer', pin: 3 },
    ],
    code: `const int TRIG = 7;
const int ECHO = 8;
const int BUZZER = 3;

long readDistance() {
  digitalWrite(TRIG, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG, LOW);
  return pulseIn(ECHO, HIGH) * 0.0343 / 2;
}

void setup() {
  pinMode(TRIG, OUTPUT);
  pinMode(ECHO, INPUT);
  Serial.begin(9600);
}

void loop() {
  long cm = readDistance();
  Serial.print("Distance: ");
  Serial.println(cm);
  if (cm < 100) {
    tone(BUZZER, 880, 60);
  }
  delay(constrain(cm * 8, 80, 800));
}
`,
  },
  {
    id: 'weather',
    icon: 'lcd',
    nameKey: 'board.preset.weather.name',
    chipKey: 'board.preset.weather.chip',
    descKey: 'board.preset.weather.desc',
    parts: [
      { id: 'dht1', type: 'dht', pin: 2, celsius: 24, humidity: 55 },
      { id: 'lcd1', type: 'lcd', pins: { sda: 18, scl: 19 } },
    ],
    code: `#include <DHT.h>
#include <LiquidCrystal_I2C.h>

#define DHTPIN 2

DHT dht(DHTPIN, DHT22);
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  dht.begin();
  lcd.init();
  lcd.backlight();
}

void loop() {
  float temp = dht.readTemperature();
  float humidity = dht.readHumidity();

  lcd.clear();
  lcd.print("Temp: ");
  lcd.print(temp, 1);
  lcd.print(" C");
  lcd.setCursor(0, 1);
  lcd.print("Humidity: ");
  lcd.print(humidity, 0);
  lcd.print("%");
  delay(1000);
}
`,
  },
  {
    id: 'rainbow',
    icon: 'pixels',
    nameKey: 'board.preset.rainbow.name',
    chipKey: 'board.preset.rainbow.chip',
    descKey: 'board.preset.rainbow.desc',
    parts: [
      { id: 'pix1', type: 'pixels', pin: 6 },
    ],
    code: `#include <Adafruit_NeoPixel.h>

const int COUNT = 8;
Adafruit_NeoPixel strip(COUNT, 6, NEO_GRB + NEO_KHZ800);

const byte COLORS[][3] = {
  {255, 40, 40}, {255, 140, 0}, {255, 220, 0}, {0, 200, 80},
  {0, 160, 255}, {70, 70, 255}, {190, 60, 255}
};
const int COLOR_COUNT = sizeof(COLORS) / sizeof(COLORS[0]);
int offset = 0;

void setup() {
  strip.begin();
  strip.setBrightness(200);
}

void loop() {
  for (int i = 0; i < COUNT; i++) {
    int c = (i + offset) % COLOR_COUNT;
    strip.setPixelColor(i, strip.Color(COLORS[c][0], COLORS[c][1], COLORS[c][2]));
  }
  strip.show();
  offset++;
  delay(150);
}
`,
  },
  {
    id: 'serial-led',
    icon: 'terminal',
    nameKey: 'board.preset.serial-led.name',
    chipKey: 'board.preset.serial-led.chip',
    descKey: 'board.preset.serial-led.desc',
    parts: [
      { id: 'led1', type: 'led', pin: 9, color: 'green', resistor: 220 },
    ],
    code: `const int LED = 9;
char mode = '0';

void setup() {
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
  Serial.println("Send 1, 0 or b");
}

void loop() {
  if (Serial.available() > 0) {
    char c = Serial.read();
    if (c == '1' || c == '0' || c == 'b') {
      mode = c;
      Serial.print("Mode: ");
      Serial.println(mode);
    }
  }

  switch (mode) {
    case '1':
      digitalWrite(LED, HIGH);
      break;
    case 'b':
      digitalWrite(LED, millis() / 250 % 2);
      break;
    default:
      digitalWrite(LED, LOW);
  }
  delay(10);
}
`,
  },
  {
    id: 'plant-alarm',
    icon: 'soil',
    nameKey: 'board.preset.plant-alarm.name',
    chipKey: 'board.preset.plant-alarm.chip',
    descKey: 'board.preset.plant-alarm.desc',
    parts: [
      { id: 'soil1', type: 'soil', pin: 14, moisture: 0.25 },
      { id: 'rly1', type: 'relay', pin: 7 },
    ],
    code: `const int SOIL = A0;
const int RELAY = 7;

void setup() {
  pinMode(RELAY, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  int moisture = analogRead(SOIL);
  bool dry = moisture < 350;
  digitalWrite(RELAY, dry);
  Serial.print("Moisture: ");
  Serial.print(moisture);
  Serial.print("  Pump: ");
  Serial.println(dry ? "ON" : "OFF");
  delay(400);
}
`,
  },
  {
    id: 'motion-alarm',
    icon: 'pir',
    nameKey: 'board.preset.motion-alarm.name',
    chipKey: 'board.preset.motion-alarm.chip',
    descKey: 'board.preset.motion-alarm.desc',
    parts: [
      { id: 'pir1', type: 'pir', pin: 2 },
      { id: 'buz1', type: 'buzzer', pin: 8 },
      { id: 'led1', type: 'led', pin: 9, color: 'red', resistor: 220 },
    ],
    code: `const int PIR = 2;
const int BUZZER = 8;
const int LED = 9;
bool last = false;

void setup() {
  pinMode(PIR, INPUT);
  pinMode(LED, OUTPUT);
  Serial.begin(9600);
}

void loop() {
  bool motion = digitalRead(PIR) == HIGH;
  digitalWrite(LED, motion);
  if (motion) {
    tone(BUZZER, 880, 80);
  } else {
    noTone(BUZZER);
  }
  if (motion != last) {
    Serial.println(motion ? "Motion!" : "Clear");
    last = motion;
  }
  delay(100);
}
`,
  },
  {
    id: 'seven-counter',
    icon: 'seg7',
    nameKey: 'board.preset.seven-counter.name',
    chipKey: 'board.preset.seven-counter.chip',
    descKey: 'board.preset.seven-counter.desc',
    parts: [
      { id: 'btn1', type: 'button', pin: 2 },
      { id: 'seg1', type: 'seg7', pins: { data: 4, clock: 5, latch: 6 } },
    ],
    code: `const int BUTTON = 2;
const int DATA = 4;
const int CLOCK = 5;
const int LATCH = 6;

const byte DIGITS[10] = {
  0x3F, 0x06, 0x5B, 0x4F, 0x66,
  0x6D, 0x7D, 0x07, 0x7F, 0x6F
};
int count = 0;
bool wasPressed = false;

void showDigit(int value) {
  digitalWrite(LATCH, LOW);
  shiftOut(DATA, CLOCK, MSBFIRST, DIGITS[value]);
  digitalWrite(LATCH, HIGH);
}

void setup() {
  pinMode(BUTTON, INPUT_PULLUP);
  pinMode(DATA, OUTPUT);
  pinMode(CLOCK, OUTPUT);
  pinMode(LATCH, OUTPUT);
  showDigit(0);
}

void loop() {
  bool pressed = digitalRead(BUTTON) == LOW;
  if (pressed && !wasPressed) {
    count = (count + 1) % 10;
    showDigit(count);
  }
  wasPressed = pressed;
  delay(20);
}
`,
  },
  {
    id: 'stepper-sweep',
    icon: 'stepper',
    nameKey: 'board.preset.stepper-sweep.name',
    chipKey: 'board.preset.stepper-sweep.chip',
    descKey: 'board.preset.stepper-sweep.desc',
    parts: [
      { id: 'stp1', type: 'stepper', pins: { in1: 8, in2: 9, in3: 10, in4: 11 } },
    ],
    code: `#include <Stepper.h>

Stepper motor(2048, 8, 9, 10, 11);
int turns = 0;

void setup() {
  motor.setSpeed(12);
  Serial.begin(9600);
  Serial.println("Stepper ready");
}

void loop() {
  motor.step(512);
  turns++;
  Serial.print("Quarter turns: ");
  Serial.println(turns);
  delay(600);
}
`,
  },
  {
    id: 'blank',
    icon: 'blank',
    nameKey: 'board.preset.blank.name',
    chipKey: 'board.preset.blank.chip',
    descKey: 'board.preset.blank.desc',
    parts: [],
    code: `void setup() {
  Serial.begin(9600);
  Serial.println("Ready");
}

void loop() {
  // Add parts from the tray, then use their pins here.
  delay(500);
}
`,
  },
];

export const BOARD_PRESET_IDS = BOARD_PRESETS.map((preset) => preset.id);
export const DEFAULT_BOARD_PRESET = 'blink';

export function getBoardPreset(id) {
  return BOARD_PRESETS.find((preset) => preset.id === id) || null;
}

export function boardPresetCopy(id) {
  const preset = getBoardPreset(id);
  if (!preset) return null;
  return { presetId: preset.id, modified: false, code: preset.code, parts: cloneParts(preset.parts) };
}
