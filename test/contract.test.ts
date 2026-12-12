export {};
/* Contract rules shared with Snapnote (see contract/README.md). */
const contract = require('../tools/lib/contract');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const units = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/units/miniapp.json'), 'utf8'));

describe('mini-app contract', () => {
  test('semantic versions compare numerically, not as strings', () => {
    expect(contract.compareSemver('1.10.0', '1.9.9')).toBe(1);
    expect(contract.compareSemver('2.0.0', '10.0.0')).toBe(-1);
    expect(contract.compareSemver('1.2.3', '1.2.3')).toBe(0);
    expect(contract.parseSemver('1.2')).toBeNull();
    expect(contract.parseSemver('01.2.3')).toBeNull();
    expect(contract.parseSemver('1.2.3-beta')).toBeNull();
  });

  test('package paths: relative, no traversal, no hidden files, allowed types only', () => {
    expect(contract.pathProblem('index.html')).toBeNull();
    expect(contract.pathProblem('kit/kit.css')).toBeNull();
    for (const bad of ['../x.js', '/abs.js', 'a/../b.js', 'a\\b.js', '.env.js', 'dir/.hidden.js', 'x.exe', 'lib.dylib', 'noext', 'a//b.js']) {
      expect(contract.pathProblem(bad)).not.toBeNull();
    }
    expect(contract.pathProblem(`${'a/'.repeat(9)}x.js`)).toMatch(/too deep/);
  });

  test('native executables are detected by their magic numbers', () => {
    for (const magic of [0xfeedfacf, 0xcffaedfe, 0xcafebabe, 0x7f454c46]) {
      const bytes = Buffer.alloc(16);
      bytes.writeUInt32BE(magic, 0);
      expect(contract.isNativeBinary(bytes)).toBe(true);
    }
    expect(contract.isNativeBinary(Buffer.from('console.log(1)'))).toBe(false);
  });

  test('the published apps have valid source manifests', () => {
    for (const slug of ['units', 'countdowns', 'devtools']) {
      const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, `apps/${slug}/miniapp.json`), 'utf8'));
      expect(() => contract.validateSourceManifest(manifest, { slugFromFolder: slug })).not.toThrow();
    }
  });

  test('offline claims must match declared network access', () => {
    expect(() => contract.validateSourceManifest({ ...units(), offline: 'full' }, {})).toThrow(/fully offline/);
    expect(() => contract.validateSourceManifest({ ...units(), network: [] }, {})).toThrow(/partial offline/);
    expect(() => contract.validateSourceManifest({ ...units(), network: ['http://insecure.example'] }, {})).toThrow(/https origins/);
    expect(() => contract.validateSourceManifest({ ...units(), network: ['https://sobabear.com/api'] }, {})).toThrow(/https origins/);
    expect(() => contract.validateSourceManifest({ ...units(), executionMode: 'remote-web', offline: 'partial', remote: { url: 'https://sobabear.com/x' } }, {})).toThrow(/remote-web app cannot claim offline/);
  });

  test('a widget is its own .html page of a packaged app, in a known size', () => {
    const widget = { entry: 'widget.html', size: 'small' };
    expect(() => contract.validateSourceManifest({ ...units(), widget }, {})).not.toThrow();
    expect(contract.packageManifestFor({ ...units(), widget }).widget).toEqual(widget);
    expect(contract.packageManifestFor(units()).widget).toBeUndefined();
    expect(() => contract.validateSourceManifest({ ...units(), widget: { ...widget, size: 'large' } }, {})).toThrow(/widget.size/);
    expect(() => contract.validateSourceManifest({ ...units(), widget: { ...widget, entry: 'index.html' } }, {})).toThrow(/its own page/);
    expect(() => contract.validateSourceManifest({ ...units(), widget: { ...widget, entry: 'widget.js' } }, {})).toThrow(/widget.entry/);
    expect(() => contract.validateSourceManifest({ ...units(), widget: { ...widget, extra: 1 } }, {})).toThrow(/unknown fields/);
    const remote = { ...units(), executionMode: 'remote-web', offline: 'none', network: ['https://sobabear.com'], remote: { url: 'https://sobabear.com/x' } };
    expect(() => contract.validateSourceManifest({ ...remote, widget }, {})).toThrow(/packaged-web/);
  });

  test('ids, slugs, permissions and runtime versions are constrained', () => {
    expect(() => contract.validateSourceManifest({ ...units(), id: 'Units' }, {})).toThrow(/reverse-DNS/);
    expect(() => contract.validateSourceManifest({ ...units(), slug: 'v1' }, {})).toThrow(/reserved/);
    expect(() => contract.validateSourceManifest({ ...units(), permissions: ['camera'] }, {})).toThrow(/permissions/);
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 6 }, {})).toThrow(/runtime/);
    expect(() => contract.validateSourceManifest({ ...units(), permissions: ['screen.keepAwake'] }, {})).toThrow(/permissions/);
    expect(() => contract.validateSourceManifest(units(), { slugFromFolder: 'other' })).toThrow(/must match its folder/);
  });

  test('runtime 3: host UI operations for explicitly listed hosts; media keeps its runtime 2 rules', () => {
    const native = { hosts: ['snapnote-ios', 'openminiapp-android'], minimumHostVersion: '8.14.1' };
    const ok = (extra: any) => expect(() => contract.validateSourceManifest({ ...units(), runtime: 3, ...native, ...extra }, {})).not.toThrow();
    const bad = (extra: any, message: RegExp) => expect(() => contract.validateSourceManifest({ ...units(), runtime: 3, ...native, ...extra }, {})).toThrow(message);
    // Units uses the network and partial offline support: allowed without media.
    ok({ permissions: ['screen.keepAwake', 'ui.dialogs'] });
    ok({ permissions: [] });
    ok({ permissions: ['ui.navigation'], widget: { entry: 'widget.html', size: 'small' } });
    bad({ permissions: ['screen.keepAwake', 'screen.keepAwake'] }, /permissions/);
    bad({ permissions: ['camera'] }, /permissions/);
    bad({ permissions: ['media.pick'] }, /runtime 3/);
    ok({ permissions: ['media.pick', 'clipboard.write'], offline: 'full', network: [] });
    bad({ permissions: ['screen.keepAwake'], hosts: undefined }, /runtime 3/);
    bad({ permissions: ['screen.keepAwake'], minimumHostVersion: '8.14.0' }, /runtime 3/);
    expect(contract.HOST_UI_PERMISSIONS).toContain('links.compose');

    const manifest = contract.packageManifestFor({ ...units(), runtime: 3, ...native, permissions: ['ui.dialogs', 'screen.keepAwake'] });
    expect(manifest.runtime).toBe(3);
    expect(manifest.permissions).toEqual(['screen.keepAwake', 'ui.dialogs']);
    expect(() => contract.validatePackageManifest(manifest)).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['media.pick'] })).toThrow(/runtime 3/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['media.pick'], offline: 'full', network: [] })).not.toThrow();
  });

  test('runtime 4: files, sharing, haptics, clipboard reads and app storage', () => {
    const native = { hosts: ['snapnote-ios', 'openminiapp-android'], minimumHostVersion: '8.14.2' };
    const ok = (extra: any) => expect(() => contract.validateSourceManifest({ ...units(), runtime: 4, ...native, ...extra }, {})).not.toThrow();
    const bad = (extra: any, message: RegExp) => expect(() => contract.validateSourceManifest({ ...units(), runtime: 4, ...native, ...extra }, {})).toThrow(message);
    // Data operations read no personal data: network, partial offline and a widget stay available.
    ok({ permissions: ['files.export', 'files.open', 'share.compose', 'haptics.play', 'clipboard.read', 'storage.local', 'storage.secure'] });
    ok({ permissions: ['files.print', 'calendar.compose', 'maps.open', 'auth.biometric'], widget: { entry: 'widget.html', size: 'small' } });
    ok({ permissions: [] });
    ok({ permissions: ['files.export'], widget: { entry: 'widget.html', size: 'small' } });
    ok({ permissions: ['media.pick', 'files.export'], offline: 'full', network: [] });
    bad({ permissions: ['files.export', 'files.export'] }, /permissions/);
    bad({ permissions: ['camera'] }, /permissions/);
    bad({ permissions: ['media.pick'] }, /runtime 4/);
    bad({ permissions: ['files.export'], hosts: undefined }, /runtime 4/);
    bad({ permissions: ['files.export'], minimumHostVersion: '8.14.0' }, /runtime 4/);
    bad({ permissions: ['files.export'], minimumHostVersion: '8.14.1' }, /runtime 4/);
    expect(contract.DATA_PERMISSIONS).toContain('storage.secure');
    expect(contract.DATA_PERMISSIONS).toContain('storage.local');
    expect(contract.DATA_PERMISSIONS).toEqual(expect.arrayContaining(['files.print', 'calendar.compose', 'maps.open', 'auth.biometric']));
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 3, ...native, permissions: ['auth.biometric'] }, {})).toThrow(/permissions/);
    // The camera and image pixels follow the media rules.
    expect(contract.CAPTURE_PERMISSIONS).toEqual(['camera.capture', 'media.read']);
    ok({ permissions: ['camera.capture', 'media.read', 'files.export'], offline: 'full', network: [] });
    bad({ permissions: ['camera.capture'] }, /runtime 4/);
    bad({ permissions: ['media.read'], offline: 'full', network: [], widget: { entry: 'widget.html', size: 'small' } }, /runtime 4/);
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 2, hosts: native.hosts, minimumHostVersion: '8.14.1', offline: 'full', network: [], permissions: ['camera.capture'] }, {})).toThrow(/permissions/);
    // Runtime 3 apps cannot declare the new operations.
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 3, ...native, permissions: ['files.export'] }, {})).toThrow(/permissions/);

    const manifest = contract.packageManifestFor({ ...units(), runtime: 4, ...native, permissions: ['storage.secure', 'files.export'] });
    expect(manifest.runtime).toBe(4);
    expect(manifest.permissions).toEqual(['files.export', 'storage.secure']);
    expect(() => contract.validatePackageManifest(manifest)).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['media.pick'] })).toThrow(/runtime 4/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['media.pick'], offline: 'full', network: [] })).not.toThrow();
  });

  test('runtime 5: location, reminders, scanners, speech, contacts, torch and sensors', () => {
    const native = { hosts: ['snapnote-ios', 'openminiapp-android'], minimumHostVersion: '8.15.0', hostVersions: { 'openminiapp-android': '1.4.0' } };
    const ok = (extra: any) => expect(() => contract.validateSourceManifest({ ...units(), runtime: 5, ...native, ...extra }, {})).not.toThrow();
    const bad = (extra: any, message: RegExp) => expect(() => contract.validateSourceManifest({ ...units(), runtime: 5, ...native, ...extra }, {})).toThrow(message);
    // Device operations read personal data only behind consent or system UI: network, partial offline and a widget stay available.
    ok({ permissions: ['location.current', 'location.watch', 'notifications.schedule', 'scanner.scanCode', 'speech.speak', 'contacts.pick', 'torch.set', 'sensors.watch'] });
    ok({ permissions: ['speech.speak'], widget: { entry: 'widget.html', size: 'small' } });
    ok({ permissions: [] });
    ok({ permissions: ['media.pick', 'location.current'], offline: 'full', network: [] });
    bad({ permissions: ['location.current', 'location.current'] }, /permissions/);
    bad({ permissions: ['microphone'] }, /permissions/);
    bad({ permissions: ['media.pick'] }, /runtime 5/);
    bad({ permissions: ['location.current'], hosts: undefined }, /runtime 5/);
    bad({ permissions: ['location.current'], minimumHostVersion: '8.14.2' }, /runtime 5/);
    bad({ permissions: ['location.current'], hostVersions: undefined }, /runtime 5/);
    bad({ permissions: ['location.current'], hostVersions: { 'openminiapp-android': '1.3.0' } }, /runtime 5/);
    expect(contract.DEVICE_PERMISSIONS).toEqual([
      'location.current', 'location.watch', 'notifications.schedule',
      'scanner.scanCode', 'scanner.scanDocument', 'text.recognize',
      'speech.speak', 'contacts.pick', 'torch.set', 'sensors.watch',
    ]);
    expect(contract.DEVICE_MEDIA_PERMISSIONS).toEqual(['scanner.scanDocument', 'text.recognize']);
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 4, hosts: native.hosts, minimumHostVersion: '8.14.2', permissions: ['location.current'] }, {})).toThrow(/permissions/);
    // Snapnote alone needs no Android minimum.
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 5, hosts: ['snapnote-ios'], minimumHostVersion: '8.15.0', permissions: ['location.current'] }, {})).not.toThrow();
    // Document scanning and text recognition expose content, so they follow the media rules.
    ok({ permissions: ['scanner.scanDocument', 'text.recognize', 'location.current'], offline: 'full', network: [] });
    bad({ permissions: ['scanner.scanDocument'] }, /runtime 5/);
    bad({ permissions: ['text.recognize'], offline: 'full', network: [], widget: { entry: 'widget.html', size: 'small' } }, /runtime 5/);

    const manifest = contract.packageManifestFor({ ...units(), runtime: 5, ...native, permissions: ['sensors.watch', 'location.current'] });
    expect(manifest.runtime).toBe(5);
    expect(manifest.permissions).toEqual(['location.current', 'sensors.watch']);
    expect(manifest.hostVersions).toEqual({ 'openminiapp-android': '1.4.0' });
    expect(manifest.minimumHostVersion).toBe('8.15.0');
    expect(() => contract.validatePackageManifest(manifest)).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['media.pick'] })).toThrow(/runtime 5/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['text.recognize'] })).toThrow(/runtime 5/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['text.recognize'], offline: 'full', network: [] })).not.toThrow();
  });

  test('hosts and hostVersions: known hosts only, and Snapnote 8.14.0 stays safe', () => {
    const ok = (extra: any) => expect(() => contract.validateSourceManifest({ ...units(), ...extra }, {})).not.toThrow();
    const bad = (extra: any, message: RegExp) => expect(() => contract.validateSourceManifest({ ...units(), ...extra }, {})).toThrow(message);
    ok({ hosts: ['snapnote-ios'] });
    ok({ hostVersions: { 'snapnote-ios': '8.14.0' } });
    bad({ hosts: [] }, /hosts must be/);
    bad({ hosts: ['electron'] }, /hosts must be/);
    bad({ hosts: ['snapnote-ios', 'snapnote-ios'] }, /hosts must be/);
    bad({ hostVersions: { electron: '1.0.0' } }, /hostVersions must map/);
    bad({ hostVersions: { 'snapnote-ios': '1.0' } }, /hostVersions must map/);
    // minimumHostVersion is the Snapnote iOS minimum; the two must not disagree.
    bad({ minimumHostVersion: '8.14.0', hostVersions: { 'snapnote-ios': '9.0.0' } }, /must match/);
    // The package carries sorted hostVersions and the legacy minimum for Snapnote 8.14.0.
    expect(contract.packageManifestFor({ ...units(), minimumHostVersion: undefined, hostVersions: { 'snapnote-ios': '8.14.2' } })).toEqual(
      expect.objectContaining({ minimumHostVersion: '8.14.2', hostVersions: { 'snapnote-ios': '8.14.2' } }),
    );
    expect(contract.packageManifestFor(units())).not.toHaveProperty('hostVersions');
  });

  test('an app kept from Snapnote must require a hosts-aware Snapnote (8.14.1+)', () => {
    contract.HOSTS.push('othertest-ios');
    try {
      const check = (extra: any) => () => contract.validateSourceManifest({ ...units(), hosts: ['othertest-ios'], ...extra }, {});
      expect(check({ minimumHostVersion: undefined })).toThrow(/8\.14\.1 or later/);
      expect(check({ minimumHostVersion: '8.14.0' })).toThrow(/8\.14\.1 or later/);
      expect(check({ minimumHostVersion: '8.14.1' })).not.toThrow();
      expect(check({ minimumHostVersion: '9.0.0' })).not.toThrow();
    } finally {
      contract.HOSTS.pop();
    }
  });

  test('remote-web apps load only from origins iOS hosts allow', () => {
    const remote = (url: string) => () =>
      contract.validateSourceManifest({ ...units(), executionMode: 'remote-web', offline: 'none', network: [], remote: { url } }, {});
    expect(remote('https://sobabear.com/tools/x')).not.toThrow();
    expect(remote('https://example.com/x')).toThrow(/remote.url must be served from https:\/\/sobabear.com/);
    expect(remote('https://sobabear.com.evil.example/x')).toThrow(/remote.url must be served from/);
  });

  test('catalog listings may name hosts this publisher does not know', () => {
    const listing = { id: 'com.example.app', slug: 'app', version: '1.0.0', name: { en: 'A' }, description: { en: 'B' }, status: 'published', executionMode: 'remote-web', remote: { url: 'https://sobabear.com/a' }, canonicalUrl: 'https://sobabear.com/mini-apps/app' };
    const payload = (app: any) => ({ schemaVersion: 1, sequence: 1, generatedAt: '2026-12-04T00:00:00Z', apps: [app], revocations: [] });
    expect(() => contract.validateCatalogPayload(payload({ ...listing, hosts: ['electron'], hostVersions: { electron: '1.0.0' } }))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...listing, hosts: [] }))).toThrow(/hosts/);
    expect(() => contract.validateCatalogPayload(payload({ ...listing, hostVersions: { electron: 'soon' } }))).toThrow(/hostVersions/);
  });

  test('the runtime CSP blocks inline script and limits network to declared origins', () => {
    const csp = contract.runtimeCsp(['https://sobabear.com']);
    expect(csp).toContain("script-src 'self'");
    expect(csp).not.toMatch(/script-src[^;]*unsafe-inline/);
    expect(csp).toContain("connect-src 'self' https://sobabear.com");
    expect(csp).toContain("frame-src 'none'");
    expect(contract.runtimeCsp([])).toContain("connect-src 'self';");
  });

  test('the JSON Schemas list the same enums as the validator', () => {
    const catalogSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/catalog.schema.json'), 'utf8'));
    const listing = catalogSchema.$defs.listing.properties;
    expect(listing.offline.enum).toEqual(contract.OFFLINE_LEVELS);
    expect(listing.status.enum).toEqual(contract.LISTING_STATUSES);
    expect(listing.ageRating.enum).toEqual(contract.AGE_RATINGS);
    const manifestSchema = JSON.parse(fs.readFileSync(path.join(ROOT, 'contract/miniapp.schema.json'), 'utf8'));
    expect(manifestSchema.properties.executionMode.enum).toEqual(contract.EXECUTION_MODES);
    expect(manifestSchema.properties.category.enum).toEqual(Object.keys(contract.CATEGORIES));
    expect(manifestSchema.properties.runtime.maximum).toBe(contract.RUNTIME_VERSION);
    expect(manifestSchema.properties.permissions.items.enum).toEqual([
      ...contract.MEDIA_PERMISSIONS,
      ...contract.HOST_UI_PERMISSIONS,
      ...contract.DATA_PERMISSIONS,
      ...contract.DEVICE_PERMISSIONS,
    ]);
    expect(manifestSchema.properties.hosts.items.enum).toEqual(contract.HOSTS);
    expect(manifestSchema.properties.hostVersions.propertyNames.enum).toEqual(contract.HOSTS);
    expect(manifestSchema.properties.widget.properties.size.enum).toEqual(contract.WIDGET_SIZES);
    expect(listing.widget.properties.size.enum).toEqual(contract.WIDGET_SIZES);
  });
});
