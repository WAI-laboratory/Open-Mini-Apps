import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  composition,
  normalizeSequence,
  resolveMolecule,
  reverseComplement,
  transcribe,
  translate,
} from './sequence.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.documentElement.dir = t.dir;
document.title = t('title');

const EXAMPLE_SEQUENCE = 'ATGGCCATTGTAATGGGCCGCTGAAAGGGTGCCCGATAG';
const TAB_IDS = ['revcomp', 'transcribe', 'translate', 'composition'];
const MOLECULE_MODES = ['auto', 'dna', 'rna'];
const BASE_ROWS = [
  ['baseA', 'a'],
  ['baseC', 'c'],
  ['baseG', 'g'],
  ['baseT', 't'],
  ['baseU', 'u'],
  ['baseOther', 'other'],
];

const savedTab = prefs.get('seq-lab.tab', 'revcomp');
const state = {
  tab: TAB_IDS.includes(savedTab) ? savedTab : 'revcomp',
  moleculeMode: 'auto',
  frame: 1,
};

const numberFormat = new Intl.NumberFormat(t.locale, { maximumFractionDigits: 1 });
const formatPercent = (value) => (value === null ? '—' : `${numberFormat.format(value)}%`);
const formatTm = (value) => (value === null ? '—' : `${numberFormat.format(value)} °C`);

const root = document.getElementById('app');

const textarea = h('textarea', {
  class: 'mk-textarea sequence-input',
  placeholder: t('placeholder'),
  'aria-label': t('sequenceLabel'),
  autocapitalize: 'off',
  autocorrect: 'off',
  autocomplete: 'off',
  spellcheck: 'false',
  inputmode: 'text',
  rows: 4,
  oninput: () => update(),
});

const chips = h('div', {
  class: 'molecule-chips',
  role: 'group',
  'aria-label': t('molecule'),
});
const chipButtons = {};
const chipLabels = { auto: t('modeAuto'), dna: t('modeDna'), rna: t('modeRna') };
for (const mode of MOLECULE_MODES) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'mk-chip',
      'aria-pressed': mode === state.moleculeMode ? 'true' : 'false',
      onclick: () => {
        state.moleculeMode = mode;
        update();
      },
    },
    chipLabels[mode],
  );
  chipButtons[mode] = button;
  chips.append(button);
}

const exampleButton = h(
  'button',
  {
    type: 'button',
    class: 'mk-button secondary example-button',
    onclick: () => {
      textarea.value = EXAMPLE_SEQUENCE;
      update();
    },
  },
  t('example'),
);

const status = h('p', { class: 'status-line', role: 'alert' });
const tabHost = h('div', { class: 'tab-host' });
const resultHost = h('div', { class: 'result-host' });

function setStatus(message, tone) {
  status.textContent = message;
  status.className = `status-line ${tone}`;
  status.hidden = !message;
}

function syncChips() {
  for (const mode of MOLECULE_MODES) {
    chipButtons[mode].setAttribute('aria-pressed', mode === state.moleculeMode ? 'true' : 'false');
  }
}

function syncTabs() {
  const buttons = tabBar.querySelectorAll('button');
  TAB_IDS.forEach((id, index) => {
    buttons[index]?.setAttribute('aria-selected', id === state.tab ? 'true' : 'false');
  });
}

const tabBar = segments(
  [
    { id: 'revcomp', label: t('tabRevcomp') },
    { id: 'transcribe', label: t('tabTranscribe') },
    { id: 'translate', label: t('tabTranslate') },
    { id: 'composition', label: t('tabComposition') },
  ],
  state.tab,
  (id) => {
    if (!TAB_IDS.includes(id)) return;
    state.tab = id;
    prefs.set('seq-lab.tab', id);
    syncTabs();
    update();
  },
  t('tabsLabel'),
);

function row(label, value) {
  return h(
    'div',
    { class: 'result-row' },
    h('span', { class: 'result-row-label' }, label),
    h('span', { class: 'result-row-value' }, value),
  );
}

function rows(...items) {
  return h('div', { class: 'result-rows' }, ...items);
}

function copyButton(text, disabled = false) {
  return h(
    'button',
    {
      type: 'button',
      class: 'mk-button copy-result',
      disabled,
      onclick: async () => {
        const ok = await copyText(text);
        toast(t(ok ? 'copied' : 'copyFailed'));
      },
    },
    t('copy'),
  );
}

