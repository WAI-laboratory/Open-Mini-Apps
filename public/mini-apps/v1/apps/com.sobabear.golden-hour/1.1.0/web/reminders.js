/**
 * Golden Hour reminders, without a DOM: the id a window gets, when its
 * notification is due, and the calendar file a browser downloads instead.
 * Jest covers all three.
 */
export const REMINDER_LEADS = [10, 30, 60];
export const DEFAULT_REMINDER_LEAD = 30;
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** The host refuses a reminder sooner than a minute ahead, or beyond 366 days. */
const EARLIEST = MINUTE;
const LATEST = 366 * DAY;

/**
 * `gh-20261212-gm`: golden hour on 2026-12-12, morning. One id per window, so
 * setting a new lead replaces the reminder instead of adding a second one.
 */
export function reminderId(dateKey, band, morning) {
  const compact = String(dateKey ?? '').replace(/-/g, '');
  if (!/^\d{8}$/.test(compact)) return '';
  const kind = band === 'golden' ? 'g' : band === 'blue' ? 'b' : '';
  if (!kind) return '';
  return `gh-${compact}-${kind}${morning ? 'm' : 'e'}`;
}

/** `gh-20261212-gm` → { dateKey: '2026-12-12', band: 'golden', morning: true }. */
export function parseReminderId(id) {
  const match = /^gh-(\d{4})(\d{2})(\d{2})-([gb])([me])$/.exec(String(id ?? ''));
  if (!match) return null;
  const [, year, month, day, kind, side] = match;
  const dateKey = `${year}-${month}-${day}`;
  const valid = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  if (Number.isNaN(valid.getTime()) || valid.toISOString().slice(0, 10) !== dateKey) return null;
  return { dateKey, band: kind === 'g' ? 'golden' : 'blue', morning: side === 'm' };
}

/**
 * When to notify for a golden or blue window, or null when the host would
 * refuse it (too soon, too far ahead, or an unknown lead).
 * @param {{ dateKey: string, band: string, morning: boolean, start: number }} window
 */
export function reminderWindow(window, lead, now) {
  if (!window || !REMINDER_LEADS.includes(lead) || !Number.isFinite(window.start)) return null;
  const id = reminderId(window.dateKey, window.band, window.morning);
  if (!id) return null;
  const at = Math.round(window.start - lead * MINUTE);
  if (!Number.isFinite(now) || at < now + EARLIEST || at > now + LATEST) return null;
  return { id, at, lead };
}

/** The leads a window can still use, soonest first, with the time each would notify. */
export function reminderLeads(window, now) {
  return REMINDER_LEADS.map((lead) => ({ lead, at: Math.round(window.start - lead * MINUTE) })).map((option) => ({
    ...option,
    available: option.at >= now + EARLIEST && option.at <= now + LATEST && Boolean(reminderWindow(window, option.lead, now)),
  }));
}

/** `20261212T163000Z` for an epoch millisecond value. */
function stamp(ms) {
  return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
}

/** RFC 5545 text: backslash, semicolon, comma and newline are escaped. */
export function icsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\r?\n/g, '\\n');
}

/** Folds a content line at 75 octets, as RFC 5545 requires. */
function fold(line) {
  const encoder = new TextEncoder();
  const parts = [];
  let current = '';
  for (const char of line) {
    if (encoder.encode(`${current}${char}`).length > 73) {
      parts.push(current);
      current = ` ${char}`;
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts.join('\r\n');
}

/**
 * A one-event calendar for the browser fallback: the window itself, with a
 * display alert `lead` minutes before it. Times are UTC, so every calendar app
 * shows them in the person's own zone.
 * @param {{ start: number, end: number, lead?: number, title: string, description?: string, location?: string, uid: string, now?: number }} event
 */
export function icsForWindow({ start, end, lead = 0, title, description = '', location = '', uid, now = Date.now() }) {
  // A calendar event needs a positive duration; a rounding or a one-millisecond
  // input still gets a minute, so DTEND never equals DTSTART.
  const endAt = Number.isFinite(end) && end - start >= MINUTE ? end : start + MINUTE;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Golden Hour//Mini App//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    fold(`UID:${icsText(uid)}`),
    `DTSTAMP:${stamp(now)}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(endAt)}`,
    fold(`SUMMARY:${icsText(title)}`),
    ...(description ? [fold(`DESCRIPTION:${icsText(description)}`)] : []),
    ...(location ? [fold(`LOCATION:${icsText(location)}`)] : []),
  ];
  if (lead > 0) {
    lines.push(
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      fold(`DESCRIPTION:${icsText(title)}`),
      `TRIGGER:-PT${Math.round(lead)}M`,
      'END:VALARM',
    );
  }
  lines.push('END:VEVENT', 'END:VCALENDAR');
  return `${lines.join('\r\n')}\r\n`;
}

/** `golden-hour-2026-12-12-golden-pm.ics` */
export function icsFilename(dateKey, band, morning = false) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(dateKey)) ? dateKey : 'light';
  return `golden-hour-${date}-${band === 'blue' ? 'blue' : 'golden'}-${morning ? 'am' : 'pm'}.ics`;
}
