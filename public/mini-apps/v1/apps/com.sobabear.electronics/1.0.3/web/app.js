import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  BAND_COLORS,
  batteryLife,
  convertEnergy,
  convertPower,
  convertTorque,
  formatSI,
  frequencyWavelength,
  ledResistor,
  nearestE24,
  ohmSolve,
  parseSI,
  resistorBands,
  voltageDivider,
} from './electronics.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');

const state = {
  mode: ['ohm', 'resistor', 'led', 'divider', 'more'].includes(prefs.get('electronics.mode')) ? prefs.get('electronics.mode') : 'ohm',
};

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function field(label, value = '', placeholder = '') {
  return h('label', { class: 'mk-field' }, h('span', null, label), h('input', { class: 'mk-input', type: 'text', inputmode: 'decimal', value, placeholder, autocapitalize: 'off', autocorrect: 'off', spellcheck: 'false', 'aria-label': label }));
}

function value(label, text) {
  return h('div', { class: 'value-row' }, h('span', { class: 'value-label' }, label), h('strong', { class: 'value-number' }, text));
}

function resultCard(rows) {
  return h('div', { class: 'mk-card result-card' }, rows.map(([label, text]) => value(label, text)));
}

function copyAction(getText) {
  return h(
    'button',
    {
      type: 'button',
      class: 'mk-button secondary',
      onclick: () => copy(getText()),
    },
    t('copy'),
  );
}

function ohmView() {
  const fields = {
    v: field(t('voltage'), '12', '12'),
    i: field(t('current'), '0.5', '0.5'),
    r: field(t('resistance'), '', '100'),
    p: field(t('power'), '', ''),
  };
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const input = {};
    for (const key of Object.keys(fields)) {
      const raw = fields[key].querySelector('input').value.trim();
      if (raw) input[key] = parseSI(raw);
      if (raw && !Number.isFinite(input[key])) {
        error.textContent = t('invalid');
        return render(result);
      }
    }
    const solved = ohmSolve(input);
    if (!solved.ok) {
      error.textContent = solved.error === 'two' ? t('enterTwo') : t('invalid');
      return render(result);
    }
    error.textContent = '';
    const { v, i, r, p } = solved.values;
    render(
      result,
      resultCard([
        [t('voltage'), formatSI(v, 'V')],
        [t('current'), formatSI(i, 'A')],
        [t('resistance'), formatSI(r, 'Ω')],
        [t('power'), formatSI(p, 'W')],
      ]),
      h('div', { class: 'mk-actions' }, copyAction(() => `${t('voltage')}: ${formatSI(v, 'V')}\n${t('current')}: ${formatSI(i, 'A')}\n${t('resistance')}: ${formatSI(r, 'Ω')}\n${t('power')}: ${formatSI(p, 'W')}`)),
    );
  };
  Object.values(fields).forEach((node) => node.querySelector('input').addEventListener('input', run));
  run();
  return [
    h('div', { class: 'field-grid' }, ...Object.values(fields)),
    h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button', onclick: run }, t('calculate'))),
    h('p', { class: 'mk-note' }, t('enterTwo')),
    error,
    result,
    h('p', { class: 'mk-note mono' }, t('formula')),
  ];
}

function colorName(color) {
  const key = `color${color.charAt(0).toUpperCase()}${color.slice(1)}`;
  return t(key);
}

function select(options, value, onChange, label) {
  return h(
    'select',
    { class: 'mk-select', 'aria-label': label, onchange: (event) => onChange(event.target.value) },
    options.map((option) => h('option', { value: option, selected: option === value }, colorName(option))),
  );
}