function resultCard(tab, sequence, molecule) {
  if (tab === 'revcomp') {
    const output = reverseComplement(sequence, molecule);
    return h(
      'div',
      { class: 'mk-card result-card' },
      h('pre', { class: 'result-output' }, output),
      rows(row(t('compositionLength'), numberFormat.format(sequence.length))),
      h('div', { class: 'result-actions' }, copyButton(output)),
      h('p', { class: 'tab-note' }, t('revcompNote')),
    );
  }

  if (tab === 'transcribe') {
    const output = transcribe(sequence, molecule);
    return h(
      'div',
      { class: 'mk-card result-card' },
      h('pre', { class: 'result-output' }, output),
      rows(row(t('compositionLength'), numberFormat.format(sequence.length))),
      molecule === 'rna' ? h('p', { class: 'tab-note already-rna' }, t('alreadyRna')) : null,
      h('div', { class: 'result-actions' }, copyButton(output)),
      h('p', { class: 'tab-note' }, t('transcribeNote')),
    );
  }

  if (tab === 'translate') {
    const result = translate(sequence, state.frame);
    const frameSelect = h(
      'select',
      {
        class: 'mk-select frame-select',
        dir: 'ltr',
        'aria-label': t('frame'),
        onchange: (event) => {
          const next = Number(event.target.value);
          state.frame = next === 2 || next === 3 ? next : 1;
          update();
        },
      },
      ...[1, 2, 3].map((number) =>
        h('option', { value: String(number), selected: number === state.frame }, `+${number}`),
      ),
    );
    const output = result.protein
      ? h('pre', { class: 'result-output' }, result.protein)
      : h('p', { class: 'result-empty' }, t('noProtein'));
    return h(
      'div',
      { class: 'mk-card result-card' },
      h('label', { class: 'mk-field frame-field' }, h('span', null, t('frame')), frameSelect),
      output,
      rows(
        row(t('proteinLength'), numberFormat.format(result.length)),
        row(t('stopCount'), numberFormat.format(result.stops)),
      ),
      h('div', { class: 'result-actions' }, copyButton(result.protein, !result.protein)),
      h('p', { class: 'tab-note' }, t('translateNote')),
    );
  }

  const data = composition(sequence);
  const summaryLines = [
    `${t('compositionLength')}: ${numberFormat.format(data.length)}`,
    `${t('gcContent')}: ${formatPercent(data.gcPercent)}`,
    ...BASE_ROWS.map(
      ([key, id]) =>
        `${t(key)}: ${numberFormat.format(data.counts[id])} (${formatPercent(data.percents[id])})`,
    ),
    `${t('tmEstimate')}: ${formatTm(data.tm)}`,
  ];
  return h(
    'div',
    { class: 'mk-card result-card' },
    rows(
      row(t('compositionLength'), numberFormat.format(data.length)),
      row(t('gcContent'), formatPercent(data.gcPercent)),
      ...BASE_ROWS.map(([key, id]) =>
        row(
          t(key),
          `${numberFormat.format(data.counts[id])} (${formatPercent(data.percents[id])})`,
        ),
      ),
      row(t('tmEstimate'), formatTm(data.tm)),
    ),
    data.ambiguous > 0 ? h('p', { class: 'tab-note gc-note' }, t('gcExcludesAmbiguous')) : null,
    h('div', { class: 'result-actions' }, copyButton(summaryLines.join('\n'))),
    h('p', { class: 'tab-note' }, t('tmNote')),
  );
}

function update() {
  const parsed = normalizeSequence(textarea.value);
  syncChips();

  if (!parsed.ok) {
    if (parsed.error === 'empty') {
      setStatus(t('emptyHint'), 'muted');
    } else if (parsed.error === 'tooLong') {
      setStatus(t('tooLong', { maxLength: parsed.maxLength }), 'error');
    } else {
      setStatus(t('invalidChar', { char: parsed.char, position: parsed.position }), 'error');
    }
    render(resultHost);
    return;
  }

  setStatus(parsed.mixedTU ? t('mixedWarning') : '', parsed.mixedTU ? 'warning' : 'muted');
  const molecule = resolveMolecule(state.moleculeMode, parsed.detected);
  render(resultHost, resultCard(state.tab, parsed.sequence, molecule));
}

render(
  root,
  header(t('title'), t('subtitle')),
  h(
    'section',
    { class: 'mk-section input-section' },
    h('label', { class: 'mk-field sequence-field' }, h('span', null, t('sequenceLabel')), textarea),
    h('div', { class: 'input-controls' }, chips, exampleButton),
    status,
  ),
  tabHost,
  resultHost,
  h('p', { class: 'privacy-note' }, t('privacy')),
);

render(tabHost, tabBar);
update();
const activeTabButton = tabBar.querySelector('[aria-selected="true"]');
if (activeTabButton) activeTabButton.scrollIntoView({ inline: 'nearest', block: 'nearest' });
host.ready();
