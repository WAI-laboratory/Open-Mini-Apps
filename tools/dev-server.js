/* eslint-disable no-console */
/**
 * `npm run miniapps -- dev`: serves the apps in this checkout to the developer
 * mode of a real host app (Snapnote on iOS, OpenMiniApp on Android) before
 * anything is published. Protocol: docs/host-developer-mode.md.
 *
 *   GET  /dev/v1/catalog.json                 unsigned dev catalog, rebuilt from the sources
 *   GET  /dev/v1/apps/<slug>/package.zip      the package `build` would produce, built now
 *   GET  /dev/v1/apps/<slug>/web/<path>       the package's files, for a browser
 *   GET  /dev/v1/changes?since=<revision>     long poll: answers when a source file changes
 *   POST /dev/v1/log                          console output a host forwards; printed here
 *   GET  /                                    a page with the addresses and each app's status
 *
 * Every response is built from the working tree, so an edit shows on the
 * device without a commit, a push or a signing key. Hosts keep developer
 * installs apart from the store's: their own folder, origin and storage.
 */

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { CATEGORIES, CONTRACT_VERSION, ContractError, MIME_TYPES, extensionOf, runtimeCsp, validateSourceManifest } = require('./lib/contract');
const platform = require('./lib/platform');
const config = require('./lib/config');

const FORMAT = 'open-mini-apps-dev';
const FORMAT_VERSION = 1;
const BASE = '/dev/v1/';
const LONG_POLL_MS = 20_000;
const WATCH_INTERVAL_MS = 250;
const MAX_LOG_BYTES = 64 * 1024;

// MARK: - Sources and builds

/** Size and modification time of every file an app's package is made from. Cheap enough to run four times a second. */
function fingerprint(paths, slug) {
  const parts = [];
  const add = (dir, prefix) => {
    for (const rel of safeWalk(dir)) {
      try {
        const stat = fs.statSync(path.join(dir, ...rel.split('/')));
        parts.push(`${prefix}${rel}:${stat.size}:${stat.mtimeMs}`);
      } catch {
        parts.push(`${prefix}${rel}:gone`);
      }
    }
  };
  add(path.join(paths.apps, slug), 'app/');
  add(paths.kit, 'kit/');
  return crypto.createHash('sha256').update(parts.join('\n')).digest('hex');
}

function safeWalk(dir) {
  try {
    return platform.walk(dir);
  } catch {
    return [];
  }
}

function appFolders(paths) {
  if (!fs.existsSync(paths.apps)) return [];
  return fs
    .readdirSync(paths.apps, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && fs.existsSync(path.join(paths.apps, entry.name, 'miniapp.json')))
    .map((entry) => entry.name)
    .sort();
}

/** One line per problem: what a host lists under the app. */
const problemLines = (error) =>
  error instanceof ContractError && error.problems && error.problems.length
    ? error.problems.map(String)
    : [String((error && error.message) || error)];

/**
 * Builds apps on demand and keeps the result until one of the app's files (or
 * the kit) changes. A build that fails is kept too, with its problems, so a
 * host can show them.
 */
class DevBuilds {
  /** `slugs: null` serves every app; an empty array serves none (an empty pull request preview). */
  constructor({ paths = platform.pathsFor(), slugs = null } = {}) {
    this.paths = paths;
    this.slugs = slugs;
    this.cache = new Map();
  }

  folders() {
    const all = appFolders(this.paths);
    if (this.slugs === null) return all;
    const unknown = this.slugs.filter((slug) => !all.includes(slug));
    if (unknown.length) throw new ContractError(`Unknown app: ${unknown.join(', ')}`);
    return all.filter((slug) => this.slugs.includes(slug));
  }

  /** A short hash that changes whenever any served app's files change. */
  revision() {
    const hash = crypto.createHash('sha256');
    for (const slug of this.folders()) hash.update(`${slug}:${fingerprint(this.paths, slug)}\n`);
    return hash.digest('hex').slice(0, 16);
  }

