import { h, host, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { PALETTES, makeTemplate, makeTerrain } from './art.js';
import { basis, defaultCamera, fit, orbit, planeHit, raycast, screenRay, setAngle, zoom } from './camera.js';
import { Editor } from './edit.js';
import { attachInput } from './input.js';
import { add, bounds, hex, inside, inSlice, line, MAX_VOXELS, mirrored, pack, unpack, voxelBounds,
  History, VoxelWorld } from './model.js';
import { APP_ID, cleanName, exportProject, importProject, LIBRARY_KEY, loadRecord, MAX_IMPORT_BYTES,
  newProject, PROJECT_KEYS, saveRecord } from './projects.js';
import { Renderer } from './render.js';
import { button, icon, t } from './ui.js';
import { panels, swatch } from './panels.js';
import { download, supportsShare } from './export.js';

const root = document.querySelector('#app');
root.className = 'vs-app';
document.title = t('app');
document.documentElement.lang = t.locale;

const media = matchMedia('(prefers-color-scheme: dark)');
const primaryTools = ['build', 'erase', 'paint', 'select', 'shape'];
const strokes = ['build', 'erase', 'paint', 'brush'];
const countFormat = new Intl.NumberFormat(host.locale);
const canvas = h('canvas', { tabindex: '0', 'aria-label': t('canvas') });
const title = h('h1', {}, t('app'));
const subtitle = h('p', {}, t('loading'));
const saveStatus = h('span', { class: 'vs-save-status', role: 'status' });
const stageStatus = h('div', { class: 'vs-status', role: 'status' }, h('strong', {}, t('loading')));
const hint = h('div', { class: 'vs-hint' });
const dock = h('div', { class: 'vs-dock', hidden: true });
const swatches = h('div', { class: 'vs-swatches', role: 'group', 'aria-label': t('palette') });
const colorbar = h('div', { class: 'vs-colorbar' });
const projectButton = button(t('projects'), () => ui.gallery(), { class: 'vs-brand', icon: 'projects', id: 'projects', disabled: true });
const undoButton = button(t('undo'), () => undo(false), { class: 'vs-icon', icon: 'undo', id: 'undo', disabled: true });
const redoButton = button(t('redo'), () => undo(true), { class: 'vs-icon', icon: 'redo', id: 'redo', disabled: true });
const viewButton = button(t('view'), () => ui.view(), { class: 'vs-icon', icon: 'view', id: 'view', disabled: true });
const exportButton = button(t('export'), () => ui.export(), { class: 'vs-icon vs-export', icon: 'export', id: 'export', disabled: true });
const viewTag = button(t('iso'), () => ui.view(), { class: 'vs-button vs-view-tag', icon: 'chevron', text: true });
const axisButton = button(t('reset'), () => setView('iso'), { class: 'vs-axis', icon: 'build', id: 'axis' });
const axisSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
axisSvg.setAttribute('viewBox', '0 0 58 58');
axisSvg.setAttribute('aria-hidden', 'true');
const axisMarks = ['X', 'Y', 'Z'].map((name, index) => {
  const ns = axisSvg.namespaceURI;
  const path = document.createElementNS(ns, 'line');
  path.setAttribute('class', 'axis-' + index);
  path.setAttribute('x1', '29');
  path.setAttribute('y1', '30');
  const text = document.createElementNS(ns, 'text');
  text.setAttribute('class', 'axis-' + index);
  text.setAttribute('text-anchor', 'middle');
  text.setAttribute('dominant-baseline', 'central');
  text.textContent = name;
  axisSvg.append(path, text);
  return [path, text];
});
axisButton.replaceChildren(axisSvg);
const zoomButtons = h('div', { class: 'vs-zoom' },
  button(t('fit'), () => focusScene(), { class: 'vs-icon', icon: 'fit', id: 'fit' }),
  button(t('zoomIn'), () => changeZoom(.82), { class: 'vs-icon', icon: 'plus', id: 'zoom-in' }),
  button(t('zoomOut'), () => changeZoom(1.22), { class: 'vs-icon', icon: 'minus', id: 'zoom-out' }));
const stage = h('section', { class: 'vs-stage', 'aria-label': t('canvas') },
  canvas, h('div', { class: 'vs-stage-top' }, viewTag, axisButton), stageStatus,
  h('div', { class: 'vs-stage-bottom' }, hint, zoomButtons));
const toolButtons = Object.fromEntries(primaryTools.map((key) => [key, button(t(key), () => chooseTool(key), {
  class: 'vs-tool', icon: key, text: true, id: key, pressed: key === 'build',
})]));
const moreButton = button(t('more'), () => ui.tools(), { class: 'vs-tool', icon: 'more', text: true, id: 'tools', pressed: false });
const editButton = button(t('edit'), () => chooseMode('edit'), { icon: 'edit', text: true, id: 'edit', pressed: true });
const navigateButton = button(t('navigate'), () => chooseMode('navigate'), { icon: 'navigate', text: true, id: 'navigate', pressed: false });
const quickColor = button(t('color'), () => ui.palette(), { class: 'vs-icon', icon: 'palette', id: 'palette' });
const hideColors = button(t('palette'), () => toggleColors(), { class: 'vs-icon', icon: 'chevron', id: 'collapse-palette' });
const presentationBar = h('div', { class: 'vs-presentation-bar', hidden: true });
const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true });

