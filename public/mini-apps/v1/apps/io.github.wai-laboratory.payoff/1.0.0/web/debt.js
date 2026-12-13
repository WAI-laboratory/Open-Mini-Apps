/**
 * Revolving-debt payoff simulation.
 *
 * Monthly order (deliberately simple and disclosed in the UI):
 *   1. add one month's interest at APR ÷ 12 to each open debt;
 *   2. pay each debt's minimum, capped at the balance;
 *   3. for snowball/avalanche, keep the original monthly budget
 *      (entered minimums + extra) and put everything left on the target debt;
 *      when a target is cleared, the rest continues in the same month.
 *
 * Snowball targets the smallest balance; avalanche targets the highest APR.
 * Ties break on the other field and then on id, so results are repeatable.
 * Minimum-only pays the required minimums and does not roll a freed minimum
 * into another debt. A one-time extra payment is applied before month 1.
 *
 * Every payment is capped at the actual balance. A projection that cannot
 * reduce the balance is returned with a structured failure instead of a made-up
 * debt-free date. The horizon is 600 months.
 */
import { addMonthsAnchored, dayOfMonth, isValidISODate, todayISO } from './dates.js';
import { sum } from './money.js';

export const MAX_DEBT_MONTHS = 600;
export const MAX_DEBT_APR = 1000;
export const MAX_DEBT_BALANCE = 1e12;
export const STRATEGIES = ['minimum', 'snowball', 'avalanche'];

export class DebtError extends Error {
  constructor(code) {
    super(code);
    this.name = 'DebtError';
    this.code = code;
  }
}

export function validateDebt(debt) {
  const errors = [];
  if (!debt || typeof debt !== 'object') return ['invalid'];
  if (!String(debt.name || '').trim()) errors.push('name');
  if (!Number.isSafeInteger(debt.balanceMinor) || debt.balanceMinor < 0 || debt.balanceMinor > MAX_DEBT_BALANCE) errors.push('balance');
  if (!Number.isFinite(debt.aprPct) || debt.aprPct < 0 || debt.aprPct > MAX_DEBT_APR) errors.push('apr');
  if (!Number.isSafeInteger(debt.minPaymentMinor) || debt.minPaymentMinor < 0 || debt.minPaymentMinor > MAX_DEBT_BALANCE) errors.push('minimum');
  if (!debt.currency || typeof debt.currency !== 'string') errors.push('currency');
  return [...new Set(errors)];
}

export function monthlyInterest(balanceMinor, aprPct) {
  return Math.round((Number(balanceMinor) * Number(aprPct || 0)) / 1200);
}

export function priorityOrder(debts, strategy) {
  const rows = [...debts];
  rows.sort((a, b) => {
    if (strategy === 'avalanche') {
      return b.aprPct - a.aprPct || a.balanceMinor - b.balanceMinor || a.id.localeCompare(b.id);
    }
    return a.balanceMinor - b.balanceMinor || b.aprPct - a.aprPct || a.id.localeCompare(b.id);
  });
  return rows;
}

function cloneDebts(debts) {
  return debts.map((debt) => ({
    id: debt.id,
    name: debt.name,
    currency: debt.currency,
    aprPct: Number(debt.aprPct) || 0,
    minPaymentMinor: Math.round(debt.minPaymentMinor) || 0,
    initialBalanceMinor: Math.round(debt.balanceMinor),
    balanceMinor: Math.round(debt.balanceMinor),
    interestPaidMinor: 0,
    paidMinor: 0,
    payoffDate: null,
    payoffMonth: null,
    growing: false,
  }));
}

function allPaid(rows) {
  return rows.every((debt) => debt.balanceMinor <= 0);
}

/**
 * @param {{debts: {id:string,name:string,balanceMinor:number,aprPct:number,
 *   minPaymentMinor:number,currency:string}[], strategy?: string,
 *   extraMonthlyMinor?: number, oneTimeMinor?: number, startDate?: string,
 *   maxMonths?: number}} params
 */