  build(slug) {
    const print = fingerprint(this.paths, slug);
    const cached = this.cache.get(slug);
    if (cached && cached.fingerprint === print) return cached;
    const result = { slug, fingerprint: print, builtAt: new Date().toISOString() };
    try {
      const file = path.join(this.paths.apps, slug, 'miniapp.json');
      result.manifest = validateSourceManifest(JSON.parse(fs.readFileSync(file, 'utf8')), { slugFromFolder: slug });
      if (result.manifest.executionMode !== 'packaged-web') {
        result.problems = [`${slug} is a remote-web app; it runs from ${result.manifest.remote && result.manifest.remote.url}, so the dev server has no package for it`];
      } else {
        const build = platform.buildApp({ slug, dir: path.join(this.paths.apps, slug), manifest: result.manifest }, this.paths);
        result.build = build;
        result.files = new Map(build.files.map((f) => [f.path, f.data]));
        result.problems = [];
        result.warnings = build.warnings;
      }
    } catch (error) {
      result.problems = problemLines(error);
      if (!result.manifest) {
        try {
          result.id = JSON.parse(fs.readFileSync(path.join(this.paths.apps, slug, 'miniapp.json'), 'utf8')).id;
        } catch {
          // An unreadable miniapp.json has no id to report.
        }
      }
    }
    this.cache.set(slug, result);
    return result;
  }
}

// MARK: - Dev catalog

/**
 * The listing `publish` would write for this build, marked as a local build.
 * `web: false` leaves out the browser copy and the SVG icon, for previews
 * served from a shared domain: only JSON and ZIP files are published there.
 */
function devListing(entry, { web = true } = {}) {
  const m = entry.manifest;
  const build = entry.build;
  const base = `apps/${entry.slug}`;
  const listing = {
    id: m.id,
    slug: m.slug,
    version: m.version,
    name: m.name,
    subtitle: m.subtitle,
    description: m.description,
    releaseNotes: { en: `Local build from ${entry.builtAt}` },
    category: m.category,
    tags: m.tags,
    icon: { symbol: m.icon.symbol, tint: m.icon.tint, ...(web && entry.files.has('icon.svg') ? { url: `${base}/web/icon.svg` } : {}) },
    screenshots: [],
    executionMode: m.executionMode,
    offline: build.packageManifest.offline,
    runtime: build.packageManifest.runtime,
    ...(build.packageManifest.minimumHostVersion ? { minimumHostVersion: build.packageManifest.minimumHostVersion } : {}),
    ...(build.packageManifest.hostVersions ? { hostVersions: build.packageManifest.hostVersions } : {}),
    ...(m.hosts ? { hosts: m.hosts } : {}),
    ...(build.packageManifest.widget ? { widget: build.packageManifest.widget } : {}),
    network: build.packageManifest.network,
    permissions: build.packageManifest.permissions,
    canonicalUrl: `${config.origin}/mini-apps/${m.slug}`,
    ageRating: m.ageRating,
    privacy: m.privacy,
    // Drafts are what developer mode is for; hosts see every app as installable.
    status: 'published',
    publishedAt: entry.builtAt,
    package: {
      // The query names the build, so a host never installs files from a newer
      // edit under an older hash: the server answers 409 and the host refetches.
      url: `${base}/package.zip?sha256=${build.sha256}`,
      size: build.size,
      sha256: build.sha256,
      unpackedSize: build.unpackedSize,
      files: build.files.length,
    },
    ...(web ? { webUrl: `${base}/web/${m.entry}` } : {}),
  };
  return listing;
}

/**
 * The document hosts read in developer mode: a catalog payload in the signed
 * catalog's shape (so hosts reuse their parsers and installers) wrapped with
 * the server's revision and each app's build problems. It is not signed.
 */
