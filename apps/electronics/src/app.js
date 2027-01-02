import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  BAND_COLORS,
  batteryProfileLife,
  convertEnergy,
  convertPower,
  convertTorque,
  formatSI,
  frequencyWavelength,
  ledResistor,
  nearestE24,
  ohmSolve,
  parseSI,
  pcbTraceWidth,
  resistorBands,
  rfFromDbm,
  rfFromReturnLoss,
  rfFromSwr,
  voltageDivider,
  voltageDrop,
} from './electronics.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.documentElement.dir = t.dir;
document.title = t('title');
const root = document.getElementById('app');

const MODES = ['ohm', 'resistor', 'led', 'divider', 'pcb', 'power', 'rf', 'more'];
const state = {
  mode: MODES.includes(prefs.get('electronics.mode')) ? prefs.get('electronics.mode') : 'ohm',
};

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function emptyNumber(raw) {
  const text = String(raw ?? '').trim();
  return text === '' ? NaN : Number(text);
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

function choice(options, value, onChange, label) {
  return h(
    'select',
    { class: 'mk-select', 'aria-label': label, onchange: (event) => onChange(event.target.value) },
    options.map(([id, text]) => h('option', { value: id, selected: id === value }, text)),
  );
}

function selectField(label, control) {
  return h('label', { class: 'mk-field' }, h('span', null, label), control);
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

function pcbView() {
  const current = field(t('current'), '1');
  const rise = field(t('tempRise'), '10');
  let copper = '1';
  let layer = 'external';
  const copperSelect = choice([['0.5', '0.5 oz'], ['1', '1 oz'], ['2', '2 oz'], ['3', '3 oz']], copper, (value) => {
    copper = value;
    run();
  }, t('copperWeight'));
  const layerSelect = choice([['external', t('external')], ['internal', t('internal')]], layer, (value) => {
    layer = value;
    run();
  }, t('layer'));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const warning = h('p', { class: 'mk-note warning-note', hidden: true });
  const result = h('div');
  let last = null;
  const run = () => {
    const solved = pcbTraceWidth({
      current: parseSI(current.querySelector('input').value),
      deltaT: emptyNumber(rise.querySelector('input').value),
      copperOz: Number(copper),
      layer,
    });
    if (!solved.ok) {
      last = null;
      error.textContent = t('invalid');
      warning.hidden = true;
      return render(result);
    }
    error.textContent = '';
    last = solved;
    warning.hidden = !solved.outsideRange;
    warning.textContent = t('pcbOutside');
    const rows = [
      [t('traceWidth'), `${solved.widthMm.toFixed(3)} mm`],
      [t('traceWidthMil'), `${solved.widthMil.toFixed(1)} mil`],
      [t('crossSection'), `${solved.areaMil2.toFixed(1)} mil² (${solved.areaMm2.toFixed(4)} mm²)`],
    ];
    render(
      result,
      resultCard(rows),
      h('div', { class: 'mk-actions' }, copyAction(() => (last ? rows.map(([label, text]) => `${label}: ${text}`).join('\n') : ''))),
    );
  };
  [current, rise].forEach((node) => node.querySelector('input').addEventListener('input', run));
  run();
  return [
    h(
      'div',
      { class: 'field-grid' },
      current,
      rise,
      selectField(t('copperWeight'), copperSelect),
      selectField(t('layer'), layerSelect),
    ),
    error,
    warning,
    result,
    h('p', { class: 'mk-note' }, t('pcbNote')),
  ];
}

function powerView() {
  const capacity = field(t('capacity'), '2000');
  const buffer = field(t('buffer'), '20');
  const states = [
    { currentMa: 0.05, hours: 23.5 },
    { currentMa: 80, hours: 0.5 },
  ];
  const statesBox = h('div', { class: 'load-states' });
  const totalNote = h('p', { class: 'mk-note load-total' });
  const batteryError = h('p', { class: 'mk-error', role: 'alert' });
  const batteryResult = h('div');
  let lastBattery = null;

  function drawStates() {
    render(
      statesBox,
      states.map((state, index) =>
        h(
          'div',
          { class: 'load-row' },
          h(
            'label',
            { class: 'mk-field' },
            h('span', null, t('stateCurrent')),
            h('input', {
              class: 'mk-input',
              type: 'text',
              inputmode: 'decimal',
              value: String(state.currentMa),
              autocapitalize: 'off',
              autocorrect: 'off',
              spellcheck: 'false',
              'aria-label': `${t('stateCurrent')} ${index + 1}`,
              oninput: (event) => {
                state.currentMa = emptyNumber(event.target.value);
                runBattery();
              },
            }),
          ),
          h(
            'label',
            { class: 'mk-field' },
            h('span', null, t('stateHours')),
            h('input', {
              class: 'mk-input',
              type: 'text',
              inputmode: 'decimal',
              value: String(state.hours),
              autocapitalize: 'off',
              autocorrect: 'off',
              spellcheck: 'false',
              'aria-label': `${t('stateHours')} ${index + 1}`,
              oninput: (event) => {
                state.hours = emptyNumber(event.target.value);
                runBattery();
              },
            }),
          ),
          h(
            'button',
            {
              type: 'button',
              class: 'remove-state',
              disabled: states.length === 1,
              'aria-label': `${t('removeState')} ${index + 1}`,
              onclick: () => {
                if (states.length === 1) return;
                states.splice(index, 1);
                drawStates();
                runBattery();
              },
            },
            '×',
          ),
        ),
      ),
    );
  }

  const addState = h(
    'button',
    {
      type: 'button',
      class: 'mk-button secondary small add-state',
      onclick: () => {
        states.push({ currentMa: 1, hours: 1 });
        drawStates();
        runBattery();
      },
    },
    t('addState'),
  );

  const runBattery = () => {
    const total = states.reduce((sum, state) => sum + (Number.isFinite(state.hours) ? state.hours : 0), 0);
    totalNote.textContent = t('hoursTotal', { hours: total.toFixed(1) });
    const solved = batteryProfileLife({
      capacityMah: parseSI(capacity.querySelector('input').value),
      bufferPercent: emptyNumber(buffer.querySelector('input').value),
      states,
    });
    if (!solved.ok) {
      lastBattery = null;
      batteryError.textContent = solved.error === 'hours' ? t('hoursOverDay') : t('invalid');
      return render(batteryResult);
    }
    batteryError.textContent = '';
    lastBattery = solved;
    const rows = [
      [t('averageCurrent'), formatSI(solved.averageCurrentMa / 1000, 'A', 3)],
      [t('hours'), `${solved.days.toFixed(1)} ${t('days')} (${formatSI(solved.hours, 'h', 4)})`],
    ];
    render(
      batteryResult,
      resultCard(rows),
      h('div', { class: 'mk-actions' }, copyAction(() => (lastBattery ? rows.map(([label, text]) => `${label}: ${text}`).join('\n') : ''))),
    );
  };

  [capacity, buffer].forEach((node) => node.querySelector('input').addEventListener('input', runBattery));
  drawStates();

  const awg = field(t('awg'), '20');
  const wireLength = field(t('wireLength'), '10');
  const wireCurrent = field(t('current'), '1');
  const wireVoltage = field(t('voltage'), '12');
  const roundTrip = h(
    'label',
    { class: 'mk-toggle' },
    h('span', null, t('roundTrip')),
    h('input', { type: 'checkbox', checked: true, onchange: () => runWire() }),
  );
  const wireError = h('p', { class: 'mk-error', role: 'alert' });
  const wireResult = h('div');
  let lastWire = null;

  const runWire = () => {
    const solved = voltageDrop({
      awg: emptyNumber(awg.querySelector('input').value),
      lengthM: emptyNumber(wireLength.querySelector('input').value),
      currentA: emptyNumber(wireCurrent.querySelector('input').value),
      voltageV: emptyNumber(wireVoltage.querySelector('input').value),
      roundTrip: roundTrip.querySelector('input').checked,
    });
    if (!solved.ok) {
      lastWire = null;
      wireError.textContent = t('invalid');
      return render(wireResult);
    }
    wireError.textContent = '';
    lastWire = solved;
    const rows = [
      [t('wireResistance'), `${solved.resistance.toFixed(3)} Ω`],
      [t('dropVoltage'), `${formatSI(solved.dropV, 'V', 3)} (${solved.dropPercent.toFixed(2)} %)`],
      [t('loadVoltage'), formatSI(solved.loadVoltage, 'V', 3)],
      [t('recommendedAwg'), solved.recommendedAwg === null ? '—' : `AWG ${solved.recommendedAwg}`],
    ];
    render(
      wireResult,
      resultCard(rows),
      h('div', { class: 'mk-actions' }, copyAction(() => (lastWire ? rows.map(([label, text]) => `${label}: ${text}`).join('\n') : ''))),
    );
  };

  [awg, wireLength, wireCurrent, wireVoltage].forEach((node) => node.querySelector('input').addEventListener('input', runWire));
  runBattery();
  runWire();

  return [
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('battery')),
      h('div', { class: 'field-grid' }, capacity, buffer),
      statesBox,
      h('div', { class: 'mk-actions' }, addState),
      totalNote,
      batteryError,
      batteryResult,
      h('p', { class: 'mk-note' }, t('batteryNote')),
    ),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('wireDrop')),
      h('div', { class: 'field-grid' }, awg, wireLength, wireCurrent, wireVoltage),
      roundTrip,
      wireError,
      wireResult,
      h('p', { class: 'mk-note' }, t('wireNote')),
    ),
  ];
}

