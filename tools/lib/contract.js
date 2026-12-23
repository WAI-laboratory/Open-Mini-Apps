/**
 * The mini-app contract shared by this repository (publisher) and the host apps.
 *
 * The human-readable spec is contract/README.md. The JSON Schemas in
 * contract/ describe the same shapes for other tools. Snapnote's
 * Swift decoder mirrors these rules (MiniAppContract.swift) and both sides run
 * the fixtures in contract/fixtures, so a change here needs the same
 * change there.
 */

const CONTRACT_VERSION = 1;
const RUNTIME_VERSION = 6;
/**
 * Runtime 2 added declared native media operations; runtime 3 adds host UI
 * operations and events; runtime 4 adds files, sharing, haptics, clipboard
 * reads, app storage, printing, calendar and maps handoff, and a device-owner check;
 * runtime 5 adds device operations: location, local reminders, code and document
 * scanning, text recognition, speech, contact picking, the torch and motion sensors;
 * runtime 6 adds input and handoff operations: launch context and app links, opening
 * another mini-app, picking existing files, recording audio and transcribing it on device.
 */
const MEDIA_RUNTIME = 2;
const HOST_UI_RUNTIME = 3;
const DATA_RUNTIME = 4;
const DEVICE_RUNTIME = 5;
const INPUT_RUNTIME = 6;

/** The envelope `format` and the string prepended to the payload before signing. */
const ENVELOPE_FORMAT = 'snapnote-miniapp-catalog';
const SIGNING_CONTEXT = 'snapnote-miniapp-catalog/v1\n';

const EXECUTION_MODES = ['packaged-web', 'remote-web'];
const OFFLINE_LEVELS = ['full', 'partial', 'none'];
const LISTING_STATUSES = ['published', 'deprecated'];
const SOURCE_STATUSES = ['draft', 'published', 'deprecated', 'unlisted'];
const AGE_RATINGS = ['4+', '9+', '13+', '16+', '18+'];
/**
 * Widget sizes a host can show above its tools. The host picks the height:
 * Snapnote draws `small` 120 pt and `medium` 164 pt tall, full width. A host
 * that does not know a size skips the widget.
 */
const WIDGET_SIZES = ['small', 'medium'];
/**
 * Apps that host mini-apps. A listing's `hosts` limits where it is offered and
 * `hostVersions` sets each host's minimum version. `minimumHostVersion` is the
 * Snapnote iOS minimum: Snapnote 8.14.0 reads only that field and ignores
 * `hosts`, so it stays the legacy alias of `hostVersions["snapnote-ios"]`.
 */
const ANDROID_HOST = 'openminiapp-android';
const HOSTS = ['snapnote-ios', ANDROID_HOST];
const LEGACY_HOST = 'snapnote-ios';
const HOST_ID = /^[a-z][a-z0-9]*(-[a-z0-9]+)*$/;
/**
 * The first Snapnote iOS version that reads `hosts`. An app not offered to
 * Snapnote must require at least this, or 8.14.0 (which ignores `hosts`) installs it.
 */
const HOSTS_AWARE_LEGACY_VERSION = '8.14.1';
/** The first Snapnote build that implements Runtime 4; a runtime 4 app must require it. */
const DATA_HOST_VERSION = '8.14.2';
/**
 * The first Snapnote build (8.15.0) and the first OpenMiniApp Android build (1.4.0)
 * that implement Runtime 5; a runtime 5 app must require them for the hosts it lists.
 */
const DEVICE_HOST_VERSION = '8.15.0';
const ANDROID_DEVICE_HOST_VERSION = '1.4.0';
/**
 * The first Snapnote build (8.16.0) and the first OpenMiniApp Android build (1.5.0)
 * that implement Runtime 6; a runtime 6 app must require them for the hosts it lists.
 */
const INPUT_HOST_VERSION = '8.16.0';
const ANDROID_INPUT_HOST_VERSION = '1.5.0';
/**
 * Origins a remote-web app may load from. Must match MiniAppKit's
 * `MiniAppPlatformConfig.production.remoteOrigins`: iOS refuses any other origin,
 * so a listing outside this list would install nowhere.
 */
const REMOTE_ORIGINS = [require('./config').origin];
const MEDIA_PERMISSIONS = [
  'media.pick', 'media.preview', 'image.resize', 'image.convert', 'video.trim',
  'media.saveToLibrary', 'share.open',
];
/**
 * Runtime 3 host UI operations (docs/native-host-ui-bridge.md). None of them reads
 * personal data, so they do not carry the media constraints; a runtime 3 app that
 * also declares media operations follows the runtime 2 rules too.
 */
