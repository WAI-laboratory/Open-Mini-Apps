import { copyText, createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  PRESETS,
  analyze,
  extendShortCues,
  fixAll,
  fixTimings,
  formatTime,
  parseSubtitles,
  shiftTimings,
  stringifySubtitles,
  stripAllMarkup,
  wrapLongLines,
} from './subtitle.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const MAX_CHARS = 300000;
const MAX_FILE_BYTES = 5_000_000;
const MAX_ISSUES = 200;
const HISTORY_LIMIT = 20;
const SAMPLE = `1
00:00:00,500 --> 00:00:03,000
Welcome back to the channel.

2
00:00:03,200 --> 00:00:03,800
This long line triggers the reading speed and width checks.

3
00:00:03,500 --> 00:00:06,000
Overlapping cue with <i>markup</i> tags.

4
00:00:06,050 --> 00:00:08,500
Repeated line.

5
00:00:09,000 --> 00:00:12,000
Repeated line.

6
00:00:12,500 --> 00:00:15,500
One
Two
Three

7
00:00:15,600 --> 00:00:16,000
快速字幕测试：这是一行很长的中文字幕，用来检查全角字符宽度。

8
00:00:16,500 --> 00:00:17,300
`;

const ISSUE_KEYS = {
  timing: 'issueTiming',
  order: 'issueOrder',
  overlap: 'issueOverlap',
  empty: 'issueEmpty',
  duplicate: 'issueDuplicate',
  cps: 'issueCps',
  lineWidth: 'issueLineWidth',
  lineCount: 'issueLineCount',
  short: 'issueShort',
  long: 'issueLong',
  gap: 'issueGap',
  markup: 'issueMarkup',
};

const store = await openStore({ schema: 1, keys: ['settings'] });
const saved = await store.get('settings');
const state = {
  preset: saved && PRESETS[saved.preset] ? saved.preset : 'standard',
  format: saved && saved.format === 'vtt' ? 'vtt' : 'srt',
  filter: 'all',
  moreOpen: false,
  shift: '',
  tooLarge: false,
  parsed: { format: 'srt', cues: [], skipped: 0 },
  analysis: { issues: [], counts: { cues: 0, errors: 0, warnings: 0 } },
  history: [],
};

const root = document.getElementById('app');
const locale = host.locale || t.locale;
const numberFormat = (value) => Number(value).toLocaleString(locale);

function saveSettings() {
  store.set('settings', { preset: state.preset, format: state.format }).catch(() => {});
}

// MARK: - Input

const fileInput = h('input', {
  type: 'file',
  accept: '.srt,.vtt,.txt,text/plain',
  hidden: true,
  'aria-hidden': 'true',
  tabindex: '-1',
});

const textarea = h('textarea', {
  class: 'mk-textarea subtitle-input',
  rows: '12',
  spellcheck: 'false',
  autocapitalize: 'off',
  autocomplete: 'off',
  placeholder: t('placeholder'),
  'aria-label': t('inputLabel'),
});

const openButton = h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'open', onclick: () => fileInput.click() }, t('openFile'));
const sampleButton = h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'sample', onclick: loadSample }, t('sample'));
const clearButton = h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'clear', onclick: clearInput }, t('clear'));
const inputActions = h('div', { class: 'mk-actions input-actions' }, openButton, sampleButton, clearButton);

fileInput.addEventListener('change', async () => {
  const file = fileInput.files && fileInput.files[0];
  if (!file) return;
  if (file.size > MAX_FILE_BYTES) {
    fileInput.value = '';
    toast(t('tooLarge', { chars: numberFormat(MAX_CHARS) }));
    return;
  }
  try {
    const text = await file.text();
    fileInput.value = '';
    loadText(text);
  } catch {
    fileInput.value = '';
    toast(t('fileError'));
  }
});

let inputTimer;
textarea.addEventListener('input', () => {
  clearTimeout(inputTimer);
  inputTimer = setTimeout(() => {
    refreshFromText();
    renderResult();
  }, 120);
});

