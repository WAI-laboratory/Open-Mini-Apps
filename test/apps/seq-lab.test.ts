import {
  normalizeSequence,
  resolveMolecule,
  reverseComplement,
  transcribe,
  translate,
  composition,
} from '../../apps/seq-lab/src/sequence.js';
import { STRINGS } from '../../apps/seq-lab/src/strings.js';

const LOCALES = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
const REQUIRED_KEYS = [
  'title',
  'subtitle',
  'sequenceLabel',
  'placeholder',
  'molecule',
  'modeAuto',
  'modeDna',
  'modeRna',
  'example',
  'emptyHint',
  'invalidChar',
  'tooLong',
  'mixedWarning',
  'alreadyRna',
  'copy',
  'copied',
  'copyFailed',
  'tabRevcomp',
  'tabTranscribe',
  'tabTranslate',
  'tabComposition',
  'revcompNote',
  'transcribeNote',
  'translateNote',
  'frame',
  'proteinLength',
  'stopCount',
  'noProtein',
  'compositionLength',
  'gcContent',
  'gcExcludesAmbiguous',
  'baseA',
  'baseC',
  'baseG',
  'baseT',
  'baseU',
  'baseOther',
  'tmEstimate',
  'tmNote',
  'privacy',
];

describe('Sequence Lab normalization', () => {
  test('normalizes FASTA, whitespace, digits and lowercase', () => {
    expect(normalizeSequence('>demo\n1 atg c\n2 gta\n')).toEqual({
      ok: true,
      sequence: 'ATGCGTA',
      header: 'demo',
      detected: 'dna',
      mixedTU: false,
      hasAmbiguous: false,
    });
  });

  test('detects RNA, mixed T/U and ambiguity', () => {
    expect(normalizeSequence('AUGC')).toMatchObject({ ok: true, detected: 'rna', mixedTU: false });
    expect(normalizeSequence('ATU')).toMatchObject({ ok: true, detected: 'dna', mixedTU: true });
    expect(normalizeSequence('NNN')).toMatchObject({ ok: true, hasAmbiguous: true });
  });

  test('reports empty, invalid character position and length cap', () => {
    expect(normalizeSequence('   ')).toEqual({ ok: false, error: 'empty' });
    expect(normalizeSequence('ACGTZ')).toEqual({ ok: false, error: 'invalidChar', char: 'Z', position: 5 });
    expect(normalizeSequence('>demo\n1 acg t\n2 z\n')).toEqual({ ok: false, error: 'invalidChar', char: 'Z', position: 5 });
    expect(normalizeSequence('A'.repeat(20000))).toMatchObject({ ok: true, sequence: 'A'.repeat(20000) });
    expect(normalizeSequence('A'.repeat(20001))).toEqual({ ok: false, error: 'tooLong', maxLength: 20000 });
  });

  test('resolves molecule mode', () => {
    expect(resolveMolecule('auto', 'rna')).toBe('rna');
    expect(resolveMolecule('dna', 'rna')).toBe('dna');
    expect(resolveMolecule('rna', 'dna')).toBe('rna');
  });
});

describe('Sequence Lab reverse complement and transcription', () => {
  test('reverse complements DNA and RNA', () => {
    expect(reverseComplement('ATGC', 'dna')).toBe('GCAT');
    expect(reverseComplement('AUGC', 'rna')).toBe('GCAU');
    expect(reverseComplement('ACGTMRWSYKVHDBN', 'dna')).toBe('NVHDBMRSWYKACGT');
    expect(reverseComplement('AUR', 'rna')).toBe('YAU');
  });

  test('handles forced mixed T/U strands', () => {
    expect(reverseComplement('ATU', 'dna')).toBe('AAT');
    expect(reverseComplement('ATU', 'rna')).toBe('AAU');
  });

  test('transcribes DNA to RNA and leaves RNA unchanged', () => {
    expect(transcribe('ATGC', 'dna')).toBe('AUGC');
    expect(transcribe('AUGC', 'rna')).toBe('AUGC');
  });
});

