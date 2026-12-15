import { copyText, createI18n, h, header, host, prefs, render, segments, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import {
  backgroundOnWhite,
  contrastRatio,
  cssVariables,
  formatHsl,
  formatOklch,
  formatRgb,
  harmonies,
  parseHex,
  simulate,
  tintsShades,
  toHex,
  wcag,
} from './color.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const root = document.getElementById('app');

const savedBase = parseHex(prefs.get('color.base', '#0f8a7a')) || parseHex('#0f8a7a');
const savedFg = parseHex(prefs.get('color.foreground', '#111114')) || parseHex('#111114');
const savedBg = parseHex(prefs.get('color.background', '#ffffff')) || parseHex('#ffffff');
const state = {
  mode: ['convert', 'contrast', 'palette', 'vision'].includes(prefs.get('color.mode')) ? prefs.get('color.mode') : 'convert',
  base: savedBase,
  foreground: savedFg,
  background: savedBg,
};

function show(color) {
  return toHex(color).slice(0, 7);
}

function copyRow(label, value) {
  return h(
    'div',
    { class: 'value-row' },
    h('span', { class: 'value-label' }, label),
    h('code', { class: 'value-code' }, value),
    h(
      'button',
      {
        type: 'button',
        class: 'mk-button secondary small',
        onclick: async () => toast((await copyText(value)) ? t('copied') : t('copyFailed')),
      },
      t('copy'),
    ),
  );
}

function copyButton(label, getText) {
  return h(
    'button',
    {
      type: 'button',
      class: 'mk-button secondary',
      onclick: async () => toast((await copyText(getText())) ? t('copied') : t('copyFailed')),
    },
    label,
  );
}

function colorControl(label, initial, onChange) {
  const picker = h('input', { class: 'color-input', type: 'color', value: show(initial), 'aria-label': label });
  const text = h('input', {
    class: 'mk-input mono',
    type: 'text',
    value: toHex(initial),
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': `${label} HEX`,
  });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  let current = initial;
  const apply = (color, updateText = true) => {
    current = color;
    if (updateText) text.value = toHex(color);
    picker.value = show(color);
    error.textContent = '';
    onChange(color);
  };
  picker.addEventListener('input', () => {
    const color = parseHex(picker.value);
    if (color) apply(color, true);
  });
  text.addEventListener('input', () => {
    const color = parseHex(text.value);
    if (!color) {
      error.textContent = t('invalid');
      return;
    }
    apply(color, false);
  });
  return {
    node: h('div', { class: 'color-control' }, h('span', { class: 'mk-field-label' }, label), h('div', { class: 'color-control-row' }, picker, text), error),
    get: () => current,
  };
}

function conversionView() {
  let base = state.base;
  const picker = h('input', { class: 'color-input big', type: 'color', value: show(base), 'aria-label': t('color') });
  const hex = h('input', {
    class: 'mk-input mono',
    type: 'text',
    value: toHex(base),
    autocapitalize: 'off',
    autocorrect: 'off',
    autocomplete: 'off',
    spellcheck: 'false',
    'aria-label': t('hex'),
  });
  const error = h('p', { class: 'mk-error', role: 'alert' });
  const values = h('div');
  const preview = h('div', { class: 'color-preview' });
  const update = () => {
    render(
      values,
      copyRow(t('hex'), toHex(base)),
      copyRow(t('rgb'), formatRgb(base)),
      copyRow(t('hsl'), formatHsl(base)),
      copyRow(t('oklch'), formatOklch(base)),
      copyRow(t('css'), `--color: ${toHex(base)};`),
    );
    preview.style.background = toHex(base);
    preview.setAttribute('aria-label', toHex(base));
    state.base = base;
    prefs.set('color.base', toHex(base));
  };
  const apply = (color, updateText = true) => {
    base = color;
    if (updateText) hex.value = toHex(color);
    picker.value = show(color);
    error.textContent = '';
    update();
  };
  picker.addEventListener('input', () => {
    const color = parseHex(picker.value);
    if (color) apply(color, true);
  });
  hex.addEventListener('input', () => {
    const color = parseHex(hex.value);
    if (!color) {
      error.textContent = t('invalid');
      return;
    }
    apply(color, false);
  });
  update();
  return [
    h('div', { class: 'convert-top' }, picker, h('label', { class: 'mk-field grow' }, h('span', null, t('hex')), hex), error),
    preview,
    values,
    h('p', { class: 'mk-note' }, t('alphaNote')),
  ];
}

function contrastView() {
  let fg = state.foreground;
  let bg = state.background;
  const preview = h(
    'section',
    { class: 'contrast-preview', 'aria-label': t('preview') },
    h('p', { class: 'preview-large' }, t('previewHeading')),
    h('p', null, t('previewText')),
  );
  const backdropNote = h('p', { class: 'mk-note backdrop-note', hidden: true }, t('backgroundOnWhiteNote'));
  const result = h('div');
  const update = () => {
    const background = backgroundOnWhite(bg);
    const ratio = contrastRatio(fg, background);
    const formattedRatio = `${ratio.toFixed(2)}:1`;
    const levels = wcag(ratio);
    state.foreground = fg;
    state.background = bg;
    prefs.set('color.foreground', toHex(fg));
    prefs.set('color.background', toHex(bg));
    preview.style.color = toHex(fg);
    preview.style.backgroundColor = `rgb(${background.r}, ${background.g}, ${background.b})`;
    const hasTransparentBackground = bg.a < 1;
    backdropNote.hidden = !hasTransparentBackground;
    const summary = `${t('foreground')} ${toHex(fg)} / ${t('background')} ${toHex(bg)} — ${formattedRatio}`;
    render(
      result,
      h('div', { class: 'ratio-card' }, h('span', null, t('ratio')), h('strong', null, formattedRatio)),
      h(
        'ul',
        { class: 'mk-list check-list' },
        [
          [t('normalAA'), levels.aaNormal],
          [t('largeAA'), levels.aaLarge],
          [t('normalAAA'), levels.aaaNormal],
          [t('largeAAA'), levels.aaaLarge],
          [t('ui'), levels.ui],
        ].map(([label, pass]) =>
          h(
            'li',
            { class: 'mk-row' },
            h('span', { class: 'mk-row-main' }, h('span', { class: 'mk-row-title' }, label)),
            h('span', { class: pass ? 'status pass' : 'status fail' }, pass ? `✓ ${t('pass')}` : `✕ ${t('fail')}`),
          ),
        ),
      ),
      h(
        'div',
        { class: 'mk-actions' },
        copyButton(t('copy'), () => (hasTransparentBackground ? `${summary}\n${t('backgroundOnWhiteNote')}` : summary)),
      ),
    );
  };
  const fgControl = colorControl(t('foreground'), fg, (color) => {
    fg = color;
    update();
  });
  const bgControl = colorControl(t('background'), bg, (color) => {
    bg = color;
    update();
  });
  update();
  return [
    h('div', { class: 'contrast-controls' }, fgControl.node, bgControl.node),
    preview,
    backdropNote,
    result,
  ];
}

function swatch(color, label, onClick) {
  const node = h(
    'button',
    {
      type: 'button',
      class: 'swatch',
      style: `background:${toHex(color)}`,
      'aria-label': label || toHex(color),
      title: label || toHex(color),
      onclick: onClick,
    },
    h('span', { class: 'swatch-label' }, label || toHex(color)),
  );
  return node;
}

function paletteView() {
  const base = state.base;
  const swatches = tintsShades(base, 9);
  const colors = harmonies(base);
  const setBase = (color) => {
    state.base = color;
    prefs.set('color.base', toHex(color));
    draw();
  };
  return [
    h('h2', { class: 'section-title' }, t('paletteTitle')),
    h('div', { class: 'swatch-grid' }, swatches.map((color, index) => swatch(color, (index + 1) * 50, () => setBase(color)))),
    h('div', { class: 'mk-actions' }, copyButton(t('copyCSS'), () => cssVariables(base, { prefix: 'color' }))),
    h('h2', { class: 'section-title' }, t('harmonies')),
    h('div', { class: 'swatch-grid harmonies' }, colors.map((item) => swatch(item.color, item.name, () => setBase(item.color)))),
  ];
}

function visionView() {
  let type = prefs.get('color.vision', 'normal');
  const tabs = h('div', { class: 'mk-chips', role: 'group', 'aria-label': t('visionTitle') });
  const grid = h('div', { class: 'swatch-grid vision' });
  const base = state.base;
  const palette = [base, ...tintsShades(base, 4)];
  const drawGrid = () => {
    render(
      grid,
      palette.map((color) => {
        const shown = type === 'normal' ? color : simulate(color, type);
        return h('div', { class: 'swatch static', style: `background:${toHex(shown)}` }, h('span', { class: 'swatch-label' }, toHex(shown)));
      }),
    );
  };
  const drawTabs = () => {
    render(
      tabs,
      ['normal', 'deuteranopia', 'protanopia', 'tritanopia', 'achromatopsia'].map((id) =>
        h(
          'button',
          {
            type: 'button',
            class: 'mk-chip',
            'aria-pressed': type === id ? 'true' : 'false',
            onclick: () => {
              type = id;
              prefs.set('color.vision', id);
              drawTabs();
              drawGrid();
            },
          },
          t(id),
        ),
      ),
    );
  };
  drawTabs();
  drawGrid();
  return [tabs, grid, h('p', { class: 'mk-note' }, t('visionNote'))];
}

const views = { convert: conversionView, contrast: contrastView, palette: paletteView, vision: visionView };

function draw() {
  render(
    root,
    header(t('title'), t('subtitle')),
    segments(
      [
        { id: 'convert', label: t('convert') },
        { id: 'contrast', label: t('contrast') },
        { id: 'palette', label: t('palette') },
        { id: 'vision', label: t('vision') },
      ],
      state.mode,
      (id) => {
        state.mode = id;
        prefs.set('color.mode', id);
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
