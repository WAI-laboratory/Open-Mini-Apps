/**
 * Subscription records and rules for Renewals. Pure functions on plain
 * objects; the app stores the results in IndexedDB.
 *
 * Amounts are integer minor units of the single ledger currency. Cycles are
 * { unit, every }: day, week, month, year, repeated every 1..99.
 */

import { CURRENCIES, parseAmount } from './money.js';
import { addDays, addMonthsAnchored, isValidISODate } from './dates.js';

export const MAX_SUBSCRIPTIONS = 200;
export const NAME_MAX = 60;
export const NOTE_MAX = 280;
export const PAYMENT_LABEL_MAX = 40;
export const MAX_HISTORY = 50;
export const MAX_AMOUNT_MINOR = 9_999_999_999_999;
export const MAX_CYCLE_EVERY = 99;
export const MAX_USES = 10000;

export const CYCLE_UNITS = ['day', 'week', 'month', 'year'];
export const CYCLE_PRESETS = [
  { id: 'week', unit: 'week', every: 1 },
  { id: 'month', unit: 'month', every: 1 },
  { id: 'quarter', unit: 'month', every: 3 },
  { id: 'half', unit: 'month', every: 6 },
  { id: 'year', unit: 'year', every: 1 },
];
export const CATEGORIES = ['streaming', 'music', 'software', 'cloud', 'membership', 'news', 'fitness', 'other'];
export const STATUSES = ['active', 'review', 'cancelled'];

const isOpen = (sub) => Boolean(sub) && (sub.status === 'active' || sub.status === 'review');

function validCycle(cycle) {
  return (
    Boolean(cycle) &&
    typeof cycle === 'object' &&
    CYCLE_UNITS.includes(cycle.unit) &&
    Number.isInteger(cycle.every) &&
    cycle.every >= 1 &&
    cycle.every <= MAX_CYCLE_EVERY
  );
}

/** Which preset a cycle matches, or "custom". */
export function presetId(cycle) {
  if (!validCycle(cycle)) return 'custom';
  const match = CYCLE_PRESETS.find((preset) => preset.unit === cycle.unit && preset.every === cycle.every);
  return match ? match.id : 'custom';
}

/** Billing periods per year. Weekly counts 52, daily counts 365. */
export function periodsPerYear(cycle) {
  if (!validCycle(cycle)) return 0;
  if (cycle.unit === 'week') return 52 / cycle.every;
  if (cycle.unit === 'month') return 12 / cycle.every;
  if (cycle.unit === 'year') return 1 / cycle.every;
  return 365 / cycle.every;
}

/** Yearly equivalent in integer minor units, rounded once. */
export function annualMinor(sub) {
  const rate = periodsPerYear(sub && sub.cycle);
  if (!rate) return 0;
  return Math.round(sub.amountMinor * rate);
}

/** Monthly equivalent: the yearly figure divided by 12, rounded once. */
export function monthlyMinor(sub) {
  return Math.round(annualMinor(sub) / 12);
}

/**
 * One billing period later, keeping the monthly anchor day (Jan 31 →
 * Feb 28/29 → Mar 31). Returns null for invalid input.
 */
export function advanceCycle(value, cycle, anchorDay) {
  if (!isValidISODate(value) || !validCycle(cycle)) return null;
  if (cycle.unit === 'day') return addDays(value, cycle.every);
  if (cycle.unit === 'week') return addDays(value, cycle.every * 7);
  const months = cycle.unit === 'year' ? cycle.every * 12 : cycle.every;
  const anchor = Number.isInteger(anchorDay) && anchorDay >= 1 && anchorDay <= 31 ? anchorDay : Number(String(value).slice(8, 10));
  return addMonthsAnchored(value, months, anchor);
}

/** Sum of open subscriptions (active and review). Cancelled counts separately. */
export function totals(subs) {
  let annual = 0;
  let reviewAnnual = 0;
  let activeCount = 0;
  let reviewCount = 0;
  let cancelledCount = 0;
  for (const sub of subs || []) {
    if (!sub || !STATUSES.includes(sub.status)) continue;
    if (sub.status === 'cancelled') {
      cancelledCount += 1;
      continue;
    }
    const yearly = annualMinor(sub);
    if (!Number.isFinite(yearly)) continue;
    annual += yearly;
    if (sub.status === 'review') {
      reviewCount += 1;
      reviewAnnual += yearly;
    } else {
      activeCount += 1;
    }
  }
  return {
    annual,
    monthly: Math.round(annual / 12),
    reviewAnnual,
    reviewMonthly: Math.round(reviewAnnual / 12),
    activeCount,
    reviewCount,
    cancelledCount,
  };
}

/** Monthly equivalent divided by uses per month, or null when not set. */
export function costPerUseMinor(sub) {
  if (!sub || !Number.isInteger(sub.usesPerMonth) || sub.usesPerMonth < 1) return null;
  return Math.round(annualMinor(sub) / 12 / sub.usesPerMonth);
}

function parseWhole(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+$/.test(text)) return NaN;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : NaN;
}

