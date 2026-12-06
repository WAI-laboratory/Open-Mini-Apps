# Mini-apps: developer guide

Small web tools that run on sobabear.com and install into Snapnote's Explore tab. Author and ship
new tools from this repository. [Project overview](../README.md) · [Host contract](../contract/README.md)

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

## Native host bridge

Snapnote injects a frozen `window.SnapnoteMiniApp` into the mini-app's top-level page at document
start. The object contains a snapshot of the host context. Snapnote accepts bridge messages from
the top-level frame at the mini-app's own origin. [Runtime contract](../contract/README.md#5-runtime-v1)

### JavaScript to native

| Call | Behavior |
| --- | --- |
| `host.ready()` or `window.SnapnoteMiniApp.ready()` | Call after the first render. This signals readiness to Snapnote and reveals the rendered content of an Explore widget. On Snapnote 8.14.1 and later, an installed app that finishes loading without signaling readiness can show a retry screen. |
| `host.close()` or `window.SnapnoteMiniApp.close()` | Dismisses the mini-app screen. A widget ignores this call. |

Both calls take zero arguments and return `undefined`. The kit treats them as no-ops in the browser.
Use `host.inSnapnote` to show the Close button only inside the host.

Load the following example as an external `app.js` module in a page containing `<main id="app"></main>`.

```js
import { h, host, render } from './kit/kit.js';

const closeButton = host.inSnapnote
  ? h('button', { type: 'button', onclick: () => host.close() }, 'Close')
  : null;

render(document.querySelector('#app'), h('p', {}, 'The tool is ready.'), closeButton);
host.ready();
```

### Native context available to JavaScript

| Fields on `window.SnapnoteMiniApp` | Meaning |
| --- | --- |
| `runtime`, `host`, `hostVersion` | Runtime contract version, host ID such as `snapnote-ios`, and host release version. |
| `appId`, `appVersion` | ID and version of the running mini-app. |
| `locale`, `platformOrigin` | Language and region such as `en-US`, and the origin for public services such as `https://sobabear.com`. |
| `region`, `measurementSystem`, `temperatureUnit`, `currency` | Formatting preferences exposed by Snapnote 8.14.1 and later. The kit derives region, measurement system, and temperature units from the locale if needed. `host.currency` is an empty string when the host provides no currency preference. |
| `surface` | `app` for the full mini-app and `widget` for its Explore widget. Available in Snapnote 8.14.1 and later. |

Use `host.locale` for the kit's normalized locale. Read `host`, `hostVersion`, and `surface` directly
from the native context, for example `window.SnapnoteMiniApp?.hostVersion`.

### Web APIs in the host

| API | Behavior |
| --- | --- |
| `window.alert()`, `window.confirm()`, `window.prompt()` | Snapnote presents iOS dialogs titled with the mini-app's name. Use these on the full app screen. |
| A user-tapped external HTTPS link | Snapnote opens the page in a Safari view. Use an anchor for external navigation. |
| `copyText(text)` in `kit.js` | Writes text through the WebView's clipboard APIs and resolves to a boolean. Call it from a user action. |
| `openStore({ keys: [...] })` in `store.js` | Saves data in the mini-app's isolated IndexedDB storage. Snapnote keeps the same data store across app updates. |
| `fetch()` | Makes an HTTP request subject to the package's declared `network` origins and CSP. For example, Units calls `fetch(new URL('/api/mini-apps/v1/fx', host.platformOrigin))` and keeps the latest rates in IndexedDB. [Public HTTP endpoints](../README.md#public-http-endpoints) |

Runtime v1 limits the JS bridge to lifecycle messages and read-only context. The `permissions`
manifest field must be an empty array. [Security and trust model](security.md)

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
