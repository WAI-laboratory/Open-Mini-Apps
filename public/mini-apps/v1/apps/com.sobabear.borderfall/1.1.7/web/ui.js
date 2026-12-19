/** Small DOM, formatting, icon and sheet helpers for Borderfall. */
import { h } from './kit/kit.js';

export const THEME_KEY = 'borderfall.theme';
export const HAPTICS_KEY = 'borderfall.haptics';

export function count(value) {
  const number = Math.max(0, Number(value) || 0);
  if (number >= 1_000_000_000) return `${(number / 1_000_000_000).toFixed(number >= 10_000_000_000 ? 0 : 1)}B`;
  if (number >= 1_000_000) return `${(number / 1_000_000).toFixed(number >= 10_000_000 ? 0 : 1)}M`;
  if (number >= 10_000) return `${(number / 1_000).toFixed(number >= 100_000 ? 0 : 1)}K`;
  return Math.round(number).toLocaleString();
}

export function clock(ticks) {
  const total = Math.max(0, Math.floor(ticks / 10));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  if (minutes >= 60) {
    const hours = Math.floor(minutes / 60);
    return `${hours}:${String(minutes % 60).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
  }
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export function secondsLabel(ticks) {
  return Math.max(0, Math.ceil((ticks - 0) / 10));
}

export function resolveTheme(preference) {
  if (preference === 'light' || preference === 'dark') return preference;
  if (typeof window !== 'undefined' && window.matchMedia) {
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  return 'light';
}

export function applyTheme(preference) {
  const theme = resolveTheme(preference);
  document.documentElement.dataset.bfTheme = theme;
  document.documentElement.style.colorScheme = theme;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', theme === 'dark' ? '#090d11' : '#f3f1ea');
  return theme;
}

export const ICONS = {
  pause: ['M9 5v14M15 5v14'],
  play: ['M7 4l13 8-13 8z'],
  attack: ['M4 20L20 4', 'M13 4h7v7', 'M4 13v7h7'],
  build: ['M3 21h18', 'M5 21V9l7-5 7 5v12', 'M9 21v-6h6v6'],
  diplomacy: ['M8 7a4 4 0 1 0 0 8 4 4 0 0 0 0-8z', 'M16 9a4 4 0 1 0 0 8 4 4 0 0 0 0-8z'],
  map: ['M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3z', 'M9 3v15', 'M15 6v15'],
  close: ['M6 6l12 12', 'M18 6L6 18'],
  back: ['M15 5l-7 7 7 7'],
  chevron: ['M8 10l4 4 4-4'],
  flag: ['M6 21V3', 'M6 4c4-2 8 2 12 0v8c-4 2-8-2-12 0'],
  troops: ['M12 4a3 3 0 1 0 0 6 3 3 0 0 0 0-6', 'M5 21c0-4.4 3.1-7 7-7s7 2.6 7 7'],
  gold: ['M12 3l8 6-3 11H7L4 9z', 'M9 10h6', 'M9 14h6'],
  land: ['M4 19V5l7-2 9 4v12l-9 2z', 'M11 3v16'],
  speed: ['M4 7l6 5-6 5', 'M12 7l6 5-6 5'],
  city: ['M4 21V8h6v13', 'M10 21V4h5v17', 'M15 21v-8h5v8', 'M6 11h2M6 14h2M6 17h2M17 16h1M17 19h1'],
  port: ['M12 3v13', 'M6 10H4a8 8 0 0 0 16 0h-2', 'M9 6h6'],
  factory: ['M3 21V10l5 3V10l5 3V8l6 4v9z', 'M7 17h2M12 17h2M17 17h2'],
  defense: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  silo: ['M12 3c3 2 4 6 4 9H8c0-3 1-7 4-9z', 'M6 21h12', 'M9 15l-3 6M15 15l3 6'],
  nuke: ['M12 3v5', 'M12 21a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M12 14v.01', 'M6 8l3 3M18 8l-3 3'],
  trade: ['M4 17h16', 'M7 17V9h10v8', 'M12 6v3'],
  shield: ['M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z'],
  restart: ['M4 12a8 8 0 1 0 2.3-5.6', 'M4 4v5h5'],
};

export function icon(name, size = 20) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  for (const d of ICONS[name] || []) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.append(path);
  }
  return svg;
}

export function iconButton(label, iconName, onClick, extraClass = '') {
  return h(
    'button',
    {
      type: 'button',
      class: `bf-icon-btn ${extraClass}`.trim(),
      'aria-label': label,
      title: label,
      onclick: onClick,
    },
    icon(iconName, 20),
  );
}

export function actionButton(label, onClick, { iconName = null, kind = 'secondary', disabled = false, extraClass = '' } = {}) {
  return h(
    'button',
    {
      type: 'button',
      class: `bf-button bf-button-${kind} ${extraClass}`.trim(),
      disabled: disabled || undefined,
      onclick: onClick,
    },
    iconName ? icon(iconName, 18) : null,
    h('span', null, label),
  );
}

export function chipRow(label, items, value, onPick, { hint = '' } = {}) {
  const row = h('div', { class: 'bf-chips', role: 'group', 'aria-label': label });
  for (const item of items) {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'bf-chip',
        'aria-pressed': item.id === value ? 'true' : 'false',
        title: item.hint || undefined,
      },
      item.label,
    );
    button.addEventListener('click', () => {
      for (const sibling of row.children) sibling.setAttribute('aria-pressed', 'false');
      button.setAttribute('aria-pressed', 'true');
      onPick(item.id);
    });
    row.append(button);
  }
  return h(
    'div',
    { class: 'bf-field' },
    h('div', { class: 'bf-field-label' }, h('span', null, label), hint ? h('small', null, hint) : null),
    row,
  );
}

export function toggleRow(label, checked, onChange, hint = '') {
  let state = Boolean(checked);
  const button = h('button', {
    type: 'button',
    class: 'bf-switch',
    role: 'switch',
    'aria-checked': state ? 'true' : 'false',
    'aria-label': label,
  }, h('span', null));
  button.addEventListener('click', () => {
    state = !state;
    button.setAttribute('aria-checked', state ? 'true' : 'false');
    onChange(state);
  });
  return h(
    'div',
    { class: 'bf-toggle-row' },
    h('div', null, h('strong', null, label), hint ? h('small', null, hint) : null),
    button,
  );
}

export function section(title, ...children) {
  return h('section', { class: 'bf-section' }, title ? h('h2', { class: 'bf-section-title' }, title) : null, ...children);
}

export function topBar(title, { onBack = null, action = null, subtitle = null, backLabel = 'Back' } = {}) {
  return h(
    'header',
    { class: 'bf-topbar' },
    onBack
      ? h('button', { type: 'button', class: 'bf-icon-btn', 'aria-label': backLabel, onclick: onBack }, icon('back', 22))
      : h('span', { class: 'bf-icon-spacer' }),
    h('div', { class: 'bf-topbar-titles' }, h('h1', null, title), subtitle ? h('p', null, subtitle) : null),
    action || h('span', { class: 'bf-icon-spacer' }),
  );
}

/** A bottom sheet on <dialog>. One at a time, so game actions never stack. */
export function openSheet({ title, body, actions = [], onClose = null, dismissible = true, className = '' }) {
  const dialog = h('dialog', { class: `bf-sheet ${className}`.trim(), 'aria-label': title });
  let closed = false;
  const close = (value = null) => {
    if (closed) return;
    closed = true;
    dialog.close();
    dialog.remove();
    if (dialog.__borderfallSheet === api) dialog.__borderfallSheet = null;
    if (onClose) onClose(value);
  };
  const head = h(
    'div',
    { class: 'bf-sheet-head' },
    h('h2', null, title),
    dismissible
      ? h('button', { type: 'button', class: 'bf-icon-btn', 'aria-label': 'Close', onclick: () => close(null) }, icon('close', 18))
      : null,
  );
  const content = h('div', { class: 'bf-sheet-body' }, body);
  const footer = actions.length
    ? h(
        'div',
        { class: 'bf-sheet-actions' },
        actions.map((action) =>
          h(
            'button',
            {
              type: 'button',
              class: `bf-button bf-button-${action.kind || 'secondary'} ${action.extraClass || ''}`.trim(),
              disabled: action.disabled || undefined,
              onclick: () => {
                if (!action.onClick) return close(null);
                const result = action.onClick();
                if (result === false) return;
                close(result === undefined ? null : result);
              },
            },
            action.iconName ? icon(action.iconName, 18) : null,
            h('span', null, action.label),
          ),
        ),
      )
    : null;
  dialog.append(head, content, footer || h('div', { class: 'bf-sheet-foot' }));
  dialog.addEventListener('cancel', (event) => {
    if (!dismissible) return;
    event.preventDefault();
    close(null);
  });
  dialog.addEventListener('click', (event) => {
    if (dismissible && event.target === dialog) close(null);
  });
  document.body.append(dialog);
  dialog.showModal();
  const api = { dialog, close, body: content, dismissible };
  dialog.__borderfallSheet = api;
  return api;
}

export function confirmSheet({ title, body, confirmLabel, onConfirm, destructive = false, cancelLabel = 'Cancel' }) {
  return openSheet({
    title,
    body: typeof body === 'string' ? h('p', { class: 'bf-copy' }, body) : body,
    actions: [
      { label: cancelLabel, kind: 'ghost' },
      { label: confirmLabel, kind: destructive ? 'danger' : 'primary', onClick: onConfirm },
    ],
  });
}

export function createHaptics(preference) {
  let enabled = preference;
  const native = typeof window !== 'undefined' ? window.SnapnoteMiniApp : undefined;
  return {
    setEnabled(value) {
      enabled = Boolean(value);
    },
    play(style = 'light') {
      if (!enabled) return;
      try {
        if (native?.capabilities?.includes('haptics.play') && native.haptics?.play) {
          const result = native.haptics.play({ style });
          if (result && typeof result.catch === 'function') result.catch(() => {});
          return;
        }
        if (typeof navigator !== 'undefined' && navigator.vibrate) {
          navigator.vibrate(style === 'heavy' ? 26 : style === 'warning' ? [14, 40, 14] : 8);
        }
      } catch {
        // Haptics are a courtesy; never let them break an action.
      }
    },
  };
}

export function mapThumbnail(world, theme, targetWidth = 640, className = 'bf-map-thumb') {
  const canvas = h('canvas', { class: className, role: 'img', 'aria-label': 'Map preview' });
  // Imported lazily to keep this module free of renderer concerns at load time.
  import('./render.js').then(({ createPreviewBitmap }) => {
    const bitmap = createPreviewBitmap(world, theme, targetWidth);
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d');
    context.imageSmoothingEnabled = true;
    context.drawImage(bitmap, 0, 0);
  });
  return canvas;
}
