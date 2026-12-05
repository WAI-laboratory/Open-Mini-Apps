/**
 * Reads the published (signed) catalog for the website build (tools/site.js):
 * the directory pages, the _headers rules and the _redirects for "Open in
 * browser".
 *
 * The catalog is verified with the trusted public keys before anything is
 * rendered from it, so the website never lists an app a host would reject.
 */

const fs = require('fs');
const path = require('path');
const { runtimeCsp } = require('./contract');
const { openEnvelope } = require('./signing');
const config = require('./config');

const ROOT = process.env.MINIAPPS_ROOT || path.resolve(__dirname, '..', '..');
const SITE_ORIGIN = config.origin;
const DIST_PATH = config.distPath;
/** Cloudflare's limit for _headers (https://developers.cloudflare.com/workers/static-assets/headers/). */
const MAX_HEADER_RULES = 100;

function loadPublishedCatalog(root = ROOT) {
  const file = path.join(root, 'public', ...DIST_PATH.split('/').filter(Boolean), 'catalog.json');
  if (!fs.existsSync(file)) return { sequence: 0, generatedAt: null, apps: [], categories: [], revocations: [] };
  const trusted = JSON.parse(fs.readFileSync(path.join(root, 'contract', 'trusted-keys.json'), 'utf8')).keys;
  const { payload } = openEnvelope(JSON.parse(fs.readFileSync(file, 'utf8')), trusted);
  return payload;
}

/** Turns a catalog-relative URL ("apps/…/package.zip") into a site path ("/mini-apps/v1/apps/…"). */
function sitePath(url) {
  if (/^https?:\/\//.test(url)) return url;
  return `${DIST_PATH}/${url}`;
}

function absoluteUrl(url) {
  return /^https?:\/\//.test(url) ? url : `${SITE_ORIGIN}${sitePath(url)}`;
}

function loadLedger(root = ROOT) {
  const file = path.join(root, 'releases.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { apps: {} };
}

/**
 * Header rules for the static files, in _headers order. Published release
 * files never change, so they are cached for a year. Each release's browser
 * copy runs under the CSP hosts apply: one rule covers every release with no
 * network access; a release that declares origins detaches it and sets its own.
 *
 * @returns {Array<{path: string, detach?: string[], headers: Array<[string, string]>}>}
 */
function headerRules(root = ROOT) {
  const shared = [
    ['X-Content-Type-Options', 'nosniff'],
    ['Access-Control-Allow-Origin', '*'],
  ];
  const revalidate = ['Cache-Control', 'public, max-age=60, must-revalidate'];
  const rules = [
    { path: `${DIST_PATH}/catalog.json`, headers: [...shared, revalidate] },
    { path: `${DIST_PATH}/apps/:id/app.json`, headers: [...shared, revalidate] },
    { path: `${DIST_PATH}/apps/:id/:version/*`, headers: [...shared, ['Cache-Control', 'public, max-age=31536000, immutable']] },
    {
      path: `${DIST_PATH}/apps/:id/:version/web/*`,
      headers: [
        ['Content-Security-Policy', runtimeCsp([])],
        ['Referrer-Policy', 'no-referrer'],
      ],
    },
  ];
  const ledger = loadLedger(root);
  for (const [id, app] of Object.entries(ledger.apps || {})) {
    for (const release of app.releases || []) {
      if (release.executionMode !== 'packaged-web') continue;
      const network = release.manifest.network || [];
      if (network.length === 0) continue;
      rules.push({
        path: `${DIST_PATH}/apps/${id}/${release.version}/web/*`,
        detach: ['Content-Security-Policy'],
        headers: [['Content-Security-Policy', runtimeCsp(network)]],
      });
    }
  }
  if (rules.length > MAX_HEADER_RULES) {
    throw new Error(`${rules.length} header rules; Cloudflare allows ${MAX_HEADER_RULES}. Serve browser-copy CSPs from the Worker instead.`);
  }
  return rules;
}

function renderHeaders(rules) {
  return rules
    .map((rule) => [rule.path, ...(rule.detach || []).map((name) => `  ! ${name}`), ...rule.headers.map(([k, v]) => `  ${k}: ${v}`)].join('\n'))
    .join('\n\n')
    .concat('\n');
}

/**
 * What a request for `urlPath` receives from the rules, the way Cloudflare
 * applies them: every matching rule in order, detaches first, repeated
 * headers joined with ", ". Used by tests and the build's self-check.
 */
function resolveHeaders(rules, urlPath) {
  const result = new Map();
  for (const rule of rules) {
    if (!matches(rule.path, urlPath)) continue;
    for (const name of rule.detach || []) result.delete(name.toLowerCase());
    for (const [key, value] of rule.headers) {
      const lower = key.toLowerCase();
      result.set(lower, result.has(lower) ? `${result.get(lower)}, ${value}` : value);
    }
  }
  return Object.fromEntries(result);
}

function matches(pattern, urlPath) {
  const source = pattern
    .split(/(\*|:[A-Za-z]\w*)/)
    .map((part) => (part === '*' ? '.*' : part.startsWith(':') ? '[^/]+' : part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')))
    .join('');
  return new RegExp(`^${source}$`).test(urlPath);
}

/** /mini-apps/<slug>/launch opens the current version in the browser. */
function launchRedirects(root = ROOT) {
  return loadPublishedCatalog(root)
    .apps.filter((app) => app.webUrl)
    // Straight to the directory: Cloudflare redirects …/index.html to …/ anyway (html_handling).
    .map((app) => ({ from: `/mini-apps/${app.slug}/launch`, to: sitePath(app.webUrl).replace(/\/index\.html$/, '/'), status: 302 }));
}

function renderRedirects(redirects) {
  return redirects.map((r) => `${r.from} ${r.to} ${r.status}`).join('\n').concat('\n');
}

module.exports = {
  DIST_PATH,
  MAX_HEADER_RULES,
  SITE_ORIGIN,
  absoluteUrl,
  headerRules,
  launchRedirects,
  loadLedger,
  loadPublishedCatalog,
  renderHeaders,
  renderRedirects,
  resolveHeaders,
  sitePath,
};
