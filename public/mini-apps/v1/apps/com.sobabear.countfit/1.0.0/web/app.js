import { createI18n, h, header, host, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { TARGETS, measure, targetProgress } from './count.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const MAX_CHARS = 200000;
const MAX_FILE_BYTES = 5_000_000;
const SAMPLE = `Launch day is here! 🚀 Read the full notes at https://example.com/launch and tell us what you think about the new release. We built it for writers and creators who share work every day. Thanks for reading!

오늘 새 버전을 공개합니다! 자세한 내용은 블로그에서 확인해 주세요. 여러분의 생각을 댓글로 남겨 주세요.`;

const TARGET_KEYS = {
  x: 'targetX',
  threads: 'targetThreads',
  instagram: 'targetInstagram',
  youtubeTitle: 'targetYoutubeTitle',
  youtubeDescription: 'targetYoutubeDescription',
  seoTitle: 'targetSeoTitle',
  seoDescription: 'targetSeoDescription',
  custom: 'targetCustom',
};

const root = document.getElementById('app');
const locale = host.locale || t.locale;
const localeLower = String(locale).toLowerCase();
const region = String(host.region || '').toUpperCase();
const isKo = localeLower.startsWith('ko') || region === 'KR';
const isJa = localeLower.startsWith('ja') || region === 'JP';
const numberFormat = (value) => Number(value).toLocaleString(locale);

const EMPTY_COUNTS = measure('');
const state = {
  targetId: 'x',
  customLimit: '1000',
  text: '',
  tooLarge: false,
  counts: EMPTY_COUNTS,
};

function parseCustomLimit(raw) {
  const value = Number(raw);
  if (!Number.isFinite(value)) return 1;
  return Math.max(1, Math.min(1000000, Math.round(value)));
}

// MARK: - Input

const fileInput = h('input', {
  type: 'file',
  accept: '.txt,.md,.markdown,text/plain,text/markdown',
  hidden: true,
  'aria-hidden': 'true',
  tabindex: '-1',
});

const textarea = h('textarea', {
  class: 'mk-textarea count-input',
  rows: '10',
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
    refreshTarget();
    renderMetrics();
  }, 140);
});

function analyzeText(text) {
  state.text = text;
  clearButton.disabled = !text;
  state.tooLarge = text.length > MAX_CHARS;
  state.counts = state.tooLarge ? EMPTY_COUNTS : measure(text);
}

function loadText(text) {
  textarea.value = String(text ?? '');
  analyzeText(textarea.value);
  refreshTarget();
  renderMetrics();
}

function loadSample() {
  loadText(SAMPLE);
}

function clearInput() {
  if (!textarea.value) return;
  textarea.value = '';
  analyzeText('');
  refreshTarget();
  renderMetrics();
  textarea.focus();
  clearButton.disabled = false;
}

// MARK: - Target

const targetChips = h('div', { class: 'mk-chips target-chips', role: 'group', 'aria-label': t('targetLabel') });
const targetRoot = h('div', { class: 'target-root' });
let refreshTarget = () => {};

function activeTarget() {
  const base = TARGETS.find((target) => target.id === state.targetId) || TARGETS[0];
  if (!base.custom) return base;
  return { ...base, limit: parseCustomLimit(state.customLimit) };
}

function renderTargetChips() {
  render(
    targetChips,
    TARGETS.map((target) =>
      h(
        'button',
        {
          type: 'button',
          class: 'mk-chip',
          'aria-pressed': state.targetId === target.id ? 'true' : 'false',
          'data-target': target.id,
          onclick: () => {
            if (state.targetId === target.id) return;
            state.targetId = target.id;
            renderTargetChips();
            renderTargetCard();
          },
        },
        t(TARGET_KEYS[target.id]),
      ),
    ),
  );
}