let store, project, slot, world, history, editor, renderer;
let rendererProblem = '';
let loading = true;
let switching = false;
let savingDirty = false;
let thumbnailDirty = false;
let storageProblem = false;
let saveTimer;
let saveChain = Promise.resolve();
const library = new Map();
let mode = 'edit', tool = 'build', showColors = true;
let stroke = null;
let hoverKey = '';
let hoverCell = null;
let placing = null;
let presenting = false;
let spinning = false;
let presentationYaw = 0;
let presentationAngle = 'iso';
let frame = 0, lastFrame = 0, suspended = document.hidden;
let prevAxis = '';
const options = { brushSize: 1, brushAction: 'build', kind: 'cuboid', height: 4, hollow: false, depth: 3, axis: 'face' };
const renderOptions = () => ({ dark: media.matches });
const formatCount = (n) => t('count', { n: countFormat.format(n) });

root.append(
  h('header', { class: 'vs-header' },
    h('div', { class: 'vs-project' }, projectButton, h('div', { class: 'vs-name' }, title, subtitle)),
    h('div', { class: 'vs-header-actions' }, undoButton, redoButton, viewButton, exportButton)),
  stage,
  h('footer', { class: 'vs-footer' }, h('div', { class: 'vs-footer-inner' }, dock, colorbar,
    h('div', { class: 'vs-mode-row' }, h('div', { class: 'vs-mode', role: 'group', 'aria-label': t('mode') }, editButton, navigateButton), saveStatus),
    h('div', { class: 'vs-toolrow', role: 'group', 'aria-label': t('more') }, Object.values(toolButtons), moreButton))),
  presentationBar, fileInput,
);
colorbar.append(quickColor, swatches, hideColors);
const footer = root.querySelector('.vs-footer');
footer.inert = stage.inert = true;
hideColors.setAttribute('aria-expanded', 'true');

function updateAxis() {
  const key = project.camera.yaw + ':' + project.camera.pitch;
  if (key === prevAxis) return;
  prevAxis = key;
  const { right, up } = basis(project.camera);
  axisMarks.forEach(([path, label], axis) => {
    path.setAttribute('x2', 29 + right[axis] * 15);
    path.setAttribute('y2', 30 - up[axis] * 15);
    label.setAttribute('x', 29 + right[axis] * 22 + (Math.abs(right[axis]) + Math.abs(up[axis]) < .15 ? 7 : 0));
    label.setAttribute('y', 30 - up[axis] * 22);
  });
}

function schedule() {
  if (!frame && !suspended && renderer?.available && project) frame = requestAnimationFrame(renderFrame);
}

function renderFrame(now) {
  frame = 0;
  if (!renderer?.available || suspended) return;
  const { clientWidth: width, clientHeight: height } = canvas;
  if (!width || !height) return;
  const quality = world.voxels.size > 25_000 ? 1.35 : 1.7;
  const scale = Math.min(devicePixelRatio || 1, quality, Math.sqrt(2_100_000 / (width * height)));
  const w = Math.round(width * scale), h = Math.round(height * scale);
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  if (spinning) {
    const elapsed = lastFrame ? Math.min(48, now - lastFrame) : 0;
    presentationYaw = (presentationYaw + elapsed * .00048 * project.presentation.spin) % (Math.PI * 2);
    lastFrame = now;
  }
  const terrainPreview = editor.placement?.replace && !presenting;
  const camera = terrainPreview ? editor.placement.camera
    : presenting && spinning ? { ...project.camera, yaw: presentationYaw } : project.camera;
  const view = terrainPreview ? { ...project.view, slice: null }
    : presenting ? { ...project.view, grid: false } : project.view;
  renderer.draw(camera, view, project.presentation, { ...renderOptions(), capture: presenting, previewOnly: terrainPreview });
  if (!presenting) updateAxis();
  if (spinning) schedule();
}

