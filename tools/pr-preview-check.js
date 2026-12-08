#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * node tools/pr-preview-check.js <artifact-dir> <out-dir>
 *
 * Runs in the privileged "PR preview publish" workflow, from main's own copy.
 * The artifact was built from a pull request, possibly from a fork, so it is
 * treated as untrusted data and never executed. This script:
 *
 *   - checks pull-request.json against the GitHub API: the pull request must be
 *     open and its head must be the commit the build ran on (HEAD_SHA);
 *   - accepts only dev/v1/catalog.json and dev/v1/apps/<slug>/package.zip, within
 *     size limits, and checks every package's size and SHA-256 against the catalog;
 *   - removes browser-copy and icon URLs (no HTML or SVG is published), and
 *     records the pull request and the apps it changed in the catalog;
 *   - writes the result to <out-dir> and the pull request number to $GITHUB_OUTPUT.
 *
 * Environment: REPO (owner/name), HEAD_SHA, GH_TOKEN, GITHUB_OUTPUT (optional).
 * Uses only Node's standard library.
 */

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const MAX_CATALOG_BYTES = 2 * 1024 * 1024;
const MAX_PACKAGE_BYTES = 5 * 1024 * 1024;
const MAX_TOTAL_BYTES = 100 * 1024 * 1024;
const MAX_APPS = 200;
const SLUG = /^[a-z][a-z0-9-]{1,30}$/;
const SHA256 = /^[0-9a-f]{64}$/;
const SHA1 = /^[0-9a-f]{40}$/;

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

function listFiles(dir, base = dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) fail(`symbolic link in the artifact: ${path.relative(base, full)}`);
    if (entry.isDirectory()) out.push(...listFiles(full, base));
    else if (entry.isFile()) out.push(path.relative(base, full).split(path.sep).join('/'));
    else fail(`unexpected file type in the artifact: ${path.relative(base, full)}`);
  }
  return out;
}

