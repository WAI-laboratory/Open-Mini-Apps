import {
  copyText,
  createI18n,
  h,
  host,
  openSheet,
  render,
  toast,
} from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import {
  AUTO_REFRESH_MS,
  DEFAULT_SETTINGS,
  EONET_LIMIT,
  GROUPS,
  GROUP_BY_ID,
  GROUP_IDS,
  MAGNITUDE_BINS,
  MAGNITUDE_OPTIONS,
  MAX_EVENTS,
  RANGES,
  RANGE_BY_ID,
  REGIONS,
  alertLabelKey,
  computeStats,
  customRangeFromSettings,
  displaySubtitle,
  displayTitle,
  eventsInBounds,
  filterEvents,
  formatCount,
  formatCoordinates,
  formatDate,
  formatDateTime,
  formatDepth,
  formatMagnitude,
  formatPercent,
  formatRelativeTime,
  formatShortDate,
  formatUtcDateTime,
  groupCounts,
  groupTitleKey,
  measurementsFor,
  mergeEvents,
  normalizeEonet,
  normalizeUsgs,
  querySignature,
  rangeTitleKey,
  regionTitleKey,
  resolveRange,
  sameSavedView,
  sanitizeFavorites,
  sanitizeSettings,
  savedViewName,
  sortEvents,
  statusLabelKey,
  utcDateString,
  withAreas,
} from './earth.js';
import {
  countryName,
  isWorldView,
  lookupArea,
  prepareCountryIndex,
  regionForContinent,
  searchPlaces,
} from './geo.js';
import { createEarthProvider } from './providers.js';
import { createMapView } from './map.js';
import { icon } from './icons.js';

const t = createI18n(STRINGS);
const locale = host.locale || t.locale;
document.documentElement.lang = t.locale;
document.title = t('title');

const root = document.getElementById('app');
const MOBILE_QUERY = '(max-width: 899px)';
const DARK_QUERY = '(prefers-color-scheme: dark)';
const FEED_PAGE = 120;
const MAX_FAVORITES = 12;
const DAY_MS = 24 * 60 * 60 * 1000;

const provider = createEarthProvider({
  platformOrigin: host.platformOrigin,
  inHost: host.inSnapnote,
});

let store;
let mapView;
let refs = {};
let autoTimer;
let mediaDark;
let mediaMobile;
let requestId = 0;
let resizeTimer;
let lastFocusBeforeDetails = null;
let dragStart = null;

const state = {
  settings: { ...DEFAULT_SETTINGS },
  favorites: [],
  geo: {
    countries: { type: 'FeatureCollection', features: [] },
    lakes: { type: 'FeatureCollection', features: [] },
    rivers: { type: 'FeatureCollection', features: [] },
    cities: [],
    index: [],
  },
  data: {
    events: [],
    fetchedAt: 0,
    query: null,
    providers: {},
    truncated: {},
    cached: false,
    partial: false,
  },
  pendingQuery: null,
  lastSnapshot: null,
  usingSnapshot: false,
  load: { status: 'idle', id: 0, controller: null, error: null, silent: false, failedAt: 0, lastForceAt: 0 },
  filteredEvents: [],
  visibleEvents: [],
  chipCounts: Object.fromEntries(GROUP_IDS.map((id) => [id, 0])),
  view: { bounds: null, zoom: 1.4, center: { lat: 18, lon: 12 } },
  selectedKey: null,
  lastPlace: null,
  search: { query: '', results: [], active: 0, open: false, timer: null },
  feedLimit: FEED_PAGE,
  mapFailed: false,
  mapReady: false,
  mobile: false,
  online: true,
  booted: false,
  resolvedTheme: 'dark',
};

// MARK: - Small helpers

function online() {
  return typeof navigator === 'undefined' || navigator.onLine !== false;
}

function isMobileNow() {
  try {
    return window.matchMedia(MOBILE_QUERY).matches;
  } catch {
    return window.innerWidth < 900;
  }
}

function darkNow() {
  try {
    return window.matchMedia(DARK_QUERY).matches;
  } catch {
    return true;
  }
}

function persist(key, value) {
  if (!store) return Promise.resolve();
  return Promise.resolve(store.set(key, value)).catch(() => undefined);
}

function saveSettings() {
  return persist('settings', state.settings);
}

function saveFavorites() {
  return persist('favorites', state.favorites);
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function groupLabel(id) {
  return t(groupTitleKey(id));
}

function providerLabel(id) {
  return id === 'usgs' ? t('providerUsgs') : t('providerEonet');
}

function rawGroupColor(groupId) {
  return GROUP_BY_ID[groupId]?.color || '#8e8e93';
}

function relativeAgo(value) {
  if (!value) return '';
  const diff = Date.now() - value;
  if (diff < 45000) return t('justNow');
  return formatRelativeTime(Date.now(), value, locale);
}

function exactTime(value) {
  return value ? formatDateTime(value, locale) : t('notReported');
}

function errorText(error) {
  if (!error) return t('unknownError');
  if (error.reason === 'order') return t('customOrder');
  if (error.reason === 'dates') return t('customInvalid');
  if (error.reason === 'future') return t('customFuture');
  if (error.reason === 'long') return t('customLong');
  if (error.reason === 'range') return t('rangeErrorRange');
  if (!online()) return t('networkError');
  if (error.code === 'rate_limited') return t('rateLimited');
  if (error.code === 'timeout') return t('timeoutError');
  if (error.code === 'server' || error.code === 'http' || error.code === 'bad_response') return t('serverError');
  if (error.code === 'invalid') return t('fetchFailed');
  if (error.code === 'aborted') return t('requestCancelled');
  return online() ? t('networkError') : t('networkError');
}

function svgNode(tag, attrs = {}) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [name, value] of Object.entries(attrs)) {
    if (value === undefined || value === null || value === false) continue;
    node.setAttribute(name, String(value));
  }
  return node;
}

function iconButton(name, label, onClick, { className = '', size = 18 } = {}) {
  return h(
    'button',
    {
      type: 'button',
      class: `earth-icon-button ${className}`.trim(),
      'aria-label': label,
      title: label,
      onclick: onClick,
    },
    icon(name, { size }),
  );
}

function sectionHeading(text) {
  return h('h3', { class: 'details-heading' }, text);
}

function sameDay(a, b) {
  const left = new Date(a);
  const right = new Date(b);
  return (
    left.getFullYear() === right.getFullYear() &&
    left.getMonth() === right.getMonth() &&
    left.getDate() === right.getDate()
  );
}

function feedDayLabel(value) {
  if (sameDay(value, Date.now())) return t('today');
  if (sameDay(value, Date.now() - DAY_MS)) return t('yesterday');
  return formatDate(value, locale, { weekday: 'short', month: 'short', day: 'numeric' });
}

function formatHour(value) {
  return formatDate(value, locale, { hour: 'numeric' });
}

function rangePresetMagnitude(rangeId) {
  return RANGE_BY_ID[rangeId]?.defaultMinMagnitude ?? 0;
}

function rangeWindowLabel(query) {
  if (!query) return '';
  const options = query.custom
    ? { month: 'short', day: 'numeric', timeZone: 'UTC' }
    : { month: 'short', day: 'numeric' };
  return t(query.custom ? 'datasetRangeUtc' : 'datasetRange', {
    from: formatDate(query.from, locale, options),
    to: formatDate(query.to, locale, options),
  });
}

function defaultCustomDates() {
  const now = Date.now();
  return {
    from: utcDateString(now - 7 * DAY_MS),
    to: utcDateString(now),
  };
}

// MARK: - Theme and layout

function applyTheme() {
  const resolved = state.settings.theme === 'auto' ? (darkNow() ? 'dark' : 'light') : state.settings.theme;
  state.resolvedTheme = resolved;
  document.documentElement.dataset.theme = resolved;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#050d17' : '#e7eef4');
  if (mapView) mapView.setTheme(resolved);
  paintThemeButton();
  paintThemeOptions();
}

function paintThemeButton() {
  if (!refs.themeButton) return;
  const toLight = state.resolvedTheme === 'dark';
  const label = toLight ? t('themeLight') : t('themeDark');
  refs.themeButton.replaceChildren(icon(toLight ? 'sun' : 'moon', { size: 18 }));
  refs.themeButton.setAttribute('aria-label', label);
  refs.themeButton.setAttribute('title', label);
}

function paintThemeOptions() {
  if (!refs.themeOptions) return;
  for (const button of refs.themeOptions.querySelectorAll('[data-theme-option]')) {
    button.setAttribute('aria-pressed', button.dataset.themeOption === state.settings.theme ? 'true' : 'false');
  }
}

function setTheme(theme) {
  state.settings.theme = theme;
  saveSettings();
  applyTheme();
}

function toggleTheme() {
  setTheme(state.resolvedTheme === 'dark' ? 'light' : 'dark');
}

function setSidebarOpen(open) {
  state.settings.sidebarOpen = Boolean(open);
  saveSettings();
  updateLayoutState();
}

function setSheet(expanded) {
  const next = expanded === 'full' ? 'full' : 'peek';
  state.settings.sheet = next;
  saveSettings();
  if (refs.sidebar) refs.sidebar.dataset.expanded = next;
  if (refs.shell) refs.shell.classList.toggle('sheet-full', next === 'full');
  if (refs.sheetHandle) {
    refs.sheetHandle.setAttribute('aria-expanded', next === 'full' ? 'true' : 'false');
    refs.sheetHandle.setAttribute('aria-label', next === 'full' ? t('sheetCollapse') : t('sheetExpand'));
  }
  // The map canvas keeps the full viewport behind the sheet; only its padding
  // changes, so do not resize (a resize can cancel a camera animation).
  updateMapPadding();
}

function updateLayoutState() {
  const mobile = isMobileNow();
  state.mobile = mobile;
  if (!refs.shell) return;
  refs.shell.classList.toggle('is-mobile', mobile);
  refs.shell.classList.toggle('sidebar-open', !mobile && state.settings.sidebarOpen);
  refs.shell.classList.toggle('sidebar-closed', !mobile && !state.settings.sidebarOpen);
  refs.shell.classList.toggle('sheet-full', mobile && state.settings.sheet === 'full');
  if (refs.sidebar) {
    refs.sidebar.dataset.expanded = mobile ? state.settings.sheet : 'desktop';
    const hidden = !mobile && !state.settings.sidebarOpen;
    refs.sidebar.setAttribute('aria-hidden', hidden ? 'true' : 'false');
    refs.sidebar.inert = hidden;
  }
  if (refs.sidebarToggle) {
    refs.sidebarToggle.setAttribute('aria-expanded', state.settings.sidebarOpen ? 'true' : 'false');
    refs.sidebarToggle.setAttribute('aria-label', state.settings.sidebarOpen ? t('sidebarHide') : t('sidebarShow'));
  }
  updateMapPadding();
}

function paddingForLayout() {
  const mobile = isMobileNow();
  if (mobile) {
    return {
      top: 78,
      bottom: state.settings.sheet === 'full' ? 20 : 178,
      left: 12,
      right: 12,
    };
  }
  const wide = window.innerWidth >= 1180;
  const detailsOpen = Boolean(state.selectedKey);
  return {
    top: 84,
    bottom: 38,
    left: state.settings.sidebarOpen ? (wide ? 404 : 366) : 24,
    // No right margin at the world view: the padded area then reaches the
    // screen edge and a world copy cannot peek out beside the sidebar.
    right: detailsOpen ? (wide ? 396 : 356) : 0,
  };
}

function updateMapPadding() {
  if (!mapView) return;
  mapView.setPadding(paddingForLayout());
}

function resolveThemeMedia() {
  applyTheme();
}

// MARK: - Geo assets

