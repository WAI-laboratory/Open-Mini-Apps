export const NATIVE_SCAN_FORMATS = Object.freeze(['ean13', 'ean8', 'upce']);
export const WEB_SCAN_FORMATS = Object.freeze(['ean_13', 'ean_8', 'upc_a', 'upc_e']);

/** The host object when it offers Runtime 5 code scanning, otherwise null. */
export function nativeScanner(win = typeof window !== 'undefined' ? window : undefined) {
  const native = win && win.SnapnoteMiniApp;
  const capabilities = native && native.capabilities;
  if (!capabilities || typeof capabilities.includes !== 'function' || !capabilities.includes('scanner.scanCode')) return null;
  if (!native.scanner || typeof native.scanner.scanCode !== 'function') return null;
  return native;
}

/** A camera/photo fallback exists in browsers with BarcodeDetector and createImageBitmap. */
export function webScannerAvailable(globalLike = typeof globalThis !== 'undefined' ? globalThis : undefined) {
  return Boolean(globalLike && typeof globalLike.BarcodeDetector === 'function' && typeof globalLike.createImageBitmap === 'function');
}

/**
 * Opens the host's system scanner from a user tap. Never throws.
 * @returns {Promise<{status: string, text?: string, format?: string, code?: string}>}
 */
export async function scanNative(win = typeof window !== 'undefined' ? window : undefined, options = {}) {
  const native = nativeScanner(win);
  if (!native) return { status: 'unsupported' };
  const formats = options.formats || NATIVE_SCAN_FORMATS;
  try {
    const result = await native.scanner.scanCode({ formats: [...formats] });
    if (!result || typeof result !== 'object') return { status: 'error', code: 'unavailable' };
    if (result.status === 'ok') {
      const text = result.value && typeof result.value.text === 'string' ? result.value.text : '';
      const format = result.value && typeof result.value.format === 'string' ? result.value.format : '';
      if (!text) return { status: 'error', code: 'unavailable' };
      return { status: 'ok', text, format };
    }
    if (result.status === 'cancelled') return { status: 'cancelled' };
    return { status: result.status || 'error', code: result.code || '' };
  } catch {
    return { status: 'error', code: 'unavailable' };
  }
}

/** Runs BarcodeDetector over a video frame or ImageBitmap. Returns null when nothing is read. */
export async function detectBarcode(source, options = {}) {
  const Detector = options.Detector || (typeof globalThis !== 'undefined' ? globalThis.BarcodeDetector : undefined);
  if (typeof Detector !== 'function') return null;
  const formats = options.formats || WEB_SCAN_FORMATS;
  let detector;
  try {
    detector = new Detector({ formats: [...formats] });
  } catch {
    try {
      detector = new Detector();
    } catch {
      return null;
    }
  }
  const codes = await detector.detect(source);
  if (!Array.isArray(codes) || !codes.length) return null;
  const hit = codes.find((code) => code && typeof code.rawValue === 'string' && code.rawValue.trim());
  if (!hit) return null;
  return { text: hit.rawValue, format: typeof hit.format === 'string' ? hit.format : '' };
}
