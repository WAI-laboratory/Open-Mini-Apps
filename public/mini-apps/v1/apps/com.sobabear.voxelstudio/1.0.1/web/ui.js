import { createI18n, h } from './kit/kit.js';
import { strings } from './strings.js';

export const t = createI18n(strings);

const paths = {
  projects: 'M4 7h6l2 2h8v10H4z M4 7V5h6l2 2h7v2',
  undo: 'm9 5-5 5 5 5 M4 10h10a5 5 0 0 1 5 5v3',
  redo: 'm15 5 5 5-5 5 m5-5H10a5 5 0 0 0-5 5v3',
  view: 'M4 5h4 M4 19h4 M16 5h4 M16 19h4 M4 5v4 M20 5v4 M4 15v4 M20 15v4 M8 12h8 M12 8v8',
  export: 'M12 15V3 m-4 4 4-4 4 4 M5 12v8h14v-8',
  build: 'm12 2 9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10 M8 5l9 5',
  erase: 'm4 14 9-9a2 2 0 0 1 3 0l4 4a2 2 0 0 1 0 3l-8 8H8l-4-4a1.5 1.5 0 0 1 0-2z M9 9l8 8 M11 20h10',
  paint: 'm14 6 4-4 3 3-4 4 M18 8l-8 8-3-3 8-8 M7 13c-6 0-3 6-5 8 4 1 8 0 8-5',
  sample: 'm13 6 4-4 5 5-4 4 M14 5l5 5 M16 10l-8 8-4 2 2-4 8-8',
  select: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M9 9h6v6H9z',
  shape: 'M4 4h8v8H4z M14 15a4 4 0 1 0 8 0 4 4 0 0 0-8 0 M4 21h8l-4-7z',
  more: 'M5 12h.01 M12 12h.01 M19 12h.01',
  edit: 'm5 16-1 4 4-1L20 7l-3-3z M14 7l3 3',
  navigate: 'M8 12V6a1.5 1.5 0 0 1 3 0v4-6a1.5 1.5 0 0 1 3 0v6-5a1.5 1.5 0 0 1 3 0v6-3a1.5 1.5 0 0 1 3 0v6a7 7 0 0 1-7 7c-2 0-4-1-5-3l-4-6a1.5 1.5 0 0 1 2-2z',
  chevron: 'm6 9 6 6 6-6',
  close: 'm6 6 12 12 M18 6 6 18',
  plus: 'M12 5v14 M5 12h14',
  minus: 'M5 12h14',
  fit: 'M4 9V4h5 M15 4h5v5 M20 15v5h-5 M9 20H4v-5 M12 10v4 M10 12h4',
  palette: 'M12 3a9 9 0 1 0 0 18h1a2 2 0 0 0 1-4 1.4 1.4 0 0 1 1-2h3a3 3 0 0 0 3-3c0-5-4-9-9-9z M7.5 11h.01 M10 7h.01 M15 7.5h.01 M18 11h.01',
  check: 'm5 12 4 4 10-10',
  star: 'm12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9z',
  present: 'M3 5h18v12H3z M8 21h8 M12 17v4 m-2-13 5 3-5 3z',
  light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8 M12 2v2 M12 20v2 M2 12h2 M20 12h2 M5 5l1.5 1.5 m11 11L19 19 M19 5l-1.5 1.5 m-11 11L5 19',
  spin: 'M20 9a8 8 0 1 0 0 5 M20 4v5h-5',
};

export function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name] || paths.more);
  svg.append(path);
  return svg;
}

export function button(label, action, options = {}) {
  return h('button', {
    type: 'button', class: options.class || 'vs-button', title: options.icon ? label : null,
    'aria-label': options.icon && !options.text ? label : null, 'aria-pressed': options.pressed === undefined ? null : String(options.pressed),
    disabled: options.disabled || null, 'data-action': options.id, onclick: action,
  }, options.icon && icon(options.icon), (!options.icon || options.text) && label);
}

export function field(label, control) {
  return h('label', { class: 'vs-field' }, h('span', {}, label), control);
}

export function select(value, options, onChange) {
  const node = h('select', {}, options.map(([key, label]) => h('option', { value: key }, label)));
  node.value = value;
  node.addEventListener('change', () => onChange(node.value));
  return node;
}

export function number(value, min, max, onChange, step = 1) {
  return h('input', { type: 'number', inputmode: step === 1 ? 'numeric' : 'decimal', value, min, max, step,
    onchange: (event) => {
      const node = event.target;
      const next = node.value === '' || !Number.isFinite(node.valueAsNumber) ? value : Math.min(max, Math.max(min, node.valueAsNumber));
      node.value = next;
      onChange(next);
    },
  });
}

export function check(label, checked, onChange) {
  const input = h('input', { type: 'checkbox', onchange: (event) => onChange(event.target.checked) });
  input.checked = checked;
  return h('label', { class: 'vs-check' }, input, label);
}

export function sheet(title, children, className = '') {
  const dialog = h('dialog', { class: 'vs-sheet ' + className, 'aria-label': title });
  dialog.append(h('header', { class: 'vs-sheet-header' }, h('h2', {}, title),
    button(t('close'), () => dialog.close(), { icon: 'close', class: 'vs-icon' })),
  h('div', { class: 'vs-sheet-body' }, children));
  dialog.addEventListener('close', () => dialog.remove(), { once: true });
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
