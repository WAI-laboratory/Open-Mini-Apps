/**
 * Fluid Playground — turning the rendered frame into a PNG.
 *
 * The fluid engine hands over raw RGBA bytes (WebGL reads bottom-up) or a 2D
 * canvas. The helpers here stay DOM-free where they can, so the geometry and
 * flipping are unit-tested.
 */

export const CAPTURE_MAX_EDGE = 2560;

/** Capture size in pixels, preserving aspect and never upscaling. */
export function captureSize(width, height, maxEdge = CAPTURE_MAX_EDGE) {
  const w = Math.max(1, Math.round(Number(width) || 1));
  const h = Math.max(1, Math.round(Number(height) || 1));
  const longest = Math.max(w, h);
  if (longest <= maxEdge) return { width: w, height: h };
  const scale = maxEdge / longest;
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}

/** WebGL pixels arrive bottom-up; a 2D canvas wants top-down. */
export function flipPixels(pixels, width, height) {
  const w = Math.max(1, Math.round(width) || 1);
  const h = Math.max(1, Math.round(height) || 1);
  const row = w * 4;
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    const from = (h - 1 - y) * row;
    out.set(pixels.subarray ? pixels.subarray(from, from + row) : pixels.slice(from, from + row), y * row);
  }
  return out;
}

export function isPngDataUrl(value) {
  return typeof value === 'string' && value.startsWith('data:image/png;base64,');
}

/** Fallback for browsers where canvas.toBlob is missing or returns null. */
export function dataUrlToBlob(dataUrl) {
  if (!isPngDataUrl(dataUrl)) return null;
  try {
    const binary = atob(dataUrl.slice('data:image/png;base64,'.length));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: 'image/png' });
  } catch {
    return null;
  }
}

export function canvasToBlob(canvas) {
  return new Promise((resolve) => {
    if (typeof canvas.toBlob === 'function') {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else resolve(typeof canvas.toDataURL === 'function' ? dataUrlToBlob(canvas.toDataURL('image/png')) : null);
      }, 'image/png');
      return;
    }
    resolve(typeof canvas.toDataURL === 'function' ? dataUrlToBlob(canvas.toDataURL('image/png')) : null);
  });
}

function pad(value) {
  return String(value).padStart(2, '0');
}

/** fluid-playground-aurora-2026-12-08-1730.png */
export function captureFilename(worldName, date = new Date()) {
  const safeWorld = String(worldName || 'fluid')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 24) || 'fluid';
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `fluid-playground-${safeWorld}-${stamp}.png`;
}

export function canShareFiles(navigation = typeof navigator === 'undefined' ? null : navigator) {
  return Boolean(navigation && typeof navigation.canShare === 'function' && typeof navigation.share === 'function');
}

/** Share a generated PNG through the Web Share API. Never throws. */
export async function sharePng(blob, filename, text) {
  if (!canShareFiles()) return false;
  try {
    const file = new File([blob], filename, { type: 'image/png' });
    if (!navigator.canShare({ files: [file] })) return false;
    await navigator.share({ files: [file], text });
    return true;
  } catch {
    return false;
  }
}

/** Browser download fallback. Returns false if the platform never started it. */
export function downloadPng(blob, filename) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return false;
  let url;
  try {
    url = URL.createObjectURL(blob);
  } catch {
    return false;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.rel = 'noopener';
  document.body.append(link);
  try {
    link.click();
  } catch {
    link.remove();
    URL.revokeObjectURL(url);
    return false;
  }
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return true;
}
