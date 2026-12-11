/* Payoff: pure calculation rules. No DOM, no persistence. */
import {
  CURRENCIES,
  currencyDigits,
  formatMoney,
  formatRate,
  parseAmount,
  percentOf,
  splitEven,
  toMinor,
} from '../../apps/payoff/src/money.js';
import {
  addDays,
  addMonthsAnchored,
  daysBetween,
  isValidISODate,
  monthGrid,
  monthKey,
  weekStart,
} from '../../apps/payoff/src/dates.js';
import {
  InstallmentError,
  amortizedPayment,
  buildScenario,
  paymentDates,
  presetStructure,
  validateScenario,
} from '../../apps/payoff/src/installment.js';
import { xirr } from '../../apps/payoff/src/xirr.js';
import {
  PlanError,
  archivePlan,
  buildPlanSchedule,
  calendarTotals,
  createPlan,
  editPayment,
  markPaymentPaid,
  monthlyCommitments,
  paymentStatus,
  planStats,
  restorePlan,
  summariesByCurrency,
  undoPayment,
  upcomingPayments,
} from '../../apps/payoff/src/commitments.js';
import {
  DebtError,
  compareDebtStrategies,
  monthlyInterest,
  priorityOrder,
  simulateDebtPayoff,
  validateDebt,
} from '../../apps/payoff/src/debt.js';
import { STRINGS } from '../../apps/payoff/src/strings.js';

const close = (a: number, b: number, digits = 9) => expect(a).toBeCloseTo(b, digits);
const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

const scenario = (overrides: Record<string, unknown> = {}) => ({
  priceMinor: 100000,
  currency: 'USD',
  purchaseDate: '2026-01-01',
  frequency: 'monthly',
  count: 12,
  firstPaymentDate: '2026-02-01',
  interestMode: 'none',
  annualRatePct: 0,
  downPaymentMinor: 0,
  upfrontFeeMinor: 0,
  financedFeeMinor: 0,
  percentFeePct: 0,
  recurringFeeMinor: 0,
  ...overrides,
});

const debt = (id: string, balanceMinor: number, aprPct: number, minPaymentMinor: number) => ({
  id,
  name: id.toUpperCase(),
  balanceMinor,
  aprPct,
  minPaymentMinor,
  currency: 'USD',
});

describe('Payoff money', () => {
  test('minor-unit conventions cover 0, 2 and 3 decimals', () => {
    expect(currencyDigits('USD')).toBe(2);
    expect(currencyDigits('KRW')).toBe(0);
    expect(currencyDigits('JPY')).toBe(0);
    expect(currencyDigits('KWD')).toBe(3);
    expect(currencyDigits('BHD')).toBe(3);
    expect(toMinor(12.34, 2)).toBe(1234);
    expect(toMinor(1234, 0)).toBe(1234);
    expect(toMinor(1.234, 3)).toBe(1234);
    expect(CURRENCIES).toEqual(expect.arrayContaining(['USD', 'KRW', 'EUR', 'GBP', 'JPY', 'CNY', 'SGD', 'AUD', 'CAD', 'HKD', 'MYR', 'THB', 'IDR', 'PHP', 'INR', 'AED', 'SAR']));
  });

  test('amount parsing accepts grouping, decimal commas and a signed adjustment', () => {
    expect(parseAmount('1,234.56', 2)).toBe(123456);
    expect(parseAmount('1.234,56', 2)).toBe(123456);
    expect(parseAmount('1,000,000', 0)).toBe(1000000);
    expect(parseAmount('1.234', 3)).toBe(1234);
    expect(parseAmount('₩12,500', 0)).toBe(12500);
    expect(parseAmount('-25.00', 2)).toBe(-2500);
    expect(parseAmount('', 2)).toBeNaN();
    expect(parseAmount('12x', 2)).toBeNaN();
  });

  test('splitting preserves the total and puts the remainder on the final line', () => {
    expect(splitEven(100000, 12)).toEqual([8333, 8333, 8333, 8333, 8333, 8333, 8333, 8333, 8333, 8333, 8333, 8337]);
    expect(sum(splitEven(100000, 12))).toBe(100000);
    expect(sum(splitEven(12345, 7))).toBe(12345);
    expect(splitEven(0, 3)).toEqual([0, 0, 0]);
  });

  test('rates are percentages and money uses the currency digits', () => {
    expect(percentOf(100000, 2.5)).toBe(2500);
    expect(formatMoney(123456, 'USD', 'en-US')).toBe('$1,234.56');
    expect(formatMoney(1234, 'KRW', 'ko-KR')).toBe('₩1,234');
    expect(formatRate(0.127392, 'en-US')).toBe('12.74%');
    expect(formatRate(100, 'en-US')).toContain('9,999');
  });
});

