import { createI18n, h, header, host, openSheet, prefs, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  DAYS_PER_YEAR,
  TICK_MS,
  advance,
  ageInYears,
  bestLevelFor,
  evilGain,
  expense,
  eyeRebirthRequirement,
  happiness,
  income,
  isItemActive,
  isJob,
  itemCategories,
  itemExpense,
  items,
  jobCategories,
  knightGoal,
  jobs,
  lifespan,
  meetsRequirement,
  missing,
  newGame,
  nextLocked,
  rebirth,
  requiredAge,
  restore,
  selectJob,
  selectProperty,
  selectSkill,
  shortNumber,
  skillCategories,
  skillEffect,
  skills,
  splitCoins,
  timeWarpMultiplier,
  toggleItem,
  togglePause,
  toggleWarp,
  trainingFor,
  xpBreakdown,
  xpGain,
  xpRequired,
} from './engine.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const AUTOSAVE_MS = 3000;
const FRAME_MS = 200;
/** At most this much real time is caught up at once (after the app was in the background). */
const MAX_CATCH_UP_MS = 20 * 60 * 1000;

const store = await openStore({ schema: 1, keys: ['game', 'automation'] });
const state = {
  game: restore(await store.get('game')),
  automation: { autoPromote: false, autoLearn: false, ...((await store.get('automation')) || {}) },
  tab: prefs.get('knight.tab', 'jobs'),
  revision: 0,
};
let lastTick = performance.now();
let lastSave = performance.now();
let signature = '';
let updaters = [];

const root = document.getElementById('app');
const name = (id) => t(`name.${id}`);

// MARK: - Saving and time

async function save() {
  lastSave = performance.now();
  await store.set('game', state.game);
}

function step(now = performance.now()) {
  const elapsed = Math.min(now - lastTick, MAX_CATCH_UP_MS);
  const ticks = Math.floor(elapsed / TICK_MS);
  if (ticks < 1) return;
  lastTick = now - ((now - lastTick) % TICK_MS);
  const before = state.game.unlocked;
  state.game = advance(state.game, ticks, state.automation);
  announceUnlocks(before, state.game.unlocked);
}

function announceUnlocks(before, after) {
  if (before === after || !Object.keys(before).length) return;
  const fresh = Object.keys(after).filter((id) => !before[id] && (jobs[id] || skills[id]));
  if (fresh.length) toast(t('newUnlock', { name: fresh.map(name).join(', ') }));
}

/** Applies a player action right away, then redraws. */
function act(update) {
  step();
  const next = update(state.game);
  if (next === state.game) return false;
  state.game = next;
  frame(true);
  save();
  return true;
}

// MARK: - Small views

function coinsView(value) {
  return h(
    'span',
    { class: 'coins' },
    splitCoins(value).map(({ id, amount }) =>
      h('span', { class: `coin ${id}`, title: t(id) }, shortNumber(amount), h('span', { class: 'mk-visually-hidden' }, ` ${t(id)}`)),
    ),
  );
}

/** Keeps a node's contents in step with the game on every frame. */
function live(tag, attrs, compute) {
  const node = h(tag, attrs);
  const update = () => {
    const value = compute();
    if (value instanceof Node) node.replaceChildren(value);
    else if (node.textContent !== String(value)) node.textContent = String(value);
  };
  update();
  updaters.push(update);
  return node;
}

function bar(compute, color) {
  const fill = h('span', { class: 'bar-fill', style: color ? `background:${color}` : null });
  const node = h('div', { class: 'bar', 'aria-hidden': 'true' }, fill);
  const update = () => {
    const share = Math.max(0, Math.min(1, compute()));
    fill.style.width = `${(share * 100).toFixed(1)}%`;
  };
  update();
  updaters.push(update);
  return node;
}

function requirementText(id) {
  const parts = missing(state.game, id).map((part) => {
    if (part.kind === 'age') return t('reqAge', { n: part.value });
    if (part.kind === 'evil') return t('reqShadow', { n: shortNumber(part.value) });
    if (part.kind === 'coins') return t('reqCoins', { value: splitCoins(part.value).map((c) => `${shortNumber(c.amount)} ${t(c.id)}`).join(' ') });
    return `${t('reqTask', { task: name(part.task), n: part.value })} (${part.have}/${part.value})`;
  });
  return h(
    'li',
    { class: 'locked' },
    h('span', { class: 'lock', 'aria-hidden': 'true' }, '🔒'),
    h('span', null,
      h('strong', { class: 'unlock-name' }, name(id)),
      parts.join(' · ')),
  );
}

