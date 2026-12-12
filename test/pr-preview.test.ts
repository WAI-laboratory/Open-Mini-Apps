export {};
/*
 * Pull request previews: only the app folders the pull request changed are
 * built, and an empty list builds nothing instead of every app.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const platform = require('../tools/lib/platform');
const { changedApps } = require('../tools/pr-preview-apps');
const { DevBuilds, devCatalog } = require('../tools/dev-server');

const ROOT = path.resolve(__dirname, '..');

describe('the apps a pull request changed', () => {
  const appsDir = path.join(ROOT, 'apps');

  test('names each app folder once, sorted, and ignores other files', () => {
    expect(
      changedApps(
        [
          'apps/units/src/index.html',
          'apps/units/miniapp.json',
          'apps/countdowns/miniapp.json',
          'kit/kit.js',
          'docs/host-developer-mode.md',
          'test/apps/units.test.ts',
          'apps/README.md',
        ],
        appsDir,
      ),
    ).toEqual(['countdowns', 'units']);
  });

  test('leaves out folders the pull request deleted or left without a manifest', () => {
    expect(changedApps(['apps/units/src/index.html', 'apps/deleted-app/src/index.html'], appsDir)).toEqual(['units']);
    expect(changedApps(['apps/deleted-app/src/index.html'], appsDir)).toEqual([]);
  });

  test('checks the head commit through a predicate, whatever is checked out', () => {
    const head = new Set(['units', 'countdowns']);
    expect(
      changedApps(['apps/units/src/index.html', 'apps/deleted-app/src/index.html'], (slug: string) => head.has(slug)),
    ).toEqual(['units']);
  });
});

describe('dev catalog app selection', () => {
  function sandbox() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'miniapps-dev-'));
    fs.cpSync(path.join(ROOT, 'kit'), path.join(root, 'kit'), { recursive: true });
    for (const slug of ['units', 'countdowns']) {
      fs.cpSync(path.join(ROOT, 'apps', slug), path.join(root, 'apps', slug), { recursive: true });
    }
    return platform.pathsFor(root);
  }

  test('null serves every app', () => {
    const doc = devCatalog(new DevBuilds({ paths: sandbox(), slugs: null }), { live: false });
    expect(doc.catalog.apps.map((app: any) => app.slug)).toEqual(['countdowns', 'units']);
  });

  test('a list serves only those apps', () => {
    const doc = devCatalog(new DevBuilds({ paths: sandbox(), slugs: ['units'] }), { live: false });
    expect(doc.catalog.apps.map((app: any) => app.slug)).toEqual(['units']);
  });

  test('an empty list serves no app', () => {
    const doc = devCatalog(new DevBuilds({ paths: sandbox(), slugs: [] }), { live: false });
    expect(doc.catalog.apps).toEqual([]);
    expect(doc.problems).toEqual([]);
  });
});
