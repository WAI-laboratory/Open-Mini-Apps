import {
  batteryLife,
  convertEnergy,
  convertPower,
  convertTorque,
  frequencyWavelength,
  ledResistor,
  nearestE24,
  ohmSolve,
  parseSI,
  resistorBands,
  voltageDivider,
} from '../../apps/electronics/src/electronics.js';

const close = (a, b, digits = 5) => expect(a).toBeCloseTo(b, digits);

describe('Electronics', () => {
  test('parses SI prefixes', () => {
    expect(parseSI('4.7k')).toBe(4700);
    expect(parseSI('20m')).toBe(0.02);
    expect(parseSI('2.2u')).toBeCloseTo(0.0000022, 12);
    expect(parseSI('1M')).toBe(1e6);
    expect(parseSI('1e3')).toBe(1000);
    expect(parseSI('abc')).toBeNaN();
  });

  test('Ohm law solves from two values', () => {
    expect(ohmSolve({ v: 12, r: 100 })).toEqual({ ok: true, values: { v: 12, r: 100, i: 0.12, p: 1.44 } });
    expect(ohmSolve({ i: 2, r: 5 })).toEqual({ ok: true, values: { i: 2, r: 5, v: 10, p: 20 } });
    expect(ohmSolve({ v: 10, i: 2 }).values.r).toBe(5);
    expect(ohmSolve({ v: 10, p: 20 }).values.i).toBe(2);
    expect(ohmSolve({ i: 2, p: 20 }).values.r).toBe(5);
    expect(ohmSolve({ r: 5, p: 20 }).values.v).toBe(10);
    expect(ohmSolve({ v: 10 })).toEqual({ ok: false, error: 'two' });
    expect(ohmSolve({ v: 10, r: 0 })).toEqual({ ok: false, error: 'two' });
  });

  test('resistor color bands', () => {
    expect(resistorBands(['brown', 'black', 'red', 'gold'])).toMatchObject({ ok: true, resistance: 1000, tolerance: 5 });
    expect(resistorBands(['brown', 'black', 'black', 'brown', 'brown'])).toMatchObject({ ok: true, resistance: 1000, tolerance: 1 });
    expect(resistorBands(['brown', 'black', 'black', 'brown', 'brown', 'brown'])).toMatchObject({ ok: true, resistance: 1000, tolerance: 1, tempCoefficient: 100 });
    expect(resistorBands(['brown', 'black']).ok).toBe(false);
  });

  test('nearest E24 and LED resistor', () => {
    expect(nearestE24(470)).toBe(470);
    expect(nearestE24(480)).toBe(470);
    const led = ledResistor({ supply: 5, forward: 2, currentMa: 20 });
    expect(led.ok).toBe(true);
    close(led.resistance, 150);
    expect(led.nearest).toBe(150);
    close(led.power, 0.06);
    expect(ledResistor({ supply: 2, forward: 2, currentMa: 20 }).ok).toBe(false);
  });

  test('voltage divider', () => {
    const divider = voltageDivider({ vin: 12, r1: 10000, r2: 4700 });
    close(divider.vout, 3.8367346939, 5);
    close(divider.current, 0.0008163265, 9);
  });

  test('battery, frequency and conversions', () => {
    close(batteryLife({ capacityMah: 2000, currentMa: 100 }).hours, 20);
    close(batteryLife({ capacityMah: 2000, currentMa: 100, efficiency: 0.8 }).hours, 16);
    const wave = frequencyWavelength({ frequencyHz: 100e6 });
    close(wave.wavelength, 2.99792458, 6);
    close(wave.period, 1e-8, 12);
    close(convertTorque(1).lbft, 0.7375621493, 8);
    close(convertPower(745.6998715822702).hp, 1, 8);
    close(convertEnergy(3.6e6).kwh, 1, 8);
  });
});
