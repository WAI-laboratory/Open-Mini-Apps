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
 */

const DB_NAME = 'miniapp';
const STORE = 'kv';
const SCHEMA_KEY = '__schema';

function request(req) {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB_NAME, 1);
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

/**
 * @param {{schema?: number, migrations?: Record<number, (store: any) => Promise<void>>}} [options]
 */
export async function openStore({ schema = 1, migrations = {} } = {}) {
  let store;
  try {
    store = { volatile: false, ...wrap(await openDatabase()) };
  } catch {
    store = memoryStore();
  }
  const current = (await store.get(SCHEMA_KEY)) || 0;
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