function renderTargetCard() {
  const base = TARGETS.find((target) => target.id === state.targetId) || TARGETS[0];
  const usedNode = h('strong', { class: 'target-used' });
  const limitNode = h('span', { class: 'target-limit' });
  const bar = h('div', { class: 'progress-track', role: 'progressbar', 'aria-label': t('progressLabel'), 'aria-valuemin': '0' });
  const fill = h('div', { class: 'progress-fill' });
  bar.append(fill);
  const statusNode = h('p', { class: 'target-status' });
  const unitNode = h('span', { class: 'target-unit' });

  const update = () => {
    const target = activeTarget();
    const progress = targetProgress(state.counts, target);
    usedNode.textContent = numberFormat(progress.used);
    limitNode.textContent = `/ ${numberFormat(progress.limit)}`;
    fill.style.width = `${progress.percent}%`;
    bar.classList.toggle('is-over', progress.over > 0);
    bar.setAttribute('aria-valuenow', String(progress.used));
    bar.setAttribute('aria-valuemax', String(progress.limit));
    if (progress.over > 0) {
      statusNode.textContent = t('overBy', { n: numberFormat(progress.over) });
      statusNode.classList.add('is-over');
    } else {
      statusNode.textContent = t('remaining', { n: numberFormat(progress.remaining) });
      statusNode.classList.remove('is-over');
    }
    unitNode.textContent = target.kind === 'weighted' ? t('unitWeighted') : t('unitChars');
  };

  const children = [
    h(
      'div',
      { class: 'target-head' },
      h('span', { class: 'target-name' }, t(TARGET_KEYS[base.id])),
      unitNode,
    ),
    h('p', { class: 'target-count' }, usedNode, ' ', limitNode),
    bar,
    statusNode,
  ];

  if (base.id === 'x') {
    children.push(h('p', { class: 'mk-note target-note' }, t('xNote')));
  }

  if (base.custom) {
    const customInput = h('input', {
      class: 'mk-input custom-input',
      type: 'number',
      min: '1',
      max: '1000000',
      step: '10',
      inputmode: 'numeric',
      value: state.customLimit,
      oninput: (event) => {
        state.customLimit = event.target.value;
        update();
      },
    });
    children.push(h('label', { class: 'mk-field custom-field' }, h('span', null, t('customLimit')), customInput));
  }

  refreshTarget = update;
  update();
  render(targetRoot, h('div', { class: 'mk-card target-card' }, ...children));
}

// MARK: - Metrics

const metricsRoot = h('div', { class: 'metrics-root' });

function formatDuration(minutes) {
  if (!minutes || minutes <= 0) return '—';
  if (minutes < 1) return t('seconds', { n: Math.max(1, Math.round(minutes * 60)) });
  return t('minutes', { n: Math.ceil(minutes) });
}

function metricRow(label, value) {
  return h('li', { class: 'mk-row' }, h('span', { class: 'mk-row-main mk-row-title' }, label), h('span', { class: 'mk-row-value' }, value));
}

function renderMetrics() {
  if (state.tooLarge) {
    render(
      metricsRoot,
      h(
        'div',
        { class: 'mk-card result-card' },
        h('p', { class: 'mk-note too-large', role: 'alert' }, t('tooLarge', { chars: numberFormat(MAX_CHARS) })),
      ),
    );
    return;
  }
  if (!state.text.trim()) {
    render(metricsRoot, h('div', { class: 'mk-empty' }, t('emptyHint')));
    return;
  }

  const counts = state.counts;
  const rows = [
    [t('metricCharacters'), numberFormat(counts.characters)],
    [t('metricNoSpaces'), numberFormat(counts.charactersNoSpaces)],
    [t('metricWords'), numberFormat(counts.latinWords)],
  ];
  if (counts.cjkChars > 0) rows.push([t('metricCjk'), numberFormat(counts.cjkChars)]);
  rows.push(
    [t('metricX'), numberFormat(counts.xWeighted)],
    [t('metricReading'), formatDuration(counts.readingMinutes)],
    [t('metricSpeaking'), formatDuration(counts.speakingMinutes)],
  );
  if (isKo) {
    rows.push([t('metricNeis'), numberFormat(counts.neisBytes)]);
    rows.push([t('metricManuscriptKo'), t('unitSheets', { n: numberFormat(counts.manuscriptSheets200) })]);
  } else if (isJa) {
    rows.push([t('metricManuscriptJa'), t('unitSheets', { n: numberFormat(counts.manuscriptSheets400) })]);
  } else {
    rows.push([t('metricManuscriptEn'), numberFormat(counts.manuscriptPages)]);
  }

  const localeNote = isKo ? t('notesKo') : isJa ? t('notesJa') : t('notesManuscript');
  render(
    metricsRoot,
    h(
      'section',
      { class: 'mk-section metrics-section' },
      h('h2', null, t('metricsLabel')),
      h('ul', { class: 'mk-list metrics-list' }, ...rows.map(([label, value]) => metricRow(label, value))),
      h('p', { class: 'mk-note locale-note' }, localeNote),
    ),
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
  h(
    'section',
    { class: 'mk-section target-section' },
    h('h2', null, t('targetLabel')),
    targetChips,
    targetRoot,
  ),
  metricsRoot,
  h('p', { class: 'mk-note limits-note' }, t('limitsNote')),
  h('p', { class: 'mk-note privacy-note' }, t('privacy')),
);

renderTargetChips();
renderTargetCard();
analyzeText('');
refreshTarget();
renderMetrics();
host.ready();