function rendererStatus(problem) {
  rendererProblem = problem;
  refreshStatus();
  schedule();
}

try { renderer = new Renderer(canvas, rendererStatus); } catch { /* Gallery and project JSON remain usable. */ }
if (!renderer?.available) rendererStatus('noWebGL');
new ResizeObserver(schedule).observe(canvas);
media.addEventListener('change', schedule);

function refreshStatus() {
  const message = rendererProblem || (loading ? 'loading' : null);
  const empty = world && !world.voxels.size && !presenting && !editor?.placement;
  stageStatus.hidden = !message && !empty;
  stageStatus.classList.toggle('is-error', Boolean(rendererProblem));
  if (message) stageStatus.replaceChildren(h('span', {}, t(message)));
  else if (empty) stageStatus.replaceChildren(h('strong', {}, t('empty')), h('span', {}, t('emptyHint')));
}

function refreshSave() {
  saveStatus.textContent = storageProblem ? t('storageError') : savingDirty ? t('saving') : project ? t('saved') : '';
}

function refreshHeader() {
  title.textContent = project.name;
  subtitle.textContent = project.size + '³  ·  ' + formatCount(world.voxels.size);
  undoButton.disabled = !history.past.length;
  redoButton.disabled = !history.future.length;
}

function refreshColors() {
  if (!project) return;
  const palette = project.palette;
  const colors = PALETTES[palette.set] || (palette.set === 'custom' ? palette.custom
    : palette.set === 'favorites' ? palette.favorites : palette.set === 'recent' ? palette.recent : PALETTES.nature);
  const offset = swatches.scrollLeft;
  const visible = colors.includes(palette.active) ? colors : [palette.active, ...colors];
  swatches.replaceChildren(...visible.map((color) => swatch(color, palette.active, () => useColor(color))));
  swatches.scrollLeft = offset;
  quickColor.replaceChildren(h('span', { class: 'vs-color-dot', style: 'background:' + hex(palette.active) }, icon('palette')));
  quickColor.style.color = readableColor(palette.active);
}

function readableColor(color) {
  return ((color >> 16) * 299 + (color >> 8 & 255) * 587 + (color & 255) * 114) / 1000 > 128 ? '#172e24' : '#fff';
}

function toggleColors() {
  showColors = !showColors;
  swatches.hidden = !showColors;
  colorbar.classList.toggle('is-collapsed', !showColors);
  hideColors.setAttribute('aria-expanded', String(showColors));
}

function useColor(color, recent = true) {
  const palette = project.palette;
  palette.active = color;
  if (recent) palette.recent = [color, ...palette.recent.filter((entry) => entry !== color)].slice(0, 12);
  refreshColors();
  refreshPreview(true);
  markDirty();
}

function refreshMode() {
  stage.classList.toggle('is-navigating', mode === 'navigate' || presenting);
  editButton.setAttribute('aria-pressed', String(mode === 'edit'));
  navigateButton.setAttribute('aria-pressed', String(mode === 'navigate'));
  for (const [key, node] of Object.entries(toolButtons)) node.setAttribute('aria-pressed', String(tool === key));
  moreButton.setAttribute('aria-pressed', String(!primaryTools.includes(tool)));
  moreButton.replaceChildren(icon('more'), t(primaryTools.includes(tool) ? 'more' : tool));
  viewTag.replaceChildren(t(project.camera.angle), icon('chevron'));
  axisButton.hidden = !project.view.axes;
  refreshDock();
}

function refreshDock() {
  const nodes = [];
  const act = (key, fn, primary = false) => button(t(key), fn, { class: primary ? 'vs-button vs-primary' : 'vs-button', id: key });
  let message = '';
  if (editor.placement) {
    message = t('previewHint', { n: countFormat.format(editor.placement.cells.length) });
    if (placing?.source && !editor.placement.replace) nodes.push(act('rotatePreview', rotatePlacement));
    nodes.push(act('cancel', cancelPlacement), act(editor.placement.replace ? 'replace' : 'place', applyPlacement, true));
  } else if (placing) {
    message = t('placeHint');
    nodes.push(act('cancel', cancelPlacement));
  } else if (tool === 'select' && mode === 'edit') {
    message = t(editor.anchor ? 'selectSecond' : editor.selection ? 'selectionReady' : 'selectFirst');
    if (editor.anchor) nodes.push(act('setCorner', () => selectPoint(editor.anchor)));
    if (editor.selection) nodes.push(act('region', () => ui.region(), true));
    if (editor.clipboard) nodes.push(act('paste', startPaste));
  } else if (['shape', 'line', 'brush', 'extrude', 'fill'].includes(tool) && mode === 'edit') {
    if (tool === 'shape' || tool === 'line') message = t(editor.anchor ? 'shapeSecond' : 'shapeFirst');
    if (['shape', 'brush', 'extrude', 'fill'].includes(tool)) nodes.push(act(tool, () => ui.tools()));
    if (editor.anchor) nodes.push(act('cancel', cancelPlacement));
  }
  dock.hidden = !message && !nodes.length;
  dock.replaceChildren(message ? h('span', {}, message) : null, ...nodes);
  hint.textContent = mode === 'navigate' ? t('navigateHint') : t('editHint', { tool: t(tool).toLocaleLowerCase(host.locale) });
}

