# Mini-apps: developer guide

Small web tools that run on sobabear.com and install into Snapnote or OpenMiniApp. Author and ship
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
npm run miniapps -- dev                                   # the same apps on your phone, in Snapnote or OpenMiniApp
```

Edit `src/`. Plain ES modules, no build step; what you see in preview is what ships. To see it in the
real hosts before anything is published, turn on developer mode in the host's Settings and connect to
`dev`: [test in a real host](host-developer-mode.md).

- **Kit** (`./kit/kit.js`): `createI18n`, `h`, `render`, `header`, `segments`, `openSheet`, `toast`,
  `copyText`, `prefs`, and `host` (`host.inSnapnote`, `host.locale`, `host.region`, `host.measurementSystem`,
  `host.temperatureUnit`, `host.currency`, `host.platformOrigin`, `host.ready()`).
  Styles: `kit/kit.css` (`mk-app`, `mk-card`, `mk-list`/`mk-row`, `mk-field`, `mk-input`, `mk-select`,
  `mk-button`, `mk-chips`/`mk-chip`, `mk-segments`, `mk-sheet`, `mk-empty`, `mk-note`). Set `--accent` in
  your `app.css`, with a dark-mode value.
- **Data** that matters goes through `kit/store.js` (IndexedDB; survives relaunches and updates). Use
  `prefs` (localStorage) only for things that are fine to lose. Schema changes: bump `schema` and add a
  migration (see `apps/countdowns/src/app.js`).
- **Text**: put strings in `strings.js` with all supported locales — `en`, `ko`, `ja`, `zh-Hans`, `zh-Hant`, `fr`, `es`, `pt-BR`, `ru`, `nl`, `ar` (the same set as `miniapp.json` and the host UI: Chinese, Japanese, Korean and the main App Store download markets). Use `t('key', { n })`; keep the same keys and `{placeholders}` in every locale, and make `miniapp.json` localized fields complete for those locales too.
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

Snapnote on iOS and OpenMiniApp on Android inject a frozen `window.SnapnoteMiniApp` into the
mini-app's top-level page at document start. Bridge calls come from the top-level frame at the
mini-app's own origin. Runtime 1 provides lifecycle calls and read-only context, and is what a
browser or a widget page gets. Packages declare `"permissions": []` for Runtime 1.
[Runtime 1 contract](../contract/README.md#5-runtime-v1)

### JavaScript to native

| Call | Behavior |
| --- | --- |
| `host.ready()` or `window.SnapnoteMiniApp.ready()` | Call after the first render so the native host can clear its loading UI. In a Snapnote Explore widget this reveals the rendered content. |
| `host.close()` or `window.SnapnoteMiniApp.close()` | Dismisses the mini-app screen. A widget ignores this call. |

Both calls take zero arguments and return `undefined`. The kit treats them as no-ops in the browser.
The kit's historical `host.inSnapnote` flag means a native host is present, including Android.
Use `window.SnapnoteMiniApp?.host` to tell the hosts apart.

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
| `runtime`, `host`, `hostVersion` | Runtime number, host ID (`snapnote-ios` or `openminiapp-android`), and host build's version. |
| `appId`, `appVersion` | ID and version of the running mini-app. |
| `locale`, `platformOrigin` | Language and region such as `en-US`, and the origin for public services such as `https://sobabear.com`. |
| `region`, `measurementSystem`, `temperatureUnit`, `currency` | Formatting preferences from the native host. The kit derives region, measurement system, and temperature units from locale when needed. `host.currency` is an empty string when the host provides no currency preference. |
| `surface` | `app` on Android and on the full Snapnote screen, or `widget` for a Snapnote Explore widget. Older Snapnote releases can omit it. |
| `capabilities` | An optional Runtime 2 to 6 array of operations the package declared and the current host build offers. Read it from the injected object. |

