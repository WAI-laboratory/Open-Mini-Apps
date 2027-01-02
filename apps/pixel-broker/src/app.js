/**
 * Pixel Broker — screens, trading desk UI, dialogs, audio and persistence.
 *
 * Rules and market simulation live in game.js / market.js; pixel art lives in
 * render.js. This file owns the document, DOM updates and IndexedDB storage.
 * No framework, no network.
 */

import { createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  DIVIDEND_EVERY,
  SCENARIO_BY_ID,
  SCENARIO_IDS,
  STOCKS,
  STOCK_BY_ID,
  STOCK_IDS,
  clamp,
  round2,
} from './config.js';
import {
  advanceDay,
  buy,
  createRun,
  currentIndex,
  dayChangePct,
  holdingsValue,
  maxBuy,
  netWorth,
  positionOf,
  restoreRun,
  scenarioList,
  sell,
  stockStats,
} from './game.js';
import {
  STORE_KEYS,
  deskProgress,
  isUnlocked,
  markIntroSeen,
  nextScenarioId,
  normalizeProfile,
  normalizeSettings,
  recordResult,
} from './profile.js';
import { createSceneRenderer, drawChart, HOME_SCENE } from './render.js';
import { createAudio } from './audio.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const root = document.getElementById('app');
const reducedMotion =
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
    : false;

function makeNumberFormat(options) {
  try {
    return new Intl.NumberFormat(t.locale, options);
  } catch {
    return new Intl.NumberFormat('en-US', options);
  }
}

const moneyFormat = makeNumberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 });
const priceFormat = makeNumberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });
const plainFormat = makeNumberFormat({ maximumFractionDigits: 0 });
const money0Format = makeNumberFormat({ maximumFractionDigits: 0 });
const pctFormat = makeNumberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'never' });
const compactMoneyFormat = makeNumberFormat({ notation: 'compact', maximumFractionDigits: 1 });
const compactCountFormat = makeNumberFormat({ notation: 'compact', maximumFractionDigits: 1 });
const oneDecimalFormat = makeNumberFormat({ minimumFractionDigits: 1, maximumFractionDigits: 1, signDisplay: 'never' });
const twoDecimalFormat = makeNumberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2, signDisplay: 'never' });

// Keep currency and percentages left-to-right inside RTL sentences.
const isolateNumbers = t.dir === 'rtl';
function isolate(value) {
  return isolateNumbers ? `\u2066${value}\u2069` : value;
}

function money(value) {
  return isolate(`$${moneyFormat.format(Number(value) || 0)}`);
}

function money0(value) {
  return isolate(`$${money0Format.format(Number(value) || 0)}`);
}

function priceText(value) {
  return isolate(`$${priceFormat.format(Number(value) || 0)}`);
}

function signedMoney(value) {
  const number = Number(value) || 0;
  const sign = number > 0.004 ? '+' : number < -0.004 ? '-' : '';
  return isolate(`${sign}$${moneyFormat.format(Math.abs(number))}`);
}

function signedPct(value) {
  const number = Number(value) || 0;
  const sign = number > 0.0005 ? '+' : number < -0.0005 ? '-' : '';
  return isolate(`${sign}${pctFormat.format(Math.abs(number))}%`);
}

function compactMoney(value) {
  const number = Number(value) || 0;
  try {
    return isolate(`$${compactMoneyFormat.format(number)}`);
  } catch {
    return money(number);
  }
}

function compactCount(value) {
  const number = Number(value) || 0;
  try {
    return isolate(compactCountFormat.format(number));
  } catch {
    return isolate(plainFormat.format(number));
  }
}

function oneDecimal(value) {
  return isolate(oneDecimalFormat.format(Number(value) || 0));
}

function twoDecimals(value) {
  return isolate(twoDecimalFormat.format(Number(value) || 0));
}

function yieldText(value) {
  if (!(Number(value) > 0.0001)) return '—';
  return isolate(`${oneDecimalFormat.format(Number(value))}%`);
}

function changeClass(value) {
  if (value > 0.0005) return 'is-up';
  if (value < -0.0005) return 'is-down';
  return 'is-flat';
}

// ---------------------------------------------------------------------------
// Storage
// ---------------------------------------------------------------------------

const store = await openStore({ schema: 1, keys: STORE_KEYS });

async function readStored(key) {
  try {
    return await store.get(key);
  } catch {
    return undefined;
  }
}

function writeStored(key, value) {
  store.set(key, value).catch(() => {});
}

function removeStored(key) {
  store.delete(key).catch(() => {});
}

let profile = normalizeProfile(await readStored('profile'));
let settings = normalizeSettings(await readStored('settings'));
const storedRun = await readStored('activeRun');
let activeRun = restoreRun(storedRun);
if (storedRun && !activeRun) removeStored('activeRun');

const audio = createAudio(settings.sound);

const app = {
  screen: 'home',
  run: null,
  selected: 'PIXL',
  qty: 1,
  scene: null,
  chartCanvas: null,
  els: {},
  hostReady: false,
  toastTimer: 0,
};

// Global toast lives outside the screens so it survives updates.
const toastNode = h('div', { class: 'pb-toast', id: 'pb-toast', role: 'status', 'aria-live': 'polite', hidden: true });
document.body.append(toastNode);

function showToast(message) {
  toastNode.textContent = message;
  toastNode.hidden = false;
  clearTimeout(app.toastTimer);
  app.toastTimer = window.setTimeout(() => {
    toastNode.hidden = true;
  }, 1800);
}

function hideToast() {
  clearTimeout(app.toastTimer);
  toastNode.hidden = true;
}

function soundLabel() {
  return settings.sound ? t('soundOn') : t('soundOff');
}

function toggleSound() {
  settings = normalizeSettings({ ...settings, sound: !settings.sound });
  audio.setEnabled(settings.sound);
  writeStored('settings', settings);
  updateSoundControls();
  if (settings.sound) audio.play('tap');
}

function updateSoundControls() {
  document.querySelectorAll('[data-sound-toggle]').forEach((button) => {
    button.setAttribute('aria-label', soundLabel());
    button.setAttribute('aria-pressed', String(settings.sound));
    button.classList.toggle('is-off', !settings.sound);
    if (button.dataset.soundStyle === 'text') button.textContent = `♪ ${soundLabel()}`;
  });
}

function tap() {
  audio.unlock();
  audio.play('tap');
}

// ---------------------------------------------------------------------------
// Static pixel decorations (own SVG strings; no user data)
// ---------------------------------------------------------------------------

const PIXEL_STAR_SVG =
  '<svg viewBox="0 0 7 7" shape-rendering="crispEdges" focusable="false"><rect x="3" y="0" width="1" height="2" fill="currentColor"/><rect x="0" y="2" width="7" height="1" fill="currentColor"/><rect x="1" y="3" width="5" height="1" fill="currentColor"/><rect x="2" y="4" width="3" height="1" fill="currentColor"/><rect x="1" y="5" width="2" height="2" fill="currentColor"/><rect x="4" y="5" width="2" height="2" fill="currentColor"/></svg>';

const HOME_ARROW_SVG =
  '<svg viewBox="0 0 12 12" shape-rendering="crispEdges" focusable="false"><rect x="1" y="5" width="10" height="2" fill="currentColor"/><rect x="1" y="4" width="2" height="4" fill="currentColor"/><rect x="3" y="3" width="2" height="6" fill="currentColor"/><rect x="5" y="2" width="2" height="8" fill="currentColor"/></svg>';

