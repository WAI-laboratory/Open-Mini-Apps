/**
 * Pocket Pinball — application shell.
 *
 * The rules live in game.js, the solver in physics.js, the table construction
 * in table.js and the drawing in render.js. This file owns the document: home,
 * game HUD, pause and result overlays, dialogs, input wiring, audio, the fixed
 * timestep loop and persistence. No framework, no network.
 */

import { createI18n, h, host } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  ACHIEVEMENTS,
  achievementProgress,
  emptyProfile,
  formatAchievementProgress,
  getHighScore,
  isTableUnlocked,
  lockedTableInfo,
  normalizeProfile,
  PROFILE_KEY,
  recordGame,
  sanitizeSettings,
  SETTINGS_KEY,
  STORE_KEYS,
} from './profile.js';
import { MODES, TABLES, TABLE_ORDER, localized, tableById, tableList } from './tables.js';
import { buildTable } from './table.js';
import { COMBO_WINDOW, PinballGame } from './game.js';
import { PHYSICS_STEP } from './physics.js';
import { PinballRenderer } from './render.js';
import { createInputController } from './input.js';
import { AudioEngine, Haptics } from './audio.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const root = document.getElementById('app');
const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
const store = await openStore({ schema: 1, keys: STORE_KEYS });

let profile = emptyProfile();
let settings = sanitizeSettings();
try {
  profile = normalizeProfile(await store.get(PROFILE_KEY));
  settings = sanitizeSettings(await store.get(SETTINGS_KEY));
} catch {
  // A private-mode or quota failure leaves a fresh profile in memory.
}

const audio = new AudioEngine(settings);
const haptics = new Haptics(settings.haptics);
audio.setTheme(tableById(profile.lastPlayed?.tableId || 'neon-arcade').audio);

const numberFormatter = new Intl.NumberFormat(String(t.locale).startsWith('ko') ? 'ko-KR' : 'en-US');

const app = {
  screen: 'home',
  tableId: 'neon-arcade',
  mode: 'classic',
  game: null,
  renderer: null,
  input: null,
  raf: 0,
  previewRaf: 0,
  preview: null,
  paused: false,
  autoPaused: false,
  frozen: false,
  charge: 0,
  acc: 0,
  lastFrame: 0,
  hudClock: 0,
  displayScore: 0,
  sessionHigh: 0,
  resultRecorded: false,
  resultTimer: 0,
  resultShowing: false,
  record: null,
  calloutQueue: [],
  calloutTimeout: 0,
  calloutShowing: false,
  dialog: null,
  toastTimer: 0,
  fps: 0,
  frameCount: 0,
  fpsStart: 0,
  lastMultiplier: 1,
  startedAt: 0,
  resizeFn: null,
  visualViewportFn: null,
  resizeObserver: null,
  keyHandler: null,
  hostReady: false,
};

const initialTable = tableById(profile.lastPlayed?.tableId || 'neon-arcade');
app.tableId = isTableUnlocked(profile, initialTable.id) ? initialTable.id : 'neon-arcade';
app.mode = MODES.includes(profile.lastPlayed?.mode) ? profile.lastPlayed.mode : 'classic';
app.sessionHigh = getHighScore(profile, app.tableId, app.mode);

// MARK: - Small utilities

function fmt(value) {
  return numberFormatter.format(Math.round(value || 0));
}

function clock(seconds) {
  const value = Math.max(0, Math.round(Number(seconds) || 0));
  const m = Math.floor(value / 60);
  const s = value % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function pct(value, total) {
  if (!total) return 0;
  return Math.max(0, Math.min(1, value / total));
}

function withAlpha(hex, alpha) {
  const safe = String(hex || '#ffffff').replace('#', '');
  const full = safe.length === 3 ? safe.split('').map((c) => c + c).join('') : safe;
  const number = parseInt(full, 16);
  if (!Number.isFinite(number)) return hex;
  return `rgba(${(number >> 16) & 255},${(number >> 8) & 255},${number & 255},${alpha})`;
}

function applyTheme(element, table) {
  if (!element || !table) return;
  const theme = table.theme;
  element.dataset.table = table.id;
  element.style.setProperty('--pp-a', theme.primary);
  element.style.setProperty('--pp-b', theme.secondary);
  element.style.setProperty('--pp-c', theme.accent);
  element.style.setProperty('--pp-bg', theme.bg);
  element.style.setProperty('--pp-bg2', theme.bg2);
  element.style.setProperty('--pp-ink', theme.ink);
  element.style.setProperty('--pp-a-soft', withAlpha(theme.primary, 0.22));
  element.style.setProperty('--pp-b-soft', withAlpha(theme.secondary, 0.2));
  element.style.setProperty('--pp-c-soft', withAlpha(theme.accent, 0.2));
  element.style.setProperty('--pp-a-line', withAlpha(theme.primary, 0.45));
  element.style.setProperty('--pp-b-line', withAlpha(theme.secondary, 0.45));
}

function modeLabel(mode) {
  return t(mode === 'time' ? 'modeTime' : mode === 'survival' ? 'modeSurvival' : mode === 'zen' ? 'modeZen' : 'modeClassic');
}

function modeDescription(mode) {
  return t(mode === 'time' ? 'modeTimeDesc' : mode === 'survival' ? 'modeSurvivalDesc' : mode === 'zen' ? 'modeZenDesc' : 'modeClassicDesc');
}

function tableName(table = tableById(app.tableId)) {
  return localized(table.name, t.locale);
}

function earnedAchievements() {
  return ACHIEVEMENTS.filter((item) => profile.achievements[item.id]).length;
}

function preference(key, value) {
  settings = { ...settings, [key]: value };
  audio.setMusicEnabled(settings.music);
  audio.setSfxEnabled(settings.sfx);
  haptics.setEnabled(settings.haptics);
  store.set(SETTINGS_KEY, settings).catch(() => {});
}

function saveProfile() {
  store.set(PROFILE_KEY, profile).catch(() => {});
}

function tap() {
  audio.play('ui');
}

function toast(message) {
  let node = document.querySelector('.pp-toast');
  if (!node) {
    node = h('div', { class: 'pp-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(node);
  }
  node.textContent = message;
  node.classList.add('is-on');
  clearTimeout(app.toastTimer);
  app.toastTimer = window.setTimeout(() => node.classList.remove('is-on'), 2200);
}

// MARK: - Icons

const ICON_PATHS = {
  pause: [
    ['rect', { x: 7, y: 5, width: 3.6, height: 14, rx: 1.4, fill: 'currentColor', stroke: 'none' }],
    ['rect', { x: 13.4, y: 5, width: 3.6, height: 14, rx: 1.4, fill: 'currentColor', stroke: 'none' }],
  ],
  play: [['path', { d: 'M8 5.4 19 12 8 18.6Z', fill: 'currentColor', stroke: 'none' }]],
  right: [['path', { d: 'M5 12h13M13 6l6 6-6 6' }]],
  left: [['path', { d: 'M19 12H6M11 6l-6 6 6 6' }]],
  close: [['path', { d: 'M6 6l12 12M18 6 6 18' }]],
  trophy: [
    ['path', { d: 'M8 4h8v4.5a4 4 0 0 1-8 0Z' }],
    ['path', { d: 'M8 5H5v2.5a3 3 0 0 0 3 3M16 5h3v2.5a3 3 0 0 1-3 3M12 12.5V17M8.5 20h7' }],
  ],
  gear: [
    ['circle', { cx: 12, cy: 12, r: 3.1 }],
    ['path', { d: 'M12 3.5v2M12 18.5v2M3.5 12h2M18.5 12h2M6 6l1.4 1.4M16.6 16.6 18 18M18 6l-1.4 1.4M7.4 16.6 6 18' }],
  ],
  sliders: [
    ['path', { d: 'M4 7h16M4 17h16' }],
    ['circle', { cx: 9, cy: 7, r: 2.1, fill: '#0b0f18' }],
    ['circle', { cx: 15, cy: 17, r: 2.1, fill: '#0b0f18' }],
  ],
  lock: [
    ['rect', { x: 5.5, y: 10, width: 13, height: 10, rx: 2.2 }],
    ['path', { d: 'M8.5 10V7.5a3.5 3.5 0 0 1 7 0V10' }],
  ],
  help: [
    ['circle', { cx: 12, cy: 12, r: 8.2 }],
    ['path', { d: 'M9.6 9.4a2.5 2.5 0 1 1 3.6 2.3c-.8.4-1.2 1-1.2 1.9' }],
    ['circle', { cx: 12, cy: 16.8, r: 0.7, fill: 'currentColor', stroke: 'none' }],
  ],
  check: [['path', { d: 'M5 12.5 9.5 17 19 7' }]],
  home: [['path', { d: 'M4 11 12 4l8 7M6.5 9.5V20h11V9.5' }]],
  restart: [
    ['path', { d: 'M5 8.5A8 8 0 1 1 4 14' }],
    ['path', { d: 'M5 4v5h5' }],
  ],
  music: [
    ['path', { d: 'M9 18V6l9-2v12' }],
    ['circle', { cx: 6.8, cy: 18, r: 2.2 }],
    ['circle', { cx: 15.8, cy: 16, r: 2.2 }],
  ],
  sound: [
    ['path', { d: 'M4 10h3l4-3.5v11L7 14H4Z' }],
    ['path', { d: 'M15 9a4.3 4.3 0 0 1 0 6M17.5 6.5a7.6 7.6 0 0 1 0 11' }],
  ],
  haptics: [
    ['rect', { x: 7, y: 3.5, width: 10, height: 17, rx: 2.4 }],
    ['path', { d: 'M10 17.5h4M2.5 9v6M21.5 9v6' }],
  ],
  gamepad: [
    ['path', { d: 'M7.5 8h9a5.5 5.5 0 0 1 5.2 7.3l-.7 2a2.4 2.4 0 0 1-4.1.9L15 16H9l-1.9 2.2a2.4 2.4 0 0 1-4.1-.9l-.7-2A5.5 5.5 0 0 1 7.5 8Z' }],
    ['path', { d: 'M8 11v3M6.5 12.5h3M15.5 12h.1M17.5 13.5h.1' }],
  ],
  clock: [
    ['circle', { cx: 12, cy: 12, r: 8.2 }],
    ['path', { d: 'M12 7.5V12l3 2' }],
  ],
  heart: [['path', { d: 'M12 19s-7-4.4-7-9a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 4.6-7 9-7 9Z' }]],
  leaf: [['path', { d: 'M5 19c0-8 5-13 14-14 0 9-5 14-14 14ZM5 19c3-4 6-6 10-8' }]],
  star: [['path', { d: 'm12 4 2.3 4.7 5.2.7-3.8 3.7.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 9.4l5.2-.7Z' }]],
  spark: [
    ['path', { d: 'M12 3v5M12 16v5M3 12h5M16 12h5' }],
    ['path', { d: 'm6 6 3 3M15 15l3 3M18 6l-3 3M9 15l-3 3' }],
  ],
  info: [
    ['circle', { cx: 12, cy: 12, r: 8.2 }],
    ['path', { d: 'M12 10.5V17' }],
    ['circle', { cx: 12, cy: 7.7, r: 0.7, fill: 'currentColor', stroke: 'none' }],
  ],
};

function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of ICON_PATHS[name] || []) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
  }
  return svg;
}

