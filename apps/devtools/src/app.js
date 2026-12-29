import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  ENCODING_INPUT_LIMIT,
  HASHES,
  base64Decode,
  base64Encode,
  caseVariants,
  convertBase,
  decodeJWT,
  encodingByteCounts,
  formatJSON,
  hashText,
  hexDecode,
  hexEncode,
  htmlDecode,
  htmlEncode,
  parseTime,
  parseURL,
  textStats,
  unicodeEscape,
  unicodeUnescape,
  urlDecode,
  urlEncode,
  uuidV4,
} from './tools.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const root = document.getElementById('app');

// Only the selected tool is remembered. What people paste may be a secret, so it is never stored.
const TOOLS = ['json', 'base64', 'hex', 'escapes', 'url', 'hash', 'jwt', 'time', 'uuid', 'text', 'base'];
let tool = TOOLS.includes(prefs.get('devtools.tool')) ? prefs.get('devtools.tool') : 'json';

const area = (attrs = {}) =>
  h('textarea', {
    class: 'mk-textarea',
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: t('paste'),
    'aria-label': t('input'),
    ...attrs,
  });

const output = () => h('pre', { class: 'mk-output', 'aria-live': 'polite', 'aria-label': t('output') });

async function copy(text) {
  if (!text) return;
  toast((await copyText(text)) ? t('copied') : t('copyFailed'));
}

const copyButton = (getText) => h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copy(getText()) }, t('copy'));

function toggle(label, checked, onchange) {
  return h('label', { class: 'mk-toggle' }, h('span', null, label), h('input', { type: 'checkbox', checked, onchange: (event) => onchange(event.target.checked) }));
}

const ENCODING_ERROR_KEYS = {
  'lone-surrogate': 'encodingLoneSurrogate',
  'invalid-utf8': 'encodingUtf8',
  'odd-hex': 'hexErrorOdd',
  'invalid-hex': 'hexErrorInvalid',
  'invalid-entity': 'htmlError',
  'unknown-entity': 'htmlError',
  'invalid-codepoint': 'htmlError',
  'invalid-escape': 'escapeError',
};

function encodingErrorMessage(code) {
  const key = ENCODING_ERROR_KEYS[code];
  return key ? t(key) : t('encodingError');
}

function tooLongMessage() {
  return t('encodingTooLong', { n: ENCODING_INPUT_LIMIT.toLocaleString(locale) });
}

function byteCountsMessage(text) {
  const counts = encodingByteCounts(text);
  if (!counts.ok) return encodingErrorMessage(counts.error);
  return t('encodingBytes', { u8: counts.utf8.toLocaleString(locale), u16: counts.utf16le.toLocaleString(locale) });
}

/** A segments control that keeps its buttons in place so focus and arrow keys work. */
function choiceTabs(items, initial, onChange, label) {
  let current = initial;
  const node = segments(
    items,
    current,
    (id) => {
      if (id === current) return;
      current = id;
      [...node.children].forEach((button, index) => {
        button.setAttribute('aria-selected', items[index].id === id ? 'true' : 'false');
      });
      onChange(id);
    },
    label,
  );
  node.addEventListener('keydown', (event) => {
    const buttons = [...node.children];
    const index = buttons.indexOf(document.activeElement);
    if (index < 0) return;
    let next = null;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') next = (index + 1) % buttons.length;
    else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') next = (index - 1 + buttons.length) % buttons.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = buttons.length - 1;
    if (next === null) return;
    event.preventDefault();
    buttons[next].click();
    buttons[next].focus();
  });
  return node;
}

function rows(pairs) {
  return h(
    'ul',
    { class: 'mk-list kv' },
    pairs.map(([key, value]) =>
      h(
        'li',
        null,
        h(
          'button',
          { type: 'button', class: 'mk-row', onclick: () => copy(String(value)) },
          h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-detail' }, key), h('span', { class: 'mk-row-title mono' }, String(value))),
        ),
      ),
    ),
  );
}

// MARK: - Tools

