export {};
/* The catalog and packages committed in public/mini-apps, as Cloudflare serves them (tools/site.js). */
const fs = require('fs');
const path = require('path');
const platform = require('../tools/lib/platform');
const published = require('../tools/lib/published');

const ROOT = path.resolve(__dirname, '..');

describe('published mini-apps', () => {
  test('verify passes on the repository as committed', () => {
    const { errors } = platform.verify();
    expect(errors).toEqual([]);
  });

  test('the catalog is signed by a trusted production key and lists the published apps', () => {
    const catalog = published.loadPublishedCatalog();
    expect(catalog.sequence).toBeGreaterThanOrEqual(1);
    const slugs = catalog.apps.map((a: any) => a.slug);
    expect(slugs).toEqual(expect.arrayContaining(['units', 'countdowns']));
    for (const app of catalog.apps) {
      expect(app.canonicalUrl).toBe(`${published.SITE_ORIGIN}/mini-apps/${app.slug}`);
      if (app.executionMode === 'packaged-web') {
        const file = path.join(ROOT, 'public', published.sitePath(app.package.url));
        expect(fs.statSync(file).size).toBe(app.package.size);
        expect(fs.existsSync(path.join(ROOT, 'public', published.sitePath(app.webUrl)))).toBe(true);
      }
    }
  });

  test("each listing's per-version fields match the manifest inside its package", () => {
    // Hosts refuse a package whose manifest disagrees with its signed listing.
    const { readPackage } = require('../tools/lib/zip');
    const catalog = published.loadPublishedCatalog();
    for (const app of catalog.apps.filter((a: any) => a.executionMode === 'packaged-web')) {
      const files = readPackage(fs.readFileSync(path.join(ROOT, 'public', published.sitePath(app.package.url))));
      const manifest = JSON.parse(files.find((f: any) => f.path === 'miniapp.json').data.toString('utf8'));
      expect({ id: manifest.id, version: manifest.version, offline: manifest.offline, network: manifest.network, widget: manifest.widget })
        .toEqual({ id: app.id, version: app.version, offline: app.offline, network: app.network, widget: app.widget });
    }
  });

  test('trusted keys never include the test fixture key', () => {
    const trusted = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/trusted-keys.json'), 'utf8')).keys;
    const testKey = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/fixtures/test-signing-key.json'), 'utf8'));
    expect(trusted.map((k: any) => k.publicKey)).not.toContain(testKey.publicKey);
    // Private keys never enter the repository.
    expect(JSON.stringify(trusted)).not.toMatch(/PRIVATE KEY/);
  });

  test('every published release gets its runtime CSP and immutable caching on the web', () => {
    const { runtimeCsp } = require('../tools/lib/contract');
    const rules = published.headerRules();
    const ledger = platform.loadLedger();
    for (const [id, app] of Object.entries<any>(ledger.apps)) {
      for (const release of app.releases) {
        const headers = published.resolveHeaders(rules, `/mini-apps/v1/apps/${id}/${release.version}/web/index.html`);
        expect(headers['content-security-policy']).toBe(runtimeCsp(release.manifest.network));
        expect(headers['content-security-policy']).toContain(`connect-src ${["'self'", ...release.manifest.network].join(' ')}`);
        expect(headers['cache-control']).toBe('public, max-age=31536000, immutable');
        expect(headers['referrer-policy']).toBe('no-referrer');
      }
    }
    const catalogHeaders = published.resolveHeaders(rules, '/mini-apps/v1/catalog.json');
    expect(catalogHeaders['cache-control']).toBe('public, max-age=60, must-revalidate');
    expect(catalogHeaders['access-control-allow-origin']).toBe('*');
    expect(published.resolveHeaders(rules, '/mini-apps/v1/apps/com.sobabear.units/app.json')['cache-control']).toBe('public, max-age=60, must-revalidate');
    expect(rules.length).toBeLessThanOrEqual(published.MAX_HEADER_RULES);
  });

  test('launch redirects point at the current browser copy', () => {
    const units = published.launchRedirects().find((r: any) => r.from === '/mini-apps/units/launch');
    expect(units.to).toMatch(/^\/mini-apps\/v1\/apps\/com\.sobabear\.units\/\d+\.\d+\.\d+\/web\/$/);
    expect(units.status).toBe(302);
  });

  test('the app site association covers mini-app pages for the configured app ids', () => {
    const { appSiteAssociation } = require('../worker/aasa.js');
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'site.config.json'), 'utf8'));
    const detail = appSiteAssociation(config.appLinks.appIDs, config.distPath).applinks.details[0];
    expect(detail.appIDs).toEqual(['VZTRDYYN8R.com.WAI.Edison', 'VZTRDYYN8R.com.WAI.Edison.dev']);
    expect(detail.components.map((c: any) => c['/'])).toEqual(['/mini-apps/v1/*', '/mini-apps/*/launch', '/mini-apps/*', '/mini-apps']);
  });
});
