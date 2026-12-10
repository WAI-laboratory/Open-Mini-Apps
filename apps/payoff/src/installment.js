/**
 * Installment cost engine.
 *
 * Every mode is documented here because the number on screen is only useful
 * if the assumption behind it is visible:
 *
 * - none: equal scheduled principal, no interest. The final payment absorbs
 *   any minor-unit remainder.
 * - amortized: declining balance. The periodic rate is APR/100 × (7/365) for
 *   weekly, × (14/365) for every two weeks, and APR/100 ÷ 12 for monthly. The
 *   equal payment comes from A = P·i / (1 − (1+i)^−n), rounded once to the
 *   currency's minor unit. The last payment reconciles.
 * - flat: a flat financing charge on the financed principal:
 *   P × APR/100 × n × periodYears, where periodYears is 7/365, 14/365 or 1/12.
 *   It is spread evenly over the scheduled payments (final line absorbs the
 *   remainder); principal is spread the same way.
 *
 * Fees:
 * - upfront fee and percentage fee are paid today, alongside the down payment;
 * - the financed fee is added to the amount financed;
 * - the recurring fee is added to every scheduled payment, not amortized.
 * - the percentage fee is charged on the adjusted purchase price.
 *
 * If a quoted installment is supplied, it is the total payment the borrower
 * expects (including the recurring fee). Interest follows the selected mode;
 * the final payment reconciles to the remaining balance. A quote too small to
 * cover a period's interest and fee is rejected instead of producing negative
 * amortization.
 *
 * A manual schedule is authoritative: each amount is the total payment on that
 * date. Interest is charged on the opening balance for the actual days since
 * the previous payment (purchase date for the first), at APR/100 × days/365.
 * If the schedule ends with a balance, the result says so; no completion date
 * is invented.
 */
import { addDays, addMonthsAnchored, dayOfMonth, daysBetween, isValidISODate } from './dates.js';
import { currencyDigits, percentOf, splitEven, sum } from './money.js';
import { xirr } from './xirr.js';

export const FREQUENCIES = ['weekly', 'biweekly', 'monthly'];
export const INTEREST_MODES = ['none', 'amortized', 'flat'];
export const MAX_INSTALLMENTS = 120;
export const MAX_RATE_PCT = 1000;
export const MAX_AMOUNT_MINOR = 1e12;

export class InstallmentError extends Error {
  constructor(code, detail) {
    super(code);
    this.name = 'InstallmentError';
    this.code = code;
    this.detail = detail;
  }
}

export function periodYears(frequency) {
  if (frequency === 'weekly') return 7 / 365;
  if (frequency === 'biweekly') return 14 / 365;
  return 1 / 12;
}

export function periodicRate(annualRatePct, frequency) {
  return (Number(annualRatePct) / 100) * periodYears(frequency);
}

/** Dates for a schedule. Monthly schedules keep the first date's day anchor. */
export function paymentDates(firstDate, count, frequency) {
  if (!isValidISODate(firstDate) || !Number.isInteger(count) || count < 1) return [];
  if (!FREQUENCIES.includes(frequency)) return [];
  if (frequency === 'monthly') {
    const anchor = dayOfMonth(firstDate);
    return Array.from({ length: count }, (_, index) => addMonthsAnchored(firstDate, index, anchor));
  }
  const step = frequency === 'weekly' ? 7 : 14;
  return Array.from({ length: count }, (_, index) => addDays(firstDate, step * index));
}

/** Equal amortizing payment, in minor units, before the recurring fee. */
export function amortizedPayment(principalMinor, annualRatePct, frequency, count) {
  if (principalMinor <= 0 || count <= 0) return 0;
  const rate = periodicRate(annualRatePct, frequency);
  if (rate === 0) return Math.round(principalMinor / count);
  const factor = Math.pow(1 + rate, -count);
  const denominator = 1 - factor;
  if (!(denominator > 0)) return Math.round(principalMinor / count);
  const value = (principalMinor * rate) / denominator;
  return Number.isFinite(value) ? Math.round(value) : principalMinor;
}