Use `host.locale` for the kit's normalized locale. Read `host`, `hostVersion`, and `surface` directly
from the native context, for example `window.SnapnoteMiniApp?.hostVersion`.

### Web APIs in the host

| API | Behavior |
| --- | --- |
| `window.alert()`, `window.confirm()`, `window.prompt()` | Both hosts present native dialogs titled with the mini-app's name. Use these on the full app screen. |
| A user-tapped external HTTPS link | On Runtime 1, Snapnote opens a Safari view and OpenMiniApp opens the Android browser. Use an anchor for external navigation. |
| `copyText(text)` in `kit.js` | Writes text through the WebView's clipboard APIs and resolves to a boolean. Call it from a user action. |
| `openStore({ keys: [...] })` in `store.js` | Saves data in the mini-app's isolated IndexedDB storage, which each host keeps across app updates. |
| `fetch()` | In Runtime 1, the manifest, CSP, and host policy all apply. OpenMiniApp's external network support is limited to `GET /api/mini-apps/v1/fx` without a query string, for compatible packages that declare the origin. Units caches the latest rates in IndexedDB. [Public HTTP endpoints](../README.md#public-http-endpoints) |

### Runtime 2 native media

Both hosts implement a native media bridge for signed, offline packages opened full-screen. It
covers selection, image resize and conversion, video trimming, preview, gallery export, sharing, and
cleanup of temporary handles. Snapnote 8.15.0 enables the approved media operations; on an older
build they appear only when its approval list enables them.

Use the kit for lifecycle calls and `window.SnapnoteMiniApp` directly for media. Check the operation
by name before showing a control. Being available in `capabilities` means that the host offers the
operation. Permission prompts and user consent are handled per request.

```js
const native = window.SnapnoteMiniApp;
const canPickPhotos = native?.capabilities?.includes('media.pick') ?? false;
```

See the [native media API reference](native-media-bridge.md) for host availability, manifest fields,
method arguments, Promise results, and browser fallback. [Media Prep](../apps/media-prep/miniapp.json)
is a draft example. See the [security and trust model](security.md) for the host platform.

### Runtime 3 host UI

Runtime 3 adds operations on the host's screen and chrome, and events, to the media operations.
Declare the ones the package uses in `permissions`; without a media operation the app keeps
network access and widgets. OpenMiniApp 1.2.0 and Snapnote 8.14.1 implement it; on iOS the
operations appear when the build's approved-capability list enables them, and Snapnote 8.15.0
enables them.

| Permission | Calls |
| --- | --- |
| `screen.keepAwake` | `screen.keepAwake({ enabled })` |
| `screen.brightness` | `screen.setBrightness({ value })`, `screen.resetBrightness()` |
| `screen.orientation` | `screen.lockOrientation({ orientation })`, `screen.unlockOrientation()` |
| `ui.navigation` | `ui.setTitle()`, `ui.setMenu()`, `ui.setBackButton()`, `ui.setCloseConfirmation()`; `back` and `menu` events |
| `ui.dialogs` | `ui.showActionSheet()`, `ui.showPopup()`, `ui.showToast()` |
| `links.compose` | `links.open({ url })` for `tel:`, `sms:`, `mailto:`, and tapped links with those schemes |
| `clipboard.write` | `clipboard.writeText({ text })` |

`on(name, listener)` delivers `pause`, `resume`, `back`, and `menu` and returns a function that
removes the listener. Everything the app sets ends when the page reloads or closes.

```js
const native = window.SnapnoteMiniApp;
if (native?.capabilities?.includes('screen.keepAwake')) {
  startButton.addEventListener('click', () => native.screen.keepAwake({ enabled: true }));
}
native?.on?.('pause', () => saveDraft());
```

See the [native host UI API reference](native-host-ui-bridge.md) for limits, results, events,
and web fallbacks.

### Runtime 4 native data

