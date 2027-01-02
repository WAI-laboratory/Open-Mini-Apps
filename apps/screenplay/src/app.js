import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { analyzeFountain } from './fountain.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const MAX_CHARS = 200000;
const MAX_FILE_BYTES = 5_000_000;
const MAX_CAST = 8;
const SAMPLE = `Title: The Coffee Shop
Credit: Written by
Author: Mina Park
Draft date: January 2027

INT. COFFEE SHOP - MORNING

Steam rises from a cup on the counter. MAYA (20s) types on her phone.

MAYA
(without looking up)
They said the script was due today?

JOHN
It is due today.

Maya looks up. John smiles.

JOHN (V.O.)
Every deadline starts with coffee.

CUT TO:

EXT. CITY STREET - DAY

Maya runs through the rain with her notebook.

FADE OUT.`;

const root = document.getElementById('app');
const locale = host.locale || t.locale;
const numberFormat = (value) => Number(value).toLocaleString(locale);

const state = {
  text: '',
  tooLarge: false,
  parsed: { titlePage: [], nodes: [], stats: { scenes: 0, actionWords: 0, dialogueWords: 0, totalWords: 0, characters: [], characterCount: 0 }, estimate: { lines: 0, pages: 0, minutes: 0 } },
};

// MARK: - Input

const fileInput = h('input', {
  type: 'file',
  accept: '.fountain,.spmd,.txt,text/plain',
  hidden: true,
  'aria-hidden': 'true',
  tabindex: '-1',
});

const textarea = h('textarea', {
  class: 'mk-textarea fountain-input',
  rows: '14',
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

function analyzeText(text) {
  state.text = text;
  clearButton.disabled = !text;
  state.tooLarge = text.length > MAX_CHARS;
  state.parsed = state.tooLarge
    ? { titlePage: [], nodes: [], stats: { scenes: 0, actionWords: 0, dialogueWords: 0, totalWords: 0, characters: [], characterCount: 0 }, estimate: { lines: 0, pages: 0, minutes: 0 } }
    : analyzeFountain(text);
}

function loadText(text) {
  textarea.value = String(text ?? '');
  analyzeText(textarea.value);
  renderResult();
}

function loadSample() {
  loadText(SAMPLE);
}

function clearInput() {
  if (!textarea.value) return;
  textarea.value = '';
  analyzeText('');
  renderResult();
  textarea.focus();
  clearButton.disabled = false;
}

// MARK: - Result

const resultRoot = h('div', { class: 'result-root' });

function stat(label, value, tone = '') {
  return h(
    'div',
    { class: `stat ${tone}`.trim() },
    h('strong', { class: 'stat-value' }, value),
    h('span', { class: 'stat-label' }, label),
  );
}

async function copyFountain() {
  if (!state.text.trim()) return;
  const ok = await copyText(textarea.value);
  toast(ok ? t('copied') : t('copyFailed'));
}

function downloadFountain() {
  if (!state.text.trim()) return;
  try {
    const blob = new Blob([textarea.value], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = h('a', { href: url, download: 'screenplay.fountain' });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  } catch {
    toast(t('copyFailed'));
  }
}

function titleClass(key) {
  const lower = String(key).toLowerCase();
  if (lower === 'title') return 'tp-title';
  if (lower === 'credit') return 'tp-credit';
  if (lower === 'author' || lower === 'authors') return 'tp-author';
  if (lower === 'contact') return 'tp-contact';
  return 'tp-meta';
}

function titleElement(entry) {
  const tag = String(entry.key).toLowerCase() === 'title' ? 'h1' : 'p';
  return h(tag, { class: titleClass(entry.key) }, entry.value || entry.key);
}

function nodeElement(node) {
  if (node.type === 'scene') {
    return h(
      'h3',
      { class: 'scene-heading' },
      node.text,
      node.number ? h('span', { class: 'scene-number' }, node.number) : null,
    );
  }
  if (node.type === 'action') return h('p', { class: 'action' }, node.text);
  if (node.type === 'character') return h('p', { class: 'character' }, node.text);
  if (node.type === 'parenthetical') return h('p', { class: 'parenthetical' }, node.text);
  if (node.type === 'dialogue') return h('p', { class: 'dialogue' }, node.text);
  if (node.type === 'transition') return h('p', { class: 'transition' }, node.text);
  if (node.type === 'centered') return h('p', { class: 'centered' }, node.text);
  return null;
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
  if (!state.text.trim()) {
    render(resultRoot, h('div', { class: 'mk-empty' }, t('emptyHint')));
    return;
  }

  const { titlePage, nodes, stats, estimate } = state.parsed;
  const pagesValue = estimate.pages ? estimate.pages.toFixed(1) : '0';
  const minutesValue = estimate.minutes ? t('minutes', { n: estimate.minutes.toFixed(1) }) : '—';

  const castBlock =
    stats.characters.length > 0
      ? h(
          'div',
          { class: 'cast-block' },
          h('span', { class: 'group-label' }, t('castLabel')),
          h(
            'ul',
            { class: 'mk-list cast-list' },
            stats.characters.slice(0, MAX_CAST).map((person) =>
              h(
                'li',
                { class: 'mk-row' },
                h('span', { class: 'mk-row-main mk-row-title' }, person.name),
                h('span', { class: 'mk-row-value' }, t('wordCount', { n: numberFormat(person.words) })),
              ),
            ),
          ),
          stats.characters.length > MAX_CAST
            ? h('p', { class: 'mk-note cast-more' }, t('castMore', { n: numberFormat(stats.characters.length - MAX_CAST) }))
            : null,
        )
      : null;

  const summaryCard = h(
    'div',
    { class: 'mk-card summary-card' },
    h(
      'div',
      { class: 'stats' },
      stat(t('statScenes'), numberFormat(stats.scenes)),
      stat(t('statPages'), pagesValue),
      stat(t('statMinutes'), minutesValue),
    ),
    h(
      'p',
      { class: 'mk-note stats-line' },
      t('statsLine', { dialogue: numberFormat(stats.dialogueWords), action: numberFormat(stats.actionWords) }),
    ),
    h(
      'div',
      { class: 'mk-actions result-actions' },
      h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'copy', onclick: copyFountain }, t('copyFountain')),
      h('button', { type: 'button', class: 'mk-button secondary', 'data-action': 'download', onclick: downloadFountain }, t('download')),
    ),
    castBlock,
  );

  const previewChildren = [];
  if (titlePage.length) {
    previewChildren.push(h('div', { class: 'title-page' }, ...titlePage.map(titleElement)));
  }
  const nodeElements = nodes.map(nodeElement).filter(Boolean);
  if (nodeElements.length) previewChildren.push(h('div', { class: 'script-body' }, ...nodeElements));
  if (!previewChildren.length) previewChildren.push(h('p', { class: 'mk-note no-preview' }, t('noPreview')));

  const previewSection = h(
    'section',
    { class: 'mk-section preview-section' },
    h('h2', null, t('previewLabel')),
    h('article', { class: 'screenplay-paper', 'aria-label': t('previewLabel') }, ...previewChildren),
  );

  render(resultRoot, summaryCard, previewSection);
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
    h('p', { class: 'mk-note syntax-note' }, t('syntaxNote')),
  ),
  resultRoot,
  h('p', { class: 'mk-note privacy-note' }, t('privacy')),
);

analyzeText('');
renderResult();
host.ready();
