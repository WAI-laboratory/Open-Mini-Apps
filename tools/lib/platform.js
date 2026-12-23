/**
 * Build, publish and verify mini-apps. The CLI in ../cli.js is a thin wrapper.
 *
 * Source of truth:
 *   apps/<slug>/miniapp.json  what the app is (edited by hand)
 *   releases.json             what has been published (written by publish)
 * Everything in public/mini-apps/v1 is generated from those two and committed,
 * and served as static files (see wrangler.jsonc and docs/deploy.md).
 */

const fs = require('fs');
const path = require('path');
const {
  CATEGORIES,
  CONTRACT_VERSION,
  ContractError,
  PACKAGE_LIMITS,
  PACKAGE_MANIFEST,
  compareSemver,
  extensionOf,
  packageManifestFor,
  pathProblem,
  validateCatalogPayload,
  validatePackageManifest,
  validateSourceManifest,
} = require('./contract');
const { readPackage, writeZip } = require('./zip');
const { loadSigningKeys, openEnvelope, sha256Hex, signPayload } = require('./signing');
const config = require('./config');

const ROOT = path.resolve(__dirname, '..', '..');
const SITE_ORIGIN = config.origin;
/** Where people report a problem with a mini-app (Guideline 4.7.1). */
const SUPPORT_EMAIL = config.supportEmail;

function pathsFor(root = ROOT) {
  return {
    root,
    apps: path.join(root, 'apps'),
    kit: path.join(root, 'kit'),
    ledger: path.join(root, 'releases.json'),
    trustedKeys: path.join(root, 'contract', 'trusted-keys.json'),
    publicDir: path.join(root, 'public', 'mini-apps', 'v1'),
    catalog: path.join(root, 'public', 'mini-apps', 'v1', 'catalog.json'),
  };
}

const readJSON = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const writeJSON = (file, value) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
};

function walk(dir, base = dir) {
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      const full = path.join(dir, entry.name);
      if (entry.name === '.DS_Store') return [];
      if (entry.isSymbolicLink()) throw new ContractError(`Symlinks are not allowed in mini-app sources: ${full}`);
      if (entry.isDirectory()) return walk(full, base);
      return [path.relative(base, full).split(path.sep).join('/')];
    })
    .sort();
}

// MARK: - Sources

function listSources(paths = pathsFor()) {
  if (!fs.existsSync(paths.apps)) return [];
  return fs
    .readdirSync(paths.apps, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => loadSource(entry.name, paths));
}

function loadSource(slug, paths = pathsFor()) {
  const dir = path.join(paths.apps, slug);
  const file = path.join(dir, 'miniapp.json');
  if (!fs.existsSync(file)) throw new ContractError(`apps/${slug} has no miniapp.json`);
  const manifest = validateSourceManifest(readJSON(file), { slugFromFolder: slug });
  return { slug, dir, manifest };
}

// MARK: - Offline completeness

