/**
 * Borderfall — screens, HUD and persistence.
 *
 * The simulation lives in engine.js and the map drawing in render.js. This
 * module owns the document: the menu, setup, spawn picker, match HUD, sheets,
 * the fixed-tick loop, autosave and the report. No framework, no network.
 */

import { copyText, createI18n, h, host, prefs, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS, CAMPAIGNS } from './strings.js';
import { MAP_SIZES, MAP_TYPES, canSpawnAt, createRng, generateWorld, randomSeed, suggestSpawn } from './world.js';
import {
  BUILDINGS,
  BUILDING_CAPS,
  NUKE_TYPES,
  TICK_MS,
  activePlayerAttacks,
  answerAllianceRequest,
  areAllied,
  breakPlayerAlliance,
  buildAt,
  buildingAt,
  canLaunchNuke,
  canPlaceBuilding,
  canPlayerAttack,
  costFor,
  createGame,
  isComplete,
  landShare,
  launchPlayerNuke,
  maxTroopsFor,
  playerAllies,
  playerPendingRequest,
  populationOf,
  proposePlayerAlliance,
  retreatPlayerAttack,
  startPlayerAttack,
  expansionTarget,
  step,
  upgradeBuilding,
  upgradeCostFor,
  validateSave,
  winThreshold,
} from './engine.js';
import { createMapRenderer } from './render.js';
import {
  HAPTICS_KEY,
  THEME_KEY,
  actionButton,
  applyTheme,
  chipRow,
  clock,
  count,
  createHaptics,
  icon,
  mapThumbnail,
  openSheet,
  section,
  toggleRow,
  topBar,
} from './ui.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.title = t('title');

const root = document.getElementById('app');
const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
const store = await openStore({ schema: 1, keys: ['save', 'profile'] });
const haptics = createHaptics(prefs.get(HAPTICS_KEY, true));
const SAVE_VERSION = 1;

const DEFAULT_PROFILE = { version: 1, played: 0, wins: 0, losses: 0, bestTimeTicks: 0, campaigns: {} };
const DEFAULT_SETUP = {
  mode: 'custom',
  mapType: 'world',
  mapSize: 'medium',
  opponents: 5,
  difficulty: 'normal',
  speed: 1,
  startingGold: 75_000,
  nukes: true,
  alliances: true,
  naval: true,
  sandbox: false,
  unlimited: false,
  instantBuild: false,
  aggressiveAI: true,
  seed: 0,
};

function normalizeProfile(raw) {
  const profile = { ...DEFAULT_PROFILE, ...(raw || {}) };
  profile.campaigns = profile.campaigns && typeof profile.campaigns === 'object' ? profile.campaigns : {};
  for (const key of ['played', 'wins', 'losses', 'bestTimeTicks']) {
    profile[key] = Number.isFinite(profile[key]) ? profile[key] : 0;
  }
  return profile;
}

function normalizeSetup(raw) {
  const setup = { ...DEFAULT_SETUP, ...(raw || {}) };
  if (!MAP_TYPES[setup.mapType]) setup.mapType = 'world';
  if (!MAP_SIZES[setup.mapSize]) setup.mapSize = 'medium';
  setup.opponents = Math.max(0, Math.min(8, Math.round(Number(setup.opponents) || 0)));
  setup.difficulty = ['easy', 'normal', 'hard'].includes(setup.difficulty) ? setup.difficulty : 'normal';
  setup.speed = [0.7, 1, 1.5, 2].includes(Number(setup.speed)) ? Number(setup.speed) : 1;
  setup.startingGold = [25_000, 75_000, 200_000].includes(Number(setup.startingGold)) ? Number(setup.startingGold) : 75_000;
  setup.seed = Number.isFinite(setup.seed) && setup.seed > 0 ? setup.seed >>> 0 : randomSeed();
  return setup;
}

const app = {
  screen: 'home',
  themePref: prefs.get(THEME_KEY, 'system'),
  theme: 'light',
  save: null,
  profile: DEFAULT_PROFILE,
  game: null,
  renderer: null,
  setup: null,
  pending: null,
  previewWorld: null,
  previewKey: '',
  campaignThumbs: new Map(),
  mode: 'view',
  buildType: null,
  nukeType: 'atom',
  dockOpen: false,
  paused: false,
  autoPaused: false,
  speed: 1,
  raf: 0,
  sheet: null,
  sheetOpen: false,
  resultRecorded: false,
  lastStart: null,
  news: [],
  newsKey: '',
  alert: null,
  alertTimer: 0,
  hud: null,
  hudSignature: '',
  lastFrame: 0,
  minimapHandler: null,
  spawnSelection: -1,
  lastAttackListSignature: '',
  lastClaimAt: 0,
};

app.theme = applyTheme(app.themePref);

function setBodyScreen(name) {
  app.screen = name;
  document.body.dataset.screen = name;
}

function setScreen(name, node, { keepScroll = false } = {}) {
  const scroll = keepScroll ? window.scrollY : 0;
  setBodyScreen(name);
  render(root, node);
  if (keepScroll) requestAnimationFrame(() => window.scrollTo(0, scroll));
  else window.scrollTo(0, 0);
}

function stopLoop() {
  if (app.raf) cancelAnimationFrame(app.raf);
  app.raf = 0;
}

function destroyRenderer() {
  if (app.renderer) app.renderer.destroy();
  app.renderer = null;
}

function stopGame() {
  stopLoop();
  destroyRenderer();
  clearTimeout(app.alertTimer);
  app.game = null;
  app.gameNode = null;
  app.hud = null;
  if (app.minimapHandler) {
    app.minimapHandler.canvas.removeEventListener('click', app.minimapHandler.handler);
    app.minimapHandler = null;
  }
  app.mode = 'view';
  app.buildType = null;
  app.paused = false;
  app.dockOpen = false;
  app.news = [];
  setKeepAwake(false);
}

function closeSheet() {
  if (app.sheet) app.sheet.close();
  app.sheet = null;
  app.sheetOpen = false;
}

function openGameSheet(options) {
  closeSheet();
  const sheet = openSheet({
    ...options,
    onClose: (value) => {
      app.sheet = null;
      app.sheetOpen = false;
      if (options.onClose) options.onClose(value);
      maybeShowAllianceOffer();
    },
  });
  app.sheet = sheet;
  app.sheetOpen = true;
  return sheet;
}

function openModal(options) {
  const sheet = openSheet({
    ...options,
    onClose: (value) => {
      if (app.sheet === sheet) {
        app.sheet = null;
        app.sheetOpen = false;
      }
      if (options.onClose) options.onClose(value);
    },
  });
  app.sheet = sheet;
  app.sheetOpen = true;
  return sheet;
}

function setKeepAwake(enabled) {
  try {
    if (native?.capabilities?.includes('screen.keepAwake') && native.screen?.keepAwake) {
      const result = native.screen.keepAwake({ enabled: Boolean(enabled) });
      if (result && typeof result.catch === 'function') result.catch(() => {});
    }
  } catch {
    // A host without the operation simply keeps its normal behavior.
  }
}

function saveGame() {
  if (!app.game || app.game.phase === 'ended') return;
  const record = { version: SAVE_VERSION, savedAt: Date.now(), game: app.game };
  app.save = record;
  store.set('save', record).catch(() => {
    // Storage can be unavailable in private browsing; the match still runs.
  });
}

async function saveNow() {
  if (!app.game || app.game.phase === 'ended') return;
  await saveGameNow();
}

async function saveGameNow() {
  const record = { version: SAVE_VERSION, savedAt: Date.now(), game: app.game };
  app.save = record;
  try {
    await store.set('save', record);
  } catch {
    // Ignore quota and private-mode failures.
  }
}

async function discardSave() {
  app.save = null;
  try {
    await store.delete('save');
  } catch {
    // Nothing else to do.
  }
}

function updateProfile(result) {
  const profile = { ...app.profile, campaigns: { ...app.profile.campaigns } };
  profile.played += 1;
  if (result.outcome === 'victory') {
    profile.wins += 1;
    const time = result.atTick;
    profile.bestTimeTicks = profile.bestTimeTicks ? Math.min(profile.bestTimeTicks, time) : time;
    if (app.lastStart?.scenarioId) profile.campaigns[app.lastStart.scenarioId] = 'won';
  } else {
    profile.losses += 1;
  }
  app.profile = normalizeProfile(profile);
  store.set('profile', app.profile).catch(() => {});
}

// MARK: - Shared bits

function localizedName(player) {
  if (!player) return t('unknown');
  return player.isHuman ? t('yourRealm') : player.name;
}

function nameOf(game, id) {
  if (id === undefined || id === null || id < 0) return t('legendNeutral');
  return localizedName(game.players[id]);
}

function speedLabel(value) {
  if (value === 0.7) return t('speedRelaxed');
  if (value === 1.5) return t('speedFast');
  if (value === 2) return t('speedBlitz');
  return t('speedNormal');
}

function difficultyLabel(value) {
  if (value === 'easy') return t('difficultyEasy');
  if (value === 'hard') return t('difficultyHard');
  return t('difficultyNormal');
}

function mapTypeLabel(value) {
  const map = {
    world: 'mapWorld',
    pangaea: 'mapPangaea',
    archipelago: 'mapArchipelago',
    highlands: 'mapHighlands',
    steppe: 'mapSteppe',
    inlandSea: 'mapInlandSea',
  };
  return t(map[value] || 'mapWorld');
}

function mapSizeLabel(value) {
  const map = { duel: 'sizeDuel', small: 'sizeSmall', medium: 'sizeMedium', large: 'sizeLarge' };
  return t(map[value] || 'sizeMedium');
}

function buildingNameKey(type) {
  return { city: 'cityName', port: 'portName', factory: 'factoryName', defense: 'defenseName', silo: 'siloName' }[type] || 'cityName';
}

function buildingDescKey(type) {
  return { city: 'cityDesc', port: 'portDesc', factory: 'factoryDesc', defense: 'defenseDesc', silo: 'siloDesc' }[type] || 'cityDesc';
}

function buildingIcon(type) {
  return { city: 'city', port: 'port', factory: 'factory', defense: 'defense', silo: 'silo' }[type] || 'city';
}

function errorText(reason) {
  const map = {
    allied: 'alliedTarget',
    'not-border': 'notBorder',
    'no-port': 'noPort',
    'too-far': 'tooFar',
    own: 'ownLand',
    terrain: 'invalidTerrain',
    gold: 'goldShort',
    space: 'space',
    limit: 'limit',
    disabled: 'disabled',
    busy: 'busy',
    troops: 'troopsShort',
    phase: 'phase',
    range: 'outOfRange',
    'no-upgrade': 'noUpgrade',
    max: 'maxLevel',
    building: 'underConstruction',
    dead: 'defeatEliminated',
    'no-silo': 'noSilo',
  };
  return t(map[reason] || 'invalidTerrain');
}

function showHaptic(style = 'light') {
  haptics.play(style);
}

function rootScreen(content, className = '') {
  return h('div', { class: `bf-screen ${className}`.trim() }, content);
}

// MARK: - Home

