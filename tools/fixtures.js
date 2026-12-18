#!/usr/bin/env node
/* eslint-disable no-console */
/**
 * Regenerates contract/fixtures: packages and catalogs that both
 * implementations of the contract must judge the same way. Jest runs them in
 * test/fixtures.test.ts and Snapnote runs them in
 * MiniAppContractFixtureTests.swift (copied to Tests/Fixtures/MiniApps).
 *
 *   node tools/fixtures.js
 *
 * Output is deterministic: Ed25519 signatures do not use randomness, and the
 * ZIP writer uses fixed timestamps.
 */

const fs = require('fs');
const path = require('path');
const { ENVELOPE_FORMAT, PACKAGE_MANIFEST } = require('./lib/contract');
const { signPayload, sha256Hex } = require('./lib/signing');
const { crc32, writeZip } = require('./lib/zip');

const DIR = path.resolve(__dirname, '..', 'contract', 'fixtures');
const key = JSON.parse(fs.readFileSync(path.join(DIR, 'test-signing-key.json'), 'utf8'));

const manifest = (overrides = {}) =>
  Buffer.from(
    `${JSON.stringify({ schemaVersion: 1, id: 'com.example.fixture', version: '1.0.0', entry: 'index.html', runtime: 1, offline: 'full', network: [], permissions: [], ...overrides }, null, 2)}\n`,
  );
