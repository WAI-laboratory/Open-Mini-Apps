/**
 * Pure cron parsing, plain-language description and next-run computation.
 *
 * Standard 5-field Vixie/cronie crontab syntax:
 *   minute hour day-of-month month day-of-week
 *
 * When both day-of-month and day-of-week are restricted (neither field starts
 * with "*"), a job runs when either one matches. A leading "*" (including
 * "* / n" without the space) switches that to an AND, matching Vixie cron.
 */

export const FIELD_KEYS = ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'];
export const MAX_SEARCH_YEARS = 100;

const FIELD_SPECS = {
  minute: { min: 0, max: 59, stepMax: 59 },
  hour: { min: 0, max: 23, stepMax: 23 },
  dayOfMonth: { min: 1, max: 31, stepMax: 31 },
  month: {
    min: 1,
    max: 12,
    stepMax: 12,
    names: { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 },
  },
  dayOfWeek: {
    min: 0,
    max: 7,
    stepMax: 7,
    names: { sun: 0, mon: 1, tue: 2, wed: 3, thu: 4, fri: 5, sat: 6 },
  },
};

const MACRO_FIELDS = {
  '@yearly': '0 0 1 1 *',
  '@annually': '0 0 1 1 *',
  '@monthly': '0 0 1 * *',
  '@weekly': '0 0 * * 0',
  '@daily': '0 0 * * *',
  '@midnight': '0 0 * * *',
  '@hourly': '0 * * * *',
};

function fail(code, extra = {}) {
  return { ok: false, error: { code, ...extra } };
}

function parseValue(token, spec) {
  if (/^\d+$/.test(token)) {
    const value = Number(token);
    if (value < spec.min || value > spec.max) return { error: 'outOfRange', value: token };
    return { value };
  }
  if (spec.names && Object.prototype.hasOwnProperty.call(spec.names, token.toLowerCase())) {
    return { value: spec.names[token.toLowerCase()] };
  }
  return { error: 'badValue', value: token };
}

function parseField(raw, key) {
  const spec = FIELD_SPECS[key];
  const reject = (code, extra = {}) => fail(code, { field: key, ...extra });

  if (raw === '') return reject('badValue', { value: raw });
  if (/[?#]/.test(raw)) return reject('unsupportedSyntax', { token: raw });

  if (key === 'dayOfMonth' || key === 'dayOfWeek') {
    for (const part of raw.split(',')) {
      const base = part.split('/')[0];
      for (const piece of base.split('-')) {
        if (/^(\d*[lw]|lw)$/i.test(piece)) return reject('unsupportedSyntax', { token: raw });
      }
    }
  }

  const values = new Set();
  for (const item of raw.split(',')) {
    if (item === '') return reject('badValue', { value: raw });

    const parts = item.split('/');
    if (parts.length > 2) return reject('badStep', { token: item, max: spec.stepMax });
    let base = parts[0];
    let step = 1;
    if (parts.length === 2) {
      const stepText = parts[1];
      if (!/^\d+$/.test(stepText)) return reject('badStep', { token: item, max: spec.stepMax });
      step = Number(stepText);
      if (!Number.isInteger(step) || step < 1 || step > spec.stepMax) {
        return reject('badStep', { token: item, max: spec.stepMax });
      }
      if (base !== '*' && !base.includes('-')) return reject('stepNeedsRange', { token: item });
    }

    let start;
    let end;
    if (base === '*') {
      start = spec.min;
      end = key === 'dayOfWeek' ? 6 : spec.max;
    } else if (base.includes('-')) {
      const rangeParts = base.split('-');
      if (rangeParts.length !== 2 || !rangeParts[0] || !rangeParts[1]) {
        return reject('badValue', { value: item });
      }
      const startValue = parseValue(rangeParts[0], spec);
      if (startValue.error) {
        return reject(startValue.error, { value: startValue.value, min: spec.min, max: spec.max });
      }
      const endValue = parseValue(rangeParts[1], spec);
      if (endValue.error) {
        return reject(endValue.error, { value: endValue.value, min: spec.min, max: spec.max });
      }
      start = startValue.value;
      end = endValue.value;
      // Allow FRI-SUN and MON-SUN by treating a trailing Sunday as 7.
      if (key === 'dayOfWeek' && end === 0 && start > 0) end = 7;
      if (start > end) return reject('rangeOrder', { token: item });
    } else {
      const single = parseValue(base, spec);
      if (single.error) {
        return reject(single.error, { value: single.value, min: spec.min, max: spec.max });
      }
      start = single.value;
      end = single.value;
    }

    for (let value = start; value <= end; value += step) {
      values.add(key === 'dayOfWeek' && value === 7 ? 0 : value);
    }
  }

  return {
    ok: true,
    field: {
      raw,
      values: [...values].sort((a, b) => a - b),
      star: raw.startsWith('*'),
    },
  };
}

function parseFields(text, macro) {
  const parts = text.split(/\s+/).filter(Boolean);
  if (parts.length !== 5) return fail('fieldCount', { count: parts.length });

  const fields = {};
  for (let i = 0; i < FIELD_KEYS.length; i += 1) {
    const key = FIELD_KEYS[i];
    const parsed = parseField(parts[i], key);
    if (!parsed.ok) return parsed;
    fields[key] = parsed.field;
  }

  const expression = parts.join(' ');
  return {
    ok: true,
    special: null,
    macro: macro || null,
    expression: macro || expression,
    fieldsExpression: expression,
    fields,
    // Vixie cron: OR only when neither day field starts with "*".
    dayOr: !fields.dayOfMonth.star && !fields.dayOfWeek.star,
  };
}

/** Parses a 5-field cron expression or @shortcut. Never throws. */
export function parseCron(input) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) return fail('empty');

  if (text.startsWith('@')) {
    const macro = text.toLowerCase();
    if (macro === '@reboot') {
      return {
        ok: true,
        special: 'reboot',
        macro: '@reboot',
        expression: '@reboot',
        fieldsExpression: '',
        fields: null,
        dayOr: false,
      };
    }
    const expanded = MACRO_FIELDS[macro];
    if (!expanded) return fail('unknownMacro', { macro: text });
    return parseFields(expanded, macro);
  }

  return parseFields(text, null);
}

