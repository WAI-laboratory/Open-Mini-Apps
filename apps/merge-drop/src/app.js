/**
 * Merge Drop — screen, input, sound and persistence.
 *
 * The rules live in engine.js, the solver in physics.js and the picture in
 * renderer.js. This file owns the document and the fixed-rate animation loop.
 */

import { createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  CONTAINER,
  DROP_COOLDOWN,
  MAX_COMBO,
  PROGRESSION,
  ballFor,
  clampAim,
} from './rules.js';
import {
  cleanSettings,
  cleanStats,
  newGame,
  recordRun,
  restoreGame,
} from './engine.js';
import { createAudio } from './audio.js';
import { makeBody } from './physics.js';
import { STAGE, ballCss, createRenderer } from './renderer.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const fmt = (value) => Math.floor(value).toLocaleString(locale);
const coarsePointer =
  Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches) ||
  (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0);

const store = await openStore({ schema: 1, keys: ['stats', 'settings', 'save'] });
const savedSettings = await store.get('settings');
const settings = cleanSettings(savedSettings);
const motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduceMotionExplicit = Boolean(savedSettings && typeof savedSettings.reduceMotion === 'boolean');
if (!reduceMotionExplicit) {
  settings.reduceMotion = Boolean(motionQuery && motionQuery.matches);
}
let stats = cleanStats(await store.get('stats'));
const savedGame = await store.get('save');
let restored = restoreGame(savedGame);
let game = restored || newGame();
let aimX = restored && Number.isFinite(savedGame.aimX) ? clampAim(savedGame.aimX, game.current) : CONTAINER.width / 2;

const audio = createAudio({ enabled: settings.sound });
const canVibrate = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

let paused = false;
let gameOverHandled = false;
let runRecorded = false;
let runStartBest = stats.bestScore;
let recordNotified = false;
let milestoneShown = restored ? restored.largest : 0;
let activePointer = null;
let lastFrame = performance.now();
let visualClock = 0;
let lastWarningSound = 0;
let raf = 0;
let recordTimer = 0;
let saveTimer = 0;
let statsTimer = 0;
let saveChain = Promise.resolve();
let nextShown = -1;
let introDismissed = restored ? true : stats.gamesPlayed > 0 || stats.bestScore > 0;
let canvas = null;
let renderer = null;

function haptic(pattern) {
  if (!settings.haptics || !canVibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Some WebViews expose vibrate but refuse the call.
  }
}

function queueWrite(operation) {
  saveChain = saveChain.then(operation).catch(() => {});
  return saveChain;
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => {
    saveTimer = 0;
    saveNow();
  }, 900);
}

function saveNow() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = 0;
  }
  if (game.over || game.needsNewGame) {
    return queueWrite(() => store.delete('save'));
  }
  const snapshot = { ...game.snapshot(), aimX: Math.round(aimX * 100) / 100 };
  return queueWrite(() => store.set('save', snapshot));
}

function scheduleStatsSave() {
  if (statsTimer) return;
  statsTimer = setTimeout(() => {
    statsTimer = 0;
    saveStats();
  }, 1200);
}

function recordLive() {
  stats.bestScore = Math.max(stats.bestScore, game.score);
  stats.largestBall = Math.max(stats.largestBall, game.largest || 0);
  stats.bestCombo = Math.max(stats.bestCombo, game.bestCombo || 0);
  scheduleStatsSave();
}

function saveStats() {
  if (statsTimer) {
    clearTimeout(statsTimer);
    statsTimer = 0;
  }
  return queueWrite(() => store.set('stats', stats));
}

function saveSettings() {
  return queueWrite(() => store.set('settings', settings));
}

// MARK: - Views

const root = document.getElementById('app');
const refs = {};

function toggleRow(label, getValue, onToggle) {
  const button = h(
    'button',
    {
      type: 'button',
      class: 'pause-toggle',
      role: 'switch',
      'aria-checked': 'false',
      onclick: () => {
        audio.unlock();
        onToggle();
        updateToggles();
      },
    },
    h('span', null, label),
    h('span', { class: 'switch-track', 'aria-hidden': 'true' }, h('span', { class: 'switch-thumb' })),
  );
  button.__getValue = getValue;
  return button;
}