async function pullRequest(repo, number, token) {
  const response = await fetch(`https://api.github.com/repos/${repo}/pulls/${number}`, {
    headers: {
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!response.ok) fail(`GitHub API answered ${response.status} for pull request ${number}`);
  return response.json();
}

async function main() {
  const [artifactDir, outDir] = process.argv.slice(2);
  if (!artifactDir || !outDir) fail('usage: pr-preview-check.js <artifact-dir> <out-dir>');
  const { REPO, HEAD_SHA, GH_TOKEN, GITHUB_OUTPUT } = process.env;
  if (!/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/.test(REPO || '')) fail('REPO is not owner/name');
  if (!SHA1.test(HEAD_SHA || '')) fail('HEAD_SHA is not a commit hash');

  // 1. Which pull request, confirmed by the API rather than by the artifact.
  const files = listFiles(artifactDir);
  if (!files.includes('pull-request.json')) fail('pull-request.json is missing');
  let claimed;
  try {
    claimed = JSON.parse(fs.readFileSync(path.join(artifactDir, 'pull-request.json'), 'utf8'));
  } catch {
    fail('pull-request.json is not JSON');
  }
  const number = claimed && claimed.number;
  if (!Number.isInteger(number) || number < 1 || number > 10_000_000) fail('pull-request.json has no valid number');
  // The app folders the pull request changed. Optional so an artifact built
  // before this field existed still publishes; then every app it carries shows.
  let changedApps = null;
  if (claimed.changedApps !== undefined) {
    if (!Array.isArray(claimed.changedApps) || claimed.changedApps.length > MAX_APPS) fail('pull-request.json changedApps is not a list of app folders');
    const seen = new Set();
    for (const slug of claimed.changedApps) {
      if (typeof slug !== 'string' || !SLUG.test(slug)) fail('pull-request.json changedApps has an invalid app folder');
      if (seen.has(slug)) fail(`pull-request.json lists ${slug} twice`);
      seen.add(slug);
    }
    changedApps = [...seen].sort();
  }
  const pr = await pullRequest(REPO, number, GH_TOKEN);
  if (pr.state !== 'open') fail(`pull request #${number} is ${pr.state}`);
  if (!pr.head || pr.head.sha !== HEAD_SHA) fail(`pull request #${number} is now at ${pr.head && pr.head.sha}, not ${HEAD_SHA}; a newer build will publish`);

  // 2. Only the files a host reads.
  const allowed = /^(pull-request\.json|dev\/v1\/catalog\.json|dev\/v1\/apps\/[a-z][a-z0-9-]{1,30}\/package\.zip)$/;
  const extra = files.filter((file) => !allowed.test(file));
  if (extra.length) fail(`unexpected files in the artifact: ${extra.slice(0, 5).join(', ')}`);
  let total = 0;
  for (const file of files) total += fs.statSync(path.join(artifactDir, file)).size;
  if (total > MAX_TOTAL_BYTES) fail(`the artifact is ${total} bytes; the limit is ${MAX_TOTAL_BYTES}`);

  const catalogFile = path.join(artifactDir, 'dev', 'v1', 'catalog.json');
  if (!fs.existsSync(catalogFile)) fail('dev/v1/catalog.json is missing');
  if (fs.statSync(catalogFile).size > MAX_CATALOG_BYTES) fail('catalog.json is too large');
  let doc;
  try {
    doc = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
  } catch {
    fail('catalog.json is not JSON');
  }
  if (!doc || doc.format !== 'open-mini-apps-dev' || doc.formatVersion !== 1) fail('catalog.json is not an open-mini-apps-dev v1 document');
  const apps = doc.catalog && doc.catalog.apps;
  if (!Array.isArray(apps) || apps.length > MAX_APPS) fail('catalog.apps is missing or too long');
  if (changedApps) {
    // The catalog may carry only the apps the pull request changed. Anything
    // else means the build and the record disagree, so publish neither.
    const changed = new Set(changedApps);
    const stray = apps.map((listing) => listing && listing.slug).filter((slug) => SLUG.test(slug || '') && !changed.has(slug));
    if (stray.length) fail(`catalog.json lists apps the pull request did not change: ${stray.slice(0, 5).join(', ')}`);
    const problems = Array.isArray(doc.problems) ? doc.problems : [];
    const strayProblems = problems.map((problem) => problem && problem.slug).filter((slug) => SLUG.test(slug || '') && !changed.has(slug));
    if (strayProblems.length) fail(`catalog.json reports problems for apps the pull request did not change: ${strayProblems.slice(0, 5).join(', ')}`);
  }

  // 3. Every listed package is present and matches its listing.
  fs.rmSync(outDir, { recursive: true, force: true });
  const written = new Set();
  for (const listing of apps) {
    const slug = listing && listing.slug;
    const pkg = listing && listing.package;
    if (!SLUG.test(slug || '') || !pkg || !SHA256.test(pkg.sha256 || '')) fail(`listing ${slug} is malformed`);
    if (written.has(slug)) fail(`listing ${slug} appears twice`);
    if (pkg.url !== `apps/${slug}/package.zip?sha256=${pkg.sha256}`) fail(`listing ${slug} has an unexpected package URL`);
    const source = path.join(artifactDir, 'dev', 'v1', 'apps', slug, 'package.zip');
    if (!fs.existsSync(source)) fail(`package for ${slug} is missing`);
    const data = fs.readFileSync(source);
    if (data.length > MAX_PACKAGE_BYTES || data.length !== pkg.size) fail(`package for ${slug} is not the size its listing says`);
    if (crypto.createHash('sha256').update(data).digest('hex') !== pkg.sha256) fail(`package for ${slug} does not match its SHA-256`);
    const target = path.join(outDir, 'dev', 'v1', 'apps', slug, 'package.zip');
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, data);
    written.add(slug);
    delete listing.webUrl;
    if (listing.icon) delete listing.icon.url;
  }

  doc.live = false;
  doc.pullRequest = {
    number,
    headSha: HEAD_SHA,
    url: pr.html_url,
    title: String(pr.title || '').slice(0, 200),
    author: pr.user && pr.user.login,
    ...(changedApps ? { changedApps } : {}),
  };
  delete doc.states;
  const outCatalog = path.join(outDir, 'dev', 'v1', 'catalog.json');
  fs.mkdirSync(path.dirname(outCatalog), { recursive: true });
  fs.writeFileSync(outCatalog, `${JSON.stringify(doc, null, 2)}\n`);

  const problems = Array.isArray(doc.problems) ? doc.problems : [];
  // The comment repeats only values that cannot carry markdown: checked slugs and versions.
  const version = (v) => (/^\d{1,6}\.\d{1,6}\.\d{1,6}$/.test(v || '') ? v : '?');
  const problemSlugs = problems.map((p) => (p && SLUG.test(p.slug || '') ? p.slug : null)).filter(Boolean);
  const summary = [
    `Apps: ${apps.map((a) => `\`${a.slug}\` ${version(a.version)}`).join(', ') || 'none'}`,
    problems.length ? `Cannot be packaged: ${problemSlugs.map((slug) => `\`${slug}\``).join(', ') || `${problems.length} app(s)`}` : '',
  ].filter(Boolean).join('\n');
  if (GITHUB_OUTPUT) {
    fs.appendFileSync(GITHUB_OUTPUT, `number=${number}\n`);
    fs.appendFileSync(GITHUB_OUTPUT, `summary<<EOF_SUMMARY\n${summary.replace(/EOF_SUMMARY/g, '')}\nEOF_SUMMARY\n`);
  }
  console.log(`pull request #${number} at ${HEAD_SHA.slice(0, 7)}: ${apps.length} apps, ${problems.length} with problems`);
}

main().catch((error) => fail(error && error.message ? error.message : String(error)));