/**
 * Validates the add/edit form. Returns { error } with a string key, or
 * { value } with cleaned fields. When `trial` is true, `nextChargeOn` is the
 * trial end date; otherwise it is required as entered.
 */
export function readSubForm(input, digits) {
  const src = input || {};
  const name = String(src.name ?? '').trim();
  if (!name || name.length > NAME_MAX) return { error: 'errName' };

  const amountMinor = parseAmount(src.amount, digits);
  if (!Number.isInteger(amountMinor) || amountMinor <= 0 || amountMinor > MAX_AMOUNT_MINOR) return { error: 'errAmount' };

  const unit = String(src.cycleUnit ?? '');
  const every = parseWhole(src.cycleEvery);
  if (!CYCLE_UNITS.includes(unit) || !Number.isInteger(every) || every < 1 || every > MAX_CYCLE_EVERY) {
    return { error: 'errCycle' };
  }

  const trial = Boolean(src.trial);
  let nextChargeOn;
  let trialEndsOn = null;
  if (trial) {
    trialEndsOn = String(src.trialEndsOn ?? '').trim();
    if (!isValidISODate(trialEndsOn)) return { error: 'errTrialDate' };
    nextChargeOn = trialEndsOn;
  } else {
    nextChargeOn = String(src.nextChargeOn ?? '').trim();
    if (!isValidISODate(nextChargeOn)) return { error: 'errDate' };
  }

  const categoryRaw = String(src.category ?? '').trim();
  const category = categoryRaw === '' || categoryRaw === 'none' ? null : CATEGORIES.includes(categoryRaw) ? categoryRaw : null;

  const paymentLabel = String(src.paymentLabel ?? '').trim();
  if (paymentLabel.length > PAYMENT_LABEL_MAX) return { error: 'errPaymentLabel' };

  const note = String(src.note ?? '').trim();
  if (note.length > NOTE_MAX) return { error: 'errNote' };

  let usesPerMonth = null;
  const usesText = String(src.usesPerMonth ?? '').trim();
  if (usesText !== '') {
    usesPerMonth = parseWhole(usesText);
    if (!Number.isInteger(usesPerMonth) || usesPerMonth < 1 || usesPerMonth > MAX_USES) return { error: 'errUses' };
  }

  return {
    value: {
      name,
      amountMinor,
      cycle: { unit, every },
      nextChargeOn,
      trialEndsOn,
      category,
      paymentLabel: paymentLabel || null,
      note: note || null,
      usesPerMonth,
    },
  };
}

export function newSubscription(id, value, today) {
  const anchorDay = Number(String(value.nextChargeOn).slice(8, 10));
  return {
    id: String(id),
    name: value.name,
    amountMinor: value.amountMinor,
    cycle: { unit: value.cycle.unit, every: value.cycle.every },
    anchorDay,
    nextChargeOn: value.nextChargeOn,
    trialEndsOn: value.trialEndsOn || null,
    status: 'active',
    category: value.category || null,
    paymentLabel: value.paymentLabel || null,
    note: value.note || null,
    usesPerMonth: value.usesPerMonth ?? null,
    priceHistory: [{ on: today, amountMinor: value.amountMinor }],
    createdAt: today,
    updatedAt: today,
  };
}

/**
 * Applies edited form values. A changed amount adds a price-history entry; a
 * changed next-charge date updates the anchor day to that date's day.
 */
export function editSubscription(existing, value, today) {
  const dateChanged = value.nextChargeOn !== existing.nextChargeOn;
  const fallbackDay = Number(String(existing.nextChargeOn).slice(8, 10));
  const anchorDay = dateChanged ? Number(String(value.nextChargeOn).slice(8, 10)) : existing.anchorDay || fallbackDay;
  let next = {
    ...existing,
    name: value.name,
    cycle: { unit: value.cycle.unit, every: value.cycle.every },
    anchorDay,
    nextChargeOn: value.nextChargeOn,
    trialEndsOn: value.trialEndsOn || null,
    category: value.category || null,
    paymentLabel: value.paymentLabel || null,
    note: value.note || null,
    usesPerMonth: value.usesPerMonth ?? null,
    updatedAt: today,
  };
  if (value.amountMinor !== existing.amountMinor) next = changePrice(next, value.amountMinor, today);
  return next;
}

/** Records a price change (no entry when the amount is unchanged). */
export function changePrice(sub, newAmountMinor, onDate) {
  if (!Number.isInteger(newAmountMinor) || newAmountMinor <= 0 || newAmountMinor > MAX_AMOUNT_MINOR) return sub;
  if (!isValidISODate(onDate) || newAmountMinor === sub.amountMinor) return sub;
  const history = Array.isArray(sub.priceHistory) && sub.priceHistory.length
    ? sub.priceHistory.map((entry) => ({ ...entry }))
    : [{ on: sub.createdAt || onDate, amountMinor: sub.amountMinor }];
  history.push({ on: onDate, amountMinor: newAmountMinor });
  return {
    ...sub,
    amountMinor: newAmountMinor,
    priceHistory: history.slice(-MAX_HISTORY),
    updatedAt: onDate,
  };
}

