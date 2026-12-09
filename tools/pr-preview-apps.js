#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * prints the apps a pull request changed, comma separated:
 *
 *   node tools/pr-preview-apps.js <base-sha> <head-sha>
 *
 * The PR preview build passes the result to `dev --apps`, so the preview
 * catalogs only the app folders the pull request added or edited. A folder the
 * pull request deleted is left out: there is nothing to build. Uses git and
 * only Node's standard library.
 */

const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const SLUG = /^[a-z][a-z0-9-]{1,30}$/;
const SHA = /^[0-9a-f]{40}$/;

/**
 * Slugs of the app folders `files` touch, sorted and without duplicates.
 * `hasApp` is a predicate, or an apps/ directory to look for a miniapp.json;
 * folders without a manifest (deleted or incomplete) are left out.
 */
function changedApps(files, hasApp) {
  const exists = typeof hasApp === 'function' ? hasApp : (slug) => fs.existsSync(path.join(hasApp, slug, 'miniapp.json'));
  const slugs = new Set();
  for (const file of files) {
    const match = /^apps\/([^/]+)\//.exec(file);
    if (match && SLUG.test(match[1])) slugs.add(match[1]);
  }
  return [...slugs].filter(exists).sort();
}

function main() {
  const [base, head] = process.argv.slice(2);
  if (!SHA.test(base || '') || !SHA.test(head || '')) {
    console.error('usage: pr-preview-apps.js <base-sha> <head-sha>');
    process.exit(1);
  }
  // Three dots: only the commits on the pull request, not whatever landed on
  // its base branch since it forked. Full history is checked out in the workflow.
  const diff = execFileSync('git', ['diff', '--name-only', '--diff-filter=ACMR', `${base}...${head}`], { encoding: 'utf8' });
  // The manifest at the head commit, not the working tree, so the answer is the
  // same whatever branch is checked out.
  const tree = execFileSync('git', ['ls-tree', '-r', '--name-only', head, '--', 'apps'], { encoding: 'utf8' });
  const headApps = new Set();
  for (const file of tree.split('\n')) {
    const match = /^apps\/([^/]+)\/miniapp\.json$/.exec(file);
    if (match) headApps.add(match[1]);
  }
  console.log(changedApps(diff.split('\n').filter(Boolean), (slug) => headApps.has(slug)).join(','));
}

if (require.main === module) main();

module.exports = { changedApps };