function showHome() {
  closeSheet();
  stopGame();
  const saved = app.save;
  const savedGame = saved && saved.version === SAVE_VERSION && validateSave(saved.game).ok && saved.game.humanId >= 0 ? saved.game : null;
  const record = app.profile.wins || app.profile.losses
    ? t('recordLine', { wins: app.profile.wins, losses: app.profile.losses })
    : t('openSource');
  const best = app.profile.bestTimeTicks ? `${t('bestTime')} ${clock(app.profile.bestTimeTicks)}` : null;

  const continueCard = savedGame
    ? h(
        'button',
        {
          type: 'button',
          class: 'bf-continue',
          onclick: () => continueSavedGame(savedGame),
        },
        h('div', { class: 'bf-continue-copy' },
          h('span', { class: 'bf-kicker' }, t('continueMatch')),
          h('strong', null, savedGame.world.name),
          h('small', null, t('continueDetail', {
            map: mapTypeLabel(savedGame.world.type),
            land: Math.round(landShare(savedGame, savedGame.humanId)),
            time: clock(savedGame.tick),
          })),
        ),
        h('span', { class: 'bf-continue-arrow' }, '›'),
      )
    : null;

  const menu = [
    {
      id: 'quick',
      title: t('quickPlay'),
      hint: t('quickPlayHint'),
      iconName: 'attack',
      primary: true,
      action: () => openSetup('quick'),
    },
    {
      id: 'custom',
      title: t('customGame'),
      hint: t('customHint'),
      iconName: 'map',
      action: () => openSetup('custom'),
    },
    {
      id: 'campaign',
      title: t('campaign'),
      hint: t('campaignHint'),
      iconName: 'flag',
      action: showCampaigns,
    },
    {
      id: 'sandbox',
      title: t('sandbox'),
      hint: t('sandboxHint'),
      iconName: 'build',
      action: () => openSetup('sandbox'),
    },
  ];

  const node = h(
    'div',
    { class: 'bf-home' },
    h(
      'div',
      { class: 'bf-home-content' },
      h(
        'header',
        { class: 'bf-home-header' },
        h('h1', { class: 'bf-wordmark', 'aria-label': t('title') },
          t('wordmark'), h('span', null, t('wordmarkAccent')),
        ),
        h('div', { class: 'bf-front' },
          h('img', { src: 'kingdoms.svg', alt: '' }),
          h('span', null, t('ours')), h('span', null, t('theirs')),
        ),
        h('p', { class: 'bf-tagline' }, t('tagline')),
      ),
      continueCard,
      h(
        'nav',
        { class: 'bf-menu', 'aria-label': t('title') },
        menu.map((item) =>
          h(
            'button',
            {
              type: 'button',
              class: `bf-menu-item ${item.primary ? 'is-primary' : ''}`,
              onclick: item.action,
            },
            h('span', { class: 'bf-menu-icon' }, icon(item.iconName, 22)),
            h('span', { class: 'bf-menu-copy' }, h('strong', null, item.title), h('small', null, item.hint)),
            h('span', { class: 'bf-menu-arrow' }, '›'),
          ),
        ),
      ),
      h(
        'div',
        { class: 'bf-home-foot' },
        h('button', { type: 'button', class: 'bf-foot-link', onclick: showHowTo }, t('howToPlay')),
        h('button', { type: 'button', class: 'bf-foot-link', onclick: showSettings }, t('settings')),
        h('button', { type: 'button', class: 'bf-foot-link', onclick: showAbout }, t('about')),
      ),
      h(
        'div',
        { class: 'bf-record' },
        h('span', { class: 'bf-record-line' }, record),
        best ? h('span', { class: 'bf-record-best' }, best) : null,
      ),
      h('p', { class: 'bf-legal' }, t('inspiredBy'), ' ', t('notAffiliated')),
    ),
  );
  setScreen('home', node);
}

function continueSavedGame(game) {
  if (!validateSave(game).ok || game.phase === 'ended' || game.humanId < 0) {
    discardSave().then(showHome);
    toast(t('noSave'));
    return;
  }
  app.game = game;
  app.lastStart = startConfigFromGame(game);
  app.resultRecorded = false;
  app.speed = 1;
  showGameScreen({ resumed: true });
}

function startConfigFromGame(game) {
  const campaign = CAMPAIGNS.find((entry) => entry.id === game.config.scenarioId);
  return {
    ...game.config,
    mode: campaign ? 'campaign' : game.config.sandbox ? 'sandbox' : 'custom',
    seed: game.seed,
    aiNames: campaign ? campaign.aiNames : null,
    playerName: game.players[game.humanId]?.name || '',
    scenarioId: game.config.scenarioId || null,
  };
}

// MARK: - Campaign screen

function campaignThumb(campaign) {
  const key = `${campaign.id}:${app.theme}`;
  if (!app.campaignThumbs.has(key)) {
    app.campaignThumbs.set(key, generateWorld({ seed: campaign.seed, type: campaign.mapType, size: campaign.mapSize }));
  }
  return mapThumbnail(app.campaignThumbs.get(key), app.theme, 720, 'bf-campaign-thumb');
}

function showCampaigns() {
  closeSheet();
  stopGame();
  const done = CAMPAIGNS.filter((entry) => app.profile.campaigns[entry.id]).length;
  const node = rootScreen(
    h(
      'div',
      { class: 'bf-page' },
      topBar(t('campaign'), { onBack: showHome, backLabel: t('back') }),
      h('p', { class: 'bf-lede' }, t('campaignProgress', { done, total: CAMPAIGNS.length })),
      h(
        'div',
        { class: 'bf-campaign-list' },
        CAMPAIGNS.map((campaign, index) =>
          h(
            'button',
            {
              type: 'button',
              class: 'bf-campaign-card',
              onclick: () => showCampaignDetail(campaign),
            },
            h('div', { class: 'bf-campaign-art' }, campaignThumb(campaign), h('span', { class: 'bf-campaign-index' }, String(index + 1).padStart(2, '0'))),
            h(
              'div',
              { class: 'bf-campaign-copy' },
              h('span', { class: 'bf-kicker' }, t(campaign.eraKey)),
              h('strong', null, t(campaign.nameKey)),
              h('small', null, t(campaign.blurbKey)),
              h(
                'div',
                { class: 'bf-campaign-meta' },
                h('span', null, mapTypeLabel(campaign.mapType)),
                h('span', null, mapSizeLabel(campaign.mapSize)),
                h('span', null, difficultyLabel(campaign.difficulty)),
                app.profile.campaigns[campaign.id] ? h('span', { class: 'bf-won' }, t('campaignWon')) : null,
              ),
            ),
          ),
        ),
      ),
    ),
    'bf-page-screen',
  );
  setScreen('campaigns', node);
}

function showCampaignDetail(campaign) {
  const body = h(
    'div',
    { class: 'bf-stack' },
    h('div', { class: 'bf-campaign-hero' }, campaignThumb(campaign)),
    h('p', { class: 'bf-copy' }, t(campaign.blurbKey)),
    h(
      'div',
      { class: 'bf-meta-grid' },
      h('div', null, h('span', null, t('map')), h('strong', null, `${mapTypeLabel(campaign.mapType)} · ${mapSizeLabel(campaign.mapSize)}`)),
      h('div', null, h('span', null, t('opponents')), h('strong', null, t('opponentsValue', { n: campaign.opponents }))),
      h('div', null, h('span', null, t('scenarioDifficulty')), h('strong', null, difficultyLabel(campaign.difficulty))),
      h('div', null, h('span', null, t('rules')), h('strong', null, [
        campaign.nukes ? t('nukes') : null,
        campaign.naval ? t('naval') : null,
        campaign.alliances ? t('alliances') : null,
      ].filter(Boolean).join(' · '))),
    ),
    h('p', { class: 'bf-note' }, t('campaignFixed')),
  );
  openModal({
    title: t(campaign.nameKey),
    body,
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      {
        label: t('beginCampaign'),
        kind: 'primary',
        iconName: 'flag',
        onClick: () => {
          openSpawn({
            mode: 'campaign',
            mapType: campaign.mapType,
            mapSize: campaign.mapSize,
            opponents: campaign.opponents,
            difficulty: campaign.difficulty,
            speed: 1,
            startingGold: campaign.startingGold,
            nukes: campaign.nukes,
            alliances: campaign.alliances,
            naval: campaign.naval,
            sandbox: false,
            unlimited: false,
            instantBuild: false,
            aggressiveAI: true,
            seed: campaign.seed,
            scenarioId: campaign.id,
            aiNames: campaign.aiNames,
            playerName: t(campaign.nameKey),
          });
        },
      },
    ],
  });
}

// MARK: - Help / settings / about

function showHowTo() {
  const body = h(
    'div',
    { class: 'bf-stack bf-howto' },
    [
      t('howTo1'), t('howTo2'), t('howTo3'), t('howTo4'),
      t('howTo5'), t('howTo6'), t('howTo7'), t('howTo8'),
    ].map((text, index) =>
      h('div', { class: 'bf-step' }, h('span', { class: 'bf-step-num' }, String(index + 1)), h('p', null, text)),
    ),
  );
  openModal({ title: t('howToTitle'), body, actions: [{ label: t('done'), kind: 'primary' }] });
}

function showSettings() {
  const body = h('div', { class: 'bf-stack' });
  const rows = h('div', { class: 'bf-settings' });
  const themeOptions = [
    { id: 'system', label: t('themeSystem') },
    { id: 'light', label: t('themeLight') },
    { id: 'dark', label: t('themeDark') },
  ];
  rows.append(
    chipRow(t('theme'), themeOptions, app.themePref, (value) => {
      app.themePref = value;
      prefs.set(THEME_KEY, value);
      app.theme = applyTheme(value);
      app.renderer?.setTheme(app.theme);
      showHaptic('light');
    }),
    toggleRow(t('haptics'), prefs.get(HAPTICS_KEY, true), (value) => {
      prefs.set(HAPTICS_KEY, value);
      haptics.setEnabled(value);
      if (value) showHaptic('light');
    }),
  );
  body.append(rows, h('p', { class: 'bf-note' }, t('settingsNote')));
  openModal({ title: t('settingsTitle'), body, actions: [{ label: t('done'), kind: 'primary' }], onClose: () => refreshForTheme() });
}

function refreshForTheme() {
  if (app.screen === 'home') showHome();
  else if (app.screen === 'campaigns') showCampaigns();
  else if (app.screen === 'setup' && app.setup) renderSetup();
  else if (app.screen === 'spawn' && app.pending) showSpawnScreen({ keepSelection: true });
}

function showAbout() {
  const body = h(
    'div',
    { class: 'bf-stack' },
    h('p', { class: 'bf-copy' }, t('aboutBody')),
    h('p', { class: 'bf-copy' }, t('licenseBody')),
    h(
      'div',
      { class: 'bf-about-links' },
      h('a', { class: 'bf-foot-link', href: 'https://openfront.io', target: '_blank', rel: 'noreferrer' }, `${t('sourceLink')} ↗`),
      h('button', { type: 'button', class: 'bf-foot-link', onclick: showNotice }, 'NOTICE'),
    ),
  );
  openModal({ title: t('aboutTitle'), body, actions: [{ label: t('done'), kind: 'primary' }] });
}

/** Shows the packaged notice in place: a new window does nothing in most WebViews. */
async function showNotice() {
  let text = '';
  try {
    const response = await fetch('notice.txt');
    if (response.ok) text = await response.text();
  } catch {
    // Fall through to the link below.
  }
  const body = text
    ? h('pre', { class: 'bf-notice' }, text)
    : h('a', { class: 'bf-foot-link', href: 'notice.txt' }, 'notice.txt');
  closeSheet();
  openModal({ title: 'NOTICE', body, actions: [{ label: t('done'), kind: 'primary' }] });
}

// MARK: - Setup

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => resolve()));

function setupKey(setup) {
  return `${setup.mapType}:${setup.mapSize}:${setup.seed}`;
}

function previewWorldFor(setup) {
  const key = setupKey(setup);
  if (app.previewKey !== key || !app.previewWorld) {
    app.previewWorld = generateWorld({ seed: setup.seed, type: setup.mapType, size: setup.mapSize });
    app.previewKey = key;
  }
  return app.previewWorld;
}

function persistSetup(setup) {
  const saved = { ...setup };
  delete saved.mode;
  prefs.set('borderfall.custom', saved);
}