// MARK: - Value helpers

export function consecutiveRuns(values) {
  const runs = [];
  for (const value of values) {
    const last = runs[runs.length - 1];
    if (last && value === last[1] + 1) last[1] = value;
    else runs.push([value, value]);
  }
  return runs;
}

export function formatValueRuns(values) {
  return consecutiveRuns(values)
    .map(([start, end]) => (start === end ? String(start) : `${start}–${end}`))
    .join(', ');
}

const INTL_TAGS = {
  en: 'en-US',
  ko: 'ko-KR',
  ja: 'ja-JP',
  'zh-Hans': 'zh-CN',
  'zh-Hant': 'zh-TW',
  fr: 'fr-FR',
  es: 'es-ES',
  'pt-BR': 'pt-BR',
  ru: 'ru-RU',
  nl: 'nl-NL',
  ar: 'ar-EG',
};

function intlTag(code) {
  return INTL_TAGS[code] || INTL_TAGS[String(code).split('-')[0]] || INTL_TAGS.en;
}

function isCjk(code) {
  return ['ko', 'ja', 'zh-Hans', 'zh-Hant'].includes(code);
}

const clockFormatters = new Map();
const weekdayFormatters = new Map();
const monthFormatters = new Map();

/** Formats a wall-clock time for explanations and lists. */
export function formatClock(hour, minute, language = 'en') {
  const code = String(language || 'en');
  const lower = code.toLowerCase();
  const h = ((hour % 24) + 24) % 24;
  const m = ((minute % 60) + 60) % 60;
  if (lower.startsWith('ko')) {
    if (h === 0 && m === 0) return '자정';
    if (h === 12 && m === 0) return '정오';
    const period = h < 12 ? '오전' : '오후';
    const h12 = h % 12 || 12;
    return `${period} ${h12}시${m ? ` ${m}분` : ''}`;
  }
  if (lower === 'en' || lower.startsWith('en-')) {
    if (h === 0 && m === 0) return 'midnight';
    if (h === 12 && m === 0) return 'noon';
    const period = h < 12 ? 'AM' : 'PM';
    const h12 = h % 12 || 12;
    return `${h12}:${String(m).padStart(2, '0')} ${period}`;
  }
  const tag = intlTag(code);
  let formatter = clockFormatters.get(tag);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, { timeZone: 'UTC', hour: 'numeric', minute: '2-digit' });
    clockFormatters.set(tag, formatter);
  }
  return formatter.format(new Date(Date.UTC(2024, 0, 1, h, m)));
}