async function fetchJson(path) {
  const response = await fetch(new URL(path, document.baseURI), { cache: 'force-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status} for ${path}`);
  return response.json();
}

async function loadGeoAssets() {
  const results = await Promise.allSettled([
    fetchJson('data/countries.geo.json'),
    fetchJson('data/lakes.geo.json'),
    fetchJson('data/rivers.geo.json'),
    fetchJson('data/cities.json'),
  ]);
  const countries = results[0].status === 'fulfilled' ? results[0].value : state.geo.countries;
  const lakes = results[1].status === 'fulfilled' ? results[1].value : state.geo.lakes;
  const rivers = results[2].status === 'fulfilled' ? results[2].value : state.geo.rivers;
  const cities = results[3].status === 'fulfilled' && Array.isArray(results[3].value) ? results[3].value : [];
  return {
    countries,
    lakes,
    rivers,
    cities,
    index: prepareCountryIndex(countries && countries.features),
  };
}

// MARK: - Queries and data

function currentRange() {
  return resolveRange(state.settings.range, {
      ...customRangeFromSettings(state.settings),
  });
}

function currentQuery() {
  const range = currentRange();
  if (!range.ok) return { error: range };
  const query = {
    rangeId: range.rangeId,
    from: range.from,
    to: range.to,
    days: range.days,
    custom: range.custom,
    minMagnitude: state.settings.minMagnitude,
  };
  return { ...query, signature: querySignature(query) };
}

function savedSnapshotIsValid(snapshot) {
  return Boolean(
    snapshot &&
      snapshot.version === 1 &&
      typeof snapshot.signature === 'string' &&
      snapshot.query &&
      Number.isFinite(snapshot.query.from) &&
      Number.isFinite(snapshot.query.to) &&
      Array.isArray(snapshot.events) &&
      Number.isFinite(snapshot.fetchedAt),
  );
}

function dataFromSnapshot(snapshot, { cached = true } = {}) {
  const events = withAreas(
    sortEvents(Array.isArray(snapshot.events) ? snapshot.events : []),
    (lat, lon) => lookupArea(state.geo.index, lat, lon),
  );
  return {
    events,
    fetchedAt: snapshot.fetchedAt,
    query: { ...snapshot.query, signature: snapshot.signature },
    providers: snapshot.providers || {},
    truncated: snapshot.truncated || {},
    cached,
    partial: Boolean(snapshot.partial),
  };
}

function applySavedSnapshot(snapshot) {
  if (!savedSnapshotIsValid(snapshot)) return false;
  requestId += 1;
  if (state.load.controller) {
    state.load.controller.abort();
    state.load.controller = null;
  }
  state.settings.range = RANGE_BY_ID[snapshot.query.rangeId] ? snapshot.query.rangeId : state.settings.range;
  if (snapshot.query.custom) {
    state.settings.customFrom = utcDateString(snapshot.query.from);
    state.settings.customTo = utcDateString(snapshot.query.to);
  }
  state.settings.minMagnitude = Number(snapshot.query.minMagnitude) || 0;
  state.data = dataFromSnapshot(snapshot, { cached: true });
  state.usingSnapshot = true;
  state.pendingQuery = null;
  state.load.status = 'idle';
  state.load.error = null;
  state.load.failedAt = 0;
  state.feedLimit = FEED_PAGE;
  saveSettings();
  syncControls();
  recompute();
  renderAll();
  return true;
}

async function loadData({ force = false, silent = false } = {}) {
  if (force) {
    // A repeated tap on refresh must not turn into a burst of EONET requests.
    if (Date.now() - state.load.lastForceAt < 10000) {
      if (!silent) toast(t('waitMoment'));
      return;
    }
    state.load.lastForceAt = Date.now();
  }
  // A new selection supersedes any request already in flight, even when the
  // new selection is invalid and no request will be made.
  const id = ++requestId;
  if (state.load.controller) {
    state.load.controller.abort();
    state.load.controller = null;
  }
  const query = currentQuery();
  if (query.error) {
    state.load.status = 'error';
    state.load.failedAt = Date.now();
    state.load.error = query.error;
    state.pendingQuery = null;
    renderStatus();
    renderFeed();
    return;
  }
  const controller = new AbortController();
  state.load.controller = controller;
  state.load.id = id;
  state.load.silent = silent;
  state.load.error = null;
  state.load.status = state.data.events.length ? 'refreshing' : 'loading';
  state.pendingQuery = query;
  state.usingSnapshot = false;
  renderStatus();
  renderFeed();
  renderTopbar();

  const eonetCalls = query.custom
    ? [provider.eonet({ from: query.from, to: query.to, limit: EONET_LIMIT }, { signal: controller.signal, force })]
    : [
        provider.eonet({ days: query.days, status: 'open', limit: EONET_LIMIT }, { signal: controller.signal, force }),
        provider.eonet({ days: query.days, status: 'closed', limit: EONET_LIMIT }, { signal: controller.signal, force }),
      ];
  const calls = [
    provider.usgs(
      { from: query.from, to: query.to, minMagnitude: query.minMagnitude, limit: MAX_EVENTS },
      { signal: controller.signal, force },
    ),
    ...eonetCalls,
  ];

  let settled;
  try {
    settled = await Promise.allSettled(calls);
  } catch (error) {
    settled = [];
    state.load.error = error;
  }
  if (controller.signal.aborted || id !== requestId) return;

  const usgsResult = settled[0];
  const eonetResults = settled.slice(1);
  const usgsOk = Boolean(usgsResult && usgsResult.status === 'fulfilled');
  const eonetOk = eonetResults.some((result) => result && result.status === 'fulfilled');
  const eonetCount = eonetResults.filter((result) => result && result.status === 'fulfilled').length;

  const previousMatches = state.data.query && state.data.query.signature === query.signature;
  const previousUsgs = previousMatches ? state.data.events.filter((event) => event.provider === 'usgs') : [];
  const previousEonet = previousMatches ? state.data.events.filter((event) => event.provider === 'eonet') : [];

  let usgsEvents = [];
  let usgsTruncated = false;
  if (usgsOk) {
    try {
      usgsEvents = normalizeUsgs(usgsResult.value.json);
      const features = usgsResult.value.json && Array.isArray(usgsResult.value.json.features) ? usgsResult.value.json.features.length : 0;
      usgsTruncated = features >= MAX_EVENTS;
    } catch {
      usgsEvents = [];
    }
  } else {
    usgsEvents = previousUsgs;
  }

  let eonetEvents = [];
  let eonetTruncated = false;
  if (eonetOk) {
    for (const result of eonetResults) {
      if (!result || result.status !== 'fulfilled') continue;
      const payload = result.value.json;
      const events = normalizeEonet(payload, { from: query.from, to: query.to });
      eonetEvents = eonetEvents.concat(events);
      const count = payload && Array.isArray(payload.events) ? payload.events.length : 0;
      if (count >= EONET_LIMIT) eonetTruncated = true;
    }
  } else {
    eonetEvents = previousEonet;
  }

  const anySuccess = usgsOk || eonetOk;
  if (!anySuccess && !previousMatches) {
    state.load.status = 'error';
    state.load.failedAt = Date.now();
    state.load.error = usgsResult && usgsResult.status === 'rejected' ? usgsResult.reason : eonetResults.find((result) => result.status === 'rejected')?.reason;
    state.pendingQuery = null;
    renderStatus();
    renderFeed();
    renderTopbar();
    return;
  }

  if (!anySuccess && previousMatches) {
    state.load.status = 'error';
    state.load.failedAt = Date.now();
    state.load.error = usgsResult && usgsResult.status === 'rejected' ? usgsResult.reason : eonetResults.find((result) => result.status === 'rejected')?.reason;
    state.pendingQuery = null;
    renderStatus();
    renderFeed();
    renderTopbar();
    return;
  }

  let events = mergeEvents(usgsEvents, eonetEvents);
  events = withAreas(events, (lat, lon) => lookupArea(state.geo.index, lat, lon));
  events = filterEvents(events, {
    groups: [],
    region: 'all',
    minMagnitude: query.minMagnitude,
    from: query.from,
    to: query.to,
  });

  const providers = {
    usgs: {
      status: usgsOk ? 'ok' : usgsEvents.length ? 'cached' : 'error',
      count: usgsEvents.length,
      via: usgsOk ? usgsResult.value.via : '',
      error: usgsOk ? null : usgsResult.reason,
    },
    eonet: {
      status: eonetOk ? 'ok' : eonetEvents.length ? 'cached' : 'error',
      count: eonetEvents.length,
      via: eonetOk ? eonetResults.find((result) => result.status === 'fulfilled')?.value.via || '' : '',
      error: eonetOk ? null : eonetResults.find((result) => result.status === 'rejected')?.reason,
      partial: eonetOk && eonetCount < eonetCalls.length,
    },
  };
  const partial = !usgsOk || !eonetOk || providers.eonet.partial;
  const fetchedAt = Date.now();
  const newQuery = { ...query };
  const previousSignature = state.data.query ? state.data.query.signature : '';
  state.data = {
    events,
    fetchedAt,
    query: newQuery,
    providers,
    truncated: { usgs: usgsTruncated, eonet: eonetTruncated },
    cached: false,
    partial,
  };
  state.pendingQuery = null;
  state.load.status = 'idle';
  state.load.error = null;
  state.load.failedAt = 0;
  state.usingSnapshot = false;
  if (previousSignature !== query.signature) state.feedLimit = FEED_PAGE;
  if (state.selectedKey && !events.some((event) => event.key === state.selectedKey)) state.selectedKey = null;
  recompute();
  renderAll();
  if (!silent) toast(t('dataRefreshed'));

  const snapshot = {
    version: 1,
    signature: query.signature,
    query: newQuery,
    events,
    fetchedAt,
    providers,
    truncated: { usgs: usgsTruncated, eonet: eonetTruncated },
    partial,
  };
  state.lastSnapshot = snapshot;
  persist('snapshot', snapshot);
}

// MARK: - Selection, filtering and views

function recompute() {
  const query = state.data.query;
  const filters = {
    groups: state.settings.groups,
    region: state.settings.region,
    minMagnitude: state.settings.minMagnitude,
    from: query ? query.from : -Infinity,
    to: query ? query.to : Infinity,
  };
  state.filteredEvents = filterEvents(state.data.events, filters);
  const bounds = state.view.bounds;
  state.visibleEvents =
    state.settings.syncMap && bounds && !isWorldView(bounds)
      ? eventsInBounds(state.filteredEvents, bounds)
      : state.filteredEvents;
  state.chipCounts = groupCounts(state.data.events, { ...filters, groups: [] });
  if (state.selectedKey && !state.filteredEvents.some((event) => event.key === state.selectedKey)) {
    clearSelection();
  }
}

function recomputeVisible() {
  const query = state.data.query;
  const filters = {
    groups: state.settings.groups,
    region: state.settings.region,
    minMagnitude: state.settings.minMagnitude,
    from: query ? query.from : -Infinity,
    to: query ? query.to : Infinity,
  };
  state.filteredEvents = filterEvents(state.data.events, filters);
  const bounds = state.view.bounds;
  state.visibleEvents =
    state.settings.syncMap && bounds && !isWorldView(bounds)
      ? eventsInBounds(state.filteredEvents, bounds)
      : state.filteredEvents;
}

function applyFilters() {
  recompute();
  if (mapView) mapView.setEvents(state.filteredEvents);
  state.feedLimit = FEED_PAGE;
  renderAll();
}

function selectedEvent() {
  if (!state.selectedKey) return null;
  return state.data.events.find((event) => event.key === state.selectedKey) || null;
}

function selectEvent(key, { fly = false, focus = false } = {}) {
  if (!key) {
    clearSelection();
    return;
  }
  const event = state.data.events.find((item) => item.key === key);
  if (!event) return;
  if (document.activeElement && document.activeElement.closest && document.activeElement.closest('.earth-feed-row')) {
    lastFocusBeforeDetails = document.activeElement;
  } else {
    lastFocusBeforeDetails = null;
  }
  state.selectedKey = key;
  if (mapView) mapView.setSelected(event);
  renderDetails();
  markSelectedRow();
  if (state.mobile && state.settings.sheet === 'full') setSheet('peek');
  updateMapPadding();
  if (fly && mapView) mapView.flyToEvent(event);
  if (focus && refs.details) {
    const close = refs.details.querySelector('.details-close');
    if (close) window.setTimeout(() => close.focus({ preventScroll: true }), 60);
  }
}

function clearSelection({ returnFocus = false } = {}) {
  if (!state.selectedKey) return;
  state.selectedKey = null;
  if (mapView) mapView.setSelected(null);
  if (refs.shell) refs.shell.classList.remove('details-open');
  if (refs.details) {
    refs.details.hidden = true;
    refs.details.replaceChildren();
  }
  markSelectedRow();
  updateMapPadding();
  if (returnFocus && lastFocusBeforeDetails && typeof lastFocusBeforeDetails.focus === 'function') {
    lastFocusBeforeDetails.focus({ preventScroll: true });
  }
}

function markSelectedRow() {
  if (!refs.feed) return;
  for (const row of refs.feed.querySelectorAll('.earth-feed-row')) {
    const selected = row.dataset.key === state.selectedKey;
    row.classList.toggle('is-selected', selected);
    row.setAttribute('aria-pressed', selected ? 'true' : 'false');
  }
}

// MARK: - Layout

function buildBootScreen() {
  render(
    root,
    h(
      'div',
      { class: 'earth-boot' },
      h('div', { class: 'boot-glow', 'aria-hidden': 'true' }),
      h('div', { class: 'boot-mark' }, icon('globe', { size: 44, strokeWidth: 1.4 })),
      h('h1', null, t('title')),
      h('p', null, t('loading')),
      h('span', { class: 'boot-dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i')),
    ),
  );
}

function buildLayout() {
  const regionOptions = [
    h('option', { value: 'all' }, t('regionAll')),
    ...REGIONS.filter((region) => region.id !== 'ocean').map((region) => h('option', { value: region.id }, t(regionTitleKey(region.id)))),
    h('option', { value: 'ocean' }, t('regionOcean')),
  ];
  const magnitudeOptions = MAGNITUDE_OPTIONS.map((value) =>
    h('option', { value: String(value) }, value === 0 ? t('magnitudeAll') : t('magnitudeMin', { value: formatMagnitude(value, locale) })),
  );

  const searchInput = h('input', {
    id: 'earth-search',
    class: 'earth-search-input',
    type: 'search',
    placeholder: t('searchPlaceholder'),
    'aria-label': t('searchLabel'),
    'aria-controls': 'earth-search-results',
    role: 'combobox',
    'aria-autocomplete': 'list',
    'aria-expanded': 'false',
    'aria-haspopup': 'listbox',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: 'false',
    oninput: onSearchInput,
    onkeydown: onSearchKeydown,
    onfocus: () => {
      if (state.search.query) showSearchResults();
    },
  });
  const searchClear = iconButton('close', t('searchClear'), () => {
    searchInput.value = '';
    state.search.query = '';
    state.search.results = [];
    hideSearchResults();
    searchInput.focus();
  }, { className: 'search-clear', size: 16 });
  const searchResults = h('div', {
    id: 'earth-search-results',
    class: 'earth-search-results',
    role: 'listbox',
    'aria-label': t('searchLabel'),
    hidden: true,
  });

  const timeSegments = h(
    'div',
    { class: 'earth-segments', role: 'tablist', 'aria-label': t('timeRange') },
    ...RANGES.map((range) =>
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'data-range': range.id,
          'aria-selected': 'false',
          onclick: () => setRange(range.id),
        },
        t(rangeTitleKey(range.id)),
      ),
    ),
  );
  const customError = h('p', { class: 'earth-inline-error', role: 'alert', hidden: true });
  const customFrom = h('input', {
    class: 'earth-date-input',
    type: 'date',
    min: '2000-01-01',
    max: utcDateString(Date.now()),
    'aria-label': t('customFrom'),
  });
  const customTo = h('input', {
    class: 'earth-date-input',
    type: 'date',
    min: '2000-01-01',
    max: utcDateString(Date.now()),
    'aria-label': t('customTo'),
  });
  const applyCustom = h(
    'button',
    { type: 'button', class: 'earth-small-button', onclick: () => applyCustomRange(customFrom, customTo, customError) },
    t('customApply'),
  );
  const customRange = h(
    'div',
    { class: 'earth-custom-range', hidden: true },
    h('div', { class: 'earth-custom-fields' }, h('label', null, h('span', null, t('customFrom')), customFrom), h('label', null, h('span', null, t('customTo')), customTo)),
    h('div', { class: 'earth-custom-actions' }, h('span', { class: 'earth-hint' }, t('customHint')), applyCustom),
    customError,
  );

  const chips = h('div', { class: 'earth-chips', role: 'group', 'aria-label': t('categories') });
  const regionSelect = h('select', {
    id: 'earth-region',
    class: 'earth-select',
    'aria-label': t('region'),
    onchange: (event) => {
      state.settings.region = event.target.value;
      saveSettings();
      applyFilters();
    },
  }, ...regionOptions);
  const magnitudeSelect = h('select', {
    id: 'earth-magnitude',
    class: 'earth-select',
    'aria-label': t('magnitudeFilter'),
    onchange: (event) => {
      const next = Number(event.target.value);
      if (next === state.settings.minMagnitude) return;
      state.settings.minMagnitude = next;
      saveSettings();
      loadData({ silent: false });
    },
  }, ...magnitudeOptions);
  const syncToggle = h('input', {
    type: 'checkbox',
    role: 'switch',
    onchange: (event) => {
      state.settings.syncMap = event.target.checked;
      saveSettings();
      recomputeVisible();
      syncControls();
      renderSidebarHead();
      renderFeed();
      renderStats();
      renderStatus();
    },
  });
  const syncSwitch = h(
    'span',
    { class: 'earth-switch-control' },
    syncToggle,
    h('span', { class: 'earth-switch-track', 'aria-hidden': 'true' }),
  );
  const filterBlock = h(
    'div',
    { class: 'earth-filter-block', id: 'earth-filter-block' },
    h('div', { class: 'earth-filter-label' }, t('timeRange')),
    timeSegments,
    customRange,
    h('div', { class: 'earth-filter-label-row' }, h('span', { class: 'earth-filter-label' }, t('categories')), h('span', { class: 'earth-hint' }, t('magnitudeHint'))),
    chips,
    h(
      'div',
      { class: 'earth-select-row' },
      h('label', { class: 'earth-select-field' }, h('span', null, t('region')), regionSelect),
      h('label', { class: 'earth-select-field' }, h('span', null, t('magnitudeFilter')), magnitudeSelect),
    ),
    h(
      'label',
      { class: 'earth-switch-row' },
      h('span', { class: 'earth-switch-text' }, h('strong', null, t('inView')), h('small', null, t('inViewOff'))),
      syncSwitch,
    ),
  );

  const savedViews = h('div', { class: 'earth-saved-views', id: 'earth-saved-views' });
  const tabs = h(
    'div',
    { class: 'earth-tabs', role: 'tablist', 'aria-label': t('eventsTitle') },
    h('button', { type: 'button', role: 'tab', 'data-tab': 'feed', 'aria-selected': 'true', onclick: () => setTab('feed') }, t('eventsTab')),
    h('button', { type: 'button', role: 'tab', 'data-tab': 'insights', 'aria-selected': 'false', onclick: () => setTab('insights') }, t('insightsTab')),
  );
  const feed = h('div', { class: 'earth-feed', id: 'earth-feed' });
  const stats = h('div', { class: 'earth-stats', id: 'earth-stats' });
  const feedPanel = h('div', { class: 'earth-panel earth-feed-panel' }, feed);
  const statsPanel = h('div', { class: 'earth-panel earth-stats-panel', hidden: true }, stats);

  const sheetHandle = h(
    'button',
    {
      type: 'button',
      class: 'earth-sheet-handle',
      'aria-expanded': state.settings.sheet === 'full' ? 'true' : 'false',
      'aria-label': state.settings.sheet === 'full' ? t('sheetCollapse') : t('sheetExpand'),
      onclick: () => setSheet(state.settings.sheet === 'full' ? 'peek' : 'full'),
      onpointerdown: (event) => {
        dragStart = event.clientY;
        event.currentTarget.setPointerCapture?.(event.pointerId);
      },
      onpointerup: (event) => {
        if (dragStart === null) return;
        const delta = event.clientY - dragStart;
        dragStart = null;
        if (delta < -36) setSheet('full');
        else if (delta > 36) setSheet('peek');
      },
    },
    h('span', { 'aria-hidden': 'true' }),
  );

  const sidebar = h(
    'aside',
    {
      class: 'earth-sidebar',
      id: 'earth-sidebar',
      'aria-label': t('eventsTitle'),
      'data-expanded': state.settings.sheet,
    },
    sheetHandle,
    h(
      'div',
      { class: 'earth-sidebar-head' },
      h('div', { class: 'earth-sidebar-kicker' }, h('span', { class: 'live-dot', 'aria-hidden': 'true' }), t('brandKicker')),
      h(
        'div',
        { class: 'earth-sidebar-title-row' },
        h('h2', null, t('eventsTitle')),
        h('span', { class: 'earth-count-pill', id: 'earth-count-pill' }, '0'),
      ),
      h('div', { class: 'earth-sidebar-status', id: 'earth-sidebar-status' }),
    ),
    h(
      'div',
      { class: 'earth-search-wrap', id: 'earth-search-wrap' },
      h('span', { class: 'earth-search-icon', 'aria-hidden': 'true' }, icon('search', { size: 17 })),
      searchInput,
      searchClear,
      searchResults,
    ),
    filterBlock,
    savedViews,
    tabs,
    feedPanel,
    statsPanel,
    h(
      'div',
      { class: 'earth-sidebar-foot' },
      h('p', null, t('sourceNote')),
      h('p', { class: 'earth-foot-attrib' }, t('attribution')),
      h(
        'button',
        { type: 'button', class: 'earth-disclaimer-link', onclick: openAbout },
        icon('info', { size: 14 }),
        t('disclaimerShort'),
      ),
    ),
  );

  const basemapButton = h(
    'div',
    { class: 'earth-basemap-switch', role: 'group', 'aria-label': t('basemap') },
    h('button', { type: 'button', 'data-basemap': 'atlas', 'aria-pressed': 'true', onclick: () => setBasemap('atlas') }, icon('layers', { size: 16 }), h('span', null, t('atlas'))),
    h('button', { type: 'button', 'data-basemap': 'satellite', 'aria-pressed': 'false', onclick: () => setBasemap('satellite') }, icon('globe', { size: 16 }), h('span', null, t('satellite'))),
  );

  const refreshButton = iconButton('refresh', t('refresh'), () => loadData({ force: true }), { className: 'earth-refresh', size: 18 });
  const themeButton = iconButton('moon', t('themeDark'), toggleTheme, { className: 'earth-theme', size: 18 });
  const infoButton = iconButton('info', t('aboutOpen'), openAbout, { className: 'earth-info', size: 18 });
  const sidebarToggle = iconButton('menu', t('sidebarHide'), () => setSidebarOpen(!state.settings.sidebarOpen), {
    className: 'earth-sidebar-toggle earth-desktop-only',
    size: 18,
  });
  const mobileSearch = iconButton('search', t('searchOpen'), () => {
    if (state.settings.tab !== 'feed') setTab('feed');
    setSheet('full');
    window.setTimeout(() => searchInput.focus(), 280);
  }, { className: 'earth-mobile-only', size: 18 });
  const mobileFilter = iconButton('filter', t('filtersOpen'), () => {
    if (state.settings.tab !== 'feed') setTab('feed');
    setSheet('full');
    window.setTimeout(() => {
      filterBlock.scrollIntoView({ block: 'start', behavior: 'smooth' });
    }, 280);
  }, { className: 'earth-mobile-only', size: 18 });

  const statusPill = h('div', { class: 'earth-status-pill', id: 'earth-status' });
  const topbar = h(
    'header',
    { class: 'earth-topbar' },
    h(
      'div',
      { class: 'earth-brand' },
      h('span', { class: 'earth-brand-mark', 'aria-hidden': 'true' }, icon('globe', { size: 22, strokeWidth: 1.5 })),
      (() => {
        const brandHeader = h(
          'div',
          { class: 'mk-header earth-brand-header' },
          h('h1', null, t('title')),
          h('p', null, t('subtitle')),
        );
        return h('div', { class: 'earth-brand-text' }, h('span', { class: 'earth-brand-kicker' }, t('brandKicker')), brandHeader);
      })(),
    ),
    statusPill,
    h(
      'div',
      { class: 'earth-actions' },
      basemapButton,
      mobileSearch,
      mobileFilter,
      refreshButton,
      themeButton,
      infoButton,
      sidebarToggle,
    ),
  );

  const mapContainer = h('div', { class: 'earth-map', id: 'earth-map', 'aria-label': t('title') });
  const mapFallback = h(
    'div',
    { class: 'earth-map-fallback', hidden: true },
    h('div', { class: 'fallback-mark' }, icon('globe', { size: 46 })),
    h('h2', null, t('mapFailed')),
    h('p', null, t('mapFailedBody')),
  );
  const mapActions = h(
    'div',
    { class: 'earth-map-actions' },
    h(
      'button',
      { type: 'button', class: 'earth-floating-button', 'aria-label': t('saveThisView'), title: t('saveThisView'), onclick: () => openSaveView() },
      icon('bookmark', { size: 17 }),
      h('span', null, t('saveThisView')),
    ),
    h(
      'button',
      { type: 'button', class: 'earth-floating-button', 'aria-label': t('mapReset'), title: t('mapReset'), onclick: () => mapView && mapView.reset() },
      icon('locate', { size: 17 }),
    ),
  );
  const details = h('aside', { class: 'earth-details', id: 'earth-details', 'aria-label': t('detailsTitle'), hidden: true });
  const disclaimer = h(
    'button',
    { type: 'button', class: 'earth-map-disclaimer', onclick: openAbout },
    icon('info', { size: 13 }),
    t('disclaimerBanner'),
  );

  const shell = h(
    'div',
    { class: `earth-shell ${state.mobile ? 'is-mobile' : ''}` },
    mapContainer,
    mapFallback,
    topbar,
    sidebar,
    mapActions,
    details,
    disclaimer,
  );

  render(root, shell);

  refs = {
    shell,
    map: mapContainer,
    mapFallback,
    topbar,
    statusPill,
    sidebar,
    sidebarToggle,
    sheetHandle,
    searchWrap: root.querySelector('#earth-search-wrap'),
    searchInput,
    searchClear,
    searchResults,
    filterBlock,
    timeSegments,
    customRange,
    customFrom,
    customTo,
    customError,
    chips,
    regionSelect,
    magnitudeSelect,
    syncToggle,
    savedViews,
    tabs,
    feed,
    stats,
    feedPanel,
    statsPanel,
    basemapButton,
    refreshButton,
    themeButton,
    infoButton,
    details,
    mapActions,
    disclaimer,
    themeOptions: null,
  };
  root.querySelector('#earth-sidebar').dataset.expanded = state.settings.sheet;
}