function openSetup(mode) {
  closeSheet();
  stopGame();
  const stored = prefs.get('borderfall.custom', null);
  let setup = normalizeSetup({ ...DEFAULT_SETUP, ...(stored || {}) });
  if (mode === 'quick') {
    setup = { ...DEFAULT_SETUP, mode: 'quick', opponents: 4, seed: randomSeed() };
  } else if (mode === 'sandbox') {
    setup = {
      ...setup,
      mode: 'sandbox',
      sandbox: true,
      unlimited: true,
      instantBuild: true,
      aggressiveAI: false,
      nukes: true,
      alliances: true,
      naval: true,
      opponents: Math.min(5, setup.opponents),
      seed: randomSeed(),
    };
  } else {
    setup = { ...setup, mode: 'custom', sandbox: false, unlimited: false, instantBuild: false, aggressiveAI: true };
    if (!setup.seed) setup.seed = randomSeed();
  }
  app.setup = setup;
  renderSetup();
}

function restartSetup(mode) {
  app.setup = { ...app.setup, mode };
  persistSetup(app.setup);
  renderSetup(true);
}

function renderSetup(keepScroll = false) {
  const setup = app.setup;
  if (!setup) return;
  let world;
  try {
    world = previewWorldFor(setup);
  } catch {
    toast(t('errorBody'));
    showHome();
    return;
  }
  const mode = setup.mode;
  const isQuick = mode === 'quick';
  const isSandbox = mode === 'sandbox';
  const pageTitle = isQuick ? t('quickPlay') : isSandbox ? t('sandbox') : t('customGame');
  const lede = isQuick ? t('quickPlayHint') : isSandbox ? t('sandboxNote') : t('customHint');

  const mapCard = h(
    'div',
    { class: 'bf-map-card' },
    mapThumbnail(world, app.theme, 820, 'bf-map-thumb'),
    h(
      'div',
      { class: 'bf-map-meta' },
      h('div', null, h('strong', null, world.name)),
      h('span', { class: 'bf-map-pill' }, `${mapTypeLabel(setup.mapType)} · ${mapSizeLabel(setup.mapSize)}`),
    ),
  );

  const fields = h('div', { class: 'bf-setup-fields' });
  if (isQuick) {
    fields.append(
      h(
        'div',
        { class: 'bf-recipe' },
        h('div', null, h('span', null, t('mapType')), h('strong', null, `${mapTypeLabel(setup.mapType)} · ${mapSizeLabel(setup.mapSize)}`)),
        h('div', null, h('span', null, t('opponents')), h('strong', null, t('opponentsValue', { n: setup.opponents }))),
        h('div', null, h('span', null, t('difficulty')), h('strong', null, difficultyLabel(setup.difficulty))),
        h('div', null, h('span', null, t('speed')), h('strong', null, speedLabel(setup.speed))),
        h('div', null, h('span', null, t('startingGold')), h('strong', null, count(setup.startingGold))),
        h('div', null, h('span', null, t('rules')), h('strong', null, [t('nukes'), t('alliances'), t('naval')].join(' · '))),
      ),
      h(
        'div',
        { class: 'bf-inline-action' },
        h('button', { type: 'button', class: 'bf-foot-link', onclick: () => restartSetup('custom') }, t('customGame'), ' →'),
      ),
    );
  } else {
    fields.append(
      chipRow(
        t('mapType'),
        Object.keys(MAP_TYPES).map((id) => ({ id, label: t({ world: 'mapWorld', pangaea: 'mapPangaea', archipelago: 'mapArchipelago', highlands: 'mapHighlands', steppe: 'mapSteppe', inlandSea: 'mapInlandSea' }[id]) })),
        setup.mapType,
        (value) => {
          app.setup = { ...app.setup, mapType: value };
          persistSetup(app.setup);
          renderSetup(true);
        },
      ),
      chipRow(
        t('mapSize'),
        Object.keys(MAP_SIZES).map((id) => ({
          id,
          label: mapSizeLabel(id),
          hint: t('tileCount', { n: MAP_SIZES[id].width * MAP_SIZES[id].height }),
        })),
        setup.mapSize,
        (value) => {
          app.setup = { ...app.setup, mapSize: value };
          persistSetup(app.setup);
          renderSetup(true);
        },
      ),
      chipRow(
        t('opponents'),
        Array.from({ length: isSandbox ? 9 : 8 }, (_, index) => ({ id: index + (isSandbox ? 0 : 1), label: String(index + (isSandbox ? 0 : 1)) })),
        setup.opponents,
        (value) => {
          app.setup = { ...app.setup, opponents: Number(value) };
          persistSetup(app.setup);
          renderSetup(true);
        },
        { hint: t('opponentsValue', { n: setup.opponents }) },
      ),
      chipRow(
        t('difficulty'),
        ['easy', 'normal', 'hard'].map((id) => ({ id, label: difficultyLabel(id) })),
        setup.difficulty,
        (value) => {
          app.setup = { ...app.setup, difficulty: value };
          persistSetup(app.setup);
          renderSetup(true);
        },
        {
          hint:
            setup.difficulty === 'easy'
              ? t('difficultyHintEasy')
              : setup.difficulty === 'hard'
                ? t('difficultyHintHard')
                : t('difficultyHintNormal'),
        },
      ),
      chipRow(
        t('speed'),
        [
          { id: 0.7, label: t('speedRelaxed') },
          { id: 1, label: t('speedNormal') },
          { id: 1.5, label: t('speedFast') },
          { id: 2, label: t('speedBlitz') },
        ],
        setup.speed,
        (value) => {
          app.setup = { ...app.setup, speed: Number(value) };
          persistSetup(app.setup);
          renderSetup(true);
        },
      ),
      chipRow(
        t('startingGold'),
        [
          { id: 25_000, label: `${count(25_000)} · ${t('goldLow')}` },
          { id: 75_000, label: `${count(75_000)} · ${t('goldMedium')}` },
          { id: 200_000, label: `${count(200_000)} · ${t('goldHigh')}` },
        ],
        setup.startingGold,
        (value) => {
          app.setup = { ...app.setup, startingGold: Number(value) };
          persistSetup(app.setup);
          renderSetup(true);
        },
      ),
      h(
        'div',
        { class: 'bf-toggle-list' },
        toggleRow(t('nukes'), setup.nukes, (value) => {
          app.setup = { ...app.setup, nukes: value };
          persistSetup(app.setup);
          renderSetup(true);
        }),
        toggleRow(t('alliances'), setup.alliances, (value) => {
          app.setup = { ...app.setup, alliances: value };
          persistSetup(app.setup);
          renderSetup(true);
        }),
        toggleRow(t('naval'), setup.naval, (value) => {
          app.setup = { ...app.setup, naval: value };
          persistSetup(app.setup);
          renderSetup(true);
        }),
        isSandbox
          ? [
              toggleRow(t('unlimited'), setup.unlimited, (value) => {
                app.setup = { ...app.setup, unlimited: value };
                persistSetup(app.setup);
                renderSetup(true);
              }),
              toggleRow(t('instantBuild'), setup.instantBuild, (value) => {
                app.setup = { ...app.setup, instantBuild: value };
                persistSetup(app.setup);
                renderSetup(true);
              }),
              toggleRow(t('aiAggression'), setup.aggressiveAI, (value) => {
                app.setup = { ...app.setup, aggressiveAI: value };
                persistSetup(app.setup);
                renderSetup(true);
              }),
            ]
          : null,
      ),
      h(
        'div',
        { class: 'bf-inline-action' },
        h('button', { type: 'button', class: 'bf-foot-link', onclick: shuffleMap }, t('randomMap'), ' ↻'),
        h('span', { class: 'bf-seed' }, `#${setup.seed.toString(36).toUpperCase()}`),
      ),
    );
  }

  const node = h(
    'div',
    { class: 'bf-page bf-setup' },
    topBar(pageTitle, { onBack: showHome, backLabel: t('back') }),
    h('p', { class: 'bf-lede' }, lede),
    section(t('mapPreview'), mapCard),
    section(isQuick ? t('recommended') : t('rules'), fields),
    h(
      'div',
      { class: 'bf-setup-cta' },
      actionButton(t('chooseStart'), () => openSpawn(app.setup), { kind: 'primary', iconName: 'flag', extraClass: 'bf-wide' }),
    ),
  );
  setScreen('setup', node, { keepScroll: keepScroll || app.screen === 'setup' });
}

function shuffleMap() {
  app.setup = { ...app.setup, seed: randomSeed() };
  persistSetup(app.setup);
  showHaptic('light');
  renderSetup(true);
}

// MARK: - Spawn picker

function randomSpawn(world) {
  const rng = createRng(randomSeed());
  for (let attempt = 0; attempt < 8000; attempt += 1) {
    const tile = Math.floor(rng() * world.totalTiles);
    if (canSpawnAt(world, tile)) return tile;
  }
  return suggestSpawn(world, randomSeed());
}

async function openSpawn(config) {
  closeSheet();
  stopGame();
  const loading = showLoading();
  await nextFrame();
  let world = null;
  try {
    if (app.previewKey === setupKey(config)) world = app.previewWorld;
    if (!world) world = generateWorld({ seed: config.seed, type: config.mapType, size: config.mapSize });
  } catch (error) {
    loading.remove();
    toast(t('errorBody'));
    return;
  }
  loading.remove();
  app.pending = { config, world };
  app.spawnSelection = suggestSpawn(world, config.seed);
  showSpawnScreen();
}

function showSpawnScreen({ keepSelection = false } = {}) {
  if (!app.pending) return;
  stopLoop();
  destroyRenderer();
  const { config, world } = app.pending;
  if (!keepSelection || !canSpawnAt(world, app.spawnSelection)) {
    app.spawnSelection = suggestSpawn(world, config.seed);
  }
  const canvas = h('canvas', { class: 'bf-spawn-canvas', tabindex: '0', 'aria-label': t('mapPreview') });
  const chosen = h('strong', { class: 'bf-spawn-chosen' }, t('suggestedSpot'));
  const startButton = actionButton(t('startMatch'), () => startMatch(config, world, app.spawnSelection), {
    kind: 'primary',
    iconName: 'flag',
    extraClass: 'bf-wide',
  });
  const node = h(
    'div',
    { class: 'bf-spawn' },
    canvas,
    h(
      'div',
      { class: 'bf-spawn-top' },
      h('button', { type: 'button', class: 'bf-icon-btn', 'aria-label': t('back'), onclick: () => {
        app.pending = null;
        if (config.mode === 'campaign') showCampaigns();
        else openSetup(config.mode === 'quick' ? 'quick' : config.mode === 'sandbox' ? 'sandbox' : 'custom');
      } }, icon('back', 22)),
      h('div', { class: 'bf-spawn-title' }, h('span', { class: 'bf-kicker' }, t('mapLabel')), h('strong', null, world.name)),
    ),
    h(
      'div',
      { class: 'bf-spawn-panel' },
      h('div', { class: 'bf-spawn-pick' }, h('span', null, t('startingPosition')), chosen),
      h('p', { class: 'bf-copy' }, t('spawnHint')),
      h(
        'div',
        { class: 'bf-spawn-meta' },
        h('span', null, mapTypeLabel(config.mapType)),
        h('span', null, mapSizeLabel(config.mapSize)),
        h('span', null, t('opponentsValue', { n: config.opponents })),
        h('span', null, difficultyLabel(config.difficulty)),
        h('span', null, t('tileCount', { n: world.landTiles })),
      ),
      h(
        'div',
        { class: 'bf-spawn-actions' },
        actionButton(t('random'), () => {
          app.spawnSelection = randomSpawn(world);
          app.renderer?.setMarker(app.spawnSelection, '#3D9BE9');
          app.renderer?.centerOn(app.spawnSelection, Math.max(1.6, app.renderer.getCamera().zoom));
          chosen.textContent = t('suggestedSpot');
          showHaptic('light');
        }, { kind: 'secondary', iconName: 'flag' }),
        startButton,
      ),
    ),
  );
  setScreen('spawn', node);
  const renderer = createMapRenderer(canvas, {
    world,
    theme: app.theme,
    preview: true,
    backdrop: '#0b1219',
    frame: true,
    smooth: true,
    onTap: (tile) => {
      if (!canSpawnAt(world, tile)) {
        toast(t('invalidSpawn'));
        showHaptic('warning');
        return;
      }
      app.spawnSelection = tile;
      renderer.setMarker(tile, '#3D9BE9');
      chosen.textContent = t('chosen');
      showHaptic('light');
    },
  });
  app.renderer = renderer;
  renderer.resize();
  renderer.fitToScreen(26);
  renderer.setMarker(app.spawnSelection, '#3D9BE9');
  const frame = (now) => {
    if (app.screen !== 'spawn' || app.renderer !== renderer) return;
    app.renderer.draw(now);
    app.raf = requestAnimationFrame(frame);
  };
  app.raf = requestAnimationFrame(frame);
}

