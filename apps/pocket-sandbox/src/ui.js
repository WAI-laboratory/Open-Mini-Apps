/**
 * Pocket Sandbox — DOM helpers, inline SVG icons and sheets.
 *
 * All icons are generated from local path strings. No remote fonts, images or
 * scripts are used, and every dialog is a real <dialog> so Escape, focus and
 * safe-area layout work in WKWebView and Android WebView.
 */

import { h } from './kit/kit.js';

const ICONS = {
  play: '<path d="M8 5.2v13.6L19 12z" fill="currentColor" stroke="none"/>',
  pause:
    '<rect x="6.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/><rect x="13.5" y="5" width="4" height="14" rx="1.2" fill="currentColor" stroke="none"/>',
  step:
    '<path d="M6 5.2v13.6L14 12z" fill="currentColor" stroke="none"/><rect x="15.5" y="5" width="2.8" height="14" rx="1" fill="currentColor" stroke="none"/>',
  brush:
    '<path d="M15.4 4.6l4 4L9.2 18.8 4.8 19.2l.4-4.4z"/><path d="M13.4 6.6l4 4"/><path d="M4.8 19.2l3.2-.4"/>',
  eraser:
    '<path d="M7.2 17.2l-3-3L14.8 3.6l6 6-9.4 9.4z"/><path d="M4.2 20.8h8.4"/><path d="M11 6.2l5.6 5.6"/>',
  line: '<path d="M6 18L18 6"/><circle cx="6" cy="18" r="2.1"/><circle cx="18" cy="6" r="2.1"/>',
  rect: '<rect x="4.2" y="5.2" width="15.6" height="13.6" rx="2"/>',
  circle: '<ellipse cx="12" cy="12" rx="8.2" ry="7.2"/>',
  fill:
    '<path d="M5 11.4l6.4-6.4 6.8 6.8-6.4 6.4z"/><path d="M3.6 11.2l7-7"/><path d="M19.2 14.6c1 1.4 1.6 2.5 1.6 3.4a1.9 1.9 0 0 1-3.8 0c0-.9.6-2 1.6-3.4z" fill="currentColor" stroke="none"/>',
  dropper:
    '<path d="M4 20l3.3-.8L17.6 8.9l-2.4-2.4L4.8 16.8z"/><path d="M14.4 4.6l1.8-1.8a2.1 2.1 0 0 1 3 3l-1.8 1.8"/><path d="M15.2 6.5l2.4 2.4"/>',
  undo: '<path d="M9 7H4.8v4.2"/><path d="M4.8 11.2a7.7 7.7 0 1 1 2.3 5.5"/>',
  redo: '<path d="M15 7h4.2v4.2"/><path d="M19.2 11.2a7.7 7.7 0 1 0-2.3 5.5"/>',
  menu: '<path d="M4.5 6.8h15"/><path d="M4.5 12h15"/><path d="M4.5 17.2h9"/>',
  close: '<path d="M6 6l12 12"/><path d="M18 6L6 18"/>',
  chevronDown: '<path d="M6 9.5l6 6 6-6"/>',
  chevronUp: '<path d="M6 14.5l6-6 6 6"/>',
  chevronRight: '<path d="M9.5 6l6 6-6 6"/>',
  sliders:
    '<path d="M4.5 7h15"/><path d="M4.5 12h15"/><path d="M4.5 17h15"/><circle cx="9" cy="7" r="1.9" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.9" fill="currentColor" stroke="none"/><circle cx="8" cy="17" r="1.9" fill="currentColor" stroke="none"/>',
  trash: '<path d="M5 7h14"/><path d="M9 7V4.8h6V7"/><path d="M7.5 7l1 13h7l1-13"/><path d="M10.2 10.5v6.5"/><path d="M13.8 10.5v6.5"/>',
  save: '<path d="M5 4.8h11l3 3v11.4H5z"/><path d="M8.5 4.8v5.4h7V4.8"/><path d="M8.5 19.2v-5.4h7v5.4"/>',
  download: '<path d="M12 4.5v11"/><path d="M7.8 11.2L12 15.5l4.2-4.3"/><path d="M5 19.5h14"/>',
  upload: '<path d="M12 19.5v-11"/><path d="M7.8 12.8L12 8.5l4.2 4.3"/><path d="M5 4.5h14"/>',
  image: '<rect x="4" y="5" width="16" height="14" rx="2"/><circle cx="8.8" cy="9.8" r="1.6"/><path d="M5 17l4.8-4.6 3.2 3 2.4-2.4L19 17"/>',
  worlds:
    '<ellipse cx="12" cy="12" rx="8.2" ry="8.2"/><path d="M3.8 12h16.4"/><path d="M12 3.8c2.2 2.3 3.3 5 3.3 8.2S14.2 17.9 12 20.2C9.8 17.9 8.7 15.2 8.7 12S9.8 6.1 12 3.8z"/>',
  flask: '<path d="M9 4h6"/><path d="M10 4v5.5L5.4 18a1.6 1.6 0 0 0 1.4 2.4h10.4a1.6 1.6 0 0 0 1.4-2.4L14 9.5V4"/><path d="M7.5 15h9"/>',
  trophy:
    '<path d="M7 4.5h10v3.2a5 5 0 0 1-10 0z"/><path d="M7 6H4.5v1.6A3.1 3.1 0 0 0 7.6 10.7"/><path d="M17 6h2.5v1.6a3.1 3.1 0 0 1-3.1 3.1"/><path d="M12 12.8V17"/><path d="M8.5 20h7"/><path d="M9.5 20v-2.2h5V20"/>',
  help: '<circle cx="12" cy="12" r="8.5"/><path d="M9.5 9.2a2.6 2.6 0 1 1 3.9 2.3c-.9.5-1.4 1-1.4 2"/><circle cx="12" cy="17" r="1" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><circle cx="12" cy="7.8" r="1" fill="currentColor" stroke="none"/>',
  thermometer:
    '<path d="M10 13.2V5.5a2 2 0 1 1 4 0v7.7a4.4 4.4 0 1 1-4 0z"/><path d="M12 15.5v1.8"/>',
  density: '<path d="M4 17.5l8-4 8 4-8 3.3z"/><path d="M4 12.2l8-4 8 4"/><path d="M4 6.8l8-4 8 4"/>',
  bolt: '<path d="M13.4 3L5.8 13h5.3L10.2 21l8-10.5h-5.6z"/>',
  normal: '<circle cx="12" cy="12" r="7.8"/><path d="M4.2 12h15.6"/><path d="M12 4.2c2.1 2.2 3.1 4.8 3.1 7.8s-1 5.6-3.1 7.8c-2.1-2.2-3.1-4.8-3.1-7.8S10 6.4 12 4.2z"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  pencil: '<path d="M4.5 19.5l4.2-1 10.8-10.8-3.2-3.2L5.5 15.3z"/><path d="M13.8 7l3.2 3.2"/>',
  clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.2V12l3.4 2"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 16.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  reset: '<path d="M5.5 9.5A8 8 0 1 1 4.5 14"/><path d="M5.5 4.8v4.7h4.7"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
};