function iconButton(name, label, onClick, extra = '') {
  return h('button', { type: 'button', class: `pp-icon-button ${extra}`.trim(), 'aria-label': label, onclick: onClick }, icon(name, 19));
}

function modeIcon(mode) {
  return mode === 'time' ? 'clock' : mode === 'survival' ? 'heart' : mode === 'zen' ? 'leaf' : 'spark';
}

// MARK: - Home

function teardownPreview() {
  if (app.previewRaf) cancelAnimationFrame(app.previewRaf);
  app.previewRaf = 0;
  if (app.preview && app.preview.resizeObserver) app.preview.resizeObserver.disconnect();
  if (app.preview && app.preview.resize) window.removeEventListener('resize', app.preview.resize);
  app.preview = null;
}

function teardownGame() {
  if (app.raf) cancelAnimationFrame(app.raf);
  app.raf = 0;
  if (app.input) app.input.destroy();
  app.input = null;
  if (app.resizeFn) {
    window.removeEventListener('resize', app.resizeFn);
    app.resizeFn = null;
  }
  if (app.visualViewportFn && window.visualViewport) {
    window.visualViewport.removeEventListener('resize', app.visualViewportFn);
    app.visualViewportFn = null;
  }
  if (app.keyHandler) {
    window.removeEventListener('keydown', app.keyHandler);
    app.keyHandler = null;
  }
  if (app.calloutTimeout) {
    clearTimeout(app.calloutTimeout);
    app.calloutTimeout = 0;
  }
  app.calloutQueue = [];
  app.calloutShowing = false;
  app.game = null;
  app.renderer = null;
  app.hud = null;
  app.paused = false;
  app.resultShowing = false;
  app.frozen = false;
  app.charge = 0;
  app.acc = 0;
  app.resultTimer = 0;
  app.record = null;
  app.resultRecorded = false;
  app.displayScore = 0;
  app.lastMultiplier = 1;
}

function mountPreview() {
  const canvas = root.querySelector('.pp-preview');
  if (!canvas || app.screen !== 'home') return;
  const table = buildTable(tableById(app.tableId));
  const renderer = new PinballRenderer(canvas, { locale: t.locale });
  renderer.setTable(table);
  const fit = () => {
    if (!canvas.isConnected) return;
    const rect = canvas.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return;
    renderer.resize(rect.width, rect.height, window.devicePixelRatio || 1, { padding: 0 });
  };
  fit();
  const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(fit) : null;
  if (resizeObserver) resizeObserver.observe(canvas);
  window.addEventListener('resize', fit);
  app.preview = { renderer, fit, resizeObserver };
  const start = performance.now();
  let last = 0;
  const tick = (now) => {
    if (app.screen !== 'home') return;
    if (now - last > 32) {
      last = now;
      const time = (now - start) / 1000;
      renderer.renderPreview(time, { charge: 0.56 + Math.sin(time * 1.2) * 0.1 });
    }
    app.previewRaf = requestAnimationFrame(tick);
  };
  app.previewRaf = requestAnimationFrame(tick);
}

function previewCaption(table, best, locked = false) {
  return h(
    'div',
    { class: 'pp-preview-caption' },
    h('span', null, t('tableCaption', { n: String(table.order + 1).padStart(2, '0') })),
    h('span', { class: 'pp-caption-best' }, locked ? t('locked') : best ? `${t('best')} ${fmt(best)}` : t('newTable')),
  );
}

function lockedOverlay(table) {
  const info = lockedTableInfo(profile, table);
  if (!info) return null;
  const progress = achievementProgress(profile, info.achievement);
  return h(
    'div',
    { class: 'pp-preview-lock' },
    h('div', { class: 'pp-lock-badge' }, icon('lock', 20), h('span', null, t('locked'))),
    h('p', null, requirementText(table)),
    h(
      'div',
      { class: 'pp-lock-progress' },
      h('div', { class: 'pp-lock-track' }, h('i', { style: `width:${Math.round(progress.percent * 100)}%` })),
      h('span', null, `${fmt(progress.value)} / ${fmt(progress.target)}`),
    ),
  );
}

function requirementText(table) {
  if (table.id === 'deep-space') return t('lockedDeep');
  if (table.id === 'cyber-city') return t('lockedCyber');
  if (table.id === 'ancient-temple') return t('lockedTemple');
  return t('unlockHint');
}

