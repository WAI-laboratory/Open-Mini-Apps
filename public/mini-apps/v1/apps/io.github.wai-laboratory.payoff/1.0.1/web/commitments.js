/**
 * Payment-plan tracking and calendar aggregation.
 *
 * A plan stores a scheduled total per installment plus how much of it has been
 * paid. The remaining balance is always derived, never guessed, so a partial
 * payment or an edited future payment reconciles without rewriting history.
 * Paid records keep their actual date and amount until the person explicitly
 * undoes or edits them.
 *
 * Date boundaries used by the dashboard (all local calendar dates):
 * - this month: due in the current calendar month, including an unpaid earlier
 *   day in this same month (it is still this month's commitment);
 * - next 30 days: today through today + 30, inclusive; overdue items are before
 *   today and are therefore never added twice;
 * - overdue: due before today and not fully paid.
 */
import { addDays, addMonthsAnchored, addMonthsToKey, daysBetween, firstOfMonth, isValidISODate, lastOfMonth, monthKey, monthStart, todayISO } from './dates.js';
import { paymentDates } from './installment.js';

export const PLAN_SOURCE = { calculated: 'calculated', manual: 'manual' };
export const MAX_PLAN_INSTALLMENTS = 120;

export function newId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class PlanError extends Error {
  constructor(code) {
    super(code);
    this.name = 'PlanError';
    this.code = code;
  }
}

/**
 * Generates a schedule that sums to `remainingMinor` exactly. The first
 * count-1 rows use the stated installment (capped at what is left) and the last
 * row absorbs the difference. If the stated amount pays the balance early,
 * the plan has fewer rows than requested rather than zero-value rows.
 */
export function buildPlanSchedule({ remainingMinor, count, installmentMinor, firstDate, frequency }) {
  if (!Number.isSafeInteger(remainingMinor) || remainingMinor <= 0) throw new PlanError('remaining');
  if (!Number.isInteger(count) || count < 1 || count > MAX_PLAN_INSTALLMENTS) throw new PlanError('count');
  if (!isValidISODate(firstDate)) throw new PlanError('firstDate');
  if (!['weekly', 'biweekly', 'monthly'].includes(frequency)) throw new PlanError('frequency');
  if (installmentMinor !== null && installmentMinor !== undefined && (!Number.isSafeInteger(installmentMinor) || installmentMinor <= 0)) {
    throw new PlanError('installment');
  }
  const effectiveCount = Math.min(count, Math.max(1, remainingMinor));
  const dates = paymentDates(firstDate, effectiveCount, frequency);
  const nominal = installmentMinor || Math.max(1, Math.floor(remainingMinor / effectiveCount));
  const rows = [];
  let left = remainingMinor;
  for (let index = 0; index < effectiveCount && left > 0; index += 1) {
    const amount = index === effectiveCount - 1 ? left : Math.min(nominal, left);
    if (amount <= 0) break;
    rows.push({ date: dates[index], amountMinor: amount });
    left -= amount;
  }
  return rows;
}

export function createPlan({
  name,
  provider = '',
  currency = 'USD',
  remainingMinor,
  count,
  installmentMinor = null,
  firstDate,
  frequency = 'monthly',
  source = PLAN_SOURCE.manual,
  id,
  createdAt,
  schedule,
}) {
  const cleanName = String(name || '').trim();
  if (!cleanName) throw new PlanError('name');
  const rows = Array.isArray(schedule)
    ? schedule.map((row) => ({
        id: row.id || newId(),
        date: row.date,
        amountMinor: Math.round(row.amountMinor),
        paidAmountMinor: Math.max(0, Math.min(Math.round(row.paidAmountMinor || 0), Math.round(row.amountMinor))),
        paidDate: row.paidDate || null,
        payments: Array.isArray(row.payments)
          ? row.payments
              .filter((payment) => isValidISODate(payment.date) && Number.isSafeInteger(Math.round(payment.amountMinor)) && payment.amountMinor > 0)
              .map((payment) => ({ date: payment.date, amountMinor: Math.round(payment.amountMinor) }))
          : [],
        edited: Boolean(row.edited),
      }))
    : buildPlanSchedule({ remainingMinor, count, installmentMinor, firstDate, frequency }).map((row) => ({
        id: newId(),
        date: row.date,
        amountMinor: row.amountMinor,
        paidAmountMinor: 0,
        paidDate: null,
        payments: [],
        edited: false,
      }));
  if (!rows.length) throw new PlanError('schedule');
  return {
    id: id || newId(),
    name: cleanName.slice(0, 80),
    provider: String(provider || '').trim().slice(0, 40),
    currency,
    source,
    createdAt: createdAt || new Date().toISOString(),
    archived: false,
    schedule: rows,
  };
}

