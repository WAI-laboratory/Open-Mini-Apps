# Architecture decision records

Short records of the choices behind the mini-app platform. Status is "accepted" unless noted.

## 0001. Keep native tools native; new tools are web mini-apps

**Context.** Explore has ~45 native tools. Each new native tool grows the binary, needs an App Store
release, and Swift work. Most toolbox utilities (research.md) are pure computation on text and
numbers.

**Decision.** Existing tools stay in Swift and keep their `ExploreItem` cases. New lightweight tools
ship as mini-apps. Installed mini-apps join Explore through two new cases,
`ExploreItem.miniAppStore` and `ExploreItem.miniApp(<id>)`, so the grid, the list, search, "Add
Features" and editing treat them like built-in tools.

**Consequences.** No migration risk for current tools. Tools that need the camera, microphone, on-device
models or the notes database stay native.

## 0002. Signed static catalog and immutable packages, served by the existing Vercel site

**Context.** We need discovery without an App Store release, integrity, and authenticity, at minimal
running cost. MyBlog already serves a runtime catalog to Snapnote (`/api/class/catalog`).

**Decision.** One static `catalog.json` envelope signed with Ed25519, generated at publish time on the
publisher's machine, committed with the packages under `public/mini-apps/v1`, and deployed by Vercel as
static files. Packages are addressed by version and never change. The only function is the exchange-rate
API one app uses.

**Alternatives.** An API route that builds the catalog per request (function invocations, and the signing
key would have to live in Vercel); a database (no need for a first-party catalog); signing in CI (puts the key
in CI secrets). Offline signing keeps the key off every server: a compromised Vercel account can delete
or block the catalog but cannot make Snapnote install anything.

## 0003. Runtime: custom URL scheme + per-app WKWebsiteDataStore (validated by a spike)

**Context.** Packaged apps must load offline, use ES modules, keep data across launches and updates, and
not see each other's data.

**Spike.** A throwaway iOS test host (spike results in [0003-spike-results.txt](0003-spike-results.txt)),
run twice per OS on iOS 26.3 and 18.5 simulators, loaded an in-memory package through a
`WKURLSchemeHandler` at `snapnote-miniapp://<host>/` with `WKWebsiteDataStore(forIdentifier:)`:

| Check | Result |
|---|---|
| ES modules, dynamic `import()`, root-relative script, CSS, `FontFace` from the package | all work |
| `location.origin` | `snapnote-miniapp://com.test.alpha`: one origin per app id |
| `isSecureContext`, `crypto.subtle`, `crypto.randomUUID`, Clipboard, Web Share | available |
| CSP header from the scheme handler | enforced: inline script blocked; `fetch` to an undeclared https origin blocked; allowed when declared (CORS `*`) |
| localStorage + IndexedDB across process launches | persist |
| Same store, other origin | isolated |
| Same origin, other store | isolated |
| Navigation to another origin via `decidePolicyFor` | cancelled |
| Service workers | **not available** |
| Last localStorage write before process exit | **lost once** on iOS 26.3 (IndexedDB kept it) |

`loadFileURL` was rejected: all file URLs share one origin, so apps could read each other's storage, and
module scripts fail on `file://`.

**Decision.** Custom scheme with the app id as host, one persistent data store per app (identifier = UUID
derived from SHA-256 of the app id), CSP sent by the scheme handler, IndexedDB for durable data
(`kit/store.js`), no reliance on service workers. iOS 17.0 is Snapnote's minimum and the API's minimum;
no iOS 17 simulator runtime was available, so iOS 17 behaviour is inferred from 18.5 and the API docs.

## 0004. Hosting: commit artifacts to the repository for now

**Decision.** Published packages, their browser copies and screenshots live in `public/mini-apps/v1` (under 1 MB for four releases
today). Vercel serves them with `immutable` caching. The ledger `mini-apps/releases.json` records
every release.

**Revisit when** committed artifacts approach ~50 MB (half of Vercel Hobby's 100 MB static upload cap
per deployment) or the repository gets slow: move `apps/<id>/<version>/` to Vercel Blob (or any object
store) with the same paths, keep `catalog.json` on the site, and upload packages before publishing the
catalog that names them (with Blob the two are no longer one atomic deploy).

## 0005. Packages are a strict ZIP subset read by our own small readers

**Decision.** A ~120-line deterministic writer (Node `zlib`) and two strict readers (Node, and Swift with
`Compression`) instead of a general ZIP library. The subset forbids everything that makes archive
extraction dangerous (symlinks, traversal, ZIP64, encryption, data descriptors, comments), and the
readers check sizes, ratios and CRCs before writing. 15 shared fixtures keep both readers in agreement.

**Why not a library.** Snapnote has no ZIP dependency; the platform needs a fraction of ZIP, and a reader
that only accepts what our writer produces is easier to audit than one that accepts every archive.