function renderHome() {
  teardownPreview();
  teardownGame();
  closeDialog();
  app.screen = 'home';
  document.body.dataset.screen = 'home';
  const table = tableById(app.tableId);
  const unlocked = isTableUnlocked(profile, table.id);
  const best = getHighScore(profile, table.id, app.mode);
  const tableBest = Math.max(...MODES.map((mode) => getHighScore(profile, table.id, mode)));
  const earned = earnedAchievements();

  const actions = h(
    'div',
    { class: 'pp-top-actions' },
    iconButton('trophy', t('records'), () => {
      tap();
      openRecords();
    }),
    iconButton('sliders', t('settings'), () => {
      tap();
      openSettings();
    }),
  );

  const brand = h(
    'div',
    { class: 'pp-brand' },
    h('span', { class: 'pp-kicker' }, 'ARCADE SERIES'),
    h('h1', { class: 'pp-logo' }, h('span', null, 'POCKET'), h('b', null, 'PINBALL')),
    h('span', { class: 'pp-status' }, h('i'), t('offlineReady')),
  );

  const preview = h(
    'div',
    { class: 'pp-preview-shell' },
    h(
      'div',
      { class: 'pp-preview-frame' },
      h('canvas', { class: 'pp-preview', 'aria-label': t('previewAria', { table: tableName(table) }) }),
      h('span', { class: 'pp-frame-number' }, `0${table.order + 1}`),
      lockedOverlay(table),
    ),
    previewCaption(table, unlocked ? best : tableBest, !unlocked),
  );

  const hero = h(
    'div',
    { class: 'pp-hero-copy' },
    h('span', { class: 'pp-table-kicker' }, unlocked ? t('originalTable') : t('tableLocked')),
    h('h2', null, tableName(table)),
    h('p', { class: 'pp-tagline' }, localized(table.tagline, t.locale)),
    h('div', { class: 'pp-hero-best' }, h('span', null, t('highScore')), h('strong', null, best ? fmt(best) : '—')),
    h('p', { class: 'pp-hero-skill' }, unlocked ? localized(table.skill, t.locale) : requirementText(table)),
    h('p', { class: 'pp-rotate-hint' }, t('rotateHint')),
  );

  const tableTabs = h(
    'div',
    { class: 'pp-table-tabs', role: 'tablist', 'aria-label': t('selectTable') },
    ...tableList().map((item) => {
      const locked = !isTableUnlocked(profile, item.id);
      const button = h(
        'button',
        {
          type: 'button',
          class: `pp-table-tab${item.id === app.tableId ? ' is-active' : ''}${locked ? ' is-locked' : ''}`,
          role: 'tab',
          'aria-selected': item.id === app.tableId ? 'true' : 'false',
          onclick: () => {
            if (app.tableId === item.id) return;
            tap();
            app.tableId = item.id;
            audio.setTheme(item.audio);
            renderHome();
          },
        },
        h('span', { class: 'pp-tab-top' }, h('span', { class: 'pp-tab-index' }, `0${item.order + 1}`), locked ? icon('lock', 10) : h('span', { class: 'pp-tab-dot' })),
        h('span', { class: 'pp-tab-name' }, localized(item.name, t.locale)),
      );
      button.style.setProperty('--pp-tab-a', item.theme.primary);
      button.style.setProperty('--pp-tab-b', item.theme.secondary);
      return button;
    }),
  );

  const modeTabs = h(
    'div',
    { class: 'pp-mode-tabs', role: 'tablist', 'aria-label': t('selectMode') },
    ...MODES.map((mode) =>
      h(
        'button',
        {
          type: 'button',
          class: `pp-mode-tab${mode === app.mode ? ' is-active' : ''}`,
          role: 'tab',
          'aria-selected': mode === app.mode ? 'true' : 'false',
          onclick: () => {
            if (app.mode === mode) return;
            tap();
            app.mode = mode;
            renderHome();
          },
        },
        icon(modeIcon(mode), 15),
        h('span', null, modeLabel(mode)),
      ),
    ),
  );

  const play = h(
    'button',
    {
      type: 'button',
      class: `pp-play-button${unlocked ? '' : ' is-locked'}`,
      onclick: () => {
        tap();
        if (!isTableUnlocked(profile, table.id)) {
          openLockedTable(table);
          return;
        }
        startGame(table.id, app.mode);
      },
    },
    h('span', { class: 'pp-play-text' }, unlocked ? t('play') : t('locked')),
    h('span', { class: 'pp-play-mode' }, modeLabel(app.mode)),
    icon(unlocked ? 'right' : 'lock', 19),
  );

  const playMeta = h(
    'div',
    { class: 'pp-play-meta' },
    unlocked
      ? h('span', null, best ? `${t('modeBest')} ${fmt(best)}` : t('flipperHint'))
      : h('span', null, t('unlockHint')),
    unlocked ? h('span', { class: 'pp-mode-desc' }, modeDescription(app.mode)) : null,
  );

  const screen = h(
    'section',
    { class: 'pp-home' },
    h('div', { class: 'pp-home-glow', 'aria-hidden': 'true' }),
    h('header', { class: 'pp-top' }, brand, actions),
    h('div', { class: 'pp-stage' }, preview, hero),
    h('div', { class: 'pp-selectors' }, tableTabs, modeTabs),
    h('div', { class: 'pp-cta' }, play, playMeta),
    h(
      'footer',
      { class: 'pp-home-footer' },
      h(
        'button',
        { type: 'button', class: 'pp-text-button', onclick: () => {
          tap();
          openHowTo();
        } },
        icon('help', 15),
        t('howToPlay'),
      ),
      h('span', { class: 'pp-version' }, `v1.0.2 · ${t('offline')}`),
      h(
        'button',
        { type: 'button', class: 'pp-text-button', onclick: () => {
          tap();
          openRecords('achievements');
        } },
        icon('trophy', 15),
        `${t('achievements')} ${earned}/${ACHIEVEMENTS.length}`,
      ),
    ),
  );
  applyTheme(screen, table);
  root.replaceChildren(screen);
  document.body.dataset.screen = 'home';

  requestAnimationFrame(() => {
    if (!app.hostReady) {
      app.hostReady = true;
      host.ready();
    }
    mountPreview();
  });
}

// MARK: - Game shell

function startGame(tableId, mode, force = false) {
  if (!force && !isTableUnlocked(profile, tableId)) {
    openLockedTable(tableById(tableId));
    return;
  }
  teardownPreview();
  teardownGame();
  closeDialog();
  audio.resume();
  app.tableId = tableId;
  app.mode = mode;
  app.record = null;
  app.resultRecorded = false;
  app.resultShowing = false;
  app.resultTimer = 0;
  app.paused = false;
  app.autoPaused = false;
  app.frozen = false;
  app.charge = 0;
  app.displayScore = 0;
  app.acc = 0;
  app.lastMultiplier = 1;
  app.sessionHigh = getHighScore(profile, tableId, mode);
  app.game = new PinballGame({ tableId, mode, seed: (Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0 });
  app.game.start();
  app.screen = 'game';
  renderGameShell();
  requestAnimationFrame(() => {
    syncHud(0, true);
    resizeGameplay();
  });
  handleGameEvents(app.game.drainEvents(), { initial: true });
  audio.setTheme(app.game.table.audio);
  ensureAudio();
  if (audio.context && !audio.paused) audio.startMusic();
  audio.play('gameStart');
  haptics.play('medium');
  app.lastFrame = performance.now();
  app.fpsStart = app.lastFrame;
  app.raf = requestAnimationFrame(frame);
}

function renderGameShell() {
  const game = app.game;
  const table = game.table;
  document.body.dataset.screen = 'game';

  const canvas = h('canvas', {
    class: 'pp-canvas',
    tabindex: '0',
    'aria-label': t('playfieldAria', { table: tableName(table) }),
  });

  const scoreValue = h('div', { class: 'pp-score-value' }, '0');
  const hiValue = h('span', null, fmt(app.sessionHigh));
  const multValue = h('span', { class: 'pp-mult-value' }, '×1');
  const pauseButton = iconButton('pause', t('pause'), () => {
    tap();
    pauseGame();
  }, 'pp-pause-button');
  const ballLabel = h('span', { class: 'pp-ball-label' }, t('ballUpper'));
  const dots = [0, 1, 2].map(() => h('i'));
  const extra = h('span', { class: 'pp-ball-extra' });
  const modeStat = h('span', { class: 'pp-runstat' }, '');
  const ballRow = h('div', { class: 'pp-ball-row' }, ballLabel, h('span', { class: 'pp-ball-dots' }, ...dots), extra, modeStat);

  const missionName = h('span', { class: 'pp-mission-name' }, '');
  const missionValue = h('span', { class: 'pp-mission-value' }, '');
  const missionTime = h('span', { class: 'pp-mission-time' }, '');
  const missionHintText = h('div', { class: 'pp-mission-hint-text', 'aria-live': 'polite' }, '');
  const missionFill = h('i');
  const missionTrack = h('div', { class: 'pp-mission-track' }, missionFill);

  const skillChip = h('div', { class: 'pp-chip pp-skill-chip', hidden: true }, icon('spark', 12), h('span', null, ''));
  const multiChip = h('div', { class: 'pp-chip pp-multi-chip', hidden: true }, icon('spark', 12), h('span', null, ''));
  const saveChip = h('div', { class: 'pp-chip pp-save-chip', hidden: true }, icon('heart', 12), h('span', null, ''));
  const comboValue = h('span', null, '');
  const comboFill = h('i');
  const combo = h('div', { class: 'pp-combo', hidden: true }, h('span', { class: 'pp-combo-label' }, t('combo')), comboValue, h('div', { class: 'pp-combo-track' }, comboFill));

  const calloutTitle = h('div', { class: 'pp-callout-title' }, '');
  const calloutSub = h('div', { class: 'pp-callout-sub' }, '');
  const callout = h('div', { class: 'pp-callout', 'aria-live': 'polite' }, calloutTitle, calloutSub);

  const hintTitle = h('strong', null, t('readyToLaunch'));
  const hintSub = h('span', null, settings.tapLaunch ? t('launchHintTap') : t('launchHint'));
  const launchHint = h('div', { class: 'pp-launch-hint' }, hintTitle, hintSub);
  const chargeFill = h('i');
  const chargeValue = h('span', null, '0%');
  const chargeMeter = h('div', { class: 'pp-charge', hidden: true }, h('span', { class: 'pp-charge-label' }, 'POWER'), h('div', { class: 'pp-charge-track' }, chargeFill), chargeValue);

  const chrome = h(
    'div',
    { class: 'pp-hud-chrome' },
    h(
      'div',
      { class: 'pp-hud-top' },
      h(
        'div',
        { class: 'pp-score-block' },
        h(
          'div',
          { class: 'pp-score-top' },
          h('span', { class: 'pp-label' }, t('score')),
          h('div', { class: 'pp-hi-row' }, h('span', null, t('hi')), hiValue),
        ),
        scoreValue,
      ),
      h(
        'div',
        { class: 'pp-hud-side' },
        h(
          'div',
          { class: 'pp-side-meta' },
          h('div', { class: 'pp-mult-badge' }, h('span', { class: 'pp-mult-label' }, t('multiplier')), multValue),
          ballRow,
        ),
        pauseButton,
      ),
    ),
    h(
      'div',
      { class: 'pp-mission-strip' },
      h(
        'div',
        { class: 'pp-mission-main' },
        h('span', { class: 'pp-mission-label' }, t('mission')),
        missionName,
        missionTime,
        missionValue,
      ),
      missionHintText,
      missionTrack,
    ),
  );

  const hud = h(
    'div',
    { class: 'pp-hud' },
    chrome,
    h('div', { class: 'pp-badge-stack' }, skillChip, multiChip, saveChip),
    combo,
    callout,
    launchHint,
    chargeMeter,
  );

  const pauseOverlay = h('div', { class: 'pp-overlay pp-pause-overlay', hidden: true });
  const resultOverlay = h('div', { class: 'pp-overlay pp-result-overlay', hidden: true });
  const safeProbe = h('div', { class: 'pp-safe-probe', 'aria-hidden': 'true' });
  const screen = h('section', { class: 'pp-game' }, canvas, hud, pauseOverlay, resultOverlay, safeProbe);
  applyTheme(screen, table);
  root.replaceChildren(screen);

  app.hud = {
    canvas,
    screen,
    chrome,
    scoreValue,
    hiValue,
    multValue,
    pauseButton,
    ballLabel,
    dots,
    extra,
    modeStat,
    ballRow,
    missionName,
    missionValue,
    missionTime,
    missionHintText,
    missionFill,
    missionTrack,
    skillChip,
    multiChip,
    saveChip,
    combo,
    comboValue,
    comboFill,
    callout,
    calloutTitle,
    calloutSub,
    launchHint,
    hintTitle,
    hintSub,
    chargeMeter,
    chargeFill,
    chargeValue,
    pauseOverlay,
    resultOverlay,
    safeProbe,
  };

  const renderer = new PinballRenderer(canvas, { locale: t.locale });
  renderer.setTable(table);
  app.renderer = renderer;

  app.input = createInputController({
    canvas,
    getLaunching: () => Boolean(app.game && app.game.phase === 'launch' && !app.paused && !app.resultShowing),
    getTapLaunch: () => settings.tapLaunch,
    onFlip: (side, down) => {
      if (!app.game || app.paused || app.resultShowing) return;
      if (down) {
        app.game.pressFlipper(side);
        audio.play('flipper');
        haptics.play('light');
      } else {
        app.game.releaseFlipper(side);
      }
    },
    onPlungeStart: () => {
      app.charge = 0;
      syncHud(0, true);
    },
    onPlungeCharge: (value) => {
      app.charge = value;
      updateChargeMeter();
    },
    onPlungeRelease: (power) => {
      if (!app.game || app.paused || app.resultShowing) return;
      app.charge = 0;
      updateChargeMeter();
      if (app.game.launch(power)) {
        handleGameEvents(app.game.drainEvents());
      }
    },
    onPause: () => pauseGame(),
    onGesture: () => ensureAudio(),
  });

  resizeGameplay();
  app.resizeFn = () => {
    resizeGameplay();
    window.setTimeout(resizeGameplay, 120);
  };
  window.addEventListener('resize', app.resizeFn);
  if (window.visualViewport) {
    app.visualViewportFn = () => {
      resizeGameplay();
      window.setTimeout(resizeGameplay, 120);
    };
    window.visualViewport.addEventListener('resize', app.visualViewportFn);
  }
  app.keyHandler = (event) => {
    if (event.code !== 'Escape' || event.defaultPrevented) return;
    if (app.resultShowing || app.dialog || document.querySelector('dialog[open]')) return;
    if (app.paused) {
      event.preventDefault();
      resumeGame();
    }
  };
  window.addEventListener('keydown', app.keyHandler);
}

function resizeGameplay() {
  if (!app.renderer || !app.game) return;
  const chrome = app.hud ? app.hud.chrome : null;
  const safeBottom = app.hud && app.hud.safeProbe ? app.hud.safeProbe.getBoundingClientRect().height : 0;
  const bottomInset = 10 + safeBottom;
  const top = chrome ? Math.min(window.innerHeight * 0.32, chrome.getBoundingClientRect().bottom + 3) : 92;
  const side = window.innerWidth < 520 ? 5 : 12;
  app.renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1, {
    top,
    bottom: bottomInset,
    left: side,
    right: side,
  });
  if (app.paused || app.resultShowing) {
    app.renderer.render(app.game, 0, { charge: app.charge, alpha: 1 });
  }
}