export function outstanding(payment) {
  return Math.max(0, Math.round(payment.amountMinor) - Math.max(0, Math.round(payment.paidAmountMinor || 0)));
}

/** paid, partial, overdue, today or due. */
export function paymentStatus(payment, today = todayISO()) {
  const left = outstanding(payment);
  if (left === 0) return { kind: 'paid', remainingMinor: 0, days: daysBetween(today, payment.date), overdue: false };
  const days = daysBetween(today, payment.date);
  if (left < payment.amountMinor) return { kind: 'partial', remainingMinor: left, days, overdue: payment.date < today };
  if (payment.date < today) return { kind: 'overdue', remainingMinor: left, days, overdue: true };
  if (payment.date === today) return { kind: 'today', remainingMinor: left, days, overdue: false };
  return { kind: 'due', remainingMinor: left, days, overdue: false };
}

export function planStats(plan, today = todayISO()) {
  let scheduled = 0;
  let paid = 0;
  let remaining = 0;
  let unpaidCount = 0;
  let next = null;
  for (const payment of plan.schedule || []) {
    const amount = Math.round(payment.amountMinor);
    const paidAmount = Math.min(Math.round(payment.paidAmountMinor || 0), amount);
    scheduled += amount;
    paid += paidAmount;
    remaining += amount - paidAmount;
    if (amount - paidAmount > 0) {
      unpaidCount += 1;
      if (!next || payment.date < next.date) next = payment;
    }
  }
  const nextStatus = next ? paymentStatus(next, today) : null;
  return {
    scheduledMinor: scheduled,
    paidMinor: paid,
    remainingMinor: remaining,
    unpaidCount,
    next,
    nextStatus,
    progress: scheduled > 0 ? paid / scheduled : 0,
    complete: remaining === 0,
  };
}

function activePlans(plans) {
  return (Array.isArray(plans) ? plans : []).filter((plan) => plan && !plan.archived && Array.isArray(plan.schedule));
}

/**
 * Totals by currency. Different currencies are never added together.
 * @returns {{currency: string, thisMonthMinor: number, next30Minor: number,
 *   overdueMinor: number, remainingMinor: number, activePlans: number,
 *   next: {planId: string, paymentId: string, date: string, amountMinor: number,
 *   name: string, provider: string} | null}[]}
 */
export function summariesByCurrency(plans, today = todayISO()) {
  const monthStart = firstOfMonth(today);
  const monthEnd = lastOfMonth(today);
  const horizon = addDays(today, 30);
  const byCurrency = new Map();
  for (const plan of activePlans(plans)) {
    const currency = plan.currency || 'USD';
    if (!byCurrency.has(currency)) {
      byCurrency.set(currency, {
        currency,
        thisMonthMinor: 0,
        next30Minor: 0,
        overdueMinor: 0,
        remainingMinor: 0,
        activePlans: 0,
        next: null,
      });
    }
    const total = byCurrency.get(currency);
    let open = 0;
    for (const payment of plan.schedule) {
      const left = outstanding(payment);
      if (left <= 0) continue;
      open += 1;
      total.remainingMinor += left;
      if (payment.date < today) total.overdueMinor += left;
      if (payment.date >= monthStart && payment.date <= monthEnd) total.thisMonthMinor += left;
      if (payment.date >= today && payment.date <= horizon) total.next30Minor += left;
      if (!total.next || payment.date < total.next.date || (payment.date === total.next.date && plan.name.localeCompare(total.next.name) < 0)) {
        total.next = {
          planId: plan.id,
          paymentId: payment.id,
          date: payment.date,
          amountMinor: left,
          name: plan.name,
          provider: plan.provider || '',
          currency,
        };
      }
    }
    if (open > 0) total.activePlans += 1;
  }
  return [...byCurrency.values()].filter((row) => row.activePlans > 0).sort((a, b) => a.currency.localeCompare(b.currency));
}

/** A single currency total, or an empty one. */
export function summaryForCurrency(plans, currency, today = todayISO()) {
  return summariesByCurrency(plans, today).find((row) => row.currency === currency) || {
    currency,
    thisMonthMinor: 0,
    next30Minor: 0,
    overdueMinor: 0,
    remainingMinor: 0,
    activePlans: 0,
    next: null,
  };
}

/** Unpaid payments for a calendar month and one currency. */
export function calendarTotals(plans, key, currency, today = todayISO()) {
  const start = monthStart(key);
  const end = lastOfMonth(start);
  const days = new Map();
  for (const plan of activePlans(plans)) {
    if ((plan.currency || 'USD') !== currency) continue;
    for (const payment of plan.schedule) {
      const left = outstanding(payment);
      if (left <= 0 || payment.date < start || payment.date > end) continue;
      const day = days.get(payment.date) || { date: payment.date, totalMinor: 0, count: 0, overdue: false };
      day.totalMinor += left;
      day.count += 1;
      if (payment.date < today) day.overdue = true;
      days.set(payment.date, day);
    }
  }
  return days;
}