function chooseMode(next) {
  if (!project || presenting) return;
  cancelInput();
  mode = next;
  hoverCell = null;
  refreshMode();
  refreshPreview(true);
}

function chooseTool(next) {
  if (!project) return;
  cancelInput();
  tool = next;
  mode = 'edit';
  cancelPlacement();
  refreshMode();
}

function commit() {
  if (history.commit()) {
    markDirty(true);
    refreshHeader();
  }
  refreshStatus();
  refreshPreview(true);
  schedule();
}

function undo(redo) {
  if (!history) return;
  cancelInput();
  if (redo ? history.redo() : history.undo()) {
    cancelPlacement();
    editor.selection = null;
    markDirty(true);
    refreshHeader();
    refreshMode();
    refreshStatus();
    refreshPreview(true);
    schedule();
  }
}

function refreshPreview(force = false) {
  if (!renderer || !editor) return;
  const boxes = [];
  let cells = editor.placement?.cells;
  if (!presenting) {
    if (editor.selection && ['select', 'fill', 'extrude'].includes(tool)) boxes.push([editor.selection, 0x2fb281]);
    if (editor.anchor && ['select', 'shape', 'line'].includes(tool)) boxes.push([bounds(editor.anchor, hoverCell?.point ?? editor.anchor), 0x29a67e]);
    if (!cells && hoverCell && mode === 'edit') {
      const { point, axis } = hoverCell;
      const points = tool === 'brush' ? editor.brush(point, axis, options.brushSize) : [point];
      const color = tool === 'erase' ? 0xe98067 : tool === 'paint' ? project.palette.active : 0x24946e;
      const seen = new Set();
      for (const p of points) for (const q of mirrored(p, editor.symmetry, world.size)) {
        if (!inside(q, world.size) || !inSlice(q, project.view.slice) || seen.has(pack(q))) continue;
        seen.add(pack(q));
        if (tool === 'build' || (tool === 'brush' && options.brushAction === 'build')) {
          if (world.get(q) === undefined) {
            cells ||= [];
            cells.push([q, project.palette.active]);
          }
        } else if (boxes.length < 60) boxes.push([bounds(q, q), color]);
      }
      if (points.length === 1) boxes.push([bounds(point, point), color]);
    }
  }
  const key = !force && !editor.placement ? JSON.stringify([hoverCell, editor.anchor, editor.selection, tool]) : '';
  if (key && hoverKey === key) return;
  hoverKey = key;
  renderer.setPreview(presenting ? null : { cells, boxes });
  schedule();
}

function getRay(p) {
  return screenRay(project.camera, p.x, p.y, p.width, p.height);
}

function targetAt(p, lock) {
  if (!p) return null;
  const { slice, plane } = project.view;
  const ray = getRay(p);
  const hit = raycast(world, ray, slice);
  const axis = slice?.axis ?? 1;
  const level = slice?.level ?? plane;
  const ground = planeHit(ray, lock?.axis ?? axis, lock?.level ?? level, world.size);
  const build = ['build', 'shape', 'line'].includes(tool) || (tool === 'brush' && options.brushAction === 'build');
  if (lock) return ground ? { point: ground.cell, axis: lock.axis, hit } : null;
  const face = hit && add(hit.cell, hit.normal);
  if (placing && !placing.source) return null;
  if (hit && (!ground || hit.distance <= ground.distance || !build || placing)) {
    const faceAxis = hit.normal.findIndex((v) => v);
    const point = placing || build ? (slice && face[slice.axis] !== slice.level ? (ground?.cell ?? hit.cell) : face) : hit.cell;
    return inside(point, world.size) ? { point, axis: slice?.axis ?? faceAxis, hit } : null;
  }
  if (ground && (build || placing || tool === 'select' || tool === 'fill')) return { point: ground.cell, axis, hit: null };
  return null;
}

