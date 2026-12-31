import { copyText, createI18n, h, header, host, prefs, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { FLAGS, catastrophic, findMatches, highlightSegments, replaceText, stripDelimiters } from './regex.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');

const state = {
  flags: new Set(String(prefs.get('regex.flags', 'g')).split('').filter((flag) => FLAGS.includes(flag))),
};

const EXAMPLES = [
  { label: 'exampleEmail', pattern: 'exampleEmailPattern', text: 'ada@example.com, grace@navy.mil' },
  { label: 'exampleUrl', pattern: 'exampleUrlPattern', text: 'See https://sobabear.com/mini-apps and http://example.com.' },
  { label: 'exampleDate', pattern: 'exampleDatePattern', text: '2026-12-05, 2025-01-01, not-a-date' },
  { label: 'exampleHex', pattern: 'exampleHexPattern', text: '#0f8a7a #fff #12345 #abcdef' },
  { label: 'exampleWhitespace', pattern: 'exampleWhitespacePattern', text: 'one  two\tthree\nfour' },
  { label: 'examplePhone', pattern: 'examplePhonePattern', text: '(415) 555-0132, 415.555.0199' },
  { label: 'exampleIpv4', pattern: 'exampleIpv4Pattern', text: '192.168.1.1, 10.0.0.255, 999.1.1.1' },
  { label: 'exampleSlug', pattern: 'exampleSlugPattern', text: 'my-first-post, Hello World, hello--world' },
  { label: 'exampleSemver', pattern: 'exampleSemverPattern', text: '1.2.3, 2.0.0-beta.1, v3.1' },
  { label: 'exampleZip', pattern: 'exampleZipPattern', text: '94103, 94103-1234, 9410' },
];

const CHEATS = [
  ['\\d', 'digit'], ['\\w', 'word'], ['\\s', 'space'], ['.', 'any'], ['^', 'start'], ['$', 'end'],
  ['[abc]', 'set'], ['[^abc]', 'not set'], ['(x)', 'group'], ['(?:x)', 'non-capture'], ['(?<name>x)', 'named'],
  ['x*', 'zero+'], ['x+', 'one+'], ['x?', 'optional'], ['{2,4}', 'range'], ['a|b', 'or'],
  ['(?=x)', 'lookahead'], ['(?<=x)', 'lookbehind'],
];

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function flagRow(run) {
  return h(
    'div',
    { class: 'mk-chips', role: 'group', 'aria-label': t('flags') },
    FLAGS.map((flag) =>
      h(
        'button',
        {
          type: 'button',
          class: 'mk-chip',
          'aria-pressed': state.flags.has(flag) ? 'true' : 'false',
          onclick: () => {
            if (state.flags.has(flag)) state.flags.delete(flag);
            else state.flags.add(flag);
            prefs.set('regex.flags', [...state.flags].join(''));
            drawFlags(run);
            run();
          },
        },
        flag,
      ),
    ),
  );
}

const flagBox = h('div');
function drawFlags(run) {
  render(flagBox, flagRow(run));
}

function patternInput() {
  return h('input', {
    class: 'mk-input mono',
    type: 'text',
    value: '([\\w.+-]+)@([\\w.-]+\\.[A-Za-z]{2,})',
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    placeholder: '(\\w+)@(\\w+)',
    'aria-label': t('pattern'),
  });
}

function textArea(value, label) {
  return h('textarea', {
    class: 'mk-textarea',
    rows: '5',
    value,
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': label,
  });
}

function matchList(matches) {
  if (!matches.length) return h('p', { class: 'mk-note' }, t('noMatches'));
  return h(
    'ul',
    { class: 'mk-list matches' },
    matches.map((match) =>
      h(
        'li',
        null,
        h(
          'button',
          { type: 'button', class: 'mk-row', onclick: () => copy(match.text) },
          h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-detail' }, `${t('index')} ${match.index}`), h('span', { class: 'mk-row-title mono' }, match.text || '∅'), match.groups.length ? h('span', { class: 'mk-row-detail mono' }, `${t('groups')}: ${match.groups.map((g) => (g === undefined ? '—' : g)).join(' · ')}`) : null, match.named ? h('span', { class: 'mk-row-detail mono' }, `${t('namedGroups')}: ${Object.entries(match.named).map(([k, v]) => `${k}=${v}`).join(', ')}`) : null),
        ),
      ),
    ),
  );
}

