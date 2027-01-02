import {
  batteryLife,
  batteryProfileLife,
  convertEnergy,
  convertPower,
  convertTorque,
  frequencyWavelength,
  ledResistor,
  nearestE24,
  ohmSolve,
  parseSI,
  pcbTraceWidth,
  resistorBands,
  rfFromDbm,
  rfFromReturnLoss,
  rfFromSwr,
  voltageDivider,
  voltageDrop,
} from '../../apps/electronics/src/electronics.js';
import { STRINGS } from '../../apps/electronics/src/strings.js';

const LOCALES = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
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

  test('IPC-2221 trace width', () => {
    const external = pcbTraceWidth({ current: 1, deltaT: 10, copperOz: 1, layer: 'external' });
    expect(external.ok).toBe(true);
    close(external.areaMil2, 16.2960013472, 6);
    close(external.widthMil, 11.8258355205, 6);
    close(external.widthMm, 0.3003762222, 6);
    close(external.areaMm2, 0.0105135282, 8);
    expect(external.outsideRange).toBe(false);

    const internal = pcbTraceWidth({ current: 1, deltaT: 10, copperOz: 1, layer: 'internal' });
    close(internal.widthMm, 0.7814106717, 6);
    close(internal.widthMm / external.widthMm, 2 ** (1 / 0.725), 6);

    const thicker = pcbTraceWidth({ current: 1, deltaT: 10, copperOz: 2, layer: 'external' });
    close(thicker.widthMm, external.widthMm / 2, 8);
    expect(pcbTraceWidth({ current: 40, deltaT: 10, copperOz: 1, layer: 'external' }).outsideRange).toBe(true);
    expect(pcbTraceWidth({ current: 20, deltaT: 10, copperOz: 1, layer: 'internal' }).outsideRange).toBe(true);
    expect(pcbTraceWidth({ current: 1, deltaT: 5, copperOz: 1, layer: 'external' }).outsideRange).toBe(true);
    expect(pcbTraceWidth({ current: 0, deltaT: 10 }).ok).toBe(false);
    expect(pcbTraceWidth({ current: 1, deltaT: 10, layer: 'both' }).ok).toBe(false);
  });

  test('battery life from a load profile', () => {
    const solved = batteryProfileLife({
      capacityMah: 2000,
      bufferPercent: 20,
      states: [
        { currentMa: 0.05, hours: 23.5 },
        { currentMa: 80, hours: 0.5 },
      ],
    });
    expect(solved.ok).toBe(true);
    close(solved.dailyMah, 41.175);
    close(solved.averageCurrentMa, 1.715625);
    close(solved.usableMah, 1600);
    close(solved.days, 38.8585306618, 5);
    close(solved.hours, 932.6047358834, 4);

    expect(batteryProfileLife({ capacityMah: 2000, states: [] })).toEqual({ ok: false, error: 'noLoad' });
    expect(batteryProfileLife({ capacityMah: 2000, states: [{ currentMa: 0, hours: 24 }] })).toEqual({ ok: false, error: 'noLoad' });
    expect(batteryProfileLife({ capacityMah: 2000, states: [{ currentMa: 10, hours: 25 }] })).toEqual({ ok: false, error: 'hours' });
    expect(batteryProfileLife({ capacityMah: 2000, bufferPercent: 100, states: [{ currentMa: 10, hours: 1 }] }).ok).toBe(false);
    expect(batteryProfileLife({ capacityMah: 2000, states: [{ currentMa: -1, hours: 1 }] }).ok).toBe(false);
  });

  test('AWG wire resistance and voltage drop', () => {
    const drop = voltageDrop({ awg: 20, lengthM: 10, currentA: 1, voltageV: 12, roundTrip: true });
    expect(drop.ok).toBe(true);
    close(drop.diameterMm, 0.8118209704, 6);
    close(drop.areaMm2, 0.5176192419, 6);
    close(drop.ohmsPerMeter, 0.0333082672, 6);
    close(drop.resistance, 0.6661653433, 6);
    close(drop.dropV, 0.6661653433, 6);
    close(drop.dropPercent, 5.5513778609, 4);
    close(drop.loadVoltage, 11.3338346567, 6);
    expect(drop.recommendedAwg).toBe(17);

    const oneWay = voltageDrop({ awg: 20, lengthM: 10, currentA: 1, voltageV: 12, roundTrip: false });
    close(oneWay.resistance, drop.resistance / 2, 8);
    expect(voltageDrop({ awg: 41, lengthM: 1, currentA: 1, voltageV: 12 })).toEqual({ ok: false, error: 'awg' });
    expect(voltageDrop({ awg: 20, lengthM: 0, currentA: 1, voltageV: 12 }).ok).toBe(false);
    expect(voltageDrop({ awg: 20, lengthM: 10, currentA: 1, voltageV: 12, roundTrip: true, targetDropPercent: 2 }).recommendedAwg).toBe(15);
  });

  test('RF power and mismatch conversions', () => {
    const rf = rfFromDbm(30, 50);
    expect(rf.ok).toBe(true);
    close(rf.mw, 1000);
    close(rf.watts, 1);
    close(rf.dbw, 3);
    close(rf.vrms, Math.sqrt(50), 8);
    close(rf.vpp, 20, 8);

    const zero = rfFromDbm(0, 50);
    close(zero.mw, 1);
    close(zero.vrms, Math.sqrt(0.05), 8);
    close(rfFromDbm(30, 75).vrms, Math.sqrt(75), 8);
    expect(rfFromDbm(0, 0).ok).toBe(false);

    const swr = rfFromSwr(2, 50);
    expect(swr.ok).toBe(true);
    close(swr.gamma, 1 / 3, 8);
    close(swr.swr, 2, 8);
    close(swr.returnLossDb, 9.5424250944, 6);
    close(swr.reflectedPowerPercent, 11.1111111111, 6);
    close(swr.mismatchLossDb, 0.5115252245, 6);

    const matched = rfFromSwr(1, 50);
    expect(matched.returnLossDb).toBe(Infinity);
    close(matched.mismatchLossDb, 0);
    close(matched.reflectedPowerPercent, 0);

    const rl = rfFromReturnLoss(10, 50);
    expect(rl.ok).toBe(true);
    close(rl.gamma, 0.316227766, 8);
    close(rl.swr, 1.9249505911, 6);
    close(rl.reflectedPowerPercent, 10, 8);
    close(rl.mismatchLossDb, 0.4575749056, 6);

    expect(rfFromSwr(0.9).ok).toBe(false);
    expect(rfFromReturnLoss(0).ok).toBe(false);
  });

  test('all locales share the same keys and manifest metadata', () => {
    expect(Object.keys(STRINGS).sort()).toEqual([...LOCALES].sort());
    const tables = STRINGS as Record<string, Record<string, string>>;
    const keys = Object.keys(tables.en).sort();
    const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const code of LOCALES) {
      expect(Object.keys(tables[code]).sort()).toEqual(keys);
      for (const key of keys) {
        expect(tables[code][key].trim().length).toBeGreaterThan(0);
        expect(vars(tables[code][key])).toEqual(vars(tables.en[key]));
      }
    }
    for (const key of ['pcb', 'powerTools', 'rf', 'hoursTotal', 'awg', 'rfMismatch', 'pcbOutside', 'wireNote']) {
      expect(tables.en[key]).toBeTruthy();
      expect(tables.ko[key]).toBeTruthy();
    }

    const manifest = require('../../apps/electronics/miniapp.json');
    expect(manifest.version).toBe('1.1.0');
    for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
      expect(Object.keys(manifest[field]).sort()).toEqual([...LOCALES].sort());
    }
    expect(Object.keys(manifest.privacy.summary).sort()).toEqual([...LOCALES].sort());
    expect(manifest.runtime).toBe(1);
    expect(manifest.permissions).toEqual([]);
  });
});