function setTab(tab) {
  state.settings.tab = tab === 'insights' ? 'insights' : 'feed';
  saveSettings();
  if (state.settings.tab === 'insights' && state.mobile) setSheet('full');
  renderTabs();
  renderFeed();
  renderStats();
}

function renderTabs() {
  if (!refs.tabs) return;
  if (refs.sidebar) refs.sidebar.dataset.tab = state.settings.tab;
  for (const button of refs.tabs.querySelectorAll('[data-tab]')) {
    const selected = button.dataset.tab === state.settings.tab;
    button.setAttribute('aria-selected', selected ? 'true' : 'false');
  }
  if (refs.feedPanel) refs.feedPanel.hidden = state.settings.tab !== 'feed';
  if (refs.statsPanel) refs.statsPanel.hidden = state.settings.tab !== 'insights';
}

function renderTopbar() {
  if (!refs.refreshButton) return;
  refs.refreshButton.disabled = state.load.status === 'loading' || state.load.status === 'refreshing';
  refs.refreshButton.classList.toggle('is-spinning', state.load.status === 'loading' || state.load.status === 'refreshing');
  for (const button of refs.basemapButton.querySelectorAll('[data-basemap]')) {
    button.setAttribute('aria-pressed', button.dataset.basemap === state.settings.basemap ? 'true' : 'false');
  }
  paintThemeButton();
}