function simpleStep(field) {
  const match = /^\*\/(\d+)$/.exec(field.raw);
  if (!match) return null;
  const n = Number(match[1]);
  return n >= 1 ? n : null;
}

function formatRunsList(runs) {
  return runs.map(([start, end]) => (start === end ? String(start) : `${start}–${end}`)).join(', ');
}

function joinList(items, locale, type = 'conjunction') {
  if (items.length <= 1) return items.join('');
  try {
    return new Intl.ListFormat(locale, { style: 'long', type }).format(items);
  } catch {
    return items.join(', ');
  }
}

function weekdayName(day, code) {
  const tag = intlTag(code);
  let formatter = weekdayFormatters.get(tag);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, { timeZone: 'UTC', weekday: 'long' });
    weekdayFormatters.set(tag, formatter);
  }
  return formatter.format(new Date(Date.UTC(2024, 0, 7 + day)));
}

function monthName(month, code) {
  const tag = intlTag(code);
  const short = code === 'zh-Hans';
  const key = `${tag}|${short ? 'short' : 'long'}`;
  let formatter = monthFormatters.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(tag, { timeZone: 'UTC', month: short ? 'short' : 'long' });
    monthFormatters.set(key, formatter);
  }
  return formatter.format(new Date(Date.UTC(2024, month - 1, 15)));
}

function uniformStep(values) {
  if (values.length < 2) return null;
  const step = values[1] - values[0];
  if (step <= 0) return null;
  for (let i = 2; i < values.length; i += 1) {
    if (values[i] - values[i - 1] !== step) return null;
  }
  return step;
}

function domEn(values, code) {
  const runs = consecutiveRuns(values);
  const step = uniformStep(values);
  if (step && runs.length > 4) {
    return `days ${values[0]} through ${values[values.length - 1]} of the month, every ${step} days`;
  }
  if (values.length === 1) return `day ${values[0]} of the month`;
  if (runs.length === 1) return `days ${runs[0][0]} through ${runs[0][1]} of the month`;
  const parts = runs.map(([start, end]) => (start === end ? String(start) : `${start}–${end}`));
  return `days ${joinList(parts, intlTag(code), 'conjunction')} of the month`;
}

function domKo(values, monthAll) {
  const prefix = monthAll ? '매달 ' : '';
  const runs = consecutiveRuns(values);
  const step = uniformStep(values);
  if (step && runs.length > 4) {
    return {
      text: `${prefix}${values[0]}일부터 ${values[values.length - 1]}일까지 ${step}일 간격`,
      step: true,
    };
  }
  if (values.length === 1) return { text: `${prefix}${values[0]}일`, step: false };
  if (runs.length === 1) {
    const [start, end] = runs[0];
    return { text: `${prefix}${start === end ? `${start}일` : `${start}~${end}일`}`, step: false };
  }
  const parts = runs.map(([start, end]) => (start === end ? `${start}일` : `${start}~${end}일`));
  return { text: `${prefix}${parts.join(', ')}`, step: false };
}

function domLocalized(values, monthAll, t) {
  const runs = consecutiveRuns(values);
  const step = uniformStep(values);
  let inner;
  if (step && runs.length > 4) {
    inner = t('domStep', { start: values[0], end: values[values.length - 1], step });
  } else if (values.length === 1) {
    inner = t('domSingle', { days: values[0] });
  } else {
    inner = t('domMany', { days: formatValueRuns(values) });
  }
  return monthAll ? t('domMonthlyFormat', { dom: inner }) : inner;
}

