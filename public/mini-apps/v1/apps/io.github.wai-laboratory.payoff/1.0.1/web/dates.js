/**
 * Date-only arithmetic for Payoff.
 *
 * Payment dates are local calendar dates ("2026-01-31"), never instants. We
 * build Dates from their components and never call toISOString(), so a UTC
 * offset cannot move a due date to the previous or next day. Differences use
 * UTC day numbers, which makes them immune to daylight-saving 23/25-hour days.
 *
 * Monthly schedules keep the first payment's day-of-month as an anchor:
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

export function firstOfMonth(value) {
  if (!isValidISODate(value)) return null;
  return `${String(value).slice(0, 7)}-01`;
}

export function lastOfMonth(value) {
  if (!isValidISODate(value)) return null;
  const [year, month] = String(value).split('-').map(Number);
  return `${String(value).slice(0, 7)}-${String(daysInMonth(year, month - 1)).padStart(2, '0')}`;
}

/** "2026-12-10" → "2026-12". */
export function monthKey(value) {
  return isValidISODate(value) ? String(value).slice(0, 7) : null;
}

/** "2026-12" → "2026-12-01". */
export function monthStart(key) {
  return /^\d{4}-\d{2}$/.test(String(key)) ? `${key}-01` : null;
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
    return new Intl.DateTimeFormat(locale, options || { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
  } catch {
    return value;
  }
}

export function formatMonth(key, locale, options) {
  const start = monthStart(key);
  const date = parseISODate(start);
  if (!date) return '—';
  try {
    return new Intl.DateTimeFormat(locale, options || { year: 'numeric', month: 'short' }).format(date);
  } catch {
    return key;
  }
}

/** 0 = Sunday … 6 = Saturday, from the locale's week information. */
export function weekStart(locale) {
  try {
    const info = new Intl.Locale(locale).weekInfo;
    // CLDR: 1 = Monday … 7 = Sunday.
    if (info && Number.isInteger(info.firstDay)) return info.firstDay % 7;
  } catch {
    // Older engines do not expose weekInfo.
  }
  return 0;
}

/** Weekday labels starting at `start` (0 = Sunday). */
export function weekdayLabels(locale, start = weekStart(locale), style = 'short') {
  const labels = [];
  for (let i = 0; i < 7; i += 1) {
    const day = (start + i) % 7;
    // 2023-01-01 was a Sunday; any stable week works.
    const date = new Date(2023, 0, 1 + day);
    try {
      labels.push(new Intl.DateTimeFormat(locale, { weekday: style }).format(date));
    } catch {
      labels.push(['S', 'M', 'T', 'W', 'T', 'F', 'S'][day]);
    }
  }
  return labels;
}

/**
 * A six-week month grid. Each cell carries its date, day number and whether it
 * belongs to the requested month.
 */
export function monthGrid(key, locale = 'en-US', today = todayISO()) {
  const start = monthStart(key);
  const first = parseISODate(start);
  if (!first) return { cells: [], weekStart: weekStart(locale) };
  const startDay = weekStart(locale);
  const leading = (first.getDay() - startDay + 7) % 7;
  const cells = [];
  for (let i = 0; i < 42; i += 1) {
    const date = new Date(first.getFullYear(), first.getMonth(), 1 - leading + i);
    const iso = toISODate(date);
    cells.push({
      date: iso,
      day: date.getDate(),
      inMonth: date.getMonth() === first.getMonth() && date.getFullYear() === first.getFullYear(),
      today: iso === today,
    });
  }
  return { cells, weekStart: startDay };
}

/** Local calendar day of an ISO date (the monthly anchor). */
export function dayOfMonth(value) {
  const date = parseISODate(value);
  return date ? date.getDate() : null;
}
