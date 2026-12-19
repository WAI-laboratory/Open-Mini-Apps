/**
 * Locale mapping and defaults for Renewals.
 *
 * The UI tables use the same locale codes as the catalog's localized fields:
 * en, ko, ja, zh-Hans, zh-Hant, fr, es, pt-BR, ru, nl, ar. English is the
 * source table and the fallback for everything else.
 */

export const LOCALES = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
export const DEFAULT_LOCALE = 'en';

const HANT_TAGS = new Set(['hant', 'tw', 'hk', 'mo']);

/** Maps any host locale (en-US, zh-Hant-TW, pt-PT…) to one of the UI table codes. */
export function resolveUiLocale(input) {
  const raw = String(input ?? '').replace(/_/g, '-').trim();
  if (!raw) return DEFAULT_LOCALE;
  const lower = raw.toLowerCase();
  for (const code of LOCALES) {
    if (code.toLowerCase() === lower) return code;
  }
  const parts = raw.split('-');
  const language = parts[0].toLowerCase();
  if (language === 'zh') {
    const rest = parts.slice(1).map((part) => part.toLowerCase());
    return rest.some((part) => HANT_TAGS.has(part)) ? 'zh-Hant' : 'zh-Hans';
  }
  if (language === 'pt') return 'pt-BR';
  for (const code of LOCALES) {
    if (code.split('-')[0].toLowerCase() === language) return code;
  }
  return DEFAULT_LOCALE;
}

export function isRtl(locale) {
  return resolveUiLocale(locale) === 'ar';
}

const REGION_CURRENCY = {
  US: 'USD', GB: 'GBP', CA: 'CAD', AU: 'AUD', NZ: 'NZD',
  IE: 'EUR', FR: 'EUR', DE: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', BE: 'EUR', AT: 'EUR',
  PT: 'EUR', FI: 'EUR', GR: 'EUR', SK: 'EUR', SI: 'EUR', LV: 'EUR', LT: 'EUR', EE: 'EUR',
  CY: 'EUR', MT: 'EUR', HR: 'EUR', LU: 'EUR',
  BR: 'BRL', MX: 'MXN', AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN',
  KR: 'KRW', JP: 'JPY', CN: 'CNY', TW: 'TWD', HK: 'HKD', MO: 'MOP',
  SG: 'SGD', MY: 'MYR', TH: 'THB', ID: 'IDR', VN: 'VND', PH: 'PHP', IN: 'INR', PK: 'PKR', BD: 'BDT',
  RU: 'RUB', UA: 'UAH', TR: 'TRY', IL: 'ILS',
  SA: 'SAR', AE: 'AED', QA: 'QAR', KW: 'KWD', BH: 'BHD', OM: 'OMR', EG: 'EGP',
  ZA: 'ZAR', NG: 'NGN', KE: 'KES', MA: 'MAD',
  SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', CH: 'CHF',
};

const LANGUAGE_CURRENCY = {
  ko: 'KRW', ja: 'JPY', zh: 'CNY', ru: 'RUB', pt: 'BRL',
  fr: 'EUR', es: 'EUR', nl: 'EUR',
};

/**
 * A sensible starting currency: the host's currency preference wins, then the
 * locale's region, then a language default, then USD. Never converts amounts.
 */
export function defaultCurrency(locale, hostCurrency) {
  const given = String(hostCurrency ?? '').trim().toUpperCase();
  if (/^[A-Z]{3}$/.test(given)) return given;
  const parts = String(locale || 'en-US').replace(/_/g, '-').split('-');
  const region = parts.slice(1).find((part) => /^[A-Za-z]{2}$/.test(part));
  if (region) {
    const code = REGION_CURRENCY[region.toUpperCase()];
    if (code) return code;
  }
  return LANGUAGE_CURRENCY[parts[0].toLowerCase()] || 'USD';
}