const html = Buffer.from('<!doctype html><title>Fixture</title><script type="module" src="app.js"></script>\n');
const js = Buffer.from("document.title = 'ok';\n");
const validFiles = () => [
  { path: PACKAGE_MANIFEST, data: manifest() },
  { path: 'index.html', data: html },
  { path: 'app.js', data: js },
  { path: 'assets/logo.svg', data: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>\n') },
];
const runtime4Files = () => [
  {
    path: PACKAGE_MANIFEST,
    data: manifest({
      runtime: 4,
      offline: 'partial',
      network: ['https://sobabear.com'],
      permissions: ['files.export', 'storage.secure'],
      minimumHostVersion: '8.14.2',
      hostVersions: { 'openminiapp-android': '1.3.0', 'snapnote-ios': '8.14.2' },
    }),
  },
  { path: 'index.html', data: html },
  { path: 'app.js', data: js },
];
const runtime5Files = () => [
  {
    path: PACKAGE_MANIFEST,
    data: manifest({
      runtime: 5,
      offline: 'partial',
      network: ['https://sobabear.com'],
      permissions: ['location.current', 'notifications.schedule'],
      minimumHostVersion: '8.15.0',
      hostVersions: { 'openminiapp-android': '1.4.0', 'snapnote-ios': '8.15.0' },
    }),
  },
  { path: 'index.html', data: html },
  { path: 'app.js', data: js },
];
const runtime6Files = () => [
  {
    path: PACKAGE_MANIFEST,
    data: manifest({
      runtime: 6,
      offline: 'partial',
      network: ['https://sobabear.com'],
      permissions: ['launch.context', 'share.appLink', 'launch.openApp'],
      minimumHostVersion: '8.16.0',
      hostVersions: { 'openminiapp-android': '1.5.0', 'snapnote-ios': '8.16.0' },
    }),
  },
  { path: 'index.html', data: html },
  { path: 'app.js', data: js },
];

/** Rewrites one central-directory field of the first entry, and the matching local header field when given. */
function patch(zip, { central, local }) {
  const out = Buffer.from(zip);
  const end = out.length - 22;
  const cd = out.readUInt32LE(end + 16);
  if (central) central(out, cd);
  if (local) local(out, 0);
  return out;
}

/** A hand-made single-entry ZIP whose name bypasses writeZip's own checks. */
function rawZip(name, data, { mode = 0o100644, method = 0 } = {}) {
  const nameBuf = Buffer.from(name, 'utf8');
  const crc = crc32(data);
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0);
  local.writeUInt16LE(20, 4);
  local.writeUInt16LE(0x0800, 6);
  local.writeUInt16LE(method, 8);
  local.writeUInt16LE(0x0021, 12);
  local.writeUInt32LE(crc, 14);
  local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22);
  local.writeUInt16LE(nameBuf.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE((3 << 8) | 20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(0x0800, 8);
  central.writeUInt16LE(method, 10);
  central.writeUInt16LE(0x0021, 14);
  central.writeUInt32LE(crc, 16);
  central.writeUInt32LE(data.length, 20);
  central.writeUInt32LE(data.length, 24);
  central.writeUInt16LE(nameBuf.length, 28);
  central.writeUInt32LE((mode << 16) >>> 0, 38);
  central.writeUInt32LE(0, 42);
  const localPart = Buffer.concat([local, nameBuf, data]);
  const centralPart = Buffer.concat([central, nameBuf]);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(centralPart.length, 12);
  end.writeUInt32LE(localPart.length, 16);
  return Buffer.concat([localPart, centralPart, end]);
}

function main() {
  const packages = {};
  const valid = writeZip(validFiles());
  const runtime4 = writeZip(runtime4Files());
  const runtime5 = writeZip(runtime5Files());
  const runtime6 = writeZip(runtime6Files());
  packages['valid.zip'] = { bytes: valid, expect: 'ok', files: validFiles().map((f) => f.path).sort() };
  packages['runtime-4.zip'] = { bytes: runtime4, expect: 'ok', files: runtime4Files().map((f) => f.path).sort() };
  packages['runtime-5.zip'] = { bytes: runtime5, expect: 'ok', files: runtime5Files().map((f) => f.path).sort() };
  packages['runtime-6.zip'] = { bytes: runtime6, expect: 'ok', files: runtime6Files().map((f) => f.path).sort() };
  packages['path-traversal.zip'] = { bytes: rawZip('../escape.js', js), expect: 'reject' };
  packages['absolute-path.zip'] = { bytes: rawZip('/etc/escape.js', js), expect: 'reject' };
  packages['backslash-path.zip'] = { bytes: rawZip('dir\\escape.js', js), expect: 'reject' };
  packages['symlink.zip'] = { bytes: rawZip('link.js', Buffer.from('/etc/passwd'), { mode: 0o120777 }), expect: 'reject' };
  packages['directory-entry.zip'] = { bytes: rawZip('folder.js', Buffer.alloc(0), { mode: 0o040755 }), expect: 'reject' };
  packages['disallowed-type.zip'] = { bytes: rawZip('tool.dylib', Buffer.from('not really')), expect: 'reject' };
  const macho = Buffer.alloc(64);
  macho.writeUInt32BE(0xcffaedfe, 0);
  packages['native-binary.zip'] = { bytes: rawZip('engine.js', macho), expect: 'reject' };
  packages['encrypted-flag.zip'] = {
    bytes: patch(valid, { central: (b, cd) => b.writeUInt16LE(b.readUInt16LE(cd + 8) | 1, cd + 8) }),
    expect: 'reject',
  };
  packages['crc-mismatch.zip'] = {
    bytes: patch(valid, {
      central: (b, cd) => b.writeUInt32LE((b.readUInt32LE(cd + 16) ^ 0xff) >>> 0, cd + 16),
      local: (b) => b.writeUInt32LE((b.readUInt32LE(14) ^ 0xff) >>> 0, 14),
    }),
    expect: 'reject',
  };
  packages['header-mismatch.zip'] = { bytes: patch(valid, { local: (b) => b.writeUInt32LE(b.readUInt32LE(22) + 1, 22) }), expect: 'reject' };
  packages['trailing-comment.zip'] = {
    bytes: (() => {
      const b = Buffer.concat([valid, Buffer.from('hi')]);
      b.writeUInt16LE(2, valid.length - 2);
      return b;
    })(),
    expect: 'reject',
  };
  packages['duplicate-name.zip'] = {
    bytes: writeZip([
      { path: 'index.html', data: html },
      { path: 'INDEX.html', data: html },
    ]),
    expect: 'reject',
  };
  // 2 MiB of zeros deflates to about 2 KB: a ratio near 1000, above the 200 limit.
  packages['decompression-bomb.zip'] = { bytes: writeZip([{ path: 'zeros.txt', data: Buffer.alloc(2 * 1024 * 1024) }]), expect: 'reject' };
  packages['truncated.zip'] = { bytes: valid.subarray(0, valid.length - 40), expect: 'reject' };

  fs.mkdirSync(path.join(DIR, 'packages'), { recursive: true });
  const cases = { packages: {}, catalogs: {} };
  for (const [name, item] of Object.entries(packages)) {
    fs.writeFileSync(path.join(DIR, 'packages', name), item.bytes);
    cases.packages[name] = { expect: item.expect, sha256: sha256Hex(item.bytes), ...(item.files ? { files: item.files } : {}) };
  }

  const listing = {
    id: 'com.example.fixture',
    slug: 'fixture',
    version: '1.0.0',
    name: { en: 'Fixture', ko: '픽스처' },
    subtitle: { en: 'Contract fixture' },
    description: { en: 'Used by the contract tests.' },
    releaseNotes: { en: 'First release.' },
    category: 'utilities',
    tags: ['fixture'],
    icon: { symbol: 'square.grid.2x2', tint: '#2563EB' },
    screenshots: [],
    executionMode: 'packaged-web',
    offline: 'full',
    runtime: 1,
    minimumHostVersion: '1.0.0',
    network: [],
    permissions: [],
    canonicalUrl: 'https://sobabear.com/mini-apps/fixture',
    ageRating: '4+',
    privacy: { collectsData: false, summary: { en: 'Nothing leaves the device.' } },
    status: 'published',
    publishedAt: '2026-12-01T00:00:00.000Z',
    package: { url: 'packages/valid.zip', size: valid.length, sha256: sha256Hex(valid), unpackedSize: validFiles().reduce((n, f) => n + f.data.length, 0), files: 4 },
    webUrl: 'apps/com.example.fixture/1.0.0/web/index.html',
    futureField: { ignored: true },
  };
  const payload = (overrides = {}) => ({
    schemaVersion: 1,
    sequence: 7,
    generatedAt: '2026-12-01T00:00:00.000Z',
    categories: [{ id: 'utilities', name: { en: 'Utilities' } }],
    apps: [
      listing,
      { ...listing, id: 'com.example.future', slug: 'future', executionMode: 'native-plugin', package: undefined, webUrl: 'x' },
      { ...listing, id: 'com.example.remote', slug: 'remote', executionMode: 'remote-web', offline: 'none', package: undefined, remote: { url: 'https://sobabear.com/mini-apps/remote/app' }, webUrl: 'https://sobabear.com/mini-apps/remote/app' },
      // Offered only to another host. Hosts that are not listed must hide it;
      // the minimum version keeps hosts that ignore `hosts` (Snapnote 8.14.0) from installing it.
      { ...listing, id: 'com.example.elsewhere', slug: 'elsewhere', hosts: ['example-host'], minimumHostVersion: '99.0.0' },
      // Per-host minimums. snapnote-ios reads hostVersions first, then the legacy minimumHostVersion;
      // a host with no entry has no minimum.
      { ...listing, id: 'com.example.hostversions', slug: 'hostversions', minimumHostVersion: '2.0.0', hostVersions: { 'example-host': '3.0.0', 'snapnote-ios': '2.0.0' } },
      // Runtime 4 data operations: files and secure storage without a media operation, so the
      // package keeps network access and partial offline support. The package manifest matches.
      {
        ...listing,
        id: 'com.example.runtime4',
        slug: 'runtime4',
        runtime: 4,
        permissions: ['files.export', 'storage.secure'],
        hosts: ['snapnote-ios', 'openminiapp-android'],
        minimumHostVersion: '8.14.2',
        hostVersions: { 'openminiapp-android': '1.3.0', 'snapnote-ios': '8.14.2' },
        offline: 'partial',
        network: ['https://sobabear.com'],
        package: {
          url: 'packages/runtime-4.zip',
          size: runtime4.length,
          sha256: sha256Hex(runtime4),
          unpackedSize: runtime4Files().reduce((n, f) => n + f.data.length, 0),
          files: runtime4Files().length,
        },
      },
      // Runtime 5 device operations: location and reminders do not force the media rules, so the
      // package keeps network access and partial offline support. Snapnote 8.15.0 and OpenMiniApp 1.4.0
      // are the first hosts that implement it. The package manifest matches.
      {
        ...listing,
        id: 'com.example.runtime5',
        slug: 'runtime5',
        runtime: 5,
        permissions: ['location.current', 'notifications.schedule'],
        hosts: ['snapnote-ios', 'openminiapp-android'],
        minimumHostVersion: '8.15.0',
        hostVersions: { 'openminiapp-android': '1.4.0', 'snapnote-ios': '8.15.0' },
        offline: 'partial',
        network: ['https://sobabear.com'],
        package: {
          url: 'packages/runtime-5.zip',
          size: runtime5.length,
          sha256: sha256Hex(runtime5),
          unpackedSize: runtime5Files().reduce((n, f) => n + f.data.length, 0),
          files: runtime5Files().length,
        },
      },
      // Runtime 6 input and handoff operations: launch context, app links and opening another
      // mini-app read no personal data, so the package keeps network access and partial offline
      // support. Snapnote 8.16.0 and OpenMiniApp 1.5.0 are the first hosts that implement it.
      // The package manifest matches.
      {
        ...listing,
        id: 'com.example.runtime6',
        slug: 'runtime6',
        runtime: 6,
        permissions: ['launch.context', 'share.appLink', 'launch.openApp'],
        hosts: ['snapnote-ios', 'openminiapp-android'],
        minimumHostVersion: '8.16.0',
        hostVersions: { 'openminiapp-android': '1.5.0', 'snapnote-ios': '8.16.0' },
        offline: 'partial',
        network: ['https://sobabear.com'],
        package: {
          url: 'packages/runtime-6.zip',
          size: runtime6.length,
          sha256: sha256Hex(runtime6),
          unpackedSize: runtime6Files().reduce((n, f) => n + f.data.length, 0),
          files: runtime6Files().length,
        },
      },
      // A widget page next to the app; and one in a size no host knows yet, which hosts skip
      // while keeping the app.
      { ...listing, id: 'com.example.widget', slug: 'widget', widget: { entry: 'widget.html', size: 'small' } },
      { ...listing, id: 'com.example.futurewidget', slug: 'futurewidget', widget: { entry: 'widget.html', size: 'poster' } },
    ],
    revocations: [{ id: 'com.example.fixture', versions: ['0.9.0'], reason: { en: 'Test' }, revokedAt: '2026-11-30T00:00:00.000Z' }],
    revokedKeys: [],
    support: { email: 'support@example.com' },
    ...overrides,
  });
  const bytes = (value) => Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  const catalogs = {
    'catalog-valid.json': { envelope: signPayload(bytes(payload()), [key]), expect: 'ok' },
    'catalog-tampered.json': (() => {
      const envelope = signPayload(bytes(payload()), [key]);
      envelope.payload = bytes(payload({ sequence: 8 })).toString('base64');
      return { envelope, expect: 'reject' };
    })(),
    'catalog-unknown-key.json': (() => {
      const envelope = signPayload(bytes(payload()), [key]);
      envelope.signatures[0].keyId = 'someone-else';
      return { envelope, expect: 'reject' };
    })(),
    'catalog-revoked-key.json': { envelope: signPayload(bytes(payload({ revokedKeys: [key.keyId] })), [key]), expect: 'reject' },
    'catalog-wrong-format.json': { envelope: { ...signPayload(bytes(payload()), [key]), format: 'something-else' }, expect: 'reject' },
    'catalog-older-sequence.json': { envelope: signPayload(bytes(payload({ sequence: 6 })), [key]), expect: 'ok', note: 'valid alone; a client that already accepted sequence 7 must refuse it' },
  };
  for (const [name, item] of Object.entries(catalogs)) {
    fs.writeFileSync(path.join(DIR, name), `${JSON.stringify(item.envelope, null, 2)}\n`);
    cases.catalogs[name] = { expect: item.expect, ...(item.note ? { note: item.note } : {}) };
  }
  cases.trustedKeys = [{ keyId: key.keyId, algorithm: 'ed25519', publicKey: key.publicKey }];
  cases.format = ENVELOPE_FORMAT;
  fs.writeFileSync(path.join(DIR, 'cases.json'), `${JSON.stringify(cases, null, 2)}\n`);
  console.log(`Wrote ${Object.keys(packages).length} packages and ${Object.keys(catalogs).length} catalogs to ${path.relative(process.cwd(), DIR)}`);
}

main();