function devCatalog(builds, { live = true, web = true, now = new Date() } = {}) {
  const apps = [];
  const problems = [];
  const states = [];
  for (const slug of builds.folders()) {
    const entry = builds.build(slug);
    const id = (entry.manifest && entry.manifest.id) || entry.id || null;
    if (entry.problems.length) {
      problems.push({ slug, id, messages: entry.problems });
      states.push({ slug, id, ok: false });
      continue;
    }
    apps.push(devListing(entry, { web }));
    states.push({ slug, id, ok: true, sha256: entry.build.sha256, warnings: entry.warnings });
  }
  return {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    live,
    revision: builds.revision(),
    server: { name: os.hostname().replace(/\.local$/, ''), repository: 'Open-Mini-Apps' },
    catalog: {
      schemaVersion: CONTRACT_VERSION,
      sequence: 1,
      generatedAt: now.toISOString(),
      categories: Object.entries(CATEGORIES).map(([id, name]) => ({ id, name })),
      apps: apps.sort((a, b) => (a.slug < b.slug ? -1 : 1)),
      revocations: [],
      revokedKeys: [],
      support: { email: config.supportEmail },
    },
    problems,
    states,
  };
}

// MARK: - Static export

/**
 * Writes the dev catalog and packages as static files, for a preview someone
 * else opens from a URL (a pull request preview, a shared drive behind
 * https). `live` is false: hosts do not long-poll a static copy.
 * `web: false` writes only catalog.json and package.zip files (pull request previews).
 */
function exportDevCatalog(builds, outDir, { web = true } = {}) {
  const doc = devCatalog(builds, { live: false, web });
  const root = path.join(outDir, ...BASE.split('/').filter(Boolean));
  fs.rmSync(root, { recursive: true, force: true });
  for (const listing of doc.catalog.apps) {
    const entry = builds.build(listing.slug);
    const appDir = path.join(root, 'apps', listing.slug);
    fs.mkdirSync(appDir, { recursive: true });
    fs.writeFileSync(path.join(appDir, 'package.zip'), entry.build.zip);
    for (const [rel, data] of web ? entry.files : []) {
      const target = path.join(appDir, 'web', ...rel.split('/'));
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    }
  }
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(path.join(root, 'catalog.json'), `${JSON.stringify(doc, null, 2)}\n`);
  return { root, doc };
}

// MARK: - Server

const COLORS = { error: '\x1b[31m', warn: '\x1b[33m', info: '\x1b[36m', debug: '\x1b[90m', log: '' };
const RESET = '\x1b[0m';

function printLog(entry, remote) {
  const level = ['error', 'warn', 'info', 'debug', 'log'].includes(entry.level) ? entry.level : 'log';
  const app = typeof entry.appId === 'string' ? entry.appId.slice(0, 80) : 'unknown app';
  const host = typeof entry.host === 'string' ? entry.host.slice(0, 40) : remote;
  const where = entry.source ? ` (${String(entry.source).slice(0, 200)}${entry.line ? `:${entry.line}` : ''})` : '';
  const message = String(entry.message === undefined ? '' : entry.message).slice(0, 8000);
  const color = process.stdout.isTTY ? COLORS[level] : '';
  console.log(`${color}[${host}] ${app} ${level}: ${message}${where}${color ? RESET : ''}`);
}

function send(res, status, body, headers = {}) {
  const data = Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
  res.writeHead(status, {
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': data.length,
    ...(Buffer.isBuffer(body) || typeof body === 'string' ? {} : { 'Content-Type': 'application/json; charset=utf-8' }),
    ...headers,
  });
  res.end(data);
}

const escapeHtml = (text) => String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