function build() {
  canvas = h('canvas', {
    class: 'game-canvas',
    role: 'img',
    'aria-label': `${t('scoreboard')}. ${t('score')} 0. ${t('next')} ${game.next}.`,
    onpointerdown: onPointerDown,
    onpointermove: onPointerMove,
    onpointerup: onPointerUp,
    onpointercancel: onPointerCancel,
    oncontextmenu: (event) => event.preventDefault(),
    tabindex: '0',
  });

  const nextBallNode = h('span', { class: 'mini-ball-value' }, '2');
  const nextBall = h('span', { class: 'mini-ball', 'aria-hidden': 'true' }, nextBallNode);
  const scoreNode = h('strong', { class: 'score-value' }, '0');
  const bestNode = h('strong', { class: 'score-value small' }, fmt(stats.bestScore));
  const maxDot = h('i', { class: 'max-dot', 'aria-hidden': 'true' });
  const maxValue = h('span', { class: 'max-value' }, '–');
  const maxLine = h('span', { class: 'run-max' }, maxDot, h('span', { class: 'max-label' }, t('maxBall')), maxValue);
  const pauseGlyph = h('span', { class: 'pause-glyph', 'aria-hidden': 'true' }, h('i'), h('i'));
  const pauseButton = h(
    'button',
    { type: 'button', class: 'icon-button pause-button', 'aria-label': t('pauseAria'), onclick: () => togglePause() },
    pauseGlyph,
  );

  const soundButton = h(
    'button',
    {
      type: 'button',
      class: 'icon-button sound-button',
      'aria-label': settings.sound ? t('soundOn') : t('soundOff'),
      'aria-pressed': String(settings.sound),
      onclick: () => {
        audio.unlock();
        setSound(!settings.sound);
      },
    },
    h('span', { class: 'sound-glyph', 'aria-hidden': 'true' }, '♪'),
  );

  const restartButton = h(
    'button',
    {
      type: 'button',
      class: 'icon-button restart-button',
      'aria-label': t('restartAria'),
      onclick: () => startNewGame(),
    },
    h('span', { class: 'restart-glyph', 'aria-hidden': 'true' }, '↻'),
  );

  const guide = h(
    'div',
    { class: 'guide', role: 'img', 'aria-label': t('guideLabel') },
    PROGRESSION.map((value) => {
      const spec = ballFor(value);
      return h('span', { class: `guide-ball digits-${String(value).length}`, style: ballCss(spec) }, String(value));
    }),
  );

  const pauseLayer = h(
    'div',
    { class: 'pause-layer', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('paused') },
    h(
      'div',
      { class: 'pause-card' },
      h('h2', null, t('paused')),
      h('p', { class: 'pause-note' }, t('pausedNote')),
      h(
        'div',
        { class: 'pause-toggles' },
        toggleRow(t('sound'), () => settings.sound, () => setSound(!settings.sound)),
        canVibrate ? toggleRow(t('haptics'), () => settings.haptics, () => setHaptics(!settings.haptics)) : null,
        toggleRow(t('reduceMotion'), () => settings.reduceMotion, () => setReducedMotion(!settings.reduceMotion)),
      ),
      h(
        'details',
        { class: 'howto' },
        h('summary', null, t('howToPlay')),
        h(
          'ul',
          null,
          h('li', null, t('howTo1')),
          h('li', null, t('howTo2')),
          h('li', null, t('howTo3')),
          h('li', null, t('howTo4')),
        ),
      ),
      h('button', { type: 'button', class: 'primary-button resume-button', onclick: () => togglePause(false) }, t('resume')),
      h('button', { type: 'button', class: 'quiet-button', onclick: () => startNewGame() }, t('restart')),
    ),
  );

  const overNewBest = h('span', { class: 'new-best-badge', hidden: true }, t('newBest'));
  const overScore = h('strong', { class: 'over-score-value' }, '0');
  const overBest = h('span', null, '0');
  const overLargest = h('span', null, '–');
  const overCombo = h('span', null, '–');
  const playAgain = h(
    'button',
    {
      type: 'button',
      class: 'primary-button play-again',
      onclick: () => {
        audio.unlock();
        startNewGame();
      },
    },
    t('playAgain'),
  );
  const overLayer = h(
    'div',
    { class: 'over-layer', hidden: true, role: 'dialog', 'aria-modal': 'true', 'aria-label': t('gameOver') },
    h(
      'div',
      { class: 'over-card' },
      overNewBest,
      h('h2', null, t('gameOver')),
      h('span', { class: 'over-score-label' }, t('finalScore')),
      overScore,
      h(
        'dl',
        { class: 'result-grid' },
        h('div', null, h('dt', null, t('personalBest')), h('dd', null, overBest)),
        h('div', null, h('dt', null, t('largest')), h('dd', null, overLargest)),
        h('div', null, h('dt', null, t('bestCombo')), h('dd', null, overCombo)),
      ),
      playAgain,
    ),
  );

  const stage = h('div', { class: 'stage' }, canvas, startTip(), pauseLayer, overLayer);
  const stageWrap = h('div', { class: 'stage-wrap' }, stage);
  const hintNode = h('span', { class: 'control-hint' }, coarsePointer ? t('hintTouch') : t('hint'));
  const gameOverLive = h('div', { class: 'mk-visually-hidden', role: 'status', 'aria-live': 'assertive' });

  const shell = h(
    'div',
    { class: 'game-shell' },
    h(
      'div',
      { class: 'game-hud' },
      h('div', { class: 'score-block' }, h('span', { class: 'hud-label' }, t('score')), scoreNode, maxLine),
      h('div', { class: 'score-block best-block' }, h('span', { class: 'hud-label' }, t('best')), bestNode, h('span', { class: 'run-max is-spacer', 'aria-hidden': 'true' }, ' ')),
      h(
        'div',
        { class: 'next-block' },
        h('span', { class: 'hud-label' }, t('next')),
        h('span', { class: 'next-ball-slot', 'aria-label': `${t('nextBall')} ${game.next}` }, nextBall),
      ),
      pauseButton,
    ),
    stageWrap,
    h(
      'div',
      { class: 'bottom-panel' },
      guide,
      h(
        'div',
        { class: 'bottom-row' },
        hintNode,
        h('div', { class: 'utility-actions' }, soundButton, restartButton),
      ),
    ),
  );

  render(root, header(t('title'), t('subtitle')), shell, gameOverLive);
  Object.assign(refs, {
    stage,
    stageWrap,
    canvas,
    scoreNode,
    bestNode,
    maxDot,
    maxValue,
    maxLine,
    nextBall,
    nextBallNode,
    pauseButton,
    pauseGlyph,
    pauseLayer,
    overLayer,
    overNewBest,
    overScore,
    overBest,
    overLargest,
    overCombo,
    soundButton,
    restartButton,
    hintNode,
    gameOverLive,
    toggles: pauseLayer.querySelectorAll('.pause-toggle'),
  });
  refs.startTip = refs.stage.querySelector('.start-tip');

  renderer = createRenderer(canvas, {
    formatNumber: fmt,
    labels: {
      overflow: t('overflow'),
      clear: t('clear2048'),
      combo: (n) => t('combo', { n }),
    },
  });
  renderer.setReducedMotion(settings.reduceMotion);
  updateToggles();
  updateSoundButton();
  updatePauseButton();
  fitStage();
}

