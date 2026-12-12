const native = window.SnapnoteMiniApp;
const can = (operation) => native?.capabilities?.includes(operation);

export function supportsShare() {
  return Boolean(can('share.compose') || (navigator.share && navigator.canShare));
}

function asBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function download(blob, filename, share = false) {
  if (share && can('share.compose')) {
    const data = await asBase64(blob);
    const result = await native.share.compose({ files: [{ name: filename, mimeType: blob.type, data }] });
    if (result.status === 'ok' || result.status === 'cancelled') return;
  } else if (!share && can('files.export')) {
    const data = await asBase64(blob);
    const result = await native.files.export({ name: filename, mimeType: blob.type, data });
    if (result.status === 'ok' || result.status === 'cancelled') return;
  }
  if (share && navigator.share && navigator.canShare) {
    const file = new File([blob], filename, { type: blob.type });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
