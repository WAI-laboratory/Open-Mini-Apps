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