function renderStatus() {
  if (!refs.statusPill) return;
  const offline = !state.online;
  const data = state.data;
  const load = state.load;
  let dot = 'ok';
  let text = t('liveData');
  if (offline) {
    dot = 'offline';
    text = data.fetchedAt ? t('offlineCached', { when: relativeAgo(data.fetchedAt) }) : t('offline');
  } else if (load.status === 'loading') {
    dot = 'loading';
    text = t('loadingEvents');
  } else if (load.status === 'refreshing') {
    dot = 'loading';
    text = t('refreshing');
  } else if (load.error && data.events.length) {
    dot = 'warn';
    text = t('staleCached', { when: relativeAgo(data.fetchedAt) });
  } else if (load.error) {
    dot = 'error';
    text = t('fetchFailed');
  } else if (state.usingSnapshot) {
    dot = 'warn';
    text = t('cachedData');
  } else if (data.fetchedAt) {
    dot = data.partial ? 'warn' : 'ok';
    text = data.partial ? t('partialData') : t('updatedAgo', { when: relativeAgo(data.fetchedAt) });
  }
  refs.statusPill.dataset.state = dot;
  refs.statusPill.title = data.fetchedAt ? `${t('lastRefresh')}: ${exactTime(data.fetchedAt)}` : text;
  refs.statusPill.setAttribute('aria-label', text);
  refs.statusPill.replaceChildren(
    h('span', { class: 'earth-status-dot', 'aria-hidden': 'true' }),
    h('span', { class: 'earth-status-text' }, text),
  );

  renderSidebarHead();
}

function providerCountText(id) {
  const info = state.data.providers && state.data.providers[id];
  if (!info) return '—';
  if (info.status === 'error') return '—';
  return formatCount(info.count, locale);
}

function renderSidebarHead() {
  if (!refs.sidebar) return;
  const pill = refs.sidebar.querySelector('#earth-count-pill');
  if (pill) pill.textContent = formatCount(state.visibleEvents.length, locale);
  const status = refs.sidebar.querySelector('#earth-sidebar-status');
  if (status) {
    const query = state.data.query;
    const bits = [];
    if (query) bits.push(rangeWindowLabel(query));
    if (state.pendingQuery) bits.push(t('refreshing'));
    else if (state.settings.syncMap) bits.push(t('inViewOn'));
    const usgs = state.data.providers && state.data.providers.usgs;
    const eonet = state.data.providers && state.data.providers.eonet;
    if (usgs) bits.push(`${t('sourceUsgsShort')} ${providerCountText('usgs')}`);
    if (eonet) bits.push(`${t('sourceEonetShort')} ${providerCountText('eonet')}`);
    const disclaimer = h(
      'button',
      { type: 'button', class: 'earth-mobile-disclaimer', onclick: openAbout },
      icon('info', { size: 11 }),
      t('disclaimerShortMobile'),
    );
    status.replaceChildren(...bits.filter(Boolean).map((part) => h('span', null, part)), disclaimer);
  }
}

function renderChips() {
  if (!refs.chips) return;
  const all = h(
    'button',
    {
      type: 'button',
      class: 'earth-chip',
      'aria-pressed': state.settings.groups.length === 0 ? 'true' : 'false',
      onclick: () => {
        state.settings.groups = [];
        saveSettings();
        applyFilters();
      },
    },
    h('span', { class: 'earth-chip-dot earth-chip-dot-all', 'aria-hidden': 'true' }),
    t('allCategories'),
    h('span', { class: 'earth-chip-count' }, formatCount(Object.values(state.chipCounts).reduce((sum, value) => sum + value, 0), locale)),
  );
  const chips = GROUPS.map((group) => {
    const selected = state.settings.groups.includes(group.id);
    return h(
      'button',
      {
        type: 'button',
        class: 'earth-chip',
        'aria-pressed': selected ? 'true' : 'false',
        onclick: () => toggleGroup(group.id),
      },
      h('span', { class: 'earth-chip-dot', style: `background:${group.color}`, 'aria-hidden': 'true' }),
      groupLabel(group.id),
      h('span', { class: 'earth-chip-count' }, formatCount(state.chipCounts[group.id] || 0, locale)),
    );
  });
  refs.chips.replaceChildren(all, ...chips);
}

function toggleGroup(id) {
  const set = new Set(state.settings.groups);
  if (set.has(id)) set.delete(id);
  else set.add(id);
  state.settings.groups = [...set];
  saveSettings();
  applyFilters();
}

function setRegion(region) {
  state.settings.region = state.settings.region === region ? 'all' : region;
  saveSettings();
  syncControls();
  applyFilters();
}

function renderSavedViews() {
  if (!refs.savedViews) return;
  const head = h(
    'div',
    { class: 'earth-saved-head' },
    h('span', { class: 'earth-filter-label' }, t('savedViews')),
    h(
      'button',
      { type: 'button', class: 'earth-text-button', onclick: () => openSaveView() },
      icon('plus', { size: 14 }),
      t('saveThisView'),
    ),
  );
  if (!state.favorites.length) {
    refs.savedViews.replaceChildren(head, h('p', { class: 'earth-hint' }, t('savedViewsEmpty')));
    return;
  }
  const chips = state.favorites.map((favorite) =>
    h(
      'span',
      { class: 'earth-saved-chip' },
      h(
        'button',
        {
          type: 'button',
          class: 'earth-saved-open',
          onclick: () => {
            if (mapView) mapView.flyToPoint(favorite.lat, favorite.lon, favorite.zoom);
            if (state.mobile) setSheet('peek');
          },
        },
        icon('pin', { size: 13 }),
        favorite.name,
      ),
      h(
        'button',
        {
          type: 'button',
          class: 'earth-saved-remove',
          'aria-label': t('savedViewDelete', { name: favorite.name }),
          onclick: async () => {
            state.favorites = state.favorites.filter((item) => item.id !== favorite.id);
            await saveFavorites();
            renderSavedViews();
            toast(t('savedViewRemoved'));
          },
        },
        '×',
      ),
    ),
  );
  refs.savedViews.replaceChildren(head, h('div', { class: 'earth-saved-list' }, ...chips));
}

function renderFeed() {
  if (!refs.feed) return;
  const events = state.visibleEvents;
  const query = state.data.query;
  const fragments = [];

  if (state.usingSnapshot) {
    fragments.push(
      h(
        'div',
        { class: 'earth-note-card warn' },
        h('strong', null, t('cachedSnapshot')),
        h('p', null, t('cachedSnapshotBody', { when: relativeAgo(state.data.fetchedAt) })),
      ),
    );
  } else if (state.load.error && state.data.events.length) {
    fragments.push(
      h(
        'div',
        { class: 'earth-note-card warn' },
        h('strong', null, t('staleCached', { when: relativeAgo(state.data.fetchedAt) })),
        h('p', null, errorText(state.load.error)),
        h('button', { type: 'button', class: 'earth-small-button', onclick: () => loadData({ force: true }) }, t('retry')),
      ),
    );
  } else if (state.data.cached && state.data.events.length) {
    fragments.push(
      h(
        'div',
        { class: 'earth-note-card' },
        h('strong', null, t('cachedData')),
        h('p', null, t('updatedAgo', { when: relativeAgo(state.data.fetchedAt) })),
      ),
    );
  }

  if (state.pendingQuery && state.data.events.length && state.data.query && state.pendingQuery.signature !== state.data.query.signature) {
    fragments.push(
      h(
        'div',
        { class: 'earth-note-card' },
        h('strong', null, t('refreshing')),
        h('p', null, rangeWindowLabel(state.data.query)),
      ),
    );
  }

  if (state.data.partial) {
    const failed = [];
    const stale = [];
    if (state.data.providers.usgs) {
      if (state.data.providers.usgs.status === 'error') failed.push(t('providerUsgs'));
      else if (state.data.providers.usgs.status === 'cached') stale.push(t('providerUsgs'));
    }
    if (state.data.providers.eonet) {
      if (state.data.providers.eonet.status === 'error') failed.push(t('providerEonet'));
      else if (state.data.providers.eonet.status === 'cached') stale.push(t('providerEonet'));
    }
    const parts = [];
    if (failed.length) parts.push(t('partialBody', { provider: failed.join(', ') }));
    if (stale.length) parts.push(t('partialCached', { provider: stale.join(', ') }));
    if (state.data.providers.eonet && state.data.providers.eonet.partial) parts.push(t('partialEonet'));
    fragments.push(
      h(
        'div',
        { class: 'earth-note-card warn compact' },
        icon('warning', { size: 15 }),
        h('span', null, parts.length ? parts.join(' ') : t('partialData')),
      ),
    );
  }

  if (state.data.truncated && (state.data.truncated.usgs || state.data.truncated.eonet)) {
    fragments.push(
      h(
        'div',
        { class: 'earth-note-card compact' },
        icon('info', { size: 15 }),
        h(
          'span',
          null,
          state.data.truncated.usgs
            ? t('truncationUsgs', { limit: formatCount(MAX_EVENTS, locale) })
            : t('truncationEonet', { limit: formatCount(EONET_LIMIT, locale) }),
        ),
      ),
    );
  }

  if (query && state.filteredEvents.length) {
    fragments.push(
      h(
        'div',
        { class: 'earth-feed-summary' },
        h(
          'span',
          null,
          state.settings.syncMap
            ? t('inViewCount', { visible: formatCount(events.length, locale), total: formatCount(state.filteredEvents.length, locale) })
            : t('inViewCountAll', { total: formatCount(state.filteredEvents.length, locale) }),
        ),
      ),
    );
  }

  if (state.load.status === 'loading' && !state.data.events.length) {
    for (let index = 0; index < 5; index += 1) {
      fragments.push(h('div', { class: 'earth-skeleton-row', 'aria-hidden': 'true' }, h('span', { class: 'skeleton-dot' }), h('span', { class: 'skeleton-lines' }, h('i'), h('i'))));
    }
    refs.feed.replaceChildren(...fragments);
    return;
  }

  if (state.load.status === 'error' && !state.data.events.length) {
    fragments.push(
      h(
        'div',
        { class: 'earth-empty' },
        h('span', { class: 'earth-empty-mark' }, icon('warning', { size: 28 })),
        h('strong', null, t('fetchFailed')),
        h('p', null, errorText(state.load.error)),
        h('button', { type: 'button', class: 'earth-small-button', onclick: () => loadData({ force: true }) }, t('retry')),
        state.lastSnapshot
          ? h('button', { type: 'button', class: 'earth-text-button', onclick: () => applySavedSnapshot(state.lastSnapshot) }, t('useCached'))
          : null,
      ),
    );
    refs.feed.replaceChildren(...fragments);
    return;
  }

  if (!events.length) {
    const inView = state.settings.syncMap && state.filteredEvents.length > 0;
    fragments.push(
      h(
        'div',
        { class: 'earth-empty' },
        h('span', { class: 'earth-empty-mark' }, icon('filter', { size: 28 })),
        h('strong', null, inView ? t('noEventsInView') : t('noEvents')),
        h('p', null, inView ? t('noEventsInViewBody') : t('noEventsBody')),
        inView
          ? h(
              'button',
              {
                type: 'button',
                class: 'earth-small-button',
                onclick: () => {
                  state.settings.syncMap = false;
                  saveSettings();
                  syncControls();
                  recomputeVisible();
                  renderFeed();
                  renderStats();
                  renderStatus();
                },
              },
              t('showAllEvents'),
            )
          : h('button', { type: 'button', class: 'earth-small-button', onclick: clearFilters }, t('clearFilters')),
      ),
    );
    refs.feed.replaceChildren(...fragments);
    return;
  }

  const shown = events.slice(0, state.feedLimit);
  let currentDay = '';
  let group = null;
  for (const event of shown) {
    const day = feedDayLabel(event.time);
    if (day !== currentDay) {
      currentDay = day;
      group = h('div', { class: 'earth-feed-group' }, h('div', { class: 'earth-day-label' }, day));
      fragments.push(group);
    }
    group.append(feedRow(event));
  }

  if (events.length > shown.length) {
    fragments.push(
      h(
        'button',
        {
          type: 'button',
          class: 'earth-more-button',
          onclick: () => {
            state.feedLimit += FEED_PAGE;
            renderFeed();
          },
        },
        t('showMore', { count: formatCount(events.length - shown.length, locale) }),
      ),
    );
  }
  fragments.push(
    h(
      'p',
      { class: 'earth-feed-foot-note' },
      t('showingCount', { shown: formatCount(shown.length, locale), total: formatCount(events.length, locale) }),
    ),
  );
  refs.feed.replaceChildren(...fragments);
}

