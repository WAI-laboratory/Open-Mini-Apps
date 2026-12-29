/**
 * Wet Paint file handoff: postcard PNG names and handing a blob to the system
 * share sheet or save dialog, with browser fallbacks.
 */

/** wet-paint-2026-12-29-1730.jpg */
export function postcardFilename(date = new Date()) {
  const pad = (value) => String(value).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}`;
  return `wet-paint-${stamp}.jpg`;
}

function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/**
 * Hands `blob` to the native share sheet (share: true) or save dialog through
 * Runtime 4, falling back to the Web Share API and then a browser download.
 */
export async function deliverBlob(blob, filename, { share = true } = {}) {
  const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
  const can = (operation) => Boolean(native?.capabilities?.includes(operation));
  if (share && can('share.compose')) {
    const data = await asBase64(blob);
    const result = await native.share.compose({ files: [{ name: filename, mimeType: blob.type, data }] });
    if (result && (result.status === 'ok' || result.status === 'cancelled')) return true;
  } else if (!share && can('files.export')) {
    const data = await asBase64(blob);
    const result = await native.files.export({ name: filename, mimeType: blob.type, data });
    if (result && (result.status === 'ok' || result.status === 'cancelled')) return true;
  }
  if (share && typeof navigator !== 'undefined' && navigator.share && navigator.canShare) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return true;
      } catch (error) {
        if (error && error.name === 'AbortError') return true;
      }
    }
  }
  if (typeof document !== 'undefined' && typeof URL !== 'undefined' && URL.createObjectURL) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.rel = 'noopener';
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  }
  return false;
}
