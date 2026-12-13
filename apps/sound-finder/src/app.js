import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  FILTERS, MAX_PREVIEW_BYTES, MAX_QUERY, appendResults, attributionText,
  durationLabel, licenseLabel, normalizePage, normalizeQuery, resultKey, sanitizeRecent, searchUrl,
} from './sounds.js';
import strings from './strings.js';

const t = createI18n(strings);
const storeKey = 'soundFinderRecent';
const recentLimit = 8;
const examples = ['rain', 'door', 'steps', 'waves'];
const root = document.getElementById('app');
const audio = h('audio', { controls: true, preload: 'none' });
const formatNumber = (value) => new Intl.NumberFormat(t.locale).format(value);
let store;
let storeReady;
let recent = [];
let current = null;
let searchRequest;
let preview;
let previewPanelId = 0;

document.documentElement.lang = t.locale;
document.title = t('title');

const searchInput = h('input', {
  id: 'sound-query', class: 'mk-input', type: 'search', maxlength: MAX_QUERY,
  placeholder: t('searchPlaceholder'), autocomplete: 'off', enterkeyhint: 'search', required: true,
});
const filterInput = h('select', { id: 'sound-license', class: 'mk-select' },
  Object.keys(FILTERS).map((filter) => h('option', { value: filter },
    filter === 'all' || filter === 'public' ? t(filter) : licenseLabel(filter))));
const status = h('p', { class: 'sf-status', role: 'status' });
const live = h('p', { class: 'mk-visually-hidden', 'aria-live': 'polite' });
const recentSection = h('div', { class: 'sf-recent', hidden: true });
const resultSection = h('section', { class: 'sf-results', 'aria-label': t('resultsLabel') });

function external(label, href, className) {
  return h('a', { class: className, href, target: '_blank', rel: 'noopener noreferrer' }, label);
}

function waveform() {
  return h('span', { class: 'sf-wave', 'aria-hidden': 'true' },
    ...Array.from({ length: 5 }, () => h('i')));
}

function choose(query, filter = filterInput.value) {
  searchInput.value = query;
  filterInput.value = filter;
  searchInput.blur();
  void search(query, filter);
}

function announce(message) {
  live.textContent = message;
}

function renderRecent() {
  const active = current ? resultKey(current.query, current.filter) : '';
  const otherSearches = recent.filter((item) => item.key !== active).slice(0, 4);
  recentSection.hidden = !otherSearches.length;
  render(recentSection, h('span', { class: 'sf-label' }, t('recent')),
    h('div', { class: 'sf-options' }, otherSearches.map((item) =>
      h('button', {
        type: 'button', class: 'sf-chip', onclick: () => choose(item.query, item.filter),
      }, item.query, item.filter === 'all' ? null : h('small', null,
        item.filter === 'public' ? 'CC0 · PDM' : licenseLabel(item.filter))))));
}

async function persist() {
  if (!store) {
    if (!storeReady) return;
    await storeReady;
  }
  if (store) await store.set(storeKey, recent);
}

function remember(entry) {
  const data = {
    key: resultKey(entry.query, entry.filter),
    query: entry.query,
    filter: entry.filter,
    results: entry.results,
    total: Number.isSafeInteger(entry.total) ? entry.total : null,
    savedAt: Date.now(),
  };
  recent = sanitizeRecent([data, ...recent], recentLimit);
  void persist().catch(() => {});
}

function openverseSearch(query, filter) {
  const url = new URL('https://openverse.org/search/audio');
  url.search = new URLSearchParams({ q: normalizeQuery(query), license: FILTERS[filter], source: 'freesound' });
  return external(t('openverseSearch'), url.href, 'sf-link');
}

function updateStatus(message, { link = false, busy = false } = {}) {
  resultSection.setAttribute('aria-busy', String(busy));
  status.hidden = !message;
  render(status, message, link && current ? openverseSearch(current.query, current.filter) : null);
}

function searchError(response) {
  const error = new Error('Search unavailable');
  error.status = response.status;
  return error;
}

function showMoreError(message) {
  const more = resultSection.querySelector('.sf-more');
  if (!more) return;
  more.disabled = false;
  more.textContent = t('more');
  more.removeAttribute('aria-busy');
  let note = resultSection.querySelector('.sf-more-error');
  if (!note) {
    note = h('p', { class: 'sf-status sf-more-error', role: 'status' });
    more.after(note);
  }
  note.textContent = message;
}

