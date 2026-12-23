# Claude Code instructions

@AGENTS.md

`AGENTS.md` is the canonical workflow for this repository. This file adds the commands and
guardrails Claude Code needs most often. If the import above did not load, read
[`AGENTS.md`](AGENTS.md) before changing anything.

## What this repository is

Open Mini Apps ships small sandboxed web apps for Snapnote (iOS) and OpenMiniApp (Android). Apps
are plain HTML, CSS and ES modules with no build step. A signed catalog and versioned packages are
generated; they are never edited by hand.

When the user asks for a new app, follow this order:

1. Read `AGENTS.md`, `docs/developer-guide.md`, and `contract/README.md` §2, §3 and §5.
2. Check that the idea is not already a host feature or an existing app.
3. Run `npm run miniapps -- new <slug> --id io.github.<user>.<name> --name "<Name>"`.
4. Write the app, a pure logic module, and tests in `test/apps/<slug>.test.ts`.
5. Run the commands below until they pass.
6. Leave `status` as `"draft"` and summarize what changed.

## Commands

```bash
npm ci                                        # install once
npm run miniapps -- new <slug> --id <id> --name "<Name>"
npm run miniapps -- preview <slug>            # http://localhost:4300
npm run miniapps -- dev                       # run unpublished apps in a real host
npx jest                                      # contract and logic tests
npm run test:browser                          # end-to-end flows in headless Chrome
npm run miniapps -- build <slug>              # package size and rule violations
npm run miniapps -- screenshots <slug>        # store screenshots, light and dark
npm run miniapps -- verify                    # catalog, signatures, packages, sources
```

## Non-negotiables

- Only `apps/<slug>/` and `test/apps/<slug>.test.ts` change in an app contribution. Changes to
  `kit/`, `contract/`, `tools/`, `worker/` or `.github/` are separate pull requests.
- No inline `<script>` or `on…=` handlers, no `eval` or `new Function`, no iframes, no remote
  scripts, styles, fonts or images, and no root-absolute paths.
- `network` stays empty unless a feature needs a server. Then set `offline: "partial"` and list the
  exact https origin.
- `permissions: []` and `runtime: 1` by default. Read
  `docs/native-media-bridge.md` before Runtime 2 and `docs/native-host-ui-bridge.md` before
  Runtime 3. Keep a web fallback for every native call.
- Call `host.ready()` after the first render. Put user-visible text in `strings.js` with `en` and
  `ko`. Use US spelling and US examples in English.
- Keep durable data in `openStore()` (IndexedDB) and list every stored key. Never store important
  data only in `localStorage`.
- Keep ZIPs at or below 3 MiB for `games` and 1 MiB for other categories.
  No minified, obfuscated or incompatibly licensed third-party code.

## Never

- Do not run `publish`, `catalog`, `revoke` or `keygen`. Publishing needs the owner's signing key.
- Do not edit `releases.json`, `public/mini-apps/v1/`, or a published version's files.
- Do not change a published version in place. Bump `version` and add release notes.
- Do not add tracking, ads, payments, personal-data collection, or hidden network calls.
- Do not commit secrets, keys or device identifiers.

## Before you say you are done

Run `npx jest`, `npm run test:browser`, `npm run miniapps -- build <slug>` and
`npm run miniapps -- screenshots <slug>`. Look at the screenshots in light and dark. If you could
not run something, say so instead of claiming it passed.

For prompt patterns, review checklists and troubleshooting, see
[`docs/building-with-ai.md`](docs/building-with-ai.md).
