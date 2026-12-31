/**
 * Underrun — application shell.
 *
 * Owns the document, title/pause/clear/outro overlays, HUD, settings and the
 * requestAnimationFrame loop. Simulation rules live in simulation.js, the
 * WebGL view in renderer.js, audio in audio.js and input in input.js.
 */
import { createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { UnderrunRenderer } from './renderer.js';
import { Simulation } from './simulation.js';
import { InputController } from './input.js';
import { AudioEngine } from './audio.js';
import { canvasCssSize, formatScore, formatTime, viewportFor } from './controls.js';
import {
  PROFILE_KEY,
  TOTAL_SECTORS,
  recordFinish,
  recordSector,
  runScore,
  sanitizeProfile,
  sanitizeRun,
} from './profile.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const SVG_NS = 'http://www.w3.org/2000/svg';
const RESTORE_DELAY_MS = 3000;

const touchDevice = typeof window !== 'undefined' && (
  window.matchMedia?.('(pointer: coarse)').matches
  || (navigator.maxTouchPoints || 0) > 0
);

const store = await openStore({
  schema: 1,
  keys: [PROFILE_KEY],
  appId: 'com.sobabear.underrun',
}).catch(() => null);

let profile = sanitizeProfile(await store?.get(PROFILE_KEY).catch(() => null));
const audio = new AudioEngine({ enabled: profile.sound });

const ICONS = {
  pause: [
    ['rect', { x: 7, y: 5, width: 3.4, height: 14, rx: 1.2, fill: 'currentColor', stroke: 'none' }],
    ['rect', { x: 13.6, y: 5, width: 3.4, height: 14, rx: 1.2, fill: 'currentColor', stroke: 'none' }],
  ],
  // Two speaker variants are drawn inside one button and swapped by CSS.
  soundOn: [
    ['path', { d: 'M4 9.5h3.2L11.5 6v12L7.2 14.5H4Z', fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'M14.6 9.1a4.2 4.2 0 0 1 0 5.8M17.2 6.6a7.8 7.8 0 0 1 0 10.8' }],
  ],
  soundOff: [
    ['path', { d: 'M4 9.5h3.2L11.5 6v12L7.2 14.5H4Z', fill: 'currentColor', stroke: 'none' }],
    ['path', { d: 'm15 9.5 5 5M20 9.5l-5 5' }],
  ],
};

function svgIcon(name, size = 20) {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const [tag, attrs] of ICONS[name] || []) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
    svg.append(node);
  }
  return svg;
}

function soundIcon() {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('class', 'ur-sound-icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '20');
  svg.setAttribute('height', '20');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const variant of ['soundOn', 'soundOff']) {
    const group = document.createElementNS(SVG_NS, 'g');
    group.setAttribute('class', `ur-sound-${variant === 'soundOn' ? 'on' : 'off'}`);
    for (const [tag, attrs] of ICONS[variant]) {
      const node = document.createElementNS(SVG_NS, tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, String(value));
      group.append(node);
    }
    svg.append(group);
  }
  return svg;
}

function soundButton(withLabel = false, className = '') {
  const label = withLabel ? h('span', { class: 'ur-sound-label' }) : null;
  return h(
    'button',
    {
      type: 'button',
      class: `ur-icon-btn ur-sound-button ${className}`.trim(),
      'data-sound-toggle': 'true',
      'aria-pressed': String(profile.sound),
      onclick: toggleSound,
    },
    soundIcon(),
    label,
  );
}

function iconButton(iconName, label, onClick, className = '') {
  return h(
    'button',
    {
      type: 'button',
      class: `ur-icon-btn ${className}`.trim(),
      'aria-label': label,
      title: label,
      onclick: onClick,
    },
    svgIcon(iconName, 19),
  );
}

// MARK: - DOM scaffold

const root = document.getElementById('app');
root.className = 'ur-shell';
root.dataset.touch = touchDevice ? 'true' : 'false';

const sectorKicker = h('span', { class: 'ur-kicker' });
const objectiveCount = h('span', { class: 'ur-objective-count' });
const objectiveBar = h('i');
const progressTrack = h('div', { class: 'ur-progress', 'aria-hidden': 'true' }, objectiveBar);
const scoreValue = h('b');
const timeValue = h('b');
const pips = Array.from({ length: 5 }, () => h('span', { class: 'ur-pip', 'aria-hidden': 'true' }));
const healthPips = h('span', { class: 'ur-health', role: 'img' }, pips);
const hudSound = soundButton(false);
const hudPause = iconButton('pause', t('pause'), () => pauseGame(), 'ur-pause-button');

