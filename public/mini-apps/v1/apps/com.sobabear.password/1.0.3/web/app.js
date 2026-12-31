import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  MAX_LENGTH,
  MAX_WORDS,
  MIN_LENGTH,
  MIN_WORDS,
  entropyBits,
  generatePassphrase,
  generatePassword,
  secondsToCrack,
  strengthBand,
} from './password.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const root = document.getElementById('app');

function cryptoSource() {
  const buffer = new Uint32Array(64);
  let index = buffer.length;
  return () => {
    if (index === buffer.length) {
      crypto.getRandomValues(buffer);
      index = 0;
    }
    return buffer[index++];
  };
}
const rng = cryptoSource();

const saved = prefs.get('password.settings', {});
const state = {
  mode: saved.mode === 'passphrase' ? 'passphrase' : 'password',
  length: Number.isInteger(saved.length) ? saved.length : 20,
  lower: saved.lower !== false,
  upper: saved.upper !== false,
  digits: saved.digits !== false,
  symbols: saved.symbols !== false,
  excludeAmbiguous: saved.excludeAmbiguous !== false,
  requireEach: saved.requireEach !== false,
  words: Number.isInteger(saved.words) ? saved.words : 6,
  separator: typeof saved.separator === 'string' ? saved.separator : '-',
  capitalize: Boolean(saved.capitalize),
  addNumber: Boolean(saved.addNumber),
  value: '',
  error: '',
  hidden: false,
  bits: 0,
};

function save() {
  const { mode, length, lower, upper, digits, symbols, excludeAmbiguous, requireEach, words, separator, capitalize, addNumber } = state;
  prefs.set('password.settings', { mode, length, lower, upper, digits, symbols, excludeAmbiguous, requireEach, words, separator, capitalize, addNumber });
}

function generate() {
  state.error = '';
  try {
    if (state.mode === 'password') {
      state.value = generatePassword(
        { length: state.length, lower: state.lower, upper: state.upper, digits: state.digits, symbols: state.symbols, excludeAmbiguous: state.excludeAmbiguous, requireEach: state.requireEach },
        rng,
      );
      state.bits = entropyBits({ length: state.length, lower: state.lower, upper: state.upper, digits: state.digits, symbols: state.symbols, excludeAmbiguous: state.excludeAmbiguous });
    } else {
      state.value = generatePassphrase({ words: state.words, separator: state.separator, capitalize: state.capitalize, addNumber: state.addNumber }, rng);
      state.bits = entropyBits({ addNumber: state.addNumber }, { words: state.words });
    }
  } catch (error) {
    state.value = '';
    state.bits = 0;
    const code = String(error && error.message);
    state.error = code === 'length' ? t('lengthError') : code === 'classes' ? t('classError') : code === 'each' ? t('eachError') : code === 'words' ? t('wordsError') : t('classError');
  }
  state.hidden = false;
}

function formatNumber(n) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(n);
}

function formatSeconds(seconds) {
  if (!Number.isFinite(seconds) || seconds < 1) return t('instant');
  if (seconds < 60) return t('seconds', { n: formatNumber(Math.round(seconds)) });
  if (seconds < 3600) return t('minutes', { n: formatNumber(Math.round(seconds / 60)) });
  if (seconds < 86400) return t('hours', { n: formatNumber(Math.round(seconds / 3600)) });
  if (seconds < 31536000) return t('days', { n: formatNumber(Math.round(seconds / 86400)) });
  const years = seconds / 31536000;
  if (years > 1e15) return t('centuries', { n: new Intl.NumberFormat(locale, { notation: 'scientific', maximumFractionDigits: 2 }).format(years) });
  return t('years', { n: new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(years) });
}

function strengthLabel(band) {
  return t(band);
}

const resultBox = h('div');

