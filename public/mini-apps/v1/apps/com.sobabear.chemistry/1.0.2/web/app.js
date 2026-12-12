import { copyText, createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { ELEMENTS } from './elements.js';
import { bufferPh, concentrationFromPh, molarity, parseFormula, phFromConcentration, pOHFromPh, solveDilution, solveGas } from './chemistry.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');

const state = {
  mode: ['table', 'molar', 'solutions', 'ph', 'gas'].includes(prefs.get('chemistry.mode')) ? prefs.get('chemistry.mode') : 'table',
};

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function categoryClass(category) {
  const value = String(category || '').toLowerCase();
  if (value.includes('alkaline')) return 'alkaline';
  if (value.includes('alkali')) return 'alkali';
  if (value.includes('lanthanide')) return 'lanthanide';
  if (value.includes('actinide')) return 'actinide';
  if (value.includes('post-transition')) return 'post';
  if (value.includes('transition')) return 'transition';
  if (value.includes('metalloid')) return 'metalloid';
  if (value.includes('noble')) return 'noble';
  if (value.includes('nonmetal')) return 'nonmetal';
  return 'unknown';
}

function field(label, value = '', inputmode = 'decimal') {
  return h('label', { class: 'mk-field' }, h('span', null, label), h('input', { class: 'mk-input', type: 'text', inputmode, value, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': label }));
}

function num(node) {
  const text = node.querySelector('input').value.trim();
  return text ? Number(text) : NaN;
}

function resultRows(rows) {
  return h(
    'div',
    { class: 'mk-card result-card' },
    rows.filter(Boolean).map(([label, value]) =>
      h('div', { class: 'value-row' }, h('span', { class: 'value-label' }, label), h('strong', { class: 'value-number' }, value)),
    ),
  );
}

function copyButton(getText) {
  return h('button', { type: 'button', class: 'mk-button secondary', onclick: () => copy(getText()) }, t('copy'));
}

function elementCard(el) {
  return h(
    'button',
    {
      type: 'button',
      class: `element ${categoryClass(el.category)}`,
      style: `grid-column:${el.xpos};grid-row:${el.ypos}`,
      'aria-label': `${el.symbol}, ${el.name}, ${t('number')} ${el.number}`,
      onclick: () => showElement(el),
    },
    h('span', { class: 'element-number' }, String(el.number)),
    h('span', { class: 'element-symbol' }, el.symbol),
    h('span', { class: 'element-name' }, el.name),
  );
}

function showElement(el) {
  const rows = [
    [t('number'), el.number],
    [t('symbol'), el.symbol],
    [t('name'), el.name],
    [t('category'), el.category],
    [t('atomicMass'), `${el.atomic_mass} u`],
    el.phase ? [t('phase'), el.phase] : null,
    el.density != null ? [t('density'), `${el.density} ${el.density_unit || ''}`.trim()] : null,
    el.melt != null ? [t('melt'), `${el.melt} K`] : null,
    el.boil != null ? [t('boil'), `${el.boil} K`] : null,
    el.electron_configuration_semantic ? [t('configuration'), el.electron_configuration_semantic] : null,
    el.discovered_by ? [t('discoveredBy'), el.discovered_by] : null,
  ].filter(Boolean);
  const body = h(
    'div',
    null,
    h('ul', { class: 'mk-list' }, rows.map(([label, value]) => h('li', { class: 'mk-row' }, h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-detail' }, label), h('span', { class: 'mk-row-title' }, String(value)))))),
    h('div', { class: 'mk-actions' }, copyButton(() => `${el.symbol} (${el.name})\n${rows.map(([label, value]) => `${label}: ${value}`).join('\n')}`)),
  );
  openSheet({ title: `${el.symbol} · ${el.name}`, cancel: t('close'), body });
}

function tableView() {
  const search = h('input', { class: 'mk-input', type: 'search', placeholder: t('search'), 'aria-label': t('search') });
  const area = h('div');
  const draw = () => {
    const query = search.value.trim().toLowerCase();
    const matches = ELEMENTS.filter((el) => !query || el.symbol.toLowerCase().includes(query) || el.name.toLowerCase().includes(query) || String(el.number) === query);
    if (query) {
      render(
        area,
        matches.length
          ? h(
              'ul',
              { class: 'mk-list element-results' },
              matches.map((el) =>
                h(
                  'li',
                  null,
                  h(
                    'button',
                    { type: 'button', class: 'mk-row', onclick: () => showElement(el) },
                    h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title' }, `${el.symbol} · ${el.name}`), h('span', { class: 'mk-row-detail' }, `${t('number')} ${el.number} · ${el.category}`)),
                  ),
                ),
              ),
            )
          : h('p', { class: 'mk-empty' }, t('noElement')),
      );
      return;
    }
    render(area, h('div', { class: 'element-grid-wrap' }, h('div', { class: 'element-grid' }, ELEMENTS.map(elementCard))));
  };
  search.addEventListener('input', draw);
  draw();
  return [search, h('p', { class: 'mk-note' }, t('tableHint')), area, h('p', { class: 'mk-note' }, t('education'))];
}

function molarView() {
  const formula = h('input', { class: 'mk-input mono', type: 'text', value: 'H2O', autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': t('formula') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const parsed = parseFormula(formula.value);
    if (!parsed.ok) {
      error.textContent = t('invalidFormula');
      return render(result);
    }
    error.textContent = '';
    render(
      result,
      resultRows([[t('molarResult'), `${Number(parsed.mass.toFixed(4))} g/mol`]]),
      h(
        'ul',
        { class: 'mk-list' },
        parsed.breakdown.map((row) => h('li', { class: 'mk-row' }, h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title' }, `${row.symbol} × ${row.count}`), h('span', { class: 'mk-row-detail' }, `${row.atomicMass} g/mol`)), h('span', { class: 'mk-row-value' }, `${row.subtotal.toFixed(3)} g/mol`))),
      ),
      h('div', { class: 'mk-actions' }, copyButton(() => `${formula.value} = ${Number(parsed.mass.toFixed(4))} g/mol`)),
    );
  };
  formula.addEventListener('input', run);
  run();
  return [h('label', { class: 'mk-field' }, h('span', null, t('formula')), formula), h('p', { class: 'mk-note' }, t('formulaHint')), error, result];
}

function dilutionCard() {
  const c1 = field(t('c1'));
  const v1 = field(t('v1'));
  const c2 = field(t('c2'));
  const v2 = field(t('v2'));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const values = { c1: num(c1), v1: num(v1), c2: num(c2), v2: num(v2) };
    const solved = solveDilution(values);
    if (!solved.ok) {
      error.textContent = t('enterThree');
      return render(result);
    }
    error.textContent = '';
    render(result, resultRows([
      [t('c1'), solved.values.c1],
      [t('v1'), solved.values.v1],
      [t('c2'), solved.values.c2],
      [t('v2'), solved.values.v2],
    ]));
  };
  [c1, v1, c2, v2].forEach((node) => node.querySelector('input').addEventListener('input', run));
  return h('section', { class: 'mk-section' }, h('h2', null, t('dilution')), h('p', { class: 'mk-note' }, t('dilutionHint')), h('div', { class: 'field-grid' }, c1, v1, c2, v2), error, result);
}

function molarityCard() {
  const mass = field(t('mass'), '5.844');
  const mm = field(t('molarMass'), '58.44');
  const volume = field(t('volume'), '0.1');
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const solved = molarity({ mass: num(mass), molarMass: num(mm), volumeL: num(volume) });
    if (!solved.ok) {
      error.textContent = t('invalidNumber');
      return render(result);
    }
    error.textContent = '';
    render(result, resultRows([[t('moles'), solved.values.moles], [t('molarityResult'), solved.molarity]]));
  };
  [mass, mm, volume].forEach((node) => node.querySelector('input').addEventListener('input', run));
  return h('section', { class: 'mk-section' }, h('h2', null, t('molarity')), h('div', { class: 'field-grid' }, mass, mm, volume), error, result);
}

function solutionsView() {
  return [dilutionCard(), molarityCard()];
}

function phView() {
  const hField = field(t('hConcentration'), '0.001');
  const phOut = h('div', { class: 'mk-card result-card' });
  const phField = field(t('phInput'), '3');
  const hOut = h('div', { class: 'mk-card result-card' });
  const pka = field(t('pka'), '4.76');
  const base = field(t('base'), '0.1');
  const acid = field(t('acid'), '0.1');
  const bufferOut = h('div', { class: 'mk-card result-card' });
  const runH = () => {
    const value = phFromConcentration(num(hField));
    render(phOut, value === null ? h('span', { class: 'mk-error' }, t('invalidNumber')) : h('div', { class: 'value-row' }, h('span', null, t('phValue')), h('strong', null, value.toFixed(2))));
  };
  const runPh = () => {
    const value = concentrationFromPh(num(phField));
    render(hOut, value === null ? h('span', { class: 'mk-error' }, t('invalidNumber')) : [h('div', { class: 'value-row' }, h('span', null, t('hConcentration')), h('strong', null, value.toExponential(3))), h('div', { class: 'value-row' }, h('span', null, t('poh')), h('strong', null, pOHFromPh(num(phField)).toFixed(2)))]);
  };
  const runBuffer = () => {
    const value = bufferPh(num(pka), num(base), num(acid));
    render(bufferOut, value === null ? h('span', { class: 'mk-error' }, t('invalidNumber')) : h('div', { class: 'value-row' }, h('span', null, t('bufferResult')), h('strong', null, value.toFixed(2))));
  };
  hField.querySelector('input').addEventListener('input', runH);
  phField.querySelector('input').addEventListener('input', runPh);
  [pka, base, acid].forEach((node) => node.querySelector('input').addEventListener('input', runBuffer));
  runH();
  runPh();
  runBuffer();
  return [
    h('section', { class: 'mk-section' }, h('h2', null, t('phFromH')), hField, phOut),
    h('section', { class: 'mk-section' }, h('h2', null, t('hFromPh')), phField, hOut),
    h('section', { class: 'mk-section' }, h('h2', null, t('buffer')), h('div', { class: 'field-grid' }, pka, base, acid), bufferOut),
  ];
}

function gasView() {
  const p = field(t('pressure'));
  const v = field(t('gasVolume'));
  const n = field(t('gasMoles'));
  const temp = field(t('temperature'));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const solved = solveGas({ p: num(p), v: num(v), n: num(n), t: num(temp) });
    if (!solved.ok) {
      error.textContent = t('enterThree');
      return render(result);
    }
    error.textContent = '';
    render(result, resultRows([[t('pressure'), solved.values.p], [t('gasVolume'), solved.values.v], [t('gasMoles'), solved.values.n], [t('temperature'), solved.values.t]]));
  };
  [p, v, n, temp].forEach((node) => node.querySelector('input').addEventListener('input', run));
  return [h('h2', { class: 'section-title' }, t('gasLaw')), h('p', { class: 'mk-note' }, t('gasHint')), h('div', { class: 'field-grid' }, p, v, n, temp), error, result];
}

const views = { table: tableView, molar: molarView, solutions: solutionsView, ph: phView, gas: gasView };

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'table', label: t('table') },
        { id: 'molar', label: t('molar') },
        { id: 'solutions', label: t('solutions') },
        { id: 'ph', label: t('ph') },
        { id: 'gas', label: t('gas') },
      ],
      state.mode,
      (id) => {
        state.mode = id;
        prefs.set('chemistry.mode', id);
        draw();
      },
      t('title'),
    ),
    h('section', { class: 'tool' }, views[state.mode]()),
    h('p', { class: 'mk-note' }, t('privacy')),
  );
}

draw();
host.ready();
