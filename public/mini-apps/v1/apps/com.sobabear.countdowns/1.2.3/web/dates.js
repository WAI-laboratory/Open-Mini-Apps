/**
 * Calendar-day arithmetic on ISO dates ("2026-12-25"). Everything works on
 * whole days in UTC, so daylight-saving changes and time zones never shift a
 * count by one. Pure functions; covered by test/mini-apps/countdowns.test.ts.
 */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY = 86400000;

export function parseISODate(text) {
  const match = typeof text === 'string' ? ISO.exec(text) : null;
  if (!match) return null;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return { y, m, d };
}

export function isValidISODate(text) {
  return parseISODate(text) !== null;
}

const pad = (n, width = 2) => String(n).padStart(width, '0');

export function toISODate(date) {
  return `${pad(date.getUTCFullYear(), 4)}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;
}

/** Today on the device's own calendar. */
export function todayISO(now = new Date()) {
  return `${pad(now.getFullYear(), 4)}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function dayNumber(iso) {
  const p = parseISODate(iso);
  if (!p) throw new RangeError(`Not a date: ${iso}`);
  return Date.UTC(p.y, p.m - 1, p.d) / DAY;
}

/** Whole days from `a` to `b`; negative when b is earlier. */
export function daysBetween(a, b) {
  return dayNumber(b) - dayNumber(a);
}

export function addDays(iso, days) {
  return toISODate(new Date((dayNumber(iso) + days) * DAY));
}

/** Adds calendar months; the 31st becomes the last day of a shorter month. */
export function addMonths(iso, months) {
  const p = parseISODate(iso);
  if (!p) throw new RangeError(`Not a date: ${iso}`);
  const total = p.y * 12 + (p.m - 1) + months;
  const y = Math.floor(total / 12);
  const m = total - y * 12;
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return toISODate(new Date(Date.UTC(y, m, Math.min(p.d, last))));
}

export function addYears(iso, years) {
  return addMonths(iso, years * 12);
}

/** Splits a day count into weeks and days. */
export function weeksAndDays(days) {
  const sign = days < 0 ? -1 : 1;
  const abs = Math.abs(days);
  return { weeks: sign * Math.floor(abs / 7), days: sign * (abs % 7) };
}

/** Whole calendar months and leftover days from a to b (a <= b). */
export function monthsAndDays(a, b) {
  if (daysBetween(a, b) < 0) {
    const r = monthsAndDays(b, a);
    return { months: -r.months, days: -r.days };
  }
  let months = 0;
  while (daysBetween(addMonths(a, months + 1), b) >= 0) months += 1;
  return { months, days: daysBetween(addMonths(a, months), b) };
}

export function formatDate(iso, locale, options = { year: 'numeric', month: 'short', day: 'numeric', weekday: 'short' }) {
  const p = parseISODate(iso);
  if (!p) return iso;
  return new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(Date.UTC(p.y, p.m - 1, p.d)));
}

/** The same month and day in `year`; 29 February becomes the 28th in other years. */
function onYear(iso, year) {
  const p = parseISODate(iso);
  const last = new Date(Date.UTC(year, p.m, 0)).getUTCDate();
  return toISODate(new Date(Date.UTC(year, p.m - 1, Math.min(p.d, last))));
}

/** The next time a yearly date comes round, today included. */
export function nextYearly(iso, today) {
  const year = parseISODate(today).y;
  const thisYear = onYear(iso, year);
  return daysBetween(today, thisYear) >= 0 ? thisYear : onYear(iso, year + 1);
}

/** The date an event counts toward: its own date, or its next anniversary when it repeats. */
export function targetDate(event, today) {
  return event.repeat === 'yearly' ? nextYearly(event.date, today) : event.date;
}

/** Days until the event (positive), 0 for today, negative once it has passed. */
export function daysUntil(event, today) {
  return daysBetween(today, targetDate(event, today));
}

/**
 * Korean-style counting, where the first day is day 1 (사귄 지 100일):
 * the start date itself is day 1, the next day is day 2.
 */
export function dayCount(start, today) {
  return daysBetween(start, today) + 1;
}

/** The next multiple of `step` days, counting the first day as day 1, and its date. */
export function nextMilestone(start, today, step = 100) {
  const current = Math.max(1, dayCount(start, today));
  const day = Math.ceil(current / step) * step;
  return { day, date: addDays(start, day - 1) };
}

/** Upcoming events soonest first, then past events most recent first. */
export function sortEvents(events, today) {
  const withDays = events.map((event) => ({ event, days: daysUntil(event, today) }));
  const upcoming = withDays.filter((x) => x.days >= 0).sort((a, b) => a.days - b.days);
  const past = withDays.filter((x) => x.days < 0).sort((a, b) => b.days - a.days);
  return [...upcoming, ...past].map((x) => x.event);
}

/** "D-12", "D-Day", "D+30": the Korean-style label used across East Asia. */
export function dLabel(days) {
  if (days === 0) return 'D-Day';
  return days > 0 ? `D-${days}` : `D+${-days}`;
}
