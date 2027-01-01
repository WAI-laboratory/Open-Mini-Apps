import { copyText, createI18n, h, header, host, prefs, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  consecutiveRuns,
  describeSchedule,
  formatClock,
  formatValueRuns,
  listTimeZones,
  localTimeZone,
  parseCron,
  scheduleRuns,
  timeZoneOffsetMinutes,
} from './cron.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.documentElement.dir = t.dir;
document.title = t('title');
const intlLocale = host.locale || t.locale;
const clockLang = t.locale;
const root = document.getElementById('app');

const PRESETS = [
  ['presetEveryMinute', '* * * * *'],
  ['presetEvery5', '*/5 * * * *'],
  ['presetHourly', '0 * * * *'],
  ['presetDaily9', '0 9 * * *'],
  ['presetWeekdays9', '0 9 * * 1-5'],
  ['presetWorkHours', '*/15 9-18 * * 1-5'],
  ['presetMonthly', '0 0 1 * *'],
  ['presetSundays', '0 0 * * 0'],
];

const FIELD_LABELS = {
  minute: 'fieldMinute',
  hour: 'fieldHour',
  dayOfMonth: 'fieldDayOfMonth',
  month: 'fieldMonth',
  dayOfWeek: 'fieldDayOfWeek',
};

const localZone = localTimeZone();
const zones = listTimeZones(localZone);
let savedZone = prefs.get('cron.timezone');
if (!zones.includes(savedZone)) savedZone = localZone;