const EMBLEMS = {
  rookie:
    '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" focusable="false"><rect x="7" y="2" width="2" height="2" fill="currentColor"/><rect x="4" y="4" width="8" height="2" fill="currentColor"/><rect x="2" y="6" width="12" height="2" fill="currentColor"/><rect x="3" y="8" width="10" height="2" fill="currentColor"/><rect x="4" y="10" width="8" height="2" fill="currentColor"/><rect x="6" y="12" width="4" height="2" fill="currentColor"/><rect x="7" y="5" width="2" height="6" fill="#fff4c9"/></svg>',
  trader:
    '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" focusable="false"><rect x="2" y="10" width="3" height="4" fill="currentColor"/><rect x="6" y="7" width="3" height="7" fill="currentColor"/><rect x="10" y="4" width="3" height="10" fill="currentColor"/><rect x="12" y="2" width="2" height="2" fill="#fff4c9"/><rect x="10" y="3" width="2" height="2" fill="#fff4c9"/><rect x="1" y="14" width="14" height="1" fill="currentColor"/></svg>',
  tycoon:
    '<svg viewBox="0 0 16 16" shape-rendering="crispEdges" focusable="false"><rect x="2" y="4" width="2" height="8" fill="currentColor"/><rect x="7" y="2" width="2" height="10" fill="currentColor"/><rect x="12" y="4" width="2" height="8" fill="currentColor"/><rect x="2" y="9" width="12" height="4" fill="currentColor"/><rect x="1" y="12" width="14" height="2" fill="currentColor"/><rect x="4" y="11" width="2" height="2" fill="#fff4c9"/><rect x="10" y="11" width="2" height="2" fill="#fff4c9"/><rect x="7" y="10" width="2" height="2" fill="#fff4c9"/></svg>',
};

function pixelIcon(svg, className = '') {
  const span = document.createElement('span');
  if (className) span.className = className;
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = svg;
  return span;
}

function starRow(stars, label) {
  const row = h('span', { class: 'pb-stars', role: 'img', 'aria-label': label });
  for (let index = 1; index <= 3; index += 1) {
    row.append(pixelIcon(PIXEL_STAR_SVG, `pb-star${index <= stars ? ' is-on' : ''}`));
  }
  return row;
}

function deskName(scenarioId) {
  return t(`desk_${scenarioId}`);
}

// ---------------------------------------------------------------------------
// News helpers
// ---------------------------------------------------------------------------

function newsText(item) {
  const stock = item?.target ? STOCK_BY_ID[item.target] : null;
  const vars = { company: stock ? stock.name : '', ticker: item?.target || '' };
  return {
    head: t(`news_${item.templateId}_head`, vars),
    body: t(`news_${item.templateId}_body`, vars),
  };
}

function newsBadge(item) {
  if (item.kind === 'rumor') return t('wireRumorBadge', { n: plainFormat.format(Math.round((item.reliability || 0.7) * 100)) });
  if (item.kind === 'stock') return t('wireStockBadge');
  return t('wireMarketBadge');
}

function orderError(reason) {
  if (reason === 'cash') return t('toastNoCash');
  if (reason === 'shares') return t('toastNoShares');
  if (reason === 'closed') return t('toastClosed');
  return t('toastQty');
}

function reasonText(reason) {
  if (!reason?.key) return '';
  return t(reason.key, { sector: reason.sector ? t(`sector_${reason.sector}`) : '' });
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

function closeAllDialogs() {
  document.querySelectorAll('dialog.pb-dialog').forEach((dialog) => {
    try {
      dialog.close();
    } catch {
      // already closed
    }
    dialog.remove();
  });
}

function openHowTo({ mode = 'info', onConfirm } = {}) {
  const titleId = 'pb-how-title';
  const dialog = h('dialog', { class: 'pb-dialog pb-howto', 'aria-labelledby': titleId });
  const close = (confirmed) => {
    dialog.close();
    dialog.remove();
    if (mode === 'intro' && confirmed && onConfirm) onConfirm();
  };
  const steps = [1, 2, 3, 4].map((number) =>
    h(
      'li',
      { class: 'pb-how-step' },
      h('span', { class: 'pb-how-num', 'aria-hidden': 'true' }, String(number)),
      h(
        'div',
        { class: 'pb-how-copy' },
        h('h3', { class: 'pb-how-step-title' }, t(`howStep${number}Title`)),
        h('p', { class: 'pb-how-step-body' }, t(`howStep${number}Body`)),
      ),
    ),
  );
  const closeBtn = h('button', {
    type: 'button',
    class: 'pb-dialog-x',
    'aria-label': t('howDismiss'),
    onclick: () => {
      tap();
      close(false);
    },
  }, '×');
  const primary = h(
    'button',
    {
      type: 'button',
      class: `pb-btn ${mode === 'intro' ? 'pb-btn-primary' : 'pb-btn-secondary'} pb-how-btn`,
      onclick: () => {
        tap();
        close(mode === 'intro');
      },
    },
    mode === 'intro' ? t('howClose') : t('howDismiss'),
  );
  const content = h(
    'div',
    { class: 'pb-dialog-inner' },
    h('div', { class: 'pb-dialog-head' },
      h('div', null,
        h('p', { class: 'pb-kicker' }, t('howKicker')),
        h('h2', { id: titleId, class: 'pb-dialog-title' }, t('howTitle')),
      ),
      closeBtn,
    ),
    h('p', { class: 'pb-how-lead' }, t('howLead')),
    h('ol', { class: 'pb-how-steps' }, steps),
    h('p', { class: 'pb-how-note' }, t('howDisclaimer')),
    h('div', { class: 'pb-dialog-actions' }, primary),
  );
  dialog.append(content);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close(false);
  });
  document.body.append(dialog);
  dialog.showModal();
}

function openAbandonDialog(nextId) {
  const titleId = 'pb-abandon-title';
  const dialog = h('dialog', { class: 'pb-dialog pb-confirm', 'aria-labelledby': titleId });
  const close = () => {
    dialog.close();
    dialog.remove();
  };
  const keep = h('button', { type: 'button', class: 'pb-btn pb-btn-secondary', onclick: () => { tap(); close(); } }, t('abandonCancel'));
  const abandon = h(
    'button',
    {
      type: 'button',
      class: 'pb-btn pb-btn-danger',
      onclick: () => {
        tap();
        dialog.close();
        dialog.remove();
        activeRun = null;
        removeStored('activeRun');
        app.run = null;
        startDesk(nextId);
      },
    },
    t('abandonConfirm'),
  );
  dialog.append(
    h(
      'div',
      { class: 'pb-dialog-inner pb-confirm-inner' },
      h('p', { class: 'pb-kicker' }, t('inProgress')),
      h('h2', { id: titleId, class: 'pb-dialog-title' }, t('abandonTitle')),
      h('p', { class: 'pb-confirm-body' }, t('abandonBody', { desk: deskName(activeRun.scenarioId), day: plainFormat.format(activeRun.day) })),
      h('div', { class: 'pb-dialog-actions pb-confirm-actions' }, keep, abandon),
    ),
  );
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  document.body.append(dialog);
  dialog.showModal();
}

