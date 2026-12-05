import { ELEMENTS } from '../../apps/chemistry/src/elements.js';
import {
  bufferPh,
  celsiusToKelvin,
  concentrationFromPh,
  element,
  formatMolarMass,
  kelvinToCelsius,
  molarity,
  pOHFromPh,
  parseFormula,
  phFromConcentration,
  solveDilution,
  solveGas,
} from '../../apps/chemistry/src/chemistry.js';

const close = (a, b, digits = 3) => expect(a).toBeCloseTo(b, digits);

describe('Chemistry', () => {
  test('has 118 elements with symbols and masses', () => {
    expect(ELEMENTS).toHaveLength(118);
    expect(element('H')).toMatchObject({ number: 1, name: 'Hydrogen' });
    expect(element('Og')).toMatchObject({ number: 118 });
    expect(ELEMENTS.every((e) => e.symbol && e.name && Number.isFinite(e.atomic_mass))).toBe(true);
  });

  test('parses simple formulas', () => {
    expect(parseFormula('H2O')).toMatchObject({ ok: true, counts: { H: 2, O: 1 } });
    expect(parseFormula('NaCl')).toMatchObject({ ok: true, counts: { Na: 1, Cl: 1 } });
    expect(parseFormula('C6H12O6')).toMatchObject({ ok: true, counts: { C: 6, H: 12, O: 6 } });
  });

  test('parses parentheses and hydrates', () => {
    expect(parseFormula('Ca(OH)2').counts).toEqual({ Ca: 1, O: 2, H: 2 });
    expect(parseFormula('Al2(SO4)3').counts).toEqual({ Al: 2, S: 3, O: 12 });
    expect(parseFormula('CuSO4·5H2O').counts).toEqual({ Cu: 1, S: 1, O: 9, H: 10 });
  });

  test('computes molar mass', () => {
    close(parseFormula('H2O').mass, 18.015, 3);
    close(parseFormula('H2SO4').mass, 98.072, 3);
    close(parseFormula('Ca(OH)2').mass, 74.0924, 3);
    expect(formatMolarMass('H2O')).toBe('18.015 g/mol');
  });

  test('rejects invalid formulas', () => {
    expect(parseFormula('').ok).toBe(false);
    expect(parseFormula('Xx2').ok).toBe(false);
    expect(parseFormula('Ca(OH2').ok).toBe(false);
    expect(parseFormula('Na+').ok).toBe(false);
    expect(parseFormula('H0').ok).toBe(false);
  });

  test('dilution solver', () => {
    const solved = solveDilution({ c1: 2, v1: 50, c2: 0.5 });
    expect(solved.ok).toBe(true);
    close(solved.values.v2, 200, 6);
    const solvedC1 = solveDilution({ v1: 50, c2: 0.5, v2: 200 });
    close(solvedC1.values.c1, 2, 6);
    expect(solveDilution({ c1: 2, v1: 50 }).ok).toBe(false);
  });

  test('molarity', () => {
    const result = molarity({ mass: 5.844, molarMass: 58.44, volumeL: 0.1 });
    close(result.molarity, 1, 6);
    expect(result.values.moles).toBeCloseTo(0.1, 6);
    expect(molarity({ mass: 0, molarMass: 58.44, volumeL: 1 }).ok).toBe(false);
  });

  test('pH and buffers', () => {
    close(phFromConcentration(1e-3), 3, 6);
    close(concentrationFromPh(3), 1e-3, 12);
    close(pOHFromPh(3), 11, 6);
    close(bufferPh(4.76, 0.1, 0.1), 4.76, 6);
    close(bufferPh(4.76, 0.01, 0.1), 3.76, 6);
  });

  test('ideal gas law', () => {
    const solved = solveGas({ p: 1, v: 22.414, t: 273.15 });
    close(solved.values.n, 0.99999, 4);
    const pressure = solveGas({ v: 22.414, n: 1, t: 273.15 });
    close(pressure.values.p, 1.00002, 4);
    expect(solveGas({ p: 1, v: 2 }).ok).toBe(false);
  });

  test('temperature conversions', () => {
    close(celsiusToKelvin(0), 273.15, 6);
    close(kelvinToCelsius(273.15), 0, 6);
    expect(celsiusToKelvin(NaN)).toBeNull();
  });
});