function hover(p) {
  hoverCell = p && mode === 'edit' && !presenting ? targetAt(p, stroke?.lock) : null;
  refreshPreview();
}

function sample(p) {
  if (!project) return;
  const hit = raycast(world, getRay(p), project.view.slice);
  if (hit) useColor(hit.color);
}

function applyStamp(previous, next, axis) {
  const kind = tool === 'brush' ? options.brushAction : tool;
  const points = [];
  for (const p of line(previous || next, next)) {
    if (tool === 'brush') points.push(...editor.brush(p, axis, options.brushSize));
    else points.push(p);
  }
  if (kind === 'build' && world.voxels.size >= MAX_VOXELS && !stroke) toast(t('worldLimit'));
  editor.stamp(points, project.palette.active, kind, project.view.slice);
  schedule();
}

function startStroke(p) {
  const target = targetAt(p);
  const building = tool === 'build' || (tool === 'brush' && options.brushAction === 'build');
  stroke = { last: null, lock: building && target ? { axis: target.axis, level: target.point[target.axis] } : null };
  history.begin();
  moveStroke(p);
}

function moveStroke(p) {
  if (!stroke) return;
  const target = targetAt(p, stroke.lock);
  if (!target) {
    stroke.last = null;
    hover(null);
    return;
  }
  if (stroke.last && stroke.last.every((value, axis) => value === target.point[axis])) return;
  if (!stroke.lock && (tool === 'build' || (tool === 'brush' && options.brushAction === 'build'))) {
    stroke.lock = { axis: target.axis, level: target.point[target.axis] };
  }
  applyStamp(stroke.last, target.point, target.axis);
  stroke.last = target.point;
  hover(p);
}

function endStroke(cancelled) {
  stroke = null;
  if (cancelled) history.cancel();
  else commit();
  schedule();
}

function selectPoint(point) {
  if (!editor.anchor) {
    editor.anchor = point;
    editor.selection = null;
  } else {
    editor.selection = bounds(editor.anchor, point);
    editor.anchor = null;
  }
  refreshDock();
  refreshPreview(true);
}

function tap(p) {
  if (!project || presenting || mode !== 'edit' || p.navigation) return;
  const target = targetAt(p);
  if (!target) { hover(null); return; }
  const { point, axis, hit } = target;
  if (placing) {
    preparePlacement(placing.source, point, placing.turns);
    return;
  }
  if (editor.placement) return;
  if (strokes.includes(tool)) {
    applyStamp(null, point, axis);
    commit();
  } else if (tool === 'sample') {
    if (hit) useColor(hit.color);
  } else if (tool === 'select') selectPoint(point);
  else if (tool === 'shape' || tool === 'line') {
    if (!editor.anchor) editor.anchor = point;
    else {
      const error = editor.shape(tool === 'line' ? 'line' : options.kind, editor.anchor, point,
        options.height, options.hollow, project.palette.active, project.view.slice);
      if (error) toast(t(error));
    }
    refreshDock();
  } else if (tool === 'fill') runEdit(() => editor.fill(point, project.palette.active, project.view.slice));
  else if (tool === 'extrude' && hit) runEdit(() => editor.extrude(hit, options.depth, options.axis, project.view.slice));
  hover(null);
  refreshPreview(true);
}

function runEdit(action) {
  cancelInput();
  const error = action();
  if (error) { toast(t(error)); return false; }
  commit();
  refreshDock();
  return true;
}

function cancelPlacement() {
  if (!editor) return;
  editor.placement = editor.anchor = placing = hoverCell = null;
  refreshDock();
  refreshStatus();
  refreshPreview(true);
}

function preparePlacement(source, point, turns) {
  const error = editor.placeAt(source, point, turns);
  if (error) { toast(t(error)); return; }
  placing = { source, turns, point };
  refreshDock();
  refreshStatus();
  refreshPreview(true);
}

function startPaste() {
  if (!editor.clipboard) return;
  cancelPlacement();
  mode = 'edit';
  placing = { source: editor.clipboard, turns: 0 };
  refreshMode();
}

function rotatePlacement() {
  if (placing?.point) preparePlacement(placing.source, placing.point, (placing.turns + 1) % 4);
}

function applyPlacement() {
  const current = editor.placement;
  if (!current) return;
  const removed = current.replace ? Array.from(world.voxels.keys(), unpack) : [];
  if (runEdit(() => editor.apply(current.cells, removed))) {
    cancelPlacement();
    if (current.replace) {
      project.view.slice = null;
      focusScene();
    }
  }
}

