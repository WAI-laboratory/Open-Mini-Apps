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
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 7 }, {})).toThrow(/runtime/);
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
    expect(contract.CAPTURE_PERMISSIONS).toEqual(expect.arrayContaining(['camera.capture', 'media.read']));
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

  test('runtime 5: device operations', () => {
    const native = { hosts: ['snapnote-ios', 'openminiapp-android'], minimumHostVersion: '8.15.0', hostVersions: { 'openminiapp-android': '1.4.0' } };
    const source = (extra: any) => ({ ...units(), runtime: 5, ...native, ...extra });
    const ok = (extra: any) => expect(() => contract.validateSourceManifest(source(extra), {})).not.toThrow();
    const bad = (extra: any, message: RegExp) => expect(() => contract.validateSourceManifest(source(extra), {})).toThrow(message);
    const device = ['location.current', 'location.watch', 'notifications.schedule', 'scanner.scanCode', 'speech.speak', 'contacts.pick', 'torch.set', 'sensors.watch'];
    expect(contract.RUNTIME_VERSION).toBe(6);
    expect(contract.DEVICE_RUNTIME).toBe(5);
    expect(contract.DEVICE_HOST_VERSION).toBe('8.15.0');
    expect(contract.ANDROID_DEVICE_HOST_VERSION).toBe('1.4.0');
    expect(contract.DEVICE_PERMISSIONS).toEqual([
      'location.current', 'location.watch', 'notifications.schedule', 'scanner.scanCode', 'scanner.scanDocument',
      'text.recognize', 'speech.speak', 'contacts.pick', 'torch.set', 'sensors.watch',
    ]);
    // Location, contacts, scanning codes, notifications, speech, torch and sensors keep the network, partial offline and a widget.
    ok({ permissions: device, offline: 'partial', network: ['https://sobabear.com'] });
    ok({ permissions: device, widget: { entry: 'widget.html', size: 'small' } });
    ok({ permissions: [] });
    // A runtime 5 app may declare every runtime 4 operation.
    const runtime4 = [...contract.MEDIA_PERMISSIONS, ...contract.HOST_UI_PERMISSIONS, ...contract.DATA_PERMISSIONS];
    ok({ permissions: runtime4, offline: 'full', network: [] });
    ok({ permissions: [...runtime4, ...contract.DEVICE_PERMISSIONS], offline: 'full', network: [] });
    // Reading text from an image and scanning documents follow the media rules.
    expect(contract.CAPTURE_PERMISSIONS).toEqual([
      'camera.capture', 'media.read', 'text.recognize', 'scanner.scanDocument',
      'files.pick', 'audio.record', 'audio.transcribe',
    ]);
    ok({ permissions: ['text.recognize', 'scanner.scanDocument', 'media.read'], offline: 'full', network: [] });
    bad({ permissions: ['text.recognize'], offline: 'partial', network: ['https://sobabear.com'] }, /runtime 5 requires/);
    bad({ permissions: ['scanner.scanDocument'], offline: 'full', network: [], widget: { entry: 'widget.html', size: 'small' } }, /runtime 5 requires/);
    bad({ permissions: ['scanner.scanDocument', 'location.current'], offline: 'partial', network: ['https://sobabear.com'] }, /runtime 5 requires/);
    // Host versions: Snapnote 8.15.0 and OpenMiniApp 1.4.0 are the first with runtime 5.
    bad({ permissions: device, minimumHostVersion: '8.14.2', hostVersions: { 'openminiapp-android': '1.4.0' } }, /runtime 5 requires/);
    bad({ permissions: device, minimumHostVersion: undefined, hostVersions: { 'openminiapp-android': '1.4.0' } }, /runtime 5 requires/);
    bad({ permissions: device, hostVersions: { 'openminiapp-android': '1.3.2' } }, /runtime 5 requires/);
    bad({ permissions: device, hostVersions: { 'openminiapp-android': '1.3.99' } }, /runtime 5 requires/);
    bad({ permissions: device, hostVersions: undefined }, /runtime 5 requires/);
    bad({ permissions: device, hosts: undefined }, /runtime 5 requires/);
    ok({ permissions: device, hostVersions: { 'openminiapp-android': '1.4.1' } });
    ok({ permissions: device, hostVersions: { 'openminiapp-android': '2.0.0' } });
    ok({ permissions: device, minimumHostVersion: '8.15.1', hostVersions: { 'openminiapp-android': '1.4.0' } });
    ok({ permissions: device, hosts: ['snapnote-ios'], hostVersions: undefined });
    ok({ permissions: device, hosts: ['openminiapp-android'], minimumHostVersion: '8.15.0', hostVersions: { 'openminiapp-android': '1.4.0' } });
    // Permissions: unique, known, and only from runtime 5 on.
    bad({ permissions: ['torch.set', 'torch.set'] }, /permissions/);
    bad({ permissions: ['location.current', 'camera'] }, /permissions/);
    bad({ permissions: ['location'] }, /device capabilities in runtime 5/);
    for (const earlier of [1, 2, 3, 4]) {
      expect(() => contract.validateSourceManifest({ ...units(), runtime: earlier, ...native, minimumHostVersion: '8.15.0', permissions: ['location.current'] }, {})).toThrow(/permissions/);
    }
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 4, hosts: native.hosts, minimumHostVersion: '8.14.2', permissions: ['location.current'] }, {})).toThrow(/runtime 5/);
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 4, hosts: native.hosts, minimumHostVersion: '8.14.2', permissions: ['text.recognize'], offline: 'full', network: [] }, {})).toThrow(/permissions/);
    expect(() => contract.validateSourceManifest({ ...units(), runtime: 7, ...native, permissions: [] }, {})).toThrow(/runtime must be an integer from 1 to 6/);

    // validDeviceListing is the listing rule on its own.
    const listing = { ...source({ permissions: device }) };
    expect(contract.validDeviceListing(listing)).toBe(true);
    expect(contract.validDeviceListing({ ...listing, minimumHostVersion: '8.14.2' })).toBe(false);
    expect(contract.validDeviceListing({ ...listing, hostVersions: { 'openminiapp-android': '1.3.2' } })).toBe(false);
    expect(contract.validDeviceListing({ ...listing, executionMode: 'remote-web' })).toBe(false);
    expect(contract.validDeviceListing({ ...listing, permissions: ['text.recognize'] })).toBe(false);
    expect(contract.validDeviceListing({ ...listing, permissions: ['text.recognize'], offline: 'full', network: [] })).toBe(true);

    // The package manifest carries the runtime, sorted permissions and host versions.
    const manifest = contract.packageManifestFor(source({ permissions: ['torch.set', 'location.current'] }));
    expect(manifest.runtime).toBe(5);
    expect(manifest.permissions).toEqual(['location.current', 'torch.set']);
    expect(manifest.hostVersions).toEqual({ 'openminiapp-android': '1.4.0' });
    expect(() => contract.validatePackageManifest(manifest)).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['location.current', 'media.pick'] })).toThrow(/runtime 5/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['text.recognize'] })).toThrow(/runtime 5/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['scanner.scanDocument'], offline: 'full', network: [] })).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['scanner.scanDocument'], offline: 'full', network: [], widget: { entry: 'widget.html', size: 'small' } })).toThrow(/runtime 5/);
    expect(() => contract.validatePackageManifest({ ...manifest, runtime: 4 })).toThrow(/permissions/);
    expect(() => contract.validatePackageManifest({ runtime: 6 })).toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, runtime: 6 })).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, runtime: 7 })).toThrow(/runtime/);

    // The signed catalog applies the same rules to a listing.
    const entry = {
      id: 'com.example.app', slug: 'app', version: '1.0.0', name: { en: 'A' }, description: { en: 'B' }, status: 'published', executionMode: 'packaged-web',
      package: { url: 'packages/app.zip', size: 100, sha256: 'a'.repeat(64) }, canonicalUrl: 'https://sobabear.com/mini-apps/app',
      runtime: 5, permissions: device, offline: 'partial', network: ['https://sobabear.com'], ...native,
    };
    const payload = (app: any) => ({ schemaVersion: 1, sequence: 1, generatedAt: '2026-12-08T00:00:00Z', apps: [app], revocations: [] });
    expect(() => contract.validateCatalogPayload(payload(entry))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...entry, widget: { entry: 'widget.html', size: 'small' } }))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...entry, minimumHostVersion: '8.14.2' }))).toThrow(/runtime 5/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, hostVersions: { 'openminiapp-android': '1.3.2' } }))).toThrow(/runtime 5/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, permissions: ['text.recognize'] }))).toThrow(/runtime 5/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, permissions: ['text.recognize'], offline: 'full', network: [] }))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...entry, permissions: ['nope'] }))).toThrow(/runtime 5/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, runtime: 4, permissions: ['location.current'], minimumHostVersion: '8.14.2' }))).toThrow(/runtime 4/);

    // The shared fixtures, which both hosts copy: the listing and its package manifest pass these rules and agree.
    const fixtures = path.join(ROOT, 'contract/fixtures');
    const cases = JSON.parse(fs.readFileSync(path.join(fixtures, 'cases.json'), 'utf8'));
    const { openEnvelope } = require('../tools/lib/signing');
    const { readPackage } = require('../tools/lib/zip');
    const catalog = openEnvelope(JSON.parse(fs.readFileSync(path.join(fixtures, 'catalog-valid.json'), 'utf8')), cases.trustedKeys).payload;
    const fixture = catalog.apps.find((app: any) => app.id === 'com.example.runtime5');
    expect(fixture.runtime).toBe(5);
    expect(() => contract.validateCatalogPayload(payload(fixture))).not.toThrow();
    const files = readPackage(fs.readFileSync(path.join(fixtures, 'packages/runtime-5.zip')));
    const packaged = JSON.parse(files.find((file: any) => file.path === contract.PACKAGE_MANIFEST).data.toString());
    expect(() => contract.validatePackageManifest(packaged)).not.toThrow();
    expect(packaged).toEqual(expect.objectContaining({ runtime: 5, permissions: fixture.permissions, hostVersions: fixture.hostVersions, minimumHostVersion: fixture.minimumHostVersion }));
    expect(cases.packages['runtime-5.zip'].expect).toBe('ok');
  });

  test('runtime 6: launch context, app links, file import and audio', () => {
    const native = { hosts: ['snapnote-ios', 'openminiapp-android'], minimumHostVersion: '8.16.0', hostVersions: { 'openminiapp-android': '1.5.0' } };
    const source = (extra: any) => ({ ...units(), runtime: 6, ...native, ...extra });
    const ok = (extra: any) => expect(() => contract.validateSourceManifest(source(extra), {})).not.toThrow();
    const bad = (extra: any, message: RegExp) => expect(() => contract.validateSourceManifest(source(extra), {})).toThrow(message);
    const launch = ['launch.context', 'share.appLink', 'launch.openApp'];
    const input = ['launch.context', 'share.appLink', 'launch.openApp', 'files.pick', 'audio.record', 'audio.transcribe'];
    expect(contract.INPUT_RUNTIME).toBe(6);
    expect(contract.INPUT_HOST_VERSION).toBe('8.16.0');
    expect(contract.ANDROID_INPUT_HOST_VERSION).toBe('1.5.0');
    expect(contract.INPUT_PERMISSIONS).toEqual(input);
    expect(contract.CAPTURE_PERMISSIONS).toEqual([
      'camera.capture', 'media.read', 'text.recognize', 'scanner.scanDocument',
      'files.pick', 'audio.record', 'audio.transcribe',
    ]);
    // Launch context, app links and app handoff read no personal data: network, partial offline and a widget stay.
    ok({ permissions: launch, offline: 'partial', network: ['https://sobabear.com'] });
    ok({ permissions: launch, widget: { entry: 'widget.html', size: 'small' } });
    ok({ permissions: [] });
    // A runtime 6 app may declare every runtime 5 operation, and an earlier runtime may not declare runtime 6 ones.
    const earlier = [...contract.MEDIA_PERMISSIONS, ...contract.HOST_UI_PERMISSIONS, ...contract.DATA_PERMISSIONS, ...contract.DEVICE_PERMISSIONS];
    ok({ permissions: earlier, offline: 'full', network: [] });
    ok({ permissions: input, offline: 'full', network: [] });
    for (const permission of input) {
      for (const runtime of [1, 2, 3, 4, 5]) {
        expect(() => contract.validateSourceManifest({ ...units(), runtime, ...native, permissions: [permission] }, {})).toThrow(/permissions/);
      }
    }
    // Imported files, recordings and transcripts follow the media rules.
    for (const permission of ['files.pick', 'audio.record', 'audio.transcribe']) {
      ok({ permissions: [permission], offline: 'full', network: [] });
      bad({ permissions: [permission] }, /runtime 6 requires/);
    }
    bad({ permissions: ['files.pick'], offline: 'full', network: [], widget: { entry: 'widget.html', size: 'small' } }, /runtime 6 requires/);
    bad({ permissions: ['audio.record'], offline: 'partial', network: ['https://sobabear.com'] }, /runtime 6 requires/);
    bad({ permissions: ['launch.context', 'files.pick'], offline: 'partial', network: ['https://sobabear.com'] }, /runtime 6 requires/);
    // Host versions: Snapnote 8.16.0 and OpenMiniApp 1.5.0 are the first with runtime 6.
    bad({ permissions: launch, minimumHostVersion: '8.15.0', hostVersions: { 'openminiapp-android': '1.5.0' } }, /runtime 6 requires/);
    bad({ permissions: launch, minimumHostVersion: undefined }, /runtime 6 requires/);
    bad({ permissions: launch, hostVersions: { 'openminiapp-android': '1.4.0' } }, /runtime 6 requires/);
    bad({ permissions: launch, hostVersions: { 'openminiapp-android': '1.4.99' } }, /runtime 6 requires/);
    bad({ permissions: launch, hostVersions: undefined }, /runtime 6 requires/);
    bad({ permissions: launch, hosts: undefined }, /runtime 6 requires/);
    ok({ permissions: launch, hostVersions: { 'openminiapp-android': '1.5.1' } });
    ok({ permissions: launch, hostVersions: { 'openminiapp-android': '2.0.0' } });
    ok({ permissions: launch, minimumHostVersion: '8.16.1', hostVersions: { 'openminiapp-android': '1.5.0' } });
    ok({ permissions: launch, hosts: ['snapnote-ios'], hostVersions: undefined });
    ok({ permissions: launch, hosts: ['openminiapp-android'], hostVersions: { 'openminiapp-android': '1.5.0' } });
    // Permissions: unique, known, and only from runtime 6 on.
    bad({ permissions: ['files.pick', 'files.pick'], offline: 'full', network: [] }, /permissions/);
    bad({ permissions: ['launch.context', 'camera'] }, /permissions/);
    bad({ permissions: ['launch'] }, /input capabilities in runtime 6/);
    expect(() => contract.validateSourceManifest({ ...source({ permissions: ['launch.context'] }), runtime: 5, minimumHostVersion: '8.15.0', hostVersions: { 'openminiapp-android': '1.4.0' } }, {})).toThrow(/permissions/);
    expect(() => contract.validateSourceManifest(source({ permissions: launch, runtime: 7 }), {})).toThrow(/runtime must be an integer from 1 to 6/);

    // validInputListing is the listing rule on its own.
    const listing = { ...source({ permissions: launch }) };
    expect(contract.validInputListing(listing)).toBe(true);
    expect(contract.validInputListing({ ...listing, minimumHostVersion: '8.15.0' })).toBe(false);
    expect(contract.validInputListing({ ...listing, hostVersions: { 'openminiapp-android': '1.4.0' } })).toBe(false);
    expect(contract.validInputListing({ ...listing, executionMode: 'remote-web' })).toBe(false);
    expect(contract.validInputListing({ ...listing, permissions: ['files.pick'] })).toBe(false);
    expect(contract.validInputListing({ ...listing, permissions: ['files.pick'], offline: 'full', network: [] })).toBe(true);

    // The package manifest carries the runtime, sorted permissions and host versions.
    const manifest = contract.packageManifestFor(source({ permissions: ['audio.transcribe', 'launch.context', 'files.pick'], offline: 'full', network: [] }));
    expect(manifest.runtime).toBe(6);
    expect(manifest.permissions).toEqual(['audio.transcribe', 'files.pick', 'launch.context']);
    expect(manifest.hostVersions).toEqual({ 'openminiapp-android': '1.5.0' });
    expect(() => contract.validatePackageManifest(manifest)).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, offline: 'partial', network: ['https://sobabear.com'] })).toThrow(/runtime 6/);
    expect(() => contract.validatePackageManifest({ ...manifest, widget: { entry: 'widget.html', size: 'small' } })).toThrow(/runtime 6/);
    expect(() => contract.validatePackageManifest({ ...manifest, permissions: ['launch.context'], offline: 'partial', network: ['https://sobabear.com'], widget: { entry: 'widget.html', size: 'small' } })).not.toThrow();
    expect(() => contract.validatePackageManifest({ ...manifest, runtime: 5 })).toThrow(/permissions/);
    expect(() => contract.validatePackageManifest({ ...manifest, runtime: 7 })).toThrow(/runtime/);

    // The signed catalog applies the same rules to a listing.
    const entry = {
      id: 'com.example.app', slug: 'app', version: '1.0.0', name: { en: 'A' }, description: { en: 'B' }, status: 'published', executionMode: 'packaged-web',
      package: { url: 'packages/app.zip', size: 100, sha256: 'a'.repeat(64) }, canonicalUrl: 'https://sobabear.com/mini-apps/app',
      runtime: 6, permissions: launch, offline: 'partial', network: ['https://sobabear.com'], ...native,
    };
    const payload = (app: any) => ({ schemaVersion: 1, sequence: 1, generatedAt: '2026-12-19T00:00:00Z', apps: [app], revocations: [] });
    expect(() => contract.validateCatalogPayload(payload(entry))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...entry, widget: { entry: 'widget.html', size: 'small' } }))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...entry, minimumHostVersion: '8.15.0' }))).toThrow(/runtime 6/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, hostVersions: { 'openminiapp-android': '1.4.0' } }))).toThrow(/runtime 6/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, permissions: ['files.pick'] }))).toThrow(/runtime 6/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, permissions: ['files.pick'], offline: 'full', network: [] }))).not.toThrow();
    expect(() => contract.validateCatalogPayload(payload({ ...entry, permissions: ['nope'] }))).toThrow(/runtime 6/);
    expect(() => contract.validateCatalogPayload(payload({ ...entry, runtime: 5, permissions: ['launch.context'], minimumHostVersion: '8.15.0', hostVersions: { 'openminiapp-android': '1.4.0' } }))).toThrow(/runtime 5/);

    // Shared fixtures: the runtime 6 listing and its package manifest pass these rules and agree.
    const fixtures = path.join(ROOT, 'contract/fixtures');
    const cases = JSON.parse(fs.readFileSync(path.join(fixtures, 'cases.json'), 'utf8'));
    const { openEnvelope } = require('../tools/lib/signing');
    const { readPackage } = require('../tools/lib/zip');
    const catalog = openEnvelope(JSON.parse(fs.readFileSync(path.join(fixtures, 'catalog-valid.json'), 'utf8')), cases.trustedKeys).payload;
    const fixture = catalog.apps.find((app: any) => app.id === 'com.example.runtime6');
    expect(fixture.runtime).toBe(6);
    expect(() => contract.validateCatalogPayload(payload(fixture))).not.toThrow();
    const files = readPackage(fs.readFileSync(path.join(fixtures, 'packages/runtime-6.zip')));
    const packaged = JSON.parse(files.find((file: any) => file.path === contract.PACKAGE_MANIFEST).data.toString());
    expect(() => contract.validatePackageManifest(packaged)).not.toThrow();
    expect(packaged).toEqual(expect.objectContaining({ runtime: 6, permissions: fixture.permissions, hostVersions: fixture.hostVersions, minimumHostVersion: fixture.minimumHostVersion }));
    expect(cases.packages['runtime-6.zip'].expect).toBe('ok');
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
      ...contract.INPUT_PERMISSIONS,
    ]);
    expect(manifestSchema.properties.hosts.items.enum).toEqual(contract.HOSTS);
    expect(manifestSchema.properties.hostVersions.propertyNames.enum).toEqual(contract.HOSTS);
    expect(manifestSchema.properties.widget.properties.size.enum).toEqual(contract.WIDGET_SIZES);
    expect(listing.widget.properties.size.enum).toEqual(contract.WIDGET_SIZES);
    // Runtime 5 enumerates its permissions; runtime 6 adds the input operations, and the media rules cover every capture operation.
    const atRuntime = (rules: any[], runtime: number) => rules.filter((rule) => rule.if.properties.runtime.const === runtime);
    const [manifest5, manifestMedia5] = atRuntime(manifestSchema.allOf, 5);
    const [listing5, listingMedia5] = atRuntime(catalogSchema.$defs.listing.allOf, 5);
    const runtime5Permissions = [...contract.MEDIA_PERMISSIONS, ...contract.HOST_UI_PERMISSIONS, ...contract.DATA_PERMISSIONS, ...contract.DEVICE_PERMISSIONS];
    expect(manifest5.then.properties.permissions.items.enum).toEqual(runtime5Permissions);
    expect(listing5.then.properties.permissions.items.enum).toEqual(runtime5Permissions);
    for (const media of [manifestMedia5, listingMedia5]) {
      expect(media.if.properties.permissions.contains.enum).toEqual([...contract.MEDIA_PERMISSIONS, 'camera.capture', 'media.read', 'text.recognize', 'scanner.scanDocument']);
      expect(media.then.properties).toEqual({ offline: { const: 'full' }, network: { maxItems: 0 }, widget: false });
    }
    const [manifestRule, manifestMedia] = atRuntime(manifestSchema.allOf, 6);
    const [listingRule, listingMedia] = atRuntime(catalogSchema.$defs.listing.allOf, 6);
    const allPermissions = [...runtime5Permissions, ...contract.INPUT_PERMISSIONS];
    expect(manifestRule.then.properties.permissions.items.enum).toEqual(allPermissions);
    expect(listingRule.then.properties.permissions.items.enum).toEqual(allPermissions);
    for (const media of [manifestMedia, listingMedia]) {
      expect(media.if.properties.permissions.contains.enum).toEqual([...contract.MEDIA_PERMISSIONS, ...contract.CAPTURE_PERMISSIONS]);
      expect(media.then.properties).toEqual({ offline: { const: 'full' }, network: { maxItems: 0 }, widget: false });
    }
    expect(manifestRule.then.required).toEqual(['hosts', 'minimumHostVersion']);
    expect(listingRule.then.required).toEqual(['hosts', 'minimumHostVersion', 'package', 'permissions']);
  });
});