function resistorView() {
  let count = 4;
  let bands = ['brown', 'black', 'red', 'gold'];
  const bandBox = h('div', { class: 'band-controls' });
  const preview = h('div', { class: 'band-preview' });
  const result = h('div');
  const countSelect = h(
    'select',
    {
      class: 'mk-select',
      'aria-label': t('bands'),
      onchange: (event) => {
        count = Number(event.target.value);
        bands = count === 4 ? ['brown', 'black', 'red', 'gold'] : count === 5 ? ['brown', 'black', 'black', 'brown', 'brown'] : ['brown', 'black', 'black', 'brown', 'brown', 'brown'];
        drawBands();
        run();
      },
    },
    [4, 5, 6].map((n) => h('option', { value: String(n), selected: n === count }, t(`band${n}`))),
  );
  const run = () => {
    const computed = resistorBands(bands);
    if (!computed.ok) {
      render(result, h('p', { class: 'mk-error', role: 'alert' }, t('invalid')));
      return;
    }
    render(
      result,
      resultCard([
        [t('value'), formatSI(computed.resistance, 'Ω')],
        [t('tolerance'), `±${computed.tolerance}%`],
        ...(computed.tempCoefficient ? [[t('tempCoefficient'), `${computed.tempCoefficient} ppm/°C`]] : []),
        [t('nearest'), formatSI(nearestE24(computed.resistance), 'Ω')],
      ]),
      h('div', { class: 'mk-actions' }, copyAction(() => `${formatSI(computed.resistance, 'Ω')} ±${computed.tolerance}%`)),
    );
  };
  const drawBands = () => {
    const digitOptions = BAND_COLORS.slice(0, 10);
    const multiplierOptions = BAND_COLORS;
    const toleranceOptions = ['brown', 'red', 'green', 'blue', 'violet', 'grey', 'gold', 'silver'];
    const tempOptions = ['brown', 'red', 'orange', 'yellow', 'blue', 'violet'];
    const specs = count === 4
      ? [[digitOptions, t('band1')], [digitOptions, t('band2')], [multiplierOptions, t('multiplier')], [toleranceOptions, t('tolerance')]]
      : count === 5
        ? [[digitOptions, t('band1')], [digitOptions, t('band2')], [digitOptions, t('band3')], [multiplierOptions, t('multiplier')], [toleranceOptions, t('tolerance')]]
        : [[digitOptions, t('band1')], [digitOptions, t('band2')], [digitOptions, t('band3')], [multiplierOptions, t('multiplier')], [toleranceOptions, t('tolerance')], [tempOptions, t('tempCoefficient')]];
    render(
      bandBox,
      specs.map(([options, label], index) => h('label', { class: 'mk-field' }, h('span', null, label), select(options, bands[index], (value) => { bands[index] = value; drawBands(); run(); }, label))),
    );
    render(preview, bands.map((color) => h('span', { class: `band-dot band-${color}`, title: colorName(color) })));
  };
  drawBands();
  run();
  return [h('label', { class: 'mk-field' }, h('span', null, t('bands')), countSelect), bandBox, preview, result];
}

function ledView() {
  const supply = field(t('supply'), '5');
  const forward = field(t('forward'), '2');
  const current = field(t('ledCurrent'), '20');
  const count = field(t('count'), '1');
  const parallel = h('label', { class: 'mk-toggle' }, h('span', null, t('parallel')), h('input', { type: 'checkbox', onchange: () => run() }));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const solved = ledResistor({
      supply: parseSI(supply.querySelector('input').value),
      forward: parseSI(forward.querySelector('input').value),
      currentMa: parseSI(current.querySelector('input').value),
      count: Number(count.querySelector('input').value),
      parallel: parallel.querySelector('input').checked,
    });
    if (!solved.ok) {
      error.textContent = solved.error === 'voltage' ? t('ledError') : t('invalid');
      return render(result);
    }
    error.textContent = '';
    render(
      result,
      resultCard([
        [t('resistorValue'), formatSI(solved.resistance, 'Ω')],
        [t('nearest'), formatSI(solved.nearest, 'Ω')],
        [t('resistorPower'), formatSI(solved.power, 'W')],
        [t('voltageDrop'), formatSI(solved.voltageDrop, 'V')],
      ]),
      h('div', { class: 'mk-actions' }, copyAction(() => `${t('resistorValue')}: ${formatSI(solved.resistance, 'Ω')} (${formatSI(solved.nearest, 'Ω')})`)),
    );
  };
  [supply, forward, current, count].forEach((node) => node.querySelector('input').addEventListener('input', run));
  run();
  return [
    h('div', { class: 'field-grid' }, supply, forward, current, count),
    parallel,
    error,
    result,
  ];
}

