# Security and trust model

## Trust anchors

- **Signing keys** (Ed25519). Primary `sobabear-2026-a` signs every catalog; its private key is at
  `~/.config/sobabear-miniapps/keys/` on the publisher's machine (mode 600). Backup
  `sobabear-2026-backup` is pinned too; its private key was written to
  `~/.config/sobabear-miniapps/backup-keys/` and **should be moved offline** (password manager or
  encrypted USB) and deleted from the machine. Public keys: `contract/trusted-keys.json`
  and `MiniAppTrust.production` in Snapnote. A test-only key signs the contract fixtures; tests assert
  that production never trusts it.
- **Origins.** The catalog URL is fixed in the release build (`https://sobabear.com/mini-apps/v1/catalog.json`).
  Packages must come from the catalog's origin. Remote apps must be on `https://sobabear.com`. A debug
  build may point at a local server with `-MiniAppCatalogURL`, but the catalog must still carry a
  production signature.

## Threats and controls

| Threat | Control | Tested by |
|---|---|---|
| Tampered package on the CDN or in transit | Size and SHA-256 must match the signed listing before the archive is read | `testCorruptPackageIsRejected…`, `testDownloadLargerThanSignedSizeIsCut` |
| Forged or tampered catalog | Ed25519 over context + exact payload bytes; pinned keys only | catalog fixtures (tampered, unknown key, wrong format) in both repos |
| Compromised server serving an old catalog (rollback / freeze) | `sequence` floor persisted on device; same sequence with different bytes rejected | `testRefusesOlderOrConflictingCatalogs` |
| Downgrade to an older, vulnerable version | Install refuses a version below the installed one | `testNeverDowngrades` |
| Archive path traversal, absolute paths, backslashes | Path rules in both readers; containment re-checked on the resolved URL before writing | fixtures `path-traversal`, `absolute-path`, `backslash-path` |
| Symlinks, directories, special files | Only Unix regular files (`0100xxx`) | fixtures `symlink`, `directory-entry` |
| Decompression bombs, oversized archives | 5 MiB package, 20 MiB unpacked, 400 files, ratio ≤ 200:1 above 1 MiB, inflation capped at declared size | fixture `decompression-bomb`, limit tests |
| Malformed archives (CRC, header mismatch, truncation, comments, ZIP64, encryption, data descriptors) | Strict reader rejects | 9 fixtures |
| Native code in a package | Allow-list of file types; Mach-O/fat/ELF magic rejected | fixtures `native-binary`, `disallowed-type` |
| Package that claims more than its listing (network, entry, version) | Package manifest must equal the signed listing's runtime fields | `testManifestThatDisagreesWithTheListingIsRejected` |
| A mini-app reading another app's data | Own origin (`snapnote-miniapp://<id>`) **and** own persistent data store per app | `testDataSurvivesAnUpdateAndStaysPrivateToTheApp` |
| A mini-app reading Snapnote's notes, files, keychain, credentials | `ready`/`close` in runtime 1; runtime 2 only exposes declared media operations with session handles and native consent for import and export; runtime 3 adds declared host UI operations (screen, navigation bar, dialogs, tel/sms/mailto compose, clipboard writes), none of which reads data, with links and clipboard writes tied to a user action; runtime 4 adds only app-generated file save/open, the share sheet, haptics, clipboard reads on a user action, and app-scoped local or secure storage. It never reads existing files or another app's data; runtime 5 adds location and local reminders, which sit behind the host's consent sheet naming the app; code and document scanning, text recognition and contact picking, where the app sees only what the person scans or picks in system UI; and speech, the torch and sensors, which need no consent and work only while the app is on screen. Hardware stops when the app is paused, and `text.recognize` and `scanner.scanDocument` are under the media rules (no network). Runtime 6 adds the launch context (a link's path and flat params, a person-chosen share of text, a URL or files, or a handoff from another mini-app, routed only to the intended app and treated as untrusted), public app links, opening another eligible mini-app without listing installed apps, the system document picker returning temporary copies as session handles, a visible foreground audio recorder behind the host's `microphone` consent sheet naming the app, and on-device transcription of an audio handle. `files.pick`, `audio.record`, `audio.transcribe` and shared files are under the media rules (offline, no network, no widget), so no storage or background-recording permission is added and recorded or shared content cannot leave except through a person-confirmed share or save. The scheme handler serves package files, and the app has a separate WebView data store | `testSchemeHandlerServesOnlyThePackage` |
| Undeclared network access, exfiltration | CSP `connect-src 'self' <declared origins>`; `full` offline apps declare none | `testPackagedAppRunsOfflineUnderTheRuntimePolicy`, browser test |
| Injected or inline script | `script-src 'self'` (no inline, no eval); build rejects inline scripts and handlers | runtime test, `platform.test.ts` |
| Navigation away (phishing inside the app frame) | Only same-app URLs load; a tapped external link opens in Safari View, with its own URL bar; pop-ups refused | `testNavigationStaysInsideTheApp` |
| Messages to the host from frames or other origins | Bridge accepts main-frame messages from the app's own origin only | code review |
| Interrupted install leaving a half-written app | Staging directory + atomic rename + atomic registry write; recovery at launch | `testRecoversFromAnInterruptedInstall`, `testFailedUpdateKeepsTheWorkingVersion`, `testCancelledUpdate…` |
| Low storage | Free-space check (package + unpacked + 20 MB margin) before downloading | `testLowStorageStopsBeforeDownloading` |
| Publisher error: changing a published version | `publish` refuses different bytes under an existing version; `verify` checks every published file against `releases.json` | `platform.test.ts` |

