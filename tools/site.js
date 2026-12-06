/* eslint-disable no-console */
/**
 * Builds the website into dist/ for Cloudflare (wrangler.jsonc):
 *
 *   dist/                       a copy of public/ (signed catalog, packages, browser copies)
 *   dist/index.html             what Open Mini Apps is
 *   dist/mini-apps/             the directory (Guideline 4.7.4 index)
 *   dist/mini-apps/<slug>/      one page per app: the universal link hosts open
 *   dist/mini-apps/_site/       the pages' CSS and JS (slugs cannot start with "_")
 *   dist/_headers, _redirects   caching, CSP and "Open in browser"
 *
 * On sobabear.com only /mini-apps* and /api/mini-apps/* reach Cloudflare (docs/deploy.md), so
 * everything a page loads lives under /mini-apps/. The home page at / is seen only on workers.dev.
 *
 * Pages are rendered only from the signed catalog, so a merged but unpublished
 * app never appears. No inline scripts or styles: the pages run under a CSP.
 *
 *   node tools/site.js [--out dist]
 */

const fs = require('fs');
const path = require('path');
const config = require('./lib/config');
const published = require('./lib/published');

const ROOT = path.resolve(__dirname, '..');
const SITE_ASSETS = '/mini-apps/_site';
const OFFLINE_LABEL = {
  full: 'Works offline',
  partial: 'Works offline · some features need internet',
  none: 'Needs internet',
};
const PAGE_CSP = "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

const esc = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
const kb = (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`;
// JSON inside <script type="application/ld+json">: only "</" can end the element early.
const ldJson = (value) => JSON.stringify(value).replace(/</g, '\\u003c');

function layout({ title, description, canonical, body, jsonLd, scripts = [] }) {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
<link rel="stylesheet" href="${SITE_ASSETS}/site.css">
${jsonLd ? `<script type="application/ld+json">${ldJson(jsonLd)}</script>` : ''}
</head>
<body>
<header class="top"><a class="brand" href="/mini-apps/">${esc(config.name)}</a><nav><a href="/mini-apps/">Mini-apps</a><a href="${esc(config.repository)}">GitHub</a></nav></header>
<main>
${body}
</main>
<footer class="foot"><p>Open source under the MIT License · <a href="${esc(config.repository)}">Contribute a mini-app</a> · <a href="mailto:${esc(config.supportEmail)}">Contact</a></p></footer>
${scripts.map((src) => `<script src="${esc(src)}" defer></script>`).join('\n')}
</body>
</html>
`;
}

function availableHosts(app) {
  return config.hosts.filter((host) => !app?.hosts || app.hosts.includes(host.id));
}

function hostLinks(app) {
  return availableHosts(app)
    .map((h) => `<a class="button secondary" href="${esc(h.url)}">Get ${esc(h.name)} (${esc(h.platform)})</a>`)
    .join('\n');
}

function clickAttributes(app, event) {
  return `data-miniapp-event="${event}" data-miniapp-id="${esc(app.id)}" data-miniapp-version="${esc(app.version)}"`;
}

function appCard(app) {
  const haystack = [...Object.values(app.name), ...Object.values(app.subtitle), ...Object.values(app.description), ...app.tags].join(' ').toLowerCase();
  const icon = app.icon.url
    ? `<img class="icon" src="${esc(published.sitePath(app.icon.url))}" alt="" width="56" height="56">`
    : `<span class="icon" aria-hidden="true"></span>`;
  return `<a class="card" href="/mini-apps/${esc(app.slug)}/" ${clickAttributes(app, 'app_card_clicked')} data-category="${esc(app.category)}" data-search="${esc(haystack)}">
${icon}<span class="copy"><strong>${esc(app.name.en)}</strong><span>${esc(app.subtitle.en)}</span><span class="meta">${esc(OFFLINE_LABEL[app.offline])}</span></span>
</a>`;
}

