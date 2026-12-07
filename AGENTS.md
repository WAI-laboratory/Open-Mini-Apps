# Agent onboarding: adding a mini-app

> Continuing the Cloudflare migration or platform work? Start with [docs/migration-status.md](docs/migration-status.md).

You can add a complete mini-app by changing only this repository. You do not need to read or change
Snapnote (the iOS app). Read `docs/developer-guide.md` and `contract/README.md` §2, §3 and §5.

## 1. Research (before writing code)

- Do not build what host apps already do natively
  (QR, OCR, PDF, scanning, translation, focus timer, to-dos, games in the hub).
- Prefer tools that work fully offline with standard web APIs. Write down who it is for and why it
  beats a web search; add a row to the matrix.

## 2. Scaffold and build

```bash
npm run miniapps -- new <slug> --name "<Name>"      # status starts as "draft"
npm run miniapps -- preview <slug>                  # http://localhost:4300
npm run miniapps -- dev [<slug>]                    # serves the working tree to hosts' developer mode
```

`dev` is for a person with a phone. See `docs/host-developer-mode.md`. Don't leave it running in CI.

Rules that are enforced (the build fails otherwise):
- plain ES modules under `src/`; import the kit as `./kit/kit.js` and `./kit/store.js`;
- no inline scripts or handlers, no eval, no iframes, no remote assets, relative paths only;
- `network` empty unless a feature needs a server (then `offline: "partial"` and an https origin);
- `ageRating: "4+"`; use `permissions: []` and `runtime: 1` by default. For native
  media tools, follow [the runtime 2 contract](docs/native-media-bridge.md); for host UI
  (keep awake, brightness, title and menu, native dialogs, tel/sms/mailto, clipboard), follow
  [the runtime 3 contract](docs/native-host-ui-bridge.md) and keep a web fallback;
- `category` is the app's section in Snapnote and on the website: pick the broadest fit from
  `CATEGORIES`. `tags` feed search: add the words people would type, in English and Korean;
- durable data via `openStore({ keys: [...] })` (IndexedDB), never only localStorage; list every key the app
  stores in `keys`, and write migrations that are safe to run twice;
- call `host.ready()` after first render; strings in `strings.js` with `en` and `ko`;
- US first: US spelling and US examples in English; defaults from `host.measurementSystem`,
  `host.temperatureUnit` and `host.region`; Korean-only conventions only for Korean devices;
- pure logic in its own module (no DOM) so it can be unit-tested.

## 3. Test

- Add logic tests to `test/apps.test.ts` (import from `../apps/<slug>/src/<module>.js`).
- Add a flow to `test/browser.test.ts` (uses the preview server with the runtime CSP).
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

`npm run miniapps -- verify` prints `verify: ok`, Jest and the browser tests pass, the package is under
1 MB, the screenshots look right in light and dark, and the opportunity matrix says why the app exists.