const hud = h(
  'header',
  { class: 'ur-hud' },
  h(
    'div',
    { class: 'ur-hud-top' },
    h('div', { class: 'ur-hud-sector' }, sectorKicker, objectiveCount),
    h('div', { class: 'ur-hud-right' }, healthPips, hudSound, hudPause),
  ),
  h(
    'div',
    { class: 'ur-hud-bottom' },
    progressTrack,
    h('span', { class: 'ur-meter' }, h('span', { class: 'ur-meter-label' }, t('scoreLabel')), scoreValue),
    h('span', { class: 'ur-meter' }, h('span', { class: 'ur-meter-label' }, t('timeLabel')), timeValue),
  ),
);

const canvas = h('canvas', {
  id: 'game',
  class: 'ur-canvas',
  width: '320',
  height: '180',
  role: 'img',
  'aria-label': t('gameViewLabel'),
});
const toast = h('div', { class: 'ur-toast', role: 'status', 'aria-live': 'polite', hidden: true });
const stage = h(
  'div',
  { class: 'ur-stage' },
  canvas,
  h('div', { class: 'ur-scanlines', 'aria-hidden': 'true' }),
  toast,
);
const stageWrap = h('div', { class: 'ur-stage-wrap' }, stage);

function legendRow() {
  return h(
    'div',
    { class: 'ur-legend' },
    h('span', { class: 'ur-legend-item' }, h('i', { class: 'ur-dot ur-dot-cpu', 'aria-hidden': 'true' }), t('legendCpu')),
    h('span', { class: 'ur-legend-item' }, h('i', { class: 'ur-dot ur-dot-foe', 'aria-hidden': 'true' }), t('legendFoe')),
    h('span', { class: 'ur-legend-item' }, h('i', { class: 'ur-dot ur-dot-heal', 'aria-hidden': 'true' }), t('legendHeal')),
  );
}

const feedLine = h('p', { class: 'ur-feed-line', role: 'status', 'aria-live': 'polite' });
const feed = h('div', { class: 'ur-feed' }, feedLine);

function makePad(kind, label, ariaLabel) {
  return h(
    'div',
    { class: `ur-pad ur-pad-${kind}`, 'data-pad': kind, role: 'group', 'aria-label': ariaLabel },
    h('span', { class: 'ur-pad-ring', 'aria-hidden': 'true' }),
    h('span', { class: 'ur-pad-cross', 'aria-hidden': 'true' }),
    h('span', { class: 'ur-pad-thumb', 'aria-hidden': 'true' }),
    h('span', { class: 'ur-pad-label', 'aria-hidden': 'true' }, label),
  );
}

const movePad = makePad('move', t('padMove'), t('padMoveLabel'));
const aimPad = makePad('aim', t('padAim'), t('padAimLabel'));
const pads = h('div', { class: 'ur-pads' }, movePad, aimPad);
const desktopHint = h('p', { class: 'ur-desktop-hint' }, t('controlsDesktop'));
const dock = h('div', { class: 'ur-dock' }, feed, pads, desktopHint);

const overlay = h('div', { class: 'ur-overlay', hidden: true });
render(root, hud, stageWrap, dock, overlay);

// MARK: - App state

let renderer = null;
let input = null;
let mapPixels = null;
let sim = null;
let screen = 'loading';
let viewport = viewportFor(320, 180);
let sector = profile.checkpoint;
let run = createRun();
let feedText = t('feedReady');
let feedTone = 'dim';
let frozen = false;
let lastTime = 0;
let lastClock = '';
let toastTimer = 0;
let dyingTimer = 0;
let hitTimer = 0;
let audioPrimeStarted = false;
let raf = 0;
let stageObserver = null;

function createRun(seed = null) {
  const totals = sanitizeRun(seed);
  return {
    ...totals,
    deaths: 0,
    checkpointSystems: totals.systemsRebooted,
    checkpointKills: totals.kills,
    checkpointPickups: totals.pickups,
  };
}

