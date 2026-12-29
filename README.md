# Open Mini Apps

**Small web apps that install like apps.**

Open Mini Apps is an open-source collection of tiny, useful tools — unit converters, countdowns,
bill splitters, color checkers, developer utilities — that run in a browser, in the Open Mini Apps
Chrome side-panel extension, or install into [Snapnote](https://apps.apple.com/app/id1607455034) on
iOS and [OpenMiniApp](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) on
Android.

The mini-apps have no accounts, no ads and no tracking. Most tools work fully offline, and every app
here is plain HTML, CSS and JavaScript you can read, audit and copy.

[Get OpenMiniApp on Google Play](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) ·
[Get Snapnote on the App Store](https://apps.apple.com/app/id1607455034) ·
[Get the Chrome extension](https://chromewebstore.google.com/detail/open-mini-apps/bodheffdmpdfeoadejieeliibahdeoae) ·
[Browse the web directory](https://sobabear.com/mini-apps/)

| I want to… | Start here |
| --- | --- |
| Use a tool on my phone or in a browser | [Install a mini-app](#install-a-mini-app) |
| Build one from scratch | [Build a mini-app in five minutes](#build-a-mini-app-in-five-minutes) |
| Build one by talking to an AI | [Build with AI](#build-with-ai) |
| Understand how installing and signing work | [How it works](#how-it-works) |

## What is a mini-app?

A mini-app is a small web app that lives inside another app. Instead of installing a new app from
the store, you install a mini-app from the host's store. It appears next to your other tools,
remembers its own data, and updates without updating the host app.

- **Small.** We recommend ZIPs up to 3 MiB for games and 1 MiB for other apps.
  No framework, bundler or build step — what you write is what ships.
- **Sandboxed.** Each mini-app runs in its own WebView with its own storage. It cannot read the
  host's notes, files or accounts.
- **Signed.** Hosts download a signed catalog and verify the Ed25519 signature and each package's
  SHA-256 before installing anything.
- **Offline first.** Tools that do not need a server declare no network access at all.

### Why build one?

- **Write once, reach every host.** The same HTML, CSS and JavaScript runs in Snapnote,
  OpenMiniApp and the browser, and the Open Mini Apps Chrome extension opens every mini-app from
  Chrome's side panel.
- **No backend to run.** Most tools are static and offline. If a feature needs data, this repository
  already has a Cloudflare Worker for small public APIs.
- **No app-store review for every update.** Accepted apps update through the signed catalog, without
  shipping a new host app.
- **A small surface.** A few files, a manifest, tests and screenshots. You can read the whole thing
  in an afternoon.

## Install a mini-app

| Where | How |
| --- | --- |
| **Snapnote** on iPhone or iPad (8.14.1 or later, iOS 17+) | Open **Explore → Mini-App Store**, choose a tool, tap **Get**, then **Open**. |
| **OpenMiniApp** on Android (1.2.0 or later, Android 9+) | Open **Explore → Store**, choose a tool, tap **Get**, then **Open**. |
| **Chrome extension** (Chrome 116 or later) | Install [Open Mini Apps](https://chromewebstore.google.com/detail/open-mini-apps/bodheffdmpdfeoadejieeliibahdeoae) from the Chrome Web Store, pin the toolbar icon and click it to open the side panel. Choose a tool to open it in a tab. |
| **Any browser** | Open the [web directory](https://sobabear.com/mini-apps/), choose a tool and select **Open in browser**. |

Installed tools stay in Explore and keep their data across launches and updates. The store labels
tools that work offline, and shows **Needs an update** when a tool requires a newer host than the
one you have.

### OpenMiniApp for Android

| Explore | Mini-App Store | Units offline |
| :---: | :---: | :---: |
| <img src="docs/images/openminiapp-android-explore.png" width="235" alt="OpenMiniApp Explore showing installed tools"> | <img src="docs/images/openminiapp-android-store.png" width="235" alt="Android Mini-App Store with search, categories, and offline labels"> | <img src="docs/images/openminiapp-android-units-offline.png" width="235" alt="Units converting one inch to 2.54 centimeters while offline on Android"> |

Screenshots captured on a Pixel 8 emulator using the public catalog.

### Snapnote for iOS

| Mini-App Store | App details | Running in Snapnote |
| :---: | :---: | :---: |
| <img src="docs/images/snapnote-mini-app-store.png" width="245" alt="Snapnote's Mini-App Store with published mini-apps"> | <img src="docs/images/snapnote-units-details.png" width="245" alt="Units app details in Snapnote before installation"> | <img src="docs/images/snapnote-units-running.png" width="245" alt="The installed Units mini-app running in Snapnote"> |

Screenshots from Snapnote on an iPhone simulator using the live catalog.

### Open Mini Apps for Chrome

A Manifest V3 side-panel launcher for Chrome 116 or later. It searches and filters the same signed
catalog, verifies its Ed25519 signature with the publisher's pinned keys, keeps the last verified
catalog for offline browsing and remembers recently opened apps. Each mini-app opens its browser
copy on `sobabear.com` in a regular tab; the extension never downloads or executes mini-app code.

[Install from the Chrome Web Store](https://chromewebstore.google.com/detail/open-mini-apps/bodheffdmpdfeoadejieeliibahdeoae) ·
[Source code](https://github.com/sobabear/Open-mini-apps-web-extension)

## What's inside

| Tool | What it does | Category |
| --- | --- | --- |
| **Units** | Converts length, area, volume, weight, temperature, speed, data, pressure, energy, power, fuel economy, time and angles, with offline ECB currency rates. | Utilities |
| **Countdowns** | D-days and a date calculator: days between dates, add or subtract days, weeks, months or years. | Productivity |
| **Split** | Splits a bill evenly with a tip, or by item with shared fees, in 14 currencies. | Finance |
| **Tally** | Tap counters with goals and a two-team scoreboard, plus an Explore widget. | Utilities |
| **Pick** | Coin flips, dice, number draws, list picks and team splits using secure random. | Lifestyle |
| **Color & Contrast** | HEX, RGB, HSL and OKLCH conversion, WCAG contrast checks, palettes and color-vision simulation. | Developer |
| **Dev Tools** | JSON formatting, Base64 and URL encoding, hashes, JWT decoding, timestamps, UUIDs and number bases. | Developer |
| **Diff & Compare** | Line and word diffs with inline changes, whitespace and case options, and a copyable unified diff. | Developer |
| **Regex Lab** | Tests JavaScript regular expressions with capture groups, replacements and a cheat sheet. | Developer |
| **IP & Subnet** | IPv4 and IPv6 parsing, CIDR math, subnet splitting and ULA prefix generation. | Developer |
| **Password Generator** | Strong passwords and passphrases with entropy and honest crack-time estimates. | Developer |
| **Periodic Table & Chemistry** | 118 elements, molar mass, dilution, pH and the ideal gas law. | Education |
| **Electronics & Engineering** | Ohm's law, resistor color codes, LED resistors, voltage dividers and unit conversions. | Education |
| **Earth Live** | USGS earthquakes and NASA EONET wildfires, volcanoes, storms, floods and more on one map, with filters, insights, saved views and an offline cache. | Education |
| **Borderfall** | A single-player territorial conquest strategy game on procedural maps: expand, build, trade, ally, betray, and fight AI realms to 80% of the land. Four campaigns, custom matches, sandbox, autosave and a full report. | Games |
| **Media Prep** (draft) | Resizes and converts photos and trims videos on the device. Draft example of a Runtime 2 app. | Utilities |

The public catalog carries the published tools. **Media Prep** is a draft example and not
published yet.

## Build a mini-app in five minutes

You need Node.js 22 or later and git. No other tooling.

```bash
git clone https://github.com/WAI-laboratory/Open-Mini-Apps.git
cd Open-Mini-Apps
npm ci

npm run miniapps -- new tip-split --id io.github.yourname.tipsplit --name "Tip Split"
npm run miniapps -- preview tip-split
```

Open <http://localhost:4300>, edit a file, and reload the page. The preview serves the app with the
same Content-Security-Policy the hosts use, so if it runs here, it will run there.

`new` copied the template into `apps/tip-split/`:

```
apps/tip-split/
  miniapp.json      name, icon, category, runtime, permissions, privacy text
  icon.svg          web icon (hosts draw icon.symbol instead)
  src/index.html    the page
  src/app.js        the app
  src/app.css       styles
  src/strings.js    English and Korean text
```

The template is a small counter: a title, a card, a button and IndexedDB storage. Replace it with
your idea.

### What makes a good mini-app

- **One clear job** someone can finish in a minute: convert, calculate, count, look up, decode.
- **Better than a web search**: remembers your inputs, handles edge cases, or saves steps.
- **Offline by default.** Most apps declare no network access at all.
- **Not something the host already does** (notes, OCR, QR scanning, timers, to-dos).
- **Readable source.** No minified or obfuscated code.

[CONTRIBUTING.md](CONTRIBUTING.md) has the full list of what we accept.

### Test, package and look at it

```bash
npx jest                                      # contract tests and pure logic tests
npm run test:browser                          # end-to-end flows in headless Chrome
npm run miniapps -- build tip-split           # package size and rule violations
npm run miniapps -- screenshots tip-split     # store screenshots, light and dark
```

`build` fails on inline scripts, `eval`, iframes, remote assets, undeclared network origins and
packages over the size limit. `screenshots` writes `apps/tip-split/screenshots/*.webp`; open them
and check both color schemes before you push.

### Run it on your phone

```bash
npm run miniapps -- dev
```

In Snapnote, open **Settings → Debug Miniapp** (or **Explore → Debug Miniapp**). In OpenMiniApp,
open **Explore → Settings → Debug Miniapp**. Connect to the address printed in your terminal. You
can run an unpublished app, see edits reload on save, and read its console in the terminal. If you
open a pull request, the same panel can run its preview by number.
[Test in a real host](docs/host-developer-mode.md)

### Rules the build and reviewers enforce

- Plain ES modules under `src/`; import the kit as `./kit/kit.js` and `./kit/store.js`.
- No inline `<script>` or `on…=` handlers, no `eval` or `new Function`, no iframes, no remote
  scripts, styles, fonts or images, and relative paths only.
- `network` is empty unless a feature needs a server; then set `offline: "partial"` and list the
  https origin.
- `runtime: 1` and `permissions: []` by default. Use Runtime 2 or 3 only when you need native media
  or host UI.
- Call `host.ready()` after the first render. Put strings in `strings.js` with `en` and `ko`.
- Keep durable data in `openStore()` (IndexedDB) and list every key the app stores.

## Build with AI

You do not have to write the code yourself. This repository is set up so an AI agent can add a
complete mini-app, run the checks and show you screenshots. People use Claude Code, OpenAI Codex,
Cursor, GitHub Copilot and plain chat models.

**1. Open the repository in your AI tool.** The agent finds its instructions in the repo:

| File | Read by |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Codex, Cursor, and most coding agents — the canonical workflow |
| [`CLAUDE.md`](CLAUDE.md) | Claude Code |
| [`GEMINI.md`](GEMINI.md) | Gemini CLI |
| [`.github/copilot-instructions.md`](.github/copilot-instructions.md) | GitHub Copilot |
| [`docs/building-with-ai.md`](docs/building-with-ai.md) | Prompts, review checklist and guardrails |

**2. Describe one clear job.** For example:

```text
Read AGENTS.md, docs/developer-guide.md and contract/README.md first.

Create a mini-app called "Tip Split" (slug: tip-split) that splits a bill with a tip and
rounds each share up to a whole dollar. One job, fully offline, runtime 1, plain ES modules,
English and Korean strings, durable settings through openStore(). Put the math in a pure
module, add tests in test/apps/tip-split.test.ts, then run npx jest,
npm run miniapps -- build tip-split and npm run miniapps -- screenshots tip-split.
Fix everything until those pass. Do not touch releases.json, public/mini-apps/, kit/,
contract/ or tools/. Leave status "draft" and show me the screenshots.
```

**3. Review what it made.** Check the listing text, the privacy summary and the screenshots in light
and dark. Run the same commands yourself. AI is good at the boilerplate; you are responsible for
whether the tool is honest and useful.

If you are using a chat window that cannot read the repository, paste the prompt above together with
the link to [AGENTS.md](AGENTS.md) and [contract/README.md](contract/README.md).

> Only a maintainer with the signing key can publish. AI can build and test; a person publishes.

## How it works

1. A contributor opens a pull request with a mini-app under `apps/<slug>/`. CI checks the manifest,
   builds the package, runs the tests and verifies the published catalog.
2. A maintainer publishes a version and signs the catalog. Pushing the generated catalog and
   versioned packages to `main` deploys them together to Cloudflare.
   [Publishing guide](docs/publishing.md)
3. Snapnote, OpenMiniApp and the [Open Mini Apps Chrome
   extension](https://chromewebstore.google.com/detail/open-mini-apps/bodheffdmpdfeoadejieeliibahdeoae)
   refresh the signed catalog. The mobile hosts show compatible listings, while the extension lists
   the catalog and opens each mini-app's browser copy in a tab. Users install or update mini-apps
   independently of host app releases.

Both mobile hosts verify the catalog signature and each package's size and SHA-256 before
installation. The Chrome extension verifies the same catalog signature before listing apps and
never installs packages. Each installed mini-app gets its own sandbox and persistent storage.
Network access is limited to declared origins. [Security and trust model](docs/security.md)

The web directory and host stores can also request unsigned discovery sections (featured, popular
this week, popular this month and new) from `/api/mini-apps/v1/discover`. The endpoint only orders
app ids; it never adds an installable app. See [Discovery and rankings](#discovery-and-rankings).

## Runtime and native capabilities

Every package declares a `runtime`. Higher runtimes add native operations. A host that does not know
a runtime shows the app as **Needs an update**, so keep a web fallback for every native call.

| Runtime | What it adds | Where it runs |
| --- | --- | --- |
| **1** | `ready`, `close` and read-only host context | Snapnote 8.14.0+, OpenMiniApp 1.0.0+, and browsers |
| **2** | Photos and videos: pick, preview, resize, convert, trim, save and share | OpenMiniApp 1.1.0+; Snapnote 8.14.1+, enabled in 8.15.0; file picker and download fallbacks in browsers |
| **3** | Screen, navigation and dialogs: keep awake, brightness, orientation, title and menu, back button, close confirmation, action sheets, popups, toasts, `tel:`/`sms:`/`mailto:`, clipboard, and `pause`/`resume`/`back`/`menu` events | OpenMiniApp 1.2.0+; Snapnote 8.14.1+, enabled in 8.15.0; web fallbacks only in browsers |
| **4** | Files, sharing and app data: save and open generated files, system share sheet, haptics, clipboard reads, and app-scoped local or secure storage | OpenMiniApp 1.3.0+; Snapnote 8.14.2+, enabled in 8.15.0; Blob, Web Share and IndexedDB fallbacks in browsers |
| **5** | The device: location (once or live), local reminders, QR and barcode scanning, document scanning to PDF, text recognition, speech, picking one contact value, the torch, and heading and motion sensors | OpenMiniApp 1.4.0+; Snapnote 8.15.0+, enabled; Geolocation, Notification, speech synthesis and device-orientation fallbacks in browsers |
| **6** | Input and handoff: launch context from links, shares and other mini-apps, app links with a path and params, opening another mini-app, existing-file import, a visible audio recorder and on-device transcription | OpenMiniApp 1.5.0+; Snapnote 8.16.0+ (planned first builds); `?launch=` link, file input, MediaRecorder and manual-transcript fallbacks in browsers |

Runtime 3 is in both hosts: OpenMiniApp 1.2.0 on Android and Snapnote 8.14.1 and later on iOS.
On Android the operations are available. On iOS, each native operation also needs Apple's approval
under App Store Guideline 4.7.2; Snapnote 8.15.0 (App Store, 2026-12-11) enables them, and an older
build shows a Runtime 3 app as **Needs an update**. A Runtime 3 app
that declares a media permission also follows the Runtime 2 rules (offline package, no network
origins, no widget).

Runtime 4 adds files, printing, sharing, haptics, clipboard reads, app storage, calendar and maps
handoff, a device-owner check, and the system camera with photo pixels (`camera.capture`,
`media.read`, which keep the media rules). It requires Snapnote 8.14.2
or later, the first build that implements it. A Runtime 4 app that declares a media permission also
follows the Runtime 2 rules. OpenMiniApp 1.3.0 and Snapnote 8.14.2 are the first builds that implement it.
The [host reference implementation](reference/runtime4/README.md) has Swift and Kotlin starting
points for both apps.

Runtime 5 adds the [device operations](docs/native-device-bridge.md): location, local reminders,
scanning, text recognition, speech, contact picking, the torch and sensors. It requires Snapnote
8.15.0 or later, and OpenMiniApp 1.4.0 or later for an app that lists Android. Only
`scanner.scanDocument` and `text.recognize` take on the media rules; the others keep `partial`
offline support, `network` origins and a widget. Snapnote 8.15.0 (App Store, 2026-12-11) enables the
ten operations in its approved-capability list. The [host reference](reference/runtime5/README.md) has Swift and Kotlin
skeletons and the device test matrix.

Runtime 6 adds the [input operations](docs/native-input-bridge.md): the launch context and `launch`
event, app links with a path and flat parameters, opening another installed mini-app, the system
document picker, a visible recording screen with an audio handle, and on-device transcription. It
requires Snapnote 8.16.0 or later, and OpenMiniApp 1.5.0 or later for an app that lists Android.
`files.pick`, `audio.record`, `audio.transcribe` and apps that accept shared files take on the media
rules; link context, shared text and URLs, `share.appLink` and `launch.openApp` keep `partial`
offline support, `network` origins and a widget. The [host reference](reference/runtime6/README.md)
has Swift and Kotlin skeletons and the device test matrix.

The catalog's apps are mostly Runtime 1 today; **Golden Hour** 1.1.0 is the first Runtime 5 app.
Runtime 2–6 packages install only on compatible signed hosts. Check
`window.SnapnoteMiniApp.capabilities` before showing a native control.

### API quick reference

| Group | Calls | Runtime |
| --- | --- | --- |
| Host | `host.ready()`, `host.close()`, read-only host and locale context | 1 |
| Media | `media.pick()`, `media.preview()`, `media.release()`, `image.resize()`, `image.convert()`, `video.trim()`, `media.saveToLibrary()`, `share.open()` | 2 |
| Screen | `screen.keepAwake()`, `screen.setBrightness()`, `screen.resetBrightness()`, `screen.lockOrientation()`, `screen.unlockOrientation()` | 3 |
| UI | `ui.setTitle()`, `ui.setMenu()`, `ui.setBackButton()`, `ui.setCloseConfirmation()`, `ui.showActionSheet()`, `ui.showPopup()`, `ui.showToast()` | 3 |
| Links and clipboard | `links.open()`, `clipboard.writeText()` | 3 |
| Files and sharing | `files.export()`, `files.open()`, `share.compose()` | 4 |
| Haptics and clipboard | `haptics.play()`, `clipboard.readText()` | 4 |
| Storage | `storage.local.get/set/remove/keys/clear()`, `storage.secure.get/set/remove/clear()` | 4 |
| Events | `on("pause" \| "resume" \| "back" \| "menu", listener)` | 3 |
| Location and reminders | `location.getCurrent()`, `location.watch()`, `location.stopWatch()`, `notifications.schedule()`, `notifications.cancel()`, `notifications.list()` | 5 |
| Scanning and text | `scanner.scanCode()`, `scanner.scanDocument()`, `text.recognize()` | 5 |
| Speech, contacts, torch, sensors | `speech.speak()`, `speech.stop()`, `contacts.pick()`, `torch.set()`, `sensors.watch()`, `sensors.stop()` | 5 |
| Device events | `on("location" \| "sensor" \| "notification", listener)` | 5 |
| Launch context and links | `launch.getContext()`, `share.appLink()`, `launch.openApp()` | 6 |
| Files and audio | `files.pick()`, `audio.record()`, `audio.transcribe()` | 6 |
| Launch event | `on("launch", listener)` | 6 |

Both hosts inject the same frozen `window.SnapnoteMiniApp` object. See the
[developer guide](docs/developer-guide.md#native-host-bridge), the
[native media reference](docs/native-media-bridge.md), the
[native host UI reference](docs/native-host-ui-bridge.md), the
[native data reference](docs/native-data-bridge.md), the
[native device reference](docs/native-device-bridge.md) and the
[native input reference](docs/native-input-bridge.md).

## Public HTTP endpoints

Public routes are served at `https://sobabear.com`.

| Endpoint | What it provides |
| --- | --- |
| [`GET /mini-apps/v1/catalog.json`](https://sobabear.com/mini-apps/v1/catalog.json) | Signed JSON envelope with app listings, versions, package hashes and revocations. Supports ETag-based refresh. |
| `GET /mini-apps/v1/apps/<id>/app.json` | Current listing for one mini-app, as informational JSON. Hosts use the signed catalog for installation. |
| `GET /mini-apps/v1/apps/<id>/<version>/package.zip` | Immutable package downloaded by compatible hosts. |
| [`GET /mini-apps/`](https://sobabear.com/mini-apps/) and `GET /mini-apps/<slug>/launch` | Public directory and a redirect to the current browser version of a mini-app. |
| `GET /api/mini-apps/v1/discover` | Unsigned weekly/monthly rankings, new apps and editorial picks for store sections. Advisory: hosts still install only from the signed catalog. |
| [`GET /api/mini-apps/v1/fx`](https://sobabear.com/api/mini-apps/v1/fx) | Public ECB reference exchange rates for Units. Returns `base`, `date`, `rates` and `source` with CORS and no API key. |
| [`GET /api/mini-apps/v1/currency/currencies`](https://sobabear.com/api/mini-apps/v1/currency/currencies) and `GET /api/mini-apps/v1/currency/rates` | Cached Frankfurter v2 reference rates for FX Board: the fiat currency list, latest rates, historical dates and grouped time series. CORS, no key. |
| [`GET /api/mini-apps/v1/crypto/tickers`](https://sobabear.com/api/mini-apps/v1/crypto/tickers) | Validated, edge-cached Kraken public Ticker feed for Coin Board (`symbols` selects supported coins). CORS, no key; the browser copy also uses Kraken directly. |
| `GET /api/mini-apps/v1/earthquakes` and `GET /api/mini-apps/v1/eonet` | Validated, edge-cached USGS earthquake and NASA EONET feeds for Earth Live. CORS, no key; the browser copy also uses the public APIs directly. |

The [analytics APIs](docs/analytics.md) record clicks and host events and let the operator query
aggregate traffic, including package ZIP requests. Mini-app code does not need to call them.

### Discovery and rankings

`GET /api/mini-apps/v1/discover` returns ordered app ids and slugs for four sections:

- `featured` — up to three editorial picks from `site.config.json` → `discover.featured`;
- `trending` — native installs in the last 7 days;
- `popular` — native installs in the last 30 days;
- `new` — first published in the last 14 days.

The response is public, cached for minutes, unsigned and **advisory**. Hosts intersect the ids with
the signed catalog, ignore unknown ids, and fall back to the catalog when the endpoint is offline or
unavailable. It never returns raw counts or user identifiers; the operator stats API keeps counts and
adds section-level rows for events that send `section`.

The directory uses these sections above the full grid. Rankings need native analytics to be enabled
in the host builds. Until at least three apps have three installs in a window, that ranked section is
omitted and only `featured`/`new` appear; this is why a fresh catalog can show just "New mini-apps".
See [analytics.md](docs/analytics.md#read-discovery-data) for the response shape and rules, and
[ADR 0012](docs/adr/README.md#0012-discovery-rankings-are-unsigned-cached-and-advisory) for why the
rankings stay out of the signed catalog.

## Submit it

1. Fork the repository, add your app under `apps/<slug>/`, and open a pull request. Keep it to your
   app's folder and its tests; changes to the kit, contract or tooling are separate pull requests.
2. CI checks the manifest, builds the package, runs the tests and verifies the published catalog.
3. A maintainer reviews the code and screenshots. Allow a few days for review.
4. After merge, a maintainer publishes it. It appears in compatible hosts and the web directory once
   the signed release is deployed.

Read [CONTRIBUTING.md](CONTRIBUTING.md) for what we accept and what we look for.

## Repository layout

```
apps/<slug>/         one mini-app: miniapp.json, icon.svg, src/, screenshots/
kit/                 shared UI, storage and host helpers, copied into every package
template/            what `new` copies
contract/            the spec, JSON Schemas, trusted public keys and shared test fixtures
releases.json        what has been published (written by `publish`; never edit by hand)
public/mini-apps/v1/ signed catalog, packages and browser copies (generated; never edit by hand)
tools/               the CLI (`npm run miniapps -- <command>`) and the website build
worker/              Cloudflare APIs for exchange rates, analytics and universal-link association
test/                Jest tests: contract, pipeline, apps and browser flows
docs/                developer guide, AI guide, host developer mode, publishing, security, deploy
```

## Troubleshooting

| Problem | Fix |
| --- | --- |
| `npm ci` fails or the CLI prints an engine error | Check `node --version`; use Node.js 22 or later. |
| Port 4300 is already in use | `npm run miniapps -- preview tip-split --port 4301` |
| The build rejects a network call | Remove the call, or declare the https origin in `network` and set `offline: "partial"`. |
| The build rejects an inline script | Move the code into a file under `src/` and load it with `<script type="module" src="…">`. |
| The store says **Needs an update** | The app needs a newer host or runtime than the installed build. Update Snapnote or OpenMiniApp. |
| Developer mode shows nothing | Open **Settings → Debug Miniapp** (on Android, **Explore → Settings → Debug Miniapp**), use the same network as your computer, and keep port 4310 open. |
| `verify` fails after editing a published app | Published versions are immutable. Bump `version` and publish a new one. |

## License

[MIT](LICENSE). By opening a pull request you agree that your contribution is licensed under the same
terms.