function drawResult() {
  const band = strengthBand(state.bits);
  const weak = state.bits > 0 && state.bits < 60;
  render(
    resultBox,
    state.error ? h('p', { class: 'mk-error', role: 'alert' }, state.error) : null,
    !state.error
      ? h(
          'div',
          { class: 'mk-card secret-card' },
          h('code', { class: 'secret', 'aria-label': t('generate') }, state.hidden ? '•'.repeat(Math.min(32, state.value.length || 16)) : state.value),
          h(
            'div',
            { class: 'mk-actions' },
            h('button', { type: 'button', class: 'mk-button', onclick: generate }, t('regenerate')),
            h(
              'button',
              {
                type: 'button',
                class: 'mk-button secondary',
                onclick: async () => toast((await copyText(state.value)) ? t('copied') : t('copyFailed')),
              },
              t('copy'),
            ),
            h(
              'button',
              {
                type: 'button',
                class: 'mk-button secondary',
                onclick: () => {
                  state.hidden = !state.hidden;
                  drawResult();
                },
              },
              state.hidden ? t('show') : t('hide'),
            ),
          ),
        )
      : null,
    state.bits > 0
      ? h(
          'div',
          { class: 'mk-card entropy' },
          h('div', { class: 'entropy-row' }, h('span', null, t('entropy')), h('strong', null, t('bits', { bits: state.bits.toFixed(1) }))),
          h('div', { class: 'entropy-row' }, h('span', null, t('strength')), h('strong', { class: `band ${band}` }, strengthLabel(band))),
          h('div', { class: 'entropy-row' }, h('span', null, t('offlineTime')), h('strong', null, formatSeconds(secondsToCrack(state.bits, 1e10)))),
          h('div', { class: 'entropy-row' }, h('span', null, t('onlineTime')), h('strong', null, formatSeconds(secondsToCrack(state.bits, 1e3)))),
          h('p', { class: 'mk-note' }, t('assumptions', { online: formatNumber(1000), offline: formatNumber(10000000000) })),
        )
      : null,
    weak ? h('p', { class: 'mk-note warn' }, t('weakWarning')) : null,
    h('p', { class: 'mk-note' }, t('noStore')),
  );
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
        save();
        generate();
        drawResult();
      },
    }),
  );
}

function numberField(label, value, min, max, onChange) {
  return h(
    'label',
    { class: 'mk-field' },
    h('span', null, label),
    h('input', {
      class: 'mk-input',
      type: 'number',
      inputmode: 'numeric',
      min: String(min),
      max: String(max),
      value: String(value),
      onchange: (event) => {
        const next = Math.trunc(Number(event.target.value));
        const clean = Number.isFinite(next) ? Math.min(max, Math.max(min, next)) : value;
        onChange(clean);
        save();
        generate();
        drawResult();
        event.target.value = String(clean);
      },
    }),
  );
}

function passwordControls() {
  return [
    numberField(t('length'), state.length, MIN_LENGTH, MAX_LENGTH, (value) => (state.length = value)),
    h(
      'div',
      { class: 'mk-card options' },
      toggle(t('lower'), state.lower, (value) => (state.lower = value)),
      toggle(t('upper'), state.upper, (value) => (state.upper = value)),
      toggle(t('digits'), state.digits, (value) => (state.digits = value)),
      toggle(t('symbols'), state.symbols, (value) => (state.symbols = value)),
      toggle(t('excludeAmbiguous'), state.excludeAmbiguous, (value) => (state.excludeAmbiguous = value)),
      toggle(t('requireEach'), state.requireEach, (value) => (state.requireEach = value)),
    ),
  ];
}

function passphraseControls() {
  return [
    numberField(t('words'), state.words, MIN_WORDS, MAX_WORDS, (value) => (state.words = value)),
    h(
      'label',
      { class: 'mk-field' },
      h('span', null, t('separator')),
      h(
        'select',
        {
          class: 'mk-select',
          onchange: (event) => {
            state.separator = event.target.value;
            save();
            generate();
            drawResult();
          },
        },
        [
          ['-', '-'],
          [' ', 'space'],
          ['.', '.'],
          ['_', '_'],
        ].map(([value, label]) => h('option', { value, selected: state.separator === value }, label)),
      ),
    ),
    h('div', { class: 'mk-card options' }, toggle(t('capitalize'), state.capitalize, (value) => (state.capitalize = value)), toggle(t('addNumber'), state.addNumber, (value) => (state.addNumber = value))),
  ];
}

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'password', label: t('password') },
        { id: 'passphrase', label: t('passphrase') },
      ],
      state.mode,
      (id) => {
        state.mode = id;
        save();
        generate();
        draw();
      },
      t('title'),
    ),
    ...(state.mode === 'password' ? passwordControls() : passphraseControls()),
    resultBox,
    h('p', { class: 'mk-note' }, t('wordList')),
  );
  drawResult();
}

generate();
draw();
host.ready();
