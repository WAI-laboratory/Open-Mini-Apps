import { CATEGORIES, SAFE_BACKUP_COMMAND, SCENARIOS, searchScenarios } from '../../apps/git-rescue/src/scenarios.js';
import { STRINGS } from '../../apps/git-rescue/src/strings.js';

const LOCALES = ['en', 'ko', 'ja', 'zh-Hans', 'zh-Hant', 'fr', 'es', 'pt-BR', 'ru', 'nl', 'ar'];

const makeT = (lang: string) => {
  const tables = STRINGS as Record<string, Record<string, string>>;
  const table = tables[lang] || tables.en;
  const fallback = tables.en;
  const t: any = (key: string, vars?: Record<string, unknown>) => {
    const template = table[key] ?? fallback[key] ?? key;
    if (!vars) return template;
    return template.replace(/\{(\w+)\}/g, (_, name: string) => (vars[name] === undefined ? `{${name}}` : String(vars[name])));
  };
  t.locale = lang;
  return t;
};

const localizedItems = (lang: string) => {
  const t = makeT(lang);
  return SCENARIOS.map((scenario) => ({
    ...scenario,
    title: t(scenario.titleKey),
    summary: t(scenario.summaryKey),
  }));
};

describe('Git Rescue scenarios', () => {
  test('has twelve unique scenarios with valid categories and commands', () => {
    expect(SCENARIOS).toHaveLength(12);
    expect(new Set(SCENARIOS.map((scenario) => scenario.id)).size).toBe(12);
    for (const scenario of SCENARIOS) {
      expect(CATEGORIES).toContain(scenario.category);
      expect(['rewrite', 'destructive', null]).toContain(scenario.warning);
      expect(scenario.commands.length).toBeGreaterThan(0);
      expect(scenario.commands.every((command) => typeof command === 'string' && command.startsWith('git '))).toBe(true);
      expect(scenario.keywords.length).toBeGreaterThan(0);
    }
    expect(SAFE_BACKUP_COMMAND).toBe('git branch backup-before-rescue');
  });

  test('uses the expected safe commands for key recoveries', () => {
    const byId = Object.fromEntries(SCENARIOS.map((scenario) => [scenario.id, scenario]));
    expect(byId['amend-message'].commands).toEqual(['git commit --amend -m "New message"', 'git push --force-with-lease']);
    expect(byId['uncommit-keep'].commands).toEqual(['git reset --soft HEAD~1']);
    expect(byId['revert-pushed'].commands).toEqual(['git revert <commit-hash>', 'git push']);
    expect(byId['unstage-file'].commands).toEqual(['git restore --staged <file>']);
    expect(byId['discard-file'].commands).toEqual(['git restore <file>']);
    expect(byId['move-commit-to-branch'].commands).toEqual([
      'git branch feature/my-change',
      'git reset --hard HEAD~1',
      'git switch feature/my-change',
    ]);
    expect(byId['recover-deleted-branch'].commands).toEqual(['git reflog', 'git branch <branch-name> <commit-hash>']);
    expect(byId['restore-deleted-file'].commands).toEqual([
      'git log --oneline -- <file>',
      'git restore --source=<commit-hash> <file>',
    ]);
    expect(byId['find-string-commit'].commands).toEqual(['git log -S "search text" --oneline', 'git show <commit-hash>']);
  });

  test('marks history-rewriting and destructive guides for caution', () => {
    const byId = Object.fromEntries(SCENARIOS.map((scenario) => [scenario.id, scenario]));
    expect(byId['amend-message'].warning).toBe('rewrite');
    expect(byId['uncommit-keep'].warning).toBe('rewrite');
    expect(byId['discard-file'].warning).toBe('destructive');
    expect(byId['move-commit-to-branch'].warning).toBe('destructive');
    expect(byId['revert-pushed'].warning).toBeNull();
    expect(byId['unstage-file'].warning).toBeNull();
  });
});

