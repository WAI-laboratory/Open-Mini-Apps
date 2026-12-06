# Open Mini Apps

Open Mini Apps is an open-source collection of small web tools, including unit converters,
countdowns, bill splitters, and developer utilities. Run them in a browser or install them from the
Mini-App Store in [Snapnote for iOS](https://apps.apple.com/app/id1607455034).

This repository contains the apps' HTML, CSS, and JavaScript, a shared developer kit, a host contract,
and the tools for building, signing, and deploying releases. [Browse the live directory](https://sobabear.com/mini-apps/).

> **Status: early preview.** The first host app, [Snapnote](https://apps.apple.com/app/id1607455034) for iOS,
> has shipped the mini-app store since 8.14. We are onboarding contributors gradually, so expect a few
> days for a review.

## What users see in Snapnote

Open **Explore → Mini-App Store** in Snapnote 8.14 or later. The store lists published mini-apps and
their details. Tap **Get** to install a mini-app, then **Open** to run it in Snapnote. Installed
tools appear in Explore and keep their own storage across launches and updates.

| Mini-App Store | App details | Running in Snapnote |
| :---: | :---: | :---: |
| <img src="docs/images/snapnote-mini-app-store.png" width="245" alt="Snapnote's Mini-App Store with published mini-apps"> | <img src="docs/images/snapnote-units-details.png" width="245" alt="Units app details in Snapnote before installation"> | <img src="docs/images/snapnote-units-running.png" width="245" alt="The installed Units mini-app running in Snapnote"> |

Screenshots from Snapnote 8.14.0 on an iPhone simulator using the live catalog.

## How a release reaches the store

1. A contributor opens a pull request with a mini-app under `apps/<slug>/`. CI checks the manifest,
   package, and tests. A maintainer reviews and merges the change.
2. A maintainer publishes a version and signs the catalog. Pushing the generated catalog and
   versioned packages to `main` deploys them together to Cloudflare. [Publishing guide](docs/publishing.md)
3. Snapnote fetches the catalog when the store opens and shows compatible listings on refresh. That
   catalog update lets users install new tools or update existing ones without a new Snapnote release.

The host verifies the Ed25519 catalog signature and each package's size and SHA-256 before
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
| `host.ready()`, `host.close()`, read-only host context | Signal the first render, dismiss the mini-app, or read host and locale settings. | Runtime 1 and 2 |
| `media.pick()`, `media.preview()`, `media.release()` | Select photos or videos, preview a file, and release temporary storage. | Runtime 2 development builds |
| `image.resize()`, `image.convert()`, `video.trim()` | Edit a selected file on the device. | Runtime 2 development builds |
| `media.saveToLibrary()`, `share.open()` | Save an edited file to Photos or open the system share sheet. | Runtime 2 development builds and supported devices |

The public catalog currently serves Runtime 1. Native media controls check
`window.SnapnoteMiniApp.capabilities` for the operation they need. See the
[developer guide](docs/developer-guide.md#native-host-bridge) and the
[native media API reference](docs/native-media-bridge.md).

## Build a mini-app

Requirements: Node.js 22 or later.

```bash
git clone https://github.com/WAI-laboratory/Open-Mini-Apps.git
cd Open-Mini-Apps
npm ci

npm run miniapps -- new tip-split --id io.github.yourname.tipsplit --name "Tip Split"
npm run miniapps -- preview tip-split        # http://localhost:4300, with the same CSP hosts use
npm run miniapps -- dev                       # run it in Snapnote / OpenMiniApp on your phone, live
```

`dev` serves your working tree to the host apps' developer mode (Settings → tap Version 7 times →
Mini-App Developer). You can run an unpublished app on a real device, have it reload when you save,
and read its console in your terminal, all without a commit or a pull request. Once you open a
pull request, anyone can run it by number: Settings → Mini-App Developer → Pull Request.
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
3. A maintainer reviews the code and the screenshots. Read [CONTRIBUTING.md](CONTRIBUTING.md) for what
   we accept and what we look for.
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

## Host apps

| Host | Platform | Status |
|---|---|---|
| Snapnote | iOS | 8.14 and later (Explore → Mini-App Store) |
| OpenMiniApp | Android | Development build with Runtime 1 and the Runtime 2 media implementation |

A host implements the [contract](contract/README.md): it fetches the catalog, verifies the signature,
installs packages and runs them under the runtime rules. The shared fixtures in `contract/fixtures/`
let any implementation prove it accepts and rejects the same inputs.

## License

[MIT](LICENSE). By opening a pull request you agree that your contribution is licensed under the same
terms.