const statLabel = (id) => t(`stat.${(skills[id] || items[id]).stat}`);

// MARK: - Status

function adventure() {
  const { job, skill } = state.game.life;
  const category = jobs[job].category;
  const outfit = category === 'Military' ? 'guard' : category === 'The Arcane Association' ? 'mage'
    : job === 'Beggar' ? 'road' : 'work';
  const quest = !state.game.settings.paused && !state.automation.autoLearn && knightGoal(state.game);
  return h('section', { class: 'adventure' },
    h('div', { class: 'valley' },
      h('img', { class: 'adventurer', src: `hero.svg#${outfit}`, alt: '' }),
      h('div', { class: 'identity' }, h('strong', null, name(job)),
        live('span', null, () => t('level', { n: trainingFor(state.game, job).level })))),
    quest ? questView(quest, skill) : null);
}

function questView({ job, task, level }, skill) {
  const training = task && (isJob(task) || skill === task);
  const action = !task ? 'join' : isJob(task) ? 'onDuty' : training ? 'training' : 'train';
  return h('div', { class: 'quest' },
    h('div', null,
      h('strong', null, t('path')),
      h('p', null, task ? t('firstQuest', { job: name(job) }) : t('earned')),
      task && live('small', null, () => `${name(task)} · ${trainingFor(state.game, task).level} / ${level}`)),
    h('button', { type: 'button', disabled: training, onclick: () =>
      act((s) => task ? selectSkill(s, task) : selectJob(s, job)) },
      t(action, { job: name(job), skill: task ? name(task) : '' })));
}

function statusView() {
  const g = () => state.game;
  const paused = state.game.settings.paused;
  const ended = state.game.life.days >= lifespan(state.game);
  return [
    h(
      'div',
      { class: 'topbar' },
      h(
        'div',
        { class: 'top-age' },
        live('strong', null, () => {
          const days = g().life.days;
          const age = ageInYears(days);
          return t('ageDay', { age, day: Math.floor(days - age * DAYS_PER_YEAR) });
        }),
        live('span', { class: 'mk-row-detail' }, () => t('lifespanYears', { n: ageInYears(lifespan(g())) })),
      ),
      h(
        'div',
        { class: 'top-coins' },
        h('span', { class: 'balance' }, h('span', { class: 'mk-visually-hidden' }, `${t('balance')}: `), live('span', null, () => coinsView(g().life.coins))),
        h(
          'span',
          { class: 'net' },
          h('span', { class: 'mk-visually-hidden' }, `${t('netPerDay')}: `),
          live('span', null, () => {
            const net = income(g()) - expense(g());
            return h('span', { class: net >= 0 ? 'plus' : 'minus' }, net >= 0 ? '+' : '−', coinsView(Math.abs(net)), ` ${t('slashDay')}`);
          }),
        ),
      ),
      h(
        'button',
        {
          type: 'button',
          class: `mk-button ${paused ? '' : 'secondary'} pause`,
          'aria-pressed': paused ? 'true' : 'false',
          onclick: () => act(togglePause),
        },
        paused ? `▶ ${t('play')}` : `❚❚ ${t('pause')}`,
      ),
    ),
    !ended && adventure(),
    ended
      ? h(
          'div',
          { class: 'mk-card ended', role: 'alert' },
          h('strong', null, t('lifespanReached')),
          h('p', null, t('lifespanReachedHelp')),
          state.game.unlocked['Rebirth tab']
            ? h('button', { type: 'button', class: 'mk-button', onclick: () => switchTab('amulet') }, t('amulet'))
            : null,
        )
      : null,
    h(
      'div',
      { class: 'mk-card current' },
      currentTask('job'),
      currentTask('skill'),
      h(
        'div',
        { class: 'stats-row' },
        live('span', { class: 'stat happy' }, () => `😊 ${t('happinessStat')} ×${happiness(g()).toFixed(1)}`),
        state.game.unlocked['Evil info'] ? live('span', { class: 'stat shadow' }, () => `🌙 ${t('shadowStat')} ${g().legacy.evil.toFixed(1)}`) : null,
        state.game.unlocked['Time warping info']
          ? h(
              'button',
              { type: 'button', class: 'mk-chip warp', 'aria-pressed': state.game.settings.timeWarp ? 'true' : 'false', onclick: () => act(toggleWarp) },
              live('span', null, () => `⏳ ×${timeWarpMultiplier(g()).toFixed(2)}`),
            )
          : null,
      ),
    ),
  ];
}