function currentScore() {
  return runScore({
    sectorsCleared: run.sectorsCleared,
    systemsRebooted: run.systemsRebooted,
    kills: run.kills,
    pickups: run.pickups,
  });
}

function saveProfile() {
  if (!store) return;
  store.set(PROFILE_KEY, profile).catch(() => {});
}

// MARK: - Audio gestures

async function primeAudio() {
  const ok = await audio.unlock();
  if (ok && profile.sound) audio.prepare();
}

function startAudioGesture() {
  if (audioPrimeStarted) return;
  audioPrimeStarted = true;
  primeAudio();
}

document.addEventListener('pointerdown', startAudioGesture, { capture: true });
document.addEventListener('keydown', startAudioGesture, { capture: true });

function toggleSound() {
  if (!profile) return;
  profile = { ...profile, sound: !profile.sound };
  saveProfile();
  audio.setEnabled(profile.sound);
  if (profile.sound) {
    startAudioGesture();
    if (screen === 'playing') audio.startMusic();
  }
  updateSoundButtons();
}

function updateSoundButtons() {
  for (const button of document.querySelectorAll('[data-sound-toggle]')) {
    button.classList.toggle('is-muted', !profile.sound);
    button.setAttribute('aria-pressed', String(profile.sound));
    button.setAttribute('aria-label', profile.sound ? t('soundOff') : t('soundOn'));
    button.title = profile.sound ? t('soundOff') : t('soundOn');
    const label = button.querySelector('.ur-sound-label');
    if (label) label.textContent = profile.sound ? t('soundOnLabel') : t('soundOffLabel');
  }
}

// MARK: - HUD and transient feedback

function updateHud() {
  const total = sim?.cpusTotal ?? 0;
  const done = sim?.cpusRebooted ?? 0;
  sectorKicker.textContent = t('sectorLabel', { n: sector });
  objectiveCount.textContent = t('systemsLabel', { done, total });
  objectiveBar.style.width = `${total > 0 ? Math.round((done / total) * 100) : 0}%`;
  const scoreText = formatScore(currentScore());
  const timeText = formatTime(run.elapsedMs);
  scoreValue.textContent = scoreText;
  timeValue.textContent = timeText;
  lastClock = timeText;
  const health = sim?.player && !sim.player.dead ? Math.max(0, Math.min(5, sim.player.health)) : 0;
  pips.forEach((pip, index) => pip.classList.toggle('is-off', index >= health));
  healthPips.setAttribute('aria-label', t('healthLabel', { n: health }));
  feedLine.textContent = feedText;
  feedLine.dataset.tone = feedTone;
  updateSoundButtons();
}

function bestRecordLabel() {
  const hasRecord = profile.bestScore > 0 || profile.bestTimeMs > 0;
  return hasRecord
    ? t('bestRecord', {
      time: profile.bestTimeMs > 0 ? formatTime(profile.bestTimeMs) : '—',
      score: profile.bestScore > 0 ? formatScore(profile.bestScore) : '—',
    })
    : t('feedNoBest');
}

function syncClock() {
  const text = formatTime(run.elapsedMs);
  if (text === lastClock) return;
  lastClock = text;
  timeValue.textContent = text;
}

function showToast(message, duration = 1800) {
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.hidden = true;
  }, duration);
}

function flashHit() {
  root.classList.remove('is-hit');
  // Restart the CSS animation even when hits arrive in quick succession.
  void root.offsetWidth;
  root.classList.add('is-hit');
  clearTimeout(hitTimer);
  hitTimer = setTimeout(() => root.classList.remove('is-hit'), 240);
}

// MARK: - Overlays

function statsGrid(items) {
  return h(
    'div',
    { class: 'ur-stats' },
    items.map(([label, value]) => h(
      'div',
      { class: 'ur-stat' },
      h('span', { class: 'ur-stat-label' }, label),
      h('strong', null, value),
    )),
  );
}

function overlayPanel(className, label, ...children) {
  return h(
    'div',
    {
      class: `ur-panel ${className}`.trim(),
      role: 'dialog',
      'aria-modal': 'true',
      'aria-label': label,
      tabindex: '-1',
    },
    ...children,
  );
}