describe('Sequence Lab translation', () => {
  test('translates the standard genetic code in three reading frames', () => {
    expect(translate('ATGGCCTAA')).toEqual({ protein: 'MA*', length: 2, stops: 1 });
    expect(translate('ATGGCCTAA', 2)).toEqual({ protein: 'WP', length: 2, stops: 0 });
    expect(translate('ATGGCCTAA', 3)).toEqual({ protein: 'GL', length: 2, stops: 0 });
  });

  test('handles ambiguous codons, RNA input, stops and short sequences', () => {
    expect(translate('ATN')).toEqual({ protein: 'X', length: 1, stops: 0 });
    expect(translate('AUG')).toEqual({ protein: 'M', length: 1, stops: 0 });
    expect(translate('TAA')).toEqual({ protein: '*', length: 0, stops: 1 });
    expect(translate('AT')).toEqual({ protein: '', length: 0, stops: 0 });
  });
});

describe('Sequence Lab composition and Tm', () => {
  test('counts bases, percentages and Tm for short sequences', () => {
    const four = composition('ATGC');
    expect(four).toMatchObject({ length: 4, gcPercent: 50, ambiguous: 0, tm: 12, tmMethod: 'wallace' });
    expect(four.counts).toEqual({ a: 1, c: 1, g: 1, t: 1, u: 0, other: 0 });
    expect(four.percents).toEqual({ a: 25, c: 25, g: 25, t: 25, u: 0, other: 0 });
  });

  test('uses the long Tm formula for sequences of 14 or more bases', () => {
    expect(composition('GGGCCCTTTTAAAA').tm).toBeCloseTo(34.4428571, 5);
    expect(composition('GGGCCCTTTTAAAA').tmMethod).toBe('long');
  });

  test('excludes ambiguous bases from GC and suppresses Tm', () => {
    expect(composition('ARR')).toMatchObject({ gcPercent: 0, ambiguous: 2, tm: null, tmMethod: null });
    expect(composition('NNN')).toMatchObject({ gcPercent: null, tm: null, tmMethod: null, ambiguous: 3 });
    expect(composition('A')).toMatchObject({ tm: null, tmMethod: null });
  });

  test('treats U as a canonical base for counts, GC and Tm', () => {
    expect(composition('AUGC')).toMatchObject({
      length: 4,
      counts: { a: 1, c: 1, g: 1, t: 0, u: 1, other: 0 },
      gcPercent: 50,
      ambiguous: 0,
      tm: 12,
      tmMethod: 'wallace',
    });
  });
});

describe('Sequence Lab localization and manifest', () => {
  test('has every string in all supported locales with matching placeholders', () => {
    const tables = STRINGS as Record<string, Record<string, string>>;
    expect(Object.keys(tables)).toEqual(LOCALES);
    const en = tables.en;
    const keys = Object.keys(en).sort();
    const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const code of LOCALES) {
      expect(Object.keys(tables[code]).sort()).toEqual(keys);
      for (const key of keys) {
        expect(tables[code][key].trim().length).toBeGreaterThan(0);
        expect(vars(tables[code][key])).toEqual(vars(en[key]));
      }
    }
  });

  test('includes all required UI keys in English and Korean', () => {
    const tables = STRINGS as Record<string, Record<string, string>>;
    for (const code of ['en', 'ko']) {
      for (const key of REQUIRED_KEYS) {
        expect(tables[code][key]?.trim().length).toBeGreaterThan(0);
      }
    }
  });

  test('manifest is localized and uses runtime 1 without network or permissions', () => {
    const manifest = require('../../apps/seq-lab/miniapp.json');
    expect(manifest.version).toBe('1.0.1');
    expect(manifest.runtime).toBe(1);
    expect(manifest.permissions).toEqual([]);
    expect(manifest.network).toEqual([]);
    expect(manifest.offline).toBe('full');
    for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
      expect(Object.keys(manifest[field]).sort()).toEqual([...LOCALES].sort());
      for (const code of LOCALES) expect(manifest[field][code].trim().length).toBeGreaterThan(0);
    }
    expect(Object.keys(manifest.privacy.summary).sort()).toEqual([...LOCALES].sort());
    for (const code of LOCALES) expect(manifest.privacy.summary[code].trim().length).toBeGreaterThan(0);
  });
});