function feedRow(event) {
  const selected = event.key === state.selectedKey;
  const magnitude = Number.isFinite(event.magnitude) && event.group === 'earthquake';
  const relative = formatRelativeTime(Date.now(), event.time, locale);
  const title = displayTitle(event, t);
  const sourceSubtitle = displaySubtitle(event, t, locale);
  const subtitle = sourceSubtitle && !title.toLowerCase().includes(sourceSubtitle.toLowerCase()) ? sourceSubtitle : '';
  return h(
    'button',
    {
      type: 'button',
      class: `earth-feed-row${selected ? ' is-selected' : ''}`,
      'data-key': event.key,
      'aria-pressed': selected ? 'true' : 'false',
      onclick: () => selectEvent(event.key, { fly: true, focus: true }),
    },
    h('span', { class: 'earth-feed-dot', style: `--group-color:${rawGroupColor(event.group)}`, 'aria-hidden': 'true' }),
    h(
      'span',
      { class: 'earth-feed-main' },
      h('span', { class: 'earth-feed-title' }, title || t('unnamedEvent')),
      subtitle ? h('span', { class: 'earth-feed-sub' }, subtitle) : null,
      h(
        'span',
        { class: 'earth-feed-meta' },
        h('span', { 'data-relative-time': event.time }, relative),
        h('span', { class: 'dot-sep', 'aria-hidden': 'true' }, '·'),
        h('span', null, event.provider === 'usgs' ? t('providerUsgs') : t('providerEonet')),
        event.status === 'closed' ? [h('span', { class: 'dot-sep', 'aria-hidden': 'true' }, '·'), h('span', null, t('statusClosed'))] : null,
      ),
    ),
    h(
      'span',
      { class: 'earth-feed-side' },
      magnitude
        ? h('span', { class: 'earth-mag-badge' }, `M ${formatMagnitude(event.magnitude, locale)}`)
        : h('span', { class: 'earth-group-tag', style: `--group-color:${rawGroupColor(event.group)}` }, groupLabel(event.group)),
      !event.hasLocation ? h('span', { class: 'earth-noloc', title: t('noLocation') }, t('noLocation')) : null,
      h('span', { class: 'earth-feed-chevron', 'aria-hidden': 'true' }, '›'),
    ),
  );
}

function clearFilters() {
  state.settings.groups = [];
  state.settings.region = 'all';
  const preset = rangePresetMagnitude(state.settings.range);
  const magnitudeChanged = state.settings.minMagnitude !== preset;
  state.settings.minMagnitude = preset;
  saveSettings();
  syncControls();
  if (magnitudeChanged) loadData({ silent: false });
  else applyFilters();
}

// MARK: - Stats

function renderStats() {
  if (!refs.stats) return;
  if (state.settings.tab !== 'insights') {
    refs.stats.replaceChildren();
    return;
  }
  const query = state.data.query;
  const events = state.visibleEvents;
  const stats = computeStats(events, { from: query ? query.from : undefined, to: query ? query.to : undefined });
  if (!events.length) {
    refs.stats.replaceChildren(
      h('div', { class: 'earth-empty small' }, h('span', { class: 'earth-empty-mark' }, icon('spark', { size: 26 })), h('strong', null, t('statsNoData')), h('p', null, t('statsDatasetNote'))),
    );
    return;
  }
  const maxCategory = Math.max(1, ...Object.values(stats.byGroup));
  const maxRegion = Math.max(1, ...Object.values(stats.byRegion));
  const fragments = [];

  fragments.push(
    h(
      'div',
      { class: 'earth-kpis' },
      kpi(formatCount(stats.total, locale), t('statsTotal')),
      kpi(formatCount(stats.quakes, locale), t('statsEarthquakes')),
      kpi(formatCount(stats.other, locale), t('statsOther')),
    ),
  );

  fragments.push(
    h(
      'div',
      { class: 'earth-stats-note' },
      h('p', null, t('statsDatasetNote')),
      query ? h('p', { class: 'earth-stats-range' }, rangeWindowLabel(query)) : null,
    ),
  );

  fragments.push(
    h(
      'div',
      { class: 'earth-stat-providers' },
      providerStat('USGS', stats.byProvider.usgs, state.data.providers.usgs),
      providerStat('EONET', stats.byProvider.eonet, state.data.providers.eonet),
    ),
  );

  fragments.push(
    statsSection(
      t('statsCategories'),
      h(
        'div',
        { class: 'earth-stat-bars' },
        ...GROUPS.map((group) => {
          const count = stats.byGroup[group.id] || 0;
          const selected = state.settings.groups.includes(group.id);
          return h(
            'button',
            {
              type: 'button',
              class: `earth-stat-row${selected ? ' is-selected' : ''}`,
              'aria-pressed': selected ? 'true' : 'false',
              onclick: () => toggleGroup(group.id),
            },
            h('span', { class: 'earth-stat-name' }, h('span', { class: 'earth-stat-dot', style: `background:${group.color}` }), groupLabel(group.id)),
            h('span', { class: 'earth-stat-track' }, h('span', { class: 'earth-stat-fill', style: `width:${count ? Math.max(2, (count / maxCategory) * 100) : 0}%;background:${group.color}` })),
            h('span', { class: 'earth-stat-count' }, formatCount(count, locale)),
            h('span', { class: 'earth-stat-pct' }, formatPercent(count, stats.total, locale)),
          );
        }),
      ),
      t('statsFilterHint'),
    ),
  );

  const timeline = stats.timeline;
  if (timeline.buckets.length) {
    fragments.push(
      statsSection(
        t('statsTimeline'),
        timelineSvg(timeline.buckets, timeline.unit),
        stats.peak
          ? h(
              'p',
              { class: 'earth-chart-caption' },
              t('statsPeak', { unit: t(`stats${timeline.unit[0].toUpperCase()}${timeline.unit.slice(1)}`), count: formatCount(stats.peak.count, locale) }),
            )
          : null,
      ),
    );
  }

  if (stats.quakes) {
    const maxMag = Math.max(1, ...Object.values(stats.byMagnitude));
    fragments.push(
      statsSection(
        t('statsMagnitude'),
        h(
          'div',
          { class: 'earth-mag-bars' },
          ...MAGNITUDE_BINS.map((bin) => {
            const count = stats.byMagnitude[bin.id] || 0;
            return h(
              'div',
              { class: 'earth-mag-row' },
              h('span', { class: 'earth-mag-label' }, magnitudeBinLabel(bin)),
              h('span', { class: 'earth-mag-track' }, h('span', { class: 'earth-mag-fill', style: `width:${Math.max(count ? 2 : 0, (count / maxMag) * 100)}%` })),
              h('span', { class: 'earth-mag-count' }, formatCount(count, locale)),
            );
          }),
        ),
        h(
          'p',
          { class: 'earth-chart-caption' },
          stats.magnitudes.median !== null
            ? t('statsMedian', { value: formatMagnitude(stats.magnitudes.median, locale) })
            : t('statsNoQuakes'),
        ),
      ),
    );
  } else {
    fragments.push(statsSection(t('statsMagnitude'), h('p', { class: 'earth-hint' }, t('statsNoQuakes'))));
  }

  const regions = Object.entries(stats.byRegion)
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1]);
  if (regions.length) {
    fragments.push(
      statsSection(
        t('statsRegions'),
        h(
          'div',
          { class: 'earth-stat-bars region' },
          ...regions.map(([region, count]) => {
            const selected = state.settings.region === region;
            return h(
              'button',
              {
                type: 'button',
                class: `earth-stat-row${selected ? ' is-selected' : ''}`,
                'aria-pressed': selected ? 'true' : 'false',
                onclick: () => setRegion(region),
              },
              h('span', { class: 'earth-stat-name' }, t(regionTitleKey(region))),
              h('span', { class: 'earth-stat-track' }, h('span', { class: 'earth-stat-fill region', style: `width:${Math.max(2, (count / maxRegion) * 100)}%` })),
              h('span', { class: 'earth-stat-count' }, formatCount(count, locale)),
              h('span', { class: 'earth-stat-pct' }, formatPercent(count, stats.total, locale)),
            );
          }),
        ),
        h('p', { class: 'earth-chart-caption' }, t('statsDatasetNoteLong')),
      ),
    );
  }

  if (state.data.providers.eonet && (stats.eonetOpen || stats.eonetClosed)) {
    fragments.push(
      statsSection(
        t('statsOpenClosed'),
        h(
          'div',
          { class: 'earth-status-split' },
          h('span', { class: 'earth-status-chip open' }, t('statsOpen', { count: formatCount(stats.eonetOpen, locale) })),
          h('span', { class: 'earth-status-chip closed' }, t('statsClosed', { count: formatCount(stats.eonetClosed, locale) })),
        ),
      ),
    );
  }

  fragments.push(h('p', { class: 'earth-stats-foot' }, t('statsDatasetNoteLong')));
  refs.stats.replaceChildren(...fragments);
}

function kpi(value, label) {
  return h('div', { class: 'earth-kpi' }, h('strong', null, value), h('span', null, label));
}

function providerStat(label, count, providerStatus) {
  const status = providerStatus && providerStatus.status;
  const dot = status === 'error' ? 'error' : status === 'cached' ? 'warn' : 'ok';
  return h(
    'div',
    { class: 'earth-provider-stat' },
    h('span', { class: `earth-mini-dot ${dot}`, 'aria-hidden': 'true' }),
    h('span', null, label),
    h('strong', null, formatCount(count, locale)),
    status === 'error' ? h('span', { class: 'earth-provider-note' }, t('offline')) : status === 'cached' ? h('span', { class: 'earth-provider-note' }, t('cachedData')) : null,
  );
}

function statsSection(title, body, hint) {
  return h('section', { class: 'earth-stat-section' }, h('h3', null, title), body, hint ? h('p', { class: 'earth-chart-caption' }, hint) : null);
}