function amount(value) {
  return Number.isFinite(value) && value >= 0 && value <= MAX_AMOUNT_MINOR ? Math.round(value) : NaN;
}

function percent(value) {
  return Number.isFinite(value) && value >= 0 && value <= MAX_RATE_PCT;
}

/**
 * @returns {string[]} field codes; empty means the scenario can be calculated.
 */
export function validateScenario(input) {
  const errors = [];
  if (!input || typeof input !== 'object') return ['invalid'];
  if (!Number.isSafeInteger(input.priceMinor) || input.priceMinor <= 0 || input.priceMinor > MAX_AMOUNT_MINOR) errors.push('price');
  if (!isValidISODate(input.purchaseDate)) errors.push('purchaseDate');
  if (!FREQUENCIES.includes(input.frequency)) errors.push('frequency');
  if (!INTEREST_MODES.includes(input.interestMode)) errors.push('interestMode');
  if (!percent(input.annualRatePct)) errors.push('annualRate');
  if (!Number.isSafeInteger(input.priceAdjustmentMinor ?? 0)) errors.push('adjustment');
  if (!Number.isSafeInteger(input.downPaymentMinor ?? 0) || (input.downPaymentMinor ?? 0) < 0) errors.push('downPayment');
  if (!Number.isSafeInteger(input.upfrontFeeMinor ?? 0) || (input.upfrontFeeMinor ?? 0) < 0) errors.push('upfrontFee');
  if (!Number.isSafeInteger(input.financedFeeMinor ?? 0) || (input.financedFeeMinor ?? 0) < 0) errors.push('financedFee');
  if (!Number.isSafeInteger(input.recurringFeeMinor ?? 0) || (input.recurringFeeMinor ?? 0) < 0) errors.push('recurringFee');
  if (!percent(input.percentFeePct ?? 0) || (input.percentFeePct ?? 0) > 100) errors.push('percentFee');

  const adjusted = (input.priceMinor || 0) + (input.priceAdjustmentMinor || 0);
  if (Number.isFinite(adjusted) && adjusted <= 0) errors.push('adjustment');
  if (Number.isFinite(adjusted) && (input.downPaymentMinor ?? 0) > adjusted) errors.push('downPayment');

  if (Array.isArray(input.manualSchedule)) {
    if (input.manualSchedule.length < 1 || input.manualSchedule.length > MAX_INSTALLMENTS) errors.push('schedule');
    let previous = input.purchaseDate;
    for (const row of input.manualSchedule) {
      if (!isValidISODate(row.date) || !Number.isSafeInteger(row.amountMinor) || row.amountMinor <= 0) {
        errors.push('schedule');
        break;
      }
      if (isValidISODate(previous) && row.date < previous) {
        errors.push('scheduleOrder');
        break;
      }
      previous = row.date;
    }
  } else {
    if (!Number.isInteger(input.count) || input.count < 1 || input.count > MAX_INSTALLMENTS) errors.push('count');
    if (!isValidISODate(input.firstPaymentDate)) errors.push('firstPaymentDate');
    else if (isValidISODate(input.purchaseDate) && input.firstPaymentDate < input.purchaseDate) errors.push('firstPaymentDate');
    if (input.quotedInstallmentMinor !== null && input.quotedInstallmentMinor !== undefined) {
      if (!Number.isSafeInteger(input.quotedInstallmentMinor) || input.quotedInstallmentMinor <= 0 || input.quotedInstallmentMinor > MAX_AMOUNT_MINOR) errors.push('quoted');
    }
  }
  return [...new Set(errors)];
}

function assertValid(input) {
  const errors = validateScenario(input);
  if (errors.length) throw new InstallmentError(errors[0], errors);
}

/**
 * Builds the full result. Throws InstallmentError with a field code for invalid
 * input or a schedule that cannot amortize.
 */