function updateChargeMeter() {
  if (!app.hud) return;
  const active = Boolean(app.game && app.game.phase === 'launch' && app.charge > 0.005 && !app.paused);
  app.hud.chargeMeter.hidden = !active;
  if (!active) return;
  const percent = Math.round(app.charge * 100);
  app.hud.chargeFill.style.width = `${percent}%`;
  app.hud.chargeValue.textContent = `${percent}%`;
}

function syncHud(dt, force = false) {
  if (!app.game || !app.hud) return;
  app.hudClock += dt || 0;
  if (!force && app.hudClock < 0.075) return;
  app.hudClock = 0;
  const game = app.game;
  const hud = app.hud;
  const target = game.score;
  if (force) app.displayScore = target;
  else {
    app.displayScore += (target - app.displayScore) * 0.32;
    if (Math.abs(target - app.displayScore) < 1) app.displayScore = target;
  }
  hud.scoreValue.textContent = fmt(app.displayScore);
  hud.hiValue.textContent = fmt(Math.max(app.sessionHigh, game.score));

  if (game.mode === 'classic') {
    hud.dots.forEach((dot, index) => dot.classList.toggle('is-on', index < Math.max(0, game.ballsLeft)));
    hud.ballLabel.textContent = t('ballUpper');
    hud.extra.textContent = game.extraBalls > 0 ? `+${game.extraBalls}` : '';
    hud.modeStat.textContent = '';
    hud.ballRow.classList.remove('is-time');
  } else {
    hud.dots.forEach((dot) => dot.classList.remove('is-on'));
    hud.extra.textContent = '';
    hud.ballLabel.textContent = game.mode === 'time' ? t('timeLeft') : game.mode === 'survival' ? t('elapsed') : t('balls');
    hud.modeStat.textContent = game.mode === 'zen' ? '∞' : clock(game.mode === 'time' ? game.timeLeft : game.modeTime);
    hud.ballRow.classList.add('is-time');
  }

  const mult = game.multiplier;
  hud.multValue.textContent = `×${mult}`;
  if (mult !== app.lastMultiplier) {
    hud.multValue.parentElement.classList.remove('is-bump');
    void hud.multValue.parentElement.offsetWidth;
    hud.multValue.parentElement.classList.add('is-bump');
    app.lastMultiplier = mult;
  }

  if (game.mission) {
    hud.missionName.textContent = localized(game.mission.name, t.locale);
    hud.missionValue.textContent = `${game.missionValue}/${game.missionGoal}`;
    hud.missionFill.style.width = `${Math.round(pct(game.missionValue, game.missionGoal) * 100)}%`;
    const timed = game.mission.seconds && game.mode !== 'zen';
    hud.missionTime.textContent = timed ? `${Math.max(0, Math.ceil(game.missionTimer))}s` : '';
    hud.missionTime.hidden = !timed;
    const hint = localized(game.mission.hint, t.locale);
    if (hud.missionHintText.textContent !== hint) {
      hud.missionHintText.textContent = hint;
      hud.missionHintText.title = hint;
    }
  }

  const showCombo = game.combo >= 2;
  hud.combo.hidden = !showCombo;
  if (showCombo) {
    hud.comboValue.textContent = `×${game.combo}`;
    hud.comboFill.style.width = `${Math.round(pct(game.comboTimer, COMBO_WINDOW) * 100)}%`;
  }

  const skill = game.skillShot && game.phase === 'playing';
  hud.skillChip.hidden = !skill;
  if (skill) {
    hud.skillChip.querySelector('span').textContent = `${t('skillShot')} · ${game.skillShot.side === 'left' ? t('skillLeft') : t('skillRight')}`;
  }
  hud.multiChip.hidden = !game.multiball;
  if (game.multiball) {
    hud.multiChip.querySelector('span').textContent = `${t('multiball')} ×${game.world.balls.length}`;
  }
  const save = game.ballSaveTimer > 0 && game.phase === 'playing';
  hud.saveChip.hidden = !save;
  if (save) hud.saveChip.querySelector('span').textContent = `${t('ballSave')} ${Math.ceil(game.ballSaveTimer)}s`;

  const launching = game.phase === 'launch';
  const charging = launching && app.charge > 0.01;
  const teachFlip = game.phase === 'playing' && Boolean(game.skillShot);
  hud.launchHint.hidden = !launching && !teachFlip;
  hud.hintTitle.textContent = teachFlip ? t('flipperHint') : charging ? t('releaseToLaunch') : t('readyToLaunch');
  hud.hintSub.hidden = Boolean(teachFlip);
  hud.hintSub.textContent = charging ? t('releaseHint') : settings.tapLaunch ? t('launchHintTap') : t('launchHint');
  hud.chargeMeter.hidden = !charging;
  if (!hud.chargeMeter.hidden) {
    const percent = Math.round(app.charge * 100);
    hud.chargeFill.style.width = `${percent}%`;
    hud.chargeValue.textContent = `${percent}%`;
  }
}

function announce(title, sub = '', tone = 'primary', duration = 1050) {
  if (!app.hud || app.resultShowing) return;
  app.calloutQueue.push({ title, sub, tone, duration });
  if (!app.calloutShowing) showNextCallout();
}

