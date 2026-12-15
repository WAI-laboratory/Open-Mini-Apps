import { copyText, createI18n, h, header, host, prefs, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { diffLines, diffWords, unified } from './diff.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');
const MAX_LINES = 1500;
const MAX_CHARS = 200000;

const state = {
  mode: prefs.get('diff.mode', 'line') === 'word' ? 'word' : 'line',
  ignoreWhitespace: Boolean(prefs.get('diff.ignoreWhitespace', false)),
  ignoreCase: Boolean(prefs.get('diff.ignoreCase', false)),
  showUnchanged: prefs.get('diff.showUnchanged', true) !== false,
};

const area = (label, attrs = {}) =>
  h('textarea', {
    class: 'mk-textarea',
    rows: '8',
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: t('paste'),
    'aria-label': label,
    ...attrs,
  });

const original = area(t('original'), { oninput: invalidateComparison });
const changed = area(t('changed'), { oninput: invalidateComparison });
const summary = h('p', { class: 'mk-note', 'aria-live': 'polite' });
const diffView = h('div', { class: 'diff-view' });
let lastUnified = '';
const copyButton = h(
  'button',
  {
    type: 'button',
    class: 'mk-button secondary',
    disabled: true,
    onclick: async () => {
      if (!lastUnified) return;
      toast((await copyText(lastUnified)) ? t('copied') : t('copyFailed'));
    },
  },
  t('copy'),
);

function setUnified(text) {
  lastUnified = text;
  copyButton.disabled = !text;
}

function clearComparison(message) {
  setUnified('');
  if (summary.textContent !== message) summary.textContent = message;
  render(diffView);
  diffView.hidden = true;
}

function invalidateComparison() {
  clearComparison(t(original.value || changed.value ? 'compareAgain' : 'empty'));
}

function saveOptions() {
  prefs.set('diff.mode', state.mode);
  prefs.set('diff.ignoreWhitespace', state.ignoreWhitespace);
  prefs.set('diff.ignoreCase', state.ignoreCase);
  prefs.set('diff.showUnchanged', state.showUnchanged);
}

function tooLarge() {
  return original.value.length > MAX_CHARS || changed.value.length > MAX_CHARS || original.value.split('\n').length > MAX_LINES || changed.value.split('\n').length > MAX_LINES;
}

function lineNumber(value) {
  return value === null || value === undefined ? '' : String(value + 1);
}

function tokensFor(tokens, side) {
  return tokens
    .filter((token) => token.type === 'same' || token.type === side)
    .map((token) => (token.type === 'same' ? document.createTextNode(token.text) : h(token.type === 'remove' ? 'del' : 'ins', null, token.text)));
}

function renderLineDiff(result) {
  const ops = result.ops;
  const pairs = new Map();
  for (let i = 0; i < ops.length; ) {
    if (ops[i].type === 'same') {
      i += 1;
      continue;
    }
    let j = i;
    while (j < ops.length && ops[j].type !== 'same') j += 1;
    const pair = wordPairSafe(ops, i, j);
    if (pair) {
      ops.slice(i, j).forEach((op) => {
        if (op.type === 'remove') pairs.set(`remove:${op.a}`, { tokens: pair, side: 'remove' });
        if (op.type === 'add') pairs.set(`add:${op.b}`, { tokens: pair, side: 'add' });
      });
    }
    i = j;
  }
  const visible = state.showUnchanged ? ops : ops.filter((op) => op.type !== 'same');
  render(
    diffView,
    h(
      'div',
      { class: 'diff-lines', role: 'table', 'aria-label': t('lineMode') },
      visible.map((op) => {
        const tokens = op.type === 'same' ? null : pairs.get(`${op.type}:${op.type === 'remove' ? op.a : op.b}`);
        return h(
          'div',
          { class: `diff-line diff-${op.type}`, role: 'row' },
          h('span', { class: 'diff-num', role: 'cell' }, lineNumber(op.a)),
          h('span', { class: 'diff-num', role: 'cell' }, lineNumber(op.b)),
          h('span', { class: 'diff-sign', role: 'cell', 'aria-hidden': 'true' }, op.type === 'add' ? '+' : op.type === 'remove' ? '−' : ' '),
          h('span', { class: 'diff-text', role: 'cell' }, tokens ? tokensFor(tokens.tokens, tokens.side) : op.text || ' '),
        );
      }),
    ),
  );
}