function dowEn(values, code) {
  const set = new Set(values);
  if (set.size === 1) return `${weekdayName(values[0], code)}s`;
  if (set.size === 2 && set.has(0) && set.has(6)) {
    return `${weekdayName(6, code)}s and ${weekdayName(0, code)}s`;
  }
  if (set.size === 5 && [1, 2, 3, 4, 5].every((day) => set.has(day))) {
    return `${weekdayName(1, code)} through ${weekdayName(5, code)}`;
  }
  const runs = consecutiveRuns(values);
  const parts = runs.map(([start, end]) => {
    if (start === end) return weekdayName(start, code);
    return `${weekdayName(start, code)}–${weekdayName(end, code)}`;
  });
  return joinList(parts, intlTag(code), 'conjunction');
}

function dowLocalized(values, t) {
  const set = new Set(values);
  if (set.size === 5 && [1, 2, 3, 4, 5].every((day) => set.has(day))) return t('weekdaysLabel');
  if (set.size === 2 && set.has(0) && set.has(6)) return t('weekendLabel');
  const runs = consecutiveRuns(values);
  const parts = runs.map(([start, end]) => {
    if (start === end) return weekdayName(start, t.locale);
    return t('weekdayRange', { start: weekdayName(start, t.locale), end: weekdayName(end, t.locale) });
  });
  const days = isCjk(t.locale) ? parts.join(', ') : joinList(parts, intlTag(t.locale), 'conjunction');
  return t('dowWrap', { days });
}

function monthText(values, t) {
  const runs = consecutiveRuns(values);
  const parts = runs.map(([start, end]) => {
    if (start === end) return monthName(start, t.locale);
    return `${monthName(start, t.locale)}–${monthName(end, t.locale)}`;
  });
  const months = isCjk(t.locale) ? parts.join(', ') : joinList(parts, intlTag(t.locale), 'conjunction');
  return t('monthTemplate', { months });
}

/**
 * Turns a parsed schedule into one plain-language sentence using the supplied
 * i18n function `t` (from createI18n, so `t.locale` selects the language).
 */
