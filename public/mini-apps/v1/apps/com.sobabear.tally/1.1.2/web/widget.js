/**
 * Tally's widget (contract §5 "Widgets"): the first three counters, read from
 * the app's own store. It never writes and never receives touch; a tap on the
 * widget opens the app.
 */
import { createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { progress } from './tally.js';

const SHOWN = 3;

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
const locale = host.locale || t.locale;
const fmt = (n) => n.toLocaleString(locale);

const store = await openStore({ schema: 1, keys: ['counters', 'game'] });
const counters = await store.get('counters');
const root = document.getElementById('widget');

function tile(counter) {
  const share = progress(counter);
  return h(
    'div',
    { class: `tile${share === 1 ? ' reached' : ''}` },
    h('span', { class: 'name' }, counter.name),
    h('span', { class: 'value' }, fmt(counter.value)),
    share === null ? null : h('span', { class: 'bar' }, h('span', { class: 'fill', style: `width: ${Math.round(share * 100)}%` })),
  );
}

if (!Array.isArray(counters) || counters.length === 0) {
  render(root, h('p', { class: 'empty' }, t('widgetEmpty')));
} else {
  const extra = counters.length - SHOWN;
  render(
    root,
    h('div', { class: 'tiles' }, ...counters.slice(0, SHOWN).map(tile)),
    extra > 0 ? h('p', { class: 'more' }, t('widgetMore', { n: fmt(extra) })) : null,
  );
}
host.ready();