describe('Payoff date-only arithmetic', () => {
  test('monthly schedules keep the original day and clamp short months', () => {
    expect(paymentDates('2026-01-31', 3, 'monthly')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    expect(paymentDates('2024-01-31', 3, 'monthly')).toEqual(['2024-01-31', '2024-02-29', '2024-03-31']);
    expect(addMonthsAnchored('2026-12-31', 2, 31)).toBe('2027-02-28');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
  });

  test('day differences ignore daylight-saving changes', () => {
    expect(daysBetween('2026-03-07', '2026-03-08')).toBe(1);
    expect(daysBetween('2026-11-01', '2026-11-02')).toBe(1);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-01-01', '2027-01-01')).toBe(365);
    expect(daysBetween('2024-01-01', '2025-01-01')).toBe(366);
  });

  test('month grids include leading and trailing days', () => {
    const grid = monthGrid('2026-02', 'en-US', '2026-02-12');
    expect(grid.cells).toHaveLength(42);
    expect(grid.cells.filter((cell) => cell.inMonth)).toHaveLength(28);
    expect(grid.cells.find((cell) => cell.today)?.date).toBe('2026-02-12');
    expect(monthKey('2026-02-12')).toBe('2026-02');
    expect(isValidISODate('2026-02-29')).toBe(false);
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect([0, 1, 6]).toContain(weekStart('en-US'));
  });
});

describe('Payoff installment engine', () => {
  test('zero-interest equal installments reconcile on the final line', () => {
    const result = buildScenario(scenario());
    expect(result.schedule).toHaveLength(12);
    expect(result.schedule[0].paymentMinor).toBe(8333);
    expect(result.schedule[11].paymentMinor).toBe(8337);
    expect(result.totalPaymentsMinor).toBe(100000);
    expect(result.totalInterestMinor).toBe(0);
    expect(result.amountDueTodayMinor).toBe(0);
    expect(result.totalRepaymentMinor).toBe(100000);
    expect(result.extraCostMinor).toBe(0);
    expect(result.effectiveRate.status).toBe('ok');
    expect(result.effectiveRate.rate).toBe(0);
    expect(result.principalReconciles).toBe(true);
    expect(result.finalPaymentDate).toBe('2027-01-01');
  });

  test('a single installment is due on its own date and reconciles', () => {
    const result = buildScenario(scenario({ count: 1, firstPaymentDate: '2026-01-15' }));
    expect(result.schedule).toHaveLength(1);
    expect(result.schedule[0].paymentMinor).toBe(100000);
    expect(result.totalPaymentsMinor).toBe(100000);
    expect(result.amountDueTodayMinor).toBe(0);
  });

  test('pay in 3 and pay in 4 presets are payment structures only', () => {
    const pay4 = presetStructure('pay4', 40000, '2026-01-01');
    expect(pay4).toEqual({ frequency: 'biweekly', count: 3, downPaymentMinor: 10000, firstPaymentDate: '2026-01-15' });
    const result = buildScenario(scenario({ priceMinor: 40000, ...pay4 }));
    expect(result.amountDueTodayMinor).toBe(10000);
    expect(result.schedule.map((row) => row.paymentMinor)).toEqual([10000, 10000, 10000]);
    expect(result.totalRepaymentMinor).toBe(40000);
    expect(result.effectiveRate.rate).toBe(0);
    const pay3 = presetStructure('pay3', 100000, '2026-01-01');
    expect(pay3?.count).toBe(2);
    expect(pay3?.downPaymentMinor).toBe(33333);
  });

  test('amortization matches an independent standard formula', () => {
    const result = buildScenario(scenario({ interestMode: 'amortized', annualRatePct: 12 }));
    expect(result.schedule.slice(0, 11).map((row) => row.paymentMinor)).toEqual(Array(11).fill(8885));
    expect(result.schedule[11].paymentMinor).toBe(8884);
    expect(result.totalInterestMinor).toBe(6619);
    expect(result.totalPaymentsMinor).toBe(106619);
    expect(result.extraCostMinor).toBe(6619);
    expect(result.effectiveRate.status).toBe('ok');
    close(result.effectiveRate.rate, 0.12739203523086115, 8);
    expect(amortizedPayment(100000, 12, 'monthly', 12)).toBe(8885);
    expect(amortizedPayment(100000, 0, 'monthly', 12)).toBe(8333);
    expect(result.principalReconciles).toBe(true);
  });

  test('flat interest is a separate, disclosed basis', () => {
    const result = buildScenario(scenario({ interestMode: 'flat', annualRatePct: 12 }));
    expect(result.totalInterestMinor).toBe(12000);
    expect(result.totalPaymentsMinor).toBe(112000);
    expect(result.schedule[0].paymentMinor).toBe(9333);
    expect(result.schedule[11].paymentMinor).toBe(9337);
    expect(result.effectiveRate.status).toBe('ok');
    close(result.effectiveRate.rate, 0.23808936658780097, 8);
    // 12% flat is not 12% declining balance.
    expect(result.totalInterestMinor).toBeGreaterThan(
      buildScenario(scenario({ interestMode: 'amortized', annualRatePct: 12 })).totalInterestMinor,
    );
  });

  test('upfront, financed, percentage and recurring fees are counted once', () => {
    const result = buildScenario(
      scenario({
        downPaymentMinor: 10000,
        upfrontFeeMinor: 1000,
        financedFeeMinor: 2000,
        percentFeePct: 2,
        recurringFeeMinor: 100,
        count: 3,
        firstPaymentDate: '2026-02-01',
      }),
    );
    expect(result.amountDueTodayMinor).toBe(13000);
    expect(result.financedPrincipalMinor).toBe(92000);
    expect(result.schedule.map((row) => row.paymentMinor)).toEqual([30766, 30766, 30768]);
    expect(result.totalFeesMinor).toBe(5300);
    expect(result.totalRepaymentMinor).toBe(105300);
    expect(result.extraCostMinor).toBe(5300);
    expect(result.totalPrincipalMinor).toBe(92000);
    expect(result.principalReconciles).toBe(true);
  });

  test('a quoted installment changes the payment and keeps final reconciliation', () => {
    const result = buildScenario(scenario({ count: 3, firstPaymentDate: '2026-02-01', quotedInstallmentMinor: 30000 }));
    expect(result.schedule.map((row) => row.paymentMinor)).toEqual([30000, 30000, 40000]);
    expect(result.totalPaymentsMinor).toBe(100000);
    expect(result.principalReconciles).toBe(true);
    const tooLow = scenario({ interestMode: 'amortized', annualRatePct: 24, count: 3, quotedInstallmentMinor: 100 });
    expect(() => buildScenario(tooLow)).toThrow(InstallmentError);
  });

  test('an irregular first date is used as the monthly anchor', () => {
    const result = buildScenario(scenario({ count: 3, firstPaymentDate: '2026-01-31', purchaseDate: '2026-01-05' }));
    expect(result.schedule.map((row) => row.date)).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
  });

  test('a payment on the purchase date is included in due today', () => {
    const result = buildScenario(scenario({ count: 1, firstPaymentDate: '2026-01-01' }));
    expect(result.amountDueTodayMinor).toBe(100000);
    expect(result.totalRepaymentMinor).toBe(100000);
  });

  test('zero-decimal and three-decimal currencies reconcile in their own units', () => {
    const krw = buildScenario(scenario({ currency: 'KRW', priceMinor: 1000000, count: 3 }));
    expect(krw.digits).toBe(0);
    expect(krw.schedule.map((row) => row.paymentMinor)).toEqual([333333, 333333, 333334]);
    expect(krw.totalPaymentsMinor).toBe(1000000);
    const kwd = buildScenario(scenario({ currency: 'KWD', priceMinor: 1000000, count: 3 }));
    expect(kwd.digits).toBe(3);
    expect(kwd.schedule.map((row) => row.paymentMinor)).toEqual([333333, 333333, 333334]);
    expect(kwd.totalPaymentsMinor).toBe(1000000);
  });

  test('manual schedules use actual dated interest and report shortfalls', () => {
    const complete = buildScenario(
      scenario({
        interestMode: 'flat',
        annualRatePct: 0,
        manualSchedule: [
          { date: '2026-02-01', amountMinor: 30000 },
          { date: '2026-03-01', amountMinor: 40000 },
          { date: '2026-04-01', amountMinor: 40000 },
        ],
      }),
    );
    expect(complete.manual).toBe(true);
    expect(complete.totalPaymentsMinor).toBe(100000);
    expect(complete.complete).toBe(true);
    expect(complete.schedule[2].paymentMinor).toBe(30000); // never overpay the remaining balance
    const short = buildScenario(
      scenario({
        interestMode: 'amortized',
        annualRatePct: 12,
        manualSchedule: [
          { date: '2026-02-01', amountMinor: 20000 },
          { date: '2026-03-01', amountMinor: 20000 },
          { date: '2026-04-01', amountMinor: 20000 },
        ],
      }),
    );
    expect(short.complete).toBe(false);
    expect(short.shortfallMinor).toBeGreaterThan(0);
    expect(short.extraCostMinor).toBeNull();
    expect(short.extraCostPct).toBeNull();
    expect(short.effectiveRate.status).toBe('undefined');
    expect(short.effectiveRate.reason).toBe('incomplete');
    expect(short.principalReconciles).toBe(true);
  });

  test('invalid inputs are rejected with a field code', () => {
    expect(validateScenario(scenario({ priceMinor: 0 }))).toContain('price');
    expect(validateScenario(scenario({ count: 0 }))).toContain('count');
    expect(validateScenario(scenario({ count: 121 }))).toContain('count');
    expect(validateScenario(scenario({ firstPaymentDate: '2025-12-31' }))).toContain('firstPaymentDate');
    expect(validateScenario(scenario({ downPaymentMinor: 100001 }))).toContain('downPayment');
    expect(validateScenario(scenario({ annualRatePct: -1 }))).toContain('annualRate');
    expect(validateScenario(scenario({ percentFeePct: 101 }))).toContain('percentFee');
    expect(validateScenario(scenario({ manualSchedule: [{ date: '2026-02-01', amountMinor: 100 }, { date: '2026-01-01', amountMinor: 100 }] }))).toContain('scheduleOrder');
    expect(() => buildScenario(scenario({ priceMinor: 0 }))).toThrow(InstallmentError);
  });

  test('financing a purchase with no net proceeds has an undefined rate, not 0%', () => {
    const result = buildScenario(scenario({ downPaymentMinor: 100000, count: 1, firstPaymentDate: '2026-01-01' }));
    expect(result.effectiveRate.status).toBe('undefined');
    expect(result.effectiveRate.reason).toBe('noProceeds');
    expect(result.effectiveRate.rate).toBeUndefined();
  });
});

describe('Payoff XIRR annualization', () => {
  const addMonths = (iso: string, n: number) => addMonthsAnchored(iso, n, 1);

  test('a zero-cost plan is exactly 0%', () => {
    const flows = [{ date: '2026-01-01', amountMinor: 100000 }];
    for (let i = 1; i <= 4; i += 1) flows.push({ date: addDays('2026-01-01', i * 7), amountMinor: -25000 });
    const result = xirr(flows);
    expect(result.status).toBe('ok');
    expect(result.rate).toBe(0);
  });

  test('a fee on the same total produces a positive annual rate', () => {
    const flows = [{ date: '2026-01-01', amountMinor: 100000 }];
    for (let i = 1; i <= 4; i += 1) flows.push({ date: addDays('2026-01-01', i * 7), amountMinor: -26000 });
    const result = xirr(flows);
    expect(result.status).toBe('ok');
    close(result.rate, 1.273375426481695, 7);
    expect(result.iterations).toBeGreaterThan(0);
  });

  test('upfront fee timing differs from a financed fee', () => {
    const upfront = [{ date: '2026-01-01', amountMinor: 96000 }];
    const financed = [{ date: '2026-01-01', amountMinor: 100000 }];
    const upfrontRows = splitEven(100000, 12);
    const financedRows = splitEven(104000, 12);
    for (let i = 1; i <= 12; i += 1) {
      upfront.push({ date: addMonths('2026-01-01', i), amountMinor: -upfrontRows[i - 1] });
      financed.push({ date: addMonths('2026-01-01', i), amountMinor: -financedRows[i - 1] });
    }
    const a = xirr(upfront);
    const b = xirr(financed);
    expect(a.status).toBe('ok');
    expect(b.status).toBe('ok');
    expect(a.rate).toBeGreaterThan(b.rate);
    close(a.rate, 0.07908167102349098, 6);
    close(b.rate, 0.07584409550166091, 6);
  });

  test('earlier payments lift the annualized rate for the same total cost', () => {
    const weekly = [{ date: '2026-01-01', amountMinor: 100000 }];
    const monthly = [{ date: '2026-01-01', amountMinor: 100000 }];
    for (let i = 1; i <= 4; i += 1) weekly.push({ date: addDays('2026-01-01', i * 7), amountMinor: -26000 });
    for (let i = 1; i <= 12; i += 1) monthly.push({ date: addMonths('2026-01-01', i), amountMinor: -Math.round((1040 / 12) * 100) });
    const a = xirr(weekly);
    const b = xirr(monthly);
    expect(a.rate).toBeGreaterThan(b.rate);
  });

  test('undefined cases are reported instead of returning a false zero', () => {
    expect(xirr([]).reason).toBe('noFlows');
    expect(xirr([{ date: '2026-01-01', amountMinor: 1000 }]).reason).toBe('noSignChange');
    expect(xirr([{ date: '2026-01-01', amountMinor: 1000 }, { date: '2026-01-01', amountMinor: -1000 }]).reason).toBe('zeroDuration');
    expect(xirr([{ date: '2026-01-01', amountMinor: 1000 }, { date: '2026-06-01', amountMinor: -900 }]).reason).toBe('netBenefit');
    expect(xirr([{ date: '2026-01-01', amountMinor: 1000 }, { date: '2026-06-01', amountMinor: -1100 }], { maxIterations: 1 }).status).toBeDefined();
  });

  test('an extremely high but valid rate stays finite', () => {
    const result = xirr([{ date: '2026-01-01', amountMinor: 100000 }, { date: '2026-01-08', amountMinor: -130000 }]);
    expect(result.status).toBe('ok');
    expect(Number.isFinite(result.rate)).toBe(true);
    expect(result.rate).toBeGreaterThan(10);
  });
});

describe('Payoff tracker', () => {
  const plan = (id: string, name: string, currency: string, rows: [string, number][], paid: Record<string, number> = {}) => ({
    id,
    name,
    provider: 'Klarna',
    currency,
    source: 'manual',
    archived: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    schedule: rows.map(([date, amountMinor], index) => ({
      id: `${id}-${index}`,
      date,
      amountMinor,
      paidAmountMinor: paid[`${id}-${index}`] || 0,
      paidDate: null,
      edited: false,
    })),
  });

  test('dashboard boundaries include this month and exclude overdue from the 30-day sum', () => {
    const plans = [
      plan('a', 'A', 'USD', [['2026-06-10', 5000], ['2026-06-20', 5000], ['2026-07-05', 5000]]),
      plan('b', 'B', 'USD', [['2026-07-20', 10000]]),
    ];
    const [usd] = summariesByCurrency(plans, '2026-06-15');
    expect(usd.thisMonthMinor).toBe(10000);
    expect(usd.next30Minor).toBe(10000);
    expect(usd.overdueMinor).toBe(5000);
    expect(usd.remainingMinor).toBe(25000);
    expect(usd.activePlans).toBe(2);
    expect(usd.next?.date).toBe('2026-06-10');
  });

  test('same-day payments collide, paid ones leave the totals, and partial payments stay outstanding', () => {
    const plans = [plan('a', 'A', 'USD', [['2026-06-20', 5000], ['2026-06-20', 6000]])];
    const day = calendarTotals(plans, '2026-06', 'USD', '2026-06-15').get('2026-06-20');
    expect(day).toEqual({ date: '2026-06-20', totalMinor: 11000, count: 2, overdue: false });
    const paid = markPaymentPaid(plans[0], 'a-0', { dateISO: '2026-06-19', amountMinor: 5000 });
    expect(summariesByCurrency([paid], '2026-06-15')[0].thisMonthMinor).toBe(6000);
    expect(paymentStatus(paid.schedule[0], '2026-06-15').kind).toBe('paid');
    const partial = markPaymentPaid(paid, 'a-1', { dateISO: '2026-06-19', amountMinor: 2000 });
    expect(paymentStatus(partial.schedule[1], '2026-06-15').kind).toBe('partial');
    expect(summariesByCurrency([partial], '2026-06-15')[0].thisMonthMinor).toBe(4000);
  });

  test('mark paid and undo restore the same amounts', () => {
    const original = plan('a', 'A', 'USD', [['2026-06-20', 5000], ['2026-07-20', 5000]]);
    const paid = markPaymentPaid(original, 'a-0', { dateISO: '2026-06-20', amountMinor: 5000 });
    expect(paid.schedule[0].paidAmountMinor).toBe(5000);
    expect(paid.schedule[0].payments).toEqual([{ date: '2026-06-20', amountMinor: 5000 }]);
    expect(planStats(paid, '2026-06-15').paidMinor).toBe(5000);
    const undone = undoPayment(paid, 'a-0');
    expect(undone.schedule[0].paidAmountMinor).toBe(0);
    expect(undone.schedule[0].payments).toEqual([]);
    expect(planStats(undone, '2026-06-15').paidMinor).toBe(0);
    expect(() => markPaymentPaid(original, 'a-0', { amountMinor: 5001, dateISO: '2026-06-20' })).toThrow(PlanError);
    expect(() => editPayment(paid, 'a-0', { dateISO: '2026-06-21', amountMinor: 5000 })).toThrow(PlanError);
  });

  test('two partial payments keep both dates and add up to the recorded amount', () => {
    const original = plan('a', 'A', 'USD', [['2026-06-20', 5000]]);
    const first = markPaymentPaid(original, 'a-0', { dateISO: '2026-06-01', amountMinor: 2000 });
    const second = markPaymentPaid(first, 'a-0', { dateISO: '2026-06-10', amountMinor: 3000 });
    expect(second.schedule[0].paidAmountMinor).toBe(5000);
    expect(second.schedule[0].paidDate).toBe('2026-06-10');
    expect(second.schedule[0].payments).toEqual([
      { date: '2026-06-01', amountMinor: 2000 },
      { date: '2026-06-10', amountMinor: 3000 },
    ]);
    expect(planStats(second, '2026-06-15').complete).toBe(true);
  });

  test('a manual schedule reconciles exactly to the remaining amount', () => {
    expect(buildPlanSchedule({ remainingMinor: 10000, count: 3, installmentMinor: 3333, firstDate: '2026-07-01', frequency: 'monthly' })).toEqual([
      { date: '2026-07-01', amountMinor: 3333 },
      { date: '2026-08-01', amountMinor: 3333 },
      { date: '2026-09-01', amountMinor: 3334 },
    ]);
    expect(buildPlanSchedule({ remainingMinor: 10000, count: 3, installmentMinor: 2000, firstDate: '2026-07-01', frequency: 'monthly' })).toEqual([
      { date: '2026-07-01', amountMinor: 2000 },
      { date: '2026-08-01', amountMinor: 2000 },
      { date: '2026-09-01', amountMinor: 6000 },
    ]);
    expect(buildPlanSchedule({ remainingMinor: 10000, count: 3, installmentMinor: 5000, firstDate: '2026-07-01', frequency: 'monthly' })).toHaveLength(2);
    expect(() => buildPlanSchedule({ remainingMinor: 0, count: 3, firstDate: '2026-07-01', frequency: 'monthly' })).toThrow(PlanError);
  });

  test('plans keep currencies separate and completed plans leave the dashboard', () => {
    const usd = plan('a', 'A', 'USD', [['2026-06-20', 5000]]);
    const eur = plan('b', 'B', 'EUR', [['2026-06-20', 4000]]);
    const rows = summariesByCurrency([usd, eur], '2026-06-15');
    expect(rows.map((row) => row.currency)).toEqual(['EUR', 'USD']);
    expect(rows[0].remainingMinor).toBe(4000);
    expect(rows[1].remainingMinor).toBe(5000);
    const complete = { ...usd, schedule: usd.schedule.map((row) => ({ ...row, paidAmountMinor: row.amountMinor })) };
    expect(summariesByCurrency([complete], '2026-06-15')).toEqual([]);
    expect(planStats(complete, '2026-06-15').complete).toBe(true);
  });

  test('leap-year and month-end schedules keep their anchor', () => {
    const rows = buildPlanSchedule({ remainingMinor: 30000, count: 3, installmentMinor: 10000, firstDate: '2024-01-31', frequency: 'monthly' });
    expect(rows.map((row) => row.date)).toEqual(['2024-01-31', '2024-02-29', '2024-03-31']);
  });

  test('editing an unpaid installment changes the plan total without touching paid rows', () => {
    const before = plan('a', 'A', 'USD', [['2026-06-20', 5000], ['2026-07-20', 5000]]);
    const paid = markPaymentPaid(before, 'a-0', { dateISO: '2026-06-20', amountMinor: 5000 });
    const edited = editPayment(paid, 'a-1', { dateISO: '2026-07-25', amountMinor: 6000 });
    expect(edited.schedule[0].amountMinor).toBe(5000);
    expect(edited.schedule[0].paidAmountMinor).toBe(5000);
    expect(edited.schedule[1].amountMinor).toBe(6000);
    expect(edited.schedule[1].edited).toBe(true);
    expect(planStats(edited, '2026-06-15').remainingMinor).toBe(6000);
    expect(() => editPayment(edited, 'a-0', { dateISO: '2026-06-21', amountMinor: 5000 })).toThrow(PlanError);
  });

  test('upcoming payments and 12-month commitments do not mix currencies', () => {
    const plans = [
      plan('a', 'A', 'USD', [['2026-06-20', 5000], ['2026-07-20', 5000]]),
      plan('b', 'B', 'EUR', [['2026-06-21', 4000]]),
    ];
    expect(upcomingPayments(plans, '2026-06-15', 8, 'USD').map((row) => row.planId)).toEqual(['a', 'a']);
    const months = monthlyCommitments(plans, '2026-06', 12, 'USD');
    expect(months[0].totalMinor).toBe(5000);
    expect(months[1].totalMinor).toBe(5000);
    expect(sum(months.map((row) => row.totalMinor))).toBe(10000);
  });

  test('a created plan stores an estimated schedule and never marks it paid', () => {
    const created = createPlan({
      name: 'Laptop',
      provider: 'Affirm',
      currency: 'USD',
      remainingMinor: 100000,
      count: 4,
      installmentMinor: 25000,
      firstDate: '2026-07-01',
      frequency: 'monthly',
      source: 'manual',
      createdAt: '2026-06-01T00:00:00.000Z',
    });
    expect(created.schedule).toHaveLength(4);
    expect(created.schedule.reduce((total, row) => total + row.amountMinor, 0)).toBe(100000);
    expect(created.schedule.every((row) => row.paidAmountMinor === 0)).toBe(true);
    expect(created.archived).toBe(false);
    expect(archivePlan(created).archived).toBe(true);
    expect(restorePlan(archivePlan(created)).archived).toBe(false);
  });
});

describe('Payoff debt simulation', () => {
  const startDate = '2026-01-01';

  test('one zero-interest debt pays off exactly', () => {
    const result = simulateDebtPayoff({ debts: [debt('a', 120000, 0, 10000)], strategy: 'minimum', startDate });
    expect(result.status).toBe('ok');
    expect(result.months).toBe(12);
    expect(result.totalInterestMinor).toBe(0);
    expect(result.totalPaidMinor).toBe(120000);
    expect(result.debtFreeDate).toBe('2027-01-01');
    expect(result.projection.every((row) => row.totalBalanceMinor >= 0)).toBe(true);
  });

  test('one interest-bearing debt matches a hand amortization table', () => {
    const result = simulateDebtPayoff({ debts: [debt('a', 100000, 12, 10000)], strategy: 'minimum', startDate });
    expect(result.status).toBe('ok');
    expect(result.months).toBe(11);
    expect(result.totalInterestMinor).toBe(5898);
    expect(result.totalPaidMinor).toBe(105898);
    expect(result.totalPaidMinor).toBe(result.initialPrincipalMinor + result.totalInterestMinor);
    expect(result.projection.at(-1)?.totalBalanceMinor).toBe(0);
  });

  test('snowball and avalanche choose different first targets', () => {
    const debts = [debt('a', 20000, 5, 1000), debt('b', 80000, 20, 3000)];
    const snowball = simulateDebtPayoff({ debts, strategy: 'snowball', extraMonthlyMinor: 2000, startDate });
    const avalanche = simulateDebtPayoff({ debts, strategy: 'avalanche', extraMonthlyMinor: 2000, startDate });
    expect(snowball.order[0].debtId).toBe('a');
    expect(avalanche.order[0].debtId).toBe('b');
    expect(avalanche.status).toBe('ok');
    expect(snowball.status).toBe('ok');
    expect(avalanche.totalInterestMinor).toBeLessThan(snowball.totalInterestMinor);
    expect(priorityOrder(debts, 'snowball')[0].id).toBe('a');
    expect(priorityOrder(debts, 'avalanche')[0].id).toBe('b');
  });

  test('the accelerated budget rolls freed minimums and redistributes in the same month', () => {
    const debts = [debt('a', 5000, 0, 1000), debt('b', 50000, 0, 5000)];
    const result = simulateDebtPayoff({ debts, strategy: 'snowball', extraMonthlyMinor: 5000, startDate });
    expect(result.status).toBe('ok');
    expect(result.projection[1].balances.a).toBe(0);
    expect(result.projection[1].balances.b).toBe(44000);
    expect(result.projection[1].paymentMinor).toBe(11000);
  });

  test('extra repayment reduces the payoff duration in a standard case', () => {
    const debts = [debt('a', 100000, 12, 10000)];
    const base = simulateDebtPayoff({ debts, strategy: 'snowball', extraMonthlyMinor: 0, startDate });
    const faster = simulateDebtPayoff({ debts, strategy: 'snowball', extraMonthlyMinor: 5000, startDate });
    expect(faster.months as number).toBeLessThan(base.months as number);
    expect(faster.totalInterestMinor).toBeLessThan(base.totalInterestMinor);
  });

  test('minimum-only does not roll over, while snowball does', () => {
    const debts = [debt('a', 5000, 0, 1000), debt('b', 50000, 0, 2000)];
    const minimum = simulateDebtPayoff({ debts, strategy: 'minimum', startDate });
    const snowball = simulateDebtPayoff({ debts, strategy: 'snowball', extraMonthlyMinor: 0, startDate });
    expect(minimum.status).toBe('ok');
    expect(snowball.status).toBe('ok');
    expect(snowball.months as number).toBeLessThan(minimum.months as number);
    expect(minimum.projection[1].balances.b).toBe(48000);
    expect(snowball.projection[1].balances.b).toBe(48000);
    // Once A is gone, the baseline drops to B's own minimum; snowball keeps
    // paying the same budget and clears B faster.
    expect(minimum.months).toBeGreaterThan(snowball.months as number);
  });

  test('minimums below interest produce a structured failure, not a fake date', () => {
    const result = simulateDebtPayoff({ debts: [debt('a', 100000, 24, 1000)], strategy: 'minimum', startDate });
    expect(result.status).toBe('negative_amortization');
    expect(result.debtFreeDate).toBeNull();
    expect(result.months).toBeNull();
    expect(result.warnings.negativeAmortizationDebts).toContain('A');
  });

  test('an empty budget is an insufficient-payment warning', () => {
    const result = simulateDebtPayoff({ debts: [debt('a', 100000, 12, 0)], strategy: 'snowball', extraMonthlyMinor: 0, startDate });
    expect(result.status).toBe('insufficient');
    expect(result.debtFreeDate).toBeNull();
  });

  test('the 600-month horizon is enforced', () => {
    const result = simulateDebtPayoff({
      debts: [debt('a', 1000000000, 12, 10000001)],
      strategy: 'minimum',
      startDate,
      maxMonths: 600,
    });
    expect(result.status).toBe('horizon');
    expect(result.debtFreeDate).toBeNull();
    expect(result.projection.length).toBe(601);
  });

  test('zero balances finish immediately', () => {
    const result = simulateDebtPayoff({ debts: [debt('a', 0, 12, 100)], strategy: 'snowball', startDate });
    expect(result.status).toBe('ok');
    expect(result.months).toBe(0);
    expect(result.debtFreeDate).toBe(startDate);
    expect(result.totalInterestMinor).toBe(0);
  });

  test('tie-breaking is deterministic for equal balances and rates', () => {
    const debts = [debt('b', 10000, 10, 1000), debt('a', 10000, 10, 1000)];
    const result = simulateDebtPayoff({ debts, strategy: 'snowball', startDate });
    expect(result.order[0].debtId).toBe('a');
    expect(result.order[1].debtId).toBe('b');
  });

  test('payments never exceed a balance and principal plus interest reconciles', () => {
    const debts = [debt('a', 33333, 18, 5000), debt('b', 77777, 7, 7000)];
    const result = simulateDebtPayoff({ debts, strategy: 'avalanche', extraMonthlyMinor: 3000, startDate });
    expect(result.status).toBe('ok');
    expect(result.totalPaidMinor).toBe(result.initialPrincipalMinor + result.totalInterestMinor);
    for (const month of result.projection) {
      for (const balance of Object.values(month.balances)) expect(balance).toBeGreaterThanOrEqual(0);
    }
    for (const row of result.debts) expect(row.finalBalanceMinor).toBe(0);
  });

  test('a one-time payment shortens the plan and is counted once', () => {
    const result = simulateDebtPayoff({
      debts: [debt('a', 100000, 0, 10000)],
      strategy: 'minimum',
      oneTimeMinor: 50000,
      startDate,
    });
    expect(result.status).toBe('ok');
    expect(result.months).toBe(5);
    expect(result.totalPaidMinor).toBe(100000);
    expect(result.oneTimeUsedMinor).toBe(50000);
  });

  test('the comparison uses one budget for snowball and avalanche and a true minimum baseline', () => {
    const debts = [debt('a', 20000, 5, 1000), debt('b', 80000, 20, 3000)];
    const comparison = compareDebtStrategies({ debts, extraMonthlyMinor: 2000, oneTimeMinor: 0, startDate });
    expect(comparison.minimum.strategy).toBe('minimum');
    expect(comparison.minimum.extraMonthlyMinor).toBe(0);
    expect(comparison.snowball.budgetMinor).toBe(comparison.avalanche.budgetMinor);
    expect(comparison.snowball.status).toBe('ok');
    expect(comparison.avalanche.status).toBe('ok');
  });

  test('debt validation rejects bad values', () => {
    expect(validateDebt(debt('a', -1, 10, 100))).toContain('balance');
    expect(validateDebt(debt('a', 1000, -1, 100))).toContain('apr');
    expect(validateDebt(debt('a', 1000, 10, -1))).toContain('minimum');
    expect(validateDebt({ ...debt('a', 1000, 10, 100), name: '' })).toContain('name');
    expect(monthlyInterest(100000, 12)).toBe(1000);
    expect(() => simulateDebtPayoff({ debts: [debt('a', 1000, 10, 100), { ...debt('b', 1000, 10, 100), currency: 'EUR' }] })).toThrow(DebtError);
  });
});

describe('Payoff translations', () => {
  test('English and Korean have the same keys', () => {
    const en = Object.keys(STRINGS.en).sort();
    const ko = Object.keys(STRINGS.ko).sort();
    expect(ko).toEqual(en);
    expect(en.length).toBeGreaterThan(200);
  });

  test('every string is non-empty and keeps the same placeholders', () => {
    for (const key of Object.keys(STRINGS.en)) {
      expect(String(STRINGS.en[key]).trim().length).toBeGreaterThan(0);
      expect(String(STRINGS.ko[key]).trim().length).toBeGreaterThan(0);
      const placeholders = (value: string) => [...value.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
      expect(placeholders(STRINGS.ko[key])).toEqual(placeholders(STRINGS.en[key]));
    }
  });
});
