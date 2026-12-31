/**
 * Renewals' read-only small widget. It reads the same IndexedDB store as the
 * app, never writes and never receives touch; a tap opens the app.
 */

import { createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { resolveUiLocale } from './locale.js';
import { formatMoney } from './money.js';
import { normalizeSettings, sanitizeSubscriptions } from './renewals.js';
import { nextUpcoming, overdue, thisMonthRemaining } from './schedule.js';
import { daysBetween, todayISO } from './dates.js';

const t = createI18n(STRINGS, resolveUiLocale(host.locale));
const locale = host.locale || t.locale;
document.documentElement.lang = t.locale;
document.documentElement.dir = t.dir;

const store = await openStore({ schema: 1, keys: ['subscriptions', 'settings'] });
const settings = normalizeSettings(await store.get('settings'));
const subscriptions = sanitizeSubscriptions(await store.get('subscriptions'));
const currency = settings ? settings.currency : 'USD';
const today = todayISO();
const root = document.getElementById('widget');

function relativeDay(iso) {
  const diff = daysBetween(today, iso);
  try {
    return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(diff, 'day');
  } catch {
    return '';
  }
}

function draw() {
  if (!subscriptions.length) {
    render(root, h('p', { class: 'empty' }, t('widgetEmpty')));
    return;
  }
  const remaining = thisMonthRemaining(subscriptions, today);
  const next = nextUpcoming(subscriptions, today);
  const late = overdue(subscriptions, today);
  let line2 = null;
  let line3 = null;
  if (next) {
    line2 = t('widgetNext', { name: next.name });
    line3 = t('widgetWhen', { when: relativeDay(next.date), amount: formatMoney(next.amountMinor, currency, locale) });
  } else if (late.length) {
    line2 = t('widgetOverdue', { name: late[0].name });
    line3 = formatMoney(late[0].amountMinor, currency, locale);
  } else {
    line3 = t('widgetEmpty');
  }
  render(
    root,
    h('p', { class: 'label' }, t('widgetLeft')),
    h('p', { class: 'amount' }, formatMoney(remaining.totalMinor, currency, locale)),
    line2 ? h('p', { class: 'next' }, line2) : null,
    line3 ? h('p', { class: 'when' }, line3) : null,
  );
}

draw();
host.ready();