## Revocation

`npm run miniapps -- revoke <id> <version|*> --reason "…"` adds a revocation to the signed catalog.

- A device that fetches the catalog stops launching the revoked version immediately. If the revoked
  version is an update and the previous version is still on the device and not revoked, Snapnote rolls
  back to it automatically, keeping the app's data; otherwise the app shows "This version was withdrawn"
  with Update or Delete.
- The revocation is stored with the catalog, so it keeps applying offline and after relaunches.
- The catalog listing falls back to the newest non-revoked release, so new installs get that one.

**Limits.** A device that never fetches the newer catalog (offline for a long time, or Explore's store
never opened) keeps running the revoked version until it does. Snapnote fetches the catalog when the
store or an app page opens, at most every five minutes; a background refresh would shorten the window
(roadmap). There is no remote kill switch that works without the device contacting sobabear.com.

## Key rotation and compromise

- **Rotation (planned):** generate a new key, add its public key to `trusted-keys.json` and
  `MiniAppTrust.swift`, ship a Snapnote release, then sign with both keys until old builds age out, then
  drop the old one.
- **Primary key lost:** sign with the backup key (already pinned); no app update needed.
- **Primary key compromised:** sign a catalog with the backup key that lists the primary in
  `revokedKeys`. Clients remember revoked keys permanently and ignore their signatures. Ship a Snapnote
  release that unpins it. Limitation: an attacker holding the primary could revoke the backup first;
  devices that see the attacker's catalog first would then trust only the compromised key until the app
  update. Keep the backup offline and act fast.
- **Hosting (Cloudflare) compromise:** cannot forge catalogs or packages; can block or delete them (denial of service) or
  serve an old catalog (refused by the sequence floor on devices that have seen a newer one).

## Secrets

No private key is in either repository. `.gitignore` is unchanged for keys because they never enter
the tree; `verify` and the website only need public keys. Do not put the signing key into Cloudflare, GitHub Actions or any other CI.
Pull requests are built by CI without secrets; only the owner's machine signs.

## Developer mode and pull request previews

Hosts install unsigned code only in a developer mode the user turns on (Settings → Debug Miniapp).
Those installs have their own folder, origin and website data, and the host runs them through the same
installer checks and runtime as signed packages ([host developer mode](host-developer-mode.md)).

Pull request previews follow GitHub's split for untrusted pull requests. **PR preview build** runs the
pull request's code with a read-only token and no secrets. **PR preview publish** has write access to
`gh-pages` and the pull request's comments. It runs only `main`'s `tools/pr-preview-check.js`, which
treats the artifact as data:

- the pull request is open, and its head commit is the one that was built;
- the artifact contains only `catalog.json` and `apps/<slug>/package.zip` files, within size limits;
- every package's size and SHA-256 match its listing;
- the published copy has no `webUrl` or icon URLs, so no HTML or SVG is ever published.

**PR preview cleanup** runs from `main` on a schedule, reads the open pull requests through the API and
checks out only `gh-pages`. No workflow here uses `pull_request_target`. Nothing in these
workflows signs anything or touches the production catalog.
