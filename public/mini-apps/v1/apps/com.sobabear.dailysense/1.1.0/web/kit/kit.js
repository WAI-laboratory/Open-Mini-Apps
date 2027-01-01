/**
 * Mini-app kit: host detection, localization, a tiny DOM helper and a few
 * shared controls. Copied into every package as kit/kit.js.
 *
 * Inside Snapnote the host injects a frozen `window.SnapnoteMiniApp` before
 * the page loads. It carries read-only context (runtime version, locale,
 * app id and version) and two calls, `ready()` and `close()`. There is no
 * other bridge: mini-apps get no native capabilities (Guideline 4.7.2).
 */

const injected = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
/**
 * A locale `Intl` accepts. Snapnote 8.14.0 and 8.14.1 can send the region twice
 * (`pt-BR-BR`), which makes every `Intl` constructor throw a RangeError; drop
 * the repeat, and fall back to the language alone, then English.
 */
export function safeLocale(value) {
  const parts = String(value || '').split(/[-_]/).filter(Boolean);
  const candidates = [];
  const regionAt = parts.findIndex((p, i) => i > 0 && /^[A-Za-z]{2}$|^\d{3}$/.test(p));
  if (regionAt > 0) candidates.push(parts.slice(0, regionAt + 1).join('-'));
  candidates.push(parts.join('-'), parts.slice(0, 2).join('-'), parts[0], 'en');
  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      return Intl.getCanonicalLocales(candidate)[0];
    } catch {
      // try the next, shorter tag
    }
  }
  return 'en';
}

const hostLocale = safeLocale((injected && injected.locale) || (typeof navigator !== 'undefined' ? navigator.language : 'en') || 'en');

/** "en-US" → "US", "zh-Hant-TW" → "TW", "en" → "". */
export function regionOf(locale) {
  const part = String(locale || '')
    .split(/[-_]/)
    .slice(1)
    .find((p) => /^[A-Za-z]{2}$|^\d{3}$/.test(p));
  return part ? part.toUpperCase() : '';
}

// Regions that measure in US customary units, and that read temperatures in °F.
const US_CUSTOMARY = ['US', 'LR', 'MM'];
const FAHRENHEIT = ['US', 'BS', 'BZ', 'KY', 'PW', 'LR', 'FM', 'MH'];

/**
 * Formatting preferences. A host may pass them in the context (they win);
 * otherwise they are derived from the locale's region.
 */
export function preferencesFor(locale, given = {}) {
  const region = given.region || regionOf(locale);
  return {
    region,
    measurementSystem: given.measurementSystem || (US_CUSTOMARY.includes(region) ? 'us' : region === 'GB' ? 'uk' : 'metric'),
    temperatureUnit: given.temperatureUnit || (FAHRENHEIT.includes(region) ? 'fahrenheit' : 'celsius'),
    currency: given.currency || '',
  };
}

const preferences = preferencesFor(hostLocale, injected || {});

export const host = Object.freeze({
  inSnapnote: Boolean(injected),
  runtime: (injected && injected.runtime) || 1,
  appId: (injected && injected.appId) || '',
  appVersion: (injected && injected.appVersion) || '',
  locale: hostLocale,
  /** "US", "KR"… ("" when unknown). */
  region: preferences.region,
  /** "us", "uk" or "metric". */
  measurementSystem: preferences.measurementSystem,
  /** "fahrenheit" or "celsius". */
  temperatureUnit: preferences.temperatureUnit,
  /** ISO 4217 code when the host knows it, otherwise "" (apps pick from the region). */
  currency: preferences.currency,
  /**
   * The origin that serves the catalog and MyBlog's APIs. Snapnote sets it;
   * on the web it is the page's own origin when served over https.
   */
  platformOrigin:
    (injected && injected.platformOrigin) ||
    (typeof location !== 'undefined' && /^https?:$/.test(location.protocol) ? location.origin : 'https://sobabear.com'),
  ready() {
    if (injected && typeof injected.ready === 'function') injected.ready();
  },
  close() {
    if (injected && typeof injected.close === 'function') injected.close();
  },
});

if (typeof document !== 'undefined' && host.inSnapnote) {
  document.documentElement.dataset.host = 'snapnote';
}

/**
 * Picks the closest locale in `tables` (exact, then language/script, then
 * English) and returns t(key, vars). Missing keys fall back to English, then
 * the key. Chinese keeps its script (Simplified vs Traditional) and any
 * Portuguese locale uses the Brazilian table.
 * @param {Record<string, Record<string, string>>} tables
 * @param {string} [locale]
 */