const HTML_REF = /\b(src|href)\s*=\s*["']([^"']+)["']/gi;
const JS_IMPORT = /(?:\bimport\s*(?:[\w*{}\s,]+\s*from\s*)?|\bimport\s*\(\s*|\bexport\s*[\w*{}\s,]+\s*from\s*)["']([^"']+)["']/g;
const CSS_URL = /url\(\s*["']?([^"')]+)["']?\s*\)/gi;
const CSS_IMPORT = /@import\s+["']([^"']+)["']/gi;

/**
 * Static checks that keep a package self-contained and compatible with the
 * runtime CSP: no inline scripts or handlers, no remote code, styles or fonts,
 * no root-absolute paths, and every relative reference resolves to a file in
 * the package.
 */
function checkPackageFiles(files, manifest) {
  const problems = [];
  const names = new Set(files.map((file) => file.path));
  const resolve = (from, ref) => {
    const clean = ref.split('#')[0].split('?')[0];
    if (!clean) return null;
    const joined = path.posix.normalize(path.posix.join(path.posix.dirname(from), clean));
    return joined;
  };
  const checkRef = (from, ref, { allowExternalLink = false } = {}) => {
    if (/^(data|blob|mailto|tel):/i.test(ref) || ref.startsWith('#')) return;
    if (/^[a-z][a-z0-9+.-]*:/i.test(ref) || ref.startsWith('//')) {
      if (!allowExternalLink) problems.push(`${from}: remote resource ${ref} (packages must be self-contained)`);
      return;
    }
    if (ref.startsWith('/')) {
      problems.push(`${from}: root-absolute path ${ref} breaks when the app is served from a sub-path; use a relative path`);
      return;
    }
    const target = resolve(from, ref);
    if (target === null) return;
    if (target.startsWith('..') || !names.has(target)) problems.push(`${from}: ${ref} does not resolve to a file in the package`);
  };

  for (const file of files) {
    const ext = extensionOf(file.path);
    if (ext === 'html') {
      const text = file.data.toString('utf8');
      if (/<script\b(?![^>]*\bsrc\s*=)[^>]*>\s*\S/i.test(text)) problems.push(`${file.path}: inline <script> is blocked by the runtime CSP`);
      if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(text)) problems.push(`${file.path}: inline event handlers are blocked by the runtime CSP`);
      if (/<(iframe|object|embed)\b/i.test(text)) problems.push(`${file.path}: frames and plug-ins are not allowed`);
      if (/<base\b/i.test(text)) problems.push(`${file.path}: <base> is not allowed`);
      for (const match of text.matchAll(HTML_REF)) {
        const tagStart = text.lastIndexOf('<', match.index);
        const tag = text.slice(tagStart + 1, tagStart + 6).toLowerCase();
        checkRef(file.path, match[2], { allowExternalLink: tag.startsWith('a ') || tag.startsWith('a\n') });
      }
    } else if (ext === 'js' || ext === 'mjs') {
      const text = file.data.toString('utf8');
      for (const match of text.matchAll(JS_IMPORT)) checkRef(file.path, match[1]);
      if (/\beval\s*\(|\bnew\s+Function\s*\(/.test(text)) problems.push(`${file.path}: eval and new Function are blocked by the runtime CSP`);
    } else if (ext === 'css') {
      const text = file.data.toString('utf8');
      for (const match of text.matchAll(CSS_URL)) checkRef(file.path, match[1]);
      for (const match of text.matchAll(CSS_IMPORT)) checkRef(file.path, match[1]);
    }
  }
  if (!names.has(manifest.entry)) problems.push(`entry ${manifest.entry} is missing`);
  if (manifest.widget && !names.has(manifest.widget.entry)) problems.push(`widget entry ${manifest.widget.entry} is missing`);
  return problems;
}

// MARK: - Build

/**
 * Builds the files and the package for one app version. Nothing is written
 * to disk; publish decides where the bytes go.
 */
function buildApp(source, paths = pathsFor()) {
  const { manifest, dir } = source;
  if (manifest.executionMode !== 'packaged-web') {
    return { manifest, packageManifest: packageManifestFor({ ...manifest, entry: 'index.html' }), remote: true };
  }
  const srcDir = path.join(dir, 'src');
  const files = [];
  for (const rel of walk(srcDir)) {
    if (rel === PACKAGE_MANIFEST) throw new ContractError(`${source.slug}/src must not contain ${PACKAGE_MANIFEST}; it is generated`);
    files.push({ path: rel, data: fs.readFileSync(path.join(srcDir, rel)) });
  }
  for (const rel of walk(paths.kit)) {
    if (rel.endsWith('.md') || rel.includes('.test.')) continue;
    files.push({ path: `kit/${rel}`, data: fs.readFileSync(path.join(paths.kit, rel)) });
  }
  const icon = path.join(dir, 'icon.svg');
  if (fs.existsSync(icon)) files.push({ path: 'icon.svg', data: fs.readFileSync(icon) });
  const packageManifest = packageManifestFor(manifest);
  files.push({ path: PACKAGE_MANIFEST, data: Buffer.from(`${JSON.stringify(packageManifest, null, 2)}\n`) });

  const problems = files.map((file) => pathProblem(file.path)).filter(Boolean);
  problems.push(...checkPackageFiles(files, packageManifest));
  if (problems.length) throw new ContractError(`${source.slug} cannot be packaged`, problems);

  files.sort((a, b) => (a.path < b.path ? -1 : 1));
  const zip = writeZip(files);
  const unpackedSize = files.reduce((total, file) => total + file.data.length, 0);
  if (zip.length > PACKAGE_LIMITS.maxPackageBytes) throw new ContractError(`${source.slug} package is ${zip.length} bytes; the limit is ${PACKAGE_LIMITS.maxPackageBytes}`);
  // Round-trip through the strict reader so build never emits what a client would refuse.
  readPackage(zip);
  const warningBytes = manifest.category === 'games' ? PACKAGE_LIMITS.warnGamePackageBytes : PACKAGE_LIMITS.warnPackageBytes;
  return {
    manifest,
    packageManifest,
    files,
    fileHashes: Object.fromEntries(files.map((file) => [file.path, sha256Hex(file.data)])),
    zip,
    sha256: sha256Hex(zip),
    size: zip.length,
    unpackedSize,
    warnings: zip.length > warningBytes
      ? [`${source.slug} package is ${zip.length} bytes. Recommended maximum is ${warningBytes / (1024 * 1024)} MiB.`]
      : [],
  };
}

// MARK: - Ledger and catalog

function emptyLedger() {
  return { schemaVersion: CONTRACT_VERSION, catalog: { sequence: 0, contentSha256: null }, apps: {}, revocations: [], revokedKeys: [] };
}

function loadLedger(paths = pathsFor()) {
  return fs.existsSync(paths.ledger) ? readJSON(paths.ledger) : emptyLedger();
}

const releaseDir = (id, version) => `apps/${id}/${version}`;

function isRevoked(ledger, id, version) {
  return ledger.revocations.some((r) => r.id === id && (r.versions.includes('*') || r.versions.includes(version)));
}

function latestRelease(ledger, id, { includeRevoked = false } = {}) {
  const releases = (ledger.apps[id] && ledger.apps[id].releases) || [];
  return releases
    .filter((release) => includeRevoked || !isRevoked(ledger, id, release.version))
    .sort((a, b) => compareSemver(b.version, a.version))[0];
}

function listingFor(source, release) {
  const m = source.manifest;
  const base = releaseDir(m.id, release.version);
  const listing = {
    id: m.id,
    slug: m.slug,
    version: release.version,
    name: m.name,
    subtitle: m.subtitle,
    description: m.description,
    releaseNotes: release.releaseNotes,
    category: m.category,
    tags: m.tags,
    icon: { symbol: m.icon.symbol, tint: m.icon.tint, ...(release.icon ? { url: release.icon } : {}) },
    screenshots: release.screenshots || [],
    executionMode: release.executionMode,
    offline: release.manifest.offline,
    runtime: release.manifest.runtime,
    ...(release.manifest.minimumHostVersion ? { minimumHostVersion: release.manifest.minimumHostVersion } : {}),
    ...(release.manifest.hostVersions ? { hostVersions: release.manifest.hostVersions } : {}),
    ...(m.hosts ? { hosts: m.hosts } : {}),
    // Fixed per version, like entry: hosts refuse a package whose manifest disagrees.
    ...(release.manifest.widget ? { widget: release.manifest.widget } : {}),
    network: release.manifest.network,
    permissions: release.manifest.permissions,
    canonicalUrl: `${SITE_ORIGIN}/mini-apps/${m.slug}`,
    ageRating: m.ageRating,
    privacy: m.privacy,
    status: m.status === 'deprecated' ? 'deprecated' : 'published',
    publishedAt: release.publishedAt,
  };
  if (release.executionMode === 'packaged-web') {
    listing.package = { url: `${base}/package.zip`, ...release.package };
    listing.webUrl = `${base}/web/${release.manifest.entry}`;
  } else {
    listing.remote = { url: release.remote.url };
    listing.webUrl = release.remote.url;
  }
  return listing;
}

/** The catalog content without `sequence` and `generatedAt`, which only change when the content does. */
function composeCatalogContent(ledger, sources) {
  const apps = sources
    .filter((source) => ['published', 'deprecated'].includes(source.manifest.status))
    .map((source) => {
      const release = latestRelease(ledger, source.manifest.id);
      return release ? listingFor(source, release) : null;
    })
    .filter(Boolean)
    .sort((a, b) => (a.slug < b.slug ? -1 : 1));
  return {
    schemaVersion: CONTRACT_VERSION,
    categories: Object.entries(CATEGORIES).map(([id, name]) => ({ id, name })),
    apps,
    revocations: ledger.revocations,
    revokedKeys: ledger.revokedKeys || [],
    support: { email: SUPPORT_EMAIL },
  };
}

const contentHash = (content) => sha256Hex(Buffer.from(JSON.stringify(content)));

const loadTrustedKeys = (paths) => readJSON(paths.trustedKeys).keys;

/**
 * Whether catalog.json on disk is the one the ledger describes: it verifies
 * with a trusted key, carries the ledger's sequence and signs `hash`.
 */
function catalogOnDiskMatches(paths, ledger, hash, trusted) {
  if (!fs.existsSync(paths.catalog)) return false;
  try {
    const { payload } = openEnvelope(readJSON(paths.catalog), trusted);
    const { sequence, generatedAt, ...signed } = payload;
    void generatedAt;
    return sequence === ledger.catalog.sequence && contentHash(signed) === hash;
  } catch {
    return false;
  }
}

/**
 * Signs and writes catalog.json when its content changed, or when the file on
 * disk does not verify with a trusted key (for example after signing with the
 * wrong key). The candidate is verified against trusted-keys.json before it
 * replaces anything, so a bad signature never reaches catalog.json.
 *
 * releases.json is written whenever it changed, independent of the catalog:
 * an unlisted app's new release changes the ledger but not the catalog.
 * Returns the sequence number now on disk.
 */
function updateCatalog({ paths = pathsFor(), ledger, sources, keys, now = new Date() }) {
  const content = composeCatalogContent(ledger, sources);
  const hash = contentHash(content);
  const trusted = loadTrustedKeys(paths);
  const saveLedger = () => {
    const onDisk = fs.existsSync(paths.ledger) ? fs.readFileSync(paths.ledger, 'utf8') : null;
    if (onDisk !== `${JSON.stringify(ledger, null, 2)}\n`) writeJSON(paths.ledger, ledger);
  };
  if (ledger.catalog.contentSha256 === hash && catalogOnDiskMatches(paths, ledger, hash, trusted)) {
    saveLedger();
    return { sequence: ledger.catalog.sequence, changed: false };
  }
  const sequence = ledger.catalog.sequence + 1;
  const payload = { schemaVersion: CONTRACT_VERSION, sequence, generatedAt: now.toISOString(), ...content };
  validateCatalogPayload(payload);
  const envelope = signPayload(Buffer.from(`${JSON.stringify(payload, null, 2)}\n`, 'utf8'), keys);
  try {
    const opened = openEnvelope(envelope, trusted);
    if (opened.payload.sequence !== sequence) throw new ContractError('the signed payload is not the one composed');
  } catch (error) {
    throw new ContractError(
      `The new catalog does not verify with contract/trusted-keys.json (${error.message}). ` +
        'Nothing was replaced; sign with a trusted key.',
    );
  }
  writeJSON(paths.catalog, envelope);
  for (const listing of payload.apps) writeJSON(path.join(paths.publicDir, 'apps', listing.id, 'app.json'), listing);
  ledger.catalog = { sequence, contentSha256: hash };
  saveLedger();
  return { sequence, changed: true };
}

// MARK: - Publish

function writeImmutable(file, data) {
  if (fs.existsSync(file)) {
    if (!fs.readFileSync(file).equals(data)) throw new ContractError(`${file} already exists with different bytes; published files never change`);
    return;
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
}

function publish({ slugs, paths = pathsFor(), keys = loadSigningKeys(), now = new Date(), log = () => undefined }) {
  if (!keys.length) throw new ContractError('No signing keys. Run `npm run miniapps -- keygen` first, or set MINIAPPS_SIGNING_KEYS.');
  const ledger = loadLedger(paths);
  const sources = listSources(paths);
  const chosen = slugs && slugs.length ? sources.filter((s) => slugs.includes(s.slug)) : sources.filter((s) => s.manifest.status !== 'draft');
  if (slugs && slugs.length && chosen.length !== slugs.length) throw new ContractError(`Unknown app: ${slugs.filter((s) => !sources.some((x) => x.slug === s)).join(', ')}`);

  for (const source of chosen) {
    const m = source.manifest;
    if (m.status === 'draft') throw new ContractError(`${m.slug} is a draft; set status to "published" or "unlisted" first`);
    const appEntry = (ledger.apps[m.id] = ledger.apps[m.id] || { slug: m.slug, releases: [] });
    if (appEntry.slug !== m.slug) throw new ContractError(`${m.id} was published as "${appEntry.slug}"; slugs are permanent`);
    const other = Object.entries(ledger.apps).find(([id, app]) => id !== m.id && app.slug === m.slug);
    if (other) throw new ContractError(`slug "${m.slug}" already belongs to ${other[0]}`);

    const build = buildApp(source, paths);
    build.warnings && build.warnings.forEach((w) => log(`warning: ${w}`));
    const existing = appEntry.releases.find((r) => r.version === m.version);
    if (existing) {
      const same = build.remote
        ? existing.remote && existing.remote.url === m.remote.url
        : existing.package.sha256 === build.sha256 || JSON.stringify(existing.fileHashes) === JSON.stringify(build.fileHashes);
      if (!same) throw new ContractError(`${m.slug} ${m.version} is already published with different content. Bump "version" in miniapp.json.`);
      log(`${m.slug} ${m.version} is already published; nothing to do`);
      continue;
    }
    const latest = latestRelease(ledger, m.id, { includeRevoked: true });
    if (latest && compareSemver(m.version, latest.version) <= 0) {
      throw new ContractError(`${m.slug} ${m.version} is not newer than the published ${latest.version}`);
    }

    const base = path.join(paths.publicDir, ...releaseDir(m.id, m.version).split('/'));
    const release = {
      version: m.version,
      publishedAt: now.toISOString(),
      executionMode: m.executionMode,
      manifest: build.packageManifest,
      releaseNotes: m.releaseNotes,
      screenshots: [],
    };
    // Packages and their web copies are written before the catalog that names them.
    if (!build.remote) {
      writeImmutable(path.join(base, 'package.zip'), build.zip);
      for (const file of build.files) writeImmutable(path.join(base, 'web', ...file.path.split('/')), file.data);
      release.package = { size: build.size, sha256: build.sha256, unpackedSize: build.unpackedSize, files: build.files.length };
      release.fileHashes = build.fileHashes;
      if (build.files.some((file) => file.path === 'icon.svg')) release.icon = `${releaseDir(m.id, m.version)}/web/icon.svg`;
    } else {
      release.remote = { url: m.remote.url };
    }
    const shotsDir = path.join(source.dir, 'screenshots');
    for (const name of walk(shotsDir).filter((n) => /\.(png|webp|jpg)$/i.test(n) && !n.includes('/'))) {
      writeImmutable(path.join(base, 'screenshots', name), fs.readFileSync(path.join(shotsDir, name)));
      release.screenshots.push(`${releaseDir(m.id, m.version)}/screenshots/${name}`);
    }
    appEntry.releases.push(release);
    log(`published ${m.slug} ${m.version}${build.remote ? ' (remote)' : ` (${build.size} bytes, ${build.files.length} files)`}`);
  }
  const result = updateCatalog({ paths, ledger, sources, keys, now });
  log(result.changed ? `catalog signed as sequence ${result.sequence}` : `catalog unchanged at sequence ${result.sequence}`);
  return result;
}

function revoke({ id, versions, reason, paths = pathsFor(), keys = loadSigningKeys(), now = new Date(), log = () => undefined }) {
  const ledger = loadLedger(paths);
  if (!ledger.apps[id]) throw new ContractError(`${id} has never been published`);
  if (!Array.isArray(versions) || versions.length === 0) throw new ContractError('Name the versions to revoke, or *');
  const published = ledger.apps[id].releases.map((release) => release.version);
  const unknown = versions.filter((version) => version !== '*' && !published.includes(version));
  if (unknown.length) {
    throw new ContractError(`${id} has no published ${unknown.join(', ')} (published: ${published.join(', ') || 'none'}); nothing was revoked`);
  }
  ledger.revocations.push({ id, versions, reason: { en: reason }, revokedAt: now.toISOString() });
  const result = updateCatalog({ paths, ledger, sources: listSources(paths), keys, now });
  const serving = latestRelease(ledger, id);
  log(
    `revoked ${id} ${versions.join(', ')}; catalog sequence ${result.sequence}; ` +
      (serving ? `now offering ${serving.version}` : 'no version is offered now'),
  );
  return { ...result, serving: serving ? serving.version : null };
}

// MARK: - Verify

/**
 * Checks everything a deploy depends on without needing a private key.
 * Returns { errors, notes }.
 */
function verify({ paths = pathsFor() } = {}) {
  const errors = [];
  const notes = [];
  const attempt = (label, fn) => {
    try {
      return fn();
    } catch (error) {
      errors.push(`${label}: ${error.message}`);
      return undefined;
    }
  };

  const sources = attempt('sources', () => listSources(paths)) || [];
  const ledger = loadLedger(paths);
  const trusted = attempt('trusted keys', () => readJSON(paths.trustedKeys).keys) || [];

  if (Object.keys(ledger.apps).length > 0) {
    const opened = attempt('catalog', () => openEnvelope(readJSON(paths.catalog), trusted));
    if (opened) {
      attempt('catalog payload', () => validateCatalogPayload(opened.payload));
      if (opened.payload.sequence !== ledger.catalog.sequence) errors.push(`catalog sequence ${opened.payload.sequence} differs from releases.json ${ledger.catalog.sequence}`);
      const content = composeCatalogContent(ledger, sources);
      if (contentHash(content) !== ledger.catalog.contentSha256) {
        errors.push('catalog.json is out of date with miniapp.json or releases.json; run `npm run miniapps -- catalog`');
      }
      const { sequence, generatedAt, ...signedContent } = opened.payload;
      void sequence;
      void generatedAt;
      if (contentHash(signedContent) !== ledger.catalog.contentSha256) errors.push('the signed catalog does not match releases.json');
    }
  }

  for (const [id, app] of Object.entries(ledger.apps)) {
    for (const release of app.releases) {
      if (release.executionMode !== 'packaged-web') continue;
      const label = `${id} ${release.version}`;
      const base = path.join(paths.publicDir, ...releaseDir(id, release.version).split('/'));
      const zipFile = path.join(base, 'package.zip');
      if (!fs.existsSync(zipFile)) {
        errors.push(`${label}: package.zip is missing`);
        continue;
      }
      const zip = fs.readFileSync(zipFile);
      if (zip.length !== release.package.size || sha256Hex(zip) !== release.package.sha256) errors.push(`${label}: package bytes changed after publishing`);
      const files = attempt(label, () => readPackage(zip));
      if (!files) continue;
      const manifestFile = files.find((f) => f.path === PACKAGE_MANIFEST);
      const manifest = manifestFile && attempt(`${label} manifest`, () => validatePackageManifest(JSON.parse(manifestFile.data.toString('utf8'))));
      if (!manifest || JSON.stringify(manifest) !== JSON.stringify(release.manifest) || manifest.id !== id) errors.push(`${label}: package manifest does not match the release`);
      const webFiles = walk(path.join(base, 'web'));
      if (JSON.stringify(webFiles) !== JSON.stringify(files.map((f) => f.path).sort())) errors.push(`${label}: web/ does not mirror the package`);
      for (const file of files) {
        if (release.fileHashes[file.path] !== sha256Hex(file.data)) errors.push(`${label}: ${file.path} hash differs from releases.json`);
        const web = path.join(base, 'web', ...file.path.split('/'));
        if (fs.existsSync(web) && !fs.readFileSync(web).equals(file.data)) errors.push(`${label}: web/${file.path} differs from the package`);
      }
    }
  }

  for (const source of sources) {
    const m = source.manifest;
    const latest = latestRelease(ledger, m.id, { includeRevoked: true });
    if (!latest) {
      notes.push(`${m.slug} ${m.version} has not been published`);
      attempt(`${m.slug} build`, () => buildApp(source, paths));
      continue;
    }
    const order = compareSemver(m.version, latest.version);
    if (order < 0) errors.push(`${m.slug}: miniapp.json version ${m.version} is older than the published ${latest.version}`);
    if (order > 0) {
      notes.push(`${m.slug} ${m.version} is ready to publish (published: ${latest.version})`);
      attempt(`${m.slug} build`, () => buildApp(source, paths));
      continue;
    }
    const build = attempt(`${m.slug} build`, () => buildApp(source, paths));
    if (build && !build.remote) {
      const changed = Object.keys({ ...build.fileHashes, ...latest.fileHashes }).filter((file) => build.fileHashes[file] !== latest.fileHashes[file]);
      if (changed.length) errors.push(`${m.slug}: files changed since ${m.version} was published (${changed.slice(0, 5).join(', ')}). Bump the version and publish.`);
      if (JSON.stringify(build.packageManifest) !== JSON.stringify(latest.manifest)) errors.push(`${m.slug}: runtime fields changed since ${m.version} was published. Bump the version.`);
    }
  }

  const appsDir = path.join(paths.publicDir, 'apps');
  if (fs.existsSync(appsDir)) {
    for (const id of fs.readdirSync(appsDir)) {
      if (id === '.DS_Store') continue;
      if (!ledger.apps[id]) errors.push(`public/mini-apps/v1/apps/${id} is not in releases.json`);
      else {
        for (const version of fs.readdirSync(path.join(appsDir, id))) {
          if (version === 'app.json' || version === '.DS_Store') continue;
          if (!ledger.apps[id].releases.some((r) => r.version === version)) errors.push(`public/mini-apps/v1/apps/${id}/${version} is not in releases.json`);
        }
      }
    }
  }
  return { errors, notes };
}

module.exports = {
  ROOT,
  SITE_ORIGIN,
  buildApp,
  checkPackageFiles,
  composeCatalogContent,
  emptyLedger,
  latestRelease,
  listSources,
  loadLedger,
  loadSource,
  pathsFor,
  publish,
  readJSON,
  revoke,
  updateCatalog,
  verify,
  walk,
  writeJSON,
};
