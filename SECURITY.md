# Security

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on this repository
(GitHub private vulnerability reporting), or email the `supportEmail` in `site.config.json`. We aim to
reply within three working days.

In scope: escaping a host's sandbox, reading another mini-app's or the host's data, getting a host to
install a package that the signed catalog does not describe, and anything in `tools/`, `worker/` or
`kit/` that could be abused.

## What is secret, and where it lives

Nothing in this repository is secret.

- The **catalog signing key** (Ed25519) exists only on the maintainer's machine and an offline backup.
  It is never committed, never stored in GitHub Actions, and never given to Cloudflare. Hosts pin the
  public keys in `contract/trusted-keys.json`.
- `contract/fixtures/test-signing-key.json` is a test-only key. Tests assert that no host or catalog
  trusts it.
- Cloudflare deploys by pulling this repository through its GitHub app, so GitHub holds no Cloudflare
  token. The Worker has no secrets: the exchange-rate API reads a public feed.

The threat model and the controls are in [docs/security.md](docs/security.md).
