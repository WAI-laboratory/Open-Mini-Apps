/**
 * Date-only arithmetic for Renewals.
 *
 * Dates are local calendar dates ("2026-01-31"), never instants. We build
 * Dates from their components and never call toISOString(), so a UTC offset
 * cannot move a charge to the previous or next day. Differences use UTC day
 * numbers, which makes them immune to daylight-saving 23/25-hour days.
 *
 * Monthly schedules keep the first charge's day-of-month as an anchor:
 * Jan 31 → Feb 28/29 → Mar 31, not Mar 28.
 */

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;

export function isValidISODate(value) {
  const match = ISO.exec(String(value || ''));
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  return day <= daysInMonth(year, month - 1);
}

export function parseISODate(value) {
  if (!isValidISODate(value)) return null;
  const [year, month, day] = String(value).split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Local calendar date for a Date (default: now). */
export function todayISO(date = new Date()) {
  return toISODate(date);
}

export function daysInMonth(year, monthIndex) {
  return new Date(year, monthIndex + 1, 0).getDate();
}

/** Whole calendar days from `from` to `to`, unaffected by time zones. */
export function daysBetween(from, to) {
  if (!isValidISODate(from) || !isValidISODate(to)) return NaN;
  const [fy, fm, fd] = String(from).split('-').map(Number);
  const [ty, tm, td] = String(to).split('-').map(Number);
  return Math.round((Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / 86400000);
}

export function addDays(value, count) {
  const date = parseISODate(value);
  if (!date) return null;
  date.setDate(date.getDate() + count);
  return toISODate(date);
}

/**
 * Adds calendar months while preserving `anchorDay` (defaults to the day in
 * `value`). The result clamps to the last day of a shorter month.
 */
export function addMonthsAnchored(value, count, anchorDay) {
  const date = parseISODate(value);
  if (!date) return null;
  const anchor = anchorDay === undefined ? date.getDate() : anchorDay;
  const absolute = date.getFullYear() * 12 + date.getMonth() + count;
  const year = Math.floor(absolute / 12);
  const month = ((absolute % 12) + 12) % 12;
  const day = Math.min(anchor, daysInMonth(year, month));
  return toISODate(new Date(year, month, day));
}

/** Moves to the same day in a later/earlier month, clamping when needed. */
export function addMonths(value, count) {
  return addMonthsAnchored(value, count);
}

/** "2026-12-10" → "2026-12". */
export function monthKey(value) {
  return isValidISODate(value) ? String(value).slice(0, 7) : null;
}

/** "2026-12" → "2026-12-01". */
export function monthStart(key) {
  return /^\d{4}-\d{2}$/.test(String(key)) ? `${key}-01` : null;
}

export function lastOfMonth(value) {
  if (!isValidISODate(value)) return null;
  const [year, month] = String(value).split('-').map(Number);
  return `${String(value).slice(0, 7)}-${String(daysInMonth(year, month - 1)).padStart(2, '0')}`;
}

export function addMonthsToKey(key, count) {
  const start = monthStart(key);
  if (!start) return null;
  return monthKey(addMonthsAnchored(start, count, 1));
}

export function monthRange(key) {
  const start = monthStart(key);
  if (!start) return null;
  return { start, end: lastOfMonth(start) };
}

/** Locale-aware date. */
export function formatDate(value, locale, options) {
  const date = parseISODate(value);
  if (!date) return '—';
  try {
    return new Intl.DateTimeFormat(locale || 'en', options || { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
  } catch {
    return String(value);
  }
}

/** Locale-aware month label for a "YYYY-MM" key. */
export function formatMonth(key, locale, options) {
  const start = monthStart(key);
  if (!start) return String(key ?? '');
  const date = parseISODate(start);
  try {
    return new Intl.DateTimeFormat(locale || 'en', options || { month: 'long', year: 'numeric' }).format(date);
  } catch {
    return String(key);
  }
}
