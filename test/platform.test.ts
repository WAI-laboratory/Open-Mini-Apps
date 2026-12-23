export {};
/*
 * Build → publish → verify, in a throwaway copy of the repository layout so
 * the real public/mini-apps is never touched. Uses the test-only fixture key.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const platform = require('../tools/lib/platform');
const { generateKey, openEnvelope } = require('../tools/lib/signing');

const ROOT = path.resolve(__dirname, '..');
const testKey = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/fixtures/test-signing-key.json'), 'utf8'));
const NOW = new Date('2026-12-04T00:00:00Z');

function sandbox(slugs = ['units', 'countdowns']) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'miniapps-'));
  fs.cpSync(path.join(ROOT, 'kit'), path.join(root, 'kit'), { recursive: true });
  for (const slug of slugs) {
    fs.cpSync(path.join(ROOT, `apps/${slug}`), path.join(root, `apps/${slug}`), { recursive: true });
    // Start every sandboxed app at 1.0.0, whatever version the live source is at.
    const file = path.join(root, `apps/${slug}/miniapp.json`);
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), version: '1.0.0' }));
  }
  fs.mkdirSync(path.join(root, 'contract'), { recursive: true });
  fs.writeFileSync(
    path.join(root, 'contract/trusted-keys.json'),
    JSON.stringify({ keys: [{ keyId: testKey.keyId, algorithm: 'ed25519', publicKey: testKey.publicKey }] }),
  );
  return { root, paths: platform.pathsFor(root) };
}

const publish = (paths: any, slugs?: string[], now = NOW) => platform.publish({ slugs, paths, keys: [testKey], now });
const catalogOf = (paths: any) => openEnvelope(JSON.parse(fs.readFileSync(paths.catalog, 'utf8')), [testKey]).payload;
const bump = (paths: any, slug: string, version: string) => {
  const file = path.join(paths.apps, slug, 'miniapp.json');
  const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
  fs.writeFileSync(file, JSON.stringify({ ...manifest, version }));
};
const editSource = (paths: any, slug: string, file: string, append: string) => fs.appendFileSync(path.join(paths.apps, slug, 'src', file), append);

describe('publish pipeline', () => {
  test('publishes signed, verifiable packages and a catalog', () => {
    const { paths } = sandbox();
    expect(publish(paths)).toEqual({ sequence: 1, changed: true });
    expect(platform.verify({ paths }).errors).toEqual([]);
    const catalog = catalogOf(paths);
    expect(catalog.sequence).toBe(1);
    expect(catalog.apps.map((a: any) => a.slug)).toEqual(['countdowns', 'units']);
    const units = catalog.apps.find((a: any) => a.slug === 'units');
    expect(units.package.url).toBe('apps/com.sobabear.units/1.0.0/package.zip');
    expect(units.network).toEqual(['https://sobabear.com']);
    expect(units.offline).toBe('partial');
    expect(units.screenshots.length).toBeGreaterThan(0);
    expect(units.canonicalUrl).toBe('https://sobabear.com/mini-apps/units');
    expect(fs.existsSync(path.join(paths.publicDir, 'apps/com.sobabear.units/1.0.0/web/index.html'))).toBe(true);
    expect(fs.existsSync(path.join(paths.publicDir, 'apps/com.sobabear.units/1.0.0/web/kit/kit.js'))).toBe(true);
  });

  test('re-publishing identical content changes nothing, including the sequence', () => {
    const { paths } = sandbox();
    publish(paths);
    const before = fs.readFileSync(paths.catalog, 'utf8');
    expect(publish(paths, undefined, new Date('2027-01-01T00:00:00Z'))).toEqual({ sequence: 1, changed: false });
    expect(fs.readFileSync(paths.catalog, 'utf8')).toBe(before);
  });

  test('changed code under a published version is refused; a version bump publishes it', () => {
    const { paths } = sandbox();
    publish(paths);
    editSource(paths, 'countdowns', 'app.js', '\n// change\n');
    expect(() => publish(paths, ['countdowns'])).toThrow(/already published with different content/);
    expect(platform.verify({ paths }).errors.join('\n')).toMatch(/files changed since 1.0.0 was published/);
    bump(paths, 'countdowns', '1.1.0');
    expect(publish(paths, ['countdowns']).sequence).toBe(2);
    const listing = catalogOf(paths).apps.find((a: any) => a.slug === 'countdowns');
    expect(listing.version).toBe('1.1.0');
    // The old version stays on disk, untouched, for devices that still have it.
    expect(fs.existsSync(path.join(paths.publicDir, 'apps/com.sobabear.countdowns/1.0.0/package.zip'))).toBe(true);
    expect(platform.verify({ paths }).errors).toEqual([]);
  });

  test('versions only move forward', () => {
    const { paths } = sandbox();
    bump(paths, 'units', '1.2.0');
    publish(paths, ['units']);
    bump(paths, 'units', '1.1.0');
    editSource(paths, 'units', 'app.js', '\n');
    expect(() => publish(paths, ['units'])).toThrow(/not newer than the published 1.2.0/);
  });

  test('published files are immutable on disk', () => {
    const { paths } = sandbox();
    publish(paths);
    const zip = path.join(paths.publicDir, 'apps/com.sobabear.units/1.0.0/package.zip');
    const bytes = fs.readFileSync(zip);
    bytes[100] ^= 0xff;
    fs.writeFileSync(zip, bytes);
    expect(platform.verify({ paths }).errors.join('\n')).toMatch(/package bytes changed after publishing/);
  });

  test('verify catches a catalog that no longer matches the sources', () => {
    const { paths } = sandbox();
    publish(paths);
    const file = path.join(paths.apps, 'units', 'miniapp.json');
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8'));
    fs.writeFileSync(file, JSON.stringify({ ...manifest, subtitle: { en: 'Changed' } }));
    expect(platform.verify({ paths }).errors.join('\n')).toMatch(/out of date/);
    // Re-signing the catalog fixes it without a new package version.
    platform.updateCatalog({ paths, ledger: platform.loadLedger(paths), sources: platform.listSources(paths), keys: [testKey], now: NOW });
    expect(platform.verify({ paths }).errors).toEqual([]);
    expect(catalogOf(paths).apps.find((a: any) => a.slug === 'units').subtitle.en).toBe('Changed');
  });

  test('revoking the latest version falls back to the previous release and is signed into the catalog', () => {
    const { paths } = sandbox();
    publish(paths);
    bump(paths, 'countdowns', '1.1.0');
    editSource(paths, 'countdowns', 'app.js', '\n');
    publish(paths, ['countdowns']);
    platform.revoke({ id: 'com.sobabear.countdowns', versions: ['1.1.0'], reason: 'Bad build', paths, keys: [testKey], now: NOW });
    const catalog = catalogOf(paths);
    expect(catalog.revocations).toEqual([expect.objectContaining({ id: 'com.sobabear.countdowns', versions: ['1.1.0'] })]);
    expect(catalog.apps.find((a: any) => a.slug === 'countdowns').version).toBe('1.0.0');
    expect(catalog.sequence).toBe(3);
  });

  test('a catalog signed with an untrusted key never replaces the catalog, and a retry with the right key recovers', () => {
    const { paths } = sandbox();
    publish(paths);
    const before = fs.readFileSync(paths.catalog, 'utf8');
    const ledgerBefore = fs.readFileSync(paths.ledger, 'utf8');
    bump(paths, 'countdowns', '1.1.0');
    editSource(paths, 'countdowns', 'app.js', '\n');
    const wrong = generateKey('wrong-key');
    expect(() => platform.publish({ slugs: ['countdowns'], paths, keys: [wrong], now: NOW })).toThrow(/does not verify with contract\/trusted-keys.json/);
    expect(fs.readFileSync(paths.catalog, 'utf8')).toBe(before);
    expect(fs.readFileSync(paths.ledger, 'utf8')).toBe(ledgerBefore);
    // The package files were written (immutable, identical bytes), so the retry reuses them.
    expect(publish(paths, ['countdowns'])).toEqual({ sequence: 2, changed: true });
    expect(catalogOf(paths).apps.find((a: any) => a.slug === 'countdowns').version).toBe('1.1.0');
    expect(platform.verify({ paths }).errors).toEqual([]);
  });

  test('a catalog on disk that does not verify is re-signed even when its content is unchanged', () => {
    const { paths } = sandbox();
    publish(paths);
    const envelope = JSON.parse(fs.readFileSync(paths.catalog, 'utf8'));
    envelope.signatures[0].value = Buffer.alloc(64).toString('base64');
    fs.writeFileSync(paths.catalog, JSON.stringify(envelope));
    expect(publish(paths)).toEqual({ sequence: 2, changed: true });
    expect(catalogOf(paths).sequence).toBe(2);
    expect(platform.verify({ paths }).errors).toEqual([]);
  });

  test('an unlisted app\'s new release is recorded even though the catalog does not change', () => {
    const { paths } = sandbox();
    const file = path.join(paths.apps, 'units', 'miniapp.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), status: 'unlisted' }));
    publish(paths);
    bump(paths, 'units', '1.0.1');
    editSource(paths, 'units', 'app.js', '\n');
    expect(publish(paths, ['units'])).toEqual({ sequence: 1, changed: false });
    const ledger = platform.loadLedger(paths);
    expect(ledger.apps['com.sobabear.units'].releases.map((r: any) => r.version)).toEqual(['1.0.0', '1.0.1']);
    expect(platform.verify({ paths }).errors).toEqual([]);
  });

  test('revoke accepts only published versions and says what is offered afterwards', () => {
    const { paths } = sandbox();
    publish(paths);
    const revoke = (versions: string[]) =>
      platform.revoke({ id: 'com.sobabear.countdowns', versions, reason: 'Bad build', paths, keys: [testKey], now: NOW });
    expect(() => revoke(['1.0.9'])).toThrow(/has no published 1\.0\.9 \(published: 1\.0\.0\); nothing was revoked/);
    expect(catalogOf(paths).sequence).toBe(1);
    expect(platform.loadLedger(paths).revocations).toEqual([]);
    expect(revoke(['1.0.0'])).toEqual({ sequence: 2, changed: true, serving: null });
  });

  test('draft apps are not published and slugs are permanent', () => {
    const { paths } = sandbox(['units', 'devtools']);
    const file = path.join(paths.apps, 'devtools', 'miniapp.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), status: 'draft' }));
    publish(paths);
    expect(catalogOf(paths).apps.map((a: any) => a.slug)).toEqual(['units']);
    expect(() => publish(paths, ['devtools'])).toThrow(/draft/);
  });

  test('packages fail the build when they would break offline or the CSP', () => {
    const { paths } = sandbox(['units']);
    editSource(paths, 'units', 'index.html', '<script src="https://cdn.example.com/x.js"></script>');
    expect(() => platform.buildApp(platform.loadSource('units', paths), paths)).toThrow(/remote resource/);
    const { paths: p2 } = sandbox(['units']);
    editSource(p2, 'units', 'index.html', '<script>alert(1)</script>');
    expect(() => platform.buildApp(platform.loadSource('units', p2), p2)).toThrow(/inline <script>/);
    const { paths: p3 } = sandbox(['units']);
    editSource(p3, 'units', 'app.js', "\nimport './missing.js';\n");
    expect(() => platform.buildApp(platform.loadSource('units', p3), p3)).toThrow(/does not resolve/);
    const { paths: p4 } = sandbox(['units']);
    editSource(p4, 'units', 'app.css', '\n.x { background: url(/abs.png); }\n');
    expect(() => platform.buildApp(platform.loadSource('units', p4), p4)).toThrow(/root-absolute/);
  });

  test.each([['utilities', 1], ['games', 3]] as const)('build warns above the %s ZIP budget of %i MiB', (category, mib) => {
    const { root, paths } = sandbox(['units']);
    try {
      const source = platform.loadSource('units', paths);
      source.manifest.category = category;
      const file = path.join(source.dir, 'src', 'sample.webp');
      fs.writeFileSync(file, Buffer.alloc(0));
      const overhead = platform.buildApp(source, paths).size;
      // An incompressible asset is stored verbatim, so the ZIP can hit the boundary exactly.
      const budget = mib * 1024 * 1024;
      const data = require('node:crypto').randomBytes(budget - overhead + 1);
      data.write('RIFF');
      fs.writeFileSync(file, data.subarray(0, -1));
      const exact = platform.buildApp(source, paths);
      expect(exact.size).toBe(budget);
      expect(exact.warnings).toEqual([]);
      fs.writeFileSync(file, data);
      const larger = platform.buildApp(source, paths);
      expect(larger.size).toBe(budget + 1);
      expect(larger.warnings).toEqual([expect.stringContaining(`${mib} MiB`)]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  test('the package carries a manifest with the runtime fields', () => {
    const { paths } = sandbox(['countdowns']);
    const build = platform.buildApp(platform.loadSource('countdowns', paths), paths);
    const manifest = JSON.parse(build.files.find((f: any) => f.path === 'miniapp.json').data.toString());
    expect(manifest).toEqual({
      schemaVersion: 1,
      id: 'com.sobabear.countdowns',
      version: '1.0.0',
      entry: 'index.html',
      runtime: 1,
      offline: 'full',
      network: [],
      permissions: [],
      minimumHostVersion: '8.14.0',
    });
    expect(build.size).toBeLessThan(100 * 1024);
  });
});
