# Gemini CLI instructions

Read [`AGENTS.md`](AGENTS.md) in full before changing anything. It is the canonical workflow for this
repository. The short version:

- An app contribution changes only `apps/<slug>/` and `test/apps/<slug>.test.ts`.
- Apps are plain ES modules with no build step. No inline scripts or handlers, `eval`, iframes,
  remote assets or root-absolute paths.
- `network` stays empty unless a feature needs a server; then set `offline: "partial"` and list the
  exact https origin.
- Default to `runtime: 1` and `permissions: []`. Read `docs/native-media-bridge.md` before Runtime 2
  and `docs/native-host-ui-bridge.md` before Runtime 3, and keep a web fallback.
- Call `host.ready()` after the first render. Put strings in `strings.js` with `en` and `ko`.
- Keep durable data in `openStore()` (IndexedDB) and list every stored key.
- Leave `status` as `"draft"`. Never publish, and never edit `releases.json` or `public/mini-apps/`.

Verify with:

```bash
npx jest
npm run test:browser
npm run miniapps -- build <slug>
npm run miniapps -- screenshots <slug>
npm run miniapps -- verify
```

Prompt patterns, a review checklist and troubleshooting are in
[`docs/building-with-ai.md`](docs/building-with-ai.md).