function homePage(catalog) {
  const count = catalog.apps.length;
  return layout({
    title: `${config.name}: small, open-source tools`,
    description: 'Small, focused web tools that install into apps in one tap and keep working offline. Anyone can contribute one with a pull request.',
    canonical: `${config.origin}/`,
    body: `<section class="hero">
<h1>${esc(config.name)}</h1>
<p class="lead">Small, focused tools: unit converters, timers, calculators, developer utilities. Each one runs in the browser and installs into a host app in one tap, where most keep working with no connection.</p>
<p class="actions"><a class="button" href="/mini-apps/">Browse ${count} mini-app${count === 1 ? '' : 's'}</a><a class="button secondary" href="${esc(config.repository)}">Build one on GitHub</a></p>
</section>
<section class="points">
<div><h2>Private by design</h2><p>Every mini-app gets its own sandbox. It cannot read the host app's data, other mini-apps, or anything on your device, and most make no network requests at all.</p></div>
<div><h2>Reviewed and signed</h2><p>Each release is reviewed, packaged, and signed. Hosts install only packages whose signature and checksum match the catalog.</p></div>
<div><h2>Open to contributors</h2><p>A mini-app is plain HTML, CSS and JavaScript. Open a pull request with yours; once it is reviewed it ships to every host app.</p></div>
</section>
<section><h2>Where to use them</h2><p class="actions">${hostLinks()}</p></section>`,
  });
}