function wordPairSafe(ops, start, end) {
  const block = ops.slice(start, end);
  const removes = block.filter((op) => op.type === 'remove');
  const adds = block.filter((op) => op.type === 'add');
  if (removes.length !== 1 || adds.length !== 1) return null;
  return diffWords(removes[0].text, adds[0].text, { ignoreWhitespace: state.ignoreWhitespace, ignoreCase: state.ignoreCase });
}

function renderWordDiff(ops) {
  render(
    diffView,
    h(
      'div',
      { class: 'diff-inline', role: 'text', 'aria-label': t('wordDiff') },
      ops.map((op) => (op.type === 'same' ? document.createTextNode(op.text) : h(op.type === 'remove' ? 'del' : 'ins', null, op.text))),
    ),
  );
}

function run() {
  if (!original.value && !changed.value) {
    clearComparison(t('empty'));
    return;
  }
  if (tooLarge()) {
    clearComparison(t('tooLarge', { lines: MAX_LINES.toLocaleString(), chars: MAX_CHARS.toLocaleString() }));
    return;
  }
  const options = { ignoreWhitespace: state.ignoreWhitespace, ignoreCase: state.ignoreCase };
  const lineResult = diffLines(original.value, changed.value, options);
  setUnified(unified(lineResult.ops, { context: 3, aLabel: t('original'), bLabel: t('changed') }));
  const counts = lineResult.counts;
  summary.textContent = counts.add === 0 && counts.remove === 0 ? t('noChanges') : t('summary', { added: counts.add, removed: counts.remove });
  if (state.mode === 'word') renderWordDiff(diffWords(original.value, changed.value, options));
  else renderLineDiff(lineResult);
  diffView.hidden = false;
}

function toggle(label, checked, onChange) {
  return h(
    'label',
    { class: 'mk-toggle' },
    h('span', null, label),
    h('input', {
      type: 'checkbox',
      checked,
      onchange: (event) => {
        onChange(event.target.checked);
        saveOptions();
        run();
      },
    }),
  );
}

function modeButton(id, label) {
  return h(
    'button',
    {
      type: 'button',
      class: 'mk-chip',
      'aria-pressed': state.mode === id ? 'true' : 'false',
      onclick: () => {
        state.mode = id;
        saveOptions();
        drawModes();
        run();
      },
    },
    label,
  );
}

const modes = h('div', { class: 'mk-chips', role: 'group', 'aria-label': t('options') });

function drawModes() {
  render(modes, modeButton('line', t('lineMode')), modeButton('word', t('wordMode')));
}

function draw() {
  drawModes();
  render(
    root,
    header(t('title'), t('subtitle')),
    h(
      'div',
      { class: 'diff-inputs' },
      h('label', { class: 'mk-field' }, h('span', null, t('original')), original),
      h('label', { class: 'mk-field' }, h('span', null, t('changed')), changed),
    ),
    h(
      'div',
      { class: 'mk-card options' },
      modes,
      toggle(t('ignoreWhitespace'), state.ignoreWhitespace, (value) => (state.ignoreWhitespace = value)),
      toggle(t('ignoreCase'), state.ignoreCase, (value) => (state.ignoreCase = value)),
      toggle(t('showUnchanged'), state.showUnchanged, (value) => (state.showUnchanged = value)),
    ),
    h(
      'div',
      { class: 'mk-actions' },
      h('button', { type: 'button', class: 'mk-button', onclick: run }, t('compare')),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          onclick: () => {
            [original.value, changed.value] = [changed.value, original.value];
            run();
          },
        },
        t('swap'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'mk-button secondary',
          onclick: () => {
            original.value = '';
            changed.value = '';
            run();
          },
        },
        t('clear'),
      ),
      copyButton,
    ),
    summary,
    diffView,
    h('p', { class: 'mk-note' }, t('privacy')),
  );
  run();
}

draw();
host.ready();