function buildTitleOverlay() {
  const checkpoint = profile.checkpoint;
  const bestTime = profile.bestTimeMs > 0 ? formatTime(profile.bestTimeMs) : '—';
  const bestScore = profile.bestScore > 0 ? formatScore(profile.bestScore) : '—';
  const hasRecord = profile.bestScore > 0 || profile.bestTimeMs > 0;
  const actions = [
    h(
      'button',
      {
        type: 'button',
        class: 'ur-btn ur-btn-primary',
        'data-action': 'deploy',
        onclick: () => startRun(checkpoint),
      },
      checkpoint > 1 ? t('continueSector', { n: checkpoint }) : t('deploy'),
    ),
  ];
  if (checkpoint > 1) {
    actions.push(h(
      'button',
      {
        type: 'button',
        class: 'ur-btn ur-btn-ghost',
        'data-action': 'restart-campaign',
        onclick: () => startRun(1, { resetCheckpoint: true }),
      },
      t('restartCampaign'),
    ));
  }
  return overlayPanel(
    'ur-title-panel',
    t('title'),
    h('p', { class: 'ur-boot-line' }, t('bootLine')),
    h(
      'h1',
      { class: 'ur-logo', 'aria-label': 'Underrun' },
      h('span', { class: 'ur-logo-under' }, 'UNDER'),
      h('span', { class: 'ur-logo-run' }, 'RUN'),
    ),
    h('p', { class: 'ur-tagline' }, t('tagline')),
    h(
      'div',
      { class: 'ur-terminal' },
      h('p', { class: 'ur-term-dim' }, t('storyDate')),
      h('p', { class: 'ur-term-warn' }, t('storyWarn')),
      h('p', null, t('storyBody1')),
      h('p', null, t('storyBody2')),
      h('p', null, t('storyBody3')),
    ),
    h(
      'div',
      { class: 'ur-brief' },
      h('span', { class: 'ur-brief-mark', 'aria-hidden': 'true' }, '▸'),
      h('span', null, t('titleObjective')),
    ),
    legendRow(),
    h('p', { class: 'ur-controls-hint' }, touchDevice ? t('controlsTouch') : t('controlsDesktop')),
    h('div', { class: 'ur-overlay-actions' }, actions),
    hasRecord ? h('p', { class: 'ur-record' }, t('bestRecord', { time: bestTime, score: bestScore })) : null,
    h(
      'div',
      { class: 'ur-title-foot' },
      soundButton(true, 'ur-title-sound'),
      h('p', { class: 'ur-credit' }, t('credit')),
    ),
  );
}

function buildSectorClearOverlay() {
  return overlayPanel(
    'ur-clear-panel',
    t('sectorClearTitle'),
    h('p', { class: 'ur-kicker' }, t('sectorClearKicker', { n: sector })),
    h('h2', { class: 'ur-panel-title' }, t('sectorClearTitle')),
    h('p', { class: 'ur-panel-body' }, t('sectorClearBody', { next: sector + 1 })),
    statsGrid([
      [t('statScore'), formatScore(currentScore())],
      [t('statTime'), formatTime(run.elapsedMs)],
      [t('statKills'), String(run.kills)],
      [t('statRetries'), String(run.deaths)],
    ]),
    h(
      'div',
      { class: 'ur-overlay-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'ur-btn ur-btn-primary',
          'data-action': 'continue',
          onclick: continueToNextSector,
        },
        t('continue'),
      ),
    ),
  );
}

function buildDyingOverlay() {
  return overlayPanel(
    'ur-danger-panel',
    t('dyingTitle'),
    h('p', { class: 'ur-kicker ur-kicker-danger' }, t('dyingKicker')),
    h('h2', { class: 'ur-panel-title' }, t('dyingTitle')),
    h('p', { class: 'ur-panel-body' }, t('dyingBody')),
    h(
      'div',
      { class: 'ur-dying-bar', 'aria-hidden': 'true' },
      h('i'),
    ),
    h('p', { class: 'ur-restoring' }, t('restoring')),
    h(
      'div',
      { class: 'ur-overlay-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'ur-btn ur-btn-ghost',
          'data-action': 'restore',
          onclick: reviveSector,
        },
        t('restoreNow'),
      ),
    ),
  );
}