function magnitudeBinLabel(bin) {
  if (bin.id === 'm0') return '< 2.5';
  if (bin.id === 'm25') return '2.5–4.4';
  if (bin.id === 'm45') return '4.5–5.9';
  if (bin.id === 'm6') return '6.0–6.9';
  return '7.0+';
}

function timelineSvg(buckets, unit) {
  const width = 320;
  const height = 94;
  const padX = 4;
  const padTop = 8;
  const padBottom = 20;
  const chartHeight = height - padTop - padBottom;
  const max = Math.max(1, ...buckets.map((bucket) => bucket.count));
  const step = (width - padX * 2) / Math.max(1, buckets.length);
  const barWidth = Math.max(1.5, step - (buckets.length > 40 ? 1 : 2.5));
  const svg = svgNode('svg', {
    viewBox: `0 0 ${width} ${height}`,
    class: 'earth-timeline',
    role: 'img',
    'aria-label': `${t('statsTimeline')}: ${buckets.reduce((sum, bucket) => sum + bucket.count, 0)} ${t('events')}`,
  });
  svg.append(svgNode('line', { x1: padX, y1: height - padBottom, x2: width - padX, y2: height - padBottom, class: 'earth-timeline-axis' }));
  buckets.forEach((bucket, index) => {
    const value = Math.max(0, bucket.count);
    const barHeight = value ? Math.max(2, (value / max) * chartHeight) : 0;
    const x = padX + index * step;
    const y = height - padBottom - barHeight;
    const rect = svgNode('rect', {
      x,
      y,
      width: barWidth,
      height: barHeight,
      rx: 1.5,
      class: `earth-timeline-bar${bucket.count === max && max > 0 ? ' peak' : ''}`,
    });
    const title = svgNode('title');
    title.textContent = `${formatDateTime(bucket.start, locale)} — ${formatCount(bucket.count, locale)} ${t('events')}`;
    rect.append(title);
    svg.append(rect);
  });
  const labels = [buckets[0], buckets[Math.floor(buckets.length / 2)], buckets[buckets.length - 1]].filter(Boolean);
  labels.forEach((bucket, index) => {
    const text = svgNode('text', {
      x: index === 0 ? padX : index === 1 ? width / 2 : width - padX,
      y: height - 5,
      'text-anchor': index === 0 ? 'start' : index === 1 ? 'middle' : 'end',
      class: 'earth-timeline-label',
    });
    text.textContent = unit === 'hour' ? formatHour(bucket.start) : formatShortDate(bucket.start, locale);
    svg.append(text);
  });
  return svg;
}

// MARK: - Details

function renderDetails() {
  if (!refs.details) return;
  const event = selectedEvent();
  if (!event) {
    refs.details.hidden = true;
    refs.details.replaceChildren();
    if (refs.shell) refs.shell.classList.remove('details-open');
    return;
  }
  refs.details.hidden = false;
  if (refs.shell) refs.shell.classList.add('details-open');
  const color = rawGroupColor(event.group);
  const query = state.data.query;
  const measurements = measurementsFor(event, t, { locale, measurementSystem: host.measurementSystem });
  const location = event.hasLocation ? lookupArea(state.geo.index, event.lat, event.lon) : null;
  const areaName = event.country ? countryName(event.country, locale, '') : location?.entry ? location.entry.name : '';
  const firstTimeLabel =
    event.provider === 'eonet'
      ? event.hasLocation
        ? t('latestObserved')
        : t('closedAt')
      : t('occurredAt');
  const timeRows = [
    h(
      'div',
      { class: 'detail-fact' },
      h('span', null, firstTimeLabel),
      h('strong', null, formatDateTime(event.time, locale)),
      h('small', null, formatUtcDateTime(event.time, locale)),
    ),
  ];
  if (event.provider === 'usgs' && event.updated && event.updated !== event.time) {
    timeRows.push(h('div', { class: 'detail-fact' }, h('span', null, t('updatedAtLabel')), h('strong', null, formatDateTime(event.updated, locale)), h('small', null, formatUtcDateTime(event.updated, locale))));
  }
  if (event.provider === 'eonet') {
    if (event.firstSeen && event.firstSeen !== event.time) {
      timeRows.push(h('div', { class: 'detail-fact' }, h('span', null, t('firstSeen')), h('strong', null, formatDateTime(event.firstSeen, locale)), h('small', null, formatUtcDateTime(event.firstSeen, locale))));
    }
    if (event.closedAt && event.hasLocation) {
      timeRows.push(h('div', { class: 'detail-fact' }, h('span', null, t('closedAt')), h('strong', null, formatDateTime(event.closedAt, locale)), h('small', null, formatUtcDateTime(event.closedAt, locale))));
    }
  }

  const chips = [];
  if (event.group === 'earthquake') {
    if (Number.isFinite(event.magnitude)) chips.push(h('span', { class: 'detail-chip magnitude' }, `M ${formatMagnitude(event.magnitude, locale)}`));
    if (Number.isFinite(event.depthKm)) chips.push(h('span', { class: 'detail-chip' }, `${t('depth')} ${formatDepth(event.depthKm, host.measurementSystem, locale)}`));
  } else if (Number.isFinite(event.magnitude)) {
    chips.push(h('span', { class: 'detail-chip magnitude' }, `${formatMagnitude(event.magnitude, locale)}${event.magnitudeUnit ? ` ${event.magnitudeUnit}` : ''}`));
  }
  if (event.status) chips.push(h('span', { class: 'detail-chip' }, t(statusLabelKey(event))));
  if (event.alert) chips.push(h('span', { class: `detail-chip alert-${event.alert}` }, `${t('alertLevel')}: ${t(alertLabelKey(event.alert))}`));
  if (event.tsunami) chips.push(h('span', { class: 'detail-chip tsunami' }, icon('warning', { size: 13 }), t('tsunamiYes')));
  if (event.provider === 'eonet') chips.push(h('span', { class: 'detail-chip provider' }, t('providerEonet')));

  const sourceLinks = [];
  if (event.url) {
    sourceLinks.push(
      h(
        'a',
        { class: 'earth-link-button', href: event.url, target: '_blank', rel: 'noopener noreferrer' },
        icon('external', { size: 15 }),
        event.provider === 'usgs' || event.url !== event.eonetUrl ? t('officialReport') : t('eonetEntry'),
      ),
    );
  }
  if (event.eonetUrl && event.eonetUrl !== event.url) {
    sourceLinks.push(
      h(
        'a',
        { class: 'earth-link-button secondary', href: event.eonetUrl, target: '_blank', rel: 'noopener noreferrer' },
        icon('external', { size: 15 }),
        t('eonetEntry'),
      ),
    );
  }

  const sourceAgencies = (event.sources || []).map((source) =>
    source.url
      ? h('a', { href: source.url, target: '_blank', rel: 'noopener noreferrer', class: 'detail-source-link' }, source.id, icon('external', { size: 11 }))
      : h('span', { class: 'detail-source-link' }, source.id),
  );

  const title = displayTitle(event, t);
  const subtitle = event.place && !title.toLowerCase().includes(event.place.toLowerCase())
    ? event.place
    : event.hasLocation
      ? formatCoordinates(event.lat, event.lon, locale)
      : t('locationUnavailable');
  const detailsBody = h(
    'div',
    { class: 'earth-details-body' },
    h(
      'div',
      { class: 'earth-details-top' },
      h('span', { class: 'details-category-dot', style: `background:${color}`, 'aria-hidden': 'true' }),
      h('span', { class: 'details-category' }, groupLabel(event.group)),
      h('button', { type: 'button', class: 'earth-icon-button details-close', 'aria-label': t('detailsClose'), onclick: () => clearSelection({ returnFocus: true }) }, icon('close', { size: 18 })),
    ),
    h('h2', { class: 'details-title' }, title),
    h('p', { class: 'details-subtitle' }, subtitle),
    event.description ? h('p', { class: 'details-description' }, event.description) : null,
    h('div', { class: 'details-chips' }, ...chips),
    h('div', { class: 'details-actions' },
      mapView
        ? h(
            'button',
            {
              type: 'button',
              class: 'earth-small-button',
              onclick: () => {
                if (state.mobile) clearSelection();
                mapView.flyToEvent(event);
              },
            },
            icon('locate', { size: 14 }),
            t('centerOnMap'),
          )
        : null,
      h('button', { type: 'button', class: 'earth-small-button secondary', onclick: () => openSaveView({ event }) }, icon('bookmark', { size: 14 }), t('saveThisView')),
    ),
    h('section', { class: 'details-section' }, sectionHeading(t('when')), ...timeRows),
    h(
      'section',
      { class: 'details-section' },
      sectionHeading(t('where')),
      h(
        'div',
        { class: 'details-where' },
        h(
          'div',
          { class: 'detail-fact' },
          h('span', null, t('coordinates')),
          h('strong', null, event.hasLocation ? formatCoordinates(event.lat, event.lon, locale) : t('notReported')),
          event.geometry && event.geometry.type !== 'Point' ? h('small', null, t('areaCenterNote')) : null,
        ),
        event.place ? h('div', { class: 'detail-fact' }, h('span', null, t('sourcePlace')), h('strong', null, event.place)) : null,
        areaName ? h('div', { class: 'detail-fact' }, h('span', null, t('approxArea')), h('strong', null, areaName), h('small', null, t('approxAreaNote'))) : null,
        !event.hasLocation ? h('p', { class: 'earth-hint' }, t('noLocationNote')) : null,
        event.hasLocation
          ? h('button', { type: 'button', class: 'earth-text-button', onclick: () => copyText(`${event.lat}, ${event.lon}`).then((ok) => toast(ok ? t('copied') : t('copyFailed'))) }, icon('copy', { size: 13 }), t('copyCoordinates'))
          : null,
      ),
    ),
    h(
      'section',
      { class: 'details-section' },
      sectionHeading(t('what')),
      measurements.length
        ? h('div', { class: 'detail-measures' }, ...measurements.map((row) => h('div', { class: 'detail-measure' }, h('span', null, row.label), h('strong', null, row.value), row.detail ? h('small', null, row.detail) : null)))
        : h('p', { class: 'earth-hint' }, t('notReported')),
      event.group === 'earthquake' && event.tsunami ? h('p', { class: 'earth-hint' }, t('tsunamiYes')) : null,
    ),
    h(
      'section',
      { class: 'details-section' },
      sectionHeading(t('source')),
      h(
        'div',
        { class: 'detail-source' },
        h('div', { class: 'detail-fact' }, h('span', null, t('sourceProvider')), h('strong', null, event.provider === 'usgs' ? t('providerUsgsLong') : t('providerEonetLong'))),
        event.provider === 'usgs' && event.network ? h('div', { class: 'detail-fact' }, h('span', null, t('sourceNetwork')), h('strong', null, event.network.toUpperCase())) : null,
        sourceAgencies.length ? h('div', { class: 'detail-fact' }, h('span', null, t('sourceAgency')), h('strong', { class: 'detail-sources' }, ...sourceAgencies)) : null,
        event.categories && event.categories.length
          ? h('div', { class: 'detail-fact' }, h('span', null, t('sourceCategories')), h('strong', null, event.categories.map((category) => category.title).join(', ')))
          : null,
        sourceLinks.length
          ? h('div', { class: 'details-links' }, ...sourceLinks)
          : h('p', { class: 'earth-hint' }, t('noOfficialLink')),
      ),
    ),
    h('p', { class: 'details-note' }, t('dataNote')),
    h('p', { class: 'details-disclaimer' }, icon('warning', { size: 13 }), t('detailsDisclaimer')),
    query ? h('p', { class: 'details-query' }, rangeWindowLabel(query)) : null,
  );
  refs.details.replaceChildren(detailsBody);
  refs.details.hidden = false;
}

// MARK: - Map

function showMapFallback() {
  if (!refs.mapFallback) return;
  refs.mapFallback.hidden = false;
  if (refs.map) refs.map.classList.add('is-failed');
}