function showNextCallout() {
  const hud = app.hud;
  if (!hud) return;
  if (app.calloutTimeout) {
    clearTimeout(app.calloutTimeout);
    app.calloutTimeout = 0;
  }
  const item = app.calloutQueue.shift();
  if (!item) {
    app.calloutShowing = false;
    hud.callout.classList.remove('is-on');
    return;
  }
  app.calloutShowing = true;
  hud.callout.dataset.tone = item.tone;
  hud.calloutTitle.textContent = item.title;
  hud.calloutSub.textContent = item.sub || '';
  hud.callout.classList.remove('is-on');
  void hud.callout.offsetWidth;
  hud.callout.classList.add('is-on');
  app.calloutTimeout = window.setTimeout(() => {
    app.calloutTimeout = 0;
    showNextCallout();
  }, item.duration);
}

function clearCallout() {
  if (app.calloutTimeout) clearTimeout(app.calloutTimeout);
  app.calloutTimeout = 0;
  app.calloutQueue = [];
  app.calloutShowing = false;
  if (app.hud) app.hud.callout.classList.remove('is-on');
}

// MARK: - Game events

function handleGameEvents(events, options = {}) {
  if (!events || !events.length) return;
  const game = app.game;
  const table = game ? game.table : null;
  for (const event of events) {
    switch (event.type) {
      case 'bumperHit':
        audio.play('bumper', { index: table.elements.bumpers.findIndex((item) => item.id === event.id) });
        haptics.play('light');
        break;
      case 'miniHit':
        audio.play('mini', { index: table.elements.minis.findIndex((item) => item.id === event.id) });
        haptics.play('light');
        break;
      case 'postHit':
        audio.play('post');
        break;
      case 'starHit':
        audio.play('star');
        break;
      case 'chainShot':
        audio.play('chain', { step: Math.min(5, event.count - 1) });
        announce(t('chainShot', { n: event.count }), `+${fmt(event.amount)}`, 'accent', 1000);
        haptics.play('medium');
        break;
      case 'kickerProgress':
        audio.play('target');
        announce(t('kickerProgress', { n: event.count, m: event.need }), '', 'secondary', 800);
        break;
      case 'starsComplete':
        audio.play('multiplier');
        announce(t('starsComplete'), '', 'accent', 900);
        haptics.play('medium');
        break;
      case 'slingHit':
        audio.play('sling');
        haptics.play('light');
        break;
      case 'targetHit':
        audio.play('target');
        haptics.play('light');
        break;
      case 'dropHit':
        audio.play('drop');
        haptics.play('medium');
        break;
      case 'laneHit':
        audio.play('lane');
        break;
      case 'spinner':
        audio.play('spinner', { revs: event.revs });
        break;
      case 'inlane':
        audio.play('lane', { pitch: event.side === 'left' ? 0.9 : 1.1 });
        break;
      case 'inlanesComplete':
        audio.play('multiplier');
        announce(t('multiplierUp', { x: event.multiplier }), '', 'primary', 900);
        haptics.play('medium');
        break;
      case 'multiplier':
        // The inlane completion and survival raise have their own callouts.
        break;
      case 'laneComplete':
      case 'lanesComplete':
        audio.play('multiplier');
        announce(t('lanesComplete'), '', 'primary', 900);
        haptics.play('medium');
        break;
      case 'bankClear':
        audio.play('mission');
        announce(t('bankClear'), '', 'secondary', 900);
        break;
      case 'orbitComplete':
        audio.play('orbit');
        break;
      case 'skillShot':
        audio.play('skill');
        announce(t('skillShot'), `+${fmt(event.amount)}`, 'accent', 1200);
        haptics.play('success');
        break;
      case 'multiball':
        audio.play('multiball');
        announce(t('multiball'), `×${event.count}`, 'secondary', 1400);
        haptics.play('double');
        break;
      case 'multiballExtend':
        audio.play('multiplier');
        announce(t('multiball'), '', 'secondary', 800);
        break;
      case 'jackpot':
        audio.play('jackpot');
        announce(t('jackpot'), `+${fmt(event.amount)}`, 'accent', 1600);
        haptics.play('success');
        break;
      case 'missionComplete': {
        audio.play('mission');
        const name = event.mission ? localized(event.mission.name, t.locale) : '';
        announce(t('missionComplete'), `${name} · +${fmt(event.reward)}`, 'primary', 1400);
        haptics.play('success');
        break;
      }
      case 'missionsCleared':
        audio.play('jackpot');
        announce(t('tableCleared'), `+${fmt(event.amount)}`, 'accent', 1800);
        haptics.play('success');
        break;
      case 'missionTimeout':
        audio.play('drain');
        announce(t('missionTimeout'), event.mission ? localized(event.mission.name, t.locale) : '', 'danger', 1000);
        break;
      case 'missionStart':
        if (!options.initial) audio.play('multiplier');
        break;
      case 'comboMilestone':
        audio.play('combo', { combo: event.combo });
        break;
      case 'extraBall':
        audio.play('extraBall');
        announce(event.bonusScored ? t('bonus') : t('extraBall'), event.bonusScored ? `+${fmt(event.amount)}` : '', 'accent', 1200);
        haptics.play('success');
        break;
      case 'extraBallUsed':
        audio.play('extraBall');
        announce(t('extraBallUsed'), '', 'accent', 1000);
        break;
      case 'ballSaved':
        audio.play('ballSave');
        announce(t('ballSaved'), '', 'primary', 1000);
        break;
      case 'ballSaveEnd':
        break;
      case 'endOfBallBonus':
        audio.play('multiplier');
        announce(t('ballBonus'), `+${fmt(event.amount)}`, 'primary', 1100);
        break;
      case 'ballLost':
        audio.play('drain');
        if (!app.resultTimer) announce(t('ballLost'), '', 'danger', 800);
        break;
      case 'drain':
        break;
      case 'launch':
        audio.play('launch');
        haptics.play('medium');
        break;
      case 'launcherReady':
        announce(t('readyToLaunch'), '', 'primary', 800);
        break;
      case 'ballSearch':
        announce(t('ballSearch'), '', 'primary', 1000);
        break;
      case 'ballRescued':
        announce(t('ballReturned'), '', 'primary', 1000);
        break;
      case 'coreCharged':
        audio.play('multiplier');
        announce(t('coreCharged'), '', 'accent', 1000);
        break;
      case 'coreDischarged':
        audio.play('jackpot');
        break;
      case 'saucerCapture':
        audio.play('saucer');
        haptics.play('medium');
        break;
      case 'maxMultiplier':
        audio.play('jackpot');
        announce(t('maxMultiplier'), '', 'accent', 1200);
        break;
      case 'survivalRaise':
        audio.play('multiplier');
        announce(t('multiplierUp', { x: event.multiplier }), '', 'primary', 900);
        break;
      case 'gameOver':
        handleGameOver(event.result);
        break;
      default:
        break;
    }
  }
  if (app.renderer) app.renderer.handleEvents(events);
}

function handleGameOver(result) {
  if (!result || app.resultRecorded) {
    if (result && !app.resultTimer) app.resultTimer = 1.25;
    return;
  }
  app.resultRecorded = true;
  if (!app.resultTimer) app.resultTimer = 1.25;
  const previous = profile;
  const recorded = recordGame(previous, result, { now: Date.now() });
  profile = recorded.profile;
  saveProfile();
  app.record = recorded;
  app.sessionHigh = recorded.highScore;
  app.input && app.input.setEnabled(false);
  app.charge = 0;
  updateChargeMeter();
  app.game.releaseAllFlippers();
  audio.play('gameOver');
  haptics.play('heavy');
  clearCallout();
  app.hud && (app.hud.launchHint.hidden = true);
}

// MARK: - Pause and result

function pauseGame(auto = false) {
  if (!app.game || app.paused || app.resultShowing || app.game.phase === 'gameover') return;
  app.paused = true;
  app.autoPaused = auto;
  app.acc = 0;
  app.charge = 0;
  if (app.raf) {
    cancelAnimationFrame(app.raf);
    app.raf = 0;
  }
  app.input && app.input.setEnabled(false);
  app.game.releaseAllFlippers();
  audio.pause();
  clearCallout();
  buildPauseOverlay();
  app.hud.pauseOverlay.hidden = false;
  app.hud.pauseButton.setAttribute('aria-label', t('resume'));
  syncHud(0, true);
}

function resumeGame() {
  if (!app.game || !app.paused) return;
  app.paused = false;
  app.autoPaused = false;
  app.lastFrame = performance.now();
  app.acc = 0;
  app.hud.pauseOverlay.hidden = true;
  app.input && app.input.setEnabled(true);
  audio.resume();
  app.hud.pauseButton.setAttribute('aria-label', t('pause'));
  syncHud(0, true);
  if (!app.raf) app.raf = requestAnimationFrame(frame);
}