function currentTask(kind) {
  const id = kind === 'job' ? state.game.life.job : state.game.life.skill;
  const option = kind === 'job' ? 'autoPromote' : 'autoLearn';
  const color = (kind === 'job' ? jobs[id] : skills[id]) && groupColor(id);
  return h(
    'div',
    { class: 'current-task' },
    h(
      'div',
      { class: 'current-head' },
      h('span', { class: 'mk-row-detail' }, t(kind === 'job' ? 'currentJob' : 'currentSkill')),
      state.game.unlocked.Automation
        ? h(
            'label',
            { class: 'auto', title: t(`${option}Help`) },
            h('input', {
              type: 'checkbox',
              checked: state.automation[option],
              onchange: (event) => {
                state.automation = { ...state.automation, [option]: event.target.checked };
                store.set('automation', state.automation);
                frame(true);
              },
            }),
            t(option),
          )
        : null,
    ),
    h(
      'div',
      { class: 'current-name' },
      h('span', { 'aria-hidden': 'true' }, (jobs[id] || skills[id]).icon),
      h('strong', null, name(id)),
      live('span', { class: 'mk-row-detail' }, () => t('level', { n: trainingFor(state.game, id).level })),
      live('span', { class: 'xp' }, () =>
        `${Math.floor(100 * trainingFor(state.game, id).xp / xpRequired(state.game, id))}%`),
    ),
    bar(() => trainingFor(state.game, id).xp / xpRequired(state.game, id), color),
  );
}

function groupColor(id) {
  const entry = jobs[id] || skills[id] || items[id];
  return entry ? categoryColor(entry.category) : null;
}
const COLORS = {
  'Common work': '#55a630',
  Military: '#e63946',
  'The Arcane Association': '#c71585',
  Fundamentals: '#6d6fa3',
  Combat: '#ff704d',
  Magic: '#9b6fb3',
  'Dark magic': '#a33b4b',
  Properties: '#219ebc',
  Misc: '#b56576',
};
const categoryColor = (category) => COLORS[category] || 'var(--accent)';

// MARK: - Jobs and skills

function taskRow(id) {
  const job = isJob(id);
  const active = job ? state.game.life.job === id : state.game.life.skill === id;
  const color = groupColor(id);
  const select = () => act((s) => (job ? selectJob(s, id) : selectSkill(s, id)));
  return h(
    'li',
    { class: `task${active ? ' active' : ''}`, style: `--group:${color}` },
    h(
      'button',
      { type: 'button', class: 'task-main', 'aria-pressed': active ? 'true' : 'false', onclick: select },
      h(
        'span',
        { class: 'task-title' },
        h('span', { class: 'task-icon', 'aria-hidden': 'true' }, (jobs[id] || skills[id]).icon),
        h('span', { class: 'task-name' }, name(id)),
        live('span', { class: 'task-level' }, () => t('level', { n: trainingFor(state.game, id).level })),
      ),
      bar(() => trainingFor(state.game, id).xp / xpRequired(state.game, id), color),
      live('span', { class: 'task-detail' }, () => {
        const gain = t('xpPerDay', { value: shortNumber(xpGain(state.game, id)) });
        if (job) return h('span', null, coinsView(income(state.game, id)), ` ${t('slashDay')} · ${gain}`);
        return `×${skillEffect(state.game, id).toFixed(2)} ${statLabel(id)} · ${gain}`;
      }),
    ),
    h('button', { type: 'button', class: 'info', 'aria-label': t('xpWhy'), onclick: () => showTask(id) }, 'ⓘ'),
  );
}

function taskList(categories) {
  return Object.entries(categories).map(([category, ids]) => {
    if (!meetsRequirement(state.game, category) && !state.game.unlocked[category]) return null;
    const open = ids.filter((id) => state.game.unlocked[id] || meetsRequirement(state.game, id));
    const next = nextLocked(state.game, ids);
    return h(
      'section',
      { class: 'mk-section group', style: `--group:${categoryColor(category)}` },
      h('h2', null, t(`group.${category}`)),
      h('ul', { class: 'tasks' }, open.map(taskRow), next && !open.includes(next) ? requirementText(next) : null),
    );
  });
}