function cheats(pattern, run) {
  return h(
    'details',
    { class: 'mk-card cheat' },
    h('summary', null, t('cheatSheet')),
    h(
      'div',
      { class: 'cheat-grid' },
      CHEATS.map(([token, description]) =>
        h(
          'button',
          {
            type: 'button',
            class: 'cheat-token',
            onclick: () => {
              const start = pattern.selectionStart ?? pattern.value.length;
              const end = pattern.selectionEnd ?? start;
              pattern.value = `${pattern.value.slice(0, start)}${token}${pattern.value.slice(end)}`;
              pattern.focus();
              pattern.selectionStart = pattern.selectionEnd = start + token.length;
              run();
            },
          },
          h('code', null, token),
          h('span', null, description),
        ),
      ),
    ),
  );
}

function draw() {
  const pattern = patternInput();
  const test = textArea('ada@example.com, grace@navy.mil', t('testText'));
  const replacement = h('input', { class: 'mk-input mono', type: 'text', placeholder: '$2:$1', 'aria-label': t('replacement') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const summary = h('p', { class: 'mk-note', 'aria-live': 'polite' });
  const highlighted = h('div', { class: 'mk-output highlight' });
  const matches = h('div');
  const replaced = h('div');
  const warn = h('p', { class: 'mk-note warn' });
  drawFlags(run);

  function run() {
    const raw = stripDelimiters(pattern.value);
    const flags = raw.flags || [...state.flags].join('');
    if (!raw.pattern || !test.value) {
      error.textContent = '';
      summary.textContent = t('empty');
      render(highlighted);
      render(matches);
      render(replaced);
      warn.textContent = '';
      return;
    }
    const result = findMatches(raw.pattern, flags, test.value);
    if (!result.ok) {
      error.textContent = t('invalid', { error: result.error });
      summary.textContent = '';
      render(highlighted);
      render(matches);
      render(replaced);
      warn.textContent = '';
      return;
    }
    error.textContent = '';
    summary.textContent = result.matches.length ? t('matchCount', { n: result.matches.length }) : t('noMatches');
    render(highlighted, highlightSegments(test.value, result.matches).map((segment) => (segment.match ? h('mark', null, segment.text) : document.createTextNode(segment.text))));
    render(matches, matchList(result.matches));
    const replace = replaceText(raw.pattern, flags, test.value, replacement.value);
    render(replaced, replacement.value ? h('section', { class: 'mk-section' }, h('h2', null, t('result')), h('pre', { class: 'mk-output' }, replace.ok ? replace.result : t('invalid', { error: replace.error })), h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copy(replace.ok ? replace.result : '') }, t('copy')))) : null);
    warn.textContent = result.truncated ? t('truncated', { n: result.matches.length }) : catastrophic(raw.pattern) ? t('catastrophic') : '';
  }
  pattern.addEventListener('input', run);
  test.addEventListener('input', run);
  replacement.addEventListener('input', run);

  const exampleButtons = h(
    'div',
    { class: 'mk-chips', role: 'group', 'aria-label': t('examples') },
    EXAMPLES.map((example) =>
      h(
        'button',
        {
          type: 'button',
          class: 'mk-chip',
          onclick: () => {
            pattern.value = t(example.pattern);
            if (!test.value.trim()) test.value = example.text;
            run();
          },
        },
        t(example.label),
      ),
    ),
  );

  render(
    root,
    header(t('title'), t('subtitle')),
    h('label', { class: 'mk-field' }, h('span', null, t('pattern')), pattern),
    h('div', { class: 'mk-field' }, h('span', { class: 'field-label' }, t('flags')), flagBox),
    h('label', { class: 'mk-field' }, h('span', null, t('testText')), test),
    h('section', { class: 'mk-section' }, h('h2', null, t('matches')), summary, highlighted, matches),
    h('section', { class: 'mk-section' }, h('h2', null, t('replacement')), replacement, h('p', { class: 'mk-note' }, t('replaceHint')), replaced),
    warn,
    error,
    h('section', { class: 'mk-section' }, h('h2', null, t('examples')), exampleButtons),
    cheats(pattern, run),
    h('p', { class: 'mk-note' }, t('privacy')),
  );
  drawFlags(run);
  run();
}

draw();
host.ready();