/** Marks the next charge as paid and rolls to the following period. */
export function rollCharge(sub, today) {
  const next = advanceCycle(sub.nextChargeOn, sub.cycle, sub.anchorDay);
  if (!next) return sub;
  return {
    ...sub,
    nextChargeOn: next,
    trialEndsOn: null,
    updatedAt: isValidISODate(today) ? today : sub.updatedAt,
  };
}

export function setStatus(sub, status, today) {
  if (!STATUSES.includes(status) || sub.status === status) return sub;
  return { ...sub, status, updatedAt: isValidISODate(today) ? today : sub.updatedAt };
}

/** Validates and cleans a stored or imported record. Returns null when invalid. */
export function normalizeSubscription(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (!id || id.length > 80) return null;

  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  if (!name || name.length > NAME_MAX) return null;

  const amountMinor = raw.amountMinor;
  if (!Number.isInteger(amountMinor) || amountMinor <= 0 || amountMinor > MAX_AMOUNT_MINOR) return null;

  if (!validCycle(raw.cycle)) return null;
  if (!isValidISODate(raw.nextChargeOn)) return null;
  if (!STATUSES.includes(raw.status)) return null;

  const anchorDay = Number(raw.nextChargeOn.slice(8, 10));
  const storedAnchor = Number.isInteger(raw.anchorDay) && raw.anchorDay >= 1 && raw.anchorDay <= 31 ? raw.anchorDay : anchorDay;

  const createdAt = isValidISODate(raw.createdAt) ? raw.createdAt : raw.nextChargeOn;
  const updatedAt = isValidISODate(raw.updatedAt) ? raw.updatedAt : createdAt;

  let trialEndsOn = null;
  if (raw.trialEndsOn !== null && raw.trialEndsOn !== undefined && raw.trialEndsOn !== '') {
    if (!isValidISODate(raw.trialEndsOn)) return null;
    trialEndsOn = raw.trialEndsOn;
  }

  const category = raw.category === null || raw.category === undefined ? null : CATEGORIES.includes(raw.category) ? raw.category : null;

  let paymentLabel = null;
  if (raw.paymentLabel !== null && raw.paymentLabel !== undefined) {
    if (typeof raw.paymentLabel !== 'string' || raw.paymentLabel.length > PAYMENT_LABEL_MAX) return null;
    paymentLabel = raw.paymentLabel.trim() || null;
  }

  let note = null;
  if (raw.note !== null && raw.note !== undefined) {
    if (typeof raw.note !== 'string' || raw.note.length > NOTE_MAX) return null;
    note = raw.note.trim() || null;
  }

  let usesPerMonth = null;
  if (raw.usesPerMonth !== null && raw.usesPerMonth !== undefined) {
    if (!Number.isInteger(raw.usesPerMonth) || raw.usesPerMonth < 1 || raw.usesPerMonth > MAX_USES) return null;
    usesPerMonth = raw.usesPerMonth;
  }

  let priceHistory;
  if (raw.priceHistory === undefined) {
    priceHistory = [{ on: createdAt, amountMinor }];
  } else {
    if (!Array.isArray(raw.priceHistory) || raw.priceHistory.length === 0 || raw.priceHistory.length > MAX_HISTORY) return null;
    priceHistory = [];
    for (const entry of raw.priceHistory) {
      if (
        !entry ||
        typeof entry !== 'object' ||
        !isValidISODate(entry.on) ||
        !Number.isInteger(entry.amountMinor) ||
        entry.amountMinor <= 0 ||
        entry.amountMinor > MAX_AMOUNT_MINOR
      ) {
        return null;
      }
      priceHistory.push({ on: entry.on, amountMinor: entry.amountMinor });
    }
  }

  return {
    id,
    name,
    amountMinor,
    cycle: { unit: raw.cycle.unit, every: raw.cycle.every },
    anchorDay: storedAnchor,
    nextChargeOn: raw.nextChargeOn,
    trialEndsOn,
    status: raw.status,
    category,
    paymentLabel,
    note,
    usesPerMonth,
    priceHistory,
    createdAt,
    updatedAt,
  };
}

/** Cleans a stored list: drops invalid records and duplicate ids, caps the count. */
export function sanitizeSubscriptions(list) {
  if (!Array.isArray(list)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of list) {
    const sub = normalizeSubscription(raw);
    if (!sub || seen.has(sub.id)) continue;
    seen.add(sub.id);
    out.push(sub);
    if (out.length >= MAX_SUBSCRIPTIONS) break;
  }
  return out;
}

let isoCurrencies;
export function sanitizeCurrency(value) {
  const code = String(value ?? '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code)) return null;
  if (isoCurrencies === undefined) {
    try {
      isoCurrencies = new Set(Intl.supportedValuesOf('currency'));
    } catch {
      isoCurrencies = null;
    }
  }
  if (isoCurrencies) return isoCurrencies.has(code) ? code : null;
  return CURRENCIES.includes(code) ? code : null;
}

export function normalizeSettings(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const currency = sanitizeCurrency(raw.currency);
  return currency ? { currency } : null;
}

export { isOpen };
