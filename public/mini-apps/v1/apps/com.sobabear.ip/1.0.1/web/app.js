/* global BigInt */
import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { parseIPv4, parseIPv4Cidr, parseIPv6Cidr, splitIPv4, ulaPrefix } from './ip.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const root = document.getElementById('app');

const state = {
  mode: ['ipv4', 'ipv6', 'split', 'ula'].includes(prefs.get('ip.mode')) ? prefs.get('ip.mode') : 'ipv4',
};

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function rows(pairs) {
  return h(
    'ul',
    { class: 'mk-list kv' },
    pairs
      .filter(([, value]) => value !== null && value !== undefined && value !== '')
      .map(([label, value]) =>
        h(
          'li',
          null,
          h(
            'button',
            { type: 'button', class: 'mk-row', onclick: () => copy(value) },
            h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-detail' }, label), h('span', { class: 'mk-row-title mono' }, String(value))),
          ),
        ),
      ),
  );
}

function typeLabel(type) {
  const map = { global: 'typeGlobal', ula: 'typeUla', 'link-local': 'typeLinkLocal', loopback: 'typeLoopback', unspecified: 'typeUnspecified', multicast: 'typeMulticast', 'ipv4-mapped': 'typeMapped' };
  return t(map[type] || 'typeOther');
}

function input(defaultValue, placeholder, label) {
  return h('input', {
    class: 'mk-input mono',
    type: 'text',
    value: defaultValue,
    placeholder,
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': label,
  });
}

function ipv4View() {
  const field = input('192.168.1.10/24', t('placeholder4'), t('address'));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    if (!field.value.trim()) {
      error.textContent = '';
      return render(result);
    }
    const info = parseIPv4Cidr(field.value);
    if (!info) {
      error.textContent = t('invalid4');
      return render(result);
    }
    error.textContent = '';
    render(
      result,
      rows([
        [t('network'), `${info.network}/${info.prefix}`],
        [t('broadcast'), info.broadcast],
        [t('mask'), info.mask],
        [t('wildcard'), info.wildcard],
        [t('first'), info.first],
        [t('last'), info.last],
        [t('hosts'), new Intl.NumberFormat(locale).format(info.hostCount)],
        [t('range'), info.first && info.last ? `${info.first} – ${info.last}` : '—'],
        [t('binary'), info.binary],
        [t('networkBinary'), info.networkBinary],
      ]),
    );
  };
  field.addEventListener('input', run);
  run();
  return [h('label', { class: 'mk-field' }, h('span', null, t('address')), field), error, result, h('p', { class: 'mk-note' }, t('privacy'))];
}

function ipv6View() {
  const field = input('2001:db8::1/64', t('placeholder6'), t('address'));
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    if (!field.value.trim()) {
      error.textContent = '';
      return render(result);
    }
    const info = parseIPv6Cidr(field.value);
    if (!info) {
      error.textContent = t('invalid6');
      return render(result);
    }
    error.textContent = '';
    render(
      result,
      rows([
        [t('compressed'), info.address],
        [t('expanded'), info.expanded],
        [t('network'), `${info.network}/${info.prefix}`],
        [t('last'), info.last],
        [t('count'), BigInt(info.count).toLocaleString(locale)],
        [t('type'), typeLabel(info.type)],
      ]),
    );
  };
  field.addEventListener('input', run);
  run();
  return [h('label', { class: 'mk-field' }, h('span', null, t('address')), field), error, result, h('p', { class: 'mk-note' }, t('privacy'))];
}

function splitView() {
  const field = input('10.0.0.0/24', '10.0.0.0/24', t('address'));
  const prefix = h('input', { class: 'mk-input', type: 'number', inputmode: 'numeric', min: '0', max: '32', value: '26', 'aria-label': t('newPrefix') });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const result = h('div');
  const run = () => {
    if (!field.value.trim()) {
      error.textContent = '';
      return render(result);
    }
    const info = parseIPv4Cidr(field.value);
    const next = Number(prefix.value);
    if (!info || !Number.isInteger(next)) {
      error.textContent = t('splitError');
      return render(result);
    }
    if (next <= info.prefix || next > 32) {
      error.textContent = t('splitError');
      return render(result);
    }
    const network = parseIPv4(info.network);
    const split = splitIPv4(network, info.prefix, next);
    if (!split || split.tooMany) {
      error.textContent = t('tooMany', { count: split ? split.count : '—' });
      return render(result);
    }
    error.textContent = '';
    render(
      result,
      h('p', { class: 'mk-note' }, `${t('subnets')}: ${split.count}`),
      h(
        'ul',
        { class: 'mk-list' },
        split.subnets.map((subnet) =>
          h(
            'li',
            null,
            h(
              'button',
              { type: 'button', class: 'mk-row', onclick: () => copy(`${subnet.network}/${subnet.prefix}`) },
              h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title mono' }, `${subnet.network}/${subnet.prefix}`), h('span', { class: 'mk-row-detail' }, `${subnet.first || '—'} – ${subnet.last || '—'} · ${new Intl.NumberFormat(locale).format(subnet.hostCount)} ${t('hosts').toLowerCase()}`)),
            ),
          ),
        ),
      ),
    );
  };
  field.addEventListener('input', run);
  prefix.addEventListener('input', run);
  run();
  return [
    h('label', { class: 'mk-field' }, h('span', null, t('address')), field),
    h('label', { class: 'mk-field' }, h('span', null, t('newPrefix')), prefix),
    h('p', { class: 'mk-note' }, t('splitHint')),
    error,
    result,
  ];
}

function ulaView() {
  const result = h('div');
  const generate = () => {
    const bytes = new Uint8Array(5);
    crypto.getRandomValues(bytes);
    const prefix = ulaPrefix(bytes);
    render(
      result,
      h('div', { class: 'mk-card' }, h('code', { class: 'ula mono' }, prefix), h('div', { class: 'mk-actions' }, h('button', { type: 'button', class: 'mk-button', onclick: () => copy(prefix) }, t('copy')), h('button', { type: 'button', class: 'mk-button secondary', onclick: generate }, t('generate'))), h('p', { class: 'mk-note' }, t('ulaHint'))),
    );
  };
  generate();
  return [result];
}

const views = { ipv4: ipv4View, ipv6: ipv6View, split: splitView, ula: ulaView };

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'ipv4', label: t('ipv4') },
        { id: 'ipv6', label: t('ipv6') },
        { id: 'split', label: t('split') },
        { id: 'ula', label: t('ula') },
      ],
      state.mode,
      (id) => {
        state.mode = id;
        prefs.set('ip.mode', id);
        draw();
      },
      t('title'),
    ),
    h('section', { class: 'tool' }, views[state.mode]()),
  );
}

draw();
host.ready();
