# Open Mini Apps

Small, focused tools (unit converters, timers, calculators, developer utilities) written in plain
HTML, CSS and JavaScript. Each one runs in the browser and installs into a host app in one tap, where
it lives in its own sandbox and usually works with no connection.

This repository holds every mini-app's source, the shared kit, the contract that host apps implement,
and the tooling that builds, signs and publishes the catalog.

> **Status: early preview.** The first host app, [Snapnote](https://apps.apple.com/app/id1607455034) for iOS,
> ships the mini-app store in its next release. We are onboarding contributors gradually, so expect a
> few days for a review.

## How it works

```
apps/<slug>/  ──PR──▶  review  ──merge──▶  owner signs a release  ──push──▶  catalog + packages on the web
                                                                                  │
                                              host apps verify the signature ◀────┘
                                              and every package checksum, then install
```

- **A mini-app is a folder** under `apps/` with a `miniapp.json` and a `src/` directory of web files.
  No bundler and no framework: what you see in `preview` is what ships.
- **Hosts run it in a sandbox.** Each mini-app gets its own origin and its own storage. It cannot read
  the host app's data, other mini-apps, or device features, and it can only reach the network origins
  it declares (most declare none). Inline scripts, `eval`, iframes and remote assets are blocked.
- **Releases are signed.** The catalog is signed with an Ed25519 key that never leaves the maintainer's
  machine; hosts pin the public key and check every package's size and SHA-256 before installing.
  Merging a pull request does not release anything. Details: [docs/security.md](docs/security.md).

## Build a mini-app

Requirements: Node.js 22 or later.

```bash
git clone https://github.com/WAI-laboratory/Open-Mini-Apps.git
cd Open-Mini-Apps
npm ci

npm run miniapps -- new tip-split --id io.github.<your-github-username>.tipsplit --name "Tip Split"
npm run miniapps -- preview tip-split        # http://localhost:4300, with the same CSP hosts use
```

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
4. After merge, a maintainer publishes it in the next release. It then appears in every host app's
   mini-app store and at the directory on the website.

## Repository layout

```
apps/<slug>/         one mini-app: miniapp.json, icon.svg, src/, screenshots/
kit/                 shared UI, storage and host helpers, copied into every package
template/            what `new` copies
contract/            the spec, JSON Schemas, trusted public keys and shared test fixtures
releases.json        what has been published (written by `publish`; never edit by hand)
public/mini-apps/v1/ signed catalog, packages and browser copies (generated; never edit by hand)
tools/               the CLI (`npm run miniapps -- <command>`) and the website build
worker/              Cloudflare Worker: exchange-rate API and universal-link association
test/                Jest tests: contract, pipeline, apps, browser flows
docs/                developer guide, publishing, security, deploy, design records
```

## Host apps

| Host | Platform | Status |
|---|---|---|
| Snapnote | iOS | Next release (Explore → Mini-App Store) |
| Open Mini Apps | iOS, Android | Planned |

A host implements the [contract](contract/README.md): it fetches the catalog, verifies the signature,
installs packages and runs them under the runtime rules. The shared fixtures in `contract/fixtures/`
let any implementation prove it accepts and rejects the same inputs.

## License

[MIT](LICENSE). By opening a pull request you agree that your contribution is licensed under the same
terms.