export function simulateDebtPayoff(params) {
  const debts = Array.isArray(params.debts) ? params.debts : [];
  const strategy = params.strategy || 'snowball';
  if (!STRATEGIES.includes(strategy)) throw new DebtError('strategy');
  if (!debts.length) return emptyResult(strategy);
  const currencies = new Set(debts.map((debt) => debt.currency || 'USD'));
  if (currencies.size > 1) throw new DebtError('mixedCurrency');
  const currency = debts[0].currency || 'USD';
  const startDate = isValidISODate(params.startDate) ? params.startDate : todayISO();
  const extra = Math.max(0, Math.round(params.extraMonthlyMinor || 0));
  const oneTime = Math.max(0, Math.round(params.oneTimeMinor || 0));
  const maxMonths = Math.min(MAX_DEBT_MONTHS, Math.max(1, Math.round(params.maxMonths || MAX_DEBT_MONTHS)));
  for (const debt of debts) {
    const errors = validateDebt(debt);
    if (errors.length) throw new DebtError(errors[0]);
  }

  const rows = cloneDebts(debts);
  const initialPrincipal = sum(rows.map((debt) => debt.balanceMinor));
  const enteredMinimum = sum(rows.filter((debt) => debt.balanceMinor > 0).map((debt) => debt.minPaymentMinor));
  const budget = strategy === 'minimum' ? null : enteredMinimum + extra;
  let totalInterest = 0;
  let totalPaid = 0;
  let oneTimeUsed = 0;
  const order = [];

  const completeDebt = (debt, date, month) => {
    if (debt.balanceMinor > 0 || debt.payoffDate) return;
    debt.balanceMinor = 0;
    debt.payoffDate = date;
    debt.payoffMonth = month;
    order.push({ debtId: debt.id, name: debt.name, date, month, interestPaidMinor: debt.interestPaidMinor });
  };

  // One-time payment: target order before any interest. It is part of the
  // accelerated plan; the minimum-only comparison is run without it.
  if (oneTime > 0) {
    let left = oneTime;
    for (const target of priorityOrder(rows.filter((debt) => debt.balanceMinor > 0), strategy === 'minimum' ? 'snowball' : strategy)) {
      if (left <= 0) break;
      const pay = Math.min(left, target.balanceMinor);
      target.balanceMinor -= pay;
      target.paidMinor += pay;
      totalPaid += pay;
      oneTimeUsed += pay;
      left -= pay;
      if (target.balanceMinor === 0) completeDebt(target, startDate, 0);
    }
  }

  const projection = [{
    month: 0,
    date: startDate,
    openingBalanceMinor: initialPrincipal,
    totalBalanceMinor: sum(rows.map((debt) => debt.balanceMinor)),
    interestMinor: 0,
    paymentMinor: oneTimeUsed,
    balances: Object.fromEntries(rows.map((debt) => [debt.id, debt.balanceMinor])),
  }];

  if (allPaid(rows)) {
    return finish('ok', { rows, order, projection, initialPrincipal, totalInterest: 0, totalPaid, budget, enteredMinimum, extra, oneTimeUsed, currency, strategy, startDate, months: 0 });
  }
  if (strategy === 'minimum' && enteredMinimum === 0) {
    return finish('insufficient', { rows, order, projection, initialPrincipal, totalInterest, totalPaid, budget, enteredMinimum, extra, oneTimeUsed, currency, strategy, startDate, months: null });
  }
  if (strategy !== 'minimum' && budget <= 0) {
    return finish('insufficient', { rows, order, projection, initialPrincipal, totalInterest, totalPaid, budget, enteredMinimum, extra, oneTimeUsed, currency, strategy, startDate, months: null });
  }

  let months = 0;
  while (!allPaid(rows) && months < maxMonths) {
    const date = addMonthsAnchored(startDate, months + 1, dayOfMonth(startDate));
    const openingTotal = sum(rows.map((debt) => debt.balanceMinor));
    let monthInterest = 0;
    for (const debt of rows) {
      if (debt.balanceMinor <= 0) continue;
      const interest = monthlyInterest(debt.balanceMinor, debt.aprPct);
      debt.balanceMinor += interest;
      debt.interestPaidMinor += interest;
      monthInterest += interest;
      totalInterest += interest;
    }

    let paidThisMonth = 0;
    // Required minimums on every open debt, in a stable order.
    for (const debt of [...rows].sort((a, b) => a.id.localeCompare(b.id))) {
      if (debt.balanceMinor <= 0) continue;
      const due = Math.min(debt.minPaymentMinor, debt.balanceMinor);
      if (due <= 0) continue;
      debt.balanceMinor -= due;
      debt.paidMinor += due;
      paidThisMonth += due;
      totalPaid += due;
    }

    if (strategy !== 'minimum') {
      let left = Math.max(0, budget - paidThisMonth);
      const targets = priorityOrder(rows.filter((debt) => debt.balanceMinor > 0), strategy);
      for (const target of targets) {
        if (left <= 0) break;
        const pay = Math.min(left, target.balanceMinor);
        target.balanceMinor -= pay;
        target.paidMinor += pay;
        left -= pay;
        paidThisMonth += pay;
        totalPaid += pay;
      }
    }

    for (const debt of priorityOrder(rows.filter((row) => row.balanceMinor === 0), strategy === 'minimum' ? 'snowball' : strategy)) {
      completeDebt(debt, date, months + 1);
    }
    const closingTotal = sum(rows.map((debt) => debt.balanceMinor));
    for (const debt of rows) {
      if (debt.balanceMinor > 0 && debt.balanceMinor > (projection[projection.length - 1].balances[debt.id] ?? debt.balanceMinor)) {
        debt.growing = true;
      }
    }
    projection.push({
      month: months + 1,
      date,
      openingBalanceMinor: openingTotal,
      totalBalanceMinor: closingTotal,
      interestMinor: monthInterest,
      paymentMinor: paidThisMonth,
      balances: Object.fromEntries(rows.map((debt) => [debt.id, debt.balanceMinor])),
    });
    months += 1;

    if (allPaid(rows)) break;
    const completedThisMonth = order.some((item) => item.month === months);
    if (closingTotal >= openingTotal && !completedThisMonth) {
      // No principal progress at all: the payment budget does not cover the
      // interest, so a later month cannot recover. Report it immediately.
      return finish('negative_amortization', { rows, order, projection, initialPrincipal, totalInterest, totalPaid, budget, enteredMinimum, extra, oneTimeUsed, currency, strategy, startDate, months: null });
    }
  }

  if (!allPaid(rows)) {
    return finish('horizon', { rows, order, projection, initialPrincipal, totalInterest, totalPaid, budget, enteredMinimum, extra, oneTimeUsed, currency, strategy, startDate, months: null });
  }
  return finish('ok', { rows, order, projection, initialPrincipal, totalInterest, totalPaid, budget, enteredMinimum, extra, oneTimeUsed, currency, strategy, startDate, months });
}

