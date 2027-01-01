import { createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { createDetector } from './detector.js';
import {
  ACHIEVEMENTS,
  RESEARCH,
  UPGRADES,
  WORKERS,
  buyUpgrade,
  checkAchievements,
  collide,
  dataPerSecond,
  formatDuration,
  formatNumber,
  fundingPerSecond,
  hire,
  infoStatus,
  markRead,
  newGame,
  research,
  researchVisible,
  restore,
  staff,
  tick,
  upgradeVisible,
  workerVisible,
} from './collider.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const SAVE_MS = 10000;
const MAX_CATCH_UP_S = 20 * 60;
const reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

const store = await openStore({ schema: 1, keys: ['game'] });
const state = {
  game: restore(await store.get('game')),
  tab: prefs.get('collider.tab', 'research'),
};
let lastTick = Date.now();
let lastSave = Date.now();
let signature = '';
let updaters = [];
let detector = null;

const root = document.getElementById('app');
const n = formatNumber;

// MARK: - Saving, time and awards

async function save() {
  lastSave = Date.now();
  await store.set('game', state.game);
}

function award() {
  const { state: next, fresh } = checkAchievements(state.game);
  state.game = next;
  if (fresh.length) toast(t('awardEarned', { name: awardName(ACHIEVEMENTS.find((a) => a.id === fresh[fresh.length - 1])) }));
}

function step() {
  const now = Date.now();
  const seconds = Math.min(Math.floor((now - lastTick) / 1000), MAX_CATCH_UP_S);
  if (seconds < 1) return;
  lastTick += seconds * 1000;
  if (now - lastTick > 1000) lastTick = now;
  const before = state.game.lab.data;
  state.game = tick(state.game, seconds);
  award();
  if (detector && state.game.lab.data > before && dataPerSecond(state.game) > 0) {
    detector.burst(Math.min(2 + Math.ceil(staff(state.game) / 5), 20));
  }
}

function act(update) {
  const next = update(state.game);
  if (next === state.game) return false;
  state.game = next;
  award();
  frame(true);
  save();
  return true;
}

// MARK: - Live values

function live(tag, attrs, compute) {
  const node = h(tag, attrs);
  const update = () => {
    const value = String(compute());
    if (node.textContent !== value) node.textContent = value;
  };
  update();
  updaters.push(update);
  return node;
}

/** A button whose enabled state follows the game. */
function actionButton(label, enabled, onclick, extra = {}) {
  const button = h('button', { type: 'button', class: 'mk-button action', onclick, ...extra }, label);
  const update = () => {
    button.disabled = !enabled();
  };
  update();
  updaters.push(update);
  return button;
}

// MARK: - Text helpers

function effectText(upgrade) {
  const [kind, target] = upgrade.targets[0];
  const many = upgrade.targets.length > 1;
  const value = upgrade.factor ? upgrade.factor : n(upgrade.constant);
  if (kind === 'lab') return t(upgrade.factor ? 'effectClickTimes' : 'effectClickPlus', { n: value });
  if (kind === 'worker') {
    if (many) return t('effectAllWorkersTimes', { n: value });
    return t(upgrade.factor ? 'effectWorkerTimes' : 'effectWorkerPlus', { who: t(`worker.${target}`), n: value });
  }
  if (many) return t('effectAllResearchTimes', { n: value });
  return t(upgrade.factor ? 'effectResearchTimes' : 'effectResearchPlus', { what: t(`research.${target}`), n: value });
}

const upgradeTitle = (u) => u.title || t(`upgrade.${u.id}`);
const upgradeInfo = (u) => t(`upgradeInfo.${u.kind || u.id}`);

function awardName(a) {
  if (!a) return '';
  if (a.kind === 'research') return t(a.threshold === 1 ? 'award.research1' : 'award.research', { name: t(`research.${a.target}`), n: a.threshold });
  if (a.kind === 'worker') return t(a.threshold === 1 ? 'award.worker1' : 'award.worker', { name: t(`worker.${a.target}`), n: a.threshold });
  if (a.property === 'clicks' && a.threshold === 1) return t('award.clicks1');
  return t(`award.${a.property}`, { n: n(a.threshold) });
}

// MARK: - Top

function resources() {
  const g = () => state.game;
  const tile = (label, value, rate, cls) =>
    h('div', { class: `resource ${cls}` }, h('span', { class: 'resource-label' }, label), live('strong', null, value), rate ? live('span', { class: 'resource-rate' }, rate) : null);
  return h(
    'div',
    { class: 'resources', role: 'group', 'aria-label': t('title') },
    tile(t('data'), () => n(g().lab.data), () => t('perSecond', { value: n(dataPerSecond(g())) }), 'data'),
    tile(t('funding'), () => n(g().lab.money), () => t('perSecond', { value: n(fundingPerSecond(g())) }), 'funding'),
    tile(t('reputation'), () => n(g().lab.reputation), null, 'reputation'),
  );
}

function detectorCard() {
  const canvas = h('canvas', { class: 'detector-canvas', 'aria-hidden': 'true' });
  const floats = h('div', { class: 'floats', 'aria-hidden': 'true' });
  const meter = h('progress', { 'aria-hidden': 'true' });
  const hint = h('div', { class: 'first-goal' },
    live('span', { role: 'status' }, () => {
      const { cost, level } = state.game.research[RESEARCH[0].id];
      const data = Math.floor(state.game.lab.data);
      meter.max = cost;
      meter.value = data;
      meter.hidden = level > 0;
      if (level) return t('hireHelp');
      return data >= cost ? t('ready') : t('firstGoal', { data, cost });
    }),
    meter,
  );
  updaters.push(() => {
    hint.hidden = staff(state.game) > 0;
  });
  const button = h(
    'button',
    {
      type: 'button',
      class: 'detector',
      'aria-label': t('detectorLabel'),
      onclick: (event) => {
        const amount = state.game.lab.detector;
        state.game = collide(state.game);
        award();
        if (detector) detector.burst();
        const rect = button.getBoundingClientRect();
        const x = event.clientX ? event.clientX - rect.left : rect.width / 2;
        const y = event.clientY ? event.clientY - rect.top : rect.height / 2;
        const float = h('span', { class: 'float', style: `left:${x}px;top:${y}px` }, `+${n(amount)}`);
        floats.append(float);
        setTimeout(() => float.remove(), 800);
        frame();
      },
    },
    canvas,
    floats,
  );
  queueMicrotask(() => {
    const gap = getComputedStyle(document.documentElement).getPropertyValue('--detector-gap').trim() || '#0b1322';
    detector = createDetector(canvas, { surface: () => gap, reducedMotion });
  });
  return h(
    'section',
    { class: 'mk-card detector-card' },
    button,
    h(
      'div',
      { class: 'detector-meta' },
      live('span', { class: 'per-click' }, () => t('perClick', { value: n(state.game.lab.detector) })),
      h('button', { type: 'button', class: 'link', onclick: () => showArticle('detector') }, t('whatIsDetector')),
    ),
    hint,
  );
}

// MARK: - Research

function showArticle(id) {
  const article = t(`article.${id}`);
  const level = id === 'detector' ? Infinity : state.game.research[id].level;
  const sections = article.sections.filter((s) => (s.level || 0) <= level);
  const next = article.sections.find((s) => (s.level || 0) > level);
  const links = article.links.filter((l) => (l.level || 0) <= level);
  if (id !== 'detector') act((g) => markRead(g, id));
  openSheet({
    title: id === 'detector' ? t('whatIsDetector') : t(`research.${id}`),
    cancel: t('close'),
    body: h(
      'article',
      { class: 'article' },
      h('p', { class: 'lead' }, article.lead),
      sections.map((s) => [s.title ? h('h3', null, s.title) : null, s.body.map((p) => h('p', null, p)), s.list ? h('ul', null, s.list.map((item) => h('li', null, item))) : null]),
      next ? h('p', { class: 'mk-note more' }, t('moreAtLevel', { n: next.level })) : null,
      links.length ? [h('h3', null, t('resources')), h('ul', { class: 'links' }, links.map((l) => h('li', null, h('a', { href: l.url }, l.label))))] : null,
    ),
  });
}

function researchRow(spec) {
  const id = spec.id;
  const r = () => state.game.research[id];
  const { unread, latest } = infoStatus(state.game, id);
  return h(
    'li',
    { class: 'row' },
    h('span', { class: 'badge research', 'aria-hidden': 'true' }, spec.symbol),
    h(
      'div',
      { class: 'row-main' },
      h('div', { class: 'row-title' }, h('strong', null, t(`research.${id}`)), live('span', { class: 'level' }, () => t('level', { n: r().level }))),
      h('p', { class: 'row-detail' }, t(`researchInfo.${id}`)),
      h(
        'div',
        { class: 'row-actions' },
        actionButton(
          live('span', null, () => `${t('research')} · ${t('costData', { value: n(r().cost) })}`),
          () => state.game.lab.data >= r().cost,
          () => {
            const before = state.game.research[id].level;
            act((g) => research(g, id));
            if (before === 0) showArticle(id);
          },
          { 'aria-label': `${t('research')}: ${t(`research.${id}`)}` },
        ),
        live('span', { class: 'gain' }, () => t('plusReputation', { value: n(r().reputation) })),
        latest > 0
          ? h('button', { type: 'button', class: 'link read', onclick: () => showArticle(id) }, t('readMore'), unread ? h('span', { class: 'new' }, t('newInfo')) : null)
          : null,
      ),
    ),
  );
}

function researchView() {
  const visible = RESEARCH.filter((r) => researchVisible(state.game, r.id));
  const next = RESEARCH.find((r) => !researchVisible(state.game, r.id));
  return [
    h('p', { class: 'mk-note' }, t('researchHelp')),
    h(
      'ul',
      { class: 'rows' },
      visible.map(researchRow),
      next ? h('li', { class: 'row hidden-row' }, t('hiddenResearch', { value: n(Math.ceil(state.game.research[next.id].cost * 0.5)) })) : null,
    ),
  ];
}

// MARK: - Hiring

function workerRow(spec) {
  const id = spec.id;
  const w = () => state.game.workers[id];
  return h(
    'li',
    { class: 'row' },
    h('span', { class: 'badge worker', 'aria-hidden': 'true' }, live('span', null, () => n(w().hired))),
    h(
      'div',
      { class: 'row-main' },
      h('div', { class: 'row-title' }, h('strong', null, t(`worker.${id}`)), live('span', { class: 'level' }, () => t('hiredCount', { n: n(w().hired) }))),
      h('p', { class: 'row-detail' }, t(`workerInfo.${id}`)),
      h(
        'div',
        { class: 'row-actions' },
        actionButton(
          live('span', null, () => t('costFunding', { value: n(w().cost) })),
          () => state.game.lab.money >= w().cost,
          () => act((g) => hire(g, id)),
          { 'aria-label': `${t('hire')}: ${t(`worker.${id}`)}` },
        ),
        live('span', { class: 'gain' }, () => t('eachRate', { value: n(w().rate) })),
      ),
    ),
  );
}

function hireView() {
  const visible = WORKERS.filter((w) => workerVisible(state.game, w.id));
  const next = WORKERS.find((w) => !workerVisible(state.game, w.id));
  return [
    h('p', { class: 'mk-note' }, t('hireHelp')),
    h(
      'ul',
      { class: 'rows' },
      visible.map(workerRow),
      next ? h('li', { class: 'row hidden-row' }, t('hiddenWorker', { value: n(Math.ceil(state.game.workers[next.id].cost * 0.5)) })) : null,
    ),
  ];
}

// MARK: - Upgrades

function upgradeRow(u) {
  return h(
    'li',
    { class: 'row' },
    h('span', { class: 'badge upgrade', 'aria-hidden': 'true' }),
    h(
      'div',
      { class: 'row-main' },
      h('div', { class: 'row-title' }, h('strong', null, upgradeTitle(u))),
      h('p', { class: 'row-detail' }, upgradeInfo(u)),
      h('p', { class: 'effect' }, effectText(u)),
      h(
        'div',
        { class: 'row-actions' },
        actionButton(t('costFunding', { value: n(u.cost) }), () => state.game.lab.money >= u.cost, () => act((g) => buyUpgrade(g, u.id)), {
          'aria-label': `${t('buy')}: ${upgradeTitle(u)}`,
        }),
      ),
    ),
  );
}

function upgradesView() {
  const visible = UPGRADES.filter((u) => upgradeVisible(state.game, u)).sort((a, b) => a.cost - b.cost);
  return [
    h('p', { class: 'mk-note' }, t('upgradesHelp')),
    visible.length ? h('ul', { class: 'rows' }, visible.map(upgradeRow)) : h('div', { class: 'mk-empty' }, t('noUpgrades')),
  ];
}

// MARK: - Awards and lab

function awardsView() {
  const earned = ACHIEVEMENTS.filter((a) => a.id in state.game.achievements).sort((a, b) => state.game.achievements[b.id] - state.game.achievements[a.id]);
  const groups = new Map();
  for (const a of ACHIEVEMENTS) {
    const key = `${a.kind}:${a.target}:${a.property}`;
    if (!(a.id in state.game.achievements) && !groups.has(key)) groups.set(key, a);
  }
  const upcoming = [...groups.values()].filter((a) => a.kind === 'lab' || (a.kind === 'research' ? researchVisible(state.game, a.target) : workerVisible(state.game, a.target)));
  return [
    h('p', { class: 'awards-progress' }, t('awardsProgress', { n: earned.length, total: ACHIEVEMENTS.length })),
    h(
      'div',
      { class: 'progress', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(ACHIEVEMENTS.length), 'aria-valuenow': String(earned.length) },
      h('span', { style: `width:${((earned.length / ACHIEVEMENTS.length) * 100).toFixed(1)}%` }),
    ),
    h(
      'ul',
      { class: 'mk-list awards' },
      upcoming.map((a) =>
        h('li', { class: 'mk-row locked' }, h('span', { class: 'mk-row-main' }, h('span', { class: 'award-mark', 'aria-hidden': 'true' }), awardName(a)), h('span', { class: 'mk-row-detail' }, t('awardLocked'))),
      ),
      earned.map((a) =>
        h('li', { class: 'mk-row' }, h('span', { class: 'mk-row-main' }, h('span', { class: 'award-mark', 'aria-hidden': 'true' }), awardName(a)), h('span', { class: 'mk-row-detail' }, formatDuration(state.game.achievements[a.id]))),
      ),
    ),
  ];
}

function labView() {
  const lab = () => state.game.lab;
  const stat = (label, compute) => h('div', { class: 'mk-row' }, h('span', { class: 'mk-row-main' }, label), live('span', { class: 'mk-row-value' }, compute));
  return [
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('stats')),
      h(
        'div',
        { class: 'mk-list' },
        stat(t('statClicks'), () => n(lab().clicks)),
        stat(t('statDataCollected'), () => n(lab().dataCollected)),
        stat(t('statDataSpent'), () => n(lab().dataSpent)),
        stat(t('statMoneyCollected'), () => n(lab().moneyCollected)),
        stat(t('statMoneySpent'), () => n(lab().moneySpent)),
        stat(t('statStaff'), () => n(staff(state.game))),
        stat(t('statTime'), () => formatDuration(lab().time)),
      ),
    ),
    h('section', { class: 'mk-section' }, h('h2', null, t('howToPlay')), h('div', { class: 'mk-card help' }, ['help1', 'help2', 'help3', 'help4'].map((k) => h('p', null, t(k))))),
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('resetTitle')),
      h(
        'div',
        { class: 'mk-card' },
        h('p', { class: 'mk-note' }, t('resetHelp')),
        h(
          'button',
          {
            type: 'button',
            class: 'mk-button danger block',
            onclick: async () => {
              if (!window.confirm(t('resetConfirm'))) return;
              state.game = newGame();
              await save();
              toast(t('resetDone'));
              switchTab('research');
            },
          },
          t('resetButton'),
        ),
      ),
    ),
    h('p', { class: 'mk-note credit' }, t('credit'), ' ', h('a', { href: 'https://github.com/particle-clicker/particle-clicker' }, t('source'))),
  ];
}