function initMap() {
  if (!window.maplibregl) {
    state.mapFailed = true;
    showMapFallback();
    return;
  }
  try {
    mapView = createMapView({
      container: refs.map,
      countries: state.geo.countries,
      lakes: state.geo.lakes,
      rivers: state.geo.rivers,
      theme: state.resolvedTheme,
      basemap: state.settings.basemap,
      labels: state.settings.labels,
      measurementSystem: host.measurementSystem,
      locale,
      countryLabel: (iso, fallback) => countryName(iso, locale, fallback),
      onSelect: (key) => selectEvent(key),
      onViewChange: (view) => {
        state.view = view;
        recomputeVisible();
        renderSidebarHead();
        renderFeed();
        renderStats();
        renderStatus();
      },
      onReady: () => {
        state.mapReady = true;
        updateMapPadding();
        mapView.setEvents(state.filteredEvents);
        mapView.setSelected(selectedEvent());
        mapView.reset();
      },
      onFatal: () => {
        state.mapFailed = true;
        showMapFallback();
      },
      onNotice: (notice) => {
        if (notice === 'satellite') toast(t('satelliteUnavailable'));
      },
    });
    if (!mapView) {
      state.mapFailed = true;
      showMapFallback();
    }
  } catch {
    state.mapFailed = true;
    showMapFallback();
  }
}

function setBasemap(basemap) {
  state.settings.basemap = basemap === 'satellite' ? 'satellite' : 'atlas';
  saveSettings();
  if (mapView) mapView.setBasemap(state.settings.basemap);
  renderTopbar();
}

function feelPlaceInView() {
  if (state.settings.syncMap) return;
  state.settings.syncMap = true;
  saveSettings();
  syncControls();
  recomputeVisible();
  renderSidebarHead();
  renderFeed();
  renderStats();
}

function fitSearchResult(result) {
  if (!mapView) return;
  if (result.type === 'event' && result.event) {
    selectEvent(result.event.key, { fly: true, focus: false });
    return;
  }
  feelPlaceInView();
  state.lastPlace = {
    type: result.type,
    name: result.name,
    lat: Number.isFinite(result.lat) ? result.lat : null,
    lon: Number.isFinite(result.lon) ? result.lon : null,
    at: Date.now(),
  };
  if (state.mobile) setSheet('peek');
  if (result.type === 'city' && Number.isFinite(result.lat) && Number.isFinite(result.lon)) {
    mapView.flyToPoint(result.lat, result.lon, 5.3);
    return;
  }
  if (result.type === 'country' && result.bbox) {
    const [west, south, east, north] = result.bbox;
    const width = east - west;
    if (width > 170) {
      const lat = result.lat ?? (south + north) / 2;
      const lon = result.lon ?? (west + east) / 2;
      mapView.flyToPoint(lat, lon, 2.2);
    } else {
      mapView.fitBounds([[west, south], [east, north]], { maxZoom: maxZoomForBbox(width, north - south), duration: 900 });
    }
  }
}

function maxZoomForBbox(width, height) {
  const span = Math.max(width, height);
  if (span > 60) return 2.6;
  if (span > 25) return 3.3;
  if (span > 10) return 4.1;
  if (span > 4) return 4.9;
  if (span > 1) return 6;
  return 8;
}

// MARK: - Search

function onSearchInput(event) {
  const value = event.target.value;
  state.search.query = value;
  state.search.active = 0;
  window.clearTimeout(state.search.timer);
  state.search.timer = window.setTimeout(() => updateSearchResults(value), 110);
  if (!value) {
    state.search.results = [];
    hideSearchResults();
  }
}

function updateSearchResults(query) {
  if (!query.trim()) {
    state.search.results = [];
    hideSearchResults();
    return;
  }
  const results = searchPlaces(query, {
    countries: state.geo.index,
    cities: state.geo.cities,
    events: state.data.events,
    locale,
    limit: 12,
    groupLabel,
  });
  state.search.results = results;
  state.search.active = 0;
  renderSearchResults(results, query);
}

function renderSearchResults(results, query) {
  if (!refs.searchResults) return;
  if (refs.searchInput) refs.searchInput.setAttribute('aria-expanded', 'true');
  if (!results.length) {
    refs.searchResults.replaceChildren(h('p', { class: 'earth-search-empty' }, t('searchEmpty')));
    refs.searchResults.hidden = false;
    state.search.open = true;
    return;
  }
  const fragments = [];
  let lastType = '';
  results.forEach((result, index) => {
    if (result.type !== lastType) {
      lastType = result.type;
      const label = result.type === 'country' ? t('searchCountries') : result.type === 'city' ? t('searchCities') : t('searchEvents');
      fragments.push(h('div', { class: 'earth-search-group-label' }, label));
    }
    const detail =
      result.type === 'country'
        ? result.continent
          ? t(regionTitleKey(regionForContinent(result.continent)))
          : ''
        : result.type === 'city'
          ? result.detail
          : result.event
            ? `${groupLabel(result.event.group)} · ${formatRelativeTime(Date.now(), result.event.time, locale)}`
            : result.detail;
    const button = h(
      'button',
      {
        type: 'button',
        class: 'earth-search-result',
        role: 'option',
        'data-index': index,
        'aria-selected': index === state.search.active ? 'true' : 'false',
        onclick: () => pickSearchResult(result),
      },
      h('span', { class: 'earth-search-result-icon', 'aria-hidden': 'true' }, icon(result.type === 'event' ? 'spark' : result.type === 'city' ? 'pin' : 'globe', { size: 15 })),
      h('span', { class: 'earth-search-result-text' }, h('strong', null, result.name || t('unnamedEvent')), detail ? h('span', null, detail) : null),
      h('span', { class: 'earth-search-kind' }, result.type === 'country' ? t('searchCountries') : result.type === 'city' ? t('searchCities') : t('searchEvents')),
    );
    fragments.push(button);
  });
  fragments.push(h('p', { class: 'earth-search-hint' }, t('searchHint')));
  refs.searchResults.replaceChildren(...fragments);
  refs.searchResults.hidden = false;
  state.search.open = true;
  void query;
}

function showSearchResults() {
  if (!refs.searchResults) return;
  if (state.search.results.length) {
    refs.searchResults.hidden = false;
    state.search.open = true;
    if (refs.searchInput) refs.searchInput.setAttribute('aria-expanded', 'true');
  }
}

function hideSearchResults() {
  if (refs.searchInput) refs.searchInput.setAttribute('aria-expanded', 'false');
  if (!refs.searchResults) return;
  refs.searchResults.hidden = true;
  state.search.open = false;
}

function pickSearchResult(result) {
  if (!result) return;
  if (result.type === 'event' && result.event) {
    selectEvent(result.event.key, { fly: true, focus: false });
  } else {
    fitSearchResult(result);
  }
  if (refs.searchInput) refs.searchInput.value = '';
  state.search.query = '';
  state.search.results = [];
  hideSearchResults();
}

function onSearchKeydown(event) {
  if (event.key === 'Escape') {
    hideSearchResults();
    return;
  }
  if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(event.key)) return;
  const results = state.search.results;
  if (!results.length) return;
  if (event.key === 'Enter') {
    event.preventDefault();
    pickSearchResult(results[state.search.active] || results[0]);
    return;
  }
  event.preventDefault();
  const direction = event.key === 'ArrowDown' ? 1 : -1;
  state.search.active = (state.search.active + direction + results.length) % results.length;
  const buttons = refs.searchResults.querySelectorAll('.earth-search-result');
  buttons.forEach((button, index) => {
    const active = index === state.search.active;
    button.setAttribute('aria-selected', active ? 'true' : 'false');
    if (active) {
      button.classList.add('is-active');
      button.scrollIntoView({ block: 'nearest' });
    } else {
      button.classList.remove('is-active');
    }
  });
}

// MARK: - Custom range and controls

function setRange(rangeId) {
  if (!RANGE_BY_ID[rangeId]) return;
  state.settings.range = rangeId;
  state.settings.minMagnitude = rangePresetMagnitude(rangeId);
  if (rangeId === 'custom' && (!state.settings.customFrom || !state.settings.customTo)) {
    const dates = defaultCustomDates();
    state.settings.customFrom = dates.from;
    state.settings.customTo = dates.to;
  }
  saveSettings();
  syncControls();
  if (rangeId === 'custom') {
    const range = currentRange();
    if (!range.ok) {
      showCustomError(range);
      return;
    }
  }
  loadData({ silent: false });
}

function showCustomError(range) {
  if (!refs.customError) return;
  refs.customError.textContent = errorText({ reason: range.reason });
  refs.customError.hidden = false;
}

function applyCustomRange(fromInput, toInput, errorNode) {
  const from = fromInput.value;
  const to = toInput.value;
  state.settings.customFrom = from;
  state.settings.customTo = to;
  state.settings.range = 'custom';
  saveSettings();
  const range = currentRange();
  if (!range.ok) {
    errorNode.textContent = errorText({ reason: range.reason });
    errorNode.hidden = false;
    return;
  }
  errorNode.hidden = true;
  syncControls();
  loadData({ silent: false });
}

function syncControls() {
  if (!refs.timeSegments) return;
  for (const button of refs.timeSegments.querySelectorAll('[data-range]')) {
    button.setAttribute('aria-selected', button.dataset.range === state.settings.range ? 'true' : 'false');
  }
  if (refs.customRange) refs.customRange.hidden = state.settings.range !== 'custom';
  if (refs.customFrom && refs.customFrom.value !== state.settings.customFrom) refs.customFrom.value = state.settings.customFrom;
  if (refs.customTo && refs.customTo.value !== state.settings.customTo) refs.customTo.value = state.settings.customTo;
  if (refs.regionSelect) refs.regionSelect.value = state.settings.region;
  if (refs.magnitudeSelect) refs.magnitudeSelect.value = String(state.settings.minMagnitude);
  if (refs.syncToggle) refs.syncToggle.checked = Boolean(state.settings.syncMap);
  const syncHint = refs.syncToggle?.closest('.earth-switch-row')?.querySelector('.earth-switch-text small');
  if (syncHint) syncHint.textContent = state.settings.syncMap ? t('inViewOn') : t('inViewOff');
  if (refs.basemapButton) {
    for (const button of refs.basemapButton.querySelectorAll('[data-basemap]')) {
      button.setAttribute('aria-pressed', button.dataset.basemap === state.settings.basemap ? 'true' : 'false');
    }
  }
  paintThemeButton();
}

// MARK: - Saved views

function openSaveView({ event } = {}) {
  const center = event && Number.isFinite(event.lat)
    ? { lat: event.lat, lon: event.lon }
    : mapView
      ? mapView.getFocusCenter()
      : { lat: 18, lon: 12 };
  const zoom = event ? 5.5 : mapView ? mapView.getZoom() : 1.4;
  const area = lookupArea(state.geo.index, center.lat, center.lon);
  const last = state.lastPlace;
  const nearLastPlace = Boolean(
    last &&
      last.name &&
      Number.isFinite(last.lat) &&
      Number.isFinite(last.lon) &&
      Math.abs(last.lat - center.lat) < 8 &&
      Math.abs(last.lon - center.lon) < 14,
  );
  const suggested = event
    ? displayTitle(event, t)
    : nearLastPlace
      ? last.name
      : area && area.country
        ? countryName(area.country, locale, area.entry?.name || '')
        : area?.entry?.name || t('savedViewFallback');
  const input = h('input', {
    class: 'earth-input',
    type: 'text',
    maxlength: '60',
    value: savedViewName({ type: 'country', name: suggested }, t, locale),
    'aria-label': t('saveViewName'),
    placeholder: t('savedViewNamePlaceholder'),
  });
  const error = h('p', { class: 'earth-inline-error', role: 'alert', hidden: true });
  const body = h(
    'div',
    null,
    h('p', { class: 'earth-hint' }, t('saveViewHint')),
    h('label', { class: 'earth-field' }, h('span', null, t('saveViewName')), input),
    error,
  );
  openSheet({
    title: t('saveViewTitle'),
    cancel: t('saveViewCancel'),
    confirm: t('saveViewSave'),
    body,
    onConfirm: () => {
      const name = input.value.trim();
      if (!name) {
        error.textContent = t('saveViewName');
        error.hidden = false;
        return false;
      }
      if (state.favorites.length >= MAX_FAVORITES) {
        error.textContent = t('savedViewsFull');
        error.hidden = false;
        return false;
      }
      const candidate = {
        id: `view-${Date.now()}`,
        name: name.slice(0, 60),
        lat: center.lat,
        lon: center.lon,
        zoom: clamp(Number(zoom) || 4, 1, 12),
        savedAt: Date.now(),
      };
      if (state.favorites.some((favorite) => sameSavedView(favorite, candidate))) {
        error.textContent = t('savedViewDuplicate');
        error.hidden = false;
        return false;
      }
      state.favorites = sanitizeFavorites([candidate, ...state.favorites]);
      saveFavorites();
      renderSavedViews();
      toast(t('savedViewSaved'));
      return true;
    },
  });
}

// MARK: - About