function updateToggles() {
  for (const toggle of refs.toggles || []) {
    const value = Boolean(toggle.__getValue && toggle.__getValue());
    toggle.setAttribute('aria-checked', String(value));
    toggle.classList.toggle('is-on', value);
  }
}

function updateSoundButton() {
  if (!refs.soundButton) return;
  refs.soundButton.setAttribute('aria-label', settings.sound ? t('soundOn') : t('soundOff'));
  refs.soundButton.setAttribute('aria-pressed', String(settings.sound));
  refs.soundButton.classList.toggle('is-off', !settings.sound);
  updateToggles();
}

function updatePauseButton() {
  if (!refs.pauseButton) return;
  refs.pauseButton.classList.toggle('is-paused', paused);
  refs.pauseButton.setAttribute('aria-label', paused ? t('resumeAria') : t('pauseAria'));
}

function updateHud() {
  if (!refs.scoreNode) return;
  const scoreText = fmt(game.score);
  const bestText = fmt(Math.max(stats.bestScore, game.score));
  refs.scoreNode.textContent = scoreText;
  refs.scoreNode.classList.toggle('long', scoreText.length > 6);
  refs.bestNode.textContent = bestText;
  refs.bestNode.classList.toggle('long', bestText.length > 6);
  const maxBall = game.largest ? ballFor(game.largest) : null;
  refs.maxValue.textContent = game.largest ? String(game.largest) : '–';
  refs.maxDot.style.background = maxBall ? maxBall.base : 'transparent';
  refs.maxDot.style.boxShadow = maxBall ? `0 0 6px ${maxBall.base}70` : 'none';
  refs.maxLine.setAttribute('aria-label', `${t('maxBall')} ${game.largest || 0}`);
  if (game.next !== nextShown) {
    nextShown = game.next;
    const spec = ballFor(game.next);
    refs.nextBallNode.textContent = String(game.next);
    refs.nextBall.setAttribute('style', styleString(ballCss(spec)));
    refs.nextBall.parentElement.setAttribute('aria-label', `${t('nextBall')} ${game.next}`);
  }
  refs.canvas.setAttribute('aria-label', `${t('scoreboard')}. ${t('score')} ${fmt(game.score)}. ${t('next')} ${game.next}.`);
  const showHint = !game.over;
  refs.hintNode.hidden = !showHint;
  if (refs.startTip) refs.startTip.hidden = introDismissed || game.score > 0 || game.world.bodies.length > 0;
}