async function search(query, filter, page = 1) {
  const requested = query.trim().replace(/\s+/g, ' ');
  if (!normalizeQuery(requested)) {
    searchInput.focus();
    return;
  }
  searchRequest?.abort();
  const controller = new AbortController();
  searchRequest = controller;
  const nextPage = page > 1;
  if (!nextPage) {
    current = { query: requested, filter, page: 1, results: [], hasMore: false, total: null };
    drawResults();
  }
  const state = current;
  updateStatus(t(nextPage ? 'loadingMore' : 'loading'), { busy: true });
  const more = resultSection.querySelector('.sf-more');
  if (more) {
    more.disabled = true;
    more.textContent = t('loadingMore');
    more.setAttribute('aria-busy', 'true');
    const previousError = resultSection.querySelector('.sf-more-error');
    if (previousError) previousError.remove();
  }
  const timeout = setTimeout(() => controller.abort(), 14000);
  try {
    const response = await fetch(searchUrl(requested, filter, page), {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer',
    });
    if (!response.ok) throw searchError(response);
    const { results, hasMore, total } = normalizePage(await response.json(), filter, page);
    if (searchRequest !== controller) return;
    state.results = appendResults(state.results, results);
    state.hasMore = hasMore;
    state.total = total ?? state.total;
    state.page = page;
    if (page === 1 && results.length) remember(state);
    updateStatus('');
    drawResults({ complete: true, focusId: nextPage ? results[0]?.id : null });
    if (nextPage) {
      announce(t('moreAnnounce', { count: formatNumber(state.results.length) }));
    } else {
      announce(state.results.length
        ? t('resultsAnnounce', { count: formatNumber(state.results.length), query: state.query })
        : t('noResults'));
    }
  } catch (error) {
    if (searchRequest !== controller) return;
    const stored = !nextPage && recent.find((item) => item.key === resultKey(requested, filter));
    if (stored) {
      state.results = stored.results;
      state.total = stored.total ?? null;
      drawResults({ complete: true });
      updateStatus(t('cached'));
    } else if (nextPage) {
      updateStatus('');
      showMoreError(t('moreFailed'));
    } else {
      updateStatus(t(error.status === 429 ? 'rateLimited' : 'unavailable'), { link: true });
    }
  } finally {
    clearTimeout(timeout);
    if (searchRequest === controller) {
      searchRequest = null;
      if (more) {
        more.disabled = false;
        more.removeAttribute('aria-busy');
        if (more.textContent === t('loadingMore')) more.textContent = t('more');
      }
    }
  }
}

function stopPreview() {
  resultSection.querySelectorAll('.sf-preview').forEach((panel) => panel.remove());
  if (!preview) return;
  preview.controller.abort();
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  audio.remove();
  if (preview.blob) URL.revokeObjectURL(preview.blob);
  preview.button.textContent = t('preview');
  preview.button.setAttribute('aria-expanded', 'false');
  preview.button.removeAttribute('aria-controls');
  preview = null;
}

function showPreviewError(item) {
  if (!item || preview !== item) return;
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  audio.remove();
  if (item.blob) URL.revokeObjectURL(item.blob);
  item.blob = '';
  item.panel.textContent = t('failedPreview');
  item.button.textContent = t('preview');
  item.button.setAttribute('aria-expanded', 'false');
  item.button.removeAttribute('aria-controls');
  preview = null;
}

audio.addEventListener('error', () => showPreviewError(preview));

async function playPreview(sound, button, card) {
  const wasOpen = preview?.soundId === sound.id;
  stopPreview();
  if (wasOpen) return;

  const controller = new AbortController();
  const panelId = `sf-preview-${++previewPanelId}`;
  const panel = h('div', { class: 'sf-preview', role: 'status', id: panelId }, t('loadingPreview'));
  const item = { controller, panel, button, soundId: sound.id, blob: '' };
  preview = item;
  button.textContent = t('closePreview');
  button.setAttribute('aria-expanded', 'true');
  button.setAttribute('aria-controls', panelId);
  card.append(panel);
  const timeout = setTimeout(() => controller.abort(), 16000);
  try {
    const response = await fetch(sound.previewUrl, {
      signal: controller.signal, credentials: 'omit', referrerPolicy: 'no-referrer', redirect: 'error',
    });
    const length = Number(response.headers.get('content-length'));
    if (!response.ok || length > MAX_PREVIEW_BYTES || !response.headers.get('content-type')?.startsWith('audio/')) {
      throw new Error('Invalid audio preview');
    }
    const file = await response.blob();
    if (!file.size || file.size > MAX_PREVIEW_BYTES) throw new Error('Invalid audio size');
    if (preview !== item) return;
    item.blob = URL.createObjectURL(file);
    audio.src = item.blob;
    audio.setAttribute('aria-label', sound.title || t('untitled'));
    render(panel, audio);
    void audio.play().catch(() => {});
  } catch {
    showPreviewError(item);
  } finally {
    clearTimeout(timeout);
  }
}

async function copyCredit(sound, editor) {
  const credit = attributionText(sound, t('byline', {
    title: sound.title || t('untitled'), creator: sound.creator || t('unknown'),
  }));
  if (await copyText(credit)) {
    editor.hidden = true;
    toast(t('copied'));
  } else {
    editor.value = credit;
    editor.hidden = false;
    editor.focus();
    editor.select();
  }
}