function showTask(id) {
  const s = state.game;
  const breakdown = xpBreakdown(s, id);
  const { level, xp } = trainingFor(s, id);
  const row = (label, value) => h('div', { class: 'mk-row' }, h('span', { class: 'mk-row-main' }, label), h('span', { class: 'mk-row-value' }, value));
  const sourceName = (source) => (source === 'evil' ? t('xpShadow') : name(source));
  openSheet({
    title: name(id),
    cancel: t('close'),
    body: h(
      'div',
      { class: 'sheet' },
      h('p', null, t(`tip.${id}`)),
      h(
        'div',
        { class: 'mk-list' },
        row(t('levelLong', { n: level }), t('xpLeft', { value: shortNumber(Math.max(0, xpRequired(s, id) - xp)) })),
        bestLevelFor(s, id) > 0 ? row(t('best', { n: bestLevelFor(s, id) }), '') : null,
      ),
      h('h3', null, t('xpWhy')),
      h(
        'div',
        { class: 'mk-list' },
        row(t('xpBase'), `${breakdown.base} XP`),
        breakdown.rebirth !== 1 ? row(t('xpRebirth'), `×${breakdown.rebirth.toFixed(2)}`) : null,
        row(t('xpHappiness'), `×${breakdown.happiness.toFixed(2)}`),
        breakdown.happinessSources.map((m) => row(`  · ${sourceName(m.id)}`, `×${m.multiplier.toFixed(2)}`)),
        breakdown.modifiers.map((m) => row(sourceName(m.id), `×${m.multiplier.toFixed(2)}`)),
        row(h('strong', null, t('xpTotal')), h('strong', null, t('xpPerDay', { value: shortNumber(breakdown.total) }))),
      ),
    ),
  });
}

// MARK: - Shop

function shopRow(id) {
  const property = items[id].slot === 'property';
  const active = isItemActive(state.game, id);
  const select = () => {
    const ok = act((s) => (property ? selectProperty(s, id) : toggleItem(s, id)));
    if (!ok && !active) toast(t('cantAfford'));
  };
  return h(
    'li',
    { class: `task item${active ? ' active' : ''}`, style: `--group:${groupColor(id)}` },
    h(
      'button',
      { type: 'button', class: 'task-main', role: property ? 'radio' : 'checkbox', 'aria-checked': active ? 'true' : 'false', onclick: select },
      h(
        'span',
        { class: 'task-title' },
        h('span', { class: `check ${property ? 'radio' : 'box'}`, 'aria-hidden': 'true' }),
        h('span', { class: 'task-icon', 'aria-hidden': 'true' }, items[id].icon),
        h('span', { class: 'task-name' }, name(id)),
      ),
      live('span', { class: 'task-detail' }, () => {
        const cost = itemExpense(state.game, id);
        const affordable = active || state.game.life.coins >= cost;
        return h(
          'span',
          { class: affordable ? '' : 'short' },
          `×${items[id].effect.toFixed(1)} ${statLabel(id)} · `,
          coinsView(cost),
          ` ${t('slashDay')}`,
        );
      }),
    ),
    h('button', { type: 'button', class: 'info', 'aria-label': name(id), onclick: () => showItem(id) }, 'ⓘ'),
  );
}

function showItem(id) {
  openSheet({ title: name(id), cancel: t('close'), body: h('div', { class: 'sheet' }, h('p', null, t(`tip.${id}`))) });
}

function shopView() {
  return Object.entries(itemCategories).map(([category, ids]) => {
    const open = ids.filter((id) => state.game.unlocked[id] || meetsRequirement(state.game, id));
    const next = nextLocked(state.game, ids);
    return h(
      'section',
      { class: 'mk-section group', style: `--group:${categoryColor(category)}` },
      h('h2', null, t(`group.${category}`)),
      h('ul', { class: 'tasks', role: category === 'Properties' ? 'radiogroup' : null }, open.map(shopRow), next && !open.includes(next) ? requirementText(next) : null),
    );
  });
}

// MARK: - Amulet

function milestone(age, title, icon, ...body) {
  return h(
    'li',
    { class: 'milestone' },
    h('span', { class: 'milestone-icon', 'aria-hidden': 'true' }, icon),
    h('div', null, h('div', { class: 'milestone-head' }, h('h3', null, title), h('span', { class: 'mk-row-detail' }, t('ageN', { n: age }))), body),
  );
}

