/**
 * Ed25519 signing for the catalog envelope.
 *
 * The signed message is SIGNING_CONTEXT followed by the exact payload bytes,
 * and the envelope carries those bytes base64-encoded. Verifiers never
 * re-serialize JSON, so there is no canonicalization to get wrong. Each
 * package's SHA-256 is inside the signed payload, which makes the signature
 * cover every package as well.
 *
 * Private keys live outside the repository (see keyFile below). Public keys
 * are in contract/trusted-keys.json and are pinned in Snapnote.
 */

const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { ContractError, ENVELOPE_FORMAT, SIGNING_CONTEXT } = require('./contract');

const DEFAULT_KEY_DIR = path.join(os.homedir(), '.config', 'sobabear-miniapps', 'keys');

function messageFor(payloadBytes) {
  return Buffer.concat([Buffer.from(SIGNING_CONTEXT, 'utf8'), payloadBytes]);
}

/** Raw 32-byte public key, base64. This is the form CryptoKit accepts. */
function rawPublicKey(keyObject) {
  const jwk = keyObject.export({ format: 'jwk' });
  return Buffer.from(jwk.x, 'base64url').toString('base64');
}

function publicKeyFromRaw(base64) {
  const raw = Buffer.from(base64, 'base64');
  if (raw.length !== 32) throw new ContractError('Ed25519 public keys are 32 bytes');
  return crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: raw.toString('base64url') }, format: 'jwk' });
}

function generateKey(keyId) {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  return {
    keyId,
    algorithm: 'ed25519',
    publicKey: rawPublicKey(publicKey),
    privateKeyPem: privateKey.export({ format: 'pem', type: 'pkcs8' }).toString(),
  };
}

/**
 * Signing keys come from MINIAPPS_SIGNING_KEYS (a list of JSON key files,
 * separated by the platform path delimiter) or every *.json in
 * ~/.config/sobabear-miniapps/keys.
 */
function loadSigningKeys(env = process.env) {
  const files = env.MINIAPPS_SIGNING_KEYS
    ? env.MINIAPPS_SIGNING_KEYS.split(path.delimiter).filter(Boolean)
    : fs.existsSync(DEFAULT_KEY_DIR)
      ? fs.readdirSync(DEFAULT_KEY_DIR).filter((name) => name.endsWith('.json')).map((name) => path.join(DEFAULT_KEY_DIR, name))
      : [];
  return files.map((file) => {
    const key = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!key.keyId || !key.privateKeyPem) throw new ContractError(`${file} is not a mini-app signing key`);
    return key;
  });
}

function signPayload(payloadBytes, keys) {
  if (!keys.length) throw new ContractError('No signing keys. Run `npm run miniapps -- keygen` or set MINIAPPS_SIGNING_KEYS.');
  const message = messageFor(payloadBytes);
  return {
    format: ENVELOPE_FORMAT,
    payload: payloadBytes.toString('base64'),
    signatures: keys.map((key) => ({
      keyId: key.keyId,
      algorithm: 'ed25519',
      value: crypto.sign(null, message, crypto.createPrivateKey(key.privateKeyPem)).toString('base64'),
    })),
  };
}

/**
 * Verifies an envelope against trusted public keys and returns the parsed
 * payload. At least one signature must come from a trusted key that the
 * payload itself does not revoke.
 * @param {object} envelope
 * @param {{keyId: string, publicKey: string}[]} trustedKeys
 */
function openEnvelope(envelope, trustedKeys) {
  if (!envelope || envelope.format !== ENVELOPE_FORMAT || typeof envelope.payload !== 'string' || !Array.isArray(envelope.signatures)) {
    throw new ContractError('Not a signed mini-app catalog');
  }
  const payloadBytes = Buffer.from(envelope.payload, 'base64');
  let payload;
  try {
    payload = JSON.parse(payloadBytes.toString('utf8'));
  } catch {
    throw new ContractError('Catalog payload is not JSON');
  }
  const revoked = new Set(Array.isArray(payload.revokedKeys) ? payload.revokedKeys : []);
  const message = messageFor(payloadBytes);
  const verifiedBy = [];
  for (const signature of envelope.signatures) {
    if (signature.algorithm !== 'ed25519' || revoked.has(signature.keyId)) continue;
    const trusted = trustedKeys.find((key) => key.keyId === signature.keyId);
    if (!trusted) continue;
    const ok = crypto.verify(null, message, publicKeyFromRaw(trusted.publicKey), Buffer.from(signature.value || '', 'base64'));
    if (ok) verifiedBy.push(signature.keyId);
  }
  if (!verifiedBy.length) throw new ContractError('Catalog signature does not verify with any trusted key');
  return { payload, payloadBytes, verifiedBy };
}

function sha256Hex(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

module.exports = {
  DEFAULT_KEY_DIR,
  generateKey,
  loadSigningKeys,
  openEnvelope,
  publicKeyFromRaw,
  sha256Hex,
  signPayload,
};