function styleString(values) {
  return Object.entries(values)
    .map(([key, value]) => `${key}:${value}`)
    .join(';');
}

function startTip() {
  const tipBall = (value) => h('span', { class: 'start-ball', style: styleString(ballCss(ballFor(value))) }, String(value));
  return h(
    'div',
    { class: 'start-tip', 'aria-hidden': 'true', hidden: introDismissed },
    h('div', { class: 'start-tip-balls' }, tipBall(2), h('span', { class: 'start-op' }, '+'), tipBall(2), h('span', { class: 'start-op' }, '='), tipBall(4)),
    h('p', null, t('matchHint')),
  );
}

function fitStage() {
  if (!refs.stageWrap || !renderer) return;
  const wrap = refs.stageWrap.getBoundingClientRect();
  if (!wrap.width || !wrap.height) return;
  const maxWidth = Math.min(wrap.width, 500);
  const scale = Math.max(0.2, Math.min(maxWidth / STAGE.width, wrap.height / STAGE.height));
  const width = Math.max(180, Math.floor(STAGE.width * scale));
  const height = Math.max(240, Math.floor(STAGE.height * scale));
  refs.stage.style.width = `${width}px`;
  refs.stage.style.height = `${height}px`;
  renderer.resize(width, height);
}

// MARK: - Input

function pointerX(event) {
  const rect = refs.canvas.getBoundingClientRect();
  const x = ((event.clientX - rect.left) / Math.max(1, rect.width)) * STAGE.width - STAGE.offsetX;
  return clampAim(x, game.current);
}

function onPointerDown(event) {
  audio.unlock();
  if (event.button > 0) return;
  if (paused || game.over) return;
  if (activePointer !== null) return;
  activePointer = event.pointerId;
  try {
    refs.canvas.setPointerCapture(event.pointerId);
  } catch {
    // Pointer capture is a nicety, not a requirement.
  }
  aimX = pointerX(event);
  event.preventDefault();
}

function onPointerMove(event) {
  if (paused || game.over) return;
  if (activePointer !== null && event.pointerId !== activePointer) return;
  // Mouse hover aims; touch only aims while a finger is down.
  if (event.pointerType === 'mouse' || activePointer === event.pointerId) {
    aimX = pointerX(event);
  }
}

function onPointerUp(event) {
  if (paused || game.over || activePointer !== event.pointerId) return;
  activePointer = null;
  try {
    refs.canvas.releasePointerCapture(event.pointerId);
  } catch {
    // Already released.
  }
  aimX = pointerX(event);
  drop();
}

function onPointerCancel(event) {
  if (activePointer === event.pointerId) activePointer = null;
}

function drop() {
  if (paused || game.over || !game.canDrop) return;
  const event = game.dropAt(aimX);
  if (!event) return;
  renderer.handle([event]);
  audio.unlock();
  audio.drop();
  haptic(7);
  introDismissed = true;
  aimX = clampAim(aimX, game.current);
  recordLive();
  updateHud();
  scheduleSave();
}

function setSound(value) {
  settings.sound = Boolean(value);
  audio.setEnabled(settings.sound);
  if (settings.sound) audio.unlock();
  saveSettings();
  updateSoundButton();
}

function setHaptics(value) {
  settings.haptics = Boolean(value);
  saveSettings();
  updateToggles();
  if (settings.haptics) haptic(8);
}

function setReducedMotion(value) {
  settings.reduceMotion = Boolean(value);
  reduceMotionExplicit = true;
  renderer.setReducedMotion(settings.reduceMotion);
  saveSettings();
  updateToggles();
}