function buildPauseOverlay() {
  const overlay = app.hud.pauseOverlay;
  const game = app.game;
  if (!overlay || !game) return;
  const score = h('strong', null, fmt(game.score));
  const rows = h('div', { class: 'pp-toggle-list' });
  rows.append(
    toggleRow('music', t('music'), t('musicHint'), settings.music, (value) => {
      preference('music', value);
      audio.play('ui');
    }),
    toggleRow('sound', t('soundEffects'), t('sfxHint'), settings.sfx, (value) => {
      preference('sfx', value);
      if (value) audio.play('ui');
    }),
    toggleRow('haptics', t('haptics'), t('hapticsHint'), settings.haptics, (value) => {
      preference('haptics', value);
      if (value) haptics.play('light');
    }),
    toggleRow('spark', t('tapLaunch'), t('tapLaunchHint'), settings.tapLaunch, (value) => {
      preference('tapLaunch', value);
      if (app.hud) app.hud.hintSub.textContent = settings.tapLaunch ? t('launchHintTap') : t('launchHint');
      audio.play('ui');
    }),
  );
  const totalBalls = Math.max(game.ballNumber, game.ballNumber - 1 + game.ballsLeft + game.extraBalls);
  const runLabel =
    game.mode === 'classic'
      ? `${t('ballUpper')} ${Math.max(1, game.ballNumber)} / ${totalBalls}`
      : game.mode === 'time'
        ? `${t('timeLeft')} ${clock(game.timeLeft)}`
        : game.mode === 'survival'
          ? `${t('elapsed')} ${clock(game.modeTime)}`
          : `${t('ballUpper')} ∞`;
  const card = h(
    'div',
    { class: 'pp-sheet pp-pause-card' },
    h('span', { class: 'pp-sheet-kicker' }, t('paused')),
    h('h2', null, tableName(game.table)),
    h('div', { class: 'pp-pause-score' }, h('span', null, t('score')), score, h('small', null, `${modeLabel(game.mode)} · ${runLabel}`)),
    h('div', { class: 'pp-pause-divider' }),
    rows,
    h(
      'div',
      { class: 'pp-sheet-actions' },
      h('button', { type: 'button', class: 'pp-btn primary', onclick: () => {
        audio.play('ui');
        resumeGame();
      } }, icon('play', 17), t('resume')),
      h('button', { type: 'button', class: 'pp-btn secondary', onclick: () => {
        audio.play('ui');
        openConfirm({
          title: t('restart'),
          message: t('restartConfirm'),
          confirmLabel: t('restart'),
          cancelLabel: t('cancel'),
          onConfirm: () => startGame(app.tableId, app.mode),
        });
      } }, icon('restart', 16), t('restart')),
      h('button', { type: 'button', class: 'pp-btn ghost', onclick: () => {
        audio.play('ui');
        if (game.mode === 'zen') {
          openConfirm({
            title: t('endSession'),
            message: t('endZenConfirm'),
            confirmLabel: t('endSession'),
            cancelLabel: t('stay'),
            onConfirm: finishZenSession,
          });
          return;
        }
        openConfirm({
          title: t('quit'),
          message: t('quitConfirm'),
          confirmLabel: t('yesLeave'),
          cancelLabel: t('stay'),
          onConfirm: () => {
            audio.resume();
            showHome();
          },
        });
      } }, icon('left', 16), game.mode === 'zen' ? t('endSession') : t('quit')),
    ),
    h('p', { class: 'pp-control-hint' }, `${t('keyboard')}: ← A  → D  ·  Space · Esc`),
    h('p', { class: 'pp-control-hint pp-auto-hint' }, app.autoPaused ? t('resumeHint') : t('firstGameTip')),
  );
  overlay.replaceChildren(card);
}

function toggleRow(iconName, label, hint, checked, onChange) {
  const switchVisual = h('span', { class: `pp-switch${checked ? ' is-on' : ''}`, 'aria-hidden': 'true' }, h('span', { class: 'pp-switch-knob' }));
  const input = h('input', {
    type: 'checkbox',
    class: 'pp-switch-input',
    role: 'switch',
    'aria-checked': checked ? 'true' : 'false',
    'aria-label': label,
    checked,
  });
  input.addEventListener('change', () => {
    const next = input.checked;
    input.setAttribute('aria-checked', next ? 'true' : 'false');
    switchVisual.classList.toggle('is-on', next);
    onChange(next);
  });
  return h(
    'label',
    { class: 'pp-toggle-row' },
    input,
    h('span', { class: 'pp-toggle-icon' }, icon(iconName, 17)),
    h('span', { class: 'pp-toggle-copy' }, h('strong', null, label), h('small', null, hint)),
    switchVisual,
  );
}

function showResult() {
  if (!app.game || !app.game.result || app.resultShowing) return;
  if (!app.record) {
    handleGameOver(app.game.result);
  }
  const result = app.game.result;
  const record = app.record || { newHigh: false, highScore: app.sessionHigh, newAchievements: [], newTables: [] };
  app.resultShowing = true;
  app.paused = false;
  app.acc = 0;
  app.displayScore = result.score;
  app.input && app.input.setEnabled(false);
  clearCallout();
  const overlay = app.hud.resultOverlay;
  const title =
    result.reason === 'time'
      ? t('timeUp')
      : result.reason === 'drained'
        ? t('survivalOver')
        : result.mode === 'zen'
          ? t('sessionComplete')
          : t('gameOver');
  const newAchievements = record.newAchievements || [];
  const newTables = (record.newTables || []).map((id) => tableById(id));

  const summaryStats = h(
    'div',
    { class: 'pp-result-stats' },
    resultStat(t('missions'), `${result.missionsCompleted}`),
    resultStat(t('bestCombo'), `×${result.bestCombo}`),
    resultStat(t('duration'), clock(result.duration)),
    resultStat(t('bestBall'), clock(result.bestBallTime)),
    resultStat(t('jackpots'), `${result.jackpots}`),
    resultStat(t('skillShots'), `${result.skillShots}`),
  );

  const unlockList = newAchievements.length || newTables.length
    ? h(
        'div',
        { class: 'pp-result-unlocks' },
        newTables.length
          ? h(
              'div',
              { class: 'pp-unlock-block' },
              h('span', { class: 'pp-unlock-label' }, t('tableUnlocked')),
              ...newTables.map((table) => h('strong', { class: 'pp-unlock-table' }, localized(table.name, t.locale))),
            )
          : null,
        newAchievements.length
          ? h(
              'div',
              { class: 'pp-achievement-block' },
              h('span', { class: 'pp-unlock-label' }, t('achievementUnlocked')),
              ...newAchievements.map((achievement) =>
                h(
                  'div',
                  { class: 'pp-mini-achievement' },
                  h('span', { class: 'pp-medal' }, icon('trophy', 13)),
                  h('span', null, localized(achievement.name, t.locale)),
                ),
              ),
            )
          : null,
      )
    : null;

  const card = h(
    'div',
    { class: `pp-sheet pp-result-card${record.newHigh ? ' is-record' : ''}` },
    h('span', { class: 'pp-sheet-kicker' }, `${tableName(app.game.table)} · ${modeLabel(result.mode)}`),
    h('h2', null, title),
    record.newHigh ? h('div', { class: 'pp-new-high' }, icon('spark', 14), t('newHigh')) : null,
    h('div', { class: 'pp-final-score' }, h('span', null, t('finalScore')), h('strong', null, fmt(result.score))),
    h('div', { class: 'pp-result-high' }, h('span', null, t('highScore')), h('b', null, fmt(record.highScore))),
    summaryStats,
    unlockList,
    h('div', { class: 'pp-sheet-actions pp-result-actions' },
      h('button', { type: 'button', class: 'pp-btn primary', onclick: () => {
        audio.play('ui');
        startGame(app.tableId, app.mode);
      } }, icon('restart', 17), t('playAgain')),
      h('button', { type: 'button', class: 'pp-btn secondary', onclick: () => {
        audio.play('ui');
        showHome();
      } }, icon('left', 16), t('backToTables')),
    ),
    h('button', { type: 'button', class: 'pp-link-button', onclick: () => {
      audio.play('ui');
      openRecords('achievements');
    } }, icon('trophy', 14), t('viewAchievements')),
  );
  overlay.replaceChildren(card);
  overlay.hidden = false;
  app.hud.pauseButton.hidden = true;
  syncHud(0, true);
  if (app.raf) {
    cancelAnimationFrame(app.raf);
    app.raf = 0;
  }
}

function resultStat(label, value) {
  return h('div', { class: 'pp-result-stat' }, h('span', null, label), h('strong', null, value));
}

function finishZenSession() {
  if (!app.game || app.game.mode !== 'zen') return;
  app.paused = false;
  if (app.raf) {
    cancelAnimationFrame(app.raf);
    app.raf = 0;
  }
  app.hud.pauseOverlay.hidden = true;
  app.input && app.input.setEnabled(false);
  audio.resume();
  app.game.endGame('session');
  const events = app.game.drainEvents();
  if (events.length) handleGameEvents(events);
  app.resultTimer = 0;
  showResult();
}

