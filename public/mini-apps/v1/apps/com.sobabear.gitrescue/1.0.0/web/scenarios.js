/**
 * Curated Git rescue scenarios for the mobile app.
 *
 * Each scenario is original copy paired with standard Git commands. Titles and
 * summaries live in strings.js so every supported locale can translate them;
 * commands and keywords stay language-neutral so search works everywhere.
 */

export const CATEGORIES = ['undo', 'stage', 'branch', 'recover', 'inspect'];
export const SAFE_BACKUP_COMMAND = 'git branch backup-before-rescue';

export const SCENARIOS = [
  {
    id: 'amend-message',
    category: 'undo',
    warning: 'rewrite',
    titleKey: 'scenarioAmendMessageTitle',
    summaryKey: 'scenarioAmendMessageSummary',
    keywords: ['amend', 'commit', 'message', 'force-with-lease', 'rewrite', 'push'],
    commands: ['git commit --amend -m "New message"', 'git push --force-with-lease'],
  },
  {
    id: 'uncommit-keep',
    category: 'undo',
    warning: 'rewrite',
    titleKey: 'scenarioUncommitKeepTitle',
    summaryKey: 'scenarioUncommitKeepSummary',
    keywords: ['reset', 'soft', 'undo', 'commit', 'HEAD~1', 'staged'],
    commands: ['git reset --soft HEAD~1'],
  },
  {
    id: 'revert-pushed',
    category: 'undo',
    warning: null,
    titleKey: 'scenarioRevertPushedTitle',
    summaryKey: 'scenarioRevertPushedSummary',
    keywords: ['revert', 'undo', 'pushed', 'shared', 'commit', 'push'],
    commands: ['git revert <commit-hash>', 'git push'],
  },
  {
    id: 'undo-rebase',
    category: 'undo',
    warning: 'destructive',
    titleKey: 'scenarioUndoRebaseTitle',
    summaryKey: 'scenarioUndoRebaseSummary',
    keywords: ['rebase', 'merge', 'ORIG_HEAD', 'reflog', 'reset', 'undo'],
    commands: ['git reflog', 'git reset --hard ORIG_HEAD'],
  },
  {
    id: 'unstage-file',
    category: 'stage',
    warning: null,
    titleKey: 'scenarioUnstageFileTitle',
    summaryKey: 'scenarioUnstageFileSummary',
    keywords: ['unstage', 'staged', 'restore', 'reset', 'file', 'commit'],
    commands: ['git restore --staged <file>'],
  },
  {
    id: 'discard-file',
    category: 'stage',
    warning: 'destructive',
    titleKey: 'scenarioDiscardFileTitle',
    summaryKey: 'scenarioDiscardFileSummary',
    keywords: ['discard', 'restore', 'checkout', 'file', 'local', 'changes'],
    commands: ['git restore <file>'],
  },
  {
    id: 'move-commit-to-branch',
    category: 'branch',
    warning: 'destructive',
    titleKey: 'scenarioMoveCommitTitle',
    summaryKey: 'scenarioMoveCommitSummary',
    keywords: ['main', 'master', 'branch', 'switch', 'reset', 'commit', 'move'],
    commands: ['git branch feature/my-change', 'git reset --hard HEAD~1', 'git switch feature/my-change'],
  },
  {
    id: 'recover-deleted-branch',
    category: 'branch',
    warning: null,
    titleKey: 'scenarioRecoverBranchTitle',
    summaryKey: 'scenarioRecoverBranchSummary',
    keywords: ['branch', 'deleted', 'reflog', 'recover', 'restore', 'commit'],
    commands: ['git reflog', 'git branch <branch-name> <commit-hash>'],
  },
  {
    id: 'recover-hard-reset',
    category: 'recover',
    warning: 'destructive',
    titleKey: 'scenarioRecoverHardResetTitle',
    summaryKey: 'scenarioRecoverHardResetSummary',
    keywords: ['hard', 'reset', 'lost', 'reflog', 'recover', 'commit'],
    commands: ['git reflog', 'git reset --hard <commit-hash>'],
  },
  {
    id: 'restore-deleted-file',
    category: 'recover',
    warning: null,
    titleKey: 'scenarioRestoreFileTitle',
    summaryKey: 'scenarioRestoreFileSummary',
    keywords: ['restore', 'deleted', 'file', 'commit', 'source', 'recover'],
    commands: ['git log --oneline -- <file>', 'git restore --source=<commit-hash> <file>'],
  },
  {
    id: 'find-string-commit',
    category: 'inspect',
    warning: null,
    titleKey: 'scenarioFindStringTitle',
    summaryKey: 'scenarioFindStringSummary',
    keywords: ['log', 'pickaxe', 'search', 'string', 'commit', 'show', '-S'],
    commands: ['git log -S "search text" --oneline', 'git show <commit-hash>'],
  },
  {
    id: 'find-file-history',
    category: 'inspect',
    warning: null,
    titleKey: 'scenarioFindFileTitle',
    summaryKey: 'scenarioFindFileSummary',
    keywords: ['log', 'blame', 'file', 'history', 'commit', 'line'],
    commands: ['git log --oneline -- <file>', 'git blame <file>'],
  },
];

/**
 * Filters already-localized scenario items by category and search query.
 * Every whitespace-separated token must match title, summary, keywords or a
 * command, so "undo pushed" and "revert" both find the right guide.
 */
export function searchScenarios(items, { query = '', category = 'all' } = {}) {
  const tokens = String(query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  return items.filter((item) => {
    if (category && category !== 'all' && item.category !== category) return false;
    if (!tokens.length) return true;
    const haystack = [item.title, item.summary, item.category, ...(item.keywords || []), ...(item.commands || [])]
      .join('\n')
      .toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
}
