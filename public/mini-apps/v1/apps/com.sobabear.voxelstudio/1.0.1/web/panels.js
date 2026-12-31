import { h, host, toast } from './kit/kit.js';
import { PALETTES } from './art.js';
import { cleanName, LIGHTS } from './projects.js';
import { hex, parseColor, selectVoxels, SIZES } from './model.js';
import { button, check, field, icon, number, select, sheet, t } from './ui.js';

const count = new Intl.NumberFormat(host.locale);
const date = new Intl.DateTimeFormat(host.locale, { dateStyle: 'medium' });
const section = (name, ...children) => h('section', { class: 'vs-section' }, name ? h('h3', {}, t(name)) : null, children);
const wrap = (...children) => h('div', { class: 'vs-wrap' }, children);
const grid = (...children) => h('div', { class: 'vs-grid' }, children);
const action = (key, callback, options = {}) => button(t(key), callback, { id: key, ...options });
const choices = (keys) => keys.map((key) => [key, t(key)]);
const axisNames = ['X', 'Y', 'Z'];

export function swatch(color, active, selectColor) {
  const label = hex(color).toUpperCase();
  const bright = ((color >> 16) * 299 + (color >> 8 & 255) * 587 + (color & 255) * 114) > 128_000;
  return h('button', {
    type: 'button', class: 'vs-swatch', title: label, 'aria-label': label, 'aria-pressed': String(color === active),
    onclick: selectColor,
  }, h('span', { style: 'background:' + label + ';color:' + (bright ? '#18282a' : '#fff') }, color === active && icon('check')));
}

function colorInput(color, onChange) {
  return h('input', { type: 'color', value: hex(color), onchange: (event) => onChange(parseColor(event.target.value)) });
}