function showHome() {
  audio.resume();
  teardownPreview();
  teardownGame();
  closeDialog();
  app.screen = 'home';
  app.resultShowing = false;
  app.paused = false;
  if (!isTableUnlocked(profile, app.tableId)) app.tableId = 'neon-arcade';
  const table = tableById(app.tableId);
  audio.setTheme(table.audio);
  if (audio.unlocked) audio.startMusic();
  renderHome();
}

// MARK: - Loop

function frame(now) {
  app.raf = 0;
  if (app.screen !== 'game' || !app.game) return;
  if (!app.lastFrame) app.lastFrame = now;
  let dt = (now - app.lastFrame) / 1000;
  app.lastFrame = now;
  if (!Number.isFinite(dt) || dt < 0) dt = 1 / 60;
  dt = Math.min(dt, 0.08);

  app.frameCount += 1;
  if (!app.fpsStart) app.fpsStart = now;
  if (now - app.fpsStart > 1000) {
    app.fps = (app.frameCount * 1000) / (now - app.fpsStart);
    app.frameCount = 0;
    app.fpsStart = now;
  }

  const game = app.game;
  const active = !app.paused && !app.resultShowing && !app.frozen;
  if (active && game.phase !== 'gameover') {
    app.acc += dt;
    let steps = 0;
    while (app.acc >= PHYSICS_STEP && steps < 12) {
      const events = game.update(PHYSICS_STEP);
      if (events.length) handleGameEvents(events);
      app.acc -= PHYSICS_STEP;
      steps += 1;
      if (game.phase === 'gameover') {
        app.acc = 0;
        break;
      }
    }
    if (steps >= 12) app.acc = Math.min(app.acc, PHYSICS_STEP);
  } else {
    app.acc = 0;
  }

  if (app.resultTimer > 0 && !app.resultShowing) {
    app.resultTimer -= dt;
    if (app.resultTimer <= 0) {
      app.resultTimer = 0;
      showResult();
    }
  }

  if (!app.paused) {
    const alpha = game.phase === 'gameover' ? 1 : Math.min(1, app.acc / PHYSICS_STEP);
    if (app.renderer) app.renderer.render(game, dt, { charge: app.charge, alpha });
    syncHud(dt);
  }
  if (!app.paused && !app.resultShowing) app.raf = requestAnimationFrame(frame);
}

// MARK: - Dialogs

function closeDialog() {
  if (!app.dialog) return;
  const dialog = app.dialog;
  app.dialog = null;
  try {
    dialog.close();
  } catch {
    // It may already be closed by the platform.
  }
  dialog.remove();
}

function openDialog({ kicker = '', title, body, footer = null, className = '' }) {
  closeDialog();
  const closeButton = iconButton('close', t('close'), closeDialog, 'pp-dialog-close');
  const dialog = h(
    'dialog',
    { class: `pp-dialog ${className}`.trim(), 'aria-label': title },
    h(
      'div',
      { class: 'pp-dialog-card' },
      h(
        'header',
        { class: 'pp-dialog-head' },
        h('div', null, kicker ? h('span', { class: 'pp-sheet-kicker' }, kicker) : null, h('h2', null, title)),
        closeButton,
      ),
      h('div', { class: 'pp-dialog-body' }, body),
      footer ? h('footer', { class: 'pp-dialog-foot' }, footer) : null,
    ),
  );
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    closeDialog();
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) closeDialog();
  });
  document.body.append(dialog);
  app.dialog = dialog;
  dialog.setAttribute('tabindex', '-1');
  dialog.showModal();
  dialog.focus({ preventScroll: true });
  return dialog;
}

function openRecords(initial = '') {
  const body = h('div', { class: 'pp-records' });
  const scoresSection = h(
    'section',
    { class: 'pp-records-section' },
    h('h3', null, t('highScore')),
    ...tableList().map((table) => {
      const locked = !isTableUnlocked(profile, table.id);
      const best = Math.max(...MODES.map((mode) => getHighScore(profile, table.id, mode)));
      return h(
        'div',
        { class: 'pp-score-card' },
        h(
          'div',
          { class: 'pp-score-card-head' },
          h('span', { class: 'pp-score-table' }, localized(table.name, t.locale), locked ? icon('lock', 11) : null),
          h('strong', null, best ? fmt(best) : '—'),
        ),
        h(
          'div',
          { class: 'pp-score-modes' },
          ...MODES.map((mode) => {
            const value = getHighScore(profile, table.id, mode);
            return h(
              'div',
              { class: 'pp-score-mode' },
              h('span', null, modeLabel(mode)),
              h('b', null, value ? fmt(value) : '—'),
            );
          }),
        ),
      );
    }),
  );

  const stats = profile.stats;
  const statsSection = h(
    'section',
    { class: 'pp-records-section' },
    h('h3', null, t('stats')),
    h(
      'div',
      { class: 'pp-stat-grid' },
      statCell(t('gamesPlayed'), fmt(stats.games)),
      statCell(t('totalScore'), fmt(stats.totalScore)),
      statCell(t('bestCombo'), `×${stats.bestCombo}`),
      statCell(t('longestSurvival'), clock(stats.longestSurvival)),
      statCell(t('longestGame'), clock(stats.longestGame)),
      statCell(t('longestBall'), clock(stats.longestBall)),
      statCell(t('totalMissions'), fmt(stats.totalMissions)),
      statCell(t('multiballs'), fmt(stats.multiballs)),
      statCell(t('jackpots'), fmt(stats.jackpots)),
      statCell(t('skillShotsTotal'), fmt(stats.skillShots)),
      statCell(t('spinnerRevs'), fmt(stats.spinnerRevs)),
      statCell(t('ballsPlayedTotal'), fmt(stats.ballsPlayed)),
    ),
  );

  const achievementsSection = h(
    'section',
    { class: 'pp-records-section' },
    h('h3', null, `${t('achievements')} · ${earnedAchievements()}/${ACHIEVEMENTS.length}`),
    ...ACHIEVEMENTS.map((achievement) => {
      const completed = Boolean(profile.achievements[achievement.id]);
      const progress = formatAchievementProgress(profile, achievement, t.locale);
      return h(
        'div',
        { class: `pp-achievement${completed ? ' is-earned' : ''}` },
        h('span', { class: 'pp-achievement-icon' }, icon(completed ? 'check' : 'trophy', 17)),
        h(
          'div',
          { class: 'pp-achievement-copy' },
          h('strong', null, localized(achievement.name, t.locale)),
          h('span', null, localized(achievement.description, t.locale)),
          h('div', { class: 'pp-progress-track' }, h('i', { style: `width:${Math.round(progress.percent * 100)}%` })),
        ),
        h('span', { class: 'pp-achievement-progress' }, completed ? t('unlocked') : progress.label),
      );
    }),
  );
  body.append(scoresSection, statsSection, achievementsSection);
  openDialog({ kicker: t('yourStats'), title: t('records'), body, className: 'pp-records-dialog' });
  if (initial === 'achievements') {
    requestAnimationFrame(() => achievementsSection.scrollIntoView({ block: 'start', behavior: 'auto' }));
  }
}

function statCell(label, value) {
  return h('div', { class: 'pp-stat-cell' }, h('span', null, label), h('strong', null, value));
}

function openSettings() {
  const rows = h('div', { class: 'pp-toggle-list' });
  rows.append(
    toggleRow('music', t('music'), t('musicHint'), settings.music, (value) => preference('music', value)),
    toggleRow('sound', t('soundEffects'), t('sfxHint'), settings.sfx, (value) => preference('sfx', value)),
    toggleRow('haptics', t('haptics'), t('hapticsHint'), settings.haptics, (value) => preference('haptics', value)),
    toggleRow('spark', t('tapLaunch'), t('tapLaunchHint'), settings.tapLaunch, (value) => preference('tapLaunch', value)),
  );
  const body = h(
    'div',
    { class: 'pp-settings' },
    rows,
    h('div', { class: 'pp-settings-divider' }),
    h(
      'button',
      { type: 'button', class: 'pp-settings-link', onclick: () => openHowTo() },
      icon('help', 17),
      h('span', null, t('howToPlay')),
      icon('right', 16),
    ),
    h(
      'button',
      { type: 'button', class: 'pp-settings-link danger', onclick: () => openConfirm({
        title: t('resetProgress'),
        message: t('resetConfirm'),
        confirmLabel: t('reset'),
        cancelLabel: t('cancel'),
        onConfirm: async () => {
          profile = emptyProfile();
          saveProfile();
          closeDialog();
          toast(t('resetDone'));
          showHome();
        },
      }) },
      icon('restart', 17),
      h('span', null, t('resetProgress')),
      icon('right', 16),
    ),
    h('p', { class: 'pp-settings-note' }, t('settingsNote')),
  );
  openDialog({ kicker: t('settings'), title: t('settings'), body });
}