export function describeSchedule(parsed, t) {
  if (!parsed || !parsed.ok) return '';
  if (parsed.special === 'reboot') return t('rebootSummary');

  const code = String(t.locale || 'en');
  const isEn = code === 'en';
  const isKo = code === 'ko';
  const clockLang = code;
  const fields = parsed.fields;

  const minuteVals = fields.minute.values;
  const hourVals = fields.hour.values;
  const allMinutes = minuteVals.length === 60;
  const allHours = hourVals.length === 24;
  const hourRuns = consecutiveRuns(hourVals);
  const step = simpleStep(fields.minute);

  let time;
  if (allMinutes && allHours) {
    time = t('timeEveryMinute');
  } else if (allHours && step && step > 1) {
    time = t('timeEveryNMinutes', { n: step });
  } else if (allHours) {
    if (minuteVals.length === 1) {
      const minute = minuteVals[0];
      time = minute === 0 ? t('timeStartOfEveryHour') : t('timeMinuteOfEveryHour', { minute });
    } else {
      time = t('timeMinutesOfEveryHour', { minutes: formatValueRuns(minuteVals) });
    }
  } else if (allMinutes) {
    if (hourRuns.length === 1) {
      time = t('timeEveryMinuteFromTo', {
        start: formatClock(hourRuns[0][0], 0, clockLang),
        end: formatClock(hourRuns[0][1], 59, clockLang),
      });
    } else {
      time = t('timeEveryMinuteDuringHours', { hours: formatRunsList(hourRuns) });
    }
  } else if (step && step > 1) {
    if (hourRuns.length === 1) {
      time = t('timeEveryNMinutesFromTo', {
        n: step,
        start: formatClock(hourRuns[0][0], 0, clockLang),
        end: formatClock(hourRuns[0][1], 59, clockLang),
      });
    } else {
      time = t('timeEveryNMinutesDuringHours', { n: step, hours: formatRunsList(hourRuns) });
    }
  } else {
    const comboCount = minuteVals.length * hourVals.length;
    if (comboCount <= 6) {
      const clocks = [];
      for (const hour of hourVals) {
        for (const minute of minuteVals) clocks.push(formatClock(hour, minute, clockLang));
      }
      const times = isCjk(code) ? clocks.join(', ') : joinList(clocks, intlTag(code), 'conjunction');
      time = t('timeAtList', { times });
    } else if (minuteVals.length === 1 && hourRuns.length === 1) {
      const minute = minuteVals[0];
      const [startHour, endHour] = hourRuns[0];
      if (minute === 0) {
        time = t('timeHourlyFromTo', {
          start: formatClock(startHour, 0, clockLang),
          end: formatClock(endHour, 0, clockLang),
        });
      } else {
        time = t('timeMinutePastHoursFromTo', {
          minute,
          start: formatClock(startHour, 0, clockLang),
          end: formatClock(endHour, 0, clockLang),
        });
      }
    } else if (minuteVals.length === 1) {
      time = t('timeMinuteOfHours', { minute: minuteVals[0], hours: formatRunsList(hourRuns) });
    } else {
      time = t('timeMinutesOfHours', { minutes: formatValueRuns(minuteVals), hours: formatRunsList(hourRuns) });
    }
  }

  const domVals = fields.dayOfMonth.values;
  const dowVals = fields.dayOfWeek.values;
  const monthVals = fields.month.values;
  const domAll = domVals.length === 31;
  const dowAll = dowVals.length === 7;
  const monthAll = monthVals.length === 12;
  const dayAll = parsed.dayOr ? domAll || dowAll : domAll && dowAll;

  const monthPart = monthAll ? '' : monthText(monthVals, t);

  let dayText;
  if (dayAll) {
    dayText = t('everyDay');
  } else {
    const hasDom = !domAll;
    const hasDow = !dowAll;
    if (isEn) {
      const domPart = hasDom ? domEn(domVals, code) : null;
      const dowPart = hasDow ? dowEn(dowVals, code) : null;
      if (hasDom && hasDow) {
        dayText = parsed.dayOr
          ? t('dayOr', { a: domPart, b: dowPart })
          : t('dayAnd', { a: domPart, b: dowPart });
      } else {
        dayText = domPart || dowPart;
      }
    } else if (isKo) {
      const domPart = hasDom ? domKo(domVals, monthAll) : null;
      const dowPart = hasDow ? dowLocalized(dowVals, t) : null;
      if (hasDom && hasDow) {
        dayText = parsed.dayOr
          ? t('dayOr', { a: domPart.text, b: dowPart })
          : t('dayAnd', { a: domPart.text, b: dowPart });
      } else if (hasDom) {
        dayText = domPart.step ? `${domPart.text}으로` : domPart.text;
      } else {
        dayText = dowPart;
      }
    } else {
      const domPart = hasDom ? domLocalized(domVals, monthAll, t) : null;
      const dowPart = hasDow ? dowLocalized(dowVals, t) : null;
      if (hasDom && hasDow) {
        dayText = parsed.dayOr
          ? t('dayOr', { a: domPart, b: dowPart })
          : t('dayAnd', { a: domPart, b: dowPart });
      } else {
        dayText = domPart || dowPart;
      }
    }
  }

  const sentence = t('sentenceTemplate', { time, day: dayText, month: monthPart })
    .replace(/\s+/g, ' ')
    .trim();
  return sentence.charAt(0).toUpperCase() + sentence.slice(1);
}

// MARK: - Time zones

const formatterCache = new Map();

function formatterFor(timeZone) {
  let formatter = formatterCache.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hourCycle: 'h23',
    });
    formatterCache.set(timeZone, formatter);
  }
  return formatter;
}

export function isValidTimeZone(timeZone) {
  try {
    formatterFor(timeZone);
    return true;
  } catch {
    return false;
  }
}

function partsInZone(timeZone, ms) {
  const parts = {};
  for (const part of formatterFor(timeZone).formatToParts(new Date(ms))) {
    if (part.type !== 'literal') parts[part.type] = part.value;
  }
  return {
    year: Number(parts.year),
    month: Number(parts.month),
    day: Number(parts.day),
    hour: Number(parts.hour) % 24,
    minute: Number(parts.minute),
    second: Number(parts.second),
  };
}

function offsetAt(timeZone, ms) {
  const wholeSeconds = Math.floor(ms / 1000) * 1000;
  const parts = partsInZone(timeZone, wholeSeconds);
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - wholeSeconds;
}

/**
 * Converts a wall-clock date and time in `timeZone` to UTC instants.
 * Returns [] for a time skipped by a DST jump, one instant normally, and two
 * instants for a time repeated when clocks go back.
 */