const monthShort = new Intl.DateTimeFormat(intlLocale, { timeZone: 'UTC', month: 'short' });
const weekdayShort = new Intl.DateTimeFormat(intlLocale, { timeZone: 'UTC', weekday: 'short' });
const warningDate = new Intl.DateTimeFormat(intlLocale, { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' });
const runDateFormatters = new Map();

function formatRunDate(instant, zone) {
  let formatter = runDateFormatters.get(zone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat(intlLocale, {
      timeZone: zone,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
    runDateFormatters.set(zone, formatter);
  }
  return formatter.format(instant);
}

function formatWarningDate(year, month, day) {
  return warningDate.format(new Date(Date.UTC(year, month - 1, day)));
}

function offsetText(zone) {
  const minutes = timeZoneOffsetMinutes(zone, new Date());
  const sign = minutes >= 0 ? '+' : '-';
  const absolute = Math.abs(minutes);
  return `UTC${sign}${String(Math.floor(absolute / 60)).padStart(2, '0')}:${String(absolute % 60).padStart(2, '0')}`;
}

function relativeText(instant, from) {
  const diff = (instant instanceof Date ? instant.getTime() : instant) - from.getTime();
  try {
    const rtf = new Intl.RelativeTimeFormat(intlLocale, { numeric: 'auto', style: 'short' });
    const minutes = Math.round(diff / 60000);
    if (Math.abs(minutes) < 60) return rtf.format(Math.max(1, minutes), 'minute');
    const hours = Math.round(diff / 3600000);
    if (Math.abs(hours) < 36) return rtf.format(hours, 'hour');
    const days = Math.round(diff / 86400000);
    if (Math.abs(days) < 60) return rtf.format(days, 'day');
    return rtf.format(Math.round(days / 30.4375), 'month');
  } catch {
    return '';
  }
}

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function errorMessage(error) {
  const field = error.field ? t(FIELD_LABELS[error.field]) : '';
  switch (error.code) {
    case 'empty':
      return t('errEmpty');
    case 'fieldCount':
      return t('errFieldCount', { count: error.count });
    case 'unknownMacro':
      return t('errUnknownMacro', { macro: error.macro });
    case 'unsupportedSyntax':
      return t('errUnsupportedSyntax', { field, token: error.token });
    case 'badValue':
      return t('errBadValue', { field, value: error.value });
    case 'outOfRange':
      return t('errOutOfRange', { field, value: error.value, min: error.min, max: error.max });
    case 'rangeOrder':
      return t('errRangeOrder', { field, token: error.token });
    case 'badStep':
      return t('errBadStep', { field, max: error.max });
    case 'stepNeedsRange':
      return t('errStepNeedsRange', { field });
    default:
      return t('errBadValue', { field, value: error.value || '' });
  }
}

function localizedRuns(values, key) {
  const runs = consecutiveRuns(values);
  const name = (value) =>
    key === 'month'
      ? monthShort.format(new Date(Date.UTC(2024, value - 1, 15)))
      : weekdayShort.format(new Date(Date.UTC(2024, 0, 7 + value)));
  return runs.map(([start, end]) => (start === end ? name(start) : `${name(start)}–${name(end)}`)).join(', ');
}

function fieldDetail(parsed, key) {
  const values = parsed.fields[key].values;
  if (key === 'month' || key === 'dayOfWeek') return localizedRuns(values, key);
  return formatValueRuns(values);
}

function summaryCard(parsed) {
  return h(
    'section',
    { class: 'mk-card summary' },
    h('p', { class: 'summary-text' }, describeSchedule(parsed, t)),
    h(
      'div',
      { class: 'summary-meta' },
      h('code', { class: 'mono meta-code' }, parsed.expression),
      h('button', { type: 'button', class: 'mk-button secondary small', onclick: () => copy(parsed.expression) }, t('copy')),
    ),
    parsed.macro && parsed.fieldsExpression && parsed.expression !== parsed.fieldsExpression
      ? h('p', { class: 'mk-note' }, t('macroEquivalent', { macro: parsed.expression, fields: parsed.fieldsExpression }))
      : null,
    parsed.dayOr ? h('p', { class: 'mk-note note-warn' }, t('orNote')) : null,
  );
}

function warningText(warning) {
  const date = formatWarningDate(warning.year, warning.month, warning.day);
  const time = (wall) => formatClock(wall.hour, wall.minute, clockLang);
  if (warning.type === 'skipped') {
    if (warning.count === 1) return t('dstSkippedOne', { date, time: time(warning.first) });
    return t('dstSkippedMany', {
      date,
      count: warning.count,
      start: time(warning.first),
      end: time(warning.last),
    });
  }
  if (warning.type === 'repeated') {
    if (warning.count === 1) return t('dstRepeatedOne', { date, time: time(warning.first) });
    return t('dstRepeatedMany', {
      date,
      count: warning.count,
      start: time(warning.first),
      end: time(warning.last),
    });
  }
  return '';
}

function breakdown(parsed) {
  return h(
    'details',
    { class: 'mk-card panel' },
    h('summary', null, t('breakdown')),
    h(
      'dl',
      { class: 'fields' },
      ['minute', 'hour', 'dayOfMonth', 'month', 'dayOfWeek'].map((key) =>
        h(
          'div',
          { class: 'field-row' },
          h('dt', null, t(FIELD_LABELS[key])),
          h('code', { class: 'mono' }, parsed.fields[key].raw),
          h('dd', null, fieldDetail(parsed, key)),
        ),
      ),
    ),
  );
}

function basics() {
  const fieldRows = [
    ['fieldMinute', 'rangeMinute'],
    ['fieldHour', 'rangeHour'],
    ['fieldDayOfMonth', 'rangeDayOfMonth'],
    ['fieldMonth', 'rangeMonth'],
    ['fieldDayOfWeek', 'rangeDayOfWeek'],
  ];
  const syntaxRows = [
    ['syntaxAny', 'syntaxAnyDesc'],
    ['syntaxStep', 'syntaxStepDesc'],
    ['syntaxRange', 'syntaxRangeDesc'],
    ['syntaxList', 'syntaxListDesc'],
    ['syntaxNames', 'syntaxNamesDesc'],
    ['syntaxMacro', 'syntaxMacroDesc'],
  ];
  return h(
    'details',
    { class: 'mk-card panel' },
    h('summary', null, t('basics')),
    h(
      'div',
      { class: 'basics-grid' },
      fieldRows.map(([name, range]) =>
        h(
          'div',
          { class: 'basics-row' },
          h('span', { class: 'basics-name' }, t(name)),
          h('span', { class: 'basics-range mono' }, t(range)),
        ),
      ),
    ),
    h('h3', null, t('basicsSyntax')),
    h(
      'div',
      { class: 'syntax-grid' },
      syntaxRows.map(([token, description]) =>
        h(
          'div',
          { class: 'syntax-row' },
          h('code', { class: 'mono' }, t(token)),
          h('span', null, t(description)),
        ),
      ),
    ),
    h('p', { class: 'mk-note' }, t('basicsNote')),
    h('p', { class: 'mk-note' }, t('daySemanticsNote')),
  );
}

const input = h('input', {
  class: 'mk-input mono',
  type: 'text',
  value: PRESETS[5][1],
  placeholder: t('placeholder'),
  autocapitalize: 'off',
  autocorrect: 'off',
  autocomplete: 'off',
  spellcheck: 'false',
  enterkeyhint: 'done',
  'aria-label': t('expression'),
});
const error = h('p', { class: 'mk-error', role: 'alert', hidden: true });
const presetsBox = h('div', { class: 'mk-chips presets', role: 'group', 'aria-label': t('presets') });
const presetButtons = PRESETS.map(([labelKey, expression]) => {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'mk-chip',
      'aria-pressed': 'false',
      onclick: () => {
        input.value = expression;
        run();
      },
    },
    t(labelKey),
  );
  presetsBox.append(button);
  return [button, expression];
});

const tzSelect = h(
  'select',
  { class: 'mk-select mono', 'aria-label': t('timezone') },
  zones.map((zone) => h('option', { value: zone }, zone === localZone ? `${zone} (${t('localTimeZone')})` : zone)),
);
tzSelect.value = savedZone;
const tzNote = h('p', { class: 'mk-note tz-note' });
const resultBox = h('div');

function updatePressed() {
  const normalized = input.value.trim().replace(/\s+/g, ' ');
  for (const [button, expression] of presetButtons) {
    button.setAttribute('aria-pressed', normalized === expression ? 'true' : 'false');
  }
}

function updateTzNote() {
  tzNote.textContent = t('timezoneNote', { offset: offsetText(tzSelect.value) });
}

function run() {
  updatePressed();
  updateTzNote();
  const parsed = parseCron(input.value);
  if (!parsed.ok) {
    error.hidden = false;
    error.textContent = errorMessage(parsed.error);
    render(resultBox);
    return;
  }
  error.hidden = true;
  error.textContent = '';

  if (parsed.special === 'reboot') {
    render(
      resultBox,
      summaryCard(parsed),
      h('p', { class: 'mk-note' }, t('rebootDescription')),
    );
    return;
  }

  const zone = tzSelect.value;
  const from = new Date();
  const result = scheduleRuns(parsed, { from, timeZone: zone, count: 10 });

  let runsBlock;
  if (!result.runs.length) {
    runsBlock = h('p', { class: 'mk-note' }, t('noRuns', { years: result.horizonYears }));
  } else {
    runsBlock = [
      h(
        'ul',
        { class: 'mk-list runs' },
        result.runs.map((run) => {
          const dateText = formatRunDate(run.instant, zone);
          const timeText = formatClock(run.hour, run.minute, clockLang);
          const relative = relativeText(run.instant, from);
          const detail = run.occurrences > 1 ? `${relative} · ${t('occurrence', { n: run.occurrence, total: run.occurrences })}` : relative;
          return h(
            'li',
            null,
            h(
              'button',
              {
                type: 'button',
                class: 'mk-row',
                'aria-label': `${dateText} ${timeText}, ${run.iso}`,
                onclick: () => copy(run.iso),
              },
              h(
                'span',
                { class: 'mk-row-main' },
                h('span', { class: 'mk-row-title' }, dateText),
                h('span', { class: 'mk-row-detail' }, detail),
              ),
              h('span', { class: 'mk-row-value run-time' }, timeText),
            ),
          );
        }),
      ),
      result.incomplete ? h('p', { class: 'mk-note' }, t('noMoreRuns', { years: result.horizonYears })) : null,
      h('p', { class: 'mk-note' }, t('runsHint')),
    ];
  }

  render(
    resultBox,
    summaryCard(parsed),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('nextRuns')),
      result.warnings.length
        ? h('div', { class: 'dst-notes' }, result.warnings.map((warning) => h('p', { class: 'mk-note note-warn' }, warningText(warning))))
        : null,
      runsBlock,
    ),
    breakdown(parsed),
  );
}

input.addEventListener('input', run);
tzSelect.addEventListener('change', () => {
  prefs.set('cron.timezone', tzSelect.value);
  run();
});

render(
  root,
  header(t('title'), t('subtitle')),
  h('label', { class: 'mk-field expression-field' }, h('span', null, t('expression')), input),
  error,
  presetsBox,
  h('label', { class: 'mk-field' }, h('span', null, t('timezone')), tzSelect),
  tzNote,
  resultBox,
  basics(),
  h('p', { class: 'mk-note' }, t('privacy')),
);
run();
host.ready();

setInterval(() => {
  if (document.visibilityState !== 'hidden') run();
}, 60000);
