/**
 * Pure Korean particle helpers for campaign text. No DOM, no engine imports.
 * Use only for Korean campaign sentences that render dynamic names/buildings.
 */

const DIGIT_BATCHIM = new Set(['0', '1', '3', '6', '7', '8']);

/** Returns the Hangul final-consonant index (0 = none), or a boolean-like 0/21 for other scripts. */
function batchimIndex(word) {
  const text = String(word ?? '').trim();
  if (!text) return 0;
  const last = text[text.length - 1];
  const code = last.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) return (code - 0xac00) % 28;
  if (/[0-9]/.test(last)) return DIGIT_BATCHIM.has(last) ? 21 : 0;
  if (/[A-Za-z]/.test(last)) {
    const lower = text.toLowerCase();
    return lower.endsWith('ng') || /[lmn]$/.test(lower) ? 21 : 0;
  }
  return 0;
}

const POINT_BONUSES = new Set(['moves', 'stability', 'relation']);

/** One line for a nation trait or a wonder, written from the numbers the engine uses. */
export function bonusText(t, bonus) {
  return Object.entries(bonus || {})
    .map(([key, value]) => t(`campaign.bonus.${key}`, { n: POINT_BONUSES.has(key) ? value : Math.round(value * 100) }))
    .join(' · ');
}

export function hasBatchim(word) {
  return batchimIndex(word) !== 0;
}

/**
 * Korean josa for a word.
 * kind: 'subject' (이/가), 'object' (을/를), 'with' (과/와), 'direction' ((으)로)
 */
export function koreanJosa(word, kind) {
  const index = batchimIndex(word);
  if (kind === 'subject') return index ? '이' : '가';
  if (kind === 'object') return index ? '을' : '를';
  if (kind === 'with') return index ? '과' : '와';
  if (kind === 'direction') return index === 8 || index === 0 ? '로' : '으로';
  return '';
}

/**
 * Replaces unresolved particle placeholders such as `창고이(가)` or `시장을(를)`
 * using the word directly before the placeholder. Pure and idempotent.
 */
export function resolveKoreanParticles(text) {
  if (typeof text !== 'string' || !text) return text;
  return text
    .replace(/([가-힣A-Za-z0-9]+)이\(가\)/g, (_, word) => `${word}${koreanJosa(word, 'subject')}`)
    .replace(/([가-힣A-Za-z0-9]+)을\(를\)/g, (_, word) => `${word}${koreanJosa(word, 'object')}`)
    .replace(/([가-힣A-Za-z0-9]+)와\(과\)/g, (_, word) => `${word}${koreanJosa(word, 'with')}`)
    .replace(/([가-힣A-Za-z0-9]+)\(으\)로/g, (_, word) => `${word}${koreanJosa(word, 'direction')}`);
}
