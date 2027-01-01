/**
 * Billing schedule helpers for Renewals: expands each open subscription's
 * next charge into dated occurrences for the rest of this month, a month
 * forecast, overdue items, and trial endings. Pure functions, no DOM.
 */

import { addMonthsToKey, daysBetween, isValidISODate, monthKey, monthRange } from './dates.js';
import { advanceCycle } from './renewals.js';

const MAX_OCCURRENCES = 1000;

function isOpen(sub) {
  return Boolean(sub) && (sub.status === 'active' || sub.status === 'review');
}

function isTrialDate(sub, date) {
  return Boolean(sub.trialEndsOn && sub.nextChargeOn === sub.trialEndsOn && date === sub.trialEndsOn);
}

function byDateThenName(a, b) {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  return String(a.name).localeCompare(String(b.name));
}

/** True while the stored next charge is an upcoming free-trial conversion. */
export function trialActive(sub, today) {
  return (
    isOpen(sub) &&
    Boolean(sub.trialEndsOn) &&
    sub.trialEndsOn === sub.nextChargeOn &&
    sub.trialEndsOn >= today
  );
}

/**
 * Charge occurrences for one open subscription between `from` and `to`
 * (inclusive). Generation always starts at `nextChargeOn` and steps one
 * cycle at a time, so later occurrences follow the saved anchor day.
 */
export function occurrencesInRange(sub, from, to) {
  if (!isOpen(sub) || !isValidISODate(from) || !isValidISODate(to) || from > to) return [];
  const out = [];
  let date = sub.nextChargeOn;
  let steps = 0;
  while (isValidISODate(date) && date <= to && steps < MAX_OCCURRENCES) {
    if (date >= from) {
      out.push({
        date,
        subscriptionId: sub.id,
        name: sub.name,
        amountMinor: sub.amountMinor,
        trial: isTrialDate(sub, date),
        category: sub.category || null,
        status: sub.status,
      });
    }
    const next = advanceCycle(date, sub.cycle, sub.anchorDay);
    if (!next || next <= date) break;
    date = next;
    steps += 1;
  }
  return out;
}

/** Occurrences left in the current calendar month (today through month end). */
export function thisMonthRemaining(subs, today) {
  const key = monthKey(today);
  if (!key) return { monthKey: null, items: [], totalMinor: 0 };
  const range = monthRange(key);
  const items = [];
  for (const sub of subs || []) {
    for (const item of occurrencesInRange(sub, today, range.end)) items.push(item);
  }
  items.sort(byDateThenName);
  return { monthKey: key, items, totalMinor: items.reduce((sum, item) => sum + item.amountMinor, 0) };
}

/** Open subscriptions whose stored next charge is before today. */
export function overdue(subs, today) {
  const out = [];
  for (const sub of subs || []) {
    if (!isOpen(sub) || !isValidISODate(sub.nextChargeOn) || !(sub.nextChargeOn < today)) continue;
    out.push({
      date: sub.nextChargeOn,
      subscriptionId: sub.id,
      name: sub.name,
      amountMinor: sub.amountMinor,
      trial: isTrialDate(sub, sub.nextChargeOn),
      daysLate: daysBetween(sub.nextChargeOn, today),
      status: sub.status,
    });
  }
  out.sort(byDateThenName);
  return out;
}

/** Active-free-trial conversions ending within `days` (inclusive). */
export function trialsEnding(subs, today, days = 7) {
  const out = [];
  for (const sub of subs || []) {
    if (!trialActive(sub, today)) continue;
    const daysLeft = daysBetween(today, sub.trialEndsOn);
    if (!(daysLeft <= days)) continue;
    out.push({
      date: sub.trialEndsOn,
      subscriptionId: sub.id,
      name: sub.name,
      amountMinor: sub.amountMinor,
      daysLeft,
      status: sub.status,
    });
  }
  out.sort(byDateThenName);
  return out;
}

/** The soonest open subscription due on or after today, or null. */
export function nextUpcoming(subs, today) {
  let best = null;
  for (const sub of subs || []) {
    if (!isOpen(sub) || !isValidISODate(sub.nextChargeOn) || sub.nextChargeOn < today) continue;
    const item = {
      date: sub.nextChargeOn,
      subscriptionId: sub.id,
      name: sub.name,
      amountMinor: sub.amountMinor,
      trial: isTrialDate(sub, sub.nextChargeOn),
      daysLeft: daysBetween(today, sub.nextChargeOn),
      status: sub.status,
    };
    if (!best || byDateThenName(item, best) < 0) best = item;
  }
  return best;
}

/**
 * Month-by-month forecast starting at `startKey` ("YYYY-MM") for `months`
 * months. Each entry carries its items, total, and count. Cancelled
 * subscriptions never appear.
 */
export function monthForecast(subs, startKey, months = 12) {
  if (!/^\d{4}-\d{2}$/.test(String(startKey)) || !Number.isInteger(months) || months < 1) return [];
  const out = [];
  let key = String(startKey);
  for (let index = 0; index < months; index += 1) {
    const range = monthRange(key);
    if (!range) break;
    const items = [];
    for (const sub of subs || []) {
      for (const item of occurrencesInRange(sub, range.start, range.end)) items.push(item);
    }
    items.sort(byDateThenName);
    out.push({
      monthKey: key,
      items,
      count: items.length,
      totalMinor: items.reduce((sum, item) => sum + item.amountMinor, 0),
    });
    key = addMonthsToKey(key, 1);
  }
  return out;
}

/** List order: open items by next charge date, then cancelled items by name. */
export function sortedSubscriptions(subs) {
  const rank = { active: 0, review: 1, cancelled: 2 };
  return (subs || []).slice().sort((a, b) => {
    const ra = rank[a.status] ?? 3;
    const rb = rank[b.status] ?? 3;
    if (ra !== rb) return ra - rb;
    if (a.status !== 'cancelled' && a.nextChargeOn !== b.nextChargeOn) return a.nextChargeOn < b.nextChargeOn ? -1 : 1;
    return String(a.name).localeCompare(String(b.name));
  });
}