function directoryPage(catalog) {
  const apps = catalog.apps.filter((a) => a.status === 'published');
  const used = new Set(apps.map((a) => a.category));
  const categories = catalog.categories.filter((c) => used.has(c.id));
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${config.name} directory`,
    url: `${config.origin}/mini-apps`,
    itemListElement: apps.map((app, index) => ({ '@type': 'ListItem', position: index + 1, url: app.canonicalUrl, name: app.name.en })),
  };
  return layout({
    title: `Mini-apps · ${config.name}`,
    description: 'Every published mini-app, with what it does, what it stores, and whether it works offline.',
    canonical: `${config.origin}/mini-apps`,
    jsonLd,
    scripts: [`${SITE_ASSETS}/directory.js`, `${SITE_ASSETS}/analytics.js`],
    body: `<h1>Mini-apps</h1>
<p class="lead">Open any of them in the browser, or install them in a host app, where most keep working offline.</p>
<p class="actions">${hostLinks()}</p>
<div class="filters">
<input type="search" id="q" placeholder="Search mini-apps" aria-label="Search mini-apps">
<div class="chips" role="group" aria-label="Categories">
<button type="button" class="chip" data-filter="" aria-pressed="true">All</button>
${categories.map((c) => `<button type="button" class="chip" data-filter="${esc(c.id)}" aria-pressed="false">${esc(c.name.en)}</button>`).join('\n')}
</div>
</div>
<section class="grid" id="apps" aria-label="Mini-apps">
${apps.map(appCard).join('\n')}
</section>
<p class="muted" id="empty" hidden>No mini-app matches your search.</p>`,
  });
}

function appPage(app, catalog) {
  const category = catalog.categories.find((c) => c.id === app.category);
  const categoryName = category ? category.name.en : app.category;
  const updated = new Date(app.publishedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
  const support = catalog.support && catalog.support.email;
  const report = support ? `mailto:${support}?subject=${encodeURIComponent(`Mini-app report: ${app.name.en} ${app.version}`)}` : null;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'SoftwareApplication',
    name: app.name.en,
    description: app.description.en,
    url: app.canonicalUrl,
    applicationCategory: `${categoryName}Application`,
    operatingSystem: ['Web', ...availableHosts(app).map((host) => host.platform)].join(', '),
    softwareVersion: app.version,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
  const info = [
    ['Category', categoryName],
    ['Version', `${app.version} · ${updated}`],
    ...(app.package ? [['Download', `${kb(app.package.size)} (${kb(app.package.unpackedSize)} installed)`]] : []),
    ['Offline', OFFLINE_LABEL[app.offline]],
    ['Network', app.network.length ? `Connects only to ${app.network.join(', ')}` : 'Makes no network requests'],
    ['Data', app.privacy.summary.en],
    ['Age rating', app.ageRating],
    ['Identifier', app.id],
  ];
  return layout({
    title: `${app.name.en} · ${config.name}`,
    description: app.subtitle.en,
    canonical: app.canonicalUrl,
    jsonLd,
    scripts: [`${SITE_ASSETS}/analytics.js`],
    body: `<nav class="meta" aria-label="Breadcrumb"><a href="/mini-apps/">Mini-apps</a> / ${esc(app.name.en)}</nav>
<header class="app-hero">
${app.icon.url ? `<img class="icon large" src="${esc(published.sitePath(app.icon.url))}" alt="" width="96" height="96">` : ''}
<div>
<h1>${esc(app.name.en)}</h1>
<p class="lead">${esc(app.subtitle.en)}</p>
<p class="actions"><a class="button" href="/mini-apps/${esc(app.slug)}/launch" ${clickAttributes(app, 'browser_open_clicked')}>Open in browser</a>
${hostLinks(app)}</p>
</div>
</header>
<section>
<p>${esc(app.description.en)}</p>
${app.name.ko ? `<p lang="ko"><strong>${esc(app.name.ko)}</strong> — ${esc(app.description.ko)}</p>` : ''}
</section>
${
  app.screenshots.length
    ? `<section class="shots" aria-label="Screenshots">${app.screenshots
        .map((shot, i) => `<img src="${esc(published.sitePath(shot))}" alt="${esc(`${app.name.en} screenshot ${i + 1}`)}" loading="lazy" width="390" height="844">`)
        .join('')}</section>`
    : ''
}
<section><h2>What’s new in ${esc(app.version)}</h2><p>${esc(app.releaseNotes.en)}</p></section>
<section><h2>Information</h2>
<dl class="info">${info.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
${report ? `<p class="meta">Something wrong or inappropriate? <a href="${esc(report)}">Report a problem</a></p>` : ''}
</section>`,
  });
}

function notFoundPage() {
  return layout({
    title: `Not found · ${config.name}`,
    description: 'This page does not exist.',
    body: '<h1>Not found</h1><p>This page does not exist. <a href="/mini-apps/">Browse the mini-apps</a>.</p>',
  });
}

function write(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, contents);
}

function build(out = path.join(ROOT, 'dist')) {
  const catalog = published.loadPublishedCatalog(ROOT);
  fs.rmSync(out, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'public'), out, { recursive: true });
  fs.cpSync(path.join(ROOT, 'tools', 'site-assets'), path.join(out, ...SITE_ASSETS.split('/').filter(Boolean)), { recursive: true });

  write(path.join(out, 'index.html'), homePage(catalog));
  write(path.join(out, 'mini-apps', 'index.html'), directoryPage(catalog));
  for (const app of catalog.apps) write(path.join(out, 'mini-apps', app.slug, 'index.html'), appPage(app, catalog));
  write(path.join(out, '404.html'), notFoundPage());

  const pageHeaders = [
    ['Content-Security-Policy', PAGE_CSP],
    ['X-Content-Type-Options', 'nosniff'],
    ['Referrer-Policy', 'strict-origin-when-cross-origin'],
  ];
  const rules = [
    ...published.headerRules(ROOT),
    // The site's own pages. Rules for mini-app files come first and never match these paths.
    { path: '/', headers: pageHeaders },
    { path: '/mini-apps/', headers: pageHeaders },
    { path: '/mini-apps/:slug/', headers: pageHeaders },
  ];
  if (rules.length > published.MAX_HEADER_RULES) throw new Error(`${rules.length} header rules; Cloudflare allows ${published.MAX_HEADER_RULES}.`);
  write(path.join(out, '_headers'), published.renderHeaders(rules));
  write(path.join(out, '_redirects'), published.renderRedirects(published.launchRedirects(ROOT)));
  return { out, apps: catalog.apps.length, sequence: catalog.sequence, headerRules: rules.length };
}

if (require.main === module) {
  const i = process.argv.indexOf('--out');
  const result = build(i > 0 ? path.resolve(process.argv[i + 1]) : undefined);
  console.log(`site: ${result.apps} apps from catalog sequence ${result.sequence}, ${result.headerRules} header rules → ${path.relative(process.cwd(), result.out)}`);
}

module.exports = { build };
