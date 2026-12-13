/**
 * Bill-splitting math. All money is in integer minor units (cents; won and yen
 * have none), so shares always add up to the bill exactly. Pure functions, no
 * DOM, tested in test/mini-apps/apps.test.ts.
 */

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'JPY', 'KRW', 'CNY', 'TWD', 'HKD', 'SGD', 'THB', 'VND', 'PHP'];

// Where restaurant tips are expected, offer the usual percentages and start at 18%.
const TIPPING = ['USD', 'CAD'];

// A rough guide for the currency's home market. It is a hint, not a rule:
// service charges and local customs vary.
const TIP_GUIDE = {
  USD: { typical: 20, note: 'expected' },
  CAD: { typical: 15, note: 'expected' },
  GBP: { typical: 12.5, note: 'service' },
  EUR: { typical: 10, note: 'service' },
  AUD: { typical: 10, note: 'optional' },
  JPY: { typical: 0, note: 'none' },
  KRW: { typical: 0, note: 'none' },
  CNY: { typical: 0, note: 'none' },
  TWD: { typical: 10, note: 'service' },
  HKD: { typical: 10, note: 'service' },
  SGD: { typical: 10, note: 'service' },
  THB: { typical: 10, note: 'service' },
  VND: { typical: 5, note: 'service' },
  PHP: { typical: 10, note: 'service' },
};

/** The usual tip for a currency's home market, or null when we have no guide. */
export function tipGuide(code) {
  return TIP_GUIDE[code] || null;
}

/** Tip percentages offered as chips for a currency. */
export function tipPresets(code) {
  const base = TIPPING.includes(code) ? [0, 15, 18, 20, 22, 25] : [0, 5, 10, 15, 18, 20];
  const typical = TIP_GUIDE[code]?.typical;
  return typical != null && !base.includes(typical) ? [...base, typical].sort((a, b) => a - b) : base;
}

/** The tip a new bill starts with. */
export function defaultTip(code) {
  return TIPPING.includes(code) ? 18 : 0;
}

const REGION_CURRENCY = {
  KR: 'KRW', US: 'USD', JP: 'JPY', GB: 'GBP', CN: 'CNY', TW: 'TWD', HK: 'HKD', SG: 'SGD', AU: 'AUD', CA: 'CAD',
  TH: 'THB', VN: 'VND', PH: 'PHP', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR', AT: 'EUR',
  BE: 'EUR', PT: 'EUR', FI: 'EUR',
};
const LANGUAGE_CURRENCY = { ko: 'KRW', ja: 'JPY', zh: 'CNY', th: 'THB', vi: 'VND' };

/** A sensible starting currency for a locale such as "ko-KR" or "en-GB". */
export function defaultCurrency(locale) {
  const parts = String(locale || 'en-US').replace('_', '-').split('-');
  const region = parts.slice(1).find((p) => /^[A-Z]{2}$/i.test(p));
  if (region && REGION_CURRENCY[region.toUpperCase()]) return REGION_CURRENCY[region.toUpperCase()];
  return LANGUAGE_CURRENCY[parts[0].toLowerCase()] || 'USD';
}

/** Minor-unit digits: KRW 0, USD 2. */
export function currencyDigits(code) {
  return new Intl.NumberFormat('en', { style: 'currency', currency: code }).resolvedOptions().maximumFractionDigits;
}

/** Round-up steps people use when paying cash, in major units. */
export function roundingSteps(code) {
  const fixed = { KRW: [100, 1000], JPY: [10, 100], VND: [1000, 10000], TWD: [1, 10], PHP: [1, 10], THB: [1, 10] };
  if (fixed[code]) return fixed[code];
  return currencyDigits(code) === 0 ? [10, 100] : [1, 5];
}

export function toMinor(major, digits) {
  return Math.round(major * 10 ** digits);
}

