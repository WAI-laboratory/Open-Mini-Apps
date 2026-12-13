/**
 * Estimated effective annual rate from dated cash flows (XIRR style).
 *
 * Borrower perspective: the benefit received at purchase is positive; every
 * repayment is negative. For a financing with no interest and no fees the
 * flows cancel and the rate is exactly 0.
 *
 *   NPV(r) = Σ amount[i] / (1 + r) ^ (days[i] / 365)
 *
 * The function is monotonic for the single-sign-change flows this app builds,
 * so a guarded bisection is enough. It is bounded to [0, 1e6] in rate space,
 * uses at most 200 iterations and stops at a rate tolerance of 1e-9 (or an NPV
 * residual of 1e-9 × the largest cash flow). A rate is never invented: when
 * annualization is meaningless the result is `{ status: 'undefined', reason }`.
 */
import { daysBetween } from './dates.js';

export const XIRR_TOLERANCE = 1e-9;
export const XIRR_MAX_ITERATIONS = 200;
export const XIRR_MAX_RATE = 1e6;

/**
 * @param {{date: string, amountMinor: number}[]} flows
 * @param {{tolerance?: number, maxIterations?: number}} [options]
 */
export function xirr(flows, options = {}) {
  const tolerance = options.tolerance ?? XIRR_TOLERANCE;
  const maxIterations = options.maxIterations ?? XIRR_MAX_ITERATIONS;
  const clean = (Array.isArray(flows) ? flows : [])
    .filter((flow) => flow && Number.isFinite(flow.amountMinor) && /^\d{4}-\d{2}-\d{2}$/.test(String(flow.date || '')))
    .map((flow) => ({ date: flow.date, amountMinor: Number(flow.amountMinor) }))
    .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  if (clean.length === 0) return { status: 'undefined', reason: 'noFlows' };
  if (clean.length === 1) return { status: 'undefined', reason: 'noSignChange' };
  const hasPositive = clean.some((flow) => flow.amountMinor > 0);
  const hasNegative = clean.some((flow) => flow.amountMinor < 0);
  if (!hasPositive || !hasNegative) return { status: 'undefined', reason: 'noSignChange' };

  const start = clean[0].date;
  const end = clean[clean.length - 1].date;
  const durationDays = daysBetween(start, end);
  if (!(durationDays > 0)) return { status: 'undefined', reason: 'zeroDuration' };

  const scale = Math.max(...clean.map((flow) => Math.abs(flow.amountMinor)));
  const dated = clean.map((flow) => ({ days: daysBetween(start, flow.date), amount: flow.amountMinor }));
  const npv = (rate) => {
    if (rate <= -1) return NaN;
    let value = 0;
    for (const flow of dated) {
      const exponent = flow.days / 365;
      const discount = Math.pow(1 + rate, exponent);
      value += flow.amount / discount;
    }
    return value;
  };

  const atZero = npv(0);
  if (!Number.isFinite(atZero)) return { status: 'undefined', reason: 'noSolution' };
  if (Math.abs(atZero) <= tolerance * scale) {
    return { status: 'ok', rate: 0, iterations: 0, residual: atZero, durationDays };
  }
  // A net benefit (repayments cost less than the cash price) has no positive
  // financing rate. Report it rather than pretending it is 0%.
  if (atZero > 0) return { status: 'undefined', reason: 'netBenefit' };

  let low = 0;
  let high = 0.1;
  let highValue = npv(high);
  while (highValue < 0 && high < XIRR_MAX_RATE) {
    high = Math.min(XIRR_MAX_RATE, high * 2 + 0.1);
    highValue = npv(high);
    if (!Number.isFinite(highValue)) return { status: 'undefined', reason: 'noSolution' };
  }
  if (!(highValue >= 0)) return { status: 'undefined', reason: 'noSolution' };

  let iterations = 0;
  let mid = high;
  let midValue = highValue;
  while (iterations < maxIterations) {
    iterations += 1;
    mid = (low + high) / 2;
    midValue = npv(mid);
    if (!Number.isFinite(midValue)) return { status: 'undefined', reason: 'noSolution' };
    if (Math.abs(midValue) <= tolerance * scale || high - low <= tolerance) break;
    if (midValue < 0) {
      low = mid;
    } else {
      high = mid;
      highValue = midValue;
    }
  }
  // Guard against a solver that stopped on a plateau.
  if (!(midValue >= -tolerance * scale && midValue <= tolerance * scale) && high - low > tolerance) {
    // A wider residual is still acceptable if the bracket is tiny; otherwise
    // report no solution rather than a number that does not solve the equation.
    if (high - low > Math.max(tolerance, 1e-7)) return { status: 'undefined', reason: 'noSolution' };
  }
  if (!Number.isFinite(mid) || mid < 0) return { status: 'undefined', reason: 'noSolution' };
  return { status: 'ok', rate: mid, iterations, residual: midValue, durationDays };
}
