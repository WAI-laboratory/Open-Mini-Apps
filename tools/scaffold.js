/* eslint-disable no-console */
/** `npm run miniapps -- new <slug>`: copies template into apps/<slug>. */

const fs = require('fs');
const path = require('path');
const { APP_ID, ContractError, RESERVED_SLUGS, SLUG } = require('./lib/contract');
const platform = require('./lib/platform');

function scaffold(slug, { id, name } = {}) {
  if (!slug || !SLUG.test(slug) || RESERVED_SLUGS.includes(slug)) {
    throw new ContractError('Usage: new <slug> [--id com.sobabear.x] [--name "Name"] (slug: lower-case letters, digits, hyphens)');
  }
  const appId = id || `com.sobabear.${slug.replace(/-/g, '')}`;
  if (!APP_ID.test(appId)) throw new ContractError(`${appId} is not a valid app id`);
  const existing = platform.listSources().find((s) => s.manifest.id === appId || s.slug === slug);
  const ledger = platform.loadLedger();
  if (existing || ledger.apps[appId] || Object.values(ledger.apps).some((a) => a.slug === slug)) {
    throw new ContractError(`${slug} / ${appId} is already taken`);
  }
  const displayName = name || slug.replace(/(^|-)([a-z])/g, (_, sep, c) => `${sep ? ' ' : ''}${c.toUpperCase()}`);
  const from = path.join(platform.ROOT, 'template');
  const to = path.join(platform.ROOT, 'apps', slug);
  for (const rel of platform.walk(from)) {
    const text = fs
      .readFileSync(path.join(from, rel), 'utf8')
      .replace(/__ID__/g, appId)
      .replace(/__SLUG__/g, slug)
      .replace(/__NAME__/g, displayName);
    const target = path.join(to, ...rel.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  console.log(`Created apps/${slug} (${appId}, status "draft").`);
  console.log(`Next: npm run miniapps -- preview ${slug}`);
}

module.exports = { scaffold };