function openReportDialog(report, final, onContinue) {
  const titleId = 'pb-report-title';
  const dialog = h('dialog', { class: 'pb-dialog pb-report', 'aria-labelledby': titleId });
  const head = report.news ? newsText(report.news).head : '';
  const isRumor = report.news?.kind === 'rumor';
  const moves = STOCKS.map((stock) => {
    const change = report.changes?.[stock.id] ?? 0;
    const reason = report.reasons?.[stock.id];
    return h(
      'div',
      { class: 'pb-move' },
      h('span', { class: 'pb-move-ticker' }, stock.id),
      h('span', { class: 'pb-move-reason' }, reason ? reasonText(reason) : ''),
      h('span', { class: `pb-move-change pb-num ${changeClass(change)}`, dir: 'ltr' }, signedPct(change)),
    );
  });
  const body = [
    h('p', { class: 'pb-kicker' }, t('reportKicker', { day: plainFormat.format(report.day) })),
    h('h2', { id: titleId, class: 'pb-dialog-title' }, t('reportTitle')),
    h(
      'div',
      { class: 'pb-report-wire' },
      h('p', { class: 'pb-label' }, t('reportWire')),
      h('p', { class: 'pb-report-headline' }, head),
      isRumor
        ? h('p', { class: `pb-report-rumor ${report.news.truth ? 'is-true' : 'is-false'}` }, t(report.news.truth ? 'reportRumorTrue' : 'reportRumorFalse'))
        : null,
    ),
    h('p', { class: 'pb-label pb-report-moves-label' }, t('reportMoves')),
    h('div', { class: 'pb-move-list' }, moves),
  ];
  if (report.dividends?.total > 0) {
    body.push(h('p', { class: 'pb-report-dividend' }, t('reportDividends', { amount: money(report.dividends.total) })));
  }
  body.push(
    h(
      'div',
      { class: 'pb-report-net' },
      h('div', null,
        h('span', { class: 'pb-label' }, t('reportNetWorth')),
        h('strong', { class: 'pb-report-worth pb-num', dir: 'ltr' }, money(report.netWorth)),
      ),
      h('span', { class: 'pb-report-index' }, t('reportIndex', { change: signedPct(report.indexChange) })),
    ),
  );
  const nextDay = report.day + 1;
  const button = h(
    'button',
    {
      type: 'button',
      class: 'pb-btn pb-btn-primary pb-report-btn',
      onclick: () => {
        tap();
        dialog.close();
        dialog.remove();
        if (onContinue) onContinue();
      },
    },
    final ? t('reportResults') : t('reportNext', { day: plainFormat.format(nextDay) }),
  );
  body.push(button);
  dialog.append(h('div', { class: 'pb-dialog-inner' }, body));
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  document.body.append(dialog);
  dialog.showModal();
}

// ---------------------------------------------------------------------------
// Home screen
// ---------------------------------------------------------------------------

function continueActiveRun() {
  if (!activeRun || activeRun.status !== 'playing') {
    activeRun = null;
    removeStored('activeRun');
    renderHome();
    return;
  }
  app.run = activeRun;
  app.selected = 'PIXL';
  app.qty = 1;
  openGame(activeRun);
}

function handleDeskClick(scenarioId) {
  tap();
  if (!isUnlocked(profile, scenarioId)) {
    showToast(t('toastLocked'));
    return;
  }
  if (activeRun && activeRun.status === 'playing' && activeRun.scenarioId === scenarioId) {
    continueActiveRun();
    return;
  }
  if (activeRun && activeRun.status === 'playing') {
    openAbandonDialog(scenarioId);
    return;
  }
  startDesk(scenarioId);
}

function startDesk(scenarioId, { skipIntro = false } = {}) {
  if (!SCENARIO_BY_ID[scenarioId] || !isUnlocked(profile, scenarioId)) {
    showToast(t('toastLocked'));
    return;
  }
  if (activeRun && activeRun.status === 'playing' && activeRun.scenarioId === scenarioId) {
    continueActiveRun();
    return;
  }
  if (!skipIntro && !profile.seenIntro) {
    openHowTo({
      mode: 'intro',
      onConfirm: () => {
        profile = markIntroSeen(profile);
        writeStored('profile', profile);
        beginNewRun(scenarioId);
      },
    });
    return;
  }
  beginNewRun(scenarioId);
}

function beginNewRun(scenarioId) {
  closeAllDialogs();
  const run = createRun({ scenarioId });
  activeRun = run;
  writeStored('activeRun', run);
  app.selected = 'PIXL';
  app.qty = 1;
  openGame(run);
}

function buildContinueStrip() {
  const worth = netWorth(activeRun);
  const meta = t('continueMeta', {
    day: plainFormat.format(activeRun.day),
    days: plainFormat.format(activeRun.days),
    worth: money(worth),
  });
  return h(
    'section',
    { class: 'pb-continue' },
    h(
      'div',
      { class: 'pb-continue-copy' },
      h('span', { class: 'pb-continue-kicker' }, t('inProgress')),
      h('strong', { class: 'pb-continue-desk' }, deskName(activeRun.scenarioId)),
      h('span', { class: 'pb-continue-meta pb-num' }, meta),
    ),
    h('button', { type: 'button', class: 'pb-btn pb-btn-primary pb-btn-sm', onclick: () => { tap(); continueActiveRun(); } }, t('continueRun')),
  );
}

function buildDeskCard(scenario) {
  const unlocked = isUnlocked(profile, scenario.id);
  const progress = deskProgress(profile, scenario.id);
  const completed = progress.bestStars >= 1;
  const active = Boolean(activeRun && activeRun.status === 'playing' && activeRun.scenarioId === scenario.id);
  const previousId = SCENARIO_IDS[SCENARIO_IDS.indexOf(scenario.id) - 1];
  const card = h(
    'article',
    {
      class: `pb-desk${unlocked ? '' : ' is-locked'}${completed ? ' is-done' : ''}${active ? ' is-active' : ''}`,
      style: `--card-accent:${scenario.accent}`,
      'data-desk': scenario.id,
    },
    h(
      'div',
      { class: 'pb-desk-head' },
      pixelIcon(EMBLEMS[scenario.id] || EMBLEMS.rookie, 'pb-emblem'),
      h(
        'div',
        { class: 'pb-desk-titles' },
        h('div', { class: 'pb-desk-topline' },
          h('span', { class: 'pb-desk-code' }, `0${scenario.order + 1}`),
          completed
            ? starRow(progress.bestStars, t('resultStarsAria', { n: plainFormat.format(progress.bestStars) }))
            : active
              ? h('span', { class: 'pb-desk-record pb-desk-record--active' }, t('inProgress'))
              : !unlocked
                ? h('span', { class: 'pb-desk-record' }, t('locked'))
                : null,
        ),
        h('h3', { class: 'pb-desk-name' }, deskName(scenario.id)),
      ),
    ),
    h('p', { class: 'pb-desk-tag' }, t(`desk_${scenario.id}Tag`)),
    h(
      'div',
      { class: 'pb-desk-stats' },
      h('div', { class: 'pb-desk-stat' }, h('span', { class: 'pb-label' }, t('statStart')), h('strong', { class: 'pb-num', dir: 'ltr' }, money0(scenario.startCash))),
      h('div', { class: 'pb-desk-stat' }, h('span', { class: 'pb-label' }, t('statGoal')), h('strong', { class: 'pb-num', dir: 'ltr' }, money0(scenario.goal))),
      h('div', { class: 'pb-desk-stat' }, h('span', { class: 'pb-label' }, t('statDays')), h('strong', { class: 'pb-num', dir: 'ltr' }, plainFormat.format(scenario.days))),
    ),
    h(
      'p',
      { class: 'pb-desk-meta' },
      !unlocked
        ? t('unlockHint', { desk: deskName(previousId) })
        : completed
          ? `${t('bestLabel')} ${money(progress.bestNetWorth)}`
          : active
            ? t('continueMeta', { day: plainFormat.format(activeRun.day), days: plainFormat.format(activeRun.days), worth: money(netWorth(activeRun)) })
            : t('notPlayed'),
    ),
    h(
      'button',
      {
        type: 'button',
        class: `pb-btn pb-desk-btn ${unlocked ? 'pb-btn-primary' : 'pb-btn-locked'}`,
        disabled: !unlocked,
        onclick: unlocked ? () => handleDeskClick(scenario.id) : undefined,
      },
      !unlocked ? t('locked') : active ? t('continueRun') : completed ? t('replay') : t('startDesk'),
    ),
  );
  return card;
}