function showTemplate(kind) {
  cancelInput();
  cancelPlacement();
  mode = 'edit';
  project.view.slice = null;
  const layout = new Map(makeTemplate(kind, world.size));
  const min = voxelBounds(layout);
  if (min) {
    const source = { box: min, cells: Array.from(layout, ([key, color]) => [unpack(key), color]) };
    preparePlacement(source, min.min, 0);
  }
  refreshMode();
}

function showTerrain(settings) {
  cancelInput();
  cancelPlacement();
  mode = 'edit';
  const scene = makeTerrain(world.size, settings);
  const camera = { ...project.camera };
  fit(camera, voxelBounds(new Map(scene)), aspect(), world.size);
  editor.placement = { replace: true, camera, cells: scene.map(([key, color]) => [unpack(key), color]) };
  refreshMode();
  refreshStatus();
  refreshPreview(true);
}

function aspect() {
  return Math.max(.2, (canvas.clientWidth || innerWidth) / (canvas.clientHeight || innerHeight));
}

function focusScene() {
  if (!project) return;
  const box = !presenting && editor.selection ? editor.selection : voxelBounds(world.voxels);
  fit(project.camera, box, aspect(), world.size);
  cameraChanged();
  markDirty();
}

function focusPoint(p) {
  const target = raycast(world, getRay(p), project.view.slice)?.cell || targetAt(p)?.point;
  if (!target) { focusScene(); return; }
  project.camera.target = target.map((v) => v + .5);
  cameraChanged();
  markDirty();
}

function setView(angle) {
  if (!project) return;
  setAngle(project.camera, angle);
  if (presenting && spinning) presentationYaw = project.camera.yaw;
  focusScene();
}

function cameraChanged() {
  hoverCell = null;
  refreshPreview();
  schedule();
  if (project.camera.angle !== viewTag.dataset.angle) {
    viewTag.dataset.angle = project.camera.angle;
    viewTag.replaceChildren(t(project.camera.angle), icon('chevron'));
  }
}

function changeZoom(factor) {
  if (!project) return;
  zoom(project.camera, factor, world.size);
  cameraChanged();
  markDirty();
}

function refreshPresentation() {
  root.classList.toggle('is-presenting', presenting);
  presentationBar.hidden = !presenting;
  presentationBar.replaceChildren(
    button(t('exitPresent'), () => present(false), { class: 'vs-icon', icon: 'close', id: 'exit-present' }),
    h('div', { class: 'vs-inline' },
      button(t('spin'), toggleSpin, { class: 'vs-icon', icon: 'spin', id: 'spin', pressed: spinning }),
      button(t('view'), () => ui.view(), { class: 'vs-icon', icon: 'view', id: 'present-view' }),
      button(t('export'), () => ui.export(), { class: 'vs-icon', icon: 'export', id: 'present-export' })));
  refreshMode();
  refreshStatus();
  refreshPreview(true);
}

function present(state) {
  cancelInput();
  presenting = state;
  spinning = false;
  lastFrame = 0;
  if (!state) presentationAngle = project.camera.angle;
  refreshPresentation();
  if (state) requestAnimationFrame(() => { if (presenting) focusScene(); });
}

function toggleSpin() {
  spinning = !spinning;
  lastFrame = 0;
  if (spinning) { presentationYaw = project.camera.yaw; presentationAngle = project.camera.angle; }
  else if (presentationAngle !== 'top') {
    project.camera.yaw = presentationYaw;
    project.camera.angle = 'free';
    markDirty();
  }
  refreshPresentation();
  schedule();
}

function captureLook({ thumb = false, transparent = false } = {}) {
  const width = thumb ? 240 : Math.max(1, Math.round(1600 * Math.min(1, aspect())));
  const height = thumb ? 155 : Math.max(1, Math.round(1600 * Math.min(1, 1 / aspect())));
  const camera = thumb ? defaultCamera(world.size) : { ...project.camera };
  const view = { ...project.view, grid: false };
  if (thumb) {
    view.slice = null;
    view.plane = 0;
    fit(camera, voxelBounds(world.voxels), width / height, world.size);
  } else if (presenting && spinning) camera.yaw = presentationYaw;
  const image = renderer.capture(camera, view, project.presentation, width, height, { ...renderOptions(), transparent });
  schedule();
  return image;
}

async function exportFile(kind) {
  try {
    const name = project.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'voxel-studio';
    if (kind === 'json') {
      const blob = new Blob([exportProject(project, world)], { type: 'application/json' });
      await download(blob, name + '.json');
    } else {
      const image = captureLook({ transparent: kind === 'transparent' });
      const blob = await new Promise((resolve) => image.toBlob(resolve, 'image/png'));
      if (!blob) throw new Error('PNG encoding failed');
      await download(blob, name + '.png', kind === 'share');
    }
  } catch { toast(t('exportError')); }
}

