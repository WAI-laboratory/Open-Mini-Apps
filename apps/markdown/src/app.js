import { copyText, createI18n, h, header, host, render, segments, toast } from './kit/kit.js';
import { openStore } from './kit/store.js';
import {
  buildTable,
  exportName,
  insertBlock,
  insertLink,
  insertText,
  renderMarkdown,
  stats,
  toggleLinePrefix,
  wrapSelection,
} from './markdown.js';
import { strings } from './strings.js';

const t = createI18n(strings);
document.documentElement.lang = t.locale;
document.title = t('title');
const locale = host.locale || t.locale;
const native = window.SnapnoteMiniApp;
const has = (operation) => native?.capabilities?.includes(operation) ?? false;
const MODES = ['write', 'split', 'preview'];

const store = await openStore({ schema: 1, keys: ['draft'] });
const saved = await store.get('draft');
let initialText = '';
let initialMode = 'split';
if (typeof saved === 'string') {
  initialText = saved;
} else if (saved && typeof saved === 'object') {
  if (typeof saved.text === 'string') initialText = saved.text;
  if (MODES.includes(saved.mode)) initialMode = saved.mode;
}
const state = { mode: initialMode, showTable: false };

const root = document.getElementById('app');
const editor = h('textarea', {
  class: 'mk-textarea editor-input',
  spellcheck: 'false',
  autocapitalize: 'off',
  autocomplete: 'off',
  placeholder: t('placeholder'),
  'aria-label': t('editorLabel'),
});
editor.value = initialText;

const previewBody = h('div', { class: 'preview-body' });
const preview = h('div', { class: 'preview', 'aria-label': t('preview') }, previewBody);
const statsNode = h('p', { class: 'stats', 'data-stats': '' });
const saveNode = h('p', { class: 'mk-note save-note', 'data-save-status': '' });
if (saved) saveNode.textContent = t('savedLocal');
const modeBar = h('div', { class: 'mode-bar' });
const workspace = h('div', { class: 'workspace' });

const tableRowsInput = h('input', {
  class: 'mk-input',
  type: 'number',
  min: 2,
  max: 20,
  value: 3,
  inputmode: 'numeric',
  'aria-label': t('tableRows'),
});
const tableColsInput = h('input', {
  class: 'mk-input',
  type: 'number',
  min: 1,
  max: 10,
  value: 3,
  inputmode: 'numeric',
  'aria-label': t('tableCols'),
});
const tablePanel = h('div', { class: 'table-panel', hidden: true },
  h('div', { class: 'fields two' },
    h('label', { class: 'mk-field' }, h('span', {}, t('tableRows')), tableRowsInput),
    h('label', { class: 'mk-field' }, h('span', {}, t('tableCols')), tableColsInput)),
  h('div', { class: 'mk-actions' },
    h('button', { type: 'button', class: 'mk-button small', 'data-action': 'insert-table', onclick: () => insertTable() }, t('insertTable')),
    h('button', {
      type: 'button',
      class: 'mk-button secondary small',
      onclick: () => {
        state.showTable = false;
        syncTablePanel();
      },
    }, t('cancel'))));

// MARK: - Preview, stats and draft saving

let previewTimer;
let saveTimer;

function updateStats() {
  const counts = stats(editor.value);
  const vars = {
    words: counts.words.toLocaleString(locale),
    chars: counts.chars.toLocaleString(locale),
    lines: counts.lines.toLocaleString(locale),
    minutes: counts.minutes,
  };
  statsNode.textContent = counts.minutes > 0 ? t('statsWithTime', vars) : t('stats', vars);
}

function renderPreview() {
  if (!editor.value.trim()) {
    previewBody.replaceChildren(h('p', { class: 'preview-empty' }, t('previewEmpty')));
    return;
  }
  previewBody.innerHTML = renderMarkdown(editor.value);
}

function currentDraft() {
  return { text: editor.value, mode: state.mode, updatedAt: Date.now() };
}

function flushSave() {
  clearTimeout(saveTimer);
  saveTimer = undefined;
  return store
    .set('draft', currentDraft())
    .then(() => {
      saveNode.textContent = t('savedLocal');
    })
    .catch(() => {
      saveNode.textContent = t('saveFailed');
    });
}

function scheduleSave() {
  saveNode.textContent = t('saving');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    flushSave();
  }, 500);
}

function onEdit() {
  updateStats();
  clearTimeout(previewTimer);
  previewTimer = setTimeout(renderPreview, 60);
  scheduleSave();
}

// MARK: - Editing actions

function applyEdit(result) {
  editor.value = result.value;
  editor.focus();
  editor.setSelectionRange(result.selectionStart, result.selectionEnd);
  onEdit();
}

function wrap(before, after, placeholderKey) {
  applyEdit(wrapSelection(editor.value, editor.selectionStart, editor.selectionEnd, before, after, t(placeholderKey)));
}

function toggleHeading() {
  applyEdit(toggleLinePrefix(editor.value, editor.selectionStart, editor.selectionEnd, '## ', ['# ', '### ', '#### ']));
}

function toggleQuote() {
  applyEdit(toggleLinePrefix(editor.value, editor.selectionStart, editor.selectionEnd, '> '));
}

function toggleList() {
  applyEdit(toggleLinePrefix(editor.value, editor.selectionStart, editor.selectionEnd, '- ', ['* ', '+ ']));
}

function toggleTask() {
  applyEdit(toggleLinePrefix(editor.value, editor.selectionStart, editor.selectionEnd, '- [ ] ', ['- ']));
}