const HOST_UI_PERMISSIONS = [
  'screen.keepAwake', 'screen.brightness', 'screen.orientation',
  'ui.navigation', 'ui.dialogs', 'links.compose', 'clipboard.write',
];
/**
 * Runtime 4 data operations (docs/native-data-bridge.md): files the app
 * generated, the system share sheet, haptics, clipboard reads, app-scoped
 * local or secure storage, printing, handing an event to the system calendar
 * editor or a point to the maps app, and a device-owner check that returns
 * only success or failure. None of them reads personal data, so they do not
 * carry the media constraints; an app that also declares a media operation
 * follows the runtime 2 rules too.
 */
const DATA_PERMISSIONS = [
  'files.export', 'files.open', 'share.compose', 'haptics.play',
  'clipboard.read', 'storage.local', 'storage.secure',
  'files.print', 'calendar.compose', 'maps.open', 'auth.biometric',
  'camera.capture', 'media.read',
];
/**
 * Runtime 5 device operations (docs/native-device-bridge.md): the device's
 * location once or as a watch, local reminders, scanning a QR code or barcode and
 * a document, text recognition in an image, speaking text, picking one contact,
 * the torch and motion sensors. Only location and reminders show the host's
 * consent sheet (before their system permission); scanners, text recognition and
 * contacts rely on the person's own scan or pick, and torch, speech and sensors
 * need no consent. None carries the media rules except the two that expose the
 * content of photos and documents, listed in CAPTURE_PERMISSIONS.
 * Location, contacts, scanning codes, reminders, speech, torch and sensors keep
 * network access and a widget: weather, nearby-search and QR-link apps need them.
 */
const DEVICE_PERMISSIONS = [
  'location.current', 'location.watch', 'notifications.schedule',
  'scanner.scanCode', 'scanner.scanDocument', 'text.recognize',
  'speech.speak', 'contacts.pick', 'torch.set', 'sensors.watch',
];
/**
 * Runtime 6 input operations (docs/native-input-bridge.md): the launch context,
 * app links, opening another mini-app, importing existing files, recording audio
 * and transcribing an audio handle on device. Only shared files from the launch
 * context follow the media rules through files.pick; launch.context for links,
 * shared text and app handoff, share.appLink and launch.openApp keep network
 * access and a widget.
 */
const INPUT_PERMISSIONS = [
  'launch.context', 'share.appLink', 'launch.openApp',
  'files.pick', 'audio.record', 'audio.transcribe',
];
/**
 * Operations that put the person's photos, videos, documents or audio in front
 * of the app: the system camera, the pixels of a picked or captured image, the
 * text read from an image, a scanned document, imported files, a recording and
 * its transcript. They follow the media rules (offline package, no network
 * origins, no widget), so what the app sees cannot leave the device except
 * through a share or save the person confirms.
 */
const CAPTURE_PERMISSIONS = [
  'camera.capture', 'media.read', 'text.recognize', 'scanner.scanDocument',
  'files.pick', 'audio.record', 'audio.transcribe',
];
const LOCALES = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];
const CATEGORIES = {
  utilities: { en: 'Utilities', ko: '유틸리티' },
  productivity: { en: 'Productivity', ko: '생산성' },
  developer: { en: 'Developer', ko: '개발자' },
  education: { en: 'Education', ko: '교육' },
  lifestyle: { en: 'Lifestyle', ko: '라이프스타일' },
  finance: { en: 'Finance', ko: '금융' },
  games: { en: 'Games', ko: '게임' },
};

/** Slugs that would collide with routes under /mini-apps. */
const RESERVED_SLUGS = ['v1', 'v2', 'api', 'new', 'launch', 'apps', 'catalog', 'packages', 'index'];

const APP_ID = /^[a-z][a-z0-9-]{0,30}(\.[a-z0-9][a-z0-9-]{0,30}){2,4}$/;
const SLUG = /^[a-z][a-z0-9-]{1,30}$/;
const SEMVER = /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/;
const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;
const SHA256_HEX = /^[0-9a-f]{64}$/;
const SF_SYMBOL = /^[a-z0-9]+(\.[a-z0-9]+)*$/;
const HTTPS_ORIGIN = /^https:\/\/[a-z0-9.-]+(:\d{1,5})?$/;

/**
 * Package safety policy. Snapnote enforces the same numbers when it extracts a
 * package, so a package that passes `verify` also installs.
 */
const PACKAGE_LIMITS = {
  maxPackageBytes: 5 * 1024 * 1024,
  maxUnpackedBytes: 20 * 1024 * 1024,
  maxFiles: 400,
  maxPathLength: 180,
  maxPathDepth: 8,
  /** Per-entry inflate ratio above which an entry is treated as a decompression bomb. */
  maxCompressionRatio: 200,
  /** Compressed ZIP warning thresholds. The installation limits above apply to all categories. */
  warnPackageBytes: 1024 * 1024,
  warnGamePackageBytes: 3 * 1024 * 1024,
};