function loadText(text, format) {
  const value = String(text ?? '');
  textarea.value = value;
  const detected = format || (value.length <= MAX_CHARS ? parseSubtitles(value).format : null);
  if (detected === 'vtt' || detected === 'srt') state.format = detected;
  state.history = [];
  state.filter = 'all';
  state.tooLarge = false;
  state.moreOpen = false;
  refreshFromText();
  saveSettings();
  renderOptions();
  renderResult();
}

function loadSample() {
  loadText(SAMPLE, 'srt');
}

function clearInput() {
  if (!textarea.value) return;
  textarea.value = '';
  state.history = [];
  state.filter = 'all';
  state.tooLarge = false;
  refreshFromText();
  renderResult();
  textarea.focus();
  clearButton.disabled = false;
}

function refreshFromText() {
  const text = textarea.value;
  clearButton.disabled = !text;
  state.tooLarge = text.length > MAX_CHARS;
  if (state.tooLarge) {
    state.parsed = { format: state.format, cues: [], skipped: 0 };
    state.analysis = { issues: [], counts: { cues: 0, errors: 0, warnings: 0 } };
    return;
  }
  state.parsed = parseSubtitles(text);
  state.analysis = analyze(state.parsed.cues, PRESETS[state.preset]);
}

// MARK: - Options

const optionsCard = h('div', { class: 'mk-card options-card' });

function optionGroup(label, control) {
  return h('div', { class: 'option-group' }, h('span', { class: 'group-label' }, label), control);
}

function renderOptions() {
  const rules = PRESETS[state.preset];
  const presetRow = segments(
    [
      { id: 'standard', label: t('presetStandard') },
      { id: 'relaxed', label: t('presetRelaxed') },
      { id: 'fast', label: t('presetFast') },
    ],
    state.preset,
    (id) => {
      if (!PRESETS[id] || id === state.preset) return;
      state.preset = id;
      saveSettings();
      refreshFromText();
      renderOptions();
      renderResult();
    },
    t('presetLabel'),
  );
  const formatRow = segments(
    [
      { id: 'srt', label: 'SRT' },
      { id: 'vtt', label: 'WebVTT' },
    ],
    state.format,
    (id) => {
      if ((id !== 'srt' && id !== 'vtt') || id === state.format) return;
      state.format = id;
      saveSettings();
      renderOptions();
      renderResult();
    },
    t('outputLabel'),
  );
  render(
    optionsCard,
    optionGroup(t('presetLabel'), presetRow),
    h('p', { class: 'mk-note preset-detail' }, t('presetDetail', { cps: rules.maxCps, width: rules.maxLineWidth, lines: rules.maxLines })),
    h('p', { class: 'mk-note preset-note' }, t('presetNote')),
    optionGroup(t('outputLabel'), formatRow),
  );
}

// MARK: - Result

const resultRoot = h('div', { class: 'result-root' });

function issueMessage(issue) {
  const data = issue.data || {};
  switch (issue.rule) {
    case 'overlap':
      return t('issueOverlap', { ms: data.ms });
    case 'gap':
      return t('issueGap', { ms: data.ms, limit: data.limit });
    case 'cps':
      return t('issueCps', { cps: data.cps, limit: data.limit });
    case 'lineWidth':
      return t('issueLineWidth', { line: data.line, width: data.width, limit: data.limit });
    case 'lineCount':
      return t('issueLineCount', { lines: data.lines, limit: data.limit });
    case 'short':
      return t('issueShort', { ms: data.ms, limit: data.limit });
    case 'long':
      return t('issueLong', { ms: data.ms, limit: data.limit });
    default:
      return t(ISSUE_KEYS[issue.rule] || issue.rule);
  }
}

function stat(label, value, tone = '') {
  return h(
    'div',
    { class: `stat ${tone}`.trim() },
    h('strong', { class: 'stat-value' }, numberFormat(value)),
    h('span', { class: 'stat-label' }, label),
  );
}