function emptyResult(strategy) {
  return {
    status: 'empty',
    strategy,
    currency: null,
    months: null,
    debtFreeDate: null,
    totalInterestMinor: 0,
    totalPaidMinor: 0,
    initialPrincipalMinor: 0,
    budgetMinor: 0,
    enteredMinimumMinor: 0,
    extraMonthlyMinor: 0,
    oneTimeUsedMinor: 0,
    projection: [],
    order: [],
    debts: [],
    warnings: { negativeAmortizationDebts: [], horizonMonths: MAX_DEBT_MONTHS },
  };
}

function finish(status, data) {
  const debtFreeDate = status === 'ok' ? (data.order.length ? data.order[data.order.length - 1].date : data.startDate) : null;
  return {
    status,
    strategy: data.strategy,
    currency: data.currency,
    months: data.months,
    debtFreeDate,
    totalInterestMinor: data.totalInterest,
    totalPaidMinor: data.totalPaid,
    initialPrincipalMinor: data.initialPrincipal,
    budgetMinor: data.budget,
    enteredMinimumMinor: data.enteredMinimum,
    extraMonthlyMinor: data.extra,
    oneTimeUsedMinor: data.oneTimeUsed,
    projection: data.projection,
    order: data.order,
    debts: data.rows.map((debt) => ({
      id: debt.id,
      name: debt.name,
      initialBalanceMinor: debt.initialBalanceMinor,
      finalBalanceMinor: debt.balanceMinor,
      interestPaidMinor: debt.interestPaidMinor,
      paidMinor: debt.paidMinor,
      payoffDate: debt.payoffDate,
      payoffMonth: debt.payoffMonth,
      growing: debt.growing,
    })),
    warnings: {
      negativeAmortizationDebts: data.rows.filter((debt) => debt.growing && debt.balanceMinor > 0).map((debt) => debt.name),
      horizonMonths: MAX_DEBT_MONTHS,
    },
  };
}

/**
 * Runs the minimum-only baseline plus both accelerated strategies under the
 * same extra payment. The baseline deliberately ignores the extra monthly and
 * one-time payment, so the comparison is against true minimums.
 */
export function compareDebtStrategies(params) {
  const common = {
    debts: params.debts,
    startDate: params.startDate,
    maxMonths: params.maxMonths,
  };
  return {
    minimum: simulateDebtPayoff({ ...common, strategy: 'minimum', extraMonthlyMinor: 0, oneTimeMinor: 0 }),
    snowball: simulateDebtPayoff({ ...common, strategy: 'snowball', extraMonthlyMinor: params.extraMonthlyMinor || 0, oneTimeMinor: params.oneTimeMinor || 0 }),
    avalanche: simulateDebtPayoff({ ...common, strategy: 'avalanche', extraMonthlyMinor: params.extraMonthlyMinor || 0, oneTimeMinor: params.oneTimeMinor || 0 }),
  };
}