function buildPausedOverlay() {
  return overlayPanel(
    'ur-pause-panel',
    t('pausedTitle'),
    h('p', { class: 'ur-kicker' }, t('pausedKicker')),
    h('h2', { class: 'ur-panel-title' }, t('pausedTitle')),
    h('p', { class: 'ur-panel-body' }, t('pausedBody')),
    statsGrid([
      [t('statScore'), formatScore(currentScore())],
      [t('statTime'), formatTime(run.elapsedMs)],
      [t('statKills'), String(run.kills)],
      [t('statRetries'), String(run.deaths)],
    ]),
    legendRow(),
    h('p', { class: 'ur-record' }, bestRecordLabel()),
    h(
      'div',
      { class: 'ur-overlay-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'ur-btn ur-btn-primary',
          'data-action': 'resume',
          onclick: resumeGame,
        },
        t('resume'),
      ),
      h(
        'div',
        { class: 'ur-overlay-row' },
        h(
          'button',
          {
            type: 'button',
            class: 'ur-btn ur-btn-ghost',
            'data-action': 'restart-sector',
            onclick: restartSector,
          },
          t('restartSector'),
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'ur-btn ur-btn-ghost',
            'data-action': 'quit',
            onclick: quitToTitle,
          },
          t('quitToTitle'),
        ),
      ),
      soundButton(true, 'ur-pause-sound'),
    ),
  );
}

function buildOutroOverlay() {
  const bestTime = profile.bestTimeMs > 0 ? formatTime(profile.bestTimeMs) : '—';
  const bestScore = profile.bestScore > 0 ? formatScore(profile.bestScore) : '—';
  return overlayPanel(
    'ur-outro-panel',
    t('outroTitle'),
    h('p', { class: 'ur-kicker' }, t('outroKicker')),
    h('h2', { class: 'ur-panel-title' }, t('outroTitle')),
    h('p', { class: 'ur-term-dim' }, t('outroBody1')),
    h('p', { class: 'ur-panel-body' }, t('outroBody2')),
    statsGrid([
      [t('statScore'), formatScore(currentScore())],
      [t('statTime'), formatTime(run.elapsedMs)],
      [t('bestScoreLabel'), bestScore],
      [t('bestTimeLabel'), bestTime],
    ]),
    h('p', { class: 'ur-panel-body ur-thanks' }, t('outroThanks')),
    h('p', { class: 'ur-credit' }, t('credit')),
    h(
      'div',
      { class: 'ur-overlay-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'ur-btn ur-btn-primary',
          'data-action': 'play-again',
          onclick: () => startRun(1, { resetCheckpoint: true }),
        },
        t('playAgain'),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'ur-btn ur-btn-ghost',
          'data-action': 'title',
          onclick: quitToTitle,
        },
        t('backToTitle'),
      ),
    ),
  );
}

function buildErrorOverlay() {
  return overlayPanel(
    'ur-danger-panel',
    t('webglTitle'),
    h('p', { class: 'ur-kicker ur-kicker-danger' }, t('dyingKicker')),
    h('h2', { class: 'ur-panel-title' }, t('webglTitle')),
    h('p', { class: 'ur-panel-body' }, t('webglBody')),
    h(
      'div',
      { class: 'ur-overlay-actions' },
      h(
        'button',
        {
          type: 'button',
          class: 'ur-btn ur-btn-primary',
          onclick: () => window.location.reload(),
        },
        t('reload'),
      ),
    ),
  );
}

function buildLoadingOverlay() {
  return overlayPanel(
    'ur-loading-panel',
    t('loading'),
    h('p', { class: 'ur-boot-line' }, t('bootLine')),
    h('p', { class: 'ur-loading-text' }, t('loading')),
  );
}

function renderOverlay() {
  overlay.replaceChildren();
  if (screen === 'playing') {
    overlay.hidden = true;
    return;
  }
  let panel = null;
  if (screen === 'title') panel = buildTitleOverlay();
  else if (screen === 'sectorClear') panel = buildSectorClearOverlay();
  else if (screen === 'dying') panel = buildDyingOverlay();
  else if (screen === 'paused') panel = buildPausedOverlay();
  else if (screen === 'outro') panel = buildOutroOverlay();
  else if (screen === 'error') panel = buildErrorOverlay();
  else if (screen === 'loading') panel = buildLoadingOverlay();
  if (!panel) {
    overlay.hidden = true;
    return;
  }
  overlay.hidden = false;
  overlay.append(panel);
  updateSoundButtons();
  queueMicrotask(() => {
    if (panel.isConnected) panel.focus({ preventScroll: true });
  });
}