function amuletView() {
  const u = state.game.unlocked;
  const eyeAge = requiredAge(state.game, eyeRebirthRequirement);
  return h(
    'ol',
    { class: 'mk-card milestones' },
    milestone(25, t('amulet1Title'), '🪙', h('p', null, t('amulet1'))),
    u['Rebirth note 1']
      ? milestone(45, t('amulet2Title'), '🌀', h('p', null, t('amulet2')), u['Rebirth note 2'] ? null : h('p', { class: 'mk-note' }, t('amulet2Next', { n: eyeAge })))
      : null,
    u['Rebirth note 2']
      ? milestone(
          eyeAge,
          t('amulet3Title'),
          '👁️',
          h('p', null, t('amulet3')),
          h('p', { class: 'mk-note' }, t('amulet3Detail')),
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button',
              onclick: () => {
                if (!window.confirm(t('amulet3Confirm'))) return;
                newLife(false);
              },
            },
            t('amulet3Button'),
          ),
        )
      : null,
    u['Rebirth note 3']
      ? milestone(
          200,
          t('amulet4Title'),
          '🌙',
          h('p', null, t('amulet4')),
          live('p', { class: 'mk-note' }, () => t('amulet4Detail', { n: evilGain(state.game).toFixed(1) })),
          h(
            'button',
            {
              type: 'button',
              class: 'mk-button shadow-button',
              onclick: () => {
                if (!window.confirm(t('amulet4Confirm'))) return;
                newLife(true);
              },
            },
            t('amulet4Button'),
          ),
        )
      : null,
  );
}

function newLife(shadow) {
  if (act((s) => rebirth(s, shadow))) {
    state.revision += 1;
    toast(t('bornAgain'));
    switchTab('jobs');
  }
}

// MARK: - More

function moreView() {
  const { rebirths } = state.game.legacy;
  return [
    h(
      'section',
      { class: 'mk-section' },
      h('h2', null, t('howToPlay')),
      h('div', { class: 'mk-card help' }, ['help1', 'help2', 'help3', 'help4'].map((key) => h('p', null, t(key)))),
    ),
    rebirths.eye + rebirths.evil > 0
      ? h(
          'section',
          { class: 'mk-section' },
          h('h2', null, t('lives')),
          h('div', { class: 'mk-card' }, h('p', null, t('livesDetail', { eye: rebirths.eye, evil: rebirths.evil }))),
        )
      : null,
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
              state.automation = { autoPromote: false, autoLearn: false };
              await store.set('automation', state.automation);
              await save();
              toast(t('resetDone'));
              switchTab('jobs');
            },
          },
          t('resetButton'),
        ),
      ),
    ),
    h('p', { class: 'mk-note credit' }, t('credit'), ' ', h('a', { href: 'https://github.com/ihtasham42/progress-knight' }, t('source'))),
  ];
}

// MARK: - Layout

function tabs() {
  const list = [
    { id: 'jobs', label: t('jobs') },
    { id: 'skills', label: t('skills') },
    state.game.unlocked.Shop ? { id: 'shop', label: t('shop') } : null,
    state.game.unlocked['Rebirth tab'] ? { id: 'amulet', label: t('amulet') } : null,
    { id: 'more', label: t('more') },
  ].filter(Boolean);
  if (!list.some((item) => item.id === state.tab)) state.tab = 'jobs';
  return list;
}

function switchTab(id) {
  state.tab = id;
  prefs.set('knight.tab', id);
  frame(true);
  window.scrollTo(0, 0);
}

function tabView() {
  if (state.tab === 'skills') return taskList(skillCategories);
  if (state.tab === 'shop') return shopView();
  if (state.tab === 'amulet') return amuletView();
  if (state.tab === 'more') return moreView();
  return taskList(jobCategories);
}

/** What decides the page's structure; when it changes the page is rebuilt. */
function structure() {
  const s = state.game;
  const unlockedNow = Object.keys(s.unlocked).length;
  return [
    state.tab,
    state.revision,
    unlockedNow,
    s.life.job,
    knightGoal(s)?.task,
    s.life.skill,
    s.life.property,
    s.life.items.join(','),
    s.settings.paused,
    s.settings.timeWarp,
    s.life.days >= lifespan(s),
    state.automation.autoPromote,
    state.automation.autoLearn,
  ].join('|');
}

function frame(force = false) {
  const next = structure();
  if (force || next !== signature) {
    signature = next;
    updaters = [];
    const list = tabs();
    render(
      root,
      header(t('title'), t('subtitle')),
      statusView(),
      !state.game.unlocked.Farmer && !state.game.settings.paused
        ? h('p', { class: 'lesson' }, t('working')) : null,
      segments(list, state.tab, switchTab, t('sections')),
      h('div', { class: 'tab' }, tabView()),
    );
    return;
  }
  for (const update of updaters) update();
}

function loop() {
  step();
  frame();
  if (performance.now() - lastSave >= AUTOSAVE_MS) save();
}

frame(true);
host.ready();
setInterval(loop, FRAME_MS);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') {
    step();
    save();
  } else {
    loop();
  }
});
window.addEventListener('pagehide', () => {
  step();
  save();
});