function rfView() {
  const dbm = field(t('dbm'), '30');
  let impedance = '50';
  const impedanceSelect = choice([['50', '50 Ω'], ['75', '75 Ω']], impedance, (value) => {
    impedance = value;
    runPower();
  }, t('impedance'));
  const powerError = h('p', { class: 'mk-error', role: 'alert' });
  const powerResult = h('div');
  let lastPower = null;

  const runPower = () => {
    const solved = rfFromDbm(emptyNumber(dbm.querySelector('input').value), Number(impedance));
    if (!solved.ok) {
      lastPower = null;
      powerError.textContent = t('invalid');
      return render(powerResult);
    }
    powerError.textContent = '';
    lastPower = solved;
    const rows = [
      [t('watts'), formatSI(solved.watts, 'W', 4)],
      [t('voltageRms'), `${solved.vrms.toFixed(4)} V`],
      [t('voltagePp'), `${solved.vpp.toFixed(4)} V`],
    ];
    render(
      powerResult,
      resultCard(rows),
      h('div', { class: 'mk-actions' }, copyAction(() => (lastPower ? rows.map(([label, text]) => `${label}: ${text}`).join('\n') : ''))),
    );
  };
  dbm.querySelector('input').addEventListener('input', runPower);

  let mismatchMode = 'swr';
  const mismatchLabel = h('span', null, t('swr'));
  const mismatchInput = h('input', {
    class: 'mk-input',
    type: 'text',
    inputmode: 'decimal',
    value: '2',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
    'aria-label': t('swr'),
    oninput: () => runMismatch(),
  });
  const mismatchField = h('label', { class: 'mk-field' }, mismatchLabel, mismatchInput);
  const mismatchSelect = choice([['swr', t('swr')], ['returnLoss', t('returnLoss')]], mismatchMode, (value) => {
    mismatchMode = value;
    mismatchLabel.textContent = t(value);
    mismatchInput.setAttribute('aria-label', t(value));
    mismatchInput.value = value === 'swr' ? '2' : '10';
    runMismatch();
  }, t('value'));
  const mismatchError = h('p', { class: 'mk-error', role: 'alert' });
  const mismatchResult = h('div');
  let lastMismatch = null;

  const runMismatch = () => {
    const input = emptyNumber(mismatchInput.value);
    const solved = mismatchMode === 'swr' ? rfFromSwr(input) : rfFromReturnLoss(input);
    if (!solved.ok) {
      lastMismatch = null;
      mismatchError.textContent = t('invalid');
      return render(mismatchResult);
    }
    mismatchError.textContent = '';
    lastMismatch = solved;
    const rows = [
      [t('swr'), Number.isFinite(solved.swr) ? solved.swr.toFixed(3) : '∞'],
      [t('returnLoss'), Number.isFinite(solved.returnLossDb) ? `${solved.returnLossDb.toFixed(2)} dB` : '∞'],
      [t('reflection'), solved.gamma.toFixed(4)],
      [t('reflectedPower'), `${solved.reflectedPowerPercent.toFixed(2)} %`],
      [t('mismatchLoss'), `${solved.mismatchLossDb.toFixed(3)} dB`],
    ];
    render(
      mismatchResult,
      resultCard(rows),
      h('div', { class: 'mk-actions' }, copyAction(() => (lastMismatch ? rows.map(([label, text]) => `${label}: ${text}`).join('\n') : ''))),
    );
  };

  runPower();
  runMismatch();

  return [
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('rfPower')),
      h('div', { class: 'field-grid' }, dbm, selectField(t('impedance'), impedanceSelect)),
      powerError,
      powerResult,
    ),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('rfMismatch')),
      h('div', { class: 'field-grid' }, selectField(t('value'), mismatchSelect), mismatchField),
      mismatchError,
      mismatchResult,
    ),
  ];
}

function moreView() {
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

  runWave();
  runConv();
  return [
    h('section', { class: 'mk-section' }, h('h2', null, t('frequency')), frequency, waveOut),
    h('section', { class: 'mk-section' }, h('h2', null, t('conversions')), h('div', { class: 'field-grid' }, torque, watts, joules), convOut),
  ];
}

const views = { ohm: ohmView, resistor: resistorView, led: ledView, divider: dividerView, pcb: pcbView, power: powerView, rf: rfView, more: moreView };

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
        { id: 'pcb', label: t('pcb') },
        { id: 'power', label: t('powerTools') },
        { id: 'rf', label: t('rf') },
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