export function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = ICONS[name] || ICONS.info;
  return svg;
}

/** The little 3×3 pixel mark used in the top bar and the app icon. */
export function brandMark() {
  const colors = ['#7ef0c9', '#ffd166', '#79c8ff', '#ff8d6b', '#e9f7f0', '#8be0b3', '#b9a7ff', '#ffb26b', '#56c6e8'];
  const mark = h('span', { class: 'ps-logo', 'aria-hidden': 'true' });
  for (const color of colors) mark.append(h('i', { style: `--pixel:${color}` }));
  return mark;
}

export function iconButton(name, label, onclick, extra = {}) {
  const { class: extraClass = '', ...attrs } = extra;
  return h(
    'button',
    {
      type: 'button',
      class: `ps-icon-button ${extraClass}`.trim(),
      'aria-label': label,
      title: label,
      onclick,
      ...attrs,
    },
    icon(name),
  );
}

export function openDialog({ label, content, footer = null, className = '', onClose = null }) {
  // One sheet at a time. Opening a confirmation from inside a list simply
  // replaces it; actions reopen the list when they are done.
  for (const existing of document.querySelectorAll('dialog.ps-dialog')) {
    try {
      existing.close();
    } catch {
      // Already closed.
    }
    existing.remove();
  }
  const dialog = h('dialog', { class: `ps-dialog ${className}`.trim(), 'aria-label': label });
  const closeButton = iconButton('close', 'Close', () => close(), { class: 'ps-dialog-close' });
  const header = h('div', { class: 'ps-dialog-head' }, h('h2', null, label), closeButton);
  const body = h('div', { class: 'ps-dialog-body' }, content);
  const card = h('div', { class: 'ps-dialog-card' }, header, body, footer);
  dialog.append(card);
  document.body.append(dialog);
  document.documentElement.classList.add('ps-dialog-open');
  let closed = false;
  let notified = false;
  const notify = (value) => {
    if (notified) return;
    notified = true;
    onClose?.(value);
  };
  function close(value) {
    if (closed) return;
    closed = true;
    dialog.close();
    dialog.remove();
    if (!document.querySelector('dialog.ps-dialog')) document.documentElement.classList.remove('ps-dialog-open');
    notify(value);
  }
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close(null);
  });
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) close(null);
  });
  dialog.setAttribute('tabindex', '-1');
  // A caller may close the element directly (for example closeSheets()).
  // Resolve its callback exactly once in that case too.
  dialog.addEventListener('close', () => {
    if (!closed) {
      closed = true;
      dialog.remove();
      if (!document.querySelector('dialog.ps-dialog')) document.documentElement.classList.remove('ps-dialog-open');
      notify(null);
    }
  });
  dialog.showModal();
  requestAnimationFrame(() => {
    if (closed) return;
    // A form owns its own focus. Moving focus to the dialog here would steal
    // it from the name field after the sheet opens.
    if (!dialog.querySelector('input, select, textarea, [autofocus]')) dialog.focus({ preventScroll: true });
  });
  return { dialog, close, header, body };
}