// MARK: - Layout

const TABS = ['research', 'hire', 'upgrades', 'awards', 'lab'];

function switchTab(id) {
  state.tab = id;
  prefs.set('collider.tab', id);
  frame(true);
}

function tabView() {
  if (state.tab === 'hire') return hireView();
  if (state.tab === 'upgrades') return upgradesView();
  if (state.tab === 'awards') return awardsView();
  if (state.tab === 'lab') return labView();
  return researchView();
}

function structure() {
  const g = state.game;
  return [
    state.tab,
    RESEARCH.map((r) => (researchVisible(g, r.id) ? (infoStatus(g, r.id).unread ? 2 : 1) + infoStatus(g, r.id).latest : 0)).join(''),
    WORKERS.map((w) => (workerVisible(g, w.id) ? 1 : 0)).join(''),
    state.tab === 'upgrades' ? UPGRADES.map((u) => (upgradeVisible(g, u) ? 1 : 0)).join('') : '',
    Object.keys(g.upgrades).length,
    state.tab === 'awards' ? Object.keys(g.achievements).length : '',
  ].join('|');
}

let mounted = null;

function frame(force = false) {
  const next = structure();
  if (!mounted) {
    // The resources bar and the detector stay; only the tab below is rebuilt.
    updaters = [];
    const tabsSlot = h('div');
    const content = h('div', { class: 'tab' });
    render(root, header(t('title'), t('subtitle')), resources(), detectorCard(), tabsSlot, content);
    mounted = { tabsSlot, content, fixed: updaters };
    signature = '';
  }
  if (force || next !== signature) {
    signature = next;
    updaters = [...mounted.fixed];
    mounted.tabsSlot.replaceChildren(
      segments(
        TABS.map((id) => ({ id, label: t(`tab${id[0].toUpperCase()}${id.slice(1)}`) })),
        state.tab,
        switchTab,
        t('sections'),
      ),
    );
    render(mounted.content, tabView());
    return;
  }
  for (const update of updaters) update();
}

frame(true);
host.ready();

setInterval(() => {
  step();
  frame();
  if (Date.now() - lastSave >= SAVE_MS) save();
}, 250);

window.addEventListener('resize', () => detector && detector.resize());
if (window.matchMedia) {
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => detector && detector.refresh());
}
document.addEventListener('visibilitychange', () => {
  step();
  if (document.visibilityState === 'hidden') save();
  else frame(true);
});
window.addEventListener('pagehide', save);