function openHowTo() {
  const diagram = howToDiagram();
  const sections = [
    ['gamepad', t('howToFlip'), t('howToFlipBody')],
    ['spark', t('howToLaunch'), t('howToLaunchBody')],
    ['trophy', t('howToScore'), t('howToScoreBody')],
    ['star', t('howToMissions'), t('howToMissionsBody')],
  ];
  const body = h(
    'div',
    { class: 'pp-howto' },
    h('p', { class: 'pp-howto-lead' }, t('howToPlayLead')),
    diagram,
    ...sections.map(([iconName, title, text], index) =>
      h(
        'div',
        { class: 'pp-howto-row' },
        h('span', { class: 'pp-howto-number' }, String(index + 1)),
        h('span', { class: 'pp-howto-icon' }, icon(iconName, 19)),
        h('div', null, h('strong', null, title), h('p', null, text)),
      ),
    ),
    h(
      'div',
      { class: 'pp-howto-keyboard' },
      h('strong', null, t('keyboard')),
      h('p', null, t('keyboardBody')),
      h('div', { class: 'pp-keycaps' }, h('kbd', null, '←'), h('kbd', null, 'A'), h('kbd', null, '→'), h('kbd', null, 'D'), h('kbd', null, 'SPACE'), h('kbd', null, 'ESC')),
    ),
    h(
      'div',
      { class: 'pp-howto-tips' },
      h('strong', null, t('tips')),
      h('p', null, t('tipCatch')),
      h('p', null, t('tipLoops')),
      h('p', null, t('tipNudge')),
    ),
  );
  openDialog({ kicker: t('tableGuide'), title: t('howToPlayTitle'), body, className: 'pp-howto-dialog' });
}

function howToDiagram() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 320 150');
  svg.setAttribute('class', 'pp-howto-diagram');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', t('tableGuideBody'));
  const make = (tag, attrs, text) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    if (text !== undefined) node.textContent = text;
    return node;
  };
  svg.append(
    make('rect', { x: 8, y: 8, width: 304, height: 134, rx: 18, fill: 'rgba(255,255,255,0.03)', stroke: 'rgba(255,255,255,0.14)' }),
    make('path', { d: 'M40 124V44q0-18 18-18h204q18 0 18 18v80', fill: 'none', stroke: 'var(--pp-a)', 'stroke-opacity': 0.5, 'stroke-width': 2 }),
    make('path', { d: 'M246 124V70', fill: 'none', stroke: 'var(--pp-b)', 'stroke-opacity': 0.5, 'stroke-width': 1.4 }),
    make('circle', { cx: 92, cy: 44, r: 9, fill: 'none', stroke: 'var(--pp-b)', 'stroke-opacity': 0.65 }),
    make('circle', { cx: 132, cy: 44, r: 9, fill: 'none', stroke: 'var(--pp-a)', 'stroke-opacity': 0.65 }),
    make('circle', { cx: 172, cy: 44, r: 9, fill: 'none', stroke: 'var(--pp-c)', 'stroke-opacity': 0.65 }),
    make('path', { d: 'M74 100 108 110', stroke: 'rgba(255,255,255,0.7)', 'stroke-width': 6, 'stroke-linecap': 'round' }),
    make('path', { d: 'M246 100 212 110', stroke: 'rgba(255,255,255,0.7)', 'stroke-width': 6, 'stroke-linecap': 'round' }),
    make('circle', { cx: 146, cy: 88, r: 6, fill: 'rgba(255,255,255,0.9)' }),
    make('path', { d: 'M268 64v50', stroke: 'var(--pp-c)', 'stroke-opacity': 0.55, 'stroke-width': 2, 'stroke-linecap': 'round' }),
    make('path', { d: 'M264 116h8', stroke: 'rgba(255,255,255,0.7)', 'stroke-width': 3, 'stroke-linecap': 'round' }),
    make('path', { d: 'M42 72c18-14 28-4 18 8s-26 0-18-8Z', fill: 'none', stroke: 'var(--pp-b)', 'stroke-opacity': 0.55 }),
    make('path', { d: 'M278 44c-16-12-26-3-16 8s25 0 16-8Z', fill: 'none', stroke: 'var(--pp-a)', 'stroke-opacity': 0.55 }),
    make('text', { x: 72, y: 78, fill: 'rgba(255,255,255,0.45)', 'font-size': 11, 'font-family': 'system-ui' }, 'FLIP'),
    make('text', { x: 222, y: 78, fill: 'rgba(255,255,255,0.45)', 'font-size': 11, 'font-family': 'system-ui' }, 'FLIP'),
    make('text', { x: 304, y: 138, fill: 'rgba(255,255,255,0.45)', 'font-size': 11, 'font-family': 'system-ui', 'text-anchor': 'end' }, 'LAUNCH'),
  );
  return svg;
}

function buildLockedBody(table) {
  const info = lockedTableInfo(profile, table);
  if (!info) return h('p', null, t('unlocked'));
  const progress = achievementProgress(profile, info.achievement);
  return h(
    'div',
    { class: 'pp-lock-dialog' },
    h('div', { class: 'pp-lock-hero' }, icon('lock', 30), h('p', null, requirementText(table))),
    h('p', { class: 'pp-lock-desc' }, localized(table.tagline, t.locale)),
    h(
      'div',
      { class: 'pp-lock-progress pp-lock-large' },
      h('div', { class: 'pp-lock-track' }, h('i', { style: `width:${Math.round(progress.percent * 100)}%` })),
      h('span', null, `${fmt(progress.value)} / ${fmt(progress.target)}`),
    ),
    h(
      'div',
      { class: 'pp-sheet-actions' },
      h('button', { type: 'button', class: 'pp-btn primary', onclick: closeDialog }, t('gotIt')),
    ),
  );
}

function openLockedTable(table) {
  openDialog({ kicker: t('tableLocked'), title: localized(table.name, t.locale), body: buildLockedBody(table) });
}

function openConfirm({ title, message, confirmLabel, cancelLabel, onConfirm }) {
  const body = h('div', { class: 'pp-confirm' }, h('p', null, message));
  const footer = h(
    'div',
    { class: 'pp-confirm-actions' },
    h('button', { type: 'button', class: 'pp-btn ghost', onclick: closeDialog }, cancelLabel || t('cancel')),
    h('button', { type: 'button', class: 'pp-btn primary', onclick: () => {
      closeDialog();
      onConfirm && onConfirm();
    } }, confirmLabel || t('reset')),
  );
  openDialog({ kicker: '', title, body, footer, className: 'pp-confirm-dialog' });
}

// MARK: - Audio unlock and lifecycle

let audioUnlocked = false;
let audioUnlockPending = false;
function ensureAudio() {
  if (audioUnlocked) {
    if (audio.context && audio.context.state === 'suspended' && !audio.paused) audio.context.resume().catch(() => {});
    return;
  }
  if (audioUnlockPending) return;
  audioUnlockPending = true;
  audio
    .unlock()
    .then((ok) => {
      audioUnlockPending = false;
      audioUnlocked = Boolean(ok);
      if (!audioUnlocked) return;
      if (app.screen === 'home') {
        audio.startMusic();
      } else if (!app.paused && !app.resultShowing) {
        audio.startMusic();
      }
    })
    .catch(() => {
      audioUnlockPending = false;
    });
}

const onFirstGesture = () => ensureAudio();
document.addEventListener('pointerdown', onFirstGesture, { capture: true });
document.addEventListener('keydown', onFirstGesture, { capture: true });

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (app.screen === 'game' && !app.resultShowing && app.game && app.game.phase !== 'gameover') pauseGame(true);
    audio.pause();
  } else {
    app.lastFrame = performance.now();
    if (app.screen === 'home' || app.resultShowing || !app.game || app.game.phase === 'gameover') audio.resume();
  }
});

window.addEventListener('pagehide', () => {
  if (app.screen === 'game' && !app.resultShowing && app.game && app.game.phase !== 'gameover') pauseGame(true);
  audio.pause();
});

if (native && typeof native.on === 'function') {
  try {
    native.on('pause', () => {
      if (app.screen === 'game') pauseGame(true);
      audio.pause();
    });
    native.on('resume', () => {
      app.lastFrame = performance.now();
      if (app.screen === 'home' || app.resultShowing) audio.resume();
    });
    native.on('back', () => {
      if (app.screen === 'game') pauseGame(true);
      else if (app.dialog) closeDialog();
    });
  } catch {
    // Runtime 1 hosts do not expose events; the DOM lifecycle handles it.
  }
}

// MARK: - Boot

applyTheme(document.body, tableById(app.tableId));
renderHome();
host.ready();

// A small, read-only-ish surface for the repository's screenshot driver and
// browser tests. It is not referenced by the UI.
globalThis.__pocketPinball = {
  get app() {
    return app;
  },
  get game() {
    return app.game;
  },
  get profile() {
    return profile;
  },
  startGame,
  forceStart(tableId, mode) {
    startGame(tableId, mode, true);
  },
  freeze() {
    app.frozen = true;
    app.acc = 0;
  },
  unfreeze() {
    app.frozen = false;
    app.lastFrame = performance.now();
    app.acc = 0;
  },
  showHome,
  pauseGame,
  resumeGame,
  ensureAudio,
  announce,
  unlockAll() {
    for (const achievement of ACHIEVEMENTS) profile.achievements[achievement.id] = true;
    for (const table of tableList()) if (!profile.unlockedTables.includes(table.id)) profile.unlockedTables.push(table.id);
    saveProfile();
    showHome();
  },
};