export function buildScenario(input) {
  assertValid(input);
  const currency = input.currency || 'USD';
  const digits = currencyDigits(currency);
  const price = Math.round(input.priceMinor);
  const adjustment = Math.round(input.priceAdjustmentMinor || 0);
  const adjustedPrice = price + adjustment;
  const down = Math.round(input.downPaymentMinor || 0);
  const upfrontFee = Math.round(input.upfrontFeeMinor || 0);
  const percentFee = percentOf(adjustedPrice, input.percentFeePct || 0);
  const financedFee = Math.round(input.financedFeeMinor || 0);
  const recurringFee = Math.round(input.recurringFeeMinor || 0);
  const financedPrincipal = adjustedPrice - down + financedFee;

  const rowsInput = Array.isArray(input.manualSchedule) && input.manualSchedule.length
    ? input.manualSchedule.map((row) => ({ date: row.date, amountMinor: Math.round(row.amountMinor) }))
    : null;
  const dates = rowsInput ? rowsInput.map((row) => row.date) : paymentDates(input.firstPaymentDate, input.count, input.frequency);
  const count = dates.length;
  const quoted = rowsInput ? null : input.quotedInstallmentMinor ?? null;
  const mode = input.interestMode;

  const flatTotal = mode === 'flat' && financedPrincipal > 0
    ? Math.round(financedPrincipal * (input.annualRatePct / 100) * count * periodYears(input.frequency))
    : 0;
  const flatInterestRows = splitEven(flatTotal, count);
  const principalRows = (mode === 'none' || mode === 'flat') && !quoted
    ? splitEven(financedPrincipal, count)
    : null;
  const basePayment = mode === 'amortized'
    ? amortizedPayment(financedPrincipal, input.annualRatePct, input.frequency, count)
    : 0;

  let balance = financedPrincipal;
  let previousDate = input.purchaseDate;
  let totalInterest = 0;
  let totalFees = 0;
  const rows = [];

  if (financedPrincipal > 0) {
    for (let index = 0; index < count; index += 1) {
      if (balance <= 0) break;
      const opening = balance;
      const date = dates[index];
      let interest = 0;
      if (rowsInput) {
        const days = daysBetween(previousDate, date);
        interest = Math.round((opening * (input.annualRatePct / 100) * days) / 365);
      } else if (mode === 'amortized') {
        interest = Math.round(opening * periodicRate(input.annualRatePct, input.frequency));
      } else if (mode === 'flat') {
        interest = flatInterestRows[index] || 0;
      }
      const fee = recurringFee;
      const payoff = opening + interest + fee;
      let desired;
      if (rowsInput) desired = rowsInput[index].amountMinor;
      else if (quoted !== null) desired = quoted;
      else if (mode === 'amortized') desired = basePayment + fee;
      else desired = principalRows[index] + interest + fee;
      // A generated schedule's final line retires the balance. A manual
      // schedule is authoritative: its last amount is used as entered, and a
      // remaining balance is reported instead of inventing a larger payment.
      const generatedFinal = !rowsInput && index === count - 1;
      const payment = generatedFinal ? payoff : Math.min(desired, payoff);
      const principal = generatedFinal ? opening : payment - interest - fee;
      if (principal < 0) throw new InstallmentError('paymentTooLow', { index });
      balance = opening - principal;
      if (balance < 0) throw new InstallmentError('negativeBalance', { index });
      totalInterest += interest;
      totalFees += fee;
      rows.push({
        date,
        principalMinor: principal,
        interestMinor: interest,
        feeMinor: fee,
        paymentMinor: payment,
        balanceMinor: balance,
        estimated: true,
      });
      previousDate = date;
      if (balance === 0) break;
    }
  }

  const shortfallMinor = Math.max(0, balance);
  const complete = shortfallMinor === 0;
  const totalPayments = sum(rows.map((row) => row.paymentMinor));
  // A scheduled payment due on the purchase date is part of "due today".
  const todayPayments = sum(rows.filter((row) => row.date === input.purchaseDate).map((row) => row.paymentMinor));
  const amountDueToday = down + upfrontFee + percentFee + todayPayments;
  const totalRepayment = down + upfrontFee + percentFee + totalPayments;
  const allFees = upfrontFee + percentFee + financedFee + totalFees;
  const extraCost = complete ? totalRepayment - price : null;
  const regularPayments = rows.map((row) => row.paymentMinor);
  const minPayment = regularPayments.length ? Math.min(...regularPayments) : null;
  const maxPayment = regularPayments.length ? Math.max(...regularPayments) : null;
  const regularMinor = minPayment !== null && minPayment === maxPayment ? minPayment : null;

  const cashFlows = [];
  const netBenefit = adjustedPrice - down - upfrontFee - percentFee;
  if (complete && netBenefit > 0) {
    cashFlows.push({ date: input.purchaseDate, amountMinor: netBenefit });
    for (const row of rows) cashFlows.push({ date: row.date, amountMinor: -row.paymentMinor });
  }
  const rate = !complete
    ? { status: 'undefined', reason: 'incomplete' }
    : cashFlows.length >= 2
      ? xirr(cashFlows)
      : { status: 'undefined', reason: netBenefit <= 0 ? 'noProceeds' : 'noFlows' };

  return {
    ok: true,
    currency,
    digits,
    mode,
    frequency: input.frequency,
    purchaseDate: input.purchaseDate,
    firstPaymentDate: dates[0] || null,
    finalPaymentDate: rows.length ? rows[rows.length - 1].date : null,
    count,
    scheduledCount: rows.length,
    priceMinor: price,
    adjustmentMinor: adjustment,
    adjustedPriceMinor: adjustedPrice,
    downPaymentMinor: down,
    upfrontFeeMinor: upfrontFee,
    percentFeeMinor: percentFee,
    financedFeeMinor: financedFee,
    recurringFeeMinor: recurringFee,
    amountDueTodayMinor: amountDueToday,
    financedPrincipalMinor: financedPrincipal,
    totalInterestMinor: totalInterest,
    totalFeesMinor: allFees,
    totalRecurringFeesMinor: totalFees,
    totalPaymentsMinor: totalPayments,
    totalRepaymentMinor: totalRepayment,
    extraCostMinor: extraCost,
    extraCostPct: extraCost === null || price <= 0 ? null : extraCost / price,
    regularMinor,
    regularMinMinor: minPayment,
    regularMaxMinor: maxPayment,
    schedule: rows,
    totalPrincipalMinor: sum(rows.map((row) => row.principalMinor)),
    shortfallMinor,
    complete,
    principalReconciles: sum(rows.map((row) => row.principalMinor)) + shortfallMinor === financedPrincipal,
    statedAprPct: input.annualRatePct,
    effectiveRate: rate,
    quotedInstallmentMinor: quoted,
    manual: Boolean(rowsInput),
    netBenefitMinor: netBenefit,
  };
}

/**
 * The structure a preset applies. It never carries a lender's rate or fee:
 * those fields are left exactly as the person entered them. Pay-in-3/4 place
 * the first share at checkout as the down payment and schedule the rest.
 */
export function presetStructure(preset, priceMinor, purchaseDate) {
  if (!Number.isFinite(priceMinor) || priceMinor <= 0 || !isValidISODate(purchaseDate)) return null;
  if (preset === 'pay3') {
    return { frequency: 'biweekly', count: 2, downPaymentMinor: Math.round(priceMinor / 3), firstPaymentDate: addDays(purchaseDate, 14) };
  }
  if (preset === 'pay4') {
    return { frequency: 'biweekly', count: 3, downPaymentMinor: Math.round(priceMinor / 4), firstPaymentDate: addDays(purchaseDate, 14) };
  }
  const months = { month3: 3, month6: 6, month12: 12, month24: 24 }[preset];
  if (months) {
    return { frequency: 'monthly', count: months, downPaymentMinor: 0, firstPaymentDate: addMonthsAnchored(purchaseDate, 1) };
  }
  return null;
}