export function formatMoney(minor, code, locale) {
  const digits = currencyDigits(code);
  return new Intl.NumberFormat(locale, { style: 'currency', currency: code, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(minor / 10 ** digits);
}

/**
 * Reads a typed amount into minor units, or NaN. Accepts grouping ("12,500",
 * "12 500"), currency signs, and a decimal point or decimal comma ("12,50").
 */
export function parseAmount(text, digits) {
  let s = String(text ?? '').trim().replace(/[\s'’₩$€¥£元円]/g, '');
  if (!s) return NaN;
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const decimal = lastDot > lastComma ? '.' : ',';
    const group = decimal === '.' ? ',' : '.';
    s = s.split(group).join('').replace(decimal, '.');
  } else if (lastComma >= 0) {
    const after = s.length - lastComma - 1;
    const commas = s.split(',').length - 1;
    s = digits > 0 && commas === 1 && after > 0 && after <= digits ? s.replace(',', '.') : s.split(',').join('');
  } else if (lastDot >= 0 && digits === 0 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.split('.').join('');
  }
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return NaN;
  const value = toMinor(Number(s), digits);
  return Number.isSafeInteger(value) ? value : NaN;
}

/** Tip or service charge on `amount`, rounded to the nearest minor unit. */
export function percentOf(amount, percent) {
  return Math.round((amount * Math.round(percent * 100)) / 10000);
}

/**
 * Splits `total` into integers proportional to `weights` that add up to
 * `total` exactly (largest remainder; ties go to the earlier entry). All-zero
 * weights split evenly.
 */
export function allocate(total, weights) {
  const n = weights.length;
  if (!n) return [];
  const sum = weights.reduce((a, b) => a + b, 0);
  const w = sum > 0 ? weights : weights.map(() => 1);
  const wSum = sum > 0 ? sum : n;
  const exact = w.map((x) => (total * x) / wSum);
  const out = exact.map(Math.floor);
  let left = total - out.reduce((a, b) => a + b, 0);
  const order = exact.map((x, i) => ({ i, frac: x - Math.floor(x) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; left > 0; k = (k + 1) % n, left -= 1) out[order[k].i] += 1;
  return out;
}

export const MAX_PEOPLE = 50;

/**
 * Even split. `roundTo` (minor units, optional) rounds each share up to a cash
 * amount; whatever that collects beyond the bill is `surplus`.
 */
export function evenSplit({ bill, tipPercent = 0, people, roundTo = 0 }) {
  if (!Number.isSafeInteger(bill) || bill < 0) throw new RangeError('bill');
  if (!Number.isInteger(people) || people < 1 || people > MAX_PEOPLE) throw new RangeError('people');
  const tip = percentOf(bill, tipPercent);
  const total = bill + tip;
  if (roundTo > 0) {
    const each = Math.ceil(total / people / roundTo) * roundTo;
    return { tip, total, shares: Array(people).fill(each), each, surplus: each * people - total };
  }
  const shares = allocate(total, Array(people).fill(1));
  return { tip, total, shares, each: shares[0], surplus: 0 };
}

/** Groups equal shares: [{ amount, count }], largest amount first. */
export function shareGroups(shares) {
  const counts = new Map();
  for (const s of shares) counts.set(s, (counts.get(s) || 0) + 1);
  return [...counts.entries()].map(([amount, count]) => ({ amount, count })).sort((a, b) => b.amount - a.amount);
}

/**
 * Itemized split. Each item is shared equally by the people listed in
 * `shares`; the tip is shared in proportion to what each person ordered; the
 * fee (delivery, cover charge) is shared equally by everyone.
 * Returns per-person rows that add up to `total` exactly.
 */
export function itemizedSplit({ people, items, tipPercent = 0, fee = 0 }) {
  const ids = people.map((p) => p.id);
  const index = new Map(ids.map((id, i) => [id, i]));
  const own = ids.map(() => 0);
  for (const item of items) {
    const sharers = (item.shares || []).filter((id) => index.has(id));
    const who = sharers.length ? sharers : ids;
    allocate(item.price, who.map(() => 1)).forEach((amount, k) => {
      own[index.get(who[k])] += amount;
    });
  }
  const subtotal = own.reduce((a, b) => a + b, 0);
  const tip = percentOf(subtotal, tipPercent);
  const tipShares = allocate(tip, own);
  const feeShares = allocate(fee, ids.map(() => 1));
  const rows = people.map((person, i) => ({
    id: person.id,
    name: person.name,
    items: own[i],
    tip: tipShares[i],
    fee: feeShares[i],
    total: own[i] + tipShares[i] + feeShares[i],
  }));
  return { rows, subtotal, tip, fee, total: subtotal + tip + fee };
}