function showLoading() {
  const node = h(
    'div',
    { class: 'bf-loading', role: 'status', 'aria-live': 'polite' },
    h('div', { class: 'bf-loading-spinner' }),
    h('strong', null, t('loadingMap')),
    h('p', null, t('loadingHint')),
  );
  document.body.append(node);
  return node;
}

// MARK: - Match screen

function startMatch(config, world, spawn) {
  closeSheet();
  stopGame();
  let game;
  try {
    game = createGame({
      world,
      humanSpawn: spawn,
      opponents: config.opponents,
      difficulty: config.difficulty,
      speed: config.speed,
      startingGold: config.startingGold,
      nukes: config.nukes,
      alliances: config.alliances,
      naval: config.naval,
      sandbox: config.sandbox,
      unlimited: config.unlimited,
      instantBuild: config.instantBuild,
      aggressiveAI: config.aggressiveAI,
      scenarioId: config.scenarioId || null,
      aiNames: config.aiNames || null,
      playerName: config.playerName || t('yourRealm'),
      seed: config.seed,
    });
  } catch {
    toast(t('errorBody'));
    showHome();
    return;
  }
  app.game = game;
  app.pending = null;
  app.lastStart = { ...config, seed: config.seed, spawn };
  app.speed = 1;
  app.paused = false;
  app.resultRecorded = false;
  app.news = [];
  app.newsKey = '';
  app.mode = 'view';
  showGameScreen();
  saveGame();
  showHaptic('light');
}

function showGameScreen({ resumed = false } = {}) {
  const game = app.game;
  if (!game) return;
  stopLoop();
  destroyRenderer();
  closeSheet();
  app.mode = 'view';
  app.buildType = null;
  app.dockOpen = false;
  app.paused = false;
  app.autoPaused = false;
  app.news = [];
  app.newsKey = '';
  app.alert = null;
  app.hudSignature = '';
  app.lastAttackListSignature = '';
  app.offerShownFor = null;
  app.lastClaimAt = 0;
  clearTimeout(app.alertTimer);

  const canvas = h('canvas', { class: 'bf-canvas', tabindex: '0', 'aria-label': t('mapAction') });
  const pauseButton = h(
    'button',
    { type: 'button', class: 'bf-icon-btn bf-hud-icon', 'aria-label': t('paused'), onclick: () => openPauseSheet() },
    h('span', { class: 'bf-pause-bars' }, h('i'), h('i')),
  );
  const landValue = h('strong', { class: 'bf-hud-value' }, '0%');
  const landSub = h('small', { class: 'bf-hud-sub' }, '');
  const landMeter = h('b');
  const troopsValue = h('strong', { class: 'bf-hud-value' }, '0');
  const troopsMeter = h('b');
  const goldValue = h('strong', { class: 'bf-hud-value' }, '0');
  const timeValue = h('strong', { class: 'bf-hud-value bf-mono' }, '0:00');
  const speedButton = h(
    'button',
    { type: 'button', class: 'bf-speed-btn', 'aria-label': t('speedLabel'), onclick: cycleSpeed },
    '1×',
  );
  const hud = h(
    'header',
    { class: 'bf-hud' },
    pauseButton,
    h(
      'div',
      { class: 'bf-hud-stats' },
      h('div', { class: 'bf-hud-stat' }, h('span', { class: 'bf-hud-label' }, t('land')), landValue, landSub, h('i', { class: 'bf-meter is-land', 'aria-hidden': 'true' }, landMeter)),
      h('div', { class: 'bf-hud-stat' }, h('span', { class: 'bf-hud-label' }, t('troops')), troopsValue, h('i', { class: 'bf-meter is-troops', 'aria-hidden': 'true' }, troopsMeter)),
      h('div', { class: 'bf-hud-stat' }, h('span', { class: 'bf-hud-label' }, t('gold')), goldValue),
      h('div', { class: 'bf-hud-stat' }, h('span', { class: 'bf-hud-label' }, t('timeLabel')), timeValue),
    ),
    speedButton,
  );

  const guide = h('button', {
    type: 'button', class: 'bf-expand', hidden: true,
    onclick: () => {
      const tile = app.hud.guideTile;
      if (tile >= 0 && game.owner[tile] === -1 && canPlayerAttack(game, tile).mode === 'land') onMapTap(tile);
    },
  }, icon('flag', 16), t('expandHere'));
  const rushCount = h('strong', null, '7s');
  const rush = h(
    'div',
    { class: 'bf-rush', hidden: true },
    h('span', null, t('landRush')),
    rushCount,
    h('button', { type: 'button', onclick: () => {
      if (app.game && app.game.phase === 'landrush') {
        app.game.landrushUntil = app.game.tick + 1;
        showHaptic('light');
      }
    } }, t('skipLandRush')),
  );

  const alert = h('div', { class: 'bf-alert', hidden: true, role: 'status', 'aria-live': 'polite' });
  const news = h('div', { class: 'bf-news', hidden: true, 'aria-live': 'polite' });
  const hintText = h('span', null, '');
  const hint = h(
    'div',
    { class: 'bf-hint', hidden: true },
    h('span', { class: 'bf-hint-dot' }),
    hintText,
    h('button', { type: 'button', class: 'bf-hint-close', 'aria-label': t('cancel'), onclick: () => setMode('view') }, '×'),
  );

  const minimapCanvas = h('canvas', { class: 'bf-minimap-canvas', 'aria-label': t('mapAction') });
  const minimap = h(
    'div',
    { class: 'bf-minimap' },
    minimapCanvas,
    h(
      'button',
      {
        type: 'button',
        class: 'bf-minimap-fit',
        'aria-label': t('mapPreview'),
        onclick: () => {
          app.renderer?.fitToScreen(18);
          showHaptic('light');
        },
      },
      icon('map', 16),
    ),
  );

  const attackButton = h(
    'button',
    { type: 'button', class: 'bf-dock-action', 'aria-pressed': 'false', onclick: () => setMode(app.mode === 'attack' ? 'view' : 'attack') },
    icon('attack', 20),
    h('span', null, t('attack')),
  );
  const buildButton = h(
    'button',
    { type: 'button', class: 'bf-dock-action', onclick: openBuildSheet },
    icon('build', 20),
    h('span', null, t('build')),
  );
  const diplomacyButton = h(
    'button',
    { type: 'button', class: 'bf-dock-action', onclick: openDiplomacySheet },
    icon('diplomacy', 20),
    h('span', null, t('diplomacy')),
  );
  const moreButton = h(
    'button',
    { type: 'button', class: 'bf-dock-action', 'aria-expanded': 'false', onclick: toggleDock },
    icon('chevron', 20),
    h('span', null, t('expand')),
  );

  const thresholdLine = h('span', { class: 'bf-panel-threshold' }, '');
  const allyLine = h('span', { class: 'bf-panel-allies' }, '');
  const progressFill = h('b');
  const progressMark = h('em');
  const standings = h('ol', { class: 'bf-standings' });
  const attackList = h('div', { class: 'bf-attack-list' });
  const dockPanel = h(
    'div',
    { class: 'bf-dock-panel', hidden: true },
    h(
      'div',
      { class: 'bf-panel-head' },
      h('div', null, thresholdLine, h('small', { class: 'bf-population', 'data-population': '' }, '')),
      allyLine,
    ),
    h('div', { class: 'bf-progress-track', 'aria-hidden': 'true' }, progressFill, progressMark),
    h('h3', { class: 'bf-panel-title' }, t('standings')),
    standings,
    h('h3', { class: 'bf-panel-title' }, t('activeAttacks')),
    attackList,
    h(
      'div',
      { class: 'bf-legend' },
      h('span', { class: 'bf-legend-you' }, humanSwatch(game), t('legendYou')),
      h('span', { class: 'bf-legend-neutral' }, t('legendNeutral')),
      h('span', { class: 'bf-legend-water' }, t('legendWater')),
      h('span', { class: 'bf-legend-mountain' }, t('legendMountain')),
    ),
  );
  const dock = h(
    'nav',
    { class: 'bf-dock' },
    h('button', { type: 'button', class: 'bf-dock-grip', 'aria-label': t('expand'), onclick: toggleDock }, h('span')),
    h('div', { class: 'bf-dock-actions' }, attackButton, buildButton, diplomacyButton, moreButton),
    dockPanel,
  );

  const pauseVeil = h(
    'button',
    { type: 'button', class: 'bf-pause-veil', hidden: true, onclick: () => openPauseSheet() },
    h('span', null, t('paused')),
    h('small', null, t('pausedHint')),
  );

  const node = h(
    'div',
    { class: 'bf-game' },
    canvas,
    hud,
    guide,
    rush,
    alert,
    news,
    minimap,
    hint,
    dock,
    pauseVeil,
  );
  const endHost = h('div', { class: 'bf-end-host' });
  node.append(endHost);
  setScreen('game', node);
  app.gameNode = node;
  app.hud = {
    root: node,
    guide,
    guideTile: -1,
    land: landValue,
    landSub,
    troops: troopsValue,
    gold: goldValue,
    time: timeValue,
    speed: speedButton,
    rush,
    rushCount,
    alert,
    news,
    hint,
    hintText,
    minimap: minimapCanvas,
    attackButton,
    buildButton,
    diplomacyButton,
    moreButton,
    dock,
    dockPanel,
    attackList,
    thresholdLine,
    allyLine,
    landMeter,
    troopsMeter,
    progressFill,
    progressMark,
    standings,
    standingsKey: '',
    pauseVeil,
    endHost,
    last: {},
  };

  const renderer = createMapRenderer(canvas, {
    world: game.world,
    theme: app.theme,
    onTap: (tile) => onMapTap(tile),
  });
  app.renderer = renderer;
  renderer.resize();
  const human = game.players[game.humanId];
  const fit = Math.min(window.innerWidth / game.world.width, window.innerHeight / game.world.height);
  renderer.centerOn(human.capital, resumed ? Math.max(3.2, Math.min(6, fit * 2.8)) : 9);
  renderer.setState(game);
  if (app.minimapHandler) app.minimapHandler.canvas.removeEventListener('click', app.minimapHandler.handler);
  const minimapHandler = (event) => {
    const tile = renderer.minimapTile(minimapCanvas, event.clientX, event.clientY);
    if (tile >= 0) {
      renderer.centerOn(tile, Math.max(3.2, renderer.getCamera().zoom));
      showHaptic('light');
    }
  };
  minimapCanvas.addEventListener('click', minimapHandler);
  app.minimapHandler = { canvas: minimapCanvas, handler: minimapHandler };
  setKeepAwake(true);
  updateHud(true);
  renderAttackList();
  updateNews();
  startGameLoop();
  if (resumed) showAlert(t('resumed'), 'neutral', 2600);
  else {
    const rushSeconds = Math.max(0, Math.ceil((game.landrushUntil - game.tick) / 10));
    if (game.phase === 'landrush' && rushSeconds > 0) showAlert(t('landRushHint', { n: `${rushSeconds}s` }), 'neutral', 2600);
  }
  window.scrollTo(0, 0);
}