function setScreen(next) {
  screen = next;
  root.dataset.screen = next;
  renderOverlay();
}

// MARK: - Game flow

function loadSectorScene(levelId, intro) {
  sector = levelId;
  sim = new Simulation({ renderer, audio, onEvent: handleSimEvent });
  sim.setViewport(viewport);
  sim.loadLevel(levelId, mapPixels[levelId], { intro });
  if (!intro) sim.snapCamera();
}

function enterSector(levelId, { intro = true, snapshot = true } = {}) {
  if (snapshot) {
    run.checkpointSystems = run.systemsRebooted;
    run.checkpointKills = run.kills;
    run.checkpointPickups = run.pickups;
  }
  loadSectorScene(levelId, intro);
  feedText = t('feedScan', { n: sim.cpusTotal });
  feedTone = 'cyan';
  screen = 'playing';
  root.dataset.screen = 'playing';
  overlay.hidden = true;
  overlay.replaceChildren();
  input?.setEnabled(true);
  updateHud();
  sim.render(0);
  showToast(t('feedScan', { n: sim.cpusTotal }));
}

function startRun(startSector = profile.checkpoint, { resetCheckpoint = false } = {}) {
  if (!renderer) return;
  clearTimeout(dyingTimer);
  clearTimeout(toastTimer);
  dyingTimer = 0;
  if (resetCheckpoint) {
    profile = recordSector(profile, 1, {});
    saveProfile();
  }
  const safeSector = Math.min(TOTAL_SECTORS, Math.max(1, Math.trunc(Number(startSector) || 1)));
  const continuing = !resetCheckpoint && safeSector === profile.checkpoint;
  run = createRun(continuing ? profile.checkpointRun : null);
  audio.resume();
  startAudioGesture();
  audio.startMusic();
  enterSector(safeSector, { intro: true, snapshot: true });
  lastTime = performance.now();
}

function continueToNextSector() {
  if (screen !== 'sectorClear') return;
  const next = Math.min(TOTAL_SECTORS, sector + 1);
  audio.play('beep');
  enterSector(next, { intro: true, snapshot: true });
  audio.resume();
  audio.startMusic();
  lastTime = performance.now();
}

function pauseGame() {
  if (screen !== 'playing' || !sim) return;
  input?.setEnabled(false);
  audio.pause();
  sim.render(0);
  updateHud();
  setScreen('paused');
}

function resumeGame() {
  if (screen !== 'paused') return;
  screen = 'playing';
  root.dataset.screen = 'playing';
  overlay.hidden = true;
  overlay.replaceChildren();
  input?.setEnabled(true);
  audio.resume();
  audio.startMusic();
  lastTime = performance.now();
  updateHud();
}

function rollBackSector() {
  run.systemsRebooted = run.checkpointSystems;
  run.kills = run.checkpointKills;
  run.pickups = run.checkpointPickups;
}

function restartSector() {
  if (screen !== 'paused' || !renderer) return;
  rollBackSector();
  enterSector(sector, { intro: true, snapshot: false });
  audio.resume();
  audio.startMusic();
  lastTime = performance.now();
}

function reviveSector() {
  if (screen !== 'dying' || !renderer) return;
  clearTimeout(dyingTimer);
  dyingTimer = 0;
  rollBackSector();
  enterSector(sector, { intro: true, snapshot: false });
  audio.resume();
  audio.startMusic();
  lastTime = performance.now();
}

function quitToTitle() {
  if (!renderer) return;
  clearTimeout(dyingTimer);
  clearTimeout(toastTimer);
  dyingTimer = 0;
  input?.setEnabled(false);
  enterTitle();
}

function enterTitle() {
  if (!renderer) return;
  clearTimeout(dyingTimer);
  clearTimeout(toastTimer);
  dyingTimer = 0;
  input?.setEnabled(false);
  run = createRun();
  sector = profile.checkpoint;
  feedText = t('feedReady');
  feedTone = 'dim';
  audio.stopMusic();
  audio.pause();
  loadSectorScene(sector, false);
  updateHud();
  setScreen('title');
  lastTime = performance.now();
}

