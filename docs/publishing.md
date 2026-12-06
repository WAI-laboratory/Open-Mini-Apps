# Publishing and release guide

## One-time setup (already done on the publisher's Mac)

```bash
npm run miniapps -- keygen sobabear-2026-a                     # primary, in ~/.config/sobabear-miniapps/keys
npm run miniapps -- keygen sobabear-2026-backup --dir ~/.config/sobabear-miniapps/backup-keys
```

Both public keys are pinned in `contract/trusted-keys.json` and `MiniAppTrust.swift`.
**Back up both private keys** (password manager or encrypted storage) and move the backup key off the
machine. On another machine, copy the primary key file into `~/.config/sobabear-miniapps/keys/` or point
`MINIAPPS_SIGNING_KEYS` at it.

## Releasing a new app or version

```bash
npm run miniapps -- verify               # sources, catalog, signatures, packages: no key needed
npm run miniapps -- build <slug>         # optional dry run: sizes, warnings, .mini-apps/build/
npm run miniapps -- screenshots <slug>   # optional: store screenshots via Puppeteer
npm run miniapps -- publish <slug>       # build, write immutable files, sign the catalog, verify
npx jest && npm run test:browser
git add mini-apps public/mini-apps && git commit
git push                                  # Cloudflare builds and deploys catalog, packages and pages together
```

What `publish` does, in order:

1. validates `miniapp.json` and builds the package (offline and CSP checks, strict re-read);
2. refuses if this version was published with different content, or if the version is not newer;
3. writes `apps/<id>/<version>/package.zip`, `web/…` and `screenshots/…`, never overwriting different bytes;
4. records the release (manifest, hashes, release notes) in `releases.json`;
5. regenerates the catalog content; if it changed, increments `sequence`, signs, writes `catalog.json`
   and each `apps/<id>/app.json`;
6. runs `verify`.

Packages are written before the catalog that names them, and both ship in one atomic Cloudflare
deployment, so no client ever sees a listing whose package is missing.

## Metadata-only changes

Edit names, descriptions, tags, privacy text or status in `miniapp.json`, then:

```bash
npm run miniapps -- catalog      # re-signs; no new package
```

Fields fixed per version (entry, network, offline, runtime, minimumHostVersion, files) need a new version.

## Deprecate, unlist, revoke

- `"status": "deprecated"`: hidden from new installs; installed copies keep working and updating. Re-sign with `catalog`.
- `"status": "unlisted"`: removed from the catalog; installed copies keep working (no updates). Re-sign.
- **Revoke** (security or a broken build):
  ```bash
  npm run miniapps -- revoke com.sobabear.countdowns 1.1.0 --reason "Crashes on launch"
  npm run miniapps -- revoke com.sobabear.x '*' --reason "Withdrawn"
  ```
  Then commit and deploy immediately. See security.md for what devices do and the limits.

Never delete a published version's files: devices may still hold the version, and `verify` checks them.

## Deploying

The catalog, packages and directory pages are static; pushing to `main` deploys them (see [deploy.md](deploy.md)). After
deploying, check (`ORIGIN` is `origin` in `site.config.json`):

```bash
curl -sI $ORIGIN/mini-apps/v1/catalog.json                 # 200, ETag, max-age=60
curl -sI $ORIGIN/.well-known/apple-app-site-association     # 200, application/json, no redirect
curl -s  $ORIGIN/api/mini-apps/v1/fx | head -c 100           # rates
```

## Testing against a local server

To try an app that is not published yet on a device, use developer mode instead
(`npm run miniapps -- dev`, [test in a real host](host-developer-mode.md)): it needs no signing key.
The setup below checks the signed catalog itself end to end.

```bash
npm run dev                                   # builds dist/ and serves the Worker on http://localhost:8787
xcrun simctl launch <udid> com.WAI.Edison.dev -MiniAppCatalogURL http://localhost:8787/mini-apps/v1/catalog.json
```

Only builds compiled with `DEBUG` honour `-MiniAppCatalogURL` (Snapnote Debug and every SnapnoteDev
build; never the Snapnote Release archive). The catalog must still be signed with a production key, which
`publish` does.
