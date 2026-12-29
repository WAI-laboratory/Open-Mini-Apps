/**
 * Flipbook file handoff: handing a sprite-sheet blob to the system share sheet
 * or save dialog through Runtime 4, with browser fallbacks.
 */

function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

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
