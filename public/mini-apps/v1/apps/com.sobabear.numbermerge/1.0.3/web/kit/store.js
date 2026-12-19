/**
 * Durable key–value storage for mini-apps, on IndexedDB.
 *
 * Use this for anything a person would miss: their countdowns, favourites,
 * history. Snapnote gives each mini-app its own origin and its own website
 * data store, and keeps both across updates, so data written here survives
 * relaunches and version upgrades. localStorage is not used for this because
 * WebKit can drop its last writes when the app is killed right after them
 * (seen in the runtime spike, docs/mini-apps/adr/0003-runtime-loading.md);
 * an IndexedDB write is durable once its transaction completes.
 *
 * Data migrations: pass `migrations` keyed by schema number. Each runs once,
 * in order, inside openStore, before the app reads anything.
 *
 *   const store = await openStore({ schema: 2, migrations: { 2: async (s) => { ... } } });
 *
 * Migrations must be safe to run on data they already migrated: web data
 * copied from the old shared database (below) has no trustworthy schema number
 * and goes through every migration again.
 *
 * Where the data lives:
 * - in a host (Snapnote) the database is `miniapp`. The host already gives every
 *   app its own origin and data store, and renaming it would strand saved data;
 * - on the web every app shares sobabear.com's origin, so the database is
 *   `miniapp:<app id>`. Before 2026-12 every web copy used `miniapp`, sharing
 *   one `__schema` between apps; pass `keys` (the keys the app stores) and the
 *   first open copies the app's own entries from there.
 */

const LEGACY_DB_NAME = 'miniapp';
const STORE = 'kv';
const SCHEMA_KEY = '__schema';
const injected = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDatabase(name) {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(name, 1);
    open.onupgradeneeded = () => {
      if (!open.result.objectStoreNames.contains(STORE)) open.result.createObjectStore(STORE);
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
    open.onblocked = () => reject(new Error('Storage is busy in another window'));
  });
}

function wrap(db) {
  const run = (mode, fn) =>
    new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let result;
      Promise.resolve(fn(tx.objectStore(STORE)))
        .then((value) => {
          result = value;
        })
        .catch(reject);
      tx.oncomplete = () => resolve(result);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('Storage transaction aborted'));
    });
  return {
    get: (key) => run('readonly', (s) => request(s.get(key))),
    /** Resolves after the write is committed. */
    set: (key, value) => run('readwrite', (s) => request(s.put(value, key)).then(() => undefined)),
    delete: (key) => run('readwrite', (s) => request(s.delete(key)).then(() => undefined)),
    keys: () => run('readonly', (s) => request(s.getAllKeys())).then((keys) => keys.filter((k) => k !== SCHEMA_KEY)),
    close: () => db.close(),
  };
}

/** A store backed by memory, for browsers that refuse IndexedDB (some private modes). */
function memoryStore() {
  const map = new Map();
  return {
    volatile: true,
    get: async (key) => map.get(key),
    set: async (key, value) => {
      map.set(key, value);
    },
    delete: async (key) => {
      map.delete(key);
    },
    keys: async () => [...map.keys()].filter((k) => k !== SCHEMA_KEY),
  };
}

/** The app id from the package's own miniapp.json (served next to the entry page). */
async function packageAppId() {
  try {
    const response = await fetch(new URL('miniapp.json', document.baseURI), { cache: 'no-store' });
    const manifest = await response.json();
    return typeof manifest.id === 'string' ? manifest.id : '';
  } catch {
    return '';
  }
}

/** `miniapp` in a host, `miniapp:<app id>` on the web. */
export async function databaseName({ inHost = Boolean(injected), appId } = {}) {
  if (inHost) return LEGACY_DB_NAME;
  // Web copies live at …/apps/<id>/<version>/web/; previews serve miniapp.json at the root.
  const fromPath = typeof location !== 'undefined' ? /\/apps\/([a-z0-9][a-z0-9.-]*)\/[^/]+\/web\//i.exec(location.pathname) : null;
  const id = appId || (fromPath && fromPath[1]) || (await packageAppId());
  // Never fall back to the shared name: an unknown app gets a database of its own page.
  return `${LEGACY_DB_NAME}:${id || (typeof location !== 'undefined' ? location.pathname : 'app')}`;
}

/** Copies the app's own entries from the shared pre-2026-12 web database. Returns how many it copied. */
async function copyLegacyEntries(store, keys) {
  if (!keys.length || typeof indexedDB === 'undefined') return 0;
  if (indexedDB.databases) {
    const existing = await indexedDB.databases().catch(() => null);
    if (existing && !existing.some((db) => db.name === LEGACY_DB_NAME)) return 0;
  }
  let legacy;
  try {
    legacy = wrap(await openDatabase(LEGACY_DB_NAME));
  } catch {
    return 0;
  }
  let copied = 0;
  try {
    for (const key of keys) {
      const value = await legacy.get(key);
      if (value === undefined) continue;
      await store.set(key, value);
      copied += 1;
    }
  } finally {
    legacy.close();
  }
  return copied;
}

/**
 * @param {{schema?: number, migrations?: Record<number, (store: any) => Promise<void>>, keys?: string[], appId?: string}} [options]
 *   keys: the keys this app stores, used once on the web to bring data over from the old shared database.
 */
export async function openStore({ schema = 1, migrations = {}, keys = [], appId } = {}) {
  let store;
  const inHost = Boolean(injected);
  try {
    store = { volatile: false, ...wrap(await openDatabase(await databaseName({ inHost, appId: appId || (injected && injected.appId) }))) };
  } catch {
    store = memoryStore();
  }
  let current = (await store.get(SCHEMA_KEY)) || 0;
  if (current === 0 && !inHost && !store.volatile && (await store.keys()).length === 0) {
    // First open of this app's own web database. The old shared one's
    // __schema may belong to another app, so the copy starts at 1 and every
    // migration runs.
    if ((await copyLegacyEntries(store, keys)) > 0) {
      await store.set(SCHEMA_KEY, 1);
      current = 1;
    }
  }
  if (current === 0) {
    // A fresh install starts at the newest schema; there is nothing to migrate.
    const hasData = (await store.keys()).length > 0;
    if (!hasData) {
      await store.set(SCHEMA_KEY, schema);
      return store;
    }
  }
  for (let next = Math.max(current, 1) + 1; next <= schema; next += 1) {
    if (migrations[next]) await migrations[next](store);
    await store.set(SCHEMA_KEY, next);
  }
  if (current === 0 && schema === 1) await store.set(SCHEMA_KEY, 1);
  return store;
}