Runtime 4 adds files, printing, sharing, haptics, clipboard reads, app storage, calendar and maps
handoff, a device-owner check, the system camera, and photo pixels to the media and host UI
operations. It reads no personal data, so an app without a media operation keeps `partial` offline
support, `network` origins, and a widget. OpenMiniApp 1.3.0 and Snapnote 8.14.2 are the first builds
that implement it; on iOS the operations appear when the build's approved-capability list
enables them, and Snapnote 8.15.0 enables them.

| Permission | Calls |
| --- | --- |
| `files.export` | `files.export({ name, mimeType, data })` saves app-generated bytes through the system save dialog |
| `files.open` | `files.open({ name, mimeType, data })` previews app-generated bytes |
| `share.compose` | `share.compose({ text, url, files })` opens the system share sheet |
| `haptics.play` | `haptics.play({ style })` |
| `clipboard.read` | `clipboard.readText()` |
| `storage.local` | `storage.local.get/set/remove/keys/clear` |
| `storage.secure` | `storage.secure.get/set/remove/clear` |
| `files.print` | `files.print({ name, mimeType, data })` prints a generated PDF or image |
| `calendar.compose` | `calendar.composeEvent({ title, start, end, allDay, location, notes, url })` opens the system event editor |
| `maps.open` | `maps.open({ latitude, longitude, name })` opens the maps app at a point |
| `auth.biometric` | `auth.status()`, `auth.authenticate({ reason })`: Face ID, Touch ID, fingerprint, or passcode; success or failure only |
| `camera.capture` | `camera.capture({ type, maxDurationMs })` takes a photo or video with the system camera and returns a file handle. Media rules apply |
| `media.read` | `media.read({ file, maxEdge, format, quality })` returns an image's pixels as base64 (JPEG or PNG, no metadata). Media rules apply |

Keep IndexedDB (`openStore()`) for larger data. Use `storage.local` only for small data that must
survive a WebView data reset, and `storage.secure` only for secrets such as API keys.

See the [native data API reference](native-data-bridge.md) for limits, results, and browser
fallbacks.

### Runtime 5 native device

Runtime 5 adds the device itself to the data, host UI and media operations: location, local
reminders, code and document scanning, text recognition, speech, contact picking, the torch, and
heading and motion sensors. Location and reminders show the host's consent sheet the first time,
and the host remembers the answer. The scanners and the contact picker show system UI, and the app
gets only what the person scans or picks. Speech, the torch and sensors need no consent, work only
while the app is on screen, and stop on pause. Only
`scanner.scanDocument` and `text.recognize` take on the media rules, so a weather or QR-link app
keeps `partial` offline support and its `network` origins. OpenMiniApp 1.4.0 and Snapnote 8.15.0 are
the first builds that implement it. On iOS the operations appear when the build's
approved-capability list enables them, and Snapnote 8.15.0 enables all ten. On Android the
scanners and text recognition need Google Play services.

| Permission | Calls |
| --- | --- |
| `location.current` | `location.getCurrent({ accuracy, maxAgeMs, timeoutMs })` |
| `location.watch` | `location.watch({ accuracy, distanceFilter })`, `location.stopWatch()`; `location` event |
| `notifications.schedule` | `notifications.schedule({ id, title, body, at, repeat })`, `notifications.cancel({ id })`, `notifications.list()`; `notification` event |
| `scanner.scanCode` | `scanner.scanCode({ formats })` returns `{ text, format }` |
| `scanner.scanDocument` | `scanner.scanDocument({ maxPages })` returns a PDF file handle. Media rules apply |
| `text.recognize` | `text.recognize({ file, languages })` reads an image handle. Media rules apply |
| `speech.speak` | `speech.speak({ text, language, rate })`, `speech.stop()` |
| `contacts.pick` | `contacts.pick({ field })` returns one `{ name, value }` |
| `torch.set` | `torch.set({ on, level })` |
| `sensors.watch` | `sensors.watch({ type, intervalMs })`, `sensors.stop({ type })`; `sensor` event |

