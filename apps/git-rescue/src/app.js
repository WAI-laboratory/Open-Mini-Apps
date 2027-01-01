import { copyText, createI18n, h, header, host, render, toast } from './kit/kit.js';
import { STRINGS } from './strings.js';
import { CATEGORIES, SAFE_BACKUP_COMMAND, SCENARIOS, searchScenarios } from './scenarios.js';

const t = createI18n(STRINGS);
document.documentElement.lang = t.locale;
document.documentElement.dir = t.dir;
document.title = t('title');
const root = document.getElementById('app');

const CATEGORY_KEYS = {
  undo: 'catUndo',
  stage: 'catStage',
  branch: 'catBranch',
  recover: 'catRecover',
  inspect: 'catInspect',
};

const state = {
  query: '',
  category: 'all',
  selectedId: null,
  scroll: 0,
};

const localized = SCENARIOS.map((scenario) => ({
  ...scenario,
  title: t(scenario.titleKey),
  summary: t(scenario.summaryKey),
}));
const byId = new Map(localized.map((scenario) => [scenario.id, scenario]));

async function copy(value) {
  toast((await copyText(String(value))) ? t('copied') : t('copyFailed'));
}

function commandCard(command) {
  return h(
    'div',
    { class: 'command-card' },
    h('code', { class: 'command-code' }, command),
    h(
      'button',
      { type: 'button', class: 'mk-button secondary small copy-command', onclick: () => copy(command) },
      t('copy'),
    ),
  );
}

function warningKey(scenario) {
  return scenario.warning === 'rewrite' ? 'warningRewrite' : 'warningDestructive';
}

function tags(scenario) {
  return h(
    'span',
    { class: 'scenario-topline' },
    h('span', { class: `tag tag-${scenario.category}` }, t(CATEGORY_KEYS[scenario.category])),
    scenario.warning ? h('span', { class: 'tag tag-warning' }, `⚠ ${t('caution')}`) : null,
  );
}

// MARK: - Browse view

const viewBox = h('div');
const browseView = h('div', { class: 'view browse-view' });
const detailView = h('div', { class: 'view detail-view' });

const searchInput = h('input', {
  class: 'mk-input search-input',
  type: 'search',
  placeholder: t('searchPlaceholder'),
  'aria-label': t('searchPlaceholder'),
  autocapitalize: 'off',
  autocorrect: 'off',
  autocomplete: 'off',
  spellcheck: 'false',
  enterkeyhint: 'search',
});

const categoryBar = h('div', {
  class: 'mk-chips category-chips',
  role: 'group',
  'aria-label': t('categories'),
});
const categoryButtons = ['all', ...CATEGORIES].map((id) => {
  const label = id === 'all' ? t('catAll') : t(CATEGORY_KEYS[id]);
  const button = h(
    'button',
    {
      type: 'button',
      class: 'mk-chip',
      'aria-pressed': state.category === id ? 'true' : 'false',
      onclick: () => {
        state.category = id;
        syncCategories();
        updateList();
      },
    },
    label,
  );
  categoryBar.append(button);
  return [button, id];
});

const resultsNote = h('p', { class: 'mk-note results-note', 'aria-live': 'polite' });
const listBox = h('div', { class: 'list-box' });

const safePanel = h(
  'details',
  { class: 'mk-card panel safe-panel' },
  h('summary', null, t('safeTipTitle')),
  h('p', { class: 'mk-note safe-body' }, t('safeTipBody')),
  commandCard(SAFE_BACKUP_COMMAND),
);

browseView.append(
  h('div', { class: 'search-field' }, searchInput),
  categoryBar,
  resultsNote,
  safePanel,
  listBox,
  h('p', { class: 'mk-note privacy' }, t('privacy')),
);

function syncCategories() {
  for (const [button, id] of categoryButtons) {
    button.setAttribute('aria-pressed', state.category === id ? 'true' : 'false');
  }
}

function updateList() {
  const items = searchScenarios(localized, { query: state.query, category: state.category });
  resultsNote.textContent = t('results', { n: items.length });

  if (!items.length) {
    render(
      listBox,
      h(
        'div',
        { class: 'mk-empty empty-state' },
        h('p', { class: 'empty-title' }, t('emptyTitle')),
        h('p', { class: 'empty-body' }, t('emptyBody')),
      ),
    );
    return;
  }

  render(
    listBox,
    h(
      'ul',
      { class: 'mk-list scenario-list' },
      items.map((scenario) =>
        h(
          'li',
          null,
          h(
            'button',
            {
              type: 'button',
              class: 'mk-row scenario-row',
              onclick: () => openScenario(scenario.id),
            },
            h(
              'span',
              { class: 'mk-row-main' },
              tags(scenario),
              h('span', { class: 'mk-row-title' }, scenario.title),
              h('span', { class: 'mk-row-detail scenario-summary' }, scenario.summary),
            ),
            h('span', { class: 'chevron', 'aria-hidden': 'true' }, '›'),
          ),
        ),
      ),
    ),
  );
}

// MARK: - Detail view

function renderDetail(scenario) {
  render(
    detailView,
    h('button', { type: 'button', class: 'mk-button secondary small back-button', onclick: closeScenario }, t('back')),
    h(
      'article',
      { class: 'detail-card' },
      tags(scenario),
      h('h2', { class: 'detail-title' }, scenario.title),
      h('p', { class: 'detail-summary' }, scenario.summary),
      scenario.warning ? h('p', { class: 'warning-callout' }, `⚠ ${t(warningKey(scenario))}`) : null,
      h('h3', { class: 'commands-title' }, t('commands')),
      h('div', { class: 'commands' }, scenario.commands.map((command) => commandCard(command))),
      h('p', { class: 'mk-note placeholder-hint' }, t('placeholderHint')),
    ),
    h('p', { class: 'mk-note privacy' }, t('privacy')),
  );
}

function openScenario(id) {
  const scenario = byId.get(id);
  if (!scenario) return;
  state.selectedId = id;
  state.scroll = window.scrollY || 0;
  renderDetail(scenario);
  render(viewBox, detailView);
  window.scrollTo(0, 0);
}

function closeScenario() {
  state.selectedId = null;
  render(viewBox, browseView);
  requestAnimationFrame(() => window.scrollTo(0, state.scroll));
}

searchInput.addEventListener('input', () => {
  state.query = searchInput.value;
  updateList();
});

render(root, header(t('title'), t('subtitle')), viewBox);
render(viewBox, browseView);
updateList();
host.ready();
