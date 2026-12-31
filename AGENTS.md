# Agent onboarding: adding a mini-app

> This file is the canonical workflow for people and AI agents. `CLAUDE.md`, `GEMINI.md`,
> `.github/copilot-instructions.md` and `.cursor/rules/` point here. For prompts, a review checklist
> and troubleshooting, see [docs/building-with-ai.md](docs/building-with-ai.md).

> Continuing the Cloudflare migration or platform work? Start with [docs/migration-status.md](docs/migration-status.md).

You can add a complete mini-app by changing only this repository. You do not need to read or change
the host apps (Snapnote on iOS, OpenMiniApp on Android). Read `docs/developer-guide.md` and
`contract/README.md` §2, §3 and §5.

## 1. Research (before writing code)

- Do not build what host apps already do natively
  (QR, OCR, PDF, scanning, translation, focus timer, to-dos, games in the hub).
- Prefer tools that work fully offline with standard web APIs. Write down who it is for and why it
  beats a web search in the manifest description.

## 2. Scaffold and build

```bash
npm run miniapps -- new <slug> --id io.github.<user>.<name> --name "<Name>"   # status starts as "draft"
npm run miniapps -- preview <slug>                  # http://localhost:4300
npm run miniapps -- dev [<slug>]                    # serves the working tree to hosts' developer mode
```

`dev` is for a person with a phone. See `docs/host-developer-mode.md`. Don't leave it running in CI.

Rules that are enforced or reviewed (the build fails on the first block):
- plain ES modules under `src/`; import the kit as `./kit/kit.js` and `./kit/store.js`;
- no inline scripts or handlers, no eval, no iframes, no remote assets, relative paths only;
- `network` empty unless a feature needs a server (then `offline: "partial"` and an https origin);
- `ageRating: "4+"`; use `permissions: []` and `runtime: 1` by default. For native
  media tools, follow [the runtime 2 contract](docs/native-media-bridge.md); for host UI
  (keep awake, brightness, title and menu, native dialogs, tel/sms/mailto, clipboard), follow
  [the runtime 3 contract](docs/native-host-ui-bridge.md); for files, sharing, haptics and app storage,
  [the runtime 4 contract](docs/native-data-bridge.md); for location, reminders, scanning, speech,
  contacts, the torch and sensors, [the runtime 5 contract](docs/native-device-bridge.md)
  (`scanner.scanDocument` and `text.recognize` force an offline package with no widget); for launch
  context and handoff, app links, opening another mini-app, existing-file import, or audio recording
  and on-device transcription, [the runtime 6 contract](docs/native-input-bridge.md)
  (`files.pick`, `audio.record` and `audio.transcribe` force an offline package with no widget). Keep
  a web fallback for every native call;
- `category` is the app's section in Snapnote and on the website: pick the broadest fit from
  `CATEGORIES`. `tags` feed search: add the words people would type, in English and Korean;
- durable data via `openStore({ keys: [...] })` (IndexedDB), never only localStorage; list every key the app
  stores in `keys`, and write migrations that are safe to run twice;
- call `host.ready()` after first render; strings in `strings.js` with `en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl` and `ar`, and matching localized fields in `miniapp.json`;
- US first: US spelling and US examples in English; defaults from `host.measurementSystem`,
  `host.temperatureUnit` and `host.region`; Korean-only conventions only for Korean devices;
- pure logic in its own module (no DOM) so it can be unit-tested.

## 3. Test

- Add logic tests to `test/apps/<slug>.test.ts` (import from `../apps/<slug>/src/<module>.js`);
  older apps keep theirs in `test/apps.test.ts`.
- Browser flows live in `test/browser.test.ts` and `test/ecosystem-apps.browser.test.ts`. They are
  shared files, so a maintainer adds the flow; do not edit them in an app pull request.
- Run: `npx jest && npm run test:browser && npm run miniapps -- build <slug>`.
- Look at it: `npm run miniapps -- screenshots <slug>` writes `apps/<slug>/screenshots/*.webp`; view them.

## 4. Publish (needs the owner's signing key)

- Set `"status": "published"` and real `releaseNotes`.
- `npm run miniapps -- publish <slug>`: writes immutable files, signs the catalog, runs verify.
- If no signing key is available on your machine, stop here and hand over: the owner runs publish.
  Never generate a new key to get around this; Snapnote only trusts the pinned keys.
- Commit `apps/`, `releases.json` and `public/mini-apps/`. Do not deploy or push unless the owner asked.

## 5. Changing an existing app

Bump `version`, then publish. `verify` fails if files changed under a published version. Never edit
`releases.json` or anything under `public/mini-apps/v1/apps/<id>/<version>/` by hand.

## Done when

`npm run miniapps -- verify` prints `verify: ok`, Jest and the browser tests pass, and the ZIP
stays within the recommended budget of 3 MiB for `games` or 1 MiB for other categories.
The screenshots look right in light and dark, and the listing says who the app is for and why it exists.