function renderHome() {
  stopScene();
  closeAllDialogs();
  hideToast();
  setScreen('home');
  app.run = null;
  app.els = {};

  const heroCanvas = h('canvas', { width: 256, height: 200, class: 'pb-hero-canvas', 'aria-hidden': 'true' });
  const heroSound = h('button', {
    type: 'button',
    class: 'pb-icon-btn pb-hero-sound',
    'data-sound-toggle': '',
    'data-sound-style': 'icon',
    'aria-label': soundLabel(),
    'aria-pressed': String(settings.sound),
    onclick: () => toggleSound(),
  }, '♪');
  const hero = h(
    'header',
    { class: 'pb-hero' },
    heroCanvas,
    h('div', { class: 'pb-hero-scrim' }),
    heroSound,
    h(
      'div',
      { class: 'pb-hero-copy' },
      h('p', { class: 'pb-hero-kicker' }, t('homeKicker')),
      h(
        'h1',
        { class: 'pb-logo', 'aria-label': t('title'), lang: 'en' },
        h('span', { class: 'pb-logo-top' }, 'PIXEL'),
        h('span', { class: 'pb-logo-bottom' }, 'BROKER'),
      ),
      h('p', { class: 'pb-hero-tagline' }, t('homeTagline')),
    ),
  );

  const continueStrip = activeRun ? buildContinueStrip() : null;
  const deskGrid = h('div', { class: 'pb-desks' }, scenarioList().map(buildDeskCard));
  const actions = h(
    'div',
    { class: 'pb-home-actions' },
    h('button', { type: 'button', class: 'pb-btn pb-btn-secondary', onclick: () => { tap(); openHowTo({ mode: 'info' }); } }, `? ${t('howToPlay')}`),
    h('button', {
      type: 'button',
      class: 'pb-btn pb-btn-secondary',
      'data-sound-toggle': '',
      'data-sound-style': 'text',
      'aria-label': soundLabel(),
      'aria-pressed': String(settings.sound),
      onclick: () => toggleSound(),
    }, `♪ ${soundLabel()}`),
  );

  const home = h(
    'div',
    { class: 'pb-home' },
    hero,
    h(
      'main',
      { class: 'pb-home-body' },
      continueStrip,
      h('div', { class: 'pb-section-head' },
        h('h2', { class: 'pb-section-title' }, t('chooseDesk')),
        h('span', { class: 'pb-section-line', 'aria-hidden': 'true' }),
      ),
      deskGrid,
      actions,
      h('p', { class: 'pb-footnote' }, t('fictionalNote')),
      h('p', { class: 'pb-footnote pb-footnote--dim' }, t('offlineNote')),
    ),
  );

  render(root, home);
  updateSoundControls();
  window.scrollTo(0, 0);

  const scene = createSceneRenderer(heroCanvas, { reducedMotion });
  scene.setData(HOME_SCENE);
  scene.start();
  app.scene = scene;

  if (!app.hostReady) {
    app.hostReady = true;
    host.ready();
  }
}

// ---------------------------------------------------------------------------
// Game screen
// ---------------------------------------------------------------------------

function stopScene() {
  if (app.scene) {
    app.scene.stop();
    app.scene = null;
  }
  app.chartCanvas = null;
}

function setScreen(name) {
  app.screen = name;
  document.body.dataset.screen = name;
}

function goHome() {
  stopScene();
  closeAllDialogs();
  if (app.run && app.run.status === 'playing') {
    activeRun = app.run;
    writeStored('activeRun', activeRun);
  }
  app.run = null;
  app.els = {};
  renderHome();
}

function selectStock(ticker) {
  if (!app.run || !STOCK_BY_ID[ticker]) return;
  if (app.selected !== ticker) {
    app.selected = ticker;
    app.qty = 1;
    tap();
  }
  updateGameUI();
}

function maxQtyForSelected() {
  const run = app.run;
  if (!run) return 1;
  const stock = STOCK_BY_ID[app.selected];
  return Math.max(1, maxBuy(run, stock.id), run.positions[stock.id].shares);
}

function changeQty(delta) {
  if (!app.run || app.run.status !== 'playing') return;
  app.qty = clamp((Number(app.qty) || 1) + delta, 1, maxQtyForSelected());
  tap();
  updateGameUI();
}

function setQty(value) {
  if (!app.run || app.run.status !== 'playing') return;
  const next = Math.max(1, Math.round(Number(value) || 1));
  if (next > maxQtyForSelected()) return;
  app.qty = next;
  tap();
  updateGameUI();
}

function setQtyMax() {
  if (!app.run || app.run.status !== 'playing') return;
  const maximum = maxBuy(app.run, app.selected);
  if (maximum <= 0) return;
  app.qty = maximum;
  tap();
  updateGameUI();
}

function setQtyAll() {
  if (!app.run || app.run.status !== 'playing') return;
  const owned = app.run.positions[app.selected].shares;
  if (owned <= 0) return;
  app.qty = owned;
  tap();
  updateGameUI();
}

function handleBuy() {
  const run = app.run;
  if (!run || run.status !== 'playing') return;
  const ticker = app.selected;
  const qty = app.qty;
  const result = buy(run, ticker, qty);
  if (!result.ok) {
    tap();
    showToast(orderError(result.reason));
    return;
  }
  activeRun = run;
  writeStored('activeRun', run);
  audio.unlock();
  audio.play('buy');
  if (app.scene) app.scene.pulse('buy', ticker);
  showToast(t('toastBought', { qty: plainFormat.format(qty), ticker, amount: money(result.cost) }));
  app.qty = 1;
  updateGameUI();
}

function handleSell() {
  const run = app.run;
  if (!run || run.status !== 'playing') return;
  const ticker = app.selected;
  const qty = app.qty;
  const result = sell(run, ticker, qty);
  if (!result.ok) {
    tap();
    showToast(orderError(result.reason));
    return;
  }
  activeRun = run;
  writeStored('activeRun', run);
  audio.unlock();
  audio.play('sell');
  if (app.scene) app.scene.pulse('sell', ticker);
  showToast(t('toastSold', { qty: plainFormat.format(qty), ticker, amount: money(result.amount) }));
  app.qty = 1;
  updateGameUI();
}

function handleRingBell() {
  const run = app.run;
  if (!run || run.status !== 'playing') return;
  hideToast();
  audio.unlock();
  audio.play('bell');
  advanceDay(run);
  const report = run.dayReport;
  const final = run.status !== 'playing';
  app.qty = 1;
  if (final) {
    const scenarioId = run.scenarioId;
    const before = profile;
    profile = recordResult(profile, scenarioId, run.result);
    const nextId = nextScenarioId(scenarioId);
    const newlyUnlocked = Boolean(nextId && run.result.won && isUnlocked(profile, nextId) && !isUnlocked(before, nextId));
    activeRun = null;
    removeStored('activeRun');
    writeStored('profile', profile);
    updateGameUI();
    openReportDialog(report, true, () => showResult(run, newlyUnlocked));
  } else {
    activeRun = run;
    writeStored('activeRun', run);
    updateGameUI();
    openReportDialog(report, false, () => {});
  }
}

