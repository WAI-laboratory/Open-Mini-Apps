export const STORE_KEYS = Object.freeze(['products', 'recents']);
export const MAX_RECENTS = 24;
export const MAX_PRODUCTS = 80;

/** Drops malformed entries from the stored products map. */
export function normalizeProducts(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const entry of Object.values(raw)) {
    if (!entry || typeof entry !== 'object') continue;
    const product = entry.product;
    if (!product || typeof product !== 'object' || typeof product.code !== 'string' || !product.code) continue;
    out[product.code] = {
      product,
      savedAt: typeof entry.savedAt === 'number' && Number.isFinite(entry.savedAt) ? entry.savedAt : 0,
    };
  }
  return out;
}

/** Keeps recent codes that still have cached products, newest first and without repeats. */
export function normalizeRecents(raw, products) {
  if (!Array.isArray(raw) || !products) return [];
  const seen = new Set();
  const out = [];
  for (const code of raw) {
    if (typeof code !== 'string' || seen.has(code) || !products[code]) continue;
    seen.add(code);
    out.push(code);
    if (out.length >= MAX_RECENTS) break;
  }
  return out;
}

/**
 * Records one checked product: caches it, moves it to the front of recents,
 * and evicts the oldest non-recent products beyond the cache limit.
 */
export function recordCheck(products, recents, product, savedAt, limits = {}) {
  const maxProducts = limits.maxProducts || MAX_PRODUCTS;
  const maxRecents = limits.maxRecents || MAX_RECENTS;
  const currentProducts = products && typeof products === 'object' ? products : {};
  const currentRecents = Array.isArray(recents) ? recents : [];
  const code = product && typeof product.code === 'string' ? product.code : '';
  if (!code) return { products: { ...currentProducts }, recents: [...currentRecents] };

  const nextProducts = { ...currentProducts, [code]: { product, savedAt } };
  const nextRecents = [code, ...currentRecents.filter((item) => item !== code && nextProducts[item])].slice(0, maxRecents);

  if (Object.keys(nextProducts).length > maxProducts) {
    const keep = new Set(nextRecents);
    const removable = Object.entries(nextProducts)
      .filter(([key]) => !keep.has(key))
      .sort((a, b) => (a[1].savedAt || 0) - (b[1].savedAt || 0));
    for (const [key] of removable) {
      if (Object.keys(nextProducts).length <= maxProducts) break;
      delete nextProducts[key];
    }
  }
  return { products: nextProducts, recents: nextRecents };
}

export function recentEntries(products, recents) {
  if (!products || !Array.isArray(recents)) return [];
  return recents
    .map((code) => products[code])
    .filter(Boolean)
    .map((entry) => ({ product: entry.product, savedAt: entry.savedAt }));
}

export function clearHistory() {
  return { products: {}, recents: [] };
}