## 0006. No native bridge in runtime 1

**Decision.** `window.SnapnoteMiniApp` carries read-only context plus `ready()` and `close()`. No access to
notes, files, keychain, camera, notifications or purchases.

**Why.** Guideline 4.7.2 forbids exposing native APIs without Apple's permission, and 4.7.3 forbids
sharing data or permissions without per-use consent. None of the first apps needs more. A future
capability (for example "save to a note" with a per-use confirmation) would be a new `runtime` number
and its own review.

## 0007. Vanilla ES modules and a shared kit, no bundler

**Decision.** Mini-apps are plain HTML/CSS/ES modules. `mini-apps/kit/` (CSS tokens and components, a
DOM helper, localization, IndexedDB store) is copied into every package at `kit/`. No React, no build
step: what is in `src/` is what runs, in the browser preview, on the website and in Snapnote.

**Why.** Packages stay at 15–20 KB; there is no toolchain drift between the website and the app; WKWebView
on iOS 17+ runs modern JavaScript directly. If a future app genuinely needs a framework, it can add a
build step that writes to `src/`; the package format does not change.

## 0008. One source, three surfaces

**Decision.** The published package files are also served at `/mini-apps/v1/apps/<id>/<version>/web/`
with the same CSP, so "Open in browser" on sobabear.com runs byte-for-byte the code Snapnote runs. The
directory pages (`/mini-apps`, `/mini-apps/<slug>`) are generated from the signed catalog.

## 0009. Compatibility through `runtime`, host version from the release version

**Decision.** `runtime` (integer) gates contract features; `minimumHostVersion` is compared with
Snapnote's **release** marketing version, which both Snapnote and SnapnoteDev expose as
`SnapnoteHostVersion` in Info.plist (SnapnoteDev's own version is numbered differently).

## 0010. Remote mode implemented, no remote app shipped

**Decision.** `remote-web` is supported end to end (trusted-origin check, isolated data store, navigation
limits, "needs internet" state) and covered by unit tests, but no first-release app needs it. See
opportunity-matrix.md.

## 0011. A public repository, deployed on Cloudflare

**Context.** Mini-apps lived in MyBlog, a personal Next.js site on Vercel's Hobby plan, which is limited
to non-commercial use; host apps are commercial. The owner wants anyone to contribute mini-apps by pull
request, and more hosts (Open Mini Apps for iOS and Android).

**Decision.** Mini-apps, the kit, the contract and the tooling move to the public repository
`WAI-laboratory/Open-Mini-Apps` with a fresh history (product research stays private). The site is a
static build (`tools/site.js`) served by Cloudflare Workers static assets, with a Worker only for the
exchange-rate API and the association file. Everything origin-dependent is in `site.config.json`. The
signing model does not change: the key stays on the maintainer's machine, CI never sees it, and merging
a pull request releases nothing. The iOS runtime (MiniAppKit) stays in Edison until a host outside it
needs it.

**Consequences.** Hosting costs nothing at current scale. Contributors need only Node.js. The origin
stays `https://sobabear.com`: Snapnote 8.14.0 and later (8.15.0 on the App Store since 2026-12-11) compile it in. The
domain is shared: Cloudflare runs the zone, Worker routes serve `/mini-apps*` and `/api/mini-apps/*`, and
everything else still reaches the blog on Vercel (docs/deploy.md).

## 0012. Discovery rankings are unsigned, cached and advisory

**Context.** The signed catalog is a flat, alphabetical list. Hosts show it grouped by category, which
works for twenty apps but gives no weekly or monthly ranking and no way to feature a new app. Ranking
data changes constantly, while the catalog is signed offline and every content change increments a
sequence that clients refuse to move backwards.

**Decision.** Keep rankings out of the signed catalog. A public endpoint,
`GET /api/mini-apps/v1/discover`, computes `trending` (installs in the last 7 days), `popular`
(installs in the last 30 days), `new` (first published in the last 14 days) and editorial `featured`
ids at the edge from Analytics Engine. The response is unsigned, cached for minutes, contains no raw
counts and no user identifiers, and includes only app ids and slugs.

Clients must intersect these ids with the signed catalog, ignore unknown ids, cache the response and
fall back to the catalog when it is unavailable or offline. The catalog remains the only source of
installable apps and package integrity. Personal recommendations stay on-device: a host can rank by
the categories and tags of installed apps without sending the install list anywhere.

**Consequences.** A ranking change never needs a catalog publish or a signing key, and a compromised
ranking cannot add an installable app. Hosts need a release to render the sections. With a small
catalog the endpoint reports `insufficient_data` until at least three apps have three native installs
in the window, so featured and new sections carry discovery until then. Section attribution uses an
optional fifth event field, `section`; four-field events from older hosts remain valid.
