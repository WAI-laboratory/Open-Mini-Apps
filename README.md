# Open Mini Apps

Open Mini Apps is an open-source collection of small web tools, including unit converters,
countdowns, bill splitters, and developer utilities. Run them in a browser or install your
favorites in OpenMiniApp for Android and Snapnote for iOS.

[Get OpenMiniApp on Google Play](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) ·
[Get Snapnote on the App Store](https://apps.apple.com/app/id1607455034) ·
[Browse the web directory](https://sobabear.com/mini-apps/)

This repository contains the apps' HTML, CSS, and JavaScript, a shared developer kit, a host contract,
and the tools for building, signing, and deploying releases.

## Install and run mini-apps

| Where | How to start |
| --- | --- |
| **OpenMiniApp 1.1.0 on Android 9 or later** | Open **Explore → Store**, choose a mini-app, and tap **Get**. |
| **Snapnote 8.14 or later for iOS** | Open **Explore → Mini-App Store**, choose a mini-app, and tap **Get**. |
| **Web browser** | In the [directory](https://sobabear.com/mini-apps/), choose a mini-app and select **Open in browser**. |

Installed tools appear in Explore. The store identifies tools that work offline and ones that
need a connection for some features. Units, for example, converts lengths offline and uses an
online exchange-rate feed for currency conversions.

### OpenMiniApp for Android

| Explore | Mini-App Store | Units offline |
| :---: | :---: | :---: |
| <img src="docs/images/openminiapp-android-explore.png" width="235" alt="OpenMiniApp Explore showing installed tools"> | <img src="docs/images/openminiapp-android-store.png" width="235" alt="Android Mini-App Store with search, categories, and offline labels"> | <img src="docs/images/openminiapp-android-units-offline.png" width="235" alt="Units converting one inch to 2.54 centimeters while offline on Android"> |

OpenMiniApp 1.1.0 screenshots captured on a Pixel 8 emulator using the public catalog.

### Snapnote for iOS

| Mini-App Store | App details | Running in Snapnote |
| :---: | :---: | :---: |
| <img src="docs/images/snapnote-mini-app-store.png" width="245" alt="Snapnote's Mini-App Store with published mini-apps"> | <img src="docs/images/snapnote-units-details.png" width="245" alt="Units app details in Snapnote before installation"> | <img src="docs/images/snapnote-units-running.png" width="245" alt="The installed Units mini-app running in Snapnote"> |

Screenshots from Snapnote 8.14.0 on an iPhone simulator using the live catalog.

## How a release reaches the store

1. A contributor opens a pull request with a mini-app under `apps/<slug>/`. CI checks the manifest,
   package, and tests. A maintainer reviews and merges the change.
2. A maintainer publishes a version and signs the catalog. Pushing the generated catalog and
   versioned packages to `main` deploys them together to Cloudflare. [Publishing guide](docs/publishing.md)
3. OpenMiniApp and Snapnote refresh the signed catalog and show compatible listings. Users can
   install or update mini-apps as signed releases become available, independently of host app releases.

Both hosts verify the Ed25519 catalog signature and each package's size and SHA-256 before
installation. Each installed mini-app has its own sandbox and persistent storage. Network access is
limited to declared origins, and most tools work offline. [Security and trust model](docs/security.md)

## Public HTTP endpoints

Public routes are served at `https://sobabear.com`.

| Endpoint | What it provides |
| --- | --- |
| [`GET /mini-apps/v1/catalog.json`](https://sobabear.com/mini-apps/v1/catalog.json) | Signed JSON envelope with app listings, versions, package hashes, and revocations. Supports ETag-based refresh. |
| `GET /mini-apps/v1/apps/<id>/app.json` | Current listing for one mini-app, as informational JSON. Hosts use the signed catalog for installation. |
| `GET /mini-apps/v1/apps/<id>/<version>/package.zip` | Immutable package downloaded by compatible hosts. |
| [`GET /mini-apps/`](https://sobabear.com/mini-apps/) and `GET /mini-apps/<slug>/launch` | Public directory and a redirect to the current browser version of a mini-app. |
| [`GET /api/mini-apps/v1/fx`](https://sobabear.com/api/mini-apps/v1/fx) | Public ECB reference exchange rates for Units. Returns `base`, `date`, `rates`, and `source` with CORS and no API key. |

The [analytics APIs](docs/analytics.md) record clicks and host events and let the operator query
aggregate traffic, including package ZIP requests. Mini-app code does not need to call them.

## JavaScript bridge to the native host

Snapnote on iOS and OpenMiniApp on Android use the same injected `window.SnapnoteMiniApp` object.

| API | Purpose | Availability |
| --- | --- | --- |
| `host.ready()`, `host.close()`, read-only host context | Signal the first render, dismiss the mini-app, or read host and locale settings. | Every runtime |
| `media.pick()`, `media.preview()`, `media.release()` | Select photos or videos, preview a file, and release temporary storage. | Compatible Runtime 2 and 3 packages |
| `image.resize()`, `image.convert()`, `video.trim()` | Edit a selected file on the device. | Compatible Runtime 2 and 3 packages |
| `media.saveToLibrary()`, `share.open()` | Save an edited file to the photo library or open the system share sheet. | Compatible Runtime 2 and 3 packages and supported devices |
| `screen.keepAwake()`, `screen.setBrightness()`, `screen.lockOrientation()` | Keep the screen on, brighten it for a code or ticket, or lock the orientation while the app is open. | Compatible Runtime 3 packages |
| `ui.setTitle()`, `ui.setMenu()`, `ui.setBackButton()`, `ui.setCloseConfirmation()` | Set the host's title and menu items, show a back button, or confirm before closing. | Compatible Runtime 3 packages |
| `ui.showActionSheet()`, `ui.showPopup()`, `ui.showToast()` | Show native choice sheets, popups with up to three buttons, and toasts. | Compatible Runtime 3 packages |
| `links.open()`, `clipboard.writeText()` | Open the phone, messages, or email app with `tel:`, `sms:`, or `mailto:`, or copy text. | Compatible Runtime 3 packages |
| `on("pause" \| "resume" \| "back" \| "menu", listener)` | Save on pause, refresh on resume, handle the back button and menu items. | Runtime 3 |

OpenMiniApp 1.1.0 implements Runtime 2 and 1.2.0 Runtime 3. The public catalog currently serves
Runtime 1 tools. Runtime 2 and 3 packages require a compatible signed release, and mini-apps check
`window.SnapnoteMiniApp.capabilities` before using a native operation. See the
[developer guide](docs/developer-guide.md#native-host-bridge), the
[native media API reference](docs/native-media-bridge.md), and the
[native host UI API reference](docs/native-host-ui-bridge.md).

## Build a mini-app

Use Node.js 22 or later.

```bash
git clone https://github.com/WAI-laboratory/Open-Mini-Apps.git
cd Open-Mini-Apps
npm ci

npm run miniapps -- new tip-split --id io.github.yourname.tipsplit --name "Tip Split"
npm run miniapps -- preview tip-split        # http://localhost:4300, with the same CSP hosts use
npm run miniapps -- dev                       # run it in Snapnote / OpenMiniApp on your phone, live
```

On host builds with Developer Mode, `dev` serves your working tree to **Settings → tap Version
7 times → Mini-App Developer**. You can run an unpublished app on a device, have it reload on save,
and read its console in your terminal. When a pull request preview is available, enter its number
under **Mini-App Developer → Pull Request**.
[Test in a real host](docs/host-developer-mode.md)

Edit `apps/tip-split/src/`. Then:

```bash
npx jest                                      # logic tests (add yours under test/apps/)
npm run test:browser                          # end-to-end flows in headless Chrome
npm run miniapps -- build tip-split           # package sizes and warnings
npm run miniapps -- screenshots tip-split     # store screenshots, light and dark
```

The [developer guide](docs/developer-guide.md) covers the kit (UI helpers, storage, localization, host
context), and the [contract](contract/README.md) defines every field and limit.

## Submit it

1. Fork, add your app under `apps/<slug>/`, and open a pull request. Keep it to your app's folder and
   its tests; changes to the kit, contract or tooling are separate pull requests.
2. CI checks the manifest, builds the package (offline, CSP and size rules), runs the tests, and
   verifies the published catalog.
3. A maintainer reviews the code and screenshots. Allow a few days for review. Read
   [CONTRIBUTING.md](CONTRIBUTING.md) for what we accept and what we look for.
4. After merge, a maintainer publishes it. It appears in compatible hosts and the web directory
   once the signed release is deployed.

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
test/                Jest tests: contract, pipeline, apps, browser flows
docs/                developer guide, host developer mode, publishing, security, deploy, design records
```

## License

[MIT](LICENSE). By opening a pull request you agree that your contribution is licensed under the same
terms.
