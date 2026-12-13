/**
 * Payoff's widget (contract §5 "Widgets"): reads the plan store, never writes.
 * It shows a calendar-month total, the next payment date and the count of
 * unpaid installments. Amounts are hidden unless the person turns them on.
 * Provider names, purchase names and debt details are never shown.
 */
import { createI18n, h, host, render } from './kit/kit.js';
import { openStore } from './kit/store.js';
import { STRINGS } from './strings.js';
import { daysBetween, formatDate, todayISO } from './dates.js';
import { formatMoney } from './money.js';
import { planStats, summariesByCurrency } from './commitments.js';

const store = await openStore({ schema: 1, keys: ['settings', 'plans'] });
let settings = {};
let plans = [];
try {
  settings = (await store.get('settings')) || {};
  plans = (await store.get('plans')) || [];
} catch {
  settings = {};
  plans = [];
}
const language = ['en', 'ko'].includes(settings.language) ? settings.language : host.locale;
const t = createI18n(STRINGS, language);
const locale = t.locale === 'ko' ? 'ko-KR' : host.locale || 'en-US';
document.documentElement.lang = t.locale;
if (settings.theme === 'light' || settings.theme === 'dark') document.documentElement.dataset.theme = settings.theme;
const today = todayISO();

const active = (Array.isArray(plans) ? plans : []).filter((plan) => plan && !plan.archived && Array.isArray(plan.schedule));
const summaries = summariesByCurrency(active, today);
const unpaid = active.reduce((total, plan) => total + planStats(plan, today).unpaidCount, 0);
const root = document.getElementById('widget');

function relative(date) {
  const days = daysBetween(today, date);
  if (days < 0) return days === -1 ? t('widgetOverdueOne') : t('widgetOverdue', { n: Math.abs(days) });
  if (days === 0) return t('widgetToday');
  if (days === 1) return t('widgetTomorrow');
  return t('widgetInDays', { n: days });
}

if (!active.length) {
  render(root, h('p', { class: 'empty' }, t('widgetEmpty')));
} else {
  const withNext = summaries.filter((row) => row.next).sort((a, b) => (a.next.date < b.next.date ? -1 : a.next.date > b.next.date ? 1 : 0));
  const summary = withNext[0] || summaries[0];
  const next = summary && summary.next;
  const extraCurrencies = Math.max(0, summaries.length - 1);
  const amount = summary
    ? settings.widgetShowAmounts
      ? formatMoney(summary.thisMonthMinor, summary.currency, locale)
      : t('widgetHidden')
    : t('widgetAllPaid');
  render(
    root,
    h('div', { class: 'top' },
      h('span', { class: 'kicker' }, t('widgetTitle')),
      summary ? h('span', { class: 'currency' }, `${summary.currency}${extraCurrencies ? ` ${t('widgetMoreCurrencies', { n: extraCurrencies })}` : ''}`) : null,
    ),
    h('div', { class: 'due' }, amount),
    h('div', { class: 'caption' }, t('widgetDueThisMonth')),
    next
      ? h('div', { class: 'next' },
          h('span', null, `${t('widgetNext')} · ${formatDate(next.date, locale, { month: 'short', day: 'numeric' })}`),
          h('strong', null, relative(next.date)),
        )
      : h('div', { class: 'next' }, h('span', null, unpaid ? t('widgetNoNext') : t('widgetAllPaid'))),
    h('div', { class: 'footer' },
      h('span', null, unpaid === 1 ? t('widgetUnpaidCountOne') : t('widgetUnpaidCount', { n: unpaid })),
      h('span', { class: 'tap' }, t('widgetTap')),
    ),
  );
}
host.ready();