function buildStockPanel(els) {
  const stockBadge = h('span', { class: 'pb-stock-badge' });
  const stockName = h('h2', { class: 'pb-stock-name' });
  const stockDesc = h('p', { class: 'pb-stock-desc' });
  const stockPrice = h('strong', { class: 'pb-stock-price pb-num', dir: 'ltr' });
  const stockChange = h('span', { class: 'pb-stock-change pb-num', dir: 'ltr' });

  const chartHigh = h('span', { class: 'pb-chart-stat pb-chart-stat--high pb-num', dir: 'ltr' });
  const chartLow = h('span', { class: 'pb-chart-stat pb-chart-stat--low pb-num', dir: 'ltr' });
  const chartCanvas = h('canvas', {
    width: 224,
    height: 70,
    class: 'pb-chart-canvas',
    role: 'img',
    'aria-label': t('chartAria', { ticker: app.selected }),
  });
  const legendPriceEl = h('span', { class: 'pb-legend-item' });
  const legendIndexEl = h('span', { class: 'pb-legend-item' },
    h('span', { class: 'pb-legend-line pb-legend-line--dash', 'aria-hidden': 'true' }),
    t('chartLegendIndex'),
  );
  const positionEl = h('div', { class: 'pb-position' });
  const driverEl = h('div', { class: 'pb-driver' });
  const fundamentalsEl = h('div', { class: 'pb-fundamentals' });
  const rangeEl = h('div', { class: 'pb-range', role: 'img' });

  const qtyDecrease = h('button', {
    type: 'button',
    class: 'pb-step-btn',
    'aria-label': t('decreaseQty'),
    onclick: () => changeQty(-1),
  }, '−');
  const qtyValue = h('span', { class: 'pb-qty-value pb-num', dir: 'ltr', 'aria-live': 'polite' });
  const qtyIncrease = h('button', {
    type: 'button',
    class: 'pb-step-btn',
    'aria-label': t('increaseQty'),
    onclick: () => changeQty(1),
  }, '+');

  const makeChip = (label, ariaLabel, handler, extraClass = '') => {
    const attrs = { type: 'button', class: `pb-chip${extraClass ? ` ${extraClass}` : ''}`, onclick: handler };
    if (ariaLabel) attrs['aria-label'] = ariaLabel;
    return h('button', attrs, label);
  };
  const chips = {
    one: makeChip('1', '', () => setQty(1)),
    five: makeChip('5', '', () => setQty(5)),
    ten: makeChip('10', '', () => setQty(10)),
    max: makeChip(t('chipMax'), t('chipMaxAria'), () => setQtyMax(), 'pb-chip--max'),
    all: makeChip(t('chipAll'), t('chipAllAria'), () => setQtyAll(), 'pb-chip--all'),
  };
  const qtyMeta = h('p', { class: 'pb-order-meta pb-num' });
  const buyBtn = h('button', { type: 'button', class: 'pb-btn pb-btn-buy pb-order-btn', onclick: () => handleBuy() });
  const sellBtn = h('button', { type: 'button', class: 'pb-btn pb-btn-sell pb-order-btn', onclick: () => handleSell() });

  const panel = h(
    'section',
    { class: 'pb-card pb-stock-card' },
    h(
      'div',
      { class: 'pb-stock-head' },
      h(
        'div',
        { class: 'pb-stock-ident' },
        stockBadge,
        h('div', { class: 'pb-stock-titles' }, stockName, stockDesc),
      ),
      h('div', { class: 'pb-stock-quote' }, stockPrice, stockChange),
    ),
    h('div', { class: 'pb-chart-wrap' }, chartCanvas),
    h('div', { class: 'pb-chart-legend' }, legendPriceEl, legendIndexEl, h('span', { class: 'pb-chart-highlow' }, chartHigh, chartLow)),
    positionEl,
    h(
      'div',
      { class: 'pb-order' },
      h(
        'div',
        { class: 'pb-order-top' },
        h(
          'div',
          { class: 'pb-qty' },
          h('span', { class: 'pb-label' }, t('qtyLabel')),
          h('div', { class: 'pb-stepper' }, qtyDecrease, qtyValue, qtyIncrease),
        ),
        h('div', { class: 'pb-chips' }, chips.one, chips.five, chips.ten, chips.max, chips.all),
      ),
      qtyMeta,
      h('div', { class: 'pb-order-actions' }, buyBtn, sellBtn),
    ),
    driverEl,
    fundamentalsEl,
    rangeEl,
  );

  Object.assign(els, {
    stockPanel: panel,
    stockBadge,
    stockName,
    stockDesc,
    stockPrice,
    stockChange,
    chartHigh,
    chartLow,
    chartCanvas,
    legendPriceEl,
    positionEl,
    driverEl,
    fundamentalsEl,
    rangeEl,
    qtyValue,
    qtyDecrease,
    qtyIncrease,
    chips,
    qtyMeta,
    buyBtn,
    sellBtn,
  });
  return panel;
}

function openGame(run) {
  stopScene();
  closeAllDialogs();
  hideToast();
  setScreen('game');
  app.run = run;
  if (!STOCK_BY_ID[app.selected]) app.selected = 'PIXL';
  if (!Number.isFinite(app.qty) || app.qty < 1) app.qty = 1;

  const els = {};
  setupGameDom(els);
  app.els = els;
  window.scrollTo(0, 0);

  const scene = createSceneRenderer(els.sceneCanvas, { reducedMotion });
  app.scene = scene;
  app.chartCanvas = els.chartCanvas;
  updateGameUI();
  scene.start();
}

