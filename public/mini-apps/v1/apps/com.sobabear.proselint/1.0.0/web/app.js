import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { excerptAround, lineNumberAt, lint } from './prose.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const MAX_CHARS = 200000;
const MAX_FILE_BYTES = 5_000_000;
const MAX_ISSUES = 200;
const SAMPLE = `At the end of the day, the report was written by the team. It was very clear, and in order to make a decision they take into consideration many details.

This is a very unique proposal.

Let’s delve into the tapestry of ideas. It’s not just a tool, it’s a partner.

She quickly opened the door and the the room was cleaned by the staff.

This sentence has many words because the writer wanted to explain every single detail of the plan without stopping to think about whether the reader would follow the argument or remember the main point at all.`;

const CATEGORY_KEYS = { clarity: 'catClarity', style: 'catStyle', length: 'catLength' };
const ISSUE_KEYS = {
  passive: 'issuePassive',
  adverb: 'issueAdverb',
  weasel: 'issueWeasel',
  wordy: 'issueWordy',
  cliche: 'issueCliche',
  ai: 'issueAi',
  repetition: 'issueRepetition',
  longSentence: 'issueLongSentence',
};
const BAND_KEYS = {
  veryEasy: 'bandVeryEasy',
  easy: 'bandEasy',
  standard: 'bandStandard',
  difficult: 'bandDifficult',
  veryDifficult: 'bandVeryDifficult',
};

const root = document.getElementById('app');
const locale = host.locale || t.locale;
const numberFormat = (value) => Number(value).toLocaleString(locale);

const state = {
  filter: 'all',
  tooLarge: false,
  text: '',
  issues: [],
  metrics: { words: 0, sentences: 0, flesch: null, grade: null, easeBand: null, readingMinutes: 0, avgSentenceWords: 0 },
};

// MARK: - Input

const fileInput = h('input', {
  type: 'file',
  accept: '.txt,.md,.markdown,text/plain,text/markdown',
  hidden: true,
  'aria-hidden': 'true',
  tabindex: '-1',
});

const textarea = h('textarea', {
  class: 'mk-textarea prose-input',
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
    analyzeText(textarea.value);
    renderResult();
  }, 140);
});

function loadText(text) {
  textarea.value = String(text ?? '');
  state.filter = 'all';
  analyzeText(textarea.value);
  renderResult();
}

function loadSample() {
  loadText(SAMPLE);
}

function clearInput() {
  if (!textarea.value) return;
  textarea.value = '';
  state.filter = 'all';
  analyzeText('');
  renderResult();
  textarea.focus();
  clearButton.disabled = false;
}

function analyzeText(text) {
  state.text = text;
  clearButton.disabled = !text;
  state.tooLarge = text.length > MAX_CHARS;
  if (state.tooLarge) {
    state.issues = [];
    state.metrics = { words: 0, sentences: 0, flesch: null, grade: null, easeBand: null, readingMinutes: 0, avgSentenceWords: 0 };
    return;
  }
  const result = lint(text);
  state.issues = result.issues;
  state.metrics = result.metrics;
}

// MARK: - Result

const resultRoot = h('div', { class: 'result-root' });