function finishCampaign(score) {
  const timeMs = Math.round(run.elapsedMs);
  profile = recordFinish(profile, { score, timeMs });
  saveProfile();
  input?.setEnabled(false);
  feedText = t('feedLevelClear', { n: sector });
  feedTone = 'amber';
  sim.render(0);
  updateHud();
  setScreen('outro');
}

function handleLevelCleared(final) {
  input?.setEnabled(false);
  run.sectorsCleared += 1;
  feedText = t('feedLevelClear', { n: sector });
  feedTone = 'amber';
  if (final) {
    finishCampaign(currentScore());
    return;
  }
  profile = recordSector(profile, sector + 1, run);
  saveProfile();
  sim.render(0);
  updateHud();
  setScreen('sectorClear');
}

function handlePlayerDied() {
  input?.setEnabled(false);
  run.deaths += 1;
  feedText = t('feedDying');
  feedTone = 'danger';
  clearTimeout(dyingTimer);
  sim?.render(0);
  updateHud();
  setScreen('dying');
  dyingTimer = setTimeout(reviveSector, RESTORE_DELAY_MS);
}

function handleSimEvent(event) {
  if (event.type === 'reboot') {
    run.systemsRebooted += 1;
    if (event.remaining > 0) {
      feedText = t('feedRebootLeft', { n: event.remaining });
      feedTone = 'cyan';
      showToast(t('feedRebootLeft', { n: event.remaining }), 1600);
    } else {
      feedText = t('feedRebootAll');
      feedTone = 'amber';
    }
    if (screen === 'playing') updateHud();
  } else if (event.type === 'levelCleared') {
    handleLevelCleared(Boolean(event.final));
  } else if (event.type === 'kill') {
    run.kills += 1;
    if (screen === 'playing') updateHud();
  } else if (event.type === 'pickup') {
    run.pickups += 1;
    feedText = t('feedPickup');
    feedTone = 'amber';
    showToast(t('feedPickup'), 1400);
    if (screen === 'playing') updateHud();
  } else if (event.type === 'damage') {
    flashHit();
    if (screen === 'playing') updateHud();
  } else if (event.type === 'playerDied') {
    handlePlayerDied();
  }
}

// MARK: - Main loop

function advance(dt, rawInput) {
  if (screen !== 'playing' || !sim) return;
  run.elapsedMs += dt * 1000;
  sim.update(dt, rawInput);
  sim.render(dt);
  syncClock();
}

function frame(now) {
  raf = requestAnimationFrame(frame);
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
  lastTime = now;
  if (frozen || !renderer) return;
  if (screen === 'playing') advance(dt, input.getState());
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    if (screen === 'playing') pauseGame();
    else audio.pause();
  } else {
    lastTime = performance.now();
    if (screen !== 'paused' && screen !== 'title' && screen !== 'dying' && screen !== 'error') audio.resume();
  }
});

window.addEventListener('pagehide', () => {
  if (screen === 'playing') pauseGame();
  audio.pause();
});

document.addEventListener('keydown', (event) => {
  if (event.code === 'Escape' && screen === 'paused') {
    event.preventDefault();
    // Keep the same key event from reaching the game input listener, which
    // would otherwise see the freshly enabled game and pause it again.
    event.stopPropagation();
    resumeGame();
  }
});

// MARK: - Viewport

function stageBoxSize() {
  const rect = stage.getBoundingClientRect();
  const style = getComputedStyle(stage);
  const borderX = (parseFloat(style.borderLeftWidth) || 0) + (parseFloat(style.borderRightWidth) || 0);
  const borderY = (parseFloat(style.borderTopWidth) || 0) + (parseFloat(style.borderBottomWidth) || 0);
  return {
    width: Math.max(0, rect.width - borderX),
    height: Math.max(0, rect.height - borderY),
  };
}