function togglePause(force) {
  if (game.over) return;
  const next = typeof force === 'boolean' ? force : !paused;
  if (next === paused) return;
  paused = next;
  refs.pauseLayer.hidden = !paused;
  updatePauseButton();
  if (paused) {
    audio.suspend();
    saveNow();
    requestAnimationFrame(() => refs.pauseLayer.querySelector('.resume-button')?.focus());
  } else {
    audio.resume();
    lastFrame = performance.now();
    refs.canvas.focus?.();
  }
}

// MARK: - Game lifecycle

function startNewGame({ record = true, seed = null } = {}) {
  if (record && !runRecorded && !game.over && (game.merges > 0 || game.score > 0)) {
    stats = recordRun(stats, game);
    runRecorded = true;
    saveStats();
  }
  game = seed === null ? newGame() : newGame(seed);
  clearTimeout(recordTimer);
  recordTimer = 0;
  aimX = CONTAINER.width / 2;
  paused = false;
  gameOverHandled = false;
  runRecorded = false;
  runStartBest = stats.bestScore;
  recordNotified = false;
  milestoneShown = 0;
  activePointer = null;
  lastWarningSound = 0;
  visualClock = 0;
  lastFrame = performance.now();
  refs.pauseLayer.hidden = true;
  refs.overLayer.hidden = true;
  refs.pauseButton.disabled = false;
  renderer.reset();
  updatePauseButton();
  updateToggles();
  nextShown = -1;
  updateHud();
  saveNow();
  haptic(10);
  requestAnimationFrame(fitStage);
}

function finishGame() {
  if (gameOverHandled) return;
  gameOverHandled = true;
  if (!runRecorded) {
    stats = recordRun(stats, game);
    runRecorded = true;
  }
  saveStats();
  queueWrite(() => store.delete('save'));
  const isNewBest = game.score > 0 && game.score > runStartBest;
  refs.overNewBest.hidden = !isNewBest;
  refs.overScore.textContent = fmt(game.score);
  refs.overBest.textContent = fmt(stats.bestScore);
  refs.overLargest.textContent = game.largest ? String(game.largest) : '–';
  refs.overCombo.textContent = game.bestCombo ? `×${Math.min(MAX_COMBO, game.bestCombo)}` : '–';
  refs.overLayer.hidden = false;
  refs.pauseButton.disabled = true;
  refs.gameOverLive.textContent = `${t('gameOver')}. ${t('finalScore')} ${fmt(game.score)}.`;
  audio.gameOver();
  if (isNewBest && !recordNotified) {
    recordNotified = true;
    recordTimer = setTimeout(() => {
      recordTimer = 0;
      audio.record();
    }, 480);
  }
  haptic([24, 40, 30]);
  updateHud();
  requestAnimationFrame(() => refs.overLayer.querySelector('.play-again')?.focus());
}

function handleEvents(events) {
  if (!events.length) return;
  renderer.handle(events);
  let scoreDirty = false;
  let newMilestone = 0;
  for (const event of events) {
    if (event.type === 'drop') {
      audio.drop();
      haptic(7);
      scheduleSave();
    } else if (event.type === 'impact') {
      audio.impact(event.speed);
    } else if (event.type === 'merge') {
      scoreDirty = true;
      stats.totalMerges += 1;
      scheduleStatsSave();
      scheduleSave();
      audio.merge(event.value, event.multiplier);
      if (event.multiplier >= 2) audio.combo(event.multiplier);
      haptic(event.multiplier >= 3 ? 14 : 8);
      if (event.value >= 128 && event.value > milestoneShown) newMilestone = Math.max(newMilestone, event.value);
    } else if (event.type === 'clear2048') {
      scoreDirty = true;
      stats.totalMerges += 1;
      scheduleStatsSave();
      scheduleSave();
      audio.clear2048();
      haptic([16, 30, 16, 30, 22]);
    } else if (event.type === 'danger' || event.type === 'safe' || event.type === 'gameover') {
      // The renderer draws the countdown; the loop adds the warning beep.
    }
  }
  if (newMilestone) {
    milestoneShown = newMilestone;
    toast(t('milestone', { value: fmt(newMilestone) }));
  }
  if (scoreDirty) {
    recordLive();
    updateHud();
    if (!recordNotified && runStartBest > 0 && game.score > runStartBest) {
      recordNotified = true;
      toast(t('newRecord'));
      audio.record();
    }
  }
  if (events.some((event) => event.type === 'gameover')) finishGame();
}

// MARK: - Loop

