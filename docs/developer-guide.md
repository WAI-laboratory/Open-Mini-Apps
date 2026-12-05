# Mini-apps: developer guide

Small web tools that run on sobabear.com and install into Snapnote's Explore tab. A new mini-app is a
change to this folder only: no Swift, no Snapnote release. Background: [README](../README.md).
Contract: [contract/README.md](contract/README.md).

## Layout

```
apps/<slug>/
  miniapp.json          metadata (see contract §2)
  icon.svg              web icon (Snapnote draws icon.symbol instead)
  src/                  the app: index.html, app.js, app.css, strings.js, logic modules
  screenshots/          store screenshots (generated)
  screenshots.js        optional: how to drive the app for screenshots (not packaged)
kit/                    shared UI copied into every package as kit/
template/               what `new` copies
contract/               spec, JSON Schemas, shared fixtures, trusted public keys
releases.json           what has been published (written by publish; never edit by hand)
public/mini-apps/v1/    generated: catalog.json, packages, browser copies
tools/                  the CLI (npm run miniapps -- <command>) and the website build
worker/                 the Cloudflare Worker (fx API, universal-link association)
test/                   Jest tests (contract, pipeline, apps' logic, browser)
```

## Make one

```bash
npm run miniapps -- new tip-split --name "Tip Split"     # copies template/, status "draft"
npm run miniapps -- preview tip-split                     # http://localhost:4300, same CSP as Snapnote
```

Edit `src/`. Plain ES modules, no build step; what you see in preview is what ships.

- **Kit** (`./kit/kit.js`): `createI18n`, `h`, `render`, `header`, `segments`, `openSheet`, `toast`,
  `copyText`, `prefs`, and `host` (`host.inSnapnote`, `host.locale`, `host.region`, `host.measurementSystem`,
  `host.temperatureUnit`, `host.currency`, `host.platformOrigin`, `host.ready()`).
  Styles: `kit/kit.css` (`mk-app`, `mk-card`, `mk-list`/`mk-row`, `mk-field`, `mk-input`, `mk-select`,
  `mk-button`, `mk-chips`/`mk-chip`, `mk-segments`, `mk-sheet`, `mk-empty`, `mk-note`). Set `--accent` in
  your `app.css`, with a dark-mode value.
- **Data** that matters goes through `kit/store.js` (IndexedDB; survives relaunches and updates). Use
  `prefs` (localStorage) only for things that are fine to lose. Schema changes: bump `schema` and add a
  migration (see `apps/countdowns/src/app.js`).
- **Text**: put strings in `strings.js` with at least `en`; add `ko`. Use `t('key', { n })`.
- **US first**: Snapnote's main market is the US. English text uses US spelling and US examples, and
  defaults follow the device (`host.measurementSystem`, `host.temperatureUnit`, `host.region`). Korean
  conventions (평, D-12, 로또 6/45, ₩ rounding) appear only in Korean or on Korean-region devices.
- **Call `host.ready()`** after the first render. Render `header(title, subtitle)` first; Snapnote hides it
  and shows its own title bar.
- **Network**: none by default. If a feature needs a server, declare its origin in `network`, set
  `offline: "partial"`, cache what you fetch in the store, and show the cached state when offline. Put any
  API in the Worker under `/api/mini-apps/v1/` with open CORS and long edge caching (see `worker/fx.js`).
- **Not allowed** (build fails): inline `<script>` or `on…=` attributes, `eval`/`new Function`, iframes,
  remote scripts, styles, fonts or images, root-absolute paths (`/x.js`), unknown file types.
- Keep logic in pure modules (no DOM) so Jest can test them: see `apps/units/src/units.js`.

## Test it

```bash
npx jest                                 # add a describe block for your logic in test/apps.test.ts
npm run test:browser                     # add a browser flow in test/browser.test.ts
npm run miniapps -- build <slug>         # sizes; keep packages under 1 MB
```

Check it in Snapnote (Debug build) against your local server: see [publishing guide](publishing.md#testing-against-a-local-server).

## Publish it

Set `"status": "published"`, write `releaseNotes`, then follow the [publishing guide](publishing.md):
`npm run miniapps -- publish <slug>`, commit, deploy. To change a published app, bump `version` (MAJOR.MINOR.PATCH)
and publish again; the old version stays on the server.