function syncViewport() {
  if (!stage) return false;
  const box = stageBoxSize();
  if (!(box.width > 0) || !(box.height > 0)) return false;
  const base = viewportFor(box.width, box.height);
  const css = canvasCssSize(box.width, box.height, base);
  const cssWidth = `${css.width}px`;
  const cssHeight = `${css.height}px`;
  if (canvas.style.width !== cssWidth) canvas.style.width = cssWidth;
  if (canvas.style.height !== cssHeight) canvas.style.height = cssHeight;
  const canvasRect = canvas.getBoundingClientRect();
  const hudRect = hud.getBoundingClientRect();
  const overlap = Math.min(canvasRect.height, Math.max(0, hudRect.bottom - canvasRect.top));
  const next = viewportFor(box.width, box.height, overlap, canvasRect.height);
  if (
    next.width === viewport.width
    && next.height === viewport.height
    && next.scaleX === viewport.scaleX
    && next.scaleY === viewport.scaleY
    && next.shiftY === viewport.shiftY
  ) {
    return false;
  }
  viewport = next;
  if (renderer) renderer.setViewport(next);
  else {
    canvas.width = next.width;
    canvas.height = next.height;
  }
  input?.setViewport(next);
  sim?.setViewport(next);
  if (sim && renderer && screen !== 'title' && screen !== 'loading' && screen !== 'error') {
    sim.render(0);
  }
  return true;
}

// MARK: - Boot

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error(`Could not load ${src}`));
    image.src = src;
  });
}

function imagePixels(image) {
  const buffer = document.createElement('canvas');
  buffer.width = 64;
  buffer.height = 64;
  const context = buffer.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return context.getImageData(0, 0, 64, 64).data;
}

async function boot() {
  renderOverlay();
  syncViewport();
  try {
    renderer = new UnderrunRenderer(canvas);
    renderer.setViewport(viewport);
    syncViewport();
    const [sprites, level1, level2, level3] = await Promise.all([
      loadImage('./assets/q2.png'),
      loadImage('./assets/l1.png'),
      loadImage('./assets/l2.png'),
      loadImage('./assets/l3.png'),
    ]);
    renderer.setTexture(sprites);
    mapPixels = {
      1: imagePixels(level1),
      2: imagePixels(level2),
      3: imagePixels(level3),
    };
  } catch (error) {
    renderer = null;
    console.warn('Underrun view failed to start:', error);
    feedText = t('webglTitle');
    feedTone = 'danger';
    updateHud();
    setScreen('error');
    host.ready();
    return;
  }

  audio.setEnabled(profile.sound);
  input = new InputController({
    canvas,
    movePad,
    aimPad,
    onPause: pauseGame,
    touch: touchDevice,
  });
  input.setViewport(viewport);
  input.setEnabled(false);
  syncViewport();
  window.addEventListener('resize', syncViewport);
  window.addEventListener('orientationchange', syncViewport);
  if (typeof ResizeObserver === 'function') {
    stageObserver = new ResizeObserver(() => syncViewport());
    stageObserver.observe(stage);
  }
  enterTitle();
  host.ready();
  lastTime = performance.now();
  raf = requestAnimationFrame(frame);
}

// A small test/screenshot surface, like the repository's other game apps.
function debugStartSector(levelId) {
  if (!renderer || !input) return;
  const safe = Math.min(TOTAL_SECTORS, Math.max(1, Math.trunc(Number(levelId) || 1)));
  profile = { ...profile, checkpoint: safe, checkpointRun: sanitizeRun(null) };
  run = createRun();
  audio.resume();
  audio.startMusic();
  enterSector(safe, { intro: true, snapshot: true });
  lastTime = performance.now();
}

globalThis.__underrun = {
  get screen() {
    return screen;
  },
  get sector() {
    return sector;
  },
  get sim() {
    return sim;
  },
  get run() {
    return run;
  },
  get profile() {
    return profile;
  },
  get viewport() {
    return viewport;
  },
  startSector: debugStartSector,
  freeze() {
    frozen = true;
  },
  unfreeze() {
    frozen = false;
    lastTime = performance.now();
  },
  step(seconds, inputState) {
    if (screen !== 'playing' || !sim) return null;
    const dt = 1 / 60;
    const count = Math.max(0, Math.round((Number(seconds) || 0) / dt));
    for (let i = 0; i < count && screen === 'playing'; i += 1) advance(dt, inputState);
    sim?.render(0);
    updateHud();
    return {
      screen,
      x: sim?.player?.x,
      z: sim?.player?.z,
      health: sim?.player?.health,
      systems: sim?.cpusRebooted,
      kills: run.kills,
    };
  },
  rebootRemainingSystems() {
    return sim?.rebootRemainingSystems?.() ?? 0;
  },
  pauseGame,
  resumeGame,
  toggleSound,
  showTitle: enterTitle,
};

boot();