function markDirty(geometry = false) {
  if (!project || loading) return;
  project.modified = Date.now();
  savingDirty = true;
  thumbnailDirty ||= geometry;
  refreshSave();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flushSave, 650);
}

function flushSave() {
  clearTimeout(saveTimer);
  if (!savingDirty || !project || !store || !slot) return saveChain;
  savingDirty = false;
  if (thumbnailDirty && renderer?.available && !suspended) {
    try { project.thumbnail = world.voxels.size ? captureLook({ thumb: true }).toDataURL('image/webp', .8) : ''; }
    catch { /* A thumbnail can be generated at the next save. */ }
  }
  thumbnailDirty = false;
  const key = slot;
  const record = saveRecord(project, world);
  saveChain = saveChain.then(async () => {
    await store.set(key, record);
    await store.set(LIBRARY_KEY, key);
    library.set(key, summary(record, record.voxels.length / 2));
    storageProblem = Boolean(store.volatile);
    refreshSave();
  }).catch(() => {
    storageProblem = true;
    if (slot === key) savingDirty = true;
    refreshSave();
  });
  return saveChain;
}

function summary(record, count) {
  return { name: record.name, size: record.size, modified: record.modified, created: record.created, thumbnail: record.thumbnail, count };
}

function activate(next, key, autoFit = false) {
  cancelInput();
  presenting = spinning = false;
  project = { ...next };
  slot = key;
  world = new VoxelWorld(next.size, next.voxels);
  delete project.voxels;
  history = new History(world);
  editor = new Editor(world, history);
  renderer?.setWorld(world);
  mode = 'edit';
  tool = 'build';
  hoverCell = placing = null;
  prevAxis = '';
  if (autoFit) fit(project.camera, voxelBounds(world.voxels), aspect() * 1.03, world.size);
  loading = false;
  footer.inert = stage.inert = false;
  [projectButton, viewButton, exportButton].forEach((node) => { node.disabled = false; });
  refreshPresentation();
  refreshHeader();
  refreshColors();
  refreshSave();
  schedule();
}

async function switchProject(key) {
  if (!store || switching || key === slot) return;
  switching = true;
  try {
    await flushSave();
    if (savingDirty) throw new Error('Pending save failed');
    const next = loadRecord(await store.get(key));
    if (!next) return;
    activate(next, key);
    await store.set(LIBRARY_KEY, key);
  } catch { toast(t('storageError')); }
  finally { switching = false; }
}

async function addProject(next, preserveTimestamp = false) {
  if (switching) return false;
  switching = true;
  try {
    await flushSave();
    if (savingDirty && store) throw new Error('Pending save failed');
    const key = PROJECT_KEYS.find((item) => !library.has(item));
    if (!key) { toast(t('fullGallery')); return false; }
    activate(next, key, !preserveTimestamp);
    savingDirty = thumbnailDirty = true;
    await flushSave();
    return true;
  } catch { toast(t('storageError')); return false; }
  finally { switching = false; }
}

async function duplicateProject(key) {
  await flushSave();
  const source = loadRecord(await store?.get(key));
  if (source) {
    const now = Date.now();
    const name = cleanName(t('duplicateName', { name: source.name }), t('untitled'));
    await addProject({ ...source, name, created: now, modified: now }, true);
  }
}

async function renameProject(key, name) {
  if (key === slot) { project.name = name; refreshHeader(); markDirty(); await flushSave(); return; }
  const source = await store?.get(key);
  if (!source) return;
  const record = { ...source, name, modified: Date.now() };
  await store.set(key, record);
  library.set(key, summary(record, record.voxels.length / 2));
}

async function deleteProject(key) {
  if (!store || switching) return;
  await flushSave();
  if (key !== slot && savingDirty) throw new Error('Pending save failed');
  await store.delete(key);
  library.delete(key);
  if (key !== slot) return;
  savingDirty = false;
  const nextKey = galleryEntries()[0]?.[0];
  if (nextKey) await switchProject(nextKey);
  else await addProject(newProject(t('untitled'), 32));
}

function galleryEntries() {
  return [...library.entries()].sort(([, a], [, b]) => b.modified - a.modified);
}

fileInput.addEventListener('change', async () => {
  const file = fileInput.files[0];
  fileInput.value = '';
  if (!file) return;
  try {
    if (file.size > MAX_IMPORT_BYTES) throw new Error('File too large');
    const imported = importProject(await file.text(), t('untitled'));
    await addProject(imported, true);
  } catch { toast(t('importError')); }
});

