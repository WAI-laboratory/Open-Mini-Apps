export {};
/*
 * Shared contract fixtures. Snapnote's MiniAppContractFixtureTests.swift runs
 * the same files and must reach the same verdicts.
 */
const fs = require('fs');
const path = require('path');
const { readPackage, writeZip } = require('../tools/lib/zip');
const { openEnvelope, signPayload, generateKey, sha256Hex } = require('../tools/lib/signing');

const DIR = path.resolve(__dirname, '..', 'contract', 'fixtures');
const cases = JSON.parse(fs.readFileSync(path.join(DIR, 'cases.json'), 'utf8'));

describe('package fixtures', () => {
  for (const [name, item] of Object.entries<any>(cases.packages)) {
    test(`${name} → ${item.expect}`, () => {
      const bytes = fs.readFileSync(path.join(DIR, 'packages', name));
      expect(sha256Hex(bytes)).toBe(item.sha256);
      if (item.expect === 'ok') {
        const files = readPackage(bytes);
        expect(files.map((f: any) => f.path).sort()).toEqual(item.files);
      } else {
        expect(() => readPackage(bytes)).toThrow(/Unsafe package/);
      }
    });
  }
});

describe('catalog fixtures', () => {
  for (const [name, item] of Object.entries<any>(cases.catalogs)) {
    test(`${name} → ${item.expect}`, () => {
      const envelope = JSON.parse(fs.readFileSync(path.join(DIR, name), 'utf8'));
      if (item.expect === 'ok') {
        const { payload } = openEnvelope(envelope, cases.trustedKeys);
        expect(payload.schemaVersion).toBe(1);
        // Unknown execution modes and fields stay in the payload; clients skip what they do not understand.
        expect(payload.apps.some((app: any) => app.executionMode === 'native-plugin')).toBe(true);
      } else {
        expect(() => openEnvelope(envelope, cases.trustedKeys)).toThrow();
      }
    });
  }
});

describe('zip writer', () => {
  const files = [
    { path: 'index.html', data: Buffer.from('<!doctype html>') },
    { path: 'a/b.js', data: Buffer.from('export {}') },
    { path: 'big.txt', data: Buffer.from('x'.repeat(5000)) },
  ];

  test('is deterministic regardless of input order', () => {
    expect(writeZip(files).equals(writeZip([...files].reverse()))).toBe(true);
  });

  test('round-trips through the strict reader', () => {
    const out = readPackage(writeZip(files));
    expect(out.map((f: any) => [f.path, f.data.toString()])).toEqual(
      [...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => [f.path, f.data.toString()]),
    );
  });

  test('refuses to write unsafe paths', () => {
    expect(() => writeZip([{ path: '../x.js', data: Buffer.from('') }])).toThrow();
  });

  test('enforces count and size limits', () => {
    const many = Array.from({ length: 5 }, (_, i) => ({ path: `f${i}.txt`, data: Buffer.from('x') }));
    expect(() => readPackage(writeZip(many), { maxFiles: 4 })).toThrow(/limit is 4/);
    expect(() => readPackage(writeZip(files), { maxUnpackedBytes: 100 })).toThrow(/too large|unpacked size/);
    expect(() => readPackage(writeZip(files), { maxPackageBytes: 50 })).toThrow(/limit is 50/);
  });
});

describe('signing', () => {
  const key = generateKey('unit-test');
  const trusted = [{ keyId: key.keyId, publicKey: key.publicKey }];
  const payload = Buffer.from(JSON.stringify({ schemaVersion: 1, sequence: 1, apps: [] }));

  test('a signed payload opens with the trusted key', () => {
    expect(openEnvelope(signPayload(payload, [key]), trusted).verifiedBy).toEqual(['unit-test']);
  });

  test('any byte change breaks the signature', () => {
    const envelope = signPayload(payload, [key]);
    const tampered = Buffer.from(envelope.payload, 'base64');
    tampered[tampered.length - 2] ^= 1;
    expect(() => openEnvelope({ ...envelope, payload: tampered.toString('base64') }, trusted)).toThrow();
  });

  test('a second, untrusted signature does not help and does not hurt', () => {
    const other = generateKey('other');
    const both = signPayload(payload, [other, key]);
    expect(openEnvelope(both, trusted).verifiedBy).toEqual(['unit-test']);
    expect(() => openEnvelope(signPayload(payload, [other]), trusted)).toThrow(/trusted key/);
  });
});