function humanSwatch(game, size = 8) {
  const human = game.players[game.humanId];
  return h('i', { class: 'bf-swatch', style: `--swatch:${human ? human.color : '#3D9BE9'};width:${size}px;height:${size}px` });
}

function positionGuide() {
  if (!app.hud) return;
  const { guide, guideTile } = app.hud;
  if (guideTile < 0) return;
  const point = app.renderer.worldToScreen(guideTile);
  guide.hidden = app.mode !== 'view' || app.paused || app.dockOpen || point.y < 145 ||
    point.y > innerHeight - 145 || point.x < 82 || point.x > innerWidth - 82;
  if (!guide.hidden) {
    const x = `${Math.round(point.x)}px`;
    const y = `${Math.round(point.y)}px`;
    if (guide.style.left !== x) guide.style.left = x;
    if (guide.style.top !== y) guide.style.top = y;
  }
}

function startGameLoop() {
  stopLoop();
  let last = performance.now();
  let accumulator = 0;
  let lastHud = 0;
  let lastMinimap = 0;
  let lastSave = performance.now();
  let lastOfferCheck = 0;
  const frame = (now) => {
    if (app.screen !== 'game' || !app.game || !app.renderer) return;
    app.raf = requestAnimationFrame(frame);
    const dt = Math.min(150, now - last);
    last = now;
    const game = app.game;
    const running = !app.paused && !app.autoPaused && game.phase !== 'ended' && !app.resultRecorded;
    if (running) {
      const base = game.config.speed || 1;
      accumulator += dt * base * app.speed;
      let ticks = 0;
      while (accumulator >= TICK_MS && ticks < 28) {
        const events = step(game);
        app.renderer.handleEvents(events, now);
        handleGameEvents(events);
        accumulator -= TICK_MS;
        ticks += 1;
        if (game.phase === 'ended' || app.resultRecorded) {
          accumulator = 0;
          break;
        }
      }
      if (ticks >= 28) accumulator = 0;
    }
    app.renderer.draw(now);
    positionGuide();
    if (now - lastHud > 100) {
      updateHud();
      updateNews();
      updatePauseVeil();
      if (now - lastOfferCheck > 700) {
        lastOfferCheck = now;
        maybeShowAllianceOffer();
      }
      lastHud = now;
    }
    if (now - lastMinimap > 420) {
      app.renderer.drawMinimap(app.hud?.minimap);
      lastMinimap = now;
    }
    if (running && now - lastSave > 6000) {
      lastSave = now;
      saveGame();
    }
  };
  app.raf = requestAnimationFrame(frame);
}

function updatePauseVeil() {
  const hud = app.hud;
  if (!hud) return;
  const visible = app.paused && !app.sheetOpen && !app.resultRecorded && app.screen === 'game';
  hud.pauseVeil.hidden = !visible;
}

function handleGameEvents(events) {
  const game = app.game;
  if (!game) return;
  const humanId = game.humanId;
  for (const event of events) {
    if (event.type === 'playing') {
      showAlert(t('matchBegins'), 'good', 3400);
      showHaptic('light');
    } else if (event.type === 'attackStarted') {
      if (event.defender === humanId) {
        showAlert(t('troopsIncoming', { name: nameOf(game, event.attacker), n: count(event.attack.troops) }), 'danger', 3800);
        showHaptic('warning');
      } else if (event.attacker === humanId) {
        app.hud.guideTile = -1;
        app.hud.guide.hidden = true;
        showHaptic('heavy');
      }
    } else if (event.type === 'landing') {
      if (event.defender === humanId) {
        showAlert(t('troopsIncoming', { name: nameOf(game, event.owner), n: count(event.troops || 0) }), 'danger', 3200);
      }
    } else if (event.type === 'eliminated') {
      const text = t('conquered', { winner: nameOf(game, event.killer), loser: nameOf(game, event.player) });
      pushNews(text);
      if (event.player === humanId) showHaptic('warning');
    } else if (event.type === 'nukeLaunched') {
      if (event.owner === humanId) {
        showHaptic('heavy');
        pushNews(t('missileLaunched'));
      } else {
        pushNews(t('nukeLaunchedBy', { name: nameOf(game, event.owner), target: nameOf(game, event.targetOwner) }));
      }
    } else if (event.type === 'nukeImpact') {
      const hitHuman = event.targetOwner === humanId || (event.hit || []).includes(humanId);
      if (event.owner === humanId) {
        pushNews(t('nukeIncoming', { name: nameOf(game, event.targetOwner) }));
        showHaptic('heavy');
      } else if (hitHuman) {
        showAlert(t('nukeHitYou', { name: nameOf(game, event.owner) }), 'danger', 3600);
        pushNews(t('nukeHitYou', { name: nameOf(game, event.owner) }));
        showHaptic('heavy');
      }
    } else if (event.type === 'tradeArrived') {
      if (event.owner === humanId) pushNews(t('tradeArrived', { gold: count(event.value) }), 'good');
    } else if (event.type === 'allianceRequested') {
      if (event.to === humanId) {
        maybeShowAllianceOffer();
      }
    } else if (event.type === 'allianceFormed') {
      if (event.a === humanId || event.b === humanId) {
        const other = event.a === humanId ? event.b : event.a;
        pushNews(t('allianceFormed', { name: nameOf(game, other) }), 'good');
        showAlert(t('allianceFormed', { name: nameOf(game, other) }), 'good', 3000);
        showHaptic('light');
      }
    } else if (event.type === 'allianceDeclined') {
      if (event.from === humanId || event.to === humanId) {
        const other = event.from === humanId ? event.to : event.from;
        toast(t('allianceDeclined', { name: nameOf(game, other) }));
      }
    } else if (event.type === 'allianceRequestExpired') {
      if (event.to === humanId) {
        if (app.offerSheet && app.offerShownFor === event.request) {
          app.offerSheet.close();
          app.offerSheet = null;
        }
        toast(t('allianceOfferExpired', { name: nameOf(game, event.from) }));
      } else if (event.from === humanId) {
        toast(t('allianceDeclined', { name: nameOf(game, event.to) }));
      }
    } else if (event.type === 'allianceExpired') {
      if (event.from === humanId || event.to === humanId) {
        const other = event.from === humanId ? event.to : event.from;
        pushNews(t('allianceExpired', { name: nameOf(game, other) }));
      }
    } else if (event.type === 'betrayed') {
      if (event.player === humanId || event.other === humanId) {
        const other = event.player === humanId ? event.other : event.player;
        if (event.player === humanId) {
          pushNews(t('allianceBroken', { name: nameOf(game, other) }));
        } else {
          showAlert(t('betrayal', { name: nameOf(game, other) }), 'danger', 4200);
          pushNews(t('betrayal', { name: nameOf(game, other) }));
          showHaptic('warning');
        }
      }
    } else if (event.type === 'boatStarted') {
      if (event.owner === humanId) showHaptic('light');
    } else if (event.type === 'ended') {
      updateHud(true);
      finishMatch();
    }
  }
  if (game.result && !app.resultRecorded) finishMatch();
}

function showAlert(text, tone = 'neutral', duration = 3200) {
  const hud = app.hud;
  if (!hud) return;
  clearTimeout(app.alertTimer);
  app.alert = { text, tone };
  hud.alert.textContent = text;
  hud.alert.className = `bf-alert is-${tone}`;
  hud.alert.hidden = false;
  app.alertTimer = setTimeout(() => {
    if (hud.alert) hud.alert.hidden = true;
    app.alert = null;
  }, duration);
}

function pushNews(text, tone = '') {
  app.news.unshift({ text, tone, at: Date.now() });
  app.news = app.news.slice(0, 3);
  app.newsKey = '';
  updateNews();
}

function updateNews() {
  const hud = app.hud;
  if (!hud) return;
  const now = Date.now();
  app.news = app.news.filter((item) => now - item.at < 9000);
  const signature = app.news.map((item) => `${item.tone}:${item.text}`).join('|');
  if (signature === app.newsKey) return;
  app.newsKey = signature;
  hud.news.replaceChildren();
  if (!app.news.length) {
    hud.news.hidden = true;
    return;
  }
  hud.news.hidden = false;
  for (const item of app.news) {
    hud.news.append(h('div', { class: `bf-news-item ${item.tone ? `is-${item.tone}` : ''}` }, item.text));
  }
}

function updateHud(force = false) {
  const game = app.game;
  const hud = app.hud;
  if (!game || !hud) return;
  const human = game.players[game.humanId];
  if (!human) return;
  const share = landShare(game, human.id);
  const land = share > 0 && share < 1 ? (share < 0.01 ? '<0.01' : share.toFixed(2)) : Math.round(share);
  const threshold = Math.round(winThreshold(game));
  const signature = `${land}:${Math.floor(human.troops)}:${Math.floor(human.gold)}:${game.tick}:${threshold}:${app.speed}:${game.phase}:${game.players[game.humanId]?.alive}`;
  if (!force && signature === app.hudSignature) {
    updatePauseVeil();
    return;
  }
  app.hudSignature = signature;
  hud.land.textContent = `${land}%`;
  hud.landSub.textContent = t('thresholdNow', { n: threshold });
  hud.troops.textContent = count(human.troops);
  hud.gold.textContent = count(human.gold);
  hud.time.textContent = clock(game.tick);
  hud.speed.textContent = `${app.speed}×`;
  const max = maxTroopsFor(game, human);
  hud.landMeter.style.transform = `scaleX(${Math.min(1, share / Math.max(1, threshold)).toFixed(3)})`;
  hud.troopsMeter.style.transform = `scaleX(${Math.min(1, max > 0 ? human.troops / max : 0).toFixed(3)})`;
  hud.progressFill.style.width = `${Math.min(100, share).toFixed(1)}%`;
  hud.progressMark.style.left = `${threshold}%`;
  hud.thresholdLine.textContent = `${t('land')} ${land}% · ${t('threshold', { n: threshold })}`;
  const population = hud.dockPanel.querySelector('[data-population]');
  if (population) population.textContent = `${t('population')} ${count(populationOf(game, human))}`;
  const allies = playerAllies(game);
  hud.allyLine.textContent = `${t('alliances')} · ${allies.length ? allies.map((player) => player.name).join(', ') : t('neutralRelation')}`;
  renderStandings();
  const incoming = game.attacks.some((attack) => attack.defender === human.id && attack.attacker !== human.id);
  hud.root.classList.toggle('is-threatened', incoming);
  hud.attackButton.disabled = game.phase !== 'playing';
  hud.buildButton.disabled = game.phase !== 'playing';
  hud.diplomacyButton.disabled = game.phase === 'ended';
  const rushSeconds = Math.max(0, Math.ceil((game.landrushUntil - game.tick) / 10));
  if (!hud.rush.hidden && game.phase === 'playing' && app.mode === 'view') {
    hud.guideTile = expansionTarget(game);
    showAlert(t(hud.guideTile >= 0 ? 'firstClaim' : 'targetHint'), 'neutral', 5500);
  }
  if (hud.guideTile >= 0 && (game.phase !== 'playing' || game.owner[hud.guideTile] !== -1 ||
      canPlayerAttack(game, hud.guideTile).mode !== 'land')) {
    hud.guide.hidden = true;
    hud.guideTile = -1;
  }
  hud.rush.hidden = game.phase !== 'landrush' || rushSeconds <= 0;
  hud.rushCount.textContent = `${rushSeconds}s`;
  renderAttackList();
  updatePauseVeil();
}