function setupGameDom(els) {
  const topbarSound = h('button', {
    type: 'button',
    class: 'pb-icon-btn',
    'data-sound-toggle': '',
    'data-sound-style': 'icon',
    'aria-label': soundLabel(),
    'aria-pressed': String(settings.sound),
    onclick: () => toggleSound(),
  }, '♪');
  const topbar = h(
    'header',
    { class: 'pb-topbar' },
    h(
      'button',
      { type: 'button', class: 'pb-topbar-brand', 'aria-label': t('backToHome'), onclick: () => { tap(); goHome(); } },
      pixelIcon(HOME_ARROW_SVG, 'pb-topbar-mark'),
      h('span', { class: 'pb-topbar-title', lang: 'en' }, 'PIXEL BROKER'),
    ),
    h(
      'div',
      { class: 'pb-topbar-actions' },
      h('button', {
        type: 'button',
        class: 'pb-icon-btn pb-icon-help',
        'aria-label': t('howToPlay'),
        onclick: () => { tap(); openHowTo({ mode: 'info' }); },
      }, '?'),
      topbarSound,
    ),
  );

  const hudCash = h('strong', { class: 'pb-hud-value pb-num', dir: 'ltr' });
  const hudWorth = h('strong', { class: 'pb-hud-value pb-num', dir: 'ltr' });
  const hudDay = h('strong', { class: 'pb-hud-value pb-num', dir: 'ltr' });
  const hudGoal = h('span', { class: 'pb-progress-label' });
  const hudGoalHit = h('span', { class: 'pb-goal-hit', hidden: true }, t('hudGoalHit'));
  const progressFill = h('span', { class: 'pb-progress-fill' });
  const progressTrack = h('div', { class: 'pb-progress-track', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': '100' }, progressFill);
  const hud = h(
    'section',
    { class: 'pb-hud' },
    h(
      'div',
      { class: 'pb-hud-stats' },
      h('div', { class: 'pb-hud-cell' }, h('span', { class: 'pb-label' }, t('hudCash')), hudCash),
      h('div', { class: 'pb-hud-cell pb-hud-cell--main' }, h('span', { class: 'pb-label' }, t('hudNetWorth')), hudWorth),
      h('div', { class: 'pb-hud-cell pb-hud-cell--day' }, h('span', { class: 'pb-label' }, t('hudDay')), hudDay),
    ),
    h('div', { class: 'pb-progress' }, h('div', { class: 'pb-progress-top' }, hudGoal, hudGoalHit), progressTrack),
  );

  const sceneCanvas = h('canvas', {
    width: 256,
    height: 112,
    class: 'pb-scene-canvas',
    role: 'img',
    'aria-label': t('sceneAria'),
  });
  sceneCanvas.addEventListener('click', (event) => {
    if (!app.run || app.run.status !== 'playing') return;
    const ticker = app.scene?.hitTest(event.clientX, event.clientY);
    if (ticker) selectStock(ticker);
  });
  const sceneCard = h('section', { class: 'pb-scene-card' }, h('div', { class: 'pb-scene-wrap' }, sceneCanvas));

  const tileRefs = {};
  const watchButtons = STOCKS.map((stock) => {
    const priceEl = h('span', { class: 'pb-ticker-price pb-num', dir: 'ltr' });
    const chgEl = h('span', { class: 'pb-ticker-chg pb-num', dir: 'ltr' });
    const dot = h('span', { class: 'pb-ticker-dot pb-num', dir: 'ltr', hidden: true });
    const button = h(
      'button',
      {
        type: 'button',
        class: 'pb-ticker',
        style: `--ticker:${stock.color};--ticker-dark:${stock.dark}`,
        'aria-pressed': 'false',
        onclick: () => selectStock(stock.id),
      },
      h('span', { class: 'pb-ticker-id' }, stock.id),
      priceEl,
      chgEl,
      dot,
    );
    tileRefs[stock.id] = { button, priceEl, chgEl, dot };
    return button;
  });
  const watchlist = h('section', { class: 'pb-watchlist', role: 'group', 'aria-label': t('marketBoardAria') }, watchButtons);

  const newsEl = h('section', { class: 'pb-news-card', id: 'pb-news' });

  const stockPanel = buildStockPanel(els);

  const portfolioBody = h('div', { class: 'pb-portfolio-body' });
  const portfolioCard = h(
    'section',
    { class: 'pb-card pb-portfolio-card', 'aria-label': t('portfolioAria') },
    h('div', { class: 'pb-card-head' }, h('h2', { class: 'pb-card-title' }, t('portfolioTitle'))),
    portfolioBody,
  );

  const bellBtn = h('button', { type: 'button', class: 'pb-btn pb-btn-bell', id: 'pb-bell', onclick: () => handleRingBell() });
  const bellBar = h(
    'div',
    { class: 'pb-bell-bar' },
    h('div', { class: 'pb-bell-inner' },
      h('p', { class: 'pb-bell-sub' }, t('bellSub')),
      bellBtn,
    ),
  );

  const game = h(
    'div',
    { class: 'pb-game' },
    topbar,
    h(
      'main',
      { class: 'pb-game-main' },
      h('div', { class: 'pb-col pb-col--left' }, hud, sceneCard, watchlist, newsEl),
      h('div', { class: 'pb-col pb-col--right' }, stockPanel, portfolioCard),
    ),
    bellBar,
  );

  Object.assign(els, {
    sceneCanvas,
    newsEl,
    tileRefs,
    portfolioBody,
    bellBtn,
    progressFill,
    progressTrack,
    hudCash,
    hudWorth,
    hudDay,
    hudGoal,
    hudGoalHit,
  });

  render(root, game);
  updateSoundControls();
}

function updateHud() {
  const run = app.run;
  const els = app.els;
  const worth = netWorth(run);
  const hit = worth >= run.goal - 0.005;
  const pctValue = Math.round((worth / run.goal) * 100);
  els.hudCash.textContent = money(run.cash);
  els.hudWorth.textContent = money(worth);
  els.hudWorth.classList.toggle('is-goal', hit);
  els.hudDay.textContent = t('hudDayValue', { day: plainFormat.format(run.day), days: plainFormat.format(run.days) });
  els.hudGoal.textContent = t('hudGoal', { amount: money0(run.goal) });
  els.hudGoalHit.hidden = !hit;
  els.progressFill.style.width = `${clamp(pctValue, 0, 100)}%`;
  els.progressTrack.setAttribute('aria-valuenow', String(clamp(pctValue, 0, 100)));
  els.progressTrack.setAttribute('aria-label', t('progressAria', { percent: plainFormat.format(Math.max(0, pctValue)) }));
}

function updateNews() {
  const run = app.run;
  const container = app.els.newsEl;
  const item = run.news;
  if (!item) {
    container.replaceChildren();
    return;
  }
  const { head, body } = newsText(item);
  const toneClass = item.kind === 'rumor' ? 'is-rumor' : item.tone > 0 ? 'is-up' : item.tone < 0 ? 'is-down' : 'is-neutral';
  const children = [
    h(
      'div',
      { class: 'pb-news-top' },
      h('span', { class: 'pb-wire-signal', 'aria-hidden': 'true' }),
      h('h2', { class: 'pb-news-title' }, t('wireTitle')),
      h('span', { class: `pb-badge ${toneClass}` }, newsBadge(item)),
    ),
    h('h3', { class: 'pb-news-headline' }, head),
    h('p', { class: 'pb-news-body' }, body),
  ];
  if (run.day % DIVIDEND_EVERY === 0) {
    children.push(
      h(
        'p',
        { class: 'pb-dividend-note' },
        h('span', { class: 'pb-dividend-tag' }, t('dividendDayBadge')),
        ' ',
        h('span', null, t('dividendNotice', {
          brew: priceText(STOCK_BY_ID.BREW.dividend),
          grid: priceText(STOCK_BY_ID.GRID.dividend),
        })),
      ),
    );
  }
  container.replaceChildren(...children);
}

function updateWatchlist() {
  const run = app.run;
  for (const stock of STOCKS) {
    const ref = app.els.tileRefs[stock.id];
    const price = run.prices[stock.id];
    const change = dayChangePct(run, stock.id);
    const owned = run.positions[stock.id].shares;
    const selected = app.selected === stock.id;
    ref.button.classList.toggle('is-selected', selected);
    ref.button.classList.toggle('is-up', change > 0.0005);
    ref.button.classList.toggle('is-down', change < -0.0005);
    ref.button.setAttribute('aria-pressed', String(selected));
    ref.priceEl.textContent = priceText(price);
    ref.chgEl.textContent = signedPct(change);
    ref.dot.hidden = owned <= 0;
    if (owned > 0) ref.dot.textContent = owned > 999 ? '999+' : plainFormat.format(owned);
    ref.button.setAttribute(
      'aria-label',
      owned > 0
        ? t('stockAriaOwned', { ticker: stock.id, price: money(price), change: signedPct(change), n: plainFormat.format(owned) })
        : t('stockAria', { ticker: stock.id, price: money(price), change: signedPct(change) }),
    );
  }
}

function updateStockPanel() {
  const run = app.run;
  const els = app.els;
  const stock = STOCK_BY_ID[app.selected];
  const price = run.prices[stock.id];
  const change = dayChangePct(run, stock.id);
  const snap = positionOf(run, stock.id);
  const playing = run.status === 'playing';

  els.stockPanel.style.setProperty('--stock-color', stock.color);
  els.stockPanel.style.setProperty('--stock-light', stock.light);
  els.stockPanel.style.setProperty('--stock-dark', stock.dark);
  els.stockBadge.textContent = stock.id;
  els.stockName.textContent = stock.name;
  els.stockDesc.textContent = `${t(`stock_${stock.id.toLowerCase()}Desc`)} · ${t(`sector_${stock.sector}`)}`;
  els.stockPrice.textContent = money(price);
  els.stockChange.textContent = signedPct(change);
  els.stockChange.className = `pb-stock-change pb-num ${changeClass(change)}`;

  drawChart(els.chartCanvas, { history: run.history, ticker: stock.id, trades: run.trades, days: run.days });
  els.chartCanvas.setAttribute('aria-label', t('chartAria', { ticker: stock.id }));
  const series = run.history.map((point) => point.prices[stock.id]);
  els.chartHigh.textContent = t('chartHigh', { value: priceText(Math.max(...series)) });
  els.chartLow.textContent = t('chartLow', { value: priceText(Math.min(...series)) });
  els.legendPriceEl.replaceChildren(
    h('span', { class: 'pb-legend-line', style: `background:${stock.light}` }),
    `${stock.id} ${t('legendPrice')}`,
  );

  // Why the stock moved at the most recent close.
  const lastReason = run.dayReport?.reasons?.[stock.id];
  if (run.dayReport && lastReason) {
    const lastChange = run.dayReport.changes?.[stock.id] ?? 0;
    els.driverEl.setAttribute(
      'aria-label',
      `${t('whyMovedLabel')}: ${t('driverLine', { change: signedPct(lastChange), reason: reasonText(lastReason) })}`,
    );
    els.driverEl.replaceChildren(
      h('span', { class: 'pb-label' }, t('whyMovedLabel')),
      h(
        'p',
        { class: 'pb-driver-text' },
        h('span', { class: `pb-driver-change pb-num ${changeClass(lastChange)}`, dir: 'ltr' }, signedPct(lastChange)),
        h('span', { class: 'pb-driver-sep', 'aria-hidden': 'true' }, '·'),
        h('span', { class: 'pb-driver-reason' }, reasonText(lastReason)),
      ),
    );
  } else {
    els.driverEl.removeAttribute('aria-label');
    els.driverEl.replaceChildren(
      h('span', { class: 'pb-label' }, t('whyMovedLabel')),
      h('p', { class: 'pb-driver-text pb-driver-text--muted' }, t('driverPending')),
    );
  }

  // Real-stock style fundamentals.
  const stats = stockStats(run, stock.id);
  const fundamentals = [
    [t('statMarketCap'), compactMoney(stats.marketCap)],
    [t('statPE'), oneDecimal(stats.pe)],
    [t('statEPS'), priceText(stats.eps)],
    [t('statYield'), yieldText(stats.dividendYieldPct)],
    [t('statBeta'), twoDecimals(stats.beta)],
    [t('statVolume'), compactCount(stats.volume)],
  ];
  els.fundamentalsEl.replaceChildren(
    ...fundamentals.map(([label, value]) =>
      h('div', { class: 'pb-fund' },
        h('span', { class: 'pb-label' }, label),
        h('strong', { class: 'pb-fund-value pb-num', dir: 'ltr' }, value),
      ),
    ),
  );
  els.rangeEl.setAttribute('aria-label', `${t('range52w')}: ${priceText(stats.low52)} – ${priceText(stats.high52)}`);
  els.rangeEl.replaceChildren(
    h('span', { class: 'pb-label pb-range-label' }, t('range52w')),
    h('span', { class: 'pb-range-val pb-num', dir: 'ltr' }, priceText(stats.low52)),
    h('span', { class: 'pb-range-bar', 'aria-hidden': 'true' },
      h('span', { class: 'pb-range-fill', style: `width:${stats.rangePct}%` }),
      h('span', { class: 'pb-range-marker', style: `inset-inline-start:${stats.rangePct}%` }),
    ),
    h('span', { class: 'pb-range-val pb-num', dir: 'ltr' }, priceText(stats.high52)),
  );

  if (snap.shares === 0) {
    els.positionEl.replaceChildren(h('span', { class: 'pb-position-empty' }, t('noPosition')));
  } else {
    els.positionEl.replaceChildren(
      h('span', { class: 'pb-pos-item' }, h('b', null, t('sharesLabel')), ' ', h('span', { class: 'pb-num', dir: 'ltr' }, plainFormat.format(snap.shares))),
      h('span', { class: 'pb-pos-item' }, h('b', null, t('avgCostLabel')), ' ', h('span', { class: 'pb-num', dir: 'ltr' }, priceText(snap.avgCost))),
      h('span', { class: 'pb-pos-item' }, h('b', null, t('valueLabel')), ' ', h('span', { class: 'pb-num', dir: 'ltr' }, money(snap.value))),
      h('span', { class: `pb-pos-item pb-pnl ${changeClass(snap.pnl)}` }, h('b', null, t('pnlLabel')), ' ', h('span', { class: 'pb-num', dir: 'ltr' }, signedMoney(snap.pnl))),
    );
  }

  const buyMax = maxBuy(run, stock.id);
  const owned = snap.shares;
  const maxQty = Math.max(1, buyMax, owned);
  app.qty = clamp(Math.round(Number(app.qty) || 1), 1, maxQty);

  els.qtyValue.textContent = plainFormat.format(app.qty);
  els.qtyDecrease.disabled = !playing || app.qty <= 1;
  els.qtyIncrease.disabled = !playing || app.qty >= maxQty;
  els.chips.one.disabled = !playing || maxQty < 1;
  els.chips.five.disabled = !playing || maxQty < 5;
  els.chips.ten.disabled = !playing || maxQty < 10;
  els.chips.max.disabled = !playing || buyMax <= 0;
  els.chips.all.disabled = !playing || owned <= 0;

  const chipPairs = [['one', 1], ['five', 5], ['ten', 10], ['max', buyMax], ['all', owned]];
  for (const [key, value] of chipPairs) {
    const active = value > 0 && app.qty === value && (key !== 'max' || buyMax > 0) && (key !== 'all' || owned > 0);
    els.chips[key].classList.toggle('is-active', active);
    els.chips[key].setAttribute('aria-pressed', String(active));
  }

  els.qtyMeta.textContent = `${t('maxBuyShort', { n: plainFormat.format(buyMax) })} · ${t('ownedShort', { n: plainFormat.format(owned) })}`;

  const buyCost = round2(price * app.qty);
  const sellAmount = round2(price * app.qty);
  const canBuy = playing && app.qty >= 1 && app.qty <= buyMax;
  const canSell = playing && app.qty >= 1 && app.qty <= owned;
  els.buyBtn.disabled = !canBuy;
  els.sellBtn.disabled = !canSell;
  els.buyBtn.textContent = t('buyButton', { amount: money(buyCost) });
  els.sellBtn.textContent = t('sellButton', { amount: money(sellAmount) });
  els.buyBtn.setAttribute('aria-label', t('buyAria', { qty: plainFormat.format(app.qty), ticker: stock.id, amount: money(buyCost) }));
  els.sellBtn.setAttribute('aria-label', t('sellAria', { qty: plainFormat.format(app.qty), ticker: stock.id, amount: money(sellAmount) }));
}

function updatePortfolio() {
  const run = app.run;
  const body = app.els.portfolioBody;
  const total = netWorth(run);
  const held = holdingsValue(run);
  const indexReturn = currentIndex(run) - 100;
  const ownReturn = ((total - run.startCash) / run.startCash) * 100;
  const stats = [
    [t('cashStat'), money(run.cash), ''],
    [t('holdingsStat'), money(held), ''],
    [t('indexStat'), signedPct(indexReturn), changeClass(indexReturn)],
    [t('returnStat'), signedPct(ownReturn), changeClass(ownReturn)],
  ];
  const summary = h(
    'div',
    { class: 'pb-portfolio-stats' },
    stats.map(([label, value, cls]) =>
      h('div', { class: 'pb-stat' },
        h('span', { class: 'pb-label' }, label),
        h('strong', { class: `pb-stat-value pb-num ${cls}`.trim(), dir: 'ltr' }, value),
      ),
    ),
  );

  const rows = [];
  for (const stock of STOCKS) {
    const snap = positionOf(run, stock.id);
    if (snap.shares <= 0) continue;
    const selected = app.selected === stock.id;
    rows.push(
      h(
        'button',
        {
          type: 'button',
          class: `pb-holding${selected ? ' is-selected' : ''}`,
          style: `--ticker:${stock.color}`,
          'aria-label': t('portfolioRowAria', {
            ticker: stock.id,
            shares: plainFormat.format(snap.shares),
            value: money(snap.value),
            pnl: signedMoney(snap.pnl),
          }),
          onclick: () => selectStock(stock.id),
        },
        h('span', { class: 'pb-holding-id' },
          h('span', { class: 'pb-holding-ticker' }, stock.id),
          h('span', { class: 'pb-holding-shares pb-num', dir: 'ltr' }, t('sharesShort', { n: plainFormat.format(snap.shares) })),
        ),
        h('span', { class: 'pb-holding-value pb-num', dir: 'ltr' }, money(snap.value)),
        h('span', { class: `pb-holding-pnl pb-num ${changeClass(snap.pnl)}`, dir: 'ltr' }, `${signedMoney(snap.pnl)} (${signedPct(snap.pnlPct)})`),
      ),
    );
  }

  body.replaceChildren(
    summary,
    h('h3', { class: 'pb-subhead' }, t('holdingsLabel')),
    rows.length ? h('div', { class: 'pb-holdings' }, rows) : h('p', { class: 'pb-empty' }, t('noHoldings')),
  );
}

function updateBell() {
  const run = app.run;
  const active = run.status === 'playing';
  const finalDay = run.day >= run.days;
  app.els.bellBtn.textContent = finalDay
    ? t('finalBell', { day: plainFormat.format(run.day) })
    : t('ringBell', { day: plainFormat.format(run.day) });
  app.els.bellBtn.disabled = !active;
  app.els.bellBtn.classList.toggle('is-final', finalDay);
}

function updateGameUI() {
  const run = app.run;
  if (!run || app.screen !== 'game' || !app.els.stockPanel) return;
  updateHud();
  updateNews();
  updateWatchlist();
  updateStockPanel();
  updatePortfolio();
  updateBell();

  const changes = Object.fromEntries(STOCK_IDS.map((id) => [id, dayChangePct(run, id)]));
  if (app.scene) {
    app.scene.setData({
      mode: 'game',
      prices: run.prices,
      initialPrices: run.initialPrices,
      changes,
      selected: app.selected,
      day: run.day,
      days: run.days,
      status: run.status,
      phase: clamp((run.day - 0.55) / run.days, 0, 1),
      rain: false,
      showBroker: true,
      tape: true,
    });
  }
}

// ---------------------------------------------------------------------------
// Result screen
// ---------------------------------------------------------------------------

function buildConfetti() {
  const colors = ['#ffd23f', '#ff5d8f', '#5ee6c3', '#a78bfa', '#5ee6a8', '#fff4c9'];
  const wrap = h('div', { class: 'pb-confetti', 'aria-hidden': 'true' });
  for (let index = 0; index < 26; index += 1) {
    const left = (index * 37 + 11) % 100;
    const delay = ((index * 13) % 17) / 10;
    const duration = 2.2 + ((index * 7) % 13) / 10;
    const color = colors[index % colors.length];
    const size = index % 4 === 0 ? 8 : 5;
    wrap.append(
      h('span', {
        class: 'pb-confetti-bit',
        style: `left:${left}%;background:${color};width:${size}px;height:${size * 1.5}px;animation-delay:${delay}s;animation-duration:${duration}s;`,
      }),
    );
  }
  return wrap;
}

function showResult(run, newlyUnlocked) {
  stopScene();
  closeAllDialogs();
  hideToast();
  setScreen('result');
  const result = run.result;
  const scenarioId = run.scenarioId;
  const nextId = nextScenarioId(scenarioId);
  const allClear = SCENARIO_IDS.every((id) => deskProgress(profile, id).bestStars >= 1);
  const won = result.won;

  const sceneCanvas = h('canvas', { width: 256, height: 112, class: 'pb-result-canvas', 'aria-hidden': 'true' });
  const hero = h(
    'div',
    { class: 'pb-result-hero' },
    sceneCanvas,
    won && !reducedMotion ? buildConfetti() : null,
  );

  const statItems = [
    [t('resultProfitLabel'), signedMoney(result.profit), changeClass(result.profit)],
    [t('resultReturnLabel'), signedPct(result.returnPct), changeClass(result.returnPct)],
    [t('resultIndexLabel'), signedPct(result.indexReturnPct), changeClass(result.indexReturnPct)],
    [t('resultBestTradeLabel'), money(result.bestTrade), ''],
    [t('resultDividendsLabel'), money(result.dividends), ''],
    [t('resultTradesLabel'), plainFormat.format(result.trades), ''],
  ];

  const banners = [];
  if (won && allClear) banners.push(h('p', { class: 'pb-result-banner pb-result-banner--gold' }, t('resultAllClear')));
  else if (won && nextId && newlyUnlocked) {
    banners.push(h('p', { class: 'pb-result-banner pb-result-banner--gold' }, t('resultNextUnlocked', { desk: deskName(nextId) })));
  }

  const actions = [];
  if (won && nextId) {
    actions.push(
      h('div', { class: 'pb-result-actions' },
        h('button', {
          type: 'button',
          class: 'pb-btn pb-btn-primary pb-result-primary',
          onclick: () => { tap(); startDesk(nextId, { skipIntro: true }); },
        }, t('resultNextDesk', { desk: deskName(nextId) })),
        h('button', {
          type: 'button',
          class: 'pb-btn pb-btn-secondary',
          onclick: () => { tap(); goHome(); },
        }, t('resultHome')),
      ),
      h('button', {
        type: 'button',
        class: 'pb-text-btn',
        onclick: () => { tap(); startDesk(scenarioId, { skipIntro: true }); },
      }, t('resultReplay')),
    );
  } else {
    actions.push(
      h('div', { class: 'pb-result-actions' },
        h('button', {
          type: 'button',
          class: 'pb-btn pb-btn-primary pb-result-primary',
          onclick: () => { tap(); startDesk(scenarioId, { skipIntro: true }); },
        }, t('resultReplay')),
        h('button', {
          type: 'button',
          class: 'pb-btn pb-btn-secondary',
          onclick: () => { tap(); goHome(); },
        }, t('resultHome')),
      ),
    );
  }

  const card = h(
    'div',
    { class: `pb-result-card ${won ? 'is-win' : 'is-lose'}` },
    hero,
    h(
      'div',
      { class: 'pb-result-body' },
      h('p', { class: `pb-kicker ${won ? 'is-gold' : ''}` }, t(won ? 'resultWinKicker' : 'resultLoseKicker')),
      h('h1', { class: 'pb-result-title' }, t(won ? 'resultWinTitle' : 'resultLoseTitle')),
      won ? starRow(result.stars, t('resultStarsAria', { n: plainFormat.format(result.stars) })) : null,
      h('p', { class: 'pb-result-text' }, t(won ? 'resultWinBody' : 'resultLoseBody', {
        start: money(result.startCash),
        final: money(result.finalNetWorth),
        goal: money0(result.goal),
      })),
      h(
        'div',
        { class: 'pb-result-final' },
        h('span', { class: 'pb-label' }, t('resultFinalLabel')),
        h('strong', { class: 'pb-result-worth pb-num', dir: 'ltr' }, money(result.finalNetWorth)),
      ),
      banners,
      h(
        'div',
        { class: 'pb-result-stats' },
        statItems.map(([label, value, cls]) =>
          h('div', { class: 'pb-result-stat' },
            h('span', { class: 'pb-label' }, label),
            h('strong', { class: `pb-result-stat-value pb-num ${cls}`.trim(), dir: 'ltr' }, value),
          ),
        ),
      ),
      actions,
    ),
  );

  const resultScreen = h('div', { class: 'pb-result' }, h('main', { class: 'pb-result-wrap' }, card));
  render(root, resultScreen);
  window.scrollTo(0, 0);

  const changes = Object.fromEntries(STOCK_IDS.map((id) => [id, dayChangePct(run, id)]));
  const scene = createSceneRenderer(sceneCanvas, { reducedMotion });
  scene.setData({
    ...HOME_SCENE,
    mode: 'result',
    prices: run.prices,
    initialPrices: run.initialPrices,
    changes,
    selected: null,
    day: run.days,
    days: run.days,
    status: won ? 'won' : 'lost',
    phase: won ? 0.16 : 0.94,
    rain: !won,
    showBroker: true,
    tape: true,
  });
  scene.start();
  app.scene = scene;
  audio.play(won ? 'win' : 'lose');
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function startSeeded(scenarioId, seed) {
  if (!SCENARIO_BY_ID[scenarioId]) return;
  closeAllDialogs();
  if (!profile.seenIntro) {
    profile = markIntroSeen(profile);
    writeStored('profile', profile);
  }
  const run = createRun({ scenarioId, seed });
  activeRun = run;
  writeStored('activeRun', run);
  app.selected = 'PIXL';
  app.qty = 1;
  openGame(run);
}

// Debug/test handle used by the browser smoke test and screenshot script.
window.__pixelBroker = {
  app,
  startDesk,
  startSeeded,
  goHome,
  selectStock,
  handleBuy,
  handleSell,
  handleRingBell,
  getState: () => app.run,
  getActiveRun: () => activeRun,
  getProfile: () => profile,
};

renderHome();
