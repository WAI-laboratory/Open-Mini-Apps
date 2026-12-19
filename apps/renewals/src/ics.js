/**
 * RFC 5545 .ics export for Renewals: one all-day VEVENT per charge in the
 * next `months` months, including free-trial conversions. Pure strings.
 */

import { addMonthsToKey, isValidISODate, monthKey, monthRange } from './dates.js';
import { occurrencesInRange } from './schedule.js';

const encoder = new TextEncoder();

/** Escapes TEXT values per RFC 5545 §3.3.11. */
export function escapeIcsText(value) {
  return String(value ?? '')
    .replace(/\\/g, '\\\\')
    .replace(/\r\n|\r|\n/g, '\\n')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,');
}

/**
 * Folds a content line to at most 75 octets, never splitting a UTF-8
 * character; continuation lines start with a single space.
 */
export function foldIcsLine(line) {
  const text = String(line ?? '');
  if (encoder.encode(text).length <= 75) return text;
  const chunks = [];
  let chunk = '';
  let bytes = 0;
  let limit = 75;
  for (const char of text) {
    const size = encoder.encode(char).length;
    if (bytes + size > limit) {
      chunks.push(chunk);
      chunk = char;
      bytes = size;
      limit = 74;
    } else {
      chunk += char;
      bytes += size;
    }
  }
  if (chunk) chunks.push(chunk);
  return chunks.join('\r\n ');
}

function compactDate(iso) {
  return String(iso).replace(/-/g, '');
}

function safeUidPart(value) {
  return String(value ?? '').replace(/[^A-Za-z0-9._-]/g, '-');
}

/**
 * Builds a complete VCALENDAR string. `options.summaryLabel(name, trial)` may
 * be passed by the app to localize event titles.
 */
export function buildIcs(subs, options = {}) {
  const from = options.from;
  if (!isValidISODate(from)) return '';
  const months = Number.isInteger(options.months) && options.months >= 1 ? options.months : 12;
  const summaryLabel =
    typeof options.summaryLabel === 'function'
      ? options.summaryLabel
      : (name, trial) => (trial ? `${name} free trial ends` : `${name} renews`);

  const startKey = monthKey(from);
  const lastRange = monthRange(addMonthsToKey(startKey, months - 1));
  const end = lastRange ? lastRange.end : from;

  const events = [];
  for (const sub of subs || []) {
    if (!sub || (sub.status !== 'active' && sub.status !== 'review')) continue;
    for (const item of occurrencesInRange(sub, from, end)) {
      events.push({ ...item, label: summaryLabel(item.name, item.trial) });
    }
  }
  events.sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? -1 : 1;
    return String(a.name).localeCompare(String(b.name));
  });

  const stamp = `${compactDate(from)}T000000Z`;
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Open Mini Apps//Renewals 1.0//EN',
    'CALSCALE:GREGORIAN',
  ];
  for (const event of events) {
    lines.push(
      'BEGIN:VEVENT',
      `UID:${safeUidPart(event.subscriptionId)}-${compactDate(event.date)}@renewals.local`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${compactDate(event.date)}`,
      `SUMMARY:${escapeIcsText(event.label)}`,
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    );
  }
  lines.push('END:VCALENDAR');
  return `${lines.map(foldIcsLine).join('\r\n')}\r\n`;
}
