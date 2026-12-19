/**
 * Backup, CSV, and monthly summary text for Renewals. Pure serializers.
 */

import { formatMoney, plainAmount, currencyDigits } from './money.js';
import { formatDate, formatMonth, monthKey } from './dates.js';
import { normalizeSettings, normalizeSubscription, MAX_SUBSCRIPTIONS, annualMinor } from './renewals.js';
import { monthForecast } from './schedule.js';

export const BACKUP_FORMAT = 'renewals-backup';
export const BACKUP_VERSION = 1;

export class BackupError extends Error {
  constructor(code) {
    super(code);
    this.name = 'BackupError';
    this.code = code;
  }
}

/** The JSON file contents for a full backup. */
export function buildBackup(state, nowISO) {
  const payload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: nowISO,
    settings: { currency: state.settings.currency },
    subscriptions: state.subscriptions,
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * Parses and validates backup text. Any malformed field rejects the whole
 * file with a BackupError whose `code` is a string key for the UI.
 */
export function parseBackup(text) {
  let raw;
  try {
    raw = JSON.parse(String(text ?? ''));
  } catch {
    throw new BackupError('backupInvalid');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BackupError('backupInvalid');
  if (raw.format !== BACKUP_FORMAT) throw new BackupError('backupFormat');
  if (raw.version !== BACKUP_VERSION) throw new BackupError('backupVersion');
  const settings = normalizeSettings(raw.settings);
  if (!settings) throw new BackupError('backupInvalid');
  if (!Array.isArray(raw.subscriptions) || raw.subscriptions.length > MAX_SUBSCRIPTIONS) throw new BackupError('backupInvalid');
  const seen = new Set();
  const subscriptions = [];
  for (const item of raw.subscriptions) {
    const sub = normalizeSubscription(item);
    if (!sub || seen.has(sub.id)) throw new BackupError('backupInvalid');
    seen.add(sub.id);
    subscriptions.push(sub);
  }
  return { settings, subscriptions };
}

const CSV_HEADERS = [
  'Name',
  'Amount',
  'Currency',
  'Cycle unit',
  'Cycle every',
  'Next charge',
  'Status',
  'Category',
  'Payment method',
  'Trial ends',
  'Uses per month',
  'Monthly equivalent',
  'Annual equivalent',
  'Note',
];

function csvCell(value) {
  const text = value === null || value === undefined ? '' : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Subscription list as RFC 4180 CSV with a UTF-8 BOM so spreadsheet apps read
 * non-Latin text correctly. Amount columns are plain decimal numbers.
 */
export function buildCsv(state) {
  const currency = state.settings.currency;
  const digits = currencyDigits(currency);
  const rows = [CSV_HEADERS];
  for (const sub of state.subscriptions || []) {
    const yearly = annualMinor(sub);
    const monthly = Math.round(yearly / 12);
    rows.push([
      sub.name,
      plainAmount(sub.amountMinor, digits),
      currency,
      sub.cycle.unit,
      sub.cycle.every,
      sub.nextChargeOn,
      sub.status,
      sub.category || '',
      sub.paymentLabel || '',
      sub.trialEndsOn || '',
      sub.usesPerMonth ?? '',
      plainAmount(monthly, digits),
      plainAmount(yearly, digits),
      sub.note || '',
    ]);
  }
  const body = rows.map((row) => row.map(csvCell).join(',')).join('\r\n');
  return `\uFEFF${body}\r\n`;
}

/**
 * Plain-text summary of every charge in one month, for pasting into a note
 * or chat. `t` is the app's translation function; it formats dates and money
 * with the given locale.
 */
export function buildMonthSummary(state, monthKeyStr, locale, t) {
  if (!/^\d{4}-\d{2}$/.test(String(monthKeyStr))) return '';
  const month = monthForecast(state.subscriptions, monthKeyStr, 1)[0];
  if (!month) return '';
  const currency = state.settings.currency;
  const header = t('summaryTitle', { month: formatMonth(monthKeyStr, locale, { month: 'long', year: 'numeric' }) });
  if (!month.items.length) return [header, t('summaryEmpty')].join('\n');
  const lines = [header];
  for (const item of month.items) {
    const date = formatDate(item.date, locale, { month: 'short', day: 'numeric' });
    const amount = formatMoney(item.amountMinor, currency, locale);
    lines.push(t(item.trial ? 'summaryItemTrial' : 'summaryItem', { date, name: item.name, amount }));
  }
  lines.push(t('summaryTotal', { amount: formatMoney(month.totalMinor, currency, locale) }));
  return lines.join('\n');
}

/** File-name stem for an export made on a given date. */
export function exportName(kind, today) {
  const day = monthKey(today) ? today : '';
  return day ? `renewals-${day}.${kind}` : `renewals.${kind}`;
}
