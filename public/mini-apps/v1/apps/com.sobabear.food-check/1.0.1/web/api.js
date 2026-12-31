import { OFF_API_ORIGIN, isAllowedImageUrl, normalizeProduct } from './food.js';

export const PRODUCT_FIELDS = Object.freeze([
  'code',
  'product_name',
  'product_name_en',
  'product_name_ko',
  'brands',
  'quantity',
  'nutriscore_grade',
  'nutriscore_score',
  'nova_group',
  'additives_tags',
  'additives_n',
  'allergens_tags',
  'traces_tags',
  'ingredients_text',
  'ingredients_text_en',
  'ingredients_text_ko',
  'ingredients_analysis_tags',
  'nutriments',
  'nutrition_data_per',
  'image_front_small_url',
  'image_front_thumb_url',
  'image_front_url',
  'last_modified_t',
]);

/** Open Food Facts v2 product URL, limited to the fields this app reads. */
export function productApiUrl(code) {
  return `${OFF_API_ORIGIN}/api/v2/product/${encodeURIComponent(code)}.json?fields=${PRODUCT_FIELDS.join(',')}`;
}

/**
 * Reads one product. Missing products resolve `not_found`; network failures,
 * rate limits and bad responses throw so the caller can fall back to its cache.
 */
export async function fetchProduct(code, { fetchImpl = fetch, signal } = {}) {
  const response = await fetchImpl(productApiUrl(code), {
    headers: { Accept: 'application/json' },
    signal,
  });
  if (response.status === 404) return { status: 'not_found', code };
  if (!response.ok) throw new Error(`Open Food Facts returned HTTP ${response.status}`);
  const data = await response.json();
  if (!data || data.status !== 1 || !data.product) return { status: 'not_found', code };
  const product = normalizeProduct(data.product, code);
  if (!product) return { status: 'not_found', code };
  return { status: 'found', product };
}

/** Downloads a front-of-package photo only from the origin declared in the manifest. */
export async function fetchProductImage(url, { fetchImpl = fetch, signal } = {}) {
  if (!isAllowedImageUrl(url)) return null;
  try {
    const response = await fetchImpl(url, { signal });
    if (!response.ok) return null;
    const type = response.headers && typeof response.headers.get === 'function' ? response.headers.get('content-type') || '' : '';
    if (type && !type.toLowerCase().startsWith('image/')) return null;
    const blob = await response.blob();
    return blob && blob.size > 0 ? blob : null;
  } catch {
    return null;
  }
}