function openAbout() {
  const themeOptions = h(
    'div',
    { class: 'earth-theme-options', role: 'group', 'aria-label': t('theme') },
    ...[
      ['auto', t('themeAuto'), 'monitor'],
      ['light', t('themeLight'), 'sun'],
      ['dark', t('themeDark'), 'moon'],
    ].map(([id, label, glyph]) =>
      h(
        'button',
        {
          type: 'button',
          'data-theme-option': id,
          'aria-pressed': state.settings.theme === id ? 'true' : 'false',
          onclick: () => {
            setTheme(id);
            paintThemeOptions();
          },
        },
        icon(glyph, { size: 15 }),
        label,
      ),
    ),
  );
  const labelsToggle = h('input', {
    type: 'checkbox',
    role: 'switch',
    checked: state.settings.labels,
    onchange: (event) => {
      state.settings.labels = event.target.checked;
      saveSettings();
      if (mapView) mapView.setLabels(state.settings.labels);
    },
  });
  const basemapOptions = h(
    'div',
    { class: 'earth-theme-options basemap-options', role: 'group', 'aria-label': t('basemap') },
    ...[
      ['atlas', t('atlas'), 'layers'],
      ['satellite', t('satellite'), 'globe'],
    ].map(([id, label, glyph]) =>
      h(
        'button',
        {
          type: 'button',
          'data-basemap-option': id,
          'aria-pressed': state.settings.basemap === id ? 'true' : 'false',
          onclick: (event) => {
            setBasemap(id);
            const group = event.currentTarget.closest('.basemap-options');
            if (group) {
              for (const button of group.querySelectorAll('[data-basemap-option]')) {
                button.setAttribute('aria-pressed', button.dataset.basemapOption === id ? 'true' : 'false');
              }
            }
          },
        },
        icon(glyph, { size: 15 }),
        label,
      ),
    ),
  );
  const dataStatus = h(
    'div',
    { class: 'about-status' },
    h('div', null, h('strong', null, t('lastRefresh')), h('span', null, state.data.fetchedAt ? exactTime(state.data.fetchedAt) : t('notReported'))),
    h('div', null, h('strong', null, t('sourceUsgsShort')), h('span', null, state.data.providers.usgs ? providerStatusText('usgs') : t('notReported'))),
    h('div', null, h('strong', null, t('sourceEonetShort')), h('span', null, state.data.providers.eonet ? providerStatusText('eonet') : t('notReported'))),
  );
  const body = h(
    'div',
    { class: 'earth-about' },
    h('p', { class: 'about-lead' }, t('aboutIntro')),
    h('section', { class: 'about-section' }, h('h3', null, t('aboutHow')), h('p', null, t('aboutHowBody'))),
    h(
      'section',
      { class: 'about-section' },
      h('h3', null, t('settingsTitle')),
      h('div', { class: 'about-setting' }, h('span', null, t('theme')), themeOptions),
      h('div', { class: 'about-setting' }, h('span', null, t('basemap')), basemapOptions),
      h('label', { class: 'about-setting about-switch' }, h('span', null, t('labels')), labelsToggle),
    ),
    h(
      'section',
      { class: 'about-section' },
      h('h3', null, t('lastUpdated')),
      dataStatus,
      h('button', { type: 'button', class: 'earth-small-button', onclick: () => { loadData({ force: true }); toast(t('refreshing')); } }, icon('refresh', { size: 14 }), t('refresh')),
    ),
    h(
      'section',
      { class: 'about-section' },
      h('h3', null, t('aboutData')),
      h('ul', { class: 'about-sources' },
        h('li', null, h('strong', null, t('providerUsgsLong')), h('span', null, t('aboutUsgs')), h('a', { href: 'https://earthquake.usgs.gov/fdsnws/event/1/', target: '_blank', rel: 'noopener noreferrer' }, t('aboutUsgsDocs'))),
        h('li', null, h('strong', null, t('providerEonetLong')), h('span', null, t('aboutEonet')), h('a', { href: 'https://eonet.gsfc.nasa.gov/docs/v3', target: '_blank', rel: 'noopener noreferrer' }, t('aboutEonetDocs'))),
        h('li', null, h('strong', null, 'NASA GIBS'), h('span', null, t('aboutGibs')), h('a', { href: 'https://earthdata.nasa.gov/gibs', target: '_blank', rel: 'noopener noreferrer' }, t('aboutGibsDocs'))),
        h('li', null, h('strong', null, 'Natural Earth'), h('span', null, t('aboutNaturalEarth'))),
        h('li', null, h('strong', null, 'MapLibre GL JS'), h('span', null, t('aboutMapLibre'))),
      ),
    ),
    h('section', { class: 'about-section' }, h('h3', null, t('aboutUpdatesTitle')), h('p', null, t('aboutUpdates'))),
    h('section', { class: 'about-section' }, h('h3', null, t('aboutLimits')), h('p', null, t('aboutLimitsBody'))),
    h('section', { class: 'about-section about-disclaimer' }, h('h3', null, t('aboutDisclaimer')), h('p', null, t('aboutDisclaimerBody'))),
    h('section', { class: 'about-section' }, h('h3', null, t('aboutPrivacy')), h('p', null, t('aboutPrivacyBody'))),
    h('section', { class: 'about-section' }, h('h3', null, t('aboutLicenses')), h('p', null, t('aboutLicensesBody'))),
    h(
      'section',
      { class: 'about-section' },
      h('h3', null, t('aboutLinks')),
      h(
        'div',
        { class: 'about-links' },
        h('a', { href: 'https://earthquake.usgs.gov/fdsnws/event/1/', target: '_blank', rel: 'noopener noreferrer' }, t('aboutUsgsDocs'), icon('external', { size: 12 })),
        h('a', { href: 'https://eonet.gsfc.nasa.gov/docs/v3', target: '_blank', rel: 'noopener noreferrer' }, t('aboutEonetDocs'), icon('external', { size: 12 })),
        h('a', { href: 'https://github.com/WAI-laboratory/Open-Mini-Apps', target: '_blank', rel: 'noopener noreferrer' }, t('aboutPrivacyLink'), icon('external', { size: 12 })),
      ),
    ),
    h('p', { class: 'about-version' }, `${t('title')} ${host.appVersion || '1.0.0'}`),
  );
  openSheet({
    title: t('aboutTitle'),
    cancel: t('aboutClose'),
    body,
  });
  refs.themeOptions = themeOptions;
  paintThemeOptions();
}

function providerStatusText(providerId) {
  const info = state.data.providers[providerId];
  if (!info) return t('notReported');
  if (info.status === 'error') return t('providerFailed', { provider: providerLabel(providerId) });
  if (info.status === 'cached') return t('cachedData');
  return `${t('updatedAgo', { when: relativeAgo(state.data.fetchedAt) })}`;
}

// MARK: - Render all

function renderAll() {
  if (!refs.shell) return;
  renderStatus();
  renderTopbar();
  renderChips();
  renderSavedViews();
  renderTabs();
  renderFeed();
  renderStats();
  renderDetails();
  syncControls();
  updateLayoutState();
  if (mapView) {
    mapView.setEvents(state.filteredEvents);
    mapView.setSelected(selectedEvent());
  }
}

// MARK: - Timers and listeners

function refreshRelativeTimes() {
  if (!refs.feed) return;
  for (const node of refs.feed.querySelectorAll('[data-relative-time]')) {
    const value = Number(node.dataset.relativeTime);
    node.textContent = formatRelativeTime(Date.now(), value, locale);
  }
  if (refs.details && !refs.details.hidden) {
    // The detail panel uses absolute times, which do not age; no work needed.
  }
  renderStatus();
}

function maybeAutoRefresh() {
  if (!online() || document.visibilityState === 'hidden') return;
  if (state.load.status === 'loading' || state.load.status === 'refreshing') return;
  // Do not hammer a provider that just failed; the manual refresh still works.
  if (state.load.failedAt && Date.now() - state.load.failedAt < 2 * 60 * 1000) return;
  const query = state.data.query;
  if (!query) return;
  const age = Date.now() - state.data.fetchedAt;
  if (age < AUTO_REFRESH_MS) return;
  // Historical windows do not change; leave them alone.
  if (query.rangeId === 'custom' && query.to < Date.now() - DAY_MS) return;
  loadData({ force: true, silent: true });
}

function setupListeners() {
  window.addEventListener('online', () => {
    state.online = true;
    renderStatus();
    renderFeed();
    loadData({ force: true, silent: true });
  });
  window.addEventListener('offline', () => {
    state.online = false;
    renderStatus();
    renderFeed();
  });
  document.addEventListener('visibilitychange', () => {
    refreshRelativeTimes();
    if (document.visibilityState === 'visible') {
      maybeAutoRefresh();
    }
  });
  document.addEventListener('pointerdown', (event) => {
    if (refs.searchWrap && !refs.searchWrap.contains(event.target)) hideSearchResults();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (document.querySelector('dialog[open]')) return;
    if (state.selectedKey) {
      clearSelection({ returnFocus: true });
      return;
    }
    if (state.search.open) hideSearchResults();
  });
  window.addEventListener('resize', () => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      updateLayoutState();
      if (mapView) mapView.resize();
      updateMapPadding();
    }, 180);
  });
  if (mediaDark && typeof mediaDark.addEventListener === 'function') {
    mediaDark.addEventListener('change', () => {
      if (state.settings.theme === 'auto') applyTheme();
    });
  }
  if (mediaMobile && typeof mediaMobile.addEventListener === 'function') {
    mediaMobile.addEventListener('change', () => {
      updateLayoutState();
      if (isMobileNow()) setSheet(state.settings.tab === 'insights' ? 'full' : 'peek');
      window.setTimeout(() => {
        if (mapView) mapView.resize();
        updateMapPadding();
      }, 220);
    });
  }
  autoTimer = window.setInterval(() => {
    refreshRelativeTimes();
    maybeAutoRefresh();
  }, 30000);
}

// MARK: - Boot

async function hydrateStore() {
  if (!store) return;
  const [savedSettings, savedFavorites, savedSnapshot] = await Promise.all([
    store.get('settings'),
    store.get('favorites'),
    store.get('snapshot'),
  ]);
  state.settings = sanitizeSettings(savedSettings);
  state.favorites = sanitizeFavorites(savedFavorites);
  state.lastSnapshot = savedSnapshotIsValid(savedSnapshot) ? savedSnapshot : null;
  if (state.settings.range === 'custom' && (!state.settings.customFrom || !state.settings.customTo)) {
    const dates = defaultCustomDates();
    state.settings.customFrom = dates.from;
    state.settings.customTo = dates.to;
  }
}

async function start() {
  root.classList.add('earth-app');
  // Paint the boot screen in the device's appearance before the saved theme
  // preference is read from IndexedDB.
  document.documentElement.dataset.theme = darkNow() ? 'dark' : 'light';
  buildBootScreen();
  state.online = online();
  state.mobile = isMobileNow();
  try {
    mediaDark = window.matchMedia(DARK_QUERY);
    mediaMobile = window.matchMedia(MOBILE_QUERY);
  } catch {
    mediaDark = null;
    mediaMobile = null;
  }
  try {
    store = await openStore({ schema: 1, keys: ['settings', 'favorites', 'snapshot'] });
  } catch {
    store = null;
  }
  const [geo] = await Promise.all([loadGeoAssets(), hydrateStore().catch(() => undefined)]);
  state.geo = geo;
  state.mobile = isMobileNow();
  if (state.mobile) state.settings.sheet = state.settings.tab === 'insights' ? 'full' : 'peek';
  applyTheme();
  buildLayout();
  updateLayoutState();
  const query = currentQuery();
  if (!query.error && state.lastSnapshot && state.lastSnapshot.signature === query.signature) {
    state.data = dataFromSnapshot(state.lastSnapshot, { cached: true });
    state.usingSnapshot = false;
  } else if (state.lastSnapshot) {
    // Keep the snapshot available behind the "Use saved data" button, but do
    // not present another time window as if it were the current one.
    state.usingSnapshot = false;
  }
  state.load.status = state.data.events.length ? 'idle' : 'loading';
  recompute();
  syncControls();
  renderAll();
  host.ready();
  state.booted = true;
  initMap();
  updateMapPadding();
  setupListeners();
  loadData({ silent: true });
}

start().catch((error) => {
  console.error(error);
  render(
    root,
    h(
      'div',
      { class: 'earth-boot' },
      h('div', { class: 'boot-mark' }, icon('globe', { size: 44 })),
      h('h1', null, t('title')),
      h('p', null, t('fetchFailed')),
      h('button', { type: 'button', class: 'earth-small-button', onclick: () => location.reload() }, t('retry')),
    ),
  );
  host.ready();
});