export function wallTimeToInstants(timeZone, year, month, day, hour, minute) {
  const desired = Date.UTC(year, month - 1, day, hour, minute);
  const offsets = new Set();
  for (const delta of [-129600000, -64800000, -3600000, 0, 3600000, 64800000, 129600000]) {
    offsets.add(offsetAt(timeZone, desired + delta));
  }
  for (const offset of [...offsets]) offsets.add(offsetAt(timeZone, desired - offset));

  const valid = [];
  for (const offset of offsets) {
    const candidate = desired - offset;
    const parts = partsInZone(timeZone, candidate);
    if (
      parts.year === year &&
      parts.month === month &&
      parts.day === day &&
      parts.hour === hour &&
      parts.minute === minute
    ) {
      valid.push(candidate);
    }
  }
  return [...new Set(valid)].sort((a, b) => a - b);
}

export function localTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const FALLBACK_ZONES = [
  'UTC',
  'Asia/Seoul',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Europe/London',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Denver',
  'America/Los_Angeles',
  'Australia/Sydney',
];

/** Device zone first, UTC second, then every zone supported by Intl. */
export function listTimeZones(preferred = localTimeZone()) {
  let zones = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') zones = Intl.supportedValuesOf('timeZone');
  } catch {
    zones = [];
  }
  if (!zones || !zones.length) zones = FALLBACK_ZONES;

  const first = isValidTimeZone(preferred) ? preferred : 'UTC';
  const rest = new Set([...zones, ...FALLBACK_ZONES]);
  rest.delete(first);
  rest.delete('UTC');
  const sorted = [...rest].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return first === 'UTC' ? ['UTC', ...sorted] : [first, 'UTC', ...sorted];
}

export function timeZoneOffsetMinutes(timeZone, date = new Date()) {
  return Math.round(offsetAt(timeZone, date.getTime()) / 60000);
}

// MARK: - Next runs

function dayKey(year, month, day) {
  return year * 10000 + month * 100 + day;
}

function buildWarnings(runs, skippedWalls) {
  const warnings = [];
  if (runs.length) {
    const last = runs[runs.length - 1];
    const lastKey = dayKey(last.year, last.month, last.day);
    const lastWallMinute = last.hour * 60 + last.minute;
    const byDate = new Map();
    for (const wall of skippedWalls) {
      const key = dayKey(wall.year, wall.month, wall.day);
      const wallMinute = wall.hour * 60 + wall.minute;
      if (key > lastKey || (key === lastKey && wallMinute > lastWallMinute)) continue;
      const dateKey = `${wall.year}-${wall.month}-${wall.day}`;
      let entry = byDate.get(dateKey);
      if (!entry) {
        entry = {
          type: 'skipped',
          year: wall.year,
          month: wall.month,
          day: wall.day,
          count: 0,
          first: { hour: wall.hour, minute: wall.minute },
          last: { hour: wall.hour, minute: wall.minute },
        };
        byDate.set(dateKey, entry);
      }
      entry.count += 1;
      entry.last = { hour: wall.hour, minute: wall.minute };
    }
    for (const entry of byDate.values()) warnings.push(entry);
  }

  const repeated = new Map();
  for (const run of runs) {
    if (run.occurrences <= 1) continue;
    const key = `${run.year}-${run.month}-${run.day}`;
    let entry = repeated.get(key);
    if (!entry) {
      entry = {
        type: 'repeated',
        year: run.year,
        month: run.month,
        day: run.day,
        count: 0,
        first: null,
        last: null,
        walls: new Set(),
      };
      repeated.set(key, entry);
    }
    const wallKey = `${run.hour}:${run.minute}`;
    if (!entry.walls.has(wallKey)) {
      entry.walls.add(wallKey);
      const wall = { hour: run.hour, minute: run.minute };
      if (!entry.first) entry.first = wall;
      entry.last = wall;
      entry.count += 1;
    }
  }
  for (const entry of repeated.values()) {
    delete entry.walls;
    warnings.push(entry);
  }

  warnings.sort((a, b) => {
    const dateDiff = dayKey(a.year, a.month, a.day) - dayKey(b.year, b.month, b.day);
    if (dateDiff) return dateDiff;
    return a.type < b.type ? -1 : a.type > b.type ? 1 : 0;
  });
  return warnings;
}