function renderStandings() {
  const game = app.game;
  const hud = app.hud;
  if (!game || !hud || !app.dockOpen) return;
  const ranked = game.players.filter((player) => player.alive).sort((a, b) => b.tiles - a.tiles || a.id - b.id);
  const top = ranked.slice(0, 5);
  const you = ranked.findIndex((player) => player.id === game.humanId);
  if (you >= 5) top.push(ranked[you]);
  const lead = Math.max(1, landShare(game, ranked[0]?.id ?? 0));
  const key = top.map((player) => `${player.id}:${landShare(game, player.id).toFixed(1)}`).join('|') + `:${you}`;
  if (key === hud.standingsKey) return;
  hud.standingsKey = key;
  hud.standings.replaceChildren(
    ...top.map((player) => {
      const share = landShare(game, player.id);
      const rank = ranked.indexOf(player) + 1;
      return h(
        'li',
        { class: `bf-standing ${player.id === game.humanId ? 'is-you' : ''}`, style: `--swatch:${player.color}` },
        h('span', { class: 'bf-standing-rank' }, String(rank)),
        h('span', { class: 'bf-standing-name' }, localizedName(player)),
        h('span', { class: 'bf-standing-bar' }, h('b', { style: `width:${Math.max(2, (share / lead) * 100).toFixed(1)}%` })),
        h('span', { class: 'bf-standing-land' }, `${share < 1 && share > 0 ? share.toFixed(1) : Math.round(share)}%`),
      );
    }),
  );
}

function renderAttackList() {
  const game = app.game;
  const hud = app.hud;
  if (!game || !hud) return;
  const attacks = activePlayerAttacks(game, game.humanId);
  const signature = attacks.map((attack) => `${attack.id}:${attack.defender}:${Math.floor(attack.troops)}`).join('|');
  if (signature === app.lastAttackListSignature) return;
  app.lastAttackListSignature = signature;
  hud.attackList.replaceChildren();
  if (!attacks.length) {
    hud.attackList.append(h('p', { class: 'bf-attack-empty' }, t('noAttacks')));
    return;
  }
  for (const attack of attacks) {
    const row = h(
      'div',
      { class: 'bf-attack-row' },
      h('div', null,
        h('strong', null, nameOf(game, attack.defender)),
        h('small', null, `${count(attack.troops)} · ${Math.round(attack.captures)}`),
      ),
      h('button', {
        type: 'button',
        class: 'bf-mini-button',
        onclick: () => {
          const events = [];
          retreatPlayerAttack(game, attack.id, events);
          app.renderer?.handleEvents(events, performance.now());
          handleGameEvents(events);
          app.lastAttackListSignature = '';
          updateHud(true);
          showHaptic('light');
        },
      }, t('retreat')),
    );
    hud.attackList.append(row);
  }
}

function toggleDock() {
  const hud = app.hud;
  if (!hud) return;
  app.dockOpen = !app.dockOpen;
  hud.dockPanel.hidden = !app.dockOpen;
  hud.standingsKey = '';
  renderStandings();
  hud.dock.classList.toggle('is-open', app.dockOpen);
  hud.root.classList.toggle('is-dock-open', app.dockOpen);
  hud.moreButton.setAttribute('aria-expanded', app.dockOpen ? 'true' : 'false');
  hud.moreButton.querySelector('span').textContent = app.dockOpen ? t('collapse') : t('expand');
  showHaptic('light');
}

function setMode(mode) {
  app.mode = mode;
  const hud = app.hud;
  if (!hud) return;
  if (mode === 'view') {
    app.buildType = null;
    app.renderer?.clearHighlight();
    app.renderer?.clearRanges();
    hud.hint.hidden = true;
  } else if (mode === 'attack') {
    app.buildType = null;
    app.renderer?.clearRanges();
    hud.hintText.textContent = t('targetHint');
    hud.hint.hidden = false;
  } else if (mode === 'build') {
    hud.hintText.textContent = t('buildHint', { name: t(buildingNameKey(app.buildType)) });
    hud.hint.hidden = false;
  } else if (mode === 'nuke') {
    const silos = app.game.buildings.filter((building) => building.owner === app.game.humanId && building.type === 'silo' && isComplete(app.game, building));
    app.renderer?.setRanges(silos.map((building) => ({ tile: building.tile, radius: NUKE_TYPES[app.nukeType].range, color: app.game.players[app.game.humanId].color })));
    hud.hintText.textContent = t('nukeHint');
    hud.hint.hidden = false;
  }
  for (const button of [hud.attackButton]) {
    button.setAttribute('aria-pressed', mode === 'attack' ? 'true' : 'false');
  }
}

function cycleSpeed() {
  if (!app.game) return;
  app.speed = app.speed === 1 ? 2 : app.speed === 2 ? 4 : 1;
  showHaptic('light');
  updateHud(true);
}

// MARK: - Map actions

function onMapTap(tile) {
  const game = app.game;
  if (!game || app.resultRecorded || app.paused) return;
  if (game.phase === 'landrush') {
    toast(t('phase'));
    return;
  }
  if (game.phase !== 'playing') return;
  if (app.mode === 'build' && app.buildType) {
    handleBuildTap(tile);
    return;
  }
  if (app.mode === 'nuke') {
    handleNukeTap(tile);
    return;
  }
  const human = game.players[game.humanId];
  if (!human || !human.alive) return;
  if (game.owner[tile] === game.humanId) {
    openOwnTileSheet(tile);
    return;
  }
  const check = canPlayerAttack(game, tile);
  if (!check.ok) {
    toast(errorText(check.reason));
    app.renderer?.setHighlight(tile, { valid: false, radius: 1.1 });
    showHaptic('warning');
    setTimeout(() => {
      if (app.mode === 'view') app.renderer?.clearHighlight();
    }, 1400);
    return;
  }
  if (check.mode === 'land' && game.owner[tile] === -1) {
    // Claiming neutral ground is the repeated action of the game: one tap
    // sends a fixed share so expansion never needs a sheet and slider.
    const events = [];
    const result = startPlayerAttack(game, tile, 0.3, events);
    if (!result.ok) {
      toast(errorText(result.reason));
      return;
    }
    app.renderer?.handleEvents(events, performance.now());
    handleGameEvents(events);
    app.renderer?.setHighlight(tile, { valid: true, radius: 1.1 });
    if (!app.lastClaimAt || Date.now() - app.lastClaimAt > 5000) {
      showAlert(t('claimSent'), 'good', 1800);
      app.lastClaimAt = Date.now();
    }
    showHaptic('light');
    saveGame();
    setTimeout(() => app.renderer?.clearHighlight(), 1000);
    return;
  }
  app.renderer?.setHighlight(tile, { valid: check.mode !== 'boat', radius: 1.2 });
  openAttackSheet(tile, check);
}

function openAttackSheet(tile, check) {
  const game = app.game;
  if (!game) return;
  const human = game.players[game.humanId];
  const defender = game.owner[tile] >= 0 ? game.players[game.owner[tile]] : null;
  let fraction = check.mode === 'boat' ? 30 : 50;
  const slider = h('input', { type: 'range', min: '5', max: '100', step: '5', value: String(fraction), class: 'bf-slider', 'aria-label': t('percentage') });
  const percentLabel = h('strong', null, `${fraction}%`);
  const troopLabel = h('strong', null, count((human.troops * fraction) / 100));
  const update = () => {
    fraction = Number(slider.value);
    percentLabel.textContent = `${fraction}%`;
    troopLabel.textContent = count((human.troops * fraction) / 100);
  };
  slider.addEventListener('input', update);
  const body = h(
    'div',
    { class: 'bf-stack' },
    h(
      'div',
      { class: 'bf-target-head' },
      h('span', { class: 'bf-swatch', style: `--swatch:${defender ? defender.color : '#9aa39a'}` }),
      h('div', null,
        h('span', { class: 'bf-kicker' }, check.mode === 'boat' ? t('navalLanding') : defender ? t('rivalRealm') : t('neutralLand')),
        h('strong', null, defender ? defender.name : t('legendNeutral')),
        h('small', null, defender
          ? `${t('land')} ${Math.round(landShare(game, defender.id))}% · ${t('troops')} ${count(defender.troops)}`
          : t('neutralDetail')),
      ),
    ),
    h('p', { class: 'bf-copy' }, check.mode === 'boat' ? t('navalLandingHint') : defender ? t('enemyAttackHint') : t('neutralAttackHint')),
    h(
      'div',
      { class: 'bf-tug' },
      h('div', { class: 'bf-tug-head' }, h('span', null, t('percentage')), percentLabel),
      slider,
      h(
        'div',
        { class: 'bf-tug-foot' },
        h('span', null, t('committed')),
        h('span', null, troopLabel, ` / ${count(human.troops)}`),
      ),
    ),
    check.mode === 'boat'
      ? h('p', { class: 'bf-note' }, t('navalLandingHint'))
      : null,
  );
  openGameSheet({
    title: check.mode === 'boat' ? t('navalLanding') : t('attack'),
    body,
    onClose: () => {
      app.renderer?.clearHighlight();
    },
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      {
        label: check.mode === 'boat' ? t('landingAction') : t('attackAction'),
        kind: 'primary',
        iconName: 'attack',
        onClick: () => {
          const events = [];
          const result = startPlayerAttack(game, tile, fraction / 100, events);
          if (!result.ok) {
            toast(errorText(result.reason));
            showHaptic('warning');
            return false;
          }
          app.renderer?.handleEvents(events, performance.now());
          handleGameEvents(events);
          setMode('view');
          app.renderer?.clearHighlight();
          showHaptic('heavy');
          saveGame();
        },
      },
    ],
  });
}

function openOwnTileSheet(tile) {
  const game = app.game;
  if (!game) return;
  const building = buildingAt(game, tile);
  if (!building) {
    openGameSheet({
      title: t('buildHere'),
      body: h(
        'div',
        { class: 'bf-stack' },
        h('p', { class: 'bf-copy' }, t('targetHint')),
        h('p', { class: 'bf-note' }, t('buildHereHint')),
      ),
      actions: [
        { label: t('cancel'), kind: 'ghost' },
        { label: t('buildTitle'), kind: 'primary', iconName: 'build', onClick: () => setTimeout(openBuildSheet, 0) },
      ],
    });
    return;
  }
  const complete = isComplete(game, building);
  const progress = Math.max(0, Math.min(1, (game.tick - building.startedAt) / Math.max(1, building.completeAt - building.startedAt)));
  const upgradeCost = upgradeCostFor(building);
  const canUpgrade = complete && building.level < (BUILDINGS[building.type]?.maxLevel || 1);
  const affordable = canUpgrade && game.players[game.humanId].gold >= upgradeCost;
  const body = h(
    'div',
    { class: 'bf-stack' },
    h(
      'div',
      { class: 'bf-target-head' },
      h('span', { class: 'bf-swatch', style: `--swatch:${game.players[game.humanId].color}` }),
      h('div', null,
        h('span', { class: 'bf-kicker' }, t(buildingNameKey(building.type))),
        h('strong', null, t('level', { n: building.level })),
        h('small', null, complete ? t(buildingDescKey(building.type)) : t('underConstruction')),
      ),
    ),
    !complete
      ? h('div', { class: 'bf-progress' }, h('span', { style: `width:${Math.round(progress * 100)}%` }), h('em', null, `${Math.round(progress * 100)}%`))
      : h('p', { class: 'bf-copy' }, t(buildingDescKey(building.type))),
    complete && building.type === 'silo' && game.config.nukes
      ? h('p', { class: 'bf-note' }, t('siloDesc'))
      : null,
  );
  const actions = [{ label: t('cancel'), kind: 'ghost' }];
  if (canUpgrade) {
    actions.push({
      label: t('upgrade', { cost: count(upgradeCost) }),
      kind: 'primary',
      disabled: !affordable,
      onClick: () => {
        const events = [];
        const result = upgradeBuilding(game, game.humanId, building.id, events);
        if (!result.ok) {
          toast(errorText(result.reason));
          return false;
        }
        app.renderer?.handleEvents(events, performance.now());
        handleGameEvents(events);
        showHaptic('light');
        saveGame();
        updateHud(true);
      },
    });
  } else if (building.type === 'silo' && complete && game.config.nukes) {
    actions.push({
      label: t('weaponsTitle'),
      kind: 'primary',
      iconName: 'nuke',
      onClick: () => setTimeout(openBuildSheet, 0),
    });
  }
  openGameSheet({ title: t(buildingNameKey(building.type)), body, actions });
}

