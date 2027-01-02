/**
 * Pure DNA/RNA sequence processing for Sequence Lab.
 * Values are plain strings; no DOM or storage access lives here.
 */

export const ALLOWED_BASES = 'ACGTURYSWKMBDHVN';
const ALLOWED = new Set(ALLOWED_BASES.split(''));
const CANONICAL = new Set(['A', 'C', 'G', 'T', 'U']);

/**
 * Cleans raw sequence or a single-record FASTA and detects molecule/mixed bases.
 * @param {string} input
 * @param {{maxLength?: number}} [options]
 */
export function normalizeSequence(input, { maxLength = 20000 } = {}) {
  const text = String(input ?? '').trim();
  if (!text) return { ok: false, error: 'empty' };

  let header = null;
  let body = text;
  if (text.startsWith('>')) {
    const lines = text.split(/\r?\n/);
    header = lines[0].slice(1).trim() || null;
    body = lines.slice(1).join('');
  }

  const sequence = body.replace(/[\s0-9]/g, '').toUpperCase();
  if (!sequence) return { ok: false, error: 'empty' };
  if (sequence.length > maxLength) return { ok: false, error: 'tooLong', maxLength };

  for (let index = 0; index < sequence.length; index += 1) {
    const char = sequence[index];
    if (!ALLOWED.has(char)) {
      return { ok: false, error: 'invalidChar', char, position: index + 1 };
    }
  }

  const hasT = sequence.includes('T');
  const hasU = sequence.includes('U');
  const detected = hasU && !hasT ? 'rna' : 'dna';
  let hasAmbiguous = false;
  for (const char of sequence) {
    if (!CANONICAL.has(char)) {
      hasAmbiguous = true;
      break;
    }
  }

  return {
    ok: true,
    sequence,
    header,
    detected,
    mixedTU: hasT && hasU,
    hasAmbiguous,
  };
}

export function resolveMolecule(mode, detected) {
  return mode === 'dna' || mode === 'rna' ? mode : detected;
}

const AMBIGUOUS_COMPLEMENT = {
  R: 'Y',
  Y: 'R',
  S: 'S',
  W: 'W',
  K: 'M',
  M: 'K',
  B: 'V',
  V: 'B',
  D: 'H',
  H: 'D',
  N: 'N',
};

const DNA_COMPLEMENT = { A: 'T', T: 'A', C: 'G', G: 'C', U: 'A', ...AMBIGUOUS_COMPLEMENT };
const RNA_COMPLEMENT = { A: 'U', U: 'A', T: 'A', C: 'G', G: 'C', ...AMBIGUOUS_COMPLEMENT };

export function reverseComplement(sequence, molecule) {
  const table = molecule === 'rna' ? RNA_COMPLEMENT : DNA_COMPLEMENT;
  let result = '';
  for (let index = sequence.length - 1; index >= 0; index -= 1) {
    result += table[sequence[index]] ?? sequence[index];
  }
  return result;
}

export function transcribe(sequence, molecule = 'dna') {
  return molecule === 'rna' ? sequence : sequence.replace(/T/g, 'U');
}

const CODON_TABLE = {
  TTT: 'F', TTC: 'F', TTA: 'L', TTG: 'L',
  CTT: 'L', CTC: 'L', CTA: 'L', CTG: 'L',
  ATT: 'I', ATC: 'I', ATA: 'I', ATG: 'M',
  GTT: 'V', GTC: 'V', GTA: 'V', GTG: 'V',
  TCT: 'S', TCC: 'S', TCA: 'S', TCG: 'S',
  CCT: 'P', CCC: 'P', CCA: 'P', CCG: 'P',
  ACT: 'T', ACC: 'T', ACA: 'T', ACG: 'T',
  GCT: 'A', GCC: 'A', GCA: 'A', GCG: 'A',
  TAT: 'Y', TAC: 'Y', TAA: '*', TAG: '*',
  CAT: 'H', CAC: 'H', CAA: 'Q', CAG: 'Q',
  AAT: 'N', AAC: 'N', AAA: 'K', AAG: 'K',
  GAT: 'D', GAC: 'D', GAA: 'E', GAG: 'E',
  TGT: 'C', TGC: 'C', TGA: '*', TGG: 'W',
  CGT: 'R', CGC: 'R', CGA: 'R', CGG: 'R',
  AGT: 'S', AGC: 'S', AGA: 'R', AGG: 'R',
  GGT: 'G', GGC: 'G', GGA: 'G', GGG: 'G',
};

export function translate(sequence, frame = 1) {
  const dna = String(sequence ?? '').toUpperCase().replace(/U/g, 'T');
  const offset = Math.max(0, Number(frame) - 1);
  let protein = '';
  let length = 0;
  let stops = 0;

  for (let index = offset; index + 3 <= dna.length; index += 3) {
    const codon = dna.slice(index, index + 3);
    const aminoAcid = CODON_TABLE[codon] ?? 'X';
    protein += aminoAcid;
    if (aminoAcid === '*') {
      stops += 1;
    } else {
      length += 1;
    }
  }

  return { protein, length, stops };
}

export function composition(sequence) {
  const bases = String(sequence ?? '').toUpperCase();
  const counts = { a: 0, c: 0, g: 0, t: 0, u: 0, other: 0 };

  for (const base of bases) {
    if (base === 'A') counts.a += 1;
    else if (base === 'C') counts.c += 1;
    else if (base === 'G') counts.g += 1;
    else if (base === 'T') counts.t += 1;
    else if (base === 'U') counts.u += 1;
    else counts.other += 1;
  }

  const length = bases.length;
  const percents = {};
  for (const key of Object.keys(counts)) {
    percents[key] = length === 0 ? 0 : (counts[key] / length) * 100;
  }

  const canonical = counts.a + counts.c + counts.g + counts.t + counts.u;
  const gcPercent = canonical === 0 ? null : ((counts.g + counts.c) / canonical) * 100;
  const ambiguous = counts.other;

  let tm = null;
  let tmMethod = null;
  if (ambiguous === 0 && length >= 2) {
    if (length <= 13) {
      tm = 2 * (counts.a + counts.t + counts.u) + 4 * (counts.g + counts.c);
      tmMethod = 'wallace';
    } else {
      tm = 64.9 + (41 * (counts.g + counts.c - 16.4)) / length;
      tmMethod = 'long';
    }
  }

  return { length, counts, percents, gcPercent, ambiguous, tm, tmMethod };
}