/** Lower-case extensions a package may contain, with the MIME type the host serves. */
const MIME_TYPES = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  webmanifest: 'application/manifest+json; charset=utf-8',
  txt: 'text/plain; charset=utf-8',
  svg: 'image/svg+xml',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ico: 'image/x-icon',
  woff2: 'font/woff2',
  woff: 'font/woff',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
};

const PATH_SEGMENT = /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/;

/** The manifest every package carries at its root. */
const PACKAGE_MANIFEST = 'miniapp.json';

class ContractError extends Error {
  constructor(message, problems = []) {
    super(problems.length ? `${message}\n  - ${problems.join('\n  - ')}` : message);
    this.problems = problems;
  }
}

/** "https://sobabear.com/tools/x" → "https://sobabear.com"; "" when not a URL. */
function originOf(url) {
  try {
    return new URL(url).origin;
  } catch {
    return '';
  }
}

function parseSemver(value) {
  const match = typeof value === 'string' ? SEMVER.exec(value) : null;
  if (!match) return null;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

function compareSemver(a, b) {
  const left = parseSemver(a);
  const right = parseSemver(b);
  if (!left || !right) throw new ContractError(`Not a version: ${!left ? a : b}`);
  for (let i = 0; i < 3; i += 1) {
    if (left[i] !== right[i]) return left[i] < right[i] ? -1 : 1;
  }
  return 0;
}

/** Validates a package-relative path. Returns an error string or null. */
function pathProblem(path) {
  if (typeof path !== 'string' || path.length === 0) return 'empty path';
  if (path.length > PACKAGE_LIMITS.maxPathLength) return `path too long: ${path}`;
  if (path.includes('\\') || path.includes('\0')) return `bad character in path: ${path}`;
  if (path.startsWith('/')) return `absolute path: ${path}`;
  const segments = path.split('/');
  if (segments.length > PACKAGE_LIMITS.maxPathDepth) return `path too deep: ${path}`;
  for (const segment of segments) {
    if (segment === '.' || segment === '..') return `path traversal: ${path}`;
    if (!PATH_SEGMENT.test(segment)) return `disallowed path segment "${segment}" in ${path}`;
  }
  const ext = extensionOf(path);
  if (!MIME_TYPES[ext]) return `file type not allowed: ${path}`;
  return null;
}

function extensionOf(path) {
  const name = path.split('/').pop() || '';
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
}

/** Mach-O, fat Mach-O and ELF headers. Packages may never carry native code. */
function isNativeBinary(bytes) {
  if (!bytes || bytes.length < 4) return false;
  const magic = bytes.readUInt32BE(0);
  return [0xfeedface, 0xfeedfacf, 0xcefaedfe, 0xcffaedfe, 0xcafebabe, 0xbebafeca, 0x7f454c46].includes(magic);
}

/**
 * The Content-Security-Policy every packaged app runs under, in Snapnote
 * (sent by the scheme handler), on the website (dist/_headers, tools/lib/published.js) and
 * in `preview`. Network access exists only for the origins an app declares.
 */
function runtimeCsp(networkOrigins = []) {
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    "media-src 'self' data: blob:",
    `connect-src ${["'self'", ...networkOrigins].join(' ')}`,
    "worker-src 'self' blob:",
    "frame-src 'none'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');
}

function isLocalized(value, { required = true } = {}) {
  if (value === undefined) return !required;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (typeof value.en !== 'string' || value.en.trim() === '') return false;
  return Object.entries(value).every(([locale, text]) => LOCALES.includes(locale) && typeof text === 'string');
}

/** The metadata file each app keeps in apps/<slug>/miniapp.json. */
function validateSourceManifest(manifest, { slugFromFolder } = {}) {
  const problems = [];
  const m = manifest || {};
  if (m.schemaVersion !== CONTRACT_VERSION) problems.push(`schemaVersion must be ${CONTRACT_VERSION}`);
  if (!APP_ID.test(m.id || '')) problems.push('id must be a lower-case reverse-DNS identifier such as com.sobabear.units');
  if (!SLUG.test(m.slug || '')) problems.push('slug must be 2–31 lower-case letters, digits or hyphens');
  if (RESERVED_SLUGS.includes(m.slug)) problems.push(`slug "${m.slug}" is reserved`);
  if (slugFromFolder && m.slug !== slugFromFolder) problems.push(`slug "${m.slug}" must match its folder "${slugFromFolder}"`);
  if (!parseSemver(m.version)) problems.push('version must be MAJOR.MINOR.PATCH');
  if (!isLocalized(m.name)) problems.push('name needs at least an "en" string');
  if (m.name && Object.values(m.name).some((text) => text.length > 30)) problems.push('name must be 30 characters or fewer');
  if (!isLocalized(m.subtitle)) problems.push('subtitle needs at least an "en" string');
  if (!isLocalized(m.description)) problems.push('description needs at least an "en" string');
  if (!isLocalized(m.releaseNotes)) problems.push('releaseNotes needs at least an "en" string');
  if (!CATEGORIES[m.category]) problems.push(`category must be one of ${Object.keys(CATEGORIES).join(', ')}`);
  if (!Array.isArray(m.tags) || m.tags.some((tag) => typeof tag !== 'string' || tag.length > 40)) problems.push('tags must be a list of short strings');
  if (!m.icon || !SF_SYMBOL.test(m.icon.symbol || '') || !HEX_COLOR.test(m.icon.tint || '')) {
    problems.push('icon needs an SF Symbol name (symbol) and a #RRGGBB tint');
  }
  if (!EXECUTION_MODES.includes(m.executionMode)) problems.push(`executionMode must be one of ${EXECUTION_MODES.join(', ')}`);
  if (!OFFLINE_LEVELS.includes(m.offline)) problems.push(`offline must be one of ${OFFLINE_LEVELS.join(', ')}`);
  if (m.executionMode === 'remote-web') {
    if (m.offline !== 'none') problems.push('a remote-web app cannot claim offline support');
    if (!m.remote || typeof m.remote.url !== 'string' || !m.remote.url.startsWith('https://')) problems.push('remote-web needs remote.url (https)');
    else if (!REMOTE_ORIGINS.includes(originOf(m.remote.url))) {
      problems.push(`remote.url must be served from ${REMOTE_ORIGINS.join(' or ')} (the origins iOS hosts allow)`);
    }
  }
  if (m.executionMode === 'packaged-web') {
    if (pathProblem(m.entry) || extensionOf(m.entry || '') !== 'html') problems.push('entry must be a package-relative .html path');
    if (m.offline === 'none') problems.push('a packaged app should declare full or partial offline support');
  }
  problems.push(...widgetProblems(m));
  if (!Number.isInteger(m.runtime) || m.runtime < 1 || m.runtime > RUNTIME_VERSION) problems.push(`runtime must be an integer from 1 to ${RUNTIME_VERSION}`);
  if (m.minimumHostVersion !== undefined && !parseSemver(m.minimumHostVersion)) problems.push('minimumHostVersion must be MAJOR.MINOR.PATCH');
  problems.push(...hostProblems(m));
  if (!Array.isArray(m.network) || m.network.some((origin) => !HTTPS_ORIGIN.test(origin))) problems.push('network must be a list of https origins (no paths)');
  if (m.offline === 'full' && m.network && m.network.length > 0) problems.push('an app that works fully offline must not declare network origins');
  if (m.offline === 'partial' && (!m.network || m.network.length === 0)) problems.push('partial offline support means some feature uses the network; declare its origin');
  if (!validPermissions(m.runtime, m.permissions)) {
    problems.push('permissions must be empty in runtime 1, media capabilities in runtime 2, media and host UI capabilities in runtime 3, media, host UI and data capabilities in runtime 4, media, host UI, data and device capabilities in runtime 5, or all of those and input capabilities in runtime 6');
  }
  if (m.runtime === MEDIA_RUNTIME && !validMediaListing(m)) {
    problems.push('runtime 2 requires an offline packaged-web app for explicitly listed Android or Snapnote hosts, without a widget');
  }
  if (m.runtime === HOST_UI_RUNTIME && !validHostUiListing(m)) {
    problems.push('runtime 3 requires a packaged-web app for explicitly listed hosts with minimumHostVersion 8.14.1 or later; with media capabilities it must also be offline, without network or widget');
  }
  if (m.runtime === DATA_RUNTIME && !validDataListing(m)) {
    problems.push('runtime 4 requires a packaged-web app for explicitly listed hosts with minimumHostVersion 8.14.2 or later; with media capabilities it must also be offline, without network or widget');
  }
  if (m.runtime === DEVICE_RUNTIME && !validDeviceListing(m)) {
    problems.push(`runtime 5 requires a packaged-web app for explicitly listed hosts with minimumHostVersion ${DEVICE_HOST_VERSION} or later, and hostVersions["${ANDROID_HOST}"] ${ANDROID_DEVICE_HOST_VERSION} or later when it lists that host; with media capabilities, scanner.scanDocument or text.recognize it must also be offline, without network or widget`);
  }
  if (m.runtime === INPUT_RUNTIME && !validInputListing(m)) {
    problems.push(`runtime 6 requires a packaged-web app for explicitly listed hosts with minimumHostVersion ${INPUT_HOST_VERSION} or later, and hostVersions["${ANDROID_HOST}"] ${ANDROID_INPUT_HOST_VERSION} or later when it lists that host; with media capabilities, scanner.scanDocument, text.recognize, files.pick, audio.record or audio.transcribe it must also be offline, without network or widget`);
  }
  if (!AGE_RATINGS.includes(m.ageRating)) problems.push(`ageRating must be one of ${AGE_RATINGS.join(', ')}`);
  if (!m.privacy || typeof m.privacy.collectsData !== 'boolean' || !isLocalized(m.privacy.summary)) {
    problems.push('privacy needs collectsData (boolean) and a localized summary');
  }
  if (!SOURCE_STATUSES.includes(m.status)) problems.push(`status must be one of ${SOURCE_STATUSES.join(', ')}`);
  if (problems.length) throw new ContractError(`Invalid miniapp.json${m.slug ? ` for ${m.slug}` : ''}`, problems);
  return m;
}

/**
 * Checks the optional `widget`: a second HTML page in the package that a host
 * shows, without touch, above its tools. It runs in the app's own origin, so it
 * reads the same storage as the app.
 */
function widgetProblems(m) {
  if (m.widget === undefined) return [];
  const w = m.widget;
  const problems = [];
  if (m.executionMode !== 'packaged-web') problems.push('widget needs a packaged-web app');
  if (!w || typeof w !== 'object' || Array.isArray(w)) return [...problems, 'widget must be an object with entry and size'];
  if (pathProblem(w.entry) || extensionOf(w.entry || '') !== 'html') problems.push('widget.entry must be a package-relative .html path');
  else if (w.entry === m.entry) problems.push('widget.entry must be its own page, not the app entry');
  if (!WIDGET_SIZES.includes(w.size)) problems.push(`widget.size must be one of ${WIDGET_SIZES.join(', ')}`);
  const extra = Object.keys(w).filter((key) => !['entry', 'size'].includes(key));
  if (extra.length) problems.push(`widget has unknown fields: ${extra.join(', ')}`);
  return problems;
}

/** Checks `hosts` and `hostVersions` in a source manifest. */
function hostProblems(m) {
  const problems = [];
  if (m.hosts !== undefined) {
    if (!Array.isArray(m.hosts) || m.hosts.length === 0 || m.hosts.some((h) => !HOSTS.includes(h)) || new Set(m.hosts).size !== m.hosts.length) {
      problems.push(`hosts must be a non-empty list of known hosts (${HOSTS.join(', ')}), without repeats`);
    } else if (
      !m.hosts.includes(LEGACY_HOST) &&
      !(parseSemver(m.minimumHostVersion || '') && compareSemver(m.minimumHostVersion, HOSTS_AWARE_LEGACY_VERSION) >= 0)
    ) {
      // Snapnote 8.14.0 ignores `hosts`; only a minimum version keeps it from installing the app.
      problems.push(`an app not offered to ${LEGACY_HOST} must set minimumHostVersion (${HOSTS_AWARE_LEGACY_VERSION} or later) so Snapnote 8.14.0 cannot install it`);
    }
  }
  if (m.hostVersions !== undefined) {
    const entries = m.hostVersions && typeof m.hostVersions === 'object' && !Array.isArray(m.hostVersions) ? Object.entries(m.hostVersions) : null;
    if (!entries || entries.some(([host, version]) => !HOSTS.includes(host) || !parseSemver(version))) {
      problems.push(`hostVersions must map known hosts (${HOSTS.join(', ')}) to MAJOR.MINOR.PATCH versions`);
    } else if (m.hostVersions[LEGACY_HOST] && m.minimumHostVersion && m.hostVersions[LEGACY_HOST] !== m.minimumHostVersion) {
      problems.push(`minimumHostVersion is the ${LEGACY_HOST} minimum; it must match hostVersions["${LEGACY_HOST}"]`);
    }
  }
  return problems;
}

/** `hostVersions` with sorted keys, plus the legacy `minimumHostVersion` for Snapnote iOS. */
function hostRequirements(source) {
  const versions = source.hostVersions && Object.keys(source.hostVersions).length ? source.hostVersions : null;
  const sorted = versions ? Object.fromEntries(Object.keys(versions).sort().map((host) => [host, versions[host]])) : null;
  const legacy = source.minimumHostVersion || (versions && versions[LEGACY_HOST]) || null;
  return { ...(legacy ? { minimumHostVersion: legacy } : {}), ...(sorted ? { hostVersions: sorted } : {}) };
}

/** The subset of the source manifest that ships inside the package and is fixed per version. */
function packageManifestFor(source) {
  return {
    schemaVersion: CONTRACT_VERSION,
    id: source.id,
    version: source.version,
    entry: source.entry,
    runtime: source.runtime,
    offline: source.offline,
    network: [...source.network].sort(),
    permissions: [...source.permissions].sort(),
    ...hostRequirements(source),
    ...(source.widget ? { widget: { entry: source.widget.entry, size: source.widget.size } } : {}),
  };
}

function validatePackageManifest(manifest) {
  const problems = [];
  const m = manifest || {};
  if (m.schemaVersion !== CONTRACT_VERSION) problems.push('schemaVersion');
  if (!APP_ID.test(m.id || '')) problems.push('id');
  if (!parseSemver(m.version)) problems.push('version');
  if (pathProblem(m.entry)) problems.push('entry');
  if (!Number.isInteger(m.runtime) || m.runtime < 1 || m.runtime > RUNTIME_VERSION) problems.push('runtime');
  if (!OFFLINE_LEVELS.includes(m.offline)) problems.push('offline');
  if (!Array.isArray(m.network) || m.network.some((origin) => !HTTPS_ORIGIN.test(origin))) problems.push('network');
  if (!validPermissions(m.runtime, m.permissions)) problems.push('permissions');
  if (m.runtime === MEDIA_RUNTIME && !validMediaPackage(m)) problems.push('runtime 2 requires an offline package without a widget');
  if (m.runtime === HOST_UI_RUNTIME && usesMedia(m.permissions) && !validMediaPackage(m)) {
    problems.push('runtime 3 with media capabilities requires an offline package without a widget');
  }
  if (m.runtime === DATA_RUNTIME && usesMedia(m.permissions) && !validMediaPackage(m)) {
    problems.push('runtime 4 with media capabilities requires an offline package without a widget');
  }
  if (m.runtime === DEVICE_RUNTIME && usesMedia(m.permissions) && !validMediaPackage(m)) {
    problems.push('runtime 5 with media capabilities, scanner.scanDocument or text.recognize requires an offline package without a widget');
  }
  if (m.runtime === INPUT_RUNTIME && usesMedia(m.permissions) && !validMediaPackage(m)) {
    problems.push('runtime 6 with media capabilities, scanner.scanDocument, text.recognize, files.pick, audio.record or audio.transcribe requires an offline package without a widget');
  }
  if (m.hostVersions !== undefined && !validHostVersions(m.hostVersions)) problems.push('hostVersions');
  if (m.widget !== undefined && !validWidget(m.widget)) problems.push('widget');
  if (problems.length) throw new ContractError('Invalid package manifest', problems.map((p) => `bad ${p}`));
  return m;
}

function validPermissions(runtime, permissions) {
  if (!Array.isArray(permissions)) return false;
  const allowed = runtime === MEDIA_RUNTIME ? MEDIA_PERMISSIONS
    : runtime === HOST_UI_RUNTIME ? [...MEDIA_PERMISSIONS, ...HOST_UI_PERMISSIONS]
    : runtime === DATA_RUNTIME ? [...MEDIA_PERMISSIONS, ...HOST_UI_PERMISSIONS, ...DATA_PERMISSIONS]
    : runtime === DEVICE_RUNTIME ? [...MEDIA_PERMISSIONS, ...HOST_UI_PERMISSIONS, ...DATA_PERMISSIONS, ...DEVICE_PERMISSIONS]
    : runtime === INPUT_RUNTIME ? [...MEDIA_PERMISSIONS, ...HOST_UI_PERMISSIONS, ...DATA_PERMISSIONS, ...DEVICE_PERMISSIONS, ...INPUT_PERMISSIONS]
    : [];
  return new Set(permissions).size === permissions.length && permissions.every((p) => allowed.includes(p));
}

function usesMedia(permissions) {
  return Array.isArray(permissions) &&
    permissions.some((p) => MEDIA_PERMISSIONS.includes(p) || CAPTURE_PERMISSIONS.includes(p));
}

function validMediaPackage(manifest) {
  return manifest.offline === 'full' && Array.isArray(manifest.network) &&
    manifest.network.length === 0 && manifest.widget === undefined;
}

function validMediaListing(listing) {
  return validMediaPackage(listing) && validNativeListing(listing);
}

/**
 * Runtime 3: a signed package for hosts named explicitly, like runtime 2. Only an
 * app that also declares media operations takes on the offline, no-network and
 * no-widget rules.
 */
function validHostUiListing(listing) {
  return validNativeListing(listing) && (!usesMedia(listing.permissions) || validMediaPackage(listing));
}

/**
 * Runtime 4: the runtime 3 shape plus files, sharing, haptics, clipboard reads,
 * and app storage. Snapnote 8.14.2 is the first build that implements it, so a
 * runtime 4 app must require that version. Only an app that also declares media
 * operations takes on the offline, no-network and no-widget rules.
 */
function validDataListing(listing) {
  return validNativeListing(listing) &&
    compareSemver(listing.minimumHostVersion, DATA_HOST_VERSION) >= 0 &&
    (!usesMedia(listing.permissions) || validMediaPackage(listing));
}

/**
 * Runtime 5: the runtime 4 shape plus device operations. Snapnote 8.15.0 and
 * OpenMiniApp Android 1.4.0 are the first builds that implement it, so a runtime 5
 * app must require 8.15.0, and 1.4.0 for Android when it lists that host. Only an
 * app that declares a media operation, `scanner.scanDocument` or `text.recognize`
 * takes on the offline, no-network and no-widget rules.
 */
function validDeviceListing(listing) {
  return validNativeListing(listing) &&
    compareSemver(listing.minimumHostVersion, DEVICE_HOST_VERSION) >= 0 &&
    validAndroidDeviceVersion(listing) &&
    (!usesMedia(listing.permissions) || validMediaPackage(listing));
}

/**
 * Runtime 6: the runtime 5 shape plus input and handoff operations. Snapnote 8.16.0
 * and OpenMiniApp Android 1.5.0 are the first builds that implement it, so a runtime 6
 * app must require 8.16.0, and 1.5.0 for Android when it lists that host. Only an
 * app that declares a media operation, `scanner.scanDocument`, `text.recognize`,
 * `files.pick`, `audio.record` or `audio.transcribe` takes on the offline,
 * no-network and no-widget rules.
 */
function validInputListing(listing) {
  return validNativeListing(listing) &&
    compareSemver(listing.minimumHostVersion, INPUT_HOST_VERSION) >= 0 &&
    validAndroidInputVersion(listing) &&
    (!usesMedia(listing.permissions) || validMediaPackage(listing));
}

/** An Android minimum, when given or when Android is listed, must be 1.4.0 or later. */
function validAndroidDeviceVersion(listing) {
  const minimum = listing.hostVersions && typeof listing.hostVersions === 'object' ? listing.hostVersions[ANDROID_HOST] : undefined;
  if (minimum === undefined) return !listing.hosts.includes(ANDROID_HOST);
  return Boolean(parseSemver(minimum)) && compareSemver(minimum, ANDROID_DEVICE_HOST_VERSION) >= 0;
}

/** An Android minimum for runtime 6, when given or when Android is listed, must be 1.5.0 or later. */
function validAndroidInputVersion(listing) {
  const minimum = listing.hostVersions && typeof listing.hostVersions === 'object' ? listing.hostVersions[ANDROID_HOST] : undefined;
  if (minimum === undefined) return !listing.hosts.includes(ANDROID_HOST);
  return Boolean(parseSemver(minimum)) && compareSemver(minimum, ANDROID_INPUT_HOST_VERSION) >= 0;
}

function validNativeListing(listing) {
  return listing.executionMode === 'packaged-web' &&
    Array.isArray(listing.hosts) && listing.hosts.length > 0 &&
    new Set(listing.hosts).size === listing.hosts.length && listing.hosts.every((host) => HOSTS.includes(host)) &&
    Boolean(parseSemver(listing.minimumHostVersion)) &&
    compareSemver(listing.minimumHostVersion, HOSTS_AWARE_LEGACY_VERSION) >= 0;
}

/** Checks the signed catalog payload. Unknown fields are allowed for forward compatibility. */
function validateCatalogPayload(payload) {
  const problems = [];
  const p = payload || {};
  if (p.schemaVersion !== CONTRACT_VERSION) problems.push('schemaVersion');
  if (!Number.isInteger(p.sequence) || p.sequence < 1) problems.push('sequence must be a positive integer');
  if (typeof p.generatedAt !== 'string' || Number.isNaN(Date.parse(p.generatedAt))) problems.push('generatedAt');
  if (!Array.isArray(p.apps)) problems.push('apps');
  if (!Array.isArray(p.revocations)) problems.push('revocations');
  const ids = new Set();
  const slugs = new Set();
  for (const app of p.apps || []) {
    const where = app && app.id ? app.id : '(unknown app)';
    if (!APP_ID.test(app.id || '')) problems.push(`${where}: id`);
    if (ids.has(app.id)) problems.push(`${where}: duplicate id`);
    ids.add(app.id);
    if (slugs.has(app.slug)) problems.push(`${where}: duplicate slug`);
    slugs.add(app.slug);
    if (!parseSemver(app.version)) problems.push(`${where}: version`);
    if (!isLocalized(app.name) || !isLocalized(app.description)) problems.push(`${where}: name/description`);
    if (!LISTING_STATUSES.includes(app.status)) problems.push(`${where}: status`);
    if (app.runtime === MEDIA_RUNTIME && (!validMediaListing(app) || !validPermissions(MEDIA_RUNTIME, app.permissions))) {
      problems.push(`${where}: runtime 2 requirements/permissions`);
    }
    if (app.runtime === HOST_UI_RUNTIME && (!validHostUiListing(app) || !validPermissions(HOST_UI_RUNTIME, app.permissions))) {
      problems.push(`${where}: runtime 3 requirements/permissions`);
    }
    if (app.runtime === DATA_RUNTIME && (!validDataListing(app) || !validPermissions(DATA_RUNTIME, app.permissions))) {
      problems.push(`${where}: runtime 4 requirements/permissions`);
    }
    if (app.runtime === DEVICE_RUNTIME && (!validDeviceListing(app) || !validPermissions(DEVICE_RUNTIME, app.permissions))) {
      problems.push(`${where}: runtime 5 requirements/permissions`);
    }
    if (app.runtime === INPUT_RUNTIME && (!validInputListing(app) || !validPermissions(INPUT_RUNTIME, app.permissions))) {
      problems.push(`${where}: runtime 6 requirements/permissions`);
    }
    if (app.executionMode === 'packaged-web') {
      const pkg = app.package || {};
      if (typeof pkg.url !== 'string' || !Number.isInteger(pkg.size) || !SHA256_HEX.test(pkg.sha256 || '')) {
        problems.push(`${where}: package url/size/sha256`);
      }
      if (pkg.size > PACKAGE_LIMITS.maxPackageBytes) problems.push(`${where}: package exceeds ${PACKAGE_LIMITS.maxPackageBytes} bytes`);
    } else if (app.executionMode === 'remote-web') {
      if (!app.remote || typeof app.remote.url !== 'string' || !app.remote.url.startsWith('https://')) problems.push(`${where}: remote.url`);
    }
    if (typeof app.canonicalUrl !== 'string' || !app.canonicalUrl.startsWith('https://')) problems.push(`${where}: canonicalUrl`);
    // Hosts a client does not know are fine here: it shows the listing only if its own id is listed.
    if (app.hosts !== undefined && (!Array.isArray(app.hosts) || app.hosts.length === 0 || app.hosts.some((h) => !HOST_ID.test(h)))) problems.push(`${where}: hosts`);
    if (app.hostVersions !== undefined && !validHostVersions(app.hostVersions)) problems.push(`${where}: hostVersions`);
    // A size this publisher does not know is allowed: hosts skip sizes they cannot draw.
    if (app.widget !== undefined && (app.executionMode !== 'packaged-web' || !validWidget(app.widget, { anySize: true }))) problems.push(`${where}: widget`);
  }
  for (const revocation of p.revocations || []) {
    if (!APP_ID.test(revocation.id || '') || !Array.isArray(revocation.versions) || revocation.versions.length === 0) {
      problems.push('revocations entries need id and versions');
    }
  }
  if (problems.length) throw new ContractError('Invalid catalog payload', problems);
  return p;
}

/** A widget in a package manifest or listing: an .html entry and a size. */
function validWidget(value, { anySize = false } = {}) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  if (pathProblem(value.entry) || extensionOf(value.entry) !== 'html') return false;
  return anySize ? typeof value.size === 'string' && value.size.length > 0 : WIDGET_SIZES.includes(value.size);
}