function openBuildSheet() {
  const game = app.game;
  if (!game) return;
  const human = game.players[game.humanId];
  if (!human || !human.alive) return;
  const cards = h('div', { class: 'bf-build-grid' });
  const types = ['city', 'port', 'factory', 'defense'];
  if (game.config.nukes) types.push('silo');
  for (const type of types) {
    const cap = BUILDING_CAPS[type] || Infinity;
    const owned = game.buildings.filter((building) => building.owner === human.id && building.type === type).length;
    const cost = costFor(game, human, type);
    const atCap = owned >= cap;
    const affordable = human.gold >= cost;
    const disabled = atCap || !affordable;
    const reason = atCap ? t('limit') : t('goldShort');
    cards.append(
      h(
        'button',
        {
          type: 'button',
          class: `bf-build-card ${disabled ? 'is-disabled' : ''}`,
          'aria-disabled': disabled ? 'true' : 'false',
          onclick: () => {
            if (disabled) {
              toast(reason);
              return;
            }
            closeSheet();
            app.buildType = type;
            setMode('build');
            showHaptic('light');
          },
        },
        h('span', { class: 'bf-build-icon' }, icon(buildingIcon(type), 22)),
        h('span', { class: 'bf-build-copy' },
          h('strong', null, t(buildingNameKey(type))),
          h('small', null, t(buildingDescKey(type))),
          h('em', null, `${count(cost)} · ${owned}/${Number.isFinite(cap) ? cap : '∞'}`),
        ),
      ),
    );
  }

  const body = h('div', { class: 'bf-stack' }, cards);
  if (game.config.nukes) {
    const silos = game.buildings.filter((building) => building.owner === human.id && building.type === 'silo' && isComplete(game, building));
    const weapons = h('div', { class: 'bf-weapons' },
      h('h3', { class: 'bf-panel-title' }, t('weaponsTitle')),
    );
    if (!silos.length) {
      weapons.append(h('p', { class: 'bf-note' }, t('noSilo')));
    } else {
      for (const weapon of ['atom', 'hydro']) {
        const info = NUKE_TYPES[weapon];
        const affordable = human.gold >= info.cost;
        weapons.append(
          h(
            'button',
            {
              type: 'button',
              class: `bf-weapon-card ${affordable ? '' : 'is-disabled'}`,
              onclick: () => {
                if (!affordable) {
                  toast(t('goldShort'));
                  return;
                }
                closeSheet();
                app.nukeType = weapon;
                setMode('nuke');
                showHaptic('light');
              },
            },
            h('span', { class: 'bf-build-icon' }, icon('nuke', 22)),
            h('span', { class: 'bf-build-copy' },
              h('strong', null, t(weapon === 'atom' ? 'atomBomb' : 'hydrogenBomb')),
              h('small', null, t(weapon === 'atom' ? 'atomDesc' : 'hydrogenDesc')),
              h('em', null, t('nukeInfo', { cost: count(info.cost), radius: info.outer })),
            ),
          ),
        );
      }
    }
    body.append(weapons);
  }
  body.append(h('p', { class: 'bf-note' }, t('buildSpacingNote')));
  openGameSheet({ title: t('buildTitle'), body, actions: [{ label: t('close'), kind: 'ghost' }] });
}

function handleBuildTap(tile) {
  const game = app.game;
  if (!game || !app.buildType) return;
  const human = game.players[game.humanId];
  const type = app.buildType;
  const check = canPlaceBuilding(game, human.id, type, tile);
  if (!check.ok) {
    toast(errorText(check.reason));
    app.renderer?.setHighlight(tile, { valid: false, radius: 1.1 });
    showHaptic('warning');
    return;
  }
  const cost = costFor(game, human, type);
  if (human.gold < cost) {
    toast(t('goldShort'));
    return;
  }
  app.renderer?.setHighlight(tile, { valid: true, radius: 1.1 });
  openGameSheet({
    title: t(buildingNameKey(type)),
    body: h(
      'div',
      { class: 'bf-stack' },
      h('p', { class: 'bf-copy' }, t(buildingDescKey(type))),
      h('p', { class: 'bf-target-cost' }, t('cost', { n: count(cost) })),
    ),
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      {
        label: t('buildTitle'),
        kind: 'primary',
        iconName: 'build',
        onClick: () => {
          const events = [];
          const result = buildAt(game, human.id, type, tile, events);
          if (!result.ok) {
            toast(errorText(result.reason));
            return false;
          }
          app.renderer?.handleEvents(events, performance.now());
          handleGameEvents(events);
          setMode('view');
          showHaptic('heavy');
          updateHud(true);
          saveGame();
        },
      },
    ],
  });
}

function handleNukeTap(tile) {
  const game = app.game;
  if (!game) return;
  const check = canLaunchNuke(game, game.humanId, app.nukeType, tile);
  if (!check.ok) {
    toast(errorText(check.reason));
    app.renderer?.setHighlight(tile, { valid: false, radius: 2 });
    showHaptic('warning');
    return;
  }
  const info = NUKE_TYPES[app.nukeType];
  app.renderer?.setHighlight(tile, { valid: true, radius: 1.2 });
  openGameSheet({
    title: t('nukeTitle'),
    body: h(
      'div',
      { class: 'bf-stack' },
      h('p', { class: 'bf-copy' }, t('nukeWarning')),
      h('p', { class: 'bf-note' }, t('nukeInfo', { cost: count(info.cost), radius: info.outer })),
    ),
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      {
        label: t('launchNuke'),
        kind: 'danger',
        iconName: 'nuke',
        onClick: () => {
          const events = [];
          const result = launchPlayerNuke(game, app.nukeType, tile, events);
          if (!result.ok) {
            toast(errorText(result.reason));
            return false;
          }
          app.renderer?.handleEvents(events, performance.now());
          handleGameEvents(events);
          setMode('view');
          showHaptic('heavy');
          saveGame();
        },
      },
    ],
  });
}

// MARK: - Diplomacy

function relationFor(game, player) {
  if (areAllied(game, game.humanId, player.id)) return t('alliedWith');
  if (game.attacks.some((attack) => (attack.attacker === game.humanId && attack.defender === player.id) || (attack.attacker === player.id && attack.defender === game.humanId))) {
    return t('atWar');
  }
  if (game.allianceRequests.some((request) => request.from === game.humanId && request.to === player.id)) return t('pendingRequest');
  return t('neutralRelation');
}

function openDiplomacySheet() {
  const game = app.game;
  if (!game) return;
  const human = game.players[game.humanId];
  const allies = playerAllies(game);
  const body = h('div', { class: 'bf-stack' });
  const incoming = playerPendingRequest(game);
  if (incoming && game.players[incoming.from]?.alive) {
    body.append(
      h(
        'div',
        { class: 'bf-request-card' },
        h('div', null, h('span', { class: 'bf-kicker' }, t('allianceOffer')), h('strong', null, nameOf(game, incoming.from)), h('small', null, t('allianceOfferBody', { name: nameOf(game, incoming.from) }))),
        h(
          'div',
          { class: 'bf-request-actions' },
          h('button', { type: 'button', class: 'bf-mini-button', onclick: () => answerOffer(incoming.id, false) }, t('decline')),
          h('button', { type: 'button', class: 'bf-mini-button is-primary', onclick: () => answerOffer(incoming.id, true) }, t('accept')),
        ),
      ),
    );
  }
  const list = h('div', { class: 'bf-diplo-list' });
  const rivals = game.players.filter((player) => player.id !== human.id && player.alive).sort((a, b) => b.tiles - a.tiles);
  for (const player of rivals) {
    const allied = areAllied(game, human.id, player.id);
    const pendingOut = game.allianceRequests.some((request) => request.from === human.id && request.to === player.id);
    const canPropose = game.config.alliances && !allied && !pendingOut && allies.length < 1;
    list.append(
      h(
        'div',
        { class: 'bf-diplo-row' },
        h('span', { class: 'bf-swatch', style: `--swatch:${player.color}` }),
        h('div', { class: 'bf-diplo-copy' },
          h('strong', null, player.name),
          h('small', null, `${t('land')} ${Math.round(landShare(game, player.id))}% · ${t('troops')} ${count(player.troops)}`),
          h('em', null,
            t(player.personality === 'aggressive' ? 'aiPersonalityAggressive' : player.personality === 'defensive' ? 'aiPersonalityDefensive' : 'aiPersonalityExpansionist'),
            ' · ',
            h('span', { class: allied ? 'is-ally' : '' }, relationFor(game, player)),
          ),
        ),
        allied
          ? h('button', { type: 'button', class: 'bf-mini-button is-danger', onclick: () => confirmBreakAlliance(player) }, t('breakAlliance'))
          : h(
              'button',
              {
                type: 'button',
                class: 'bf-mini-button',
                disabled: !canPropose || undefined,
                onclick: () => {
                  if (!canPropose) {
                    toast(t('allyLimit'));
                    return;
                  }
                  const events = [];
                  const result = proposePlayerAlliance(game, player.id, events);
                  if (!result.ok) {
                    toast(t('allyLimit'));
                    return;
                  }
                  handleGameEvents(events);
                  toast(t('pendingRequest'));
                  closeSheet();
                  updateHud(true);
                },
              },
              pendingOut ? t('pendingRequest') : t('proposeAlliance'),
            ),
      ),
    );
  }
  body.append(list);
  body.append(h('p', { class: 'bf-note' }, game.config.alliances ? t('allyLimit') : t('alliancesDisabled')));
  openGameSheet({ title: t('diplomacyTitle'), body, actions: [{ label: t('close'), kind: 'ghost' }] });
}

function answerOffer(requestId, accept) {
  const game = app.game;
  if (!game) return;
  const events = [];
  const result = answerAllianceRequest(game, requestId, accept, events);
  if (!result.ok && accept) toast(t('allyLimit'));
  app.renderer?.handleEvents(events, performance.now());
  handleGameEvents(events);
  app.offerShownFor = null;
  app.offerSheet = null;
  showHaptic(accept ? 'light' : 'warning');
  closeSheet();
  updateHud(true);
  saveGame();
}

function confirmBreakAlliance(player) {
  const game = app.game;
  if (!game) return;
  openGameSheet({
    title: t('breakAlliance'),
    body: h('p', { class: 'bf-copy' }, t('breakAllianceConfirm', { name: player.name })),
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      {
        label: t('breakAlliance'),
        kind: 'danger',
        onClick: () => {
          const events = [];
          breakPlayerAlliance(game, player.id, events);
          app.renderer?.handleEvents(events, performance.now());
          handleGameEvents(events);
          toast(t('allianceBroken', { name: player.name }));
          showHaptic('warning');
          updateHud(true);
          saveGame();
        },
      },
    ],
  });
}

function maybeShowAllianceOffer() {
  const game = app.game;
  if (!game || app.screen !== 'game' || app.sheetOpen || app.paused || app.resultRecorded) return;
  const request = playerPendingRequest(game);
  if (!request) {
    app.offerShownFor = null;
    return;
  }
  if (app.offerShownFor === request.id) return;
  app.offerShownFor = request.id;
  const from = game.players[request.from];
  if (!from) return;
  const body = h(
    'div',
    { class: 'bf-stack' },
    h('div', { class: 'bf-target-head' },
      h('span', { class: 'bf-swatch', style: `--swatch:${from.color}` }),
      h('div', null, h('span', { class: 'bf-kicker' }, t('allianceOffer')), h('strong', null, from.name), h('small', null, `${t('land')} ${Math.round(landShare(game, from.id))}%`)),
    ),
    h('p', { class: 'bf-copy' }, t('allianceOfferBody', { name: from.name })),
  );
  app.offerSheet = openGameSheet({
    title: t('allianceOffer'),
    body,
    dismissible: false,
    onClose: () => {
      app.offerSheet = null;
    },
    actions: [
      { label: t('decline'), kind: 'ghost', onClick: () => { answerOffer(request.id, false); } },
      { label: t('accept'), kind: 'primary', onClick: () => { answerOffer(request.id, true); } },
    ],
  });
  showHaptic('warning');
}