function loop(now) {
  raf = requestAnimationFrame(loop);
  const dt = Math.min(0.1, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const active = !paused && !game.over;
  if (active) {
    visualClock += dt;
    const events = game.update(dt);
    if (events.length) handleEvents(events);
    if (game.dangerActive && game.danger > 0.35) {
      if (!lastWarningSound || now - lastWarningSound > 720) {
        audio.warning();
        lastWarningSound = now;
      }
    } else {
      lastWarningSound = 0;
    }
  }
  if (active) renderer.updateEffects(dt);
  renderer.draw(game, { aimX, now: visualClock, paused, over: game.over });
}

// MARK: - Keys and lifecycle

window.addEventListener('keydown', (event) => {
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.target instanceof HTMLElement && event.target.closest('input, textarea, select')) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    if (paused || game.over) return;
    aimX = clampAim(aimX + (event.key === 'ArrowRight' ? 12 : -12), game.current);
    audio.unlock();
  } else if (event.key === ' ' || event.key === 'Enter') {
    if (paused || game.over) return;
    if (event.target instanceof HTMLElement && event.target.closest('button, a, [role="switch"], summary')) return;
    event.preventDefault();
    if (event.repeat) return;
    audio.unlock();
    drop();
  } else if (event.key === 'Escape' || event.key === 'p' || event.key === 'P') {
    if (game.over) return;
    event.preventDefault();
    togglePause();
  }
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    if (!paused && !game.over) {
      paused = true;
      refs.pauseLayer.hidden = false;
      updatePauseButton();
      saveNow();
      saveStats();
      audio.suspend();
    }
  } else {
    lastFrame = performance.now();
    if (paused) requestAnimationFrame(() => refs.pauseLayer.querySelector('.resume-button')?.focus());
  }
});

window.addEventListener('pagehide', () => {
  saveNow();
  saveStats();
});
window.addEventListener('blur', () => {
  if (!paused && !game.over) saveNow();
});

if (motionQuery && motionQuery.addEventListener) {
  motionQuery.addEventListener('change', (event) => {
    if (!reduceMotionExplicit) {
      // Only the system-following default moves; an explicit choice stays put.
      settings.reduceMotion = event.matches;
      renderer.setReducedMotion(settings.reduceMotion);
      updateToggles();
    }
  });
}

const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => fitStage()) : null;
window.addEventListener('resize', () => fitStage());
window.addEventListener('orientationchange', () => setTimeout(fitStage, 120));

// MARK: - Boot

build();
if (savedGame && !restored) queueWrite(() => store.delete('save'));
if (observer) observer.observe(document.querySelector('.game-shell'));
updateHud();
host.ready();
requestAnimationFrame((now) => {
  lastFrame = now;
  fitStage();
  raf = requestAnimationFrame(loop);
});

window.__mergeDrop = {
  getGame: () => game,
  setGame: (value) => {
    game = value;
    restored = value;
    paused = false;
    gameOverHandled = false;
    runRecorded = false;
    runStartBest = stats.bestScore;
    recordNotified = false;
    milestoneShown = 0;
    refs.pauseLayer.hidden = true;
    refs.overLayer.hidden = true;
    refs.pauseButton.disabled = false;
    renderer.reset();
    updateHud();
    updatePauseButton();
    fitStage();
  },
  getStats: () => stats,
  getSettings: () => settings,
  dropAt: (x) => {
    aimX = clampAim(x, game.current);
    drop();
  },
  update: (dt) => {
    const events = game.update(dt);
    if (events.length) handleEvents(events);
    renderer.updateEffects(dt);
    renderer.draw(game, { aimX, now: visualClock, paused, over: game.over });
    return events;
  },
  restart: () => startNewGame({ record: false }),
  restartSeed: (seed) => startNewGame({ record: false, seed: Number(seed) >>> 0 }),
  refreshHud: () => updateHud(),
  finish: () => {
    if (!game.over) {
      game.over = true;
      game.danger = 100;
      finishGame();
    }
  },
  snapshot: (extra) => game.snapshot(extra),
  addBall: (value, x, y, extra = {}) => {
    const body = makeBody({
      id: game.nextId++,
      value,
      x,
      y,
      graceUntil: 0,
      bornAt: game.time,
    });
    Object.assign(body, extra);
    game.world.add(body);
    game.largest = Math.max(game.largest, value);
    return body;
  },
  clearBoard: () => {
    game.world.clear();
    game.merges = 0;
  },
  save: saveNow,
  render: () => renderer.draw(game, { aimX, now: visualClock, paused, over: game.over }),
  stage: STAGE,
  container: CONTAINER,
  dropCooldown: DROP_COOLDOWN,
};