/** Any host id (known or not) mapped to MAJOR.MINOR.PATCH. */
function validHostVersions(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([host, version]) => HOST_ID.test(host) && Boolean(parseSemver(version)));
}

module.exports = {
  AGE_RATINGS,
  ANDROID_DEVICE_HOST_VERSION,
  ANDROID_INPUT_HOST_VERSION,
  APP_ID,
  CATEGORIES,
  CONTRACT_VERSION,
  ContractError,
  DATA_HOST_VERSION,
  DATA_PERMISSIONS,
  CAPTURE_PERMISSIONS,
  DATA_RUNTIME,
  DEVICE_HOST_VERSION,
  DEVICE_PERMISSIONS,
  DEVICE_RUNTIME,
  ENVELOPE_FORMAT,
  EXECUTION_MODES,
  HOSTS,
  HOSTS_AWARE_LEGACY_VERSION,
  HOST_UI_PERMISSIONS,
  HOST_UI_RUNTIME,
  HTTPS_ORIGIN,
  INPUT_HOST_VERSION,
  INPUT_PERMISSIONS,
  INPUT_RUNTIME,
  LEGACY_HOST,
  LISTING_STATUSES,
  LOCALES,
  MIME_TYPES,
  OFFLINE_LEVELS,
  PACKAGE_LIMITS,
  PACKAGE_MANIFEST,
  MEDIA_PERMISSIONS,
  MEDIA_RUNTIME,
  REMOTE_ORIGINS,
  RESERVED_SLUGS,
  RUNTIME_VERSION,
  SHA256_HEX,
  SIGNING_CONTEXT,
  SLUG,
  SOURCE_STATUSES,
  WIDGET_SIZES,
  compareSemver,
  extensionOf,
  isNativeBinary,
  packageManifestFor,
  parseSemver,
  pathProblem,
  runtimeCsp,
  validDeviceListing,
  validInputListing,
  validateCatalogPayload,
  validatePackageManifest,
  validateSourceManifest,
};