/**
 * Computes the next `count` run instants after `from` in `timeZone`.
 * Returns wall-clock fields, ISO strings, occurrence info for DST folds,
 * skipped/duplicated daylight-saving warnings, and whether the search horizon
 * ran out before `count` results.
 */
export function scheduleRuns(parsed, options = {}) {
  const { from = new Date(), timeZone = 'UTC', count = 10 } = options;
  if (parsed && parsed.ok && parsed.special === 'reboot') {
    return { runs: [], warnings: [], incomplete: false, horizonYears: MAX_SEARCH_YEARS, special: 'reboot' };
  }
  if (!parsed || !parsed.ok) throw new Error('parseCron must succeed before scheduleRuns');
  const fromDate = from instanceof Date ? from : new Date(from);
  const fromMs = fromDate.getTime();
  if (!Number.isFinite(fromMs)) throw new Error('Invalid from date');

  const fields = parsed.fields;
  const minuteVals = fields.minute.values;
  const hourVals = fields.hour.values;
  const domSet = new Set(fields.dayOfMonth.values);
  const dowSet = new Set(fields.dayOfWeek.values);
  const monthSet = new Set(fields.month.values);

  const startParts = partsInZone(timeZone, fromMs);
  const startDayUtc = Date.UTC(startParts.year, startParts.month - 1, startParts.day);
  const startWallMinute = startParts.hour * 60 + startParts.minute;
  const maxDays = 366 * MAX_SEARCH_YEARS;
  const runs = [];
  const skippedWalls = [];

  function recordSkipped(year, month, day, hour, minute) {
    skippedWalls.push({ year, month, day, hour, minute });
  }

  outer: for (let dayIndex = 0; dayIndex < maxDays; dayIndex += 1) {
    const dayMs = startDayUtc + dayIndex * 86400000;
    const date = new Date(dayMs);
    const year = date.getUTCFullYear();
    const month = date.getUTCMonth() + 1;
    const day = date.getUTCDate();
    if (!monthSet.has(month)) continue;

    const domMatch = domSet.has(day);
    const dowMatch = dowSet.has(date.getUTCDay());
    const matches = parsed.dayOr ? domMatch || dowMatch : domMatch && dowMatch;
    if (!matches) continue;

    const transitionDay =
      offsetAt(timeZone, dayMs - 18 * 3600000) !== offsetAt(timeZone, dayMs + 18 * 3600000);

    const wallEntries = (hour, minute) => {
      const wallMinute = hour * 60 + minute;
      if (dayIndex === 0 && !transitionDay && wallMinute < startWallMinute) return [];
      const instants = wallTimeToInstants(timeZone, year, month, day, hour, minute);
      if (instants.length === 0) {
        if (!(dayIndex === 0 && wallMinute < startWallMinute)) {
          recordSkipped(year, month, day, hour, minute);
        }
        return [];
      }
      const entries = [];
      for (let i = 0; i < instants.length; i += 1) {
        const instant = instants[i];
        if (instant <= fromMs) continue;
        entries.push({
          instant,
          iso: new Date(instant).toISOString(),
          year,
          month,
          day,
          hour,
          minute,
          occurrence: i + 1,
          occurrences: instants.length,
        });
      }
      return entries;
    };

    if (transitionDay) {
      const entries = [];
      for (const hour of hourVals) {
        for (const minute of minuteVals) {
          entries.push(...wallEntries(hour, minute));
        }
      }
      entries.sort((a, b) => a.instant - b.instant);
      for (const entry of entries) {
        runs.push(entry);
        if (runs.length >= count) break outer;
      }
    } else {
      for (const hour of hourVals) {
        for (const minute of minuteVals) {
          for (const entry of wallEntries(hour, minute)) {
            runs.push(entry);
            if (runs.length >= count) break outer;
          }
        }
      }
    }
  }

  return {
    runs,
    warnings: buildWarnings(runs, skippedWalls),
    incomplete: runs.length < count,
    horizonYears: MAX_SEARCH_YEARS,
  };
}
