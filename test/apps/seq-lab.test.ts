import {
  normalizeSequence,
  resolveMolecule,
  reverseComplement,
  transcribe,
  translate,
} from '../../apps/seq-lab/src/sequence.js';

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