export function createI18n(tables, locale = host.locale) {
  const wanted = String(locale || 'en').replace(/_/g, '-');
  const lower = wanted.toLowerCase();
  const keys = Object.keys(tables || {});
  const exact = keys.find((key) => key.toLowerCase() === lower);
  let code = exact;
  if (!code) {
    const parts = lower.split('-');
    const language = parts[0];
    if (language === 'zh') {
      const hant = parts.some((part) => part === 'hant' || part === 'tw' || part === 'hk' || part === 'mo');
      code = keys.find((key) => key.toLowerCase() === (hant ? 'zh-hant' : 'zh-hans'));
    } else if (language === 'pt') {
      code = keys.find((key) => key.toLowerCase() === 'pt-br');
    }
    if (!code) code = keys.find((key) => key.split('-')[0].toLowerCase() === language);
    if (!code) {
      const script = parts.find((part) => /^[a-z]{4}$/.test(part));
      if (script) code = keys.find((key) => key.toLowerCase().split('-').includes(script));
    }
  }
  code = code || (tables && tables.en ? 'en' : keys[0]) || 'en';
  const table = tables[code] || {};
  const fallback = tables.en || {};
  const t = (key, vars) => {
    const template = table[key] ?? fallback[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_, name) => (vars[name] === undefined ? `{${name}}` : String(vars[name])));
  };
  const language = code.split('-')[0].toLowerCase();
  t.locale = code;
  t.dir = ['ar', 'he', 'fa', 'ur'].includes(language) ? 'rtl' : 'ltr';
  if (typeof document !== 'undefined') {
    document.documentElement.lang = t.locale;
    document.documentElement.dir = t.dir;
  }
  return t;
}

/**
 * h('button', { class: 'mk-button', onclick: fn }, 'Label')
 * Attributes starting with "on" become listeners; `false`, null and undefined are skipped.
 */
export function h(tag, attrs, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs || {})) {
    if (value === false || value === null || value === undefined) continue;
    if (name.startsWith('on') && typeof value === 'function') node.addEventListener(name.slice(2), value);
    else if (name === 'value' && 'value' in node) node.value = value;
    else if (name === 'checked' && 'checked' in node) node.checked = Boolean(value);
    else node.setAttribute(name, value === true ? '' : String(value));
  }
  append(node, children);
  return node;
}

function append(node, children) {
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    if (Array.isArray(child)) append(node, child);
    else node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

/** Replaces the contents of `root` with `children`. */
export function render(root, ...children) {
  root.replaceChildren();
  append(root, children);
}

let toastTimer;
export function toast(message) {
  let node = document.querySelector('.mk-toast');
  if (!node) {
    node = h('div', { class: 'mk-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(node);
  }
  node.textContent = message;
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 1800);
}

/** Copies text; returns whether it worked. */
export async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const area = h('textarea', { 'aria-hidden': 'true', style: 'position:fixed;opacity:0' });
    area.value = text;
    document.body.append(area);
    area.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    area.remove();
    return ok;
  }
}

/**
 * A bottom sheet built on <dialog>. Resolves with the confirm result, or
 * null when cancelled.
 * @param {{title: string, cancel: string, confirm?: string, body: Node, onConfirm?: () => any}} options
 */
export function openSheet({ title, cancel, confirm, body, onConfirm }) {
  return new Promise((resolve) => {
    const dialog = h('dialog', { class: 'mk-sheet', 'aria-label': title });
    const close = (value) => {
      dialog.close();
      dialog.remove();
      resolve(value);
    };
    const header = h(
      'div',
      { class: 'mk-sheet-header' },
      h('button', { type: 'button', onclick: () => close(null) }, cancel),
      h('h2', null, title),
      confirm
        ? h(
            'button',
            {
              type: 'button',
              class: 'confirm',
              onclick: () => {
                const result = onConfirm ? onConfirm() : true;
                if (result !== false && result !== undefined) close(result);
              },
            },
            confirm,
          )
        : h('span', { style: 'min-width:72px' }),
    );
    dialog.append(header, h('div', { class: 'mk-sheet-body' }, body));
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      close(null);
    });
    document.body.append(dialog);
    dialog.showModal();
    const first = body.querySelector && body.querySelector('input, select, textarea');
    if (first) setTimeout(() => first.focus(), 50);
  });
}

/** A segmented control. `onSelect(id)` runs when the selection changes. */
export function segments(items, selected, onSelect, label) {
  const row = h('div', { class: 'mk-segments', role: 'tablist', 'aria-label': label });
  for (const item of items) {
    row.append(
      h(
        'button',
        {
          type: 'button',
          role: 'tab',
          'aria-selected': item.id === selected ? 'true' : 'false',
          onclick: () => onSelect(item.id),
        },
        item.label,
      ),
    );
  }
  return row;
}

export function header(title, subtitle) {
  return h('header', { class: 'mk-header' }, h('h1', null, title), subtitle ? h('p', null, subtitle) : null);
}

/** Preferences that are fine to lose: last tab, last unit. Durable data belongs in store.js. */
export const prefs = {
  get(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Private mode or a full disk: preferences are optional.
    }
  },
};