describe('Git Rescue search', () => {
  const items = localizedItems('en');

  test('returns everything by default and filters categories', () => {
    expect(searchScenarios(items)).toHaveLength(12);
    expect(searchScenarios(items, { query: '   ', category: 'all' })).toHaveLength(12);
    const ids = (options: any) => searchScenarios(items, options).map((item) => item.id);
    expect(ids({ category: 'undo' })).toEqual(['amend-message', 'uncommit-keep', 'revert-pushed', 'undo-rebase']);
    expect(ids({ category: 'stage' })).toEqual(['unstage-file', 'discard-file']);
    expect(ids({ category: 'branch' })).toEqual(['move-commit-to-branch', 'recover-deleted-branch']);
    expect(ids({ category: 'recover' })).toEqual(['recover-hard-reset', 'restore-deleted-file']);
    expect(ids({ category: 'inspect' })).toEqual(['find-string-commit', 'find-file-history']);
  });

  test('matches title, summary, keywords and commands case-insensitively', () => {
    const ids = (query: string, category = 'all') =>
      searchScenarios(items, { query, category }).map((item) => item.id);
    expect(ids('revert')).toContain('revert-pushed');
    expect(ids('--soft')).toEqual(['uncommit-keep']);
    expect(ids('FORCE-WITH-LEASE')).toEqual(['amend-message']);
    expect(ids('git switch')).toEqual(['move-commit-to-branch']);
    expect(ids('hard reset')).toContain('recover-hard-reset');
    expect(ids('blame')).toEqual(['find-file-history']);
    expect(ids('undo pushed')).toContain('revert-pushed');
    expect(ids('undo pushed')).not.toContain('discard-file');
    expect(ids('branch', 'inspect')).toEqual([]);
    expect(ids('no-such-term')).toEqual([]);
  });

  test('searches localized content too', () => {
    const ko = localizedItems('ko');
    const ids = (query: string, category = 'all') =>
      searchScenarios(ko, { query, category }).map((item) => item.id);
    expect(ids('브랜치').length).toBeGreaterThan(0);
    expect(ids('브랜치', 'branch')).toEqual(['move-commit-to-branch', 'recover-deleted-branch']);
    expect(ids('커밋 메시지')).toEqual(['amend-message']);
  });
});

describe('Git Rescue localization and manifest', () => {
  test('has every string in all supported locales with matching placeholders', () => {
    expect(Object.keys(STRINGS)).toEqual(LOCALES);
    const tables = STRINGS as Record<string, Record<string, string>>;
    const en = tables.en;
    const keys = Object.keys(en).sort();
    const vars = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]).sort();
    for (const code of LOCALES) {
      expect(Object.keys(tables[code]).sort()).toEqual(keys);
      for (const key of keys) {
        expect(tables[code][key].trim().length).toBeGreaterThan(0);
        expect(vars(tables[code][key])).toEqual(vars(en[key]));
      }
    }
  });

  test('every scenario has a title and summary in every locale', () => {
    for (const code of LOCALES) {
      const table = (STRINGS as any)[code] as Record<string, string>;
      for (const scenario of SCENARIOS) {
        expect(table[scenario.titleKey]?.length).toBeGreaterThan(0);
        expect(table[scenario.summaryKey]?.length).toBeGreaterThan(0);
      }
    }
  });

  test('manifest is localized for all supported locales', () => {
    const manifest = require('../../apps/git-rescue/miniapp.json');
    for (const field of ['name', 'subtitle', 'description', 'releaseNotes']) {
      expect(Object.keys(manifest[field]).sort()).toEqual([...LOCALES].sort());
      for (const code of LOCALES) expect(manifest[field][code].trim().length).toBeGreaterThan(0);
    }
    expect(Object.keys(manifest.privacy.summary).sort()).toEqual([...LOCALES].sort());
    for (const code of LOCALES) expect(manifest.privacy.summary[code].trim().length).toBeGreaterThan(0);
    expect(manifest.runtime).toBe(1);
    expect(manifest.offline).toBe('full');
    expect(manifest.network).toEqual([]);
    expect(manifest.permissions).toEqual([]);
  });
});
