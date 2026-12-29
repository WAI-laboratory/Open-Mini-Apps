/**
 * Seed City — saving and sharing files, with native Runtime 4/6 paths and
 * browser fallbacks.
 */

export function slugForFilename(seed) {
  const slug = String(seed ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24);
  return slug || 'city';
}

/** seed-city-seoul-20261229-1730.png */
export function photoFilename(seed, date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `seed-city-${slugForFilename(seed)}-${stamp}.png`;
}

export function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves a generated blob: native save dialog first, then a browser download.
 * Resolves "ok", "cancelled" or "failed".
 */
export async function deliverFile(blob, filename) {
  const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
  const can = (operation) => Boolean(native?.capabilities?.includes(operation));
  if (can('files.export')) {
    try {
      const data = await blobToBase64(blob);
      const result = await native.files.export({ name: filename, mimeType: blob.type || 'image/png', data });
      if (result && result.status === 'ok') return 'ok';
      if (result && result.status === 'cancelled') return 'cancelled';
    } catch {
      // fall through to the browser download
    }
  }
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
    try {
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      link.rel = 'noopener';
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      return 'ok';
    } catch {
      return 'failed';
    }
  }
  return 'failed';
}