// MARK: - Pause, end and rematch

function openPauseSheet() {
  const game = app.game;
  if (!game || app.resultRecorded) return;
  if (app.sheetOpen) return;
  app.paused = true;
  saveGame();
  const human = game.players[game.humanId];
  const body = h(
    'div',
    { class: 'bf-stack' },
    h('p', { class: 'bf-copy' }, t('pausedHint')),
    h(
      'div',
      { class: 'bf-meta-grid bf-pause-stats' },
      h('div', null, h('span', null, t('land')), h('strong', null, `${Math.round(landShare(game, human.id))}%`)),
      h('div', null, h('span', null, t('troops')), h('strong', null, count(human.troops))),
      h('div', null, h('span', null, t('gold')), h('strong', null, count(human.gold))),
      h('div', null, h('span', null, t('population')), h('strong', null, count(populationOf(game, human)))),
      h('div', null, h('span', null, t('duration')), h('strong', null, clock(game.tick))),
      h('div', null, h('span', null, t('opponents')), h('strong', null, `${game.players.filter((player) => player.alive && player.id !== human.id).length}/${game.players.length - 1}`)),
    ),
    chipRow(t('theme'), [
      { id: 'system', label: t('themeSystem') },
      { id: 'light', label: t('themeLight') },
      { id: 'dark', label: t('themeDark') },
    ], app.themePref, (value) => {
      app.themePref = value;
      prefs.set(THEME_KEY, value);
      app.theme = applyTheme(value);
      app.renderer?.setTheme(app.theme);
      showHaptic('light');
    }),
    toggleRow(t('haptics'), prefs.get(HAPTICS_KEY, true), (value) => {
      prefs.set(HAPTICS_KEY, value);
      haptics.setEnabled(value);
      if (value) showHaptic('light');
    }),
    h(
      'div',
      { class: 'bf-pause-links' },
      h('button', { type: 'button', class: 'bf-foot-link', onclick: () => { closeSheet(); app.paused = true; showHowTo(); } }, t('howToPlay')),
      h('button', { type: 'button', class: 'bf-foot-link', onclick: () => confirmRestartMatch() }, t('restart')),
    ),
  );
  openGameSheet({
    title: t('paused'),
    body,
    onClose: () => {
      if (!app.resultRecorded && app.screen === 'game') app.paused = false;
    },
    actions: [
      { label: t('resume'), kind: 'primary', iconName: 'play' },
      {
        label: t('saveQuit'),
        kind: 'ghost',
        onClick: () => {
          confirmQuitMatch();
          return false;
        },
      },
    ],
  });
}

function confirmQuitMatch() {
  const game = app.game;
  if (!game) return;
  openGameSheet({
    title: t('confirmQuit'),
    body: h('p', { class: 'bf-copy' }, t('confirmQuitBody')),
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      {
        label: t('saveQuit'),
        kind: 'primary',
        onClick: () => {
          saveGameNow().then(() => {
            app.paused = false;
            showHome();
          });
          return false;
        },
      },
    ],
  });
  app.paused = true;
}

function confirmRestartMatch() {
  if (!app.game) return;
  openGameSheet({
    title: t('confirmRestart'),
    body: h('p', { class: 'bf-copy' }, t('confirmRestartBody')),
    actions: [
      { label: t('cancel'), kind: 'ghost' },
      { label: t('restart'), kind: 'danger', iconName: 'restart', onClick: () => { rematchMatch(); return false; } },
    ],
  });
  app.paused = true;
}

async function rematchMatch() {
  const config = app.lastStart;
  if (!config) {
    showHome();
    return;
  }
  closeSheet();
  const loading = showLoading();
  await nextFrame();
  const seed = config.mode === 'campaign' ? config.seed : randomSeed();
  let world;
  try {
    world = generateWorld({ seed, type: config.mapType, size: config.mapSize });
  } catch {
    loading.remove();
    toast(t('errorBody'));
    showHome();
    return;
  }
  loading.remove();
  startMatch({ ...config, seed }, world, suggestSpawn(world, seed));
}

function changeSetup() {
  closeSheet();
  const mode = app.lastStart?.mode || 'custom';
  if (mode === 'campaign') showCampaigns();
  else openSetup(mode === 'quick' ? 'quick' : mode === 'sandbox' ? 'sandbox' : 'custom');
}

function finishMatch() {
  const game = app.game;
  if (!game || app.resultRecorded || !game.result) return;
  app.resultRecorded = true;
  app.paused = true;
  app.hudSignature = '';
  app.lastAttackListSignature = '';
  updateProfile(game.result);
  discardSave();
  closeSheet();
  app.paused = true;
  const human = game.players[game.humanId];
  const result = game.result;
  const victory = result.outcome === 'victory';
  if (victory) showHaptic('light');
  else showHaptic('warning');
  const threshold = Math.round(result.threshold ?? winThreshold(game));
  const reason = victory
    ? result.reason === 'last'
      ? t('victoryLast')
      : t('victoryLand', { n: Math.round(landShare(game, human.id)) })
    : result.reason === 'eliminated'
      ? t('defeatEliminated')
      : t('defeatLand', {
          name: nameOf(game, result.winnerId),
          n: Math.round(landShare(game, result.winnerId)),
        });
  const stats = human.stats;
  const statItems = [
    [t('duration'), clock(game.tick)],
    [t('peakLand'), `${Math.round((human.peakTiles / Math.max(1, game.world.landTiles)) * 100)}%`],
    [t('tilesCaptured'), count(stats.tilesCaptured)],
    [t('population'), count(populationOf(game, human))],
    [t('troopsKilled'), count(stats.troopsKilled)],
    [t('troopsLost'), count(stats.troopsLost)],
    [t('buildingsBuilt'), String(stats.buildingsBuilt)],
    [t('nukesLaunched'), String(stats.nukesLaunched)],
  ];
  const ranking = [...game.players].sort((a, b) => b.tiles - a.tiles);
  const end = h(
    'div',
    { class: `bf-end ${victory ? 'is-victory' : 'is-defeat'}` },
    h(
      'div',
      { class: 'bf-end-card' },
      h('span', { class: 'bf-kicker' }, t('matchStats')),
      h('h1', null, victory ? t('victory') : t('defeat')),
      h('p', { class: 'bf-end-reason' }, reason),
      h(
        'div',
        { class: 'bf-end-stats' },
        statItems.map(([label, value]) => h('div', null, h('span', null, label), h('strong', null, value))),
      ),
      h('h2', { class: 'bf-end-title' }, t('ranking')),
      h(
        'div',
        { class: 'bf-ranking' },
        ranking.map((player, index) =>
          h(
            'div',
            { class: `bf-rank-row ${player.id === human.id ? 'is-you' : ''}` },
            h('span', { class: 'bf-rank-num' }, String(index + 1)),
            h('span', { class: 'bf-swatch', style: `--swatch:${player.color}` }),
            h('span', { class: 'bf-rank-name' }, player.id === human.id ? t('yourRealm') : player.name),
            h('span', { class: 'bf-rank-land' }, `${Math.round(landShare(game, player.id))}%`),
            h('span', { class: 'bf-rank-troops' }, count(player.troops)),
          ),
        ),
      ),
      h(
        'div',
        { class: 'bf-end-actions' },
        actionButton(t('rematch'), () => { rematchMatch(); }, { kind: 'primary', iconName: 'restart' }),
        actionButton(t('changeSetup'), changeSetup, { kind: 'secondary' }),
        actionButton(t('home'), showHome, { kind: 'ghost' }),
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'bf-foot-link bf-share',
          onclick: async () => {
            const text = `${t('title')} — ${victory ? t('victory') : t('defeat')} · ${clock(game.tick)} · ${Math.round(landShare(game, human.id))}% ${t('land')}`;
            const done = await copyText(text);
            toast(done ? t('copied') : t('errorBody'));
          },
        },
        t('shareResult'),
      ),
    ),
  );
  app.hud?.endHost.replaceChildren(end);
  app.gameNode?.classList.add('is-ended');
  if (app.hud) {
    app.hud.rush.hidden = true;
    app.hud.alert.hidden = true;
    app.hud.hint.hidden = true;
    app.hud.pauseVeil.hidden = true;
  }
  updateHud(true);
}

// MARK: - Boot and lifecycle

const [savedRaw, profileRaw] = await Promise.all([store.get('save'), store.get('profile')]);
app.profile = normalizeProfile(profileRaw);
if (savedRaw && savedRaw.version === SAVE_VERSION && validateSave(savedRaw.game).ok && savedRaw.game.phase !== 'ended') {
  app.save = savedRaw;
} else if (savedRaw) {
  store.delete('save').catch(() => {});
}

function handleVisibility() {
  const hidden = document.visibilityState === 'hidden';
  app.autoPaused = hidden;
  if (hidden) {
    if (app.screen === 'game') saveGame();
  } else {
    app.lastFrame = performance.now();
  }
}

document.addEventListener('visibilitychange', handleVisibility);
window.addEventListener('pagehide', () => {
  if (app.screen === 'game') saveGame();
});

if (native?.on) {
  try {
    native.on('pause', () => {
      app.autoPaused = true;
      if (app.screen === 'game') saveGame();
    });
    native.on('resume', () => {
      app.autoPaused = false;
      app.lastFrame = performance.now();
    });
    native.on('back', () => {
      if (app.sheetOpen && app.sheet) {
        if (app.sheet.dismissible !== false) closeSheet();
        return;
      }
      if (app.screen === 'game') {
        if (app.resultRecorded) showHome();
        else openPauseSheet();
      } else if (app.screen === 'home') {
        host.close();
      } else if (app.screen === 'spawn') {
        const mode = app.pending?.config.mode;
        app.pending = null;
        if (mode === 'campaign') showCampaigns();
        else openSetup(mode === 'quick' ? 'quick' : mode === 'sandbox' ? 'sandbox' : 'custom');
      } else if (app.screen === 'setup' || app.screen === 'campaigns') {
        showHome();
      }
    });
  } catch {
    // Older hosts without event subscriptions simply keep working.
  }
}

const systemTheme = window.matchMedia?.('(prefers-color-scheme: dark)');
if (systemTheme?.addEventListener) {
  systemTheme.addEventListener('change', () => {
    if (app.themePref !== 'system') return;
    app.theme = applyTheme('system');
    if (app.renderer) app.renderer.setTheme(app.theme);
    if (app.screen === 'home') showHome();
    else if (app.screen === 'campaigns') showCampaigns();
    else if (app.screen === 'setup' && app.setup) renderSetup(true);
    else if (app.screen === 'spawn' && app.pending) showSpawnScreen({ keepSelection: true });
  });
}

try {
  document.addEventListener('gesturestart', (event) => event.preventDefault(), { passive: false });
} catch {
  // Safari-only event; ignoring this is harmless elsewhere.
}

window.addEventListener('resize', () => {
  if (app.renderer) app.renderer.resize();
});

// A tiny read-only hook for store screenshots and end-to-end tests. It exposes
// no controls, only state, so it cannot be used to cheat through the UI.
Object.defineProperty(window, '__borderfall', {
  value: {
    get screen() {
      return app.screen;
    },
    get game() {
      return app.game;
    },
    get paused() {
      return app.paused;
    },
    get renderer() {
      return app.renderer;
    },
  },
  enumerable: false,
});

showHome();
host.ready();