function clip(value, max = 90) {
  const text = String(value ?? '');
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function issueMessage(issue) {
  const key = ISSUE_KEYS[issue.rule] || issue.rule;
  if (issue.rule === 'wordy') return t(key, { match: clip(issue.match), suggestion: issue.suggestion });
  if (issue.rule === 'longSentence') return t(key, { words: issue.words, limit: issue.limit });
  return t(key, { match: clip(issue.match) });
}

function issueCard(issue) {
  const categoryKey = CATEGORY_KEYS[issue.category] || issue.category;
  const excerpt = excerptAround(state.text, issue.start, issue.end);
  const line = lineNumberAt(state.text, issue.start);
  return h(
    'li',
    { class: `issue issue-${issue.category}`, 'data-rule': issue.rule },
    h(
      'div',
      { class: 'issue-head' },
      h('span', { class: `badge badge-${issue.category}` }, t(categoryKey)),
      h('span', { class: 'issue-line' }, t('lineLabel', { n: numberFormat(line) })),
    ),
    h('p', { class: 'issue-message' }, issueMessage(issue)),
    h(
      'p',
      { class: 'issue-excerpt' },
      excerpt.before,
      h('mark', null, excerpt.match),
      excerpt.after,
    ),
  );
}

function stat(label, value, tone = '') {
  return h(
    'div',
    { class: `stat ${tone}`.trim() },
    h('strong', { class: 'stat-value' }, value),
    h('span', { class: 'stat-label' }, label),
  );
}

function buildReport() {
  return state.issues
    .map((issue) => `${t('lineLabel', { n: lineNumberAt(state.text, issue.start) })}: ${issueMessage(issue)}`)
    .join('\n');
}

async function copyReport() {
  if (!state.issues.length) return;
  const ok = await copyText(buildReport());
  toast(ok ? t('copied') : t('copyFailed'));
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

  const hasText = state.text.trim().length > 0;
  if (!hasText) {
    render(resultRoot, h('div', { class: 'mk-empty' }, t('emptyHint')));
    return;
  }

  const metrics = state.metrics;
  if (!metrics.words) {
    render(resultRoot, h('div', { class: 'mk-card result-card' }, h('p', { class: 'mk-note' }, t('noProse'))));
    return;
  }

  const totalIssues = state.issues.length;
  const easeValue = metrics.flesch === null ? '—' : String(Math.round(metrics.flesch));
  const timeValue = metrics.readingMinutes ? t('minutes', { n: metrics.readingMinutes }) : '—';
  const bandLabel = metrics.easeBand ? t(BAND_KEYS[metrics.easeBand]) : '';
  const metricsLine = t('metricsLine', {
    grade: metrics.grade === null ? '—' : metrics.grade.toFixed(1),
    words: numberFormat(metrics.words),
    sentences: numberFormat(metrics.sentences),
    avg: metrics.avgSentenceWords.toFixed(1),
  });

  const summaryCard = h(
    'div',
    { class: 'mk-card summary-card' },
    h(
      'div',
      { class: 'stats' },
      stat(t('statIssues'), numberFormat(totalIssues), totalIssues ? 'is-warning' : ''),
      stat(t('statEase'), easeValue),
      stat(t('statTime'), timeValue),
    ),
    h('p', { class: 'mk-note readability-note' }, `${bandLabel ? `${bandLabel} · ` : ''}${metricsLine}`),
    h(
      'div',
      { class: 'mk-actions result-actions' },
      h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'copy-report', disabled: !totalIssues, onclick: copyReport }, t('copyReport')),
    ),
  );

  const counts = { clarity: 0, style: 0, length: 0 };
  for (const issue of state.issues) counts[issue.category] = (counts[issue.category] || 0) + 1;
  const filterItems = [
    ['all', t('filterAll')],
    ['clarity', `${t('filterClarity')} ${numberFormat(counts.clarity)}`],
    ['style', `${t('filterStyle')} ${numberFormat(counts.style)}`],
    ['length', `${t('filterLength')} ${numberFormat(counts.length)}`],
  ];
  const chips = h(
    'div',
    { class: 'mk-chips issue-filters', role: 'group', 'aria-label': t('filterLabel') },
    filterItems.map(([id, label]) =>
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

  const visible = state.issues.filter((issue) => state.filter === 'all' || issue.category === state.filter);
  let issuesBody;
  if (totalIssues === 0) {
    issuesBody = h('div', { class: 'mk-card no-issues-card' }, t('noIssues'));
  } else if (visible.length === 0) {
    issuesBody = h('div', { class: 'mk-card no-issues-card' }, t('noViewIssues'));
  } else {
    const shown = visible.slice(0, MAX_ISSUES);
    issuesBody = [
      h('ul', { class: 'issue-list' }, ...shown.map(issueCard)),
      visible.length > MAX_ISSUES
        ? h('p', { class: 'mk-note' }, t('issueLimit', { shown: numberFormat(MAX_ISSUES), total: numberFormat(visible.length) }))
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
    h('p', { class: 'mk-note english-note' }, t('englishNote')),
  ),
  resultRoot,
  h('p', { class: 'mk-note privacy-note' }, t('privacy')),
);

analyzeText('');
renderResult();
host.ready();