/** Payments on one date (for the day sheet), sorted by plan name. */
export function paymentsOnDate(plans, date, currency) {
  const rows = [];
  for (const plan of activePlans(plans)) {
    if (currency && (plan.currency || 'USD') !== currency) continue;
    for (const payment of plan.schedule) {
      if (payment.date !== date || outstanding(payment) <= 0) continue;
      rows.push({ plan, payment, remainingMinor: outstanding(payment) });
    }
  }
  return rows.sort((a, b) => a.plan.name.localeCompare(b.plan.name));
}

/** Upcoming unpaid payments, earliest first. */
export function upcomingPayments(plans, today = todayISO(), limit = 8, currency = null) {
  const rows = [];
  for (const plan of activePlans(plans)) {
    if (currency && (plan.currency || 'USD') !== currency) continue;
    for (const payment of plan.schedule) {
      const left = outstanding(payment);
      if (left <= 0) continue;
      rows.push({
        planId: plan.id,
        paymentId: payment.id,
        date: payment.date,
        amountMinor: left,
        name: plan.name,
        provider: plan.provider || '',
        currency: plan.currency || 'USD',
        status: paymentStatus(payment, today),
      });
    }
  }
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.name.localeCompare(b.name)));
  return rows.slice(0, limit);
}

/** Month totals for the next `months` calendar months, one currency. */
export function monthlyCommitments(plans, fromKey, months = 12, currency = 'USD') {
  const rows = [];
  for (let index = 0; index < months; index += 1) {
    const key = addMonthsToKey(fromKey, index);
    const start = `${key}-01`;
    const end = lastOfMonth(start);
    let total = 0;
    let count = 0;
    for (const plan of activePlans(plans)) {
      if ((plan.currency || 'USD') !== currency) continue;
      for (const payment of plan.schedule) {
        const left = outstanding(payment);
        if (left > 0 && payment.date >= start && payment.date <= end) {
          total += left;
          count += 1;
        }
      }
    }
    rows.push({ key, start, totalMinor: total, count });
  }
  return rows;
}

/** Immutable update; amount may not exceed the outstanding part. */
export function markPaymentPaid(plan, paymentId, { dateISO = todayISO(), amountMinor }) {
  if (!isValidISODate(dateISO)) throw new PlanError('date');
  const row = (plan.schedule || []).find((payment) => payment.id === paymentId);
  if (!row) throw new PlanError('payment');
  const left = outstanding(row);
  if (left <= 0) throw new PlanError('alreadyPaid');
  const paid = Math.round(amountMinor);
  if (!Number.isSafeInteger(paid) || paid <= 0) throw new PlanError('amount');
  if (paid > left) throw new PlanError('overpayment');
  return {
    ...plan,
    schedule: plan.schedule.map((payment) =>
      payment.id === paymentId
        ? {
            ...payment,
            paidAmountMinor: Math.min(payment.amountMinor, Math.round(payment.paidAmountMinor || 0) + paid),
            paidDate: dateISO,
            payments: [...(Array.isArray(payment.payments) ? payment.payments : []), { date: dateISO, amountMinor: paid }],
          }
        : payment,
    ),
  };
}

/** Undo every recorded payment on one installment. */
export function undoPayment(plan, paymentId) {
  const row = (plan.schedule || []).find((payment) => payment.id === paymentId);
  if (!row) throw new PlanError('payment');
  return {
    ...plan,
    schedule: plan.schedule.map((payment) =>
      payment.id === paymentId ? { ...payment, paidAmountMinor: 0, paidDate: null, payments: [] } : payment,
    ),
  };
}

/** Edit a future (unpaid) installment. Paid history is never changed. */
export function editPayment(plan, paymentId, { dateISO, amountMinor }) {
  if (!isValidISODate(dateISO)) throw new PlanError('date');
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) throw new PlanError('amount');
  const row = (plan.schedule || []).find((payment) => payment.id === paymentId);
  if (!row) throw new PlanError('payment');
  if (outstanding(row) !== row.amountMinor) throw new PlanError('paidHistory');
  return {
    ...plan,
    schedule: plan.schedule.map((payment) =>
      payment.id === paymentId ? { ...payment, date: dateISO, amountMinor: Math.round(amountMinor), edited: true } : payment,
    ),
  };
}

export function archivePlan(plan) {
  return { ...plan, archived: true };
}

export function restorePlan(plan) {
  return { ...plan, archived: false };
}

/** The first payment date for a new plan. */
export function defaultPlanDate(today = todayISO()) {
  return addMonthsAnchored(today, 1);
}

export { monthKey, monthStart };