const views = {
  json() {
    const input = area({ rows: '8' });
    const out = output();
    const error = h('p', { class: 'mk-error', role: 'alert' });
    let options = { sortKeys: false, minify: false };
    const run = () => {
      const result = formatJSON(input.value, options);
      out.textContent = result.ok ? result.output : '';
      error.textContent = result.ok || !result.error ? '' : t('jsonInvalid', { error: result.error });
    };
    input.addEventListener('input', run);
    return [
      input,
      h('div', { class: 'mk-card options' }, toggle(t('sortKeys'), false, (v) => ((options = { ...options, sortKeys: v }), run())), toggle(t('minify'), false, (v) => ((options = { ...options, minify: v }), run()))),
      error,
      out,
      h('div', { class: 'mk-actions' }, copyButton(() => out.textContent)),
    ];
  },

  base64() {
    const input = area({ rows: '5' });
    const encoded = output();
    const decoded = output();
    let urlSafe = false;
    const run = () => {
      encoded.textContent = input.value ? base64Encode(input.value, { urlSafe }) : '';
      const result = input.value.trim() ? base64Decode(input.value) : null;
      decoded.textContent = !result ? '' : !result.ok ? t('base64Invalid') : result.binary ? `${t('base64Binary')}\n${result.hex}` : result.text;
    };
    input.addEventListener('input', run);
    return [
      input,
      h('div', { class: 'mk-card options' }, toggle(t('urlSafe'), false, (v) => ((urlSafe = v), run()))),
      h('section', { class: 'mk-section' }, h('h2', null, t('encode')), encoded, h('div', { class: 'mk-actions' }, copyButton(() => encoded.textContent))),
      h('section', { class: 'mk-section' }, h('h2', null, t('decode')), decoded, h('div', { class: 'mk-actions' }, copyButton(() => decoded.textContent))),
    ];
  },

  url() {
    const input = area({ rows: '4' });
    const encoded = output();
    const decoded = output();
    const parsed = h('div');
    const run = () => {
      encoded.textContent = input.value ? urlEncode(input.value) : '';
      const d = input.value ? urlDecode(input.value) : null;
      decoded.textContent = !d ? '' : d.ok ? d.text : t('urlInvalid');
      const p = parseURL(input.value);
      render(
        parsed,
        p.ok ? [h('section', { class: 'mk-section' }, h('h2', null, t('urlParts')), rows(p.parts)), p.params.length ? h('section', { class: 'mk-section' }, h('h2', null, t('urlParams')), rows(p.params)) : null] : null,
      );
    };
    input.addEventListener('input', run);
    return [
      input,
      h('section', { class: 'mk-section' }, h('h2', null, t('encode')), encoded, h('div', { class: 'mk-actions' }, copyButton(() => encoded.textContent))),
      h('section', { class: 'mk-section' }, h('h2', null, t('decode')), decoded, h('div', { class: 'mk-actions' }, copyButton(() => decoded.textContent))),
      parsed,
    ];
  },

  hash() {
    const input = area({ rows: '5' });
    const list = h('div');
    let generation = 0;
    const run = async () => {
      const mine = ++generation;
      const text = input.value;
      const results = await Promise.all(HASHES.map(async (name) => [name, await hashText(name, text)]));
      if (mine === generation) render(list, rows(results));
    };
    input.addEventListener('input', run);
    run();
    return [input, h('section', { class: 'mk-section' }, list)];
  },

  jwt() {
    const input = area({ rows: '5' });
    const result = h('div');
    const when = (date) => (date ? `${date.toLocaleString(locale)} (${date.toISOString()})` : '—');
    const run = () => {
      if (!input.value.trim()) return render(result);
      const decoded = decodeJWT(input.value);
      if (!decoded.ok) return render(result, h('p', { class: 'mk-error', role: 'alert' }, t('jwtInvalid')));
      const timeRows = [
        [t('issued'), when(decoded.times.iat)],
        [t('notBefore'), when(decoded.times.nbf)],
        [t('expires'), decoded.times.exp ? `${when(decoded.times.exp)} · ${decoded.expired ? t('expired') : t('valid')}` : '—'],
      ];
      const headerText = JSON.stringify(decoded.header, null, 2);
      const payloadText = JSON.stringify(decoded.payload, null, 2);
      render(
        result,
        h('p', { class: 'mk-note' }, t('jwtNote')),
        h('section', { class: 'mk-section' }, h('h2', null, t('header')), h('pre', { class: 'mk-output' }, headerText), h('div', { class: 'mk-actions' }, copyButton(() => headerText))),
        h('section', { class: 'mk-section' }, h('h2', null, t('payload')), h('pre', { class: 'mk-output' }, payloadText), h('div', { class: 'mk-actions' }, copyButton(() => payloadText))),
        h('section', { class: 'mk-section' }, rows(timeRows)),
      );
    };
    input.addEventListener('input', run);
    return [input, result];
  },

  time() {
    const input = h('input', { class: 'mk-input mono', type: 'text', inputmode: 'text', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: t('timeInput'), 'aria-label': t('timeInput') });
    const result = h('div');
    const relative = (date) => {
      const seconds = Math.round((date.getTime() - Date.now()) / 1000);
      const steps = [
        ['year', 31536000],
        ['month', 2592000],
        ['day', 86400],
        ['hour', 3600],
        ['minute', 60],
        ['second', 1],
      ];
      const [unit, size] = steps.find(([, s]) => Math.abs(seconds) >= s) || ['second', 1];
      try {
        return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(seconds / size), unit);
      } catch {
        return `${seconds}s`;
      }
    };
    const run = () => {
      if (!input.value.trim()) return render(result);
      const date = parseTime(input.value);
      if (!date) return render(result, h('p', { class: 'mk-error', role: 'alert' }, t('timeInvalid')));
      render(
        result,
        h(
          'section',
          { class: 'mk-section' },
          rows([
            [t('local'), date.toLocaleString(locale, { dateStyle: 'full', timeStyle: 'long' })],
            [t('utc'), date.toUTCString()],
            [t('iso'), date.toISOString()],
            [t('unixSeconds'), Math.floor(date.getTime() / 1000)],
            [t('unixMs'), date.getTime()],
            [t('relative'), relative(date)],
          ]),
        ),
      );
    };
    input.addEventListener('input', run);
    return [
      input,
      h(
        'div',
        { class: 'mk-actions' },
        h(
          'button',
          {
            type: 'button',
            class: 'mk-button secondary',
            onclick: () => {
              input.value = String(Math.floor(Date.now() / 1000));
              run();
            },
          },
          t('now'),
        ),
      ),
      result,
    ];
  },

  uuid() {
    const out = output();
    const count = h('input', { class: 'mk-input', type: 'number', min: '1', max: '50', value: '5', inputmode: 'numeric', 'aria-label': t('count') });
    let upper = false;
    const run = () => {
      const n = Math.min(50, Math.max(1, Number.parseInt(count.value, 10) || 1));
      const ids = Array.from({ length: n }, uuidV4);
      out.textContent = (upper ? ids.map((id) => id.toUpperCase()) : ids).join('\n');
    };
    run();
    return [
      h('label', { class: 'mk-field' }, h('span', null, t('count')), count),
      h('div', { class: 'mk-card options' }, toggle(t('uppercase'), false, (v) => ((upper = v), run()))),
      h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button', onclick: run }, t('generate')), copyButton(() => out.textContent)),
      out,
    ];
  },

  text() {
    const input = area({ rows: '6' });
    const stats = h('div');
    const variants = h('div');
    const run = () => {
      const s = textStats(input.value);
      render(
        stats,
        rows([
          [t('characters'), s.characters.toLocaleString(locale)],
          [t('wordsLabel'), s.words.toLocaleString(locale)],
          [t('lines'), s.lines.toLocaleString(locale)],
          [t('bytes'), s.bytes.toLocaleString(locale)],
        ]),
      );
      render(variants, input.value.trim() ? rows(caseVariants(input.value)) : null);
    };
    input.addEventListener('input', run);
    run();
    return [input, h('section', { class: 'mk-section' }, stats), h('section', { class: 'mk-section' }, variants)];
  },

  base() {
    const input = h('input', { class: 'mk-input mono', type: 'text', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', placeholder: '255', 'aria-label': t('input') });
    const from = h(
      'select',
      { class: 'mk-select', 'aria-label': t('baseFrom') },
      [
        [10, t('decimal')],
        [16, t('hex')],
        [2, t('binary')],
        [8, t('octal')],
      ].map(([value, label]) => h('option', { value: String(value) }, label)),
    );
    const result = h('div');
    const run = () => {
      if (!input.value.trim()) return render(result);
      const converted = convertBase(input.value, Number(from.value));
      if (!converted.ok) return render(result, h('p', { class: 'mk-error', role: 'alert' }, t('baseInvalid')));
      render(
        result,
        rows([
          [t('decimal'), converted.values[10]],
          [t('hex'), converted.values[16]],
          [t('binary'), converted.values[2]],
          [t('octal'), converted.values[8]],
        ]),
      );
    };
    input.addEventListener('input', run);
    from.addEventListener('change', run);
    return [h('div', { class: 'pair' }, h('label', { class: 'mk-field' }, h('span', null, t('input')), input), h('label', { class: 'mk-field' }, h('span', null, t('baseFrom')), from)), result];
  },

  hex() {
    const input = area({ rows: '5' });
    const out = output();
    const error = h('p', { class: 'mk-error', role: 'alert' });
    const empty = h('p', { class: 'mk-note encoding-empty' }, t('encodingEmpty'));
    const counts = h('p', { class: 'mk-note encoding-counts' });
    const result = h(
      'section',
      { class: 'mk-section', hidden: true },
      h('h2', null, t('output')),
      out,
      h('div', { class: 'mk-actions' }, copyButton(() => out.textContent)),
    );
    let mode = 'encode';
    const hideAll = () => {
      empty.hidden = true;
      result.hidden = true;
      counts.hidden = true;
    };
    const fail = (message) => {
      hideAll();
      error.textContent = message;
    };
    const run = () => {
      error.textContent = '';
      out.textContent = '';
      counts.textContent = '';
      const value = input.value;
      if (!value) {
        hideAll();
        empty.hidden = false;
        return;
      }
      if (value.length > ENCODING_INPUT_LIMIT) return fail(tooLongMessage());
      const converted = mode === 'encode' ? hexEncode(value) : hexDecode(value);
      if (!converted.ok) return fail(encodingErrorMessage(converted.error));
      hideAll();
      result.hidden = false;
      counts.hidden = false;
      out.textContent = converted.text;
      counts.textContent = byteCountsMessage(mode === 'encode' ? value : converted.text);
    };
    const modes = choiceTabs(
      [
        { id: 'encode', label: t('textToHex') },
        { id: 'decode', label: t('hexToText') },
      ],
      mode,
      (id) => {
        mode = id;
        run();
      },
      t('hexTab'),
    );
    input.addEventListener('input', run);
    run();
    return [modes, input, error, empty, result, counts];
  },

  escapes() {
    const input = area({ rows: '5' });
    const out = output();
    const error = h('p', { class: 'mk-error', role: 'alert' });
    const empty = h('p', { class: 'mk-note encoding-empty' }, t('encodingEmpty'));
    const result = h(
      'section',
      { class: 'mk-section', hidden: true },
      h('h2', null, t('output')),
      out,
      h('div', { class: 'mk-actions' }, copyButton(() => out.textContent)),
    );
    let type = 'html';
    let direction = 'encode';
    const hideAll = () => {
      empty.hidden = true;
      result.hidden = true;
    };
    const fail = (message) => {
      hideAll();
      error.textContent = message;
    };
    const run = () => {
      error.textContent = '';
      out.textContent = '';
      const value = input.value;
      if (!value) {
        hideAll();
        empty.hidden = false;
        return;
      }
      if (value.length > ENCODING_INPUT_LIMIT) return fail(tooLongMessage());
      let converted;
      if (type === 'html') converted = direction === 'encode' ? htmlEncode(value) : htmlDecode(value);
      else converted = direction === 'encode' ? unicodeEscape(value) : unicodeUnescape(value);
      if (!converted.ok) return fail(encodingErrorMessage(converted.error));
      hideAll();
      result.hidden = false;
      out.textContent = converted.text;
    };
    const typeBar = choiceTabs(
      [
        { id: 'html', label: t('htmlEntities') },
        { id: 'unicode', label: t('unicodeEscapes') },
      ],
      type,
      (id) => {
        type = id;
        run();
      },
      t('encodingType'),
    );
    const directionBar = choiceTabs(
      [
        { id: 'encode', label: t('encode') },
        { id: 'decode', label: t('decode') },
      ],
      direction,
      (id) => {
        direction = id;
        run();
      },
      t('direction'),
    );
    input.addEventListener('input', run);
    run();
    return [typeBar, directionBar, input, error, empty, result];
  },
};

const LABELS = { json: 'json', base64: 'base64', url: 'url', hash: 'hash', jwt: 'jwt', time: 'time', uuid: 'uuid', text: 'text', base: 'base', hex: 'hexTab', escapes: 'escapes' };

const panelSlot = h('div');
const panels = new Map();
const toolbar = h('nav', { class: 'mk-chips', 'aria-label': t('tools') });

function showTool(id) {
  if (!panels.has(id)) {
    panels.set(id, h('section', { class: 'tool', 'aria-label': t(LABELS[id]) }, views[id]()));
  }
  render(panelSlot, panels.get(id));
}

for (const id of TOOLS) {
  toolbar.append(
    h(
      'button',
      {
        type: 'button',
        class: 'mk-chip',
        'aria-pressed': id === tool ? 'true' : 'false',
        onclick: (event) => {
          if (id === tool) return;
          toolbar.querySelector('[aria-pressed="true"]').setAttribute('aria-pressed', 'false');
          event.currentTarget.setAttribute('aria-pressed', 'true');
          tool = id;
          prefs.set('devtools.tool', id);
          showTool(id);
        },
      },
      t(LABELS[id]),
    ),
  );
}

showTool(tool);
render(
  root,
  header(t('title'), t('subtitle')),
  toolbar,
  panelSlot,
  h('p', { class: 'mk-note' }, t('privacy')),
);
const activeChip = toolbar.querySelector('[aria-pressed="true"]');
if (activeChip) activeChip.scrollIntoView({ block: 'nearest', inline: 'center' });
host.ready();
