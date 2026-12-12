/**
 * Time zone arithmetic for a place that is not where the device is. Pure: no DOM.
 *
 * A "date key" is a calendar date written YYYY-MM-DD. Every day in Golden Hour is a
 * date at the selected place: it starts at that zone's first instant of the date and
 * ends at the next date's, so a day is 23, 24 or 25 hours long around daylight saving
 * changes. Intl does the zone rules (IANA data in the WebView); nothing here assumes
 * the device's own zone.
 */

const MINUTE = 60_000;
const DAY = 86_400_000;

const partsFormatters = new Map();

function partsFormatter(zone) {
  let formatter = partsFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: zone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    partsFormatters.set(zone, formatter);
  }
  return formatter;
}

/** Whether Intl knows the IANA zone name. */
export function isValidZone(zone) {
  if (typeof zone !== 'string' || !zone) return false;
  try {
    partsFormatter(zone);
    return true;
  } catch {
    return false;
  }
}

/** The wall-clock fields of an instant in a zone. */
export function zonedParts(ms, zone) {
  const parts = {};
  for (const part of partsFormatter(zone).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  // Some engines write midnight as hour 24 even with h23.
  if (parts.hour === 24) parts.hour = 0;
  return parts;
}

/** Minutes the zone is ahead of UTC at that instant (UTC+9 → 540, EDT → -240). */
export function offsetMinutes(ms, zone) {
  const p = zonedParts(ms, zone);
  const asUtc = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MINUTE);
}

const pad = (n) => String(n).padStart(2, '0');

export function dateKeyOf(year, month, day) {
  return `${String(year).padStart(4, '0')}-${pad(month)}-${pad(day)}`;
}

/** "2026-03-08" → { year: 2026, month: 3, day: 8 }, or null. */
export function parseDateKey(key) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(key || ''));
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== month - 1 || check.getUTCDate() !== day) return null;
  return { year, month, day };
}

/** The date at the place for an instant. */
export function dateKeyIn(ms, zone) {
  const p = zonedParts(ms, zone);
  return dateKeyOf(p.year, p.month, p.day);
}

/** Calendar arithmetic on date keys; zone rules play no part. */
export function addDays(key, days) {
  const d = parseDateKey(key);
  const shifted = new Date(Date.UTC(d.year, d.month - 1, d.day + days));
  return dateKeyOf(shifted.getUTCFullYear(), shifted.getUTCMonth() + 1, shifted.getUTCDate());
}

/** Day of the week, 0 = Sunday, for a date key. */
export function weekdayOf(key) {
  const d = parseDateKey(key);
  return new Date(Date.UTC(d.year, d.month - 1, d.day)).getUTCDay();
}

/**
 * The first instant of a date in a zone, to the minute. Usually local midnight; where a
 * daylight saving change skips midnight (Santiago, Havana, Beirut in some years) it is the
 * first wall-clock time that exists, such as 01:00. Found by bisection on the date the
 * zone shows, which only ever moves forward, so it needs no knowledge of the zone's rules.
 */
export function startOfDay(key, zone) {
  const d = parseDateKey(key);
  if (!d) throw new RangeError(`Not a date: ${key}`);
  const utcMidnight = Date.UTC(d.year, d.month - 1, d.day);
  // UTC offsets run from -12:00 to +14:00, so the start lies within this window.
  let lo = Math.floor((utcMidnight - 15 * 3_600_000) / MINUTE);
  let hi = Math.floor((utcMidnight + 13 * 3_600_000) / MINUTE);
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (dateKeyIn(mid * MINUTE, zone) >= key) hi = mid;
    else lo = mid + 1;
  }
  return lo * MINUTE;
}

/** [start, end) of a date at the place, in ms. */
export function dayBounds(key, zone) {
  const start = startOfDay(key, zone);
  const end = startOfDay(addDays(key, 1), zone);
  return { start, end, length: end - start };
}

/** The instant a wall-clock time on a date shows, clamped into that day. */
export function instantAt(key, minutes, zone) {
  const { start, end } = dayBounds(key, zone);
  const d = parseDateKey(key);
  // Guess with the offset at the start of the day, then correct once for a change during it.
  let guess = Date.UTC(d.year, d.month - 1, d.day) + minutes * MINUTE - offsetMinutes(start, zone) * MINUTE;
  const p = zonedParts(guess, zone);
  const shown = (Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Date.UTC(d.year, d.month - 1, d.day)) / MINUTE;
  guess += (minutes - shown) * MINUTE;
  return Math.min(Math.max(guess, start), end - MINUTE);
}

/** Minutes after the place's local midnight shown at an instant (00:00 → 0, 23:59 → 1439). */
export function minutesOfDay(ms, zone) {
  const p = zonedParts(ms, zone);
  return p.hour * 60 + p.minute;
}

/**
 * A zone for open water or anywhere no named zone is known: the nautical zone for the
 * longitude. IANA's Etc names have the sign reversed (Etc/GMT-9 is UTC+9).
 */
export function nauticalZone(lon) {
  const hours = Math.max(-12, Math.min(12, Math.round(lon / 15)));
  if (hours === 0) return 'Etc/UTC';
  return `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
}

/** "+09:00", "−04:00", "+05:45" for an offset in minutes. */
export function formatOffset(minutes) {
  const sign = minutes < 0 ? '−' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

export const TIME = { MINUTE, HOUR: 60 * MINUTE, DAY };
