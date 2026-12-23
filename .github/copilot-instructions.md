# GitHub Copilot instructions

Open Mini Apps is a collection of small sandboxed web apps for Snapnote (iOS) and OpenMiniApp
(Android). Apps are plain HTML, CSS and ES modules. There is no build step, framework or bundler.
Generated files (`releases.json`, `public/mini-apps/`) are never edited by hand.

Read [`AGENTS.md`](../AGENTS.md) first; it is the canonical workflow. The developer guide is
[`docs/developer-guide.md`](../docs/developer-guide.md), and every manifest field is defined in
[`contract/README.md`](../contract/README.md).

## When suggesting code for a mini-app

- Change only `apps/<slug>/` and `test/apps/<slug>.test.ts`.
- Use plain ES modules. Import the kit as `./kit/kit.js` and `./kit/store.js`.
- Do not suggest inline `<script>` or `on…=` handlers, `eval`, `new Function`, iframes, remote
  scripts, styles, fonts or images, or root-absolute paths.
- Keep `network` empty unless a feature needs a server; then set `offline: "partial"` and list the
  exact https origin.
- Use `runtime: 1` and `permissions: []` unless the app needs native media (Runtime 2) or host UI
  (Runtime 3). Read `docs/native-media-bridge.md` or `docs/native-host-ui-bridge.md` first, and keep
  a web fallback.
- Call `host.ready()` after the first render. Put strings in `strings.js` with `en` and `ko`.
- Keep durable data in `openStore()` (IndexedDB), list every key, and never store important data
  only in `localStorage`.
- Keep ZIPs at or below 3 MiB for `games` and 1 MiB for other categories.
  No minified, obfuscated or incompatibly licensed third-party code.
- Leave `status` as `"draft"`. Never publish or edit generated files.

## Verification

```bash
npx jest
npm run test:browser
npm run miniapps -- build <slug>
npm run miniapps -- screenshots <slug>
npm run miniapps -- verify
```

For prompts and a review checklist, see [`docs/building-with-ai.md`](../docs/building-with-ai.md).