export function panels(api) {
  let current;
  const open = (key, body, css) => {
    current?.close();
    current = sheet(t(key), body, css);
    return current;
  };
  const dismiss = () => current?.close();
  const done = (fn) => () => { dismiss(); fn(); };
  const changed = (geometry = false) => { api.markDirty(geometry); api.setPreview(); };
  const safe = async (fn) => { try { await fn(); } catch { toast(t('storageError')); } };

  async function gallery() {
    await api.save();
    const { slot } = api.context();
    const cards = api.galleryEntries().map(([key, item]) => h('article', { class: 'vs-card' },
      h('button', {
        class: 'vs-card-open', type: 'button', 'data-project': key, 'aria-current': key === slot ? 'true' : null,
        onclick: done(() => api.switchProject(key)),
      }, item.thumbnail ? h('img', { src: item.thumbnail, alt: '' }) : h('span', { class: 'vs-card-empty' }, icon('build')),
      h('span', { class: 'vs-card-text' }, h('strong', {}, item.name),
        h('small', {}, item.size + '³ · ' + t('count', { n: count.format(item.count) })),
        h('small', {}, date.format(item.modified)))),
      button(t('more') + ' · ' + item.name, () => projectMenu(key, item), { class: 'vs-icon', icon: 'more', id: 'project-actions' }),
    ));
    open('projects', [wrap(
      action('newProject', newDialog, { class: 'vs-button vs-primary' }),
      action('importProject', done(api.openImport)),
      action('save', done(() => api.save())),
    ), h('div', { class: 'vs-gallery' }, cards)]);
  }

  function newDialog() {
    const name = h('input', { type: 'text', maxlength: 64, value: t('untitled') });
    let size = 32;
    const sizes = SIZES.map((value) => [value, value + ' × ' + value + ' × ' + value]);
    open('newProject', [
      field(t('name'), name),
      field(t('size'), select(size, sizes, (value) => { size = Number(value); })),
      action('newProject', async () => {
        if (await api.addProject(cleanName(name.value, t('untitled')), size)) dismiss();
      }, { class: 'vs-button vs-primary', id: 'create' }),
    ]);
  }

  function projectMenu(key, item) {
    open('projects', [
      h('strong', {}, item.name),
      wrap(
        action('rename', () => {
          const input = h('input', { type: 'text', maxlength: 64, value: item.name });
          open('rename', [
            field(t('name'), input),
            action('rename', done(() => safe(() => api.renameProject(key, cleanName(input.value, item.name))))),
          ]);
        }),
        action('duplicate', done(() => safe(() => api.duplicateProject(key)))),
        action('delete', () => {
          if (confirm(t('deleteProject', { name: item.name }))) {
            dismiss();
            safe(() => api.deleteProject(key));
          }
        }, { class: 'vs-button vs-danger' }),
      ),
    ]);
  }

  function exports() {
    const { canRender } = api.context();
    open('export', [
      canRender && action('png', done(() => api.exportFile('png')), { class: 'vs-button vs-primary' }),
      canRender && action('transparent', done(() => api.exportFile('transparent'))),
      canRender && api.supportsShare() && action('share', done(() => api.exportFile('share'))),
      action('json', done(() => api.exportFile('json'))),
    ]);
  }

  function palette() {
    const { project } = api.context();
    const palette = project.palette;
    const colors = h('div', { class: 'vs-color-grid' });
    const recent = h('div', { class: 'vs-color-grid' });
    const favorites = h('div', { class: 'vs-color-grid' });
    const code = h('input', { type: 'text', maxlength: 7, value: hex(palette.active).toUpperCase(), autocapitalize: 'off', spellcheck: 'false' });
    const picker = colorInput(palette.active, (value) => pick(value));
    const favorite = action('favorite', () => {
      const color = palette.active;
      palette.favorites = palette.favorites.includes(color) ? palette.favorites.filter((value) => value !== color)
        : [color, ...palette.favorites].slice(0, 24);
      changed();
      sync();
    }, { icon: 'star', text: true, pressed: palette.favorites.includes(palette.active) });
    function pick(color) { api.useColor(color); sync(); }
    function sync() {
      const set = PALETTES[palette.set] || palette.custom;
      const fill = (container, values) => container.replaceChildren(...values.map((color) => swatch(color, palette.active, () => pick(color))));
      fill(colors, set);
      fill(recent, palette.recent);
      fill(favorites, palette.favorites);
      recent.parentElement.hidden = !palette.recent.length;
      favorites.parentElement.hidden = !palette.favorites.length;
      code.value = hex(palette.active).toUpperCase();
      picker.value = hex(palette.active);
      favorite.setAttribute('aria-pressed', String(palette.favorites.includes(palette.active)));
    }
    open('palette', [
      section(null, field(t('palette'), select(PALETTES[palette.set] ? palette.set : 'custom',
        choices([...Object.keys(PALETTES), 'custom']), (value) => {
          palette.set = value;
          api.useColor((PALETTES[value] || palette.custom)[0] ?? palette.active, false);
          sync();
        })), colors),
      section('customColor', grid(field(t('color'), picker), field(t('hex'), code)),
        wrap(
          action('useColor', () => {
            const entry = code.value.trim();
            const color = parseColor(entry.startsWith('#') ? entry : '#' + entry);
            if (color === null) toast(t('colorError'));
            else pick(color);
          }, { class: 'vs-button vs-primary' }),
          favorite,
          action('saveColor', () => {
            palette.custom = [palette.active, ...palette.custom.filter((color) => color !== palette.active)].slice(0, 24);
            changed();
            sync();
          }),
        )),
      section('favorites', favorites),
      section('recent', recent),
      action('replaceColor', () => replaceDialog(palette.active)),
    ]);
    sync();
  }

  function replaceDialog(active) {
    let from = active, to = active;
    open('replaceColor', [
      grid(field(t('oldColor'), colorInput(from, (value) => { from = value; })),
        field(t('newColor'), colorInput(to, (value) => { to = value; }))),
      action('replaceColor', done(() => api.replaceColor(from, to)), { class: 'vs-button vs-primary' }),
    ]);
  }

  function view() {
    const { project, presenting, canRender } = api.context();
    const { camera, view, presentation } = project;
    const sliceLevel = field(t('layer'), number(view.slice?.level ?? view.plane, 0, project.size - 1, (level) => {
      if (view.slice) { view.slice.level = Math.round(level); changed(); }
    }));
    sliceLevel.hidden = !view.slice;
    const angleBar = wrap(...['iso', 'top', 'front', 'side'].map((key) => action(key, () => {
      api.setView(key);
      for (const node of angleBar.children) node.setAttribute('aria-pressed', String(node.dataset.action === key));
    }, { pressed: camera.angle === key })));
    open('view', [
      section(null, angleBar,
        grid(field(t('projection'), select(camera.projection, choices(['orthographic', 'perspective']), (value) => {
          camera.projection = value; changed();
        })), field(t('plane'), number(view.plane, 0, project.size - 1, (value) => {
          view.plane = Math.round(value); changed();
        }))),
        grid(field(t('slice'), select(String(view.slice?.axis ?? 'all'), [['all', t('all')], ...axisNames.map((axis, index) => [index, axis])],
          (value) => {
            view.slice = value === 'all' ? null : { axis: Number(value), level: Number(sliceLevel.lastChild.value) };
            sliceLevel.hidden = !view.slice;
            changed();
          })), sliceLevel),
        wrap(check(t('grid'), view.grid, (value) => { view.grid = value; changed(); }),
          check(t('axes'), view.axes, (value) => { view.axes = value; changed(); })),
        action('fit', done(api.focusScene)),
      ),
      section('light',
        grid(field(t('light'), select(presentation.light, LIGHTS.map((key) => [key, t(key === 'pastel' ? 'softPastel' : key)]),
          (value) => { presentation.light = value; changed(true); })),
        field(t('direction'), number(presentation.direction, -180, 180, (value) => { presentation.direction = value; changed(true); }))),
        grid(field(t('background'), colorInput(presentation.background ?? 0xe6eee4, (value) => { presentation.background = value; changed(true); })),
          field(t('speed'), number(presentation.spin, .25, 3, (value) => { presentation.spin = value; changed(); }, .25))),
        wrap(action('auto', () => { presentation.background = null; changed(true); }),
          check(t('ground'), presentation.ground, (value) => { presentation.ground = value; changed(true); })),
      ),
      canRender && !presenting && action('present', done(() => api.present(true)), { class: 'vs-button vs-primary' }),
    ]);
  }

  function tools() {
    const { tool, options, editor, world, canRender } = api.context();
    const choose = (key) => action(key, done(() => api.chooseTool(key)), { pressed: key === tool });
    open('more', [
      section(null, wrap(...['sample', 'brush', 'line', 'fill', 'extrude'].map(choose))),
      section('brush', grid(
        field(t('brushSize'), number(options.brushSize, 1, 7, (value) => { options.brushSize = Math.round(value); api.setPreview(); })),
        field(t('brushAction'), select(options.brushAction, [['build', t('buildBrush')], ['paint', t('paintBrush')]],
          (value) => { options.brushAction = value; api.setPreview(); })),
      )),
      section('shape', grid(
        field(t('shapeType'), select(options.kind, choices(['cube', 'cuboid', 'sphere', 'cylinder', 'pyramid', 'cone']),
          (value) => { options.kind = value; })),
        field(t('height'), number(options.height, 1, Math.min(world.size, 32), (value) => { options.height = Math.round(value); })),
      ), check(t('hollow'), options.hollow, (value) => { options.hollow = value; })),
      section('extrude', grid(
        field(t('depth'), number(options.depth, 1, Math.min(world.size, 32), (value) => { options.depth = Math.round(value); })),
        field(t('extrudeAxis'), select(options.axis, [['face', t('face')], ...axisNames.flatMap((axis, index) =>
          [[index * 2, '−' + axis], [index * 2 + 1, '+' + axis]])], (value) => { options.axis = value; })),
      )),
      section('symmetry', wrap(...axisNames.map((axis, i) => check(axis, editor.symmetry & (1 << i), () => {
        editor.symmetry ^= 1 << i; api.setPreview();
      })))),
      wrap(canRender && action('templates', templates), canRender && action('terrain', terrain),
        action('clear', done(api.clearWorld), { class: 'vs-button vs-danger' })),
    ]);
  }

  function region() {
    const { editor } = api.context();
    const offset = [1, 0, 0];
    let mirror = 0;
    const transform = (kind, settings) => api.runEdit(() => editor.transform(kind, settings));
    open('region', [
      wrap(
        action('copy', done(() => {
          const error = editor.copy();
          toast(t(error || 'copied'));
          api.setPreview();
        })),
        action('paste', done(api.startPaste), { disabled: !editor.clipboard }),
        action('delete', done(() => api.runEdit(() => {
          const removals = editor.selection ? selectVoxels(editor.world, editor.selection).map(([p]) => p) : [];
          editor.selection = null;
          return editor.apply([], removals);
        })), { class: 'vs-button vs-danger' }),
      ),
      section('offset', wrap(...axisNames.map((axis, i) => field(axis, number(offset[i], -editor.world.size, editor.world.size,
        (value) => { offset[i] = Math.round(value); })))),
        wrap(action('move', done(() => transform('move', { offset }))),
          action('duplicate', done(() => transform('duplicate', { offset }))))),
      section(null, wrap(action('rotate', done(() => transform('move', { turns: 1 }))),
        field(t('mirror'), select(mirror, axisNames.map((axis, index) => [index, axis]), (value) => { mirror = Number(value); })),
        action('mirror', done(() => transform('move', { mirror }))))),
    ]);
  }

  function templates() {
    open('templates', grid(...['cabin', 'island', 'tree', 'tower'].map((key) =>
      action(key, done(() => api.showTemplate(key))))));
  }

  function terrain() {
    const { world } = api.context();
    const settings = { seed: 'Alder', width: Math.min(22, world.size - 2), height: 8, roughness: .55, water: 3, vegetation: .2, floating: false };
    open('terrain', [
      field(t('seed'), h('input', { type: 'text', maxlength: 64, value: settings.seed, oninput: (event) => { settings.seed = event.target.value; } })),
      grid(
        field(t('width'), number(settings.width, 4, Math.min(world.size - 2, 40), (value) => { settings.width = Math.round(value); })),
        field(t('height'), number(settings.height, 1, Math.min(20, world.size - 2), (value) => { settings.height = Math.round(value); })),
        field(t('roughness'), number(settings.roughness, 0, 1, (value) => { settings.roughness = value; }, .05)),
        field(t('water'), number(settings.water, 0, Math.min(14, world.size - 2), (value) => { settings.water = Math.round(value); })),
        field(t('vegetation'), number(settings.vegetation, 0, 1, (value) => { settings.vegetation = value; }, .05)),
      ),
      check(t('island'), settings.floating, (value) => { settings.floating = value; }),
      action('preview', done(() => api.showTerrain(settings)), { class: 'vs-button vs-primary' }),
    ]);
  }

  return { gallery, palette, export: exports, view, tools, region };
}
