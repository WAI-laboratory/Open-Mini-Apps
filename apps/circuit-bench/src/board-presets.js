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
  int angle = round(map(raw, 0, 1023, 0, 180));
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
  int r = round(map(analogRead(A0), 0, 1023, 0, 255));
  int g = round(map(analogRead(A1), 0, 1023, 0, 255));
  int b = round(map(analogRead(A2), 0, 1023, 0, 255));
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
