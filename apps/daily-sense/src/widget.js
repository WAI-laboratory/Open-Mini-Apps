/**
 * Daily Sense widget: today's score and streak from the app's own store.
 * It never writes and never receives touch; a tap opens the app.
 */
import { createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { MAX_TOTAL, cleanHistory, streakInfo, utcDateKey } from './daily.js';
import { STRINGS } from './strings.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;

const store = await openStore({ schema: 1, keys: ['history', 'settings'] });
const history = cleanHistory(await store.get('history'));
const todayKey = utcDateKey();
const entry = history[todayKey];
const streak = streakInfo(history, todayKey);
const streakLabel = streak.current === 1 ? t('streakOne') : t('streakMany', { n: streak.current });

let dateLabel = todayKey;
try {
  dateLabel = new Intl.DateTimeFormat(t.locale, { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${todayKey}T12:00:00Z`),
  );
} catch {
  // keep the ISO date
}

const root = document.getElementById('widget');
const head = h('div', { class: 'w-head' }, h('span', { class: 'w-date' }, dateLabel), h('span', { class: 'w-streak' }, streakLabel));

if (entry) {
  render(
    root,
    head,
    h('div', { class: 'w-body' }, h('span', { class: 'w-total' }, `${entry.total}/${MAX_TOTAL}`), h('span', { class: 'w-sub' }, t('widgetTodayBest'))),
  );
} else {
  render(root, head, h('div', { class: 'w-body' }, h('span', { class: 'w-title' }, t('title')), h('span', { class: 'w-cta' }, t('widgetPlay'))));
}
host.ready();