function replaceColor(from, to) {
  runEdit(() => {
    for (const [key, color] of world.voxels) if (color === from) history.write(unpack(key), to);
    return '';
  });
  useColor(to);
}

function clearWorld() {
  if (!confirm(t('clearProject'))) return;
  runEdit(() => editor.apply([], Array.from(world.voxels.keys(), unpack)));
  cancelPlacement();
}

const cancelInput = attachInput(canvas, {
  available: () => Boolean(project && renderer?.available && !switching),
  editing: () => mode === 'edit' && !presenting,
  canStroke: () => strokes.includes(tool) && !placing && !editor.placement,
  canDoubleTap: () => !placing && !['select', 'shape', 'line'].includes(tool),
  view: () => ({ camera: project.camera, size: world.size }),
  hover, tap, focus: focusPoint, sample, startStroke, moveStroke, endStroke, cameraChanged,
  saveCamera: () => markDirty(),
});

const ui = panels({
  context: () => ({ project, slot, world, editor, options, mode, tool, presenting, storageProblem, canRender: renderer?.available }),
  galleryEntries, addProject: (name, size) => addProject(newProject(name, size)), duplicateProject, renameProject, deleteProject, switchProject,
  openImport: () => fileInput.click(), exportFile, supportsShare, useColor, replaceColor, setView, focusScene,
  present, chooseTool, clearWorld, markDirty,
  setPreview: () => { refreshMode(); refreshPreview(true); schedule(); },
  save: flushSave, startPaste, runEdit, showTemplate, showTerrain,
});

function suspend(value) {
  if (suspended === value) return;
  suspended = value;
  if (value) {
    cancelInput();
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    lastFrame = 0;
    flushSave();
  } else schedule();
}
document.addEventListener('visibilitychange', () => suspend(document.hidden));
window.addEventListener('pagehide', () => { suspend(true); flushSave(); });
window.addEventListener('pageshow', () => suspend(document.hidden));
window.SnapnoteMiniApp?.on?.('pause', () => suspend(true));
window.SnapnoteMiniApp?.on?.('resume', () => suspend(document.hidden));

document.addEventListener('keydown', (event) => {
  if (!project || document.querySelector('dialog[open]') || event.target.matches?.('input, select, textarea')) return;
  const key = event.key.toLowerCase();
  if ((event.metaKey || event.ctrlKey) && ['z', 'y', 's'].includes(key)) {
    event.preventDefault();
    if (key === 's') flushSave();
    else undo(key === 'y' || event.shiftKey);
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  const shortcut = { b: 'build', e: 'erase', p: 'paint', i: 'sample', s: 'select', l: 'line' }[key];
  if (shortcut) chooseTool(shortcut);
  else if (key === 'n') chooseMode(mode === 'navigate' ? 'edit' : 'navigate');
  else if (key === 'f') focusScene();
  else if (key === 'escape') {
    if (presenting) present(false);
    else cancelPlacement();
  } else if (canvas === event.target && key.startsWith('arrow')) {
    event.preventDefault();
    orbit(project.camera, key === 'arrowleft' ? 23 : key === 'arrowright' ? -23 : 0, key === 'arrowup' ? -23 : key === 'arrowdown' ? 23 : 0);
    cameraChanged();
    markDirty();
  } else if (canvas === event.target && (key === 'enter' || key === ' ')) {
    event.preventDefault();
    if (editor.placement) applyPlacement();
    else tap({ x: canvas.clientWidth / 2, y: canvas.clientHeight / 2, width: canvas.clientWidth, height: canvas.clientHeight });
  }
});

async function initialize() {
  try {
    store = await openStore({ appId: APP_ID, keys: [LIBRARY_KEY, ...PROJECT_KEYS] });
    storageProblem = Boolean(store.volatile);
    const keys = (await store.keys()).filter((key) => PROJECT_KEYS.includes(key));
    for (const key of keys) {
      const record = await store.get(key);
      if (record?.voxels instanceof Uint32Array) library.set(key, summary(record, record.voxels.length / 2));
    }
    const active = await store.get(LIBRARY_KEY);
    const key = library.has(active) ? active : galleryEntries()[0]?.[0];
    if (key) {
      const existing = loadRecord(await store.get(key));
      if (existing) { activate(existing, key); return; }
      library.delete(key);
    }
  } catch { storageProblem = true; }
  const initial = newProject(t('starter'), 32, makeTemplate('cabin', 32));
  await addProject(initial);
}

requestAnimationFrame(() => {
  host.ready();
  initialize();
});