export function dialogButton(label, onclick, kind = '') {
  return h('button', { type: 'button', class: `ps-button ${kind}`.trim(), onclick }, label);
}

export function confirmAction({ title, body, confirm, cancel, danger = false }) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value) => {
      if (settled) return;
      settled = true;
      resolve(value);
      sheet.close(value);
    };
    const sheet = openDialog({
      label: title,
      content: h('p', { class: 'ps-dialog-copy' }, body),
      footer: h(
        'div',
        { class: 'ps-dialog-actions' },
        dialogButton(cancel, () => finish(false), 'ghost'),
        dialogButton(confirm, () => finish(true), danger ? 'danger' : 'primary'),
      ),
      onClose: (value) => {
        if (!settled) {
          settled = true;
          resolve(false);
        }
        void value;
      },
    });
  });
}

export function alertAction({ title, body, confirm, dismiss = 'OK' }) {
  return new Promise((resolve) => {
    const sheet = openDialog({
      label: title,
      content: h('p', { class: 'ps-dialog-copy' }, body),
      footer: h('div', { class: 'ps-dialog-actions' }, dialogButton(dismiss, () => sheet.close(true), 'ghost'), dialogButton(confirm, () => sheet.close(true), 'primary')),
      onClose: () => resolve(undefined),
    });
  });
}

let toastTimer = 0;
export function toast(message, tone = 'default') {
  let node = document.querySelector('.ps-toast');
  if (!node) {
    node = h('div', { class: 'ps-toast', role: 'status', 'aria-live': 'polite' });
    document.body.append(node);
  }
  node.textContent = message;
  node.dataset.tone = tone;
  node.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => node.classList.remove('is-visible'), 2200);
}

export function formatWhen(timestamp, locale) {
  const date = new Date(timestamp || Date.now());
  if (Number.isNaN(date.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

export function compactNumber(value) {
  const n = Number(value) || 0;
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n / 1000)}k`;
}

export function slugifyFile(name) {
  const base = String(name || 'pocket-sandbox')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'pocket-sandbox';
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename, class: 'ps-hidden-link' });
  document.body.append(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 8000);
}

/** Prefer the system share sheet for files when the WebView supports it. */
export async function shareOrDownload(blob, filename, title) {
  try {
    if (typeof navigator !== 'undefined' && navigator.canShare && navigator.share && typeof File !== 'undefined') {
      const file = new File([blob], filename, { type: blob.type || 'application/octet-stream' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title });
        return 'shared';
      }
    }
  } catch (error) {
    if (error && error.name === 'AbortError') return 'cancelled';
  }
  try {
    downloadBlob(blob, filename);
    return 'downloaded';
  } catch {
    return 'failed';
  }
}

export function readFileText(file, maxBytes = 6 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('No file selected.'));
      return;
    }
    if (file.size > maxBytes) {
      reject(new Error('That file is too large.'));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(reader.error || new Error('Could not read that file.'));
    reader.readAsText(file);
  });
}

export function haptic(style = 'light') {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    const duration = style === 'strong' ? 18 : style === 'medium' ? 10 : 5;
    try {
      navigator.vibrate(duration);
    } catch {
      // Vibration is optional.
    }
  }
}

/** Debounce that keeps the latest arguments. */
export function debounce(fn, wait = 400) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = window.setTimeout(() => fn(...args), wait);
  };
}

export function prefersReducedMotion() {
  return typeof window !== 'undefined' && window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