The scanners, the contact picker, `speech.speak` and turning the torch on need a tap. Hardware stops
when the app is paused. Check `capabilities`, because a phone without a torch or Google Play services
leaves an operation out. A scanned PDF handle goes to `files.export`, `files.open`, `files.print`
(as `file` in place of `data`) and `share.open`.

```js
const native = window.SnapnoteMiniApp;
if (native?.capabilities?.includes('location.current')) {
  const here = await native.location.getCurrent({ accuracy: 'approximate' });
  if (here.status === 'ok') loadForecast(here.value.latitude, here.value.longitude);
}
```

See the [native device API reference](native-device-bridge.md) for limits, results, events, and
browser fallbacks.

### Runtime 6 native input

Runtime 6 adds input and handoff operations to the device, data, host UI and media operations: the
launch context (a link's path and flat params, a share from another app, or a handoff from another
mini-app), app links that carry those params, opening another installed mini-app, importing existing
files, audio recording behind a visible screen, and on-device transcription of an audio handle.
`files.pick`, `audio.record` and `audio.transcribe` take on the media rules (offline `full`, no
`network`, no widget), and so do shared files in the launch context, which need both
`launch.context` and `files.pick`. Link, text/URL share, app handoff and `share.appLink` keep
`partial` offline support, `network` origins and widgets. Recording adds a `microphone` group to the
host's consent sheet. OpenMiniApp 1.5.0 and Snapnote 8.16.0 are the first builds that implement it;
check `capabilities`, because a device without an on-device speech recognizer leaves
`audio.transcribe` out.

| Permission | Calls |
| --- | --- |
| `launch.context` | `launch.getContext()` returns `{ source, path?, params?, shared? }`; `launch` event |
| `share.appLink` | `share.appLink({ path?, params? })` returns `{ url }` (`?launch=<base64url>`) |
| `launch.openApp` | `launch.openApp({ id, path?, params? })` opens another eligible mini-app |
| `files.pick` | `files.pick({ types?, limit? })` returns `{ files }` descriptors. Media rules apply |
| `audio.record` | `audio.record({ maxDurationMs? })` returns `{ file, mimeType, sizeBytes, durationMs }`. Media rules apply |
| `audio.transcribe` | `audio.transcribe({ file, language? })` returns `{ text, segments }`. Media rules apply |

`launch.openApp`, `files.pick` and `audio.record` need a tap and the app on screen. Read
`launch.getContext()` when the app loads; links, shared text and shared files are untrusted external
data, so show them before acting.

```js
const native = window.SnapnoteMiniApp;
if (native?.capabilities?.includes('launch.context')) {
  const context = await native.launch.getContext();
  if (context.status === 'ok' && context.value.source === 'link') {
    route(context.value.path, context.value.params);
  }
}
```

See the [native input API reference](native-input-bridge.md) for limits, result codes, events, and
browser fallbacks.

## Test it

```bash
npx jest                                 # add a describe block for your logic in test/apps.test.ts
npm run test:browser                     # add a browser flow in test/browser.test.ts
npm run miniapps -- build <slug>         # ZIP budget of 3 MiB for games, 1 MiB for other categories
```

Check it in a real host on your phone, simulator or emulator, without publishing:

```bash
npm run miniapps -- dev                  # then Settings → Debug Miniapp in Snapnote or OpenMiniApp
```

Saving a file reloads the open app, and its `console` output and uncaught errors print in the
terminal. Details, addresses for each device and troubleshooting: [test in a real host](host-developer-mode.md).
Maintainers checking a signed catalog end to end use the [local catalog server](publishing.md#testing-against-a-local-server) instead.

## Publish it

Set `"status": "published"`, write `releaseNotes`, then follow the [publishing guide](publishing.md):
`npm run miniapps -- publish <slug>`, commit, deploy. To change a published app, bump `version` (MAJOR.MINOR.PATCH)
and publish again; the old version stays on the server.