function dividerView() {
  const vin = field(t('vin'), '12');
  const r1 = field(t('r1'), '10000');
  const r2 = field(t('r2'), '4700');
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    const solved = voltageDivider({ vin: parseSI(vin.querySelector('input').value), r1: parseSI(r1.querySelector('input').value), r2: parseSI(r2.querySelector('input').value) });
    if (!solved.ok) {
      error.textContent = t('invalid');
      return render(result);
    }
    error.textContent = '';
    render(
      result,
      resultCard([
        [t('vout'), formatSI(solved.vout, 'V')],
        [t('dividerCurrent'), formatSI(solved.current, 'A')],
        [t('power1'), formatSI(solved.power1, 'W')],
        [t('power2'), formatSI(solved.power2, 'W')],
      ]),
      h('div', { class: 'mk-actions' }, copyAction(() => `${t('vout')}: ${formatSI(solved.vout, 'V')}`)),
    );
  };
  [vin, r1, r2].forEach((node) => node.querySelector('input').addEventListener('input', run));
  run();
  return [h('div', { class: 'field-grid' }, vin, r1, r2), error, result];
}

function moreView() {
  const capacity = field(t('capacity'), '2000');
  const load = field(t('load'), '100');
  const efficiency = field(t('efficiency'), '100');
  const batteryOut = h('div', { class: 'mk-card result-card' });
  const runBattery = () => {
    const solved = batteryLife({ capacityMah: parseSI(capacity.querySelector('input').value), currentMa: parseSI(load.querySelector('input').value), efficiency: Number(efficiency.querySelector('input').value) / 100 });
    render(batteryOut, solved.ok ? value(t('hours'), `${formatSI(solved.hours, 'h')}`) : h('span', { class: 'mk-error' }, t('invalid')));
  };
  [capacity, load, efficiency].forEach((node) => node.querySelector('input').addEventListener('input', runBattery));

  const frequency = field(t('frequencyHz'), '100000000');
  const waveOut = h('div', { class: 'mk-card result-card' });
  const runWave = () => {
    const solved = frequencyWavelength({ frequencyHz: parseSI(frequency.querySelector('input').value) });
    render(waveOut, solved.ok ? [value(t('wavelength'), formatSI(solved.wavelength, 'm')), value(t('period'), formatSI(solved.period, 's'))] : h('span', { class: 'mk-error' }, t('invalid')));
  };
  frequency.querySelector('input').addEventListener('input', runWave);

  const torque = field(t('torque'), '10');
  const watts = field(t('watts'), '100');
  const joules = field(t('joules'), '3600000');
  const convOut = h('div', { class: 'mk-card result-card' });
  const runConv = () => {
    const nm = parseSI(torque.querySelector('input').value);
    const w = parseSI(watts.querySelector('input').value);
    const j = parseSI(joules.querySelector('input').value);
    render(
      convOut,
      Number.isFinite(nm) ? value(`${t('torque')} → ${t('torqueOut')}`, convertTorque(nm) ? `${convertTorque(nm).lbft.toFixed(3)} lb·ft` : '—') : null,
      Number.isFinite(w) ? value(`${t('watts')} → ${t('hpOut')}`, convertPower(w) ? `${convertPower(w).hp.toFixed(3)} hp` : '—') : null,
      Number.isFinite(j) ? value(`${t('joules')} → ${t('kwhOut')}`, convertEnergy(j) ? `${convertEnergy(j).kwh.toFixed(4)} kWh` : '—') : null,
    );
  };
  [torque, watts, joules].forEach((node) => node.querySelector('input').addEventListener('input', runConv));

  runBattery();
  runWave();
  runConv();
  return [
    h('section', { class: 'mk-section' }, h('h2', null, t('battery')), h('div', { class: 'field-grid' }, capacity, load, efficiency), batteryOut),
    h('section', { class: 'mk-section' }, h('h2', null, t('frequency')), frequency, waveOut),
    h('section', { class: 'mk-section' }, h('h2', null, t('conversions')), h('div', { class: 'field-grid' }, torque, watts, joules), convOut),
  ];
}

const views = { ohm: ohmView, resistor: resistorView, led: ledView, divider: dividerView, more: moreView };

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'ohm', label: t('ohm') },
        { id: 'resistor', label: t('resistor') },
        { id: 'led', label: t('led') },
        { id: 'divider', label: t('divider') },
        { id: 'more', label: t('more') },
      ],
      state.mode,
      (id) => {
        state.mode = id;
        prefs.set('electronics.mode', id);
        draw();
      },
      t('title'),
    ),
    h('section', { class: 'tool' }, views[state.mode]()),
    h('p', { class: 'mk-note' }, t('safety')),
    h('p', { class: 'mk-note' }, t('privacy')),
  );
}

draw();
host.ready();
