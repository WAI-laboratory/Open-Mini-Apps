# Contributing

Thanks for building a mini-app. This page covers what we accept, how to prepare a pull request, and
what a reviewer checks. Every mini-app we publish ships inside host apps on the App Store and Google
Play, and we answer for it there, so the bar is "would we be comfortable shipping this ourselves".

Building with an AI agent? Start with [docs/building-with-ai.md](docs/building-with-ai.md) for prompts
and a review checklist.

## What makes a good mini-app

- **One clear job** that someone can finish in a minute: convert, calculate, count, look up, decode.
- **Works offline** unless the job needs fresh data. Most mini-apps declare no network access at all.
- **Better than a web search**: remembers your inputs, handles edge cases, or saves steps.
- **Not something hosts already do natively** (QR scanning, OCR, notes, to-dos, timers in Snapnote).

We do not accept: games of chance with real stakes, anything that collects personal data, ads or
payments of any kind, links that sell things, content for adults, content that targets real people,
tools that download media from other services, or anything that imitates another brand.

## Before you open a pull request

1. **App id.** Use `io.github.<your-github-username>.<name>` (lower case, hyphens allowed). The
   `com.sobabear.*` namespace is reserved for maintainer-built apps. The id and slug are permanent.
2. **Scope.** Only `apps/<slug>/` and your tests under `test/apps/<slug>.test.ts`. Leave the
   `status` as `"draft"`; a maintainer changes it when publishing.
3. **Rules the build enforces** (from the [contract](contract/README.md)):
   - plain ES modules in `src/`, kit imported as `./kit/kit.js` and `./kit/store.js`;
   - no inline `<script>` or `on…=` attributes, no `eval` or `new Function`, no iframes, no remote
     scripts, styles, fonts or images, relative paths only;
   - `network` empty unless a feature needs a server, then `offline: "partial"` and an https origin;
   - `ageRating: "4+"`. The build warns above 3 MiB for `games` and 1 MiB for other categories.
     The hard ZIP limit is 5 MiB for all categories. Use `permissions: []` and
     `runtime: 1` by default. Native media tools follow [the runtime 2 contract](docs/native-media-bridge.md);
     host UI operations follow [the runtime 3 contract](docs/native-host-ui-bridge.md).
4. **Readable source.** No minified or obfuscated code. Third-party code is fine only if it is small,
   vendored into `src/` with its license header, and under a license compatible with MIT.
5. **Text.** English is required (US spelling and US examples; defaults follow the device's
   measurement system and region through `host`). Korean is welcome; other languages are optional.
6. **Data.** Keep anything worth keeping in `openStore()` (IndexedDB) and list every key in `keys`.
   `privacy.summary` must say exactly what is stored and what, if anything, leaves the device.
7. **Run everything:**
   ```bash
   npm run miniapps -- build <slug>
   npx jest
   npm run test:browser
   npm run miniapps -- screenshots <slug>
   ```
   Look at the screenshots in light and dark mode before you push.
8. **Try it in a host.** Run `npm run miniapps -- dev` and open the app from
   Settings → Debug Miniapp in Snapnote (iPhone) or OpenMiniApp (Android). Developer mode runs your branch in the
   real runtime before anyone reviews it. Check that it calls `host.ready()`, works offline, and
   prints no errors in the terminal. After you open the pull request, a bot comments with its
   preview: anyone can run it by number from the same panel (**Pull Request** tab).
   [Test in a real host](docs/host-developer-mode.md)

## What the reviewer checks

- The pull request touches only the app's folder and its tests.
- The code does what the listing says and nothing else: no hidden network calls, no tracking, no
  fingerprinting, no attempts to escape the sandbox, no misleading UI (fake system dialogs, password or
  payment fields).
- Declared network origins are necessary, and the privacy summary matches what is sent.
- It works offline as declared, handles empty and invalid input, and is usable with VoiceOver and
  Dynamic Type sizes.
- Names, icons and text do not copy another product, and the content is suitable for a 4+ rating.

A maintainer may ask for changes, publish it, or decline it. Declined ideas are not a judgment on you;
usually they overlap with a host feature or another mini-app.

## After merge

Merging does not release anything. A maintainer builds the package, signs the catalog on their own
machine and deploys it (see [docs/publishing.md](docs/publishing.md)). Your app then appears in host
apps and on the website. To ship a fix later, open a pull request that bumps `version` (semver) and
updates `releaseNotes`; published versions never change.

If a published mini-app turns out to be harmful or broken, a maintainer can revoke it: hosts stop
launching that version as soon as they fetch the catalog.

## Reporting a problem with a mini-app

Open an issue with the "Report a mini-app" template, or use "Report a Problem" in the host app. For
security issues, do not open a public issue: see [SECURITY.md](SECURITY.md).

## Changes to the platform

Changes to `kit/`, `contract/`, `tools/` or `worker/` affect every app and every host. Open an issue
first to discuss them. Contract changes must stay backward compatible with hosts already in users'
hands, and must update the shared fixtures that host implementations test against.

## License

By contributing you agree that your contribution is licensed under the [MIT License](LICENSE).