function resultCard(sound) {
  const title = sound.title || t('untitled');
  const editor = h('textarea', {
    class: 'mk-textarea sf-credit', hidden: true, readonly: true, 'aria-label': t('copyFallback'),
  });
  const card = h('article', { class: 'sf-sound', tabindex: '-1' });
  const duration = durationLabel(sound.duration);
  const previewButton = sound.previewUrl ? h('button', {
    class: 'sf-play', type: 'button', 'aria-expanded': 'false',
    onclick: (event) => void playPreview(sound, event.currentTarget, card),
  }, t('preview')) : null;

  render(card,
    h('div', { class: 'sf-sound-main' },
      waveform(),
      h('div', { class: 'sf-sound-name' },
        h('h3', null, title),
        h('p', null, sound.creator || t('unknown'), ' · Freesound')),
      duration ? h('time', { class: 'sf-time', datetime: `PT${sound.duration / 1000}S` }, duration) : null),
    h('div', { class: 'sf-sound-actions' },
      sound.licenseUrl ? external(sound.licenseLabel, sound.licenseUrl, 'sf-license') : h('span', { class: 'sf-license' }, sound.licenseLabel),
      previewButton,
      h('button', { class: 'sf-link', type: 'button', onclick: () => void copyCredit(sound, editor) }, t('credit')),
      external(t('source'), sound.sourceUrl, 'sf-link')),
    editor);
  return card;
}

function drawResults({ complete = false, focusId } = {}) {
  stopPreview();
  renderRecent();
  if (!current || (!complete && !current.results.length)) {
    render(resultSection);
    return;
  }
  const { query, filter, results, hasMore, page, total } = current;
  const cards = results.map(resultCard);
  const shown = results.length;
  const totalLabel = Number.isSafeInteger(total) && total > shown
    ? t('countOf', { shown: formatNumber(shown), total: formatNumber(total) })
    : t('count', { count: formatNumber(shown) });
  render(resultSection,
    h('div', { class: 'sf-results-head' },
      h('h2', null, t('results', { query })),
      h('span', null, totalLabel)),
    cards.length ? h('div', { class: 'sf-sound-list' }, cards) :
      h('div', { class: 'sf-empty' }, h('strong', null, t('noResults')), h('p', null, t('tryAgain'))),
    hasMore ? h('button', {
      type: 'button', class: 'mk-button secondary sf-more',
      onclick: () => void search(query, filter, page + 1),
    }, t('more')) : null);
  const focusIndex = focusId ? results.findIndex((sound) => sound.id === focusId) : -1;
  if (focusIndex >= 0) cards[focusIndex].focus();
}

filterInput.addEventListener('change', () => {
  if (searchInput.value.trim()) void search(searchInput.value, filterInput.value);
});

render(root,
  header(t('title'), t('subtitle')),
  h('div', { class: 'sf-search-panel' },
    h('form', {
      class: 'sf-search-form',
      onsubmit: (event) => {
        event.preventDefault();
        if (searchInput.value.trim()) choose(searchInput.value);
      },
    },
    h('label', { class: 'sf-label', for: 'sound-query' }, t('searchField')),
    h('div', { class: 'sf-search-row' }, searchInput, h('button', { class: 'mk-button', type: 'submit' }, t('search'))),
    h('label', { class: 'sf-filter', for: 'sound-license' }, h('span', { class: 'sf-label' }, t('license')), filterInput)),
    h('div', { class: 'sf-examples' },
      h('span', { class: 'sf-label' }, t('examples')),
      h('div', { class: 'sf-options' },
        examples.map((example) => h('button', {
          type: 'button', class: 'sf-chip', onclick: () => choose(t(example)),
        }, t(example))))),
    recentSection),
  status,
  live,
  resultSection,
  h('footer', { class: 'sf-footer' },
    external(t('madeWith'), 'https://openverse.org/', 'sf-link'),
    h('p', null, t('licenseHint')),
    h('p', null, t('check'))));
updateStatus('');
host.ready();

document.addEventListener('visibilitychange', () => {
  if (document.hidden) audio.pause();
});
window.addEventListener('pagehide', stopPreview);

storeReady = (async () => {
  store = await openStore({ keys: [storeKey] });
  const saved = sanitizeRecent(await store.get(storeKey).catch(() => []), recentLimit);
  recent = sanitizeRecent([...recent, ...saved], recentLimit);
  if (recent.length) await store.set(storeKey, recent).catch(() => {});
  renderRecent();
  if (!current && !searchInput.value && recent.length) {
    const { query, filter, results, total } = recent[0];
    current = { query, filter, results, hasMore: false, page: 1, total: total ?? null };
    searchInput.value = query;
    filterInput.value = filter;
    drawResults({ complete: true });
    updateStatus(t('saved'));
  }
})();