function currentOutput() {
  return stringifySubtitles(state.parsed.cues, state.format);
}

function applyCues(nextCues) {
  if (!textarea.value.trim()) return;
  const before = textarea.value;
  const after = stringifySubtitles(nextCues, state.format);
  if (after === before) {
    toast(t('fixed'));
    return;
  }
  state.history.push({ text: before });
  if (state.history.length > HISTORY_LIMIT) state.history.shift();
  textarea.value = after;
  state.tooLarge = false;
  refreshFromText();
  renderResult();
  toast(t('fixed'));
}

async function copyOutput() {
  if (!state.parsed.cues.length) return;
  const ok = await copyText(currentOutput());
  toast(ok ? t('copied') : t('copyFailed'));
}

function downloadOutput() {
  if (!state.parsed.cues.length) return;
  try {
    const blob = new Blob([currentOutput()], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: `subtitles.${state.format === 'vtt' ? 'vtt' : 'srt'}` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch {
    toast(t('copyFailed'));
  }
}

function issueCard(issue) {
  const cue = state.parsed.cues[issue.cueIndex] || { start: 0, end: 0, text: '' };
  const separator = state.format === 'vtt' ? '.' : ',';
  const severityLabel = issue.severity === 'error' ? t('severityError') : t('severityWarning');
  return h(
    'li',
    { class: `issue issue-${issue.severity}`, 'data-rule': issue.rule },
    h(
      'div',
      { class: 'issue-head' },
      h('span', { class: `badge badge-${issue.severity}` }, severityLabel),
      h('span', { class: 'issue-cue' }, t('cueNumber', { n: issue.cueIndex + 1 })),
      h('span', { class: 'issue-time' }, `${formatTime(cue.start, separator)} → ${formatTime(cue.end, separator)}`),
    ),
    h('p', { class: 'issue-message' }, issueMessage(issue)),
    cue.text ? h('p', { class: 'issue-text' }, cue.text) : null,
  );
}

function renderResult() {
  if (state.tooLarge) {
    render(
      resultRoot,
      h(
        'div',
        { class: 'mk-card result-card' },
        h('p', { class: 'mk-note too-large', role: 'alert' }, t('tooLarge', { chars: numberFormat(MAX_CHARS) })),
      ),
    );
    return;
  }
  const cues = state.parsed.cues;
  const counts = state.analysis.counts;
  if (!cues.length) {
    if (textarea.value.trim()) {
      const parts = [];
      if (state.parsed.skipped > 0) parts.push(h('p', { class: 'mk-note' }, t('skipped', { n: state.parsed.skipped })));
      parts.push(h('p', { class: 'mk-note' }, t('noCues')));
      render(resultRoot, h('div', { class: 'mk-card result-card' }, ...parts));
    } else {
      render(resultRoot, h('div', { class: 'mk-empty' }, t('emptyHint')));
    }
    return;
  }

  const rules = PRESETS[state.preset];
  const actionRow = h(
    'div',
    { class: 'mk-actions result-actions' },
    h('button', { type: 'button', class: 'mk-button', 'data-action': 'fix-all', onclick: () => applyCues(fixAll(cues, rules)) }, t('fixAll')),
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button secondary',
        'data-action': 'undo',
        disabled: !state.history.length,
        onclick: () => {
          const previous = state.history.pop();
          if (!previous) return;
          textarea.value = previous.text;
          refreshFromText();
          renderResult();
          toast(t('undone'));
        },
      },
      t('undo'),
    ),
    h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'copy', onclick: copyOutput }, t('copy')),
    h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'download', onclick: downloadOutput }, t('download')),
  );

  const shiftInput = h('input', {
    class: 'mk-input shift-input',
    type: 'number',
    step: '50',
    inputmode: 'numeric',
    value: state.shift,
    placeholder: '0',
    oninput: (event) => {
      state.shift = event.target.value;
    },
  });
  const moreFixes = h(
    'details',
    {
      class: 'more-fixes',
      open: state.moreOpen,
      ontoggle: (event) => {
        state.moreOpen = event.target.open;
      },
    },
    h('summary', null, t('moreFixes')),
    h(
      'div',
      { class: 'more-body' },
      h(
        'div',
        { class: 'mk-actions' },
        h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'fix-timing', onclick: () => applyCues(fixTimings(cues, rules)) }, t('fixTiming')),
        h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'wrap-lines', onclick: () => applyCues(wrapLongLines(cues, rules)) }, t('wrapLines')),
        h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'strip-markup', onclick: () => applyCues(stripAllMarkup(cues)) }, t('stripMarkup')),
      ),
      h(
        'div',
        { class: 'shift-row' },
        h('label', { class: 'mk-field shift-field' }, h('span', null, t('shiftLabel')), shiftInput),
        h(
          'button',
          {
            type: 'button',
            class: 'mk-button secondary',
            'data-action': 'shift',
            onclick: () => {
              const amount = Number(shiftInput.value);
              if (!Number.isFinite(amount) || Math.round(amount) === 0) return;
              applyCues(shiftTimings(cues, amount));
            },
          },
          t('shiftApply'),
        ),
      ),
    ),
  );

  const summaryCard = h(
    'div',
    { class: 'mk-card summary-card' },
    h(
      'div',
      { class: 'stats' },
      stat(t('statCues'), counts.cues),
      stat(t('statErrors'), counts.errors, counts.errors ? 'is-error' : ''),
      stat(t('statWarnings'), counts.warnings, counts.warnings ? 'is-warning' : ''),
    ),
    state.parsed.skipped > 0 ? h('p', { class: 'mk-note' }, t('skipped', { n: state.parsed.skipped })) : null,
    actionRow,
    moreFixes,
  );

  const totalIssues = state.analysis.issues.length;
  const visibleIssues = state.analysis.issues.filter((issue) => state.filter === 'all' || issue.severity === state.filter);
  const chips = h(
    'div',
    { class: 'mk-chips issue-filters', role: 'group', 'aria-label': t('filterLabel') },
    [
      ['all', t('filterAll')],
      ['error', `${t('filterErrors')} ${numberFormat(counts.errors)}`],
      ['warning', `${t('filterWarnings')} ${numberFormat(counts.warnings)}`],
    ].map(([id, label]) =>
      h(
        'button',
        {
          type: 'button',
          class: 'mk-chip',
          'aria-pressed': state.filter === id ? 'true' : 'false',
          onclick: () => {
            state.filter = id;
            renderResult();
          },
        },
        label,
      ),
    ),
  );

  let issuesBody;
  if (totalIssues === 0) {
    issuesBody = h('div', { class: 'mk-card no-issues-card' }, t('noIssues'));
  } else if (visibleIssues.length === 0) {
    issuesBody = h('div', { class: 'mk-card no-issues-card' }, t('noViewIssues'));
  } else {
    const shown = visibleIssues.slice(0, MAX_ISSUES);
    issuesBody = [
      h('ul', { class: 'issue-list' }, ...shown.map(issueCard)),
      visibleIssues.length > MAX_ISSUES
        ? h('p', { class: 'mk-note' }, t('issueLimit', { shown: numberFormat(MAX_ISSUES), total: numberFormat(visibleIssues.length) }))
        : null,
    ];
  }

  render(
    resultRoot,
    summaryCard,
    h('div', { class: 'mk-section issues-section' }, h('h2', null, t('issuesLabel')), chips, issuesBody),
  );
}

// MARK: - Layout

render(
  root,
  header(t('title'), t('subtitle')),
  h(
    'section',
    { class: 'mk-section input-section' },
    h('label', { class: 'mk-field' }, h('span', null, t('inputLabel')), textarea),
    inputActions,
    fileInput,
  ),
  optionsCard,
  resultRoot,
  h('p', { class: 'mk-note privacy-note' }, t('privacy')),
);

renderOptions();
refreshFromText();
renderResult();
host.ready();