function addLink() {
  applyEdit(insertLink(editor.value, editor.selectionStart, editor.selectionEnd, 'https://', t('placeholderLink')));
}

function insertTable() {
  const block = buildTable(Number(tableRowsInput.value), Number(tableColsInput.value), t('columnPrefix'));
  state.showTable = false;
  if (state.mode === 'write') {
    state.mode = 'split';
    syncWorkspace();
  }
  syncTablePanel();
  applyEdit(insertBlock(editor.value, editor.selectionStart, editor.selectionEnd, block));
}

function toggleTablePanel() {
  state.showTable = !state.showTable;
  syncTablePanel();
  if (state.showTable) setTimeout(() => tableRowsInput.focus(), 0);
}

function toolButton(labelKey, action) {
  return h('button', {
    type: 'button',
    class: 'tool',
    title: t(labelKey),
    'aria-label': t(labelKey),
    'data-action': labelKey,
    onclick: action,
  }, t(labelKey));
}

const toolbar = h('div', { class: 'toolbar', role: 'toolbar', 'aria-label': t('toolbar') },
  toolButton('toolHeading', toggleHeading),
  toolButton('toolBold', () => wrap('**', '**', 'placeholderText')),
  toolButton('toolItalic', () => wrap('*', '*', 'placeholderText')),
  toolButton('toolCode', () => wrap('`', '`', 'placeholderCode')),
  toolButton('toolQuote', toggleQuote),
  toolButton('toolList', toggleList),
  toolButton('toolTask', toggleTask),
  toolButton('toolLink', addLink),
  toolButton('toolTable', toggleTablePanel));

editor.addEventListener('input', onEdit);
editor.addEventListener('keydown', (event) => {
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  if (event.key === 'Tab' && !event.shiftKey && !event.altKey && !event.ctrlKey && !event.metaKey) {
    event.preventDefault();
    applyEdit(insertText(editor.value, start, end, '  '));
    return;
  }
  const modifier = event.metaKey || event.ctrlKey;
  if (modifier && !event.altKey) {
    const key = event.key.toLowerCase();
    if (key === 'b') {
      event.preventDefault();
      wrap('**', '**', 'placeholderText');
    } else if (key === 'i') {
      event.preventDefault();
      wrap('*', '*', 'placeholderText');
    }
  }
});

// MARK: - Actions

async function copyMarkdown() {
  const ok = await copyText(editor.value);
  toast(ok ? t('copied') : t('copyFailed'));
}

async function copyHtml() {
  const ok = await copyText(renderMarkdown(editor.value));
  toast(ok ? t('copiedHtml') : t('copyFailed'));
}

function base64(bytes) {
  let text = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(text);
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: name });
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

async function exportMarkdown() {
  if (!editor.value.trim()) {
    toast(t('nothingToExport'));
    return;
  }
  try {
    const name = exportName();
    if (has('files.export')) {
      const data = base64(new TextEncoder().encode(editor.value));
      const response = await native.files.export({ name, mimeType: 'text/markdown', data });
      if (response.status === 'ok') toast(t('exported'));
      else if (response.status !== 'cancelled') toast(t('exportFailed'));
      return;
    }
    download(new Blob([editor.value], { type: 'text/markdown' }), name);
    toast(t('exported'));
  } catch {
    toast(t('exportFailed'));
  }
}

function clearDraft() {
  if (editor.value === '' && !saveTimer) return;
  if (!window.confirm(t('clearConfirm'))) return;
  applyEdit({ value: '', selectionStart: 0, selectionEnd: 0 });
  flushSave();
}

// MARK: - Layout

function setMode(mode) {
  if (state.mode === mode) return;
  state.mode = mode;
  syncWorkspace();
  scheduleSave();
}

function syncWorkspace() {
  workspace.dataset.mode = state.mode;
  modeBar.replaceChildren(segments(
    [
      { id: 'write', label: t('modeWrite') },
      { id: 'split', label: t('modeSplit') },
      { id: 'preview', label: t('modePreview') },
    ],
    state.mode,
    setMode,
    t('modeLabel'),
  ));
  if (state.mode !== 'write') renderPreview();
}

function syncTablePanel() {
  tablePanel.hidden = !state.showTable;
}

function build() {
  const editorPane = h('section', { class: 'pane editor-pane' }, toolbar, tablePanel, editor);
  const previewPane = h('section', { class: 'pane preview-pane' },
    h('div', { class: 'pane-label' }, t('preview')),
    preview);
  workspace.append(editorPane, previewPane);
  const actions = h('div', { class: 'mk-actions actions' },
    h('button', { type: 'button', class: 'mk-button small', 'data-action': 'copy-markdown', onclick: copyMarkdown }, t('copyMarkdown')),
    h('button', { type: 'button', class: 'mk-button secondary small', 'data-action': 'copy-html', onclick: copyHtml }, t('copyHtml')),
    h('button', { type: 'button', class: 'mk-button secondary small', 'data-action': 'export', onclick: exportMarkdown }, t('exportMarkdown')),
    h('button', { type: 'button', class: 'mk-button danger small', 'data-action': 'clear', onclick: clearDraft }, t('clear')));
  render(
    root,
    header(t('title'), t('subtitle')),
    modeBar,
    workspace,
    h('div', { class: 'meta' }, statsNode, saveNode),
    actions,
  );
  syncWorkspace();
  syncTablePanel();
  updateStats();
  renderPreview();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden && saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    store.set('draft', currentDraft()).catch(() => {});
  }
});
window.addEventListener('pagehide', () => {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = undefined;
    store.set('draft', currentDraft()).catch(() => {});
  }
});

build();
host.ready();