function statusPage(doc, addresses) {
  const rows = doc.states
    .map((state) => {
      const problems = (doc.problems.find((p) => p.slug === state.slug) || { messages: [] }).messages;
      const status = state.ok
        ? `<span class="ok">ready</span> <a href="${BASE}apps/${escapeHtml(state.slug)}/web/">open in this browser</a>`
        : `<span class="bad">cannot be packaged</span><ul>${problems.map((p) => `<li>${escapeHtml(p)}</li>`).join('')}</ul>`;
      return `<tr><td><code>${escapeHtml(state.slug)}</code></td><td>${escapeHtml(state.id || '')}</td><td>${status}</td></tr>`;
    })
    .join('');
  const urls = addresses.map((a) => `<li><code>${escapeHtml(a.url)}</code> ${escapeHtml(a.note)}</li>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<title>Open Mini Apps dev server</title><style>
body{font:15px/1.5 -apple-system,system-ui,sans-serif;max-width:880px;margin:32px auto;padding:0 16px;color:#111}
code{background:#f2f2f2;padding:1px 4px;border-radius:4px}td{padding:6px 12px 6px 0;vertical-align:top}
.ok{color:#0a7c2f;font-weight:600}.bad{color:#b42318;font-weight:600}ul{margin:4px 0;padding-left:18px}
@media(prefers-color-scheme:dark){body{background:#111;color:#eee}code{background:#222}}
</style></head><body><h1>Open Mini Apps dev server</h1>
<p>In the host app, turn on developer mode and enter one of these addresses (details in docs/host-developer-mode.md):</p>
<ul>${urls}</ul><p>Revision <code>${doc.revision}</code>. This page does not refresh itself.</p>
<table><thead><tr><th align="left">Folder</th><th align="left">App id</th><th align="left">Status</th></tr></thead><tbody>${rows}</tbody></table>
</body></html>`;
}

/** Addresses a phone, a simulator or an emulator can use to reach this computer. */
function addressesFor(port, bindHost) {
  const list = [{ url: `http://localhost:${port}`, note: 'iOS Simulator; Android over USB after adb reverse' }];
  if (bindHost === '127.0.0.1' || bindHost === 'localhost') return list;
  list.push({ url: `http://10.0.2.2:${port}`, note: 'Android Emulator' });
  const name = os.hostname();
  if (name) list.push({ url: `http://${name.endsWith('.local') ? name : `${name}.local`}:${port}`, note: 'iPhone on the same Wi-Fi' });
  for (const addresses of Object.values(os.networkInterfaces())) {
    for (const address of addresses || []) {
      if (address.family === 'IPv4' && !address.internal) list.push({ url: `http://${address.address}:${port}`, note: 'iPhone on the same Wi-Fi' });
    }
  }
  return list;
}

function createDevServer({ slugs = null, paths = platform.pathsFor(), quiet = false } = {}) {
  const builds = new DevBuilds({ paths, slugs });
  builds.folders(); // fail early on an unknown slug
  const waiting = new Set();
  let lastRevision = builds.revision();
  let addresses = [];

  // One watcher for every long poll: answers them all when the revision moves.
  const timer = setInterval(() => {
    if (!waiting.size) return;
    let revision;
    try {
      revision = builds.revision();
    } catch {
      return;
    }
    if (revision === lastRevision) return;
    lastRevision = revision;
    for (const waiter of [...waiting]) waiter(revision);
  }, WATCH_INTERVAL_MS);
  timer.unref();

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    const remote = (req.socket.remoteAddress || '').replace(/^::ffff:/, '');
    try {
      if (req.method === 'POST' && pathname === `${BASE}log`) {
        let size = 0;
        const chunks = [];
        req.on('data', (chunk) => {
          size += chunk.length;
          if (size <= MAX_LOG_BYTES) chunks.push(chunk);
        });
        req.on('end', () => {
          if (size > MAX_LOG_BYTES) return send(res, 413, { error: 'too large' });
          try {
            const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            (Array.isArray(body) ? body : [body]).slice(0, 100).forEach((entry) => printLog(entry || {}, remote));
            send(res, 204, '');
          } catch {
            send(res, 400, { error: 'expected JSON' });
          }
        });
        return;
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });

      if (pathname === '/' || pathname === '/index.html') {
        return send(res, 200, statusPage(devCatalog(builds), addresses), { 'Content-Type': 'text/html; charset=utf-8' });
      }
      if (pathname === `${BASE}catalog.json`) {
        const doc = devCatalog(builds);
        if (!quiet) console.log(`${remote} fetched the dev catalog (${doc.catalog.apps.length} apps, ${doc.problems.length} with problems)`);
        return send(res, 200, doc);
      }
      if (pathname === `${BASE}changes`) {
        const since = url.searchParams.get('since') || '';
        const current = builds.revision();
        lastRevision = current;
        if (current !== since) return send(res, 200, { revision: current });
        let done = false;
        const finish = (revision) => {
          if (done) return;
          done = true;
          waiting.delete(finish);
          clearTimeout(timeout);
          send(res, 200, { revision });
        };
        const timeout = setTimeout(() => finish(current), LONG_POLL_MS);
        waiting.add(finish);
        req.on('close', () => {
          done = true;
          waiting.delete(finish);
          clearTimeout(timeout);
        });
        return;
      }
      const match = pathname.startsWith(`${BASE}apps/`) && pathname.slice(`${BASE}apps/`.length).match(/^([a-z][a-z0-9-]{1,30})\/(package\.zip|web\/(.*))$/);
      if (match) {
        const [, slug, kind, rest] = match;
        if (!builds.folders().includes(slug)) return send(res, 404, { error: `no app folder ${slug}` });
        const entry = builds.build(slug);
        if (entry.problems.length) return send(res, 422, { error: `${slug} cannot be packaged`, problems: entry.problems });
        if (kind === 'package.zip') {
          const wanted = url.searchParams.get('sha256');
          if (wanted && wanted !== entry.build.sha256) {
            return send(res, 409, { error: 'the sources changed since the catalog was read; fetch it again', sha256: entry.build.sha256 });
          }
          if (!quiet) console.log(`${remote} downloaded ${slug} (${entry.build.size} bytes, sha256 ${entry.build.sha256.slice(0, 12)}…)`);
          return send(res, 200, entry.build.zip, { 'Content-Type': 'application/zip', ETag: `"${entry.build.sha256}"` });
        }
        let rel = rest || entry.manifest.entry;
        if (rel.endsWith('/')) rel += 'index.html';
        const data = entry.files.get(rel);
        if (!data) return send(res, 404, `Not in the package: ${rel}`, { 'Content-Type': 'text/plain; charset=utf-8' });
        return send(res, 200, data, {
          'Content-Type': MIME_TYPES[extensionOf(rel)] || 'application/octet-stream',
          'Content-Security-Policy': runtimeCsp(entry.manifest.network),
        });
      }
      return send(res, 404, { error: 'not found' });
    } catch (error) {
      return send(res, 500, { error: problemLines(error).join('\n') });
    }
  });
  server.on('close', () => clearInterval(timer));
  server.builds = builds;
  server.setAddresses = (list) => {
    addresses = list;
  };
  return server;
}

function serve({ slugs = null, port = 4310, host = '0.0.0.0' } = {}) {
  const server = createDevServer({ slugs });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => {
      const addresses = addressesFor(server.address().port, host);
      server.setAddresses(addresses);
      const doc = devCatalog(server.builds);
      console.log(`Open Mini Apps dev server: ${doc.catalog.apps.length} apps ready${doc.problems.length ? `, ${doc.problems.length} with problems` : ''}.`);
      console.log('In the host app: Settings → Mini-App Developer → Server, then one of:');
      for (const address of addresses) console.log(`  ${address.url.padEnd(42)} ${address.note}`);
      console.log(`Android over USB: adb reverse tcp:${server.address().port} tcp:${server.address().port}, then use the localhost address.`);
      for (const problem of doc.problems) {
        console.log(`  ✗ ${problem.slug}: ${problem.messages.join('\n      ')}`);
      }
      console.log('Edits reload in the host while an app is open. Console output from the app appears below. Ctrl+C to stop.');
      resolve(server);
    });
  });
}

module.exports = { BASE, FORMAT, FORMAT_VERSION, DevBuilds, addressesFor, createDevServer, devCatalog, exportDevCatalog, serve };
