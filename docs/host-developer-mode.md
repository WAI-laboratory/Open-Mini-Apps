# Test in a real host before publishing (developer mode)

`preview` shows your app in a desktop browser. Developer mode runs it inside the real host apps,
Snapnote on iPhone and OpenMiniApp on Android, before anything is published. It has two sources:

| Source | For | How |
|---|---|---|
| **Local server** | the author, while writing | `npm run miniapps -- dev`, then enter its address. You don't need a commit or a push. Saving a file reloads the app on the phone, and `console` output appears in your terminal |
| **Pull request** | reviewers, testers, the author on another device | Enter the pull request number. CI builds every pull request and publishes it as a preview ([below](#run-a-pull-request-by-number)) |

```
your computer                                     phone / simulator / emulator
─────────────                                     ─────────────────────────────
apps/<slug>/src  ──►  npm run miniapps -- dev  ◄──  Settings → Debug Miniapp
                       (http://<you>:4310)          Run → real runtime, same CSP and bridge
                       ▲                                  │
                       └──── console.log / errors ◄───────┘
```

## Quick start

```bash
npm ci
npm run miniapps -- dev                 # every app in apps/; or: dev tip-split units
```

The command prints addresses such as:

```
  http://localhost:4310                      iOS Simulator; Android over USB after adb reverse
  http://10.0.2.2:4310                       Android Emulator
  http://your-mac.local:4310                 iPhone on the same Wi-Fi
  http://192.168.0.23:4310                   iPhone on the same Wi-Fi
```

Then, in the host:

| Host | Open developer mode | Address to use |
|---|---|---|
| **Snapnote** (iOS) | Settings → **Debug Miniapp** (the same panel is also a built-in item in Explore) | Simulator: `localhost:4310`. iPhone: the `.local` name or the IP, on the same Wi-Fi. Allow **Local Network** when iOS asks |
| **OpenMiniApp** (Android) | Explore → ⚙︎ Settings → **Debug Miniapp** | Emulator: `10.0.2.2:4310`. Phone over USB: run `adb reverse tcp:4310 tcp:4310`, then `localhost:4310` |

Enter the address, tap **Connect**, then **Run** next to your app. You can leave out `http://` and the
port: `192.168.0.23` means `http://192.168.0.23:4310`.

Developer mode is in host builds released after this feature was added. Older store builds don't
have the Settings entry. Until a release includes it, build Snapnote's `SnapnoteDev` scheme or
OpenMiniApp's debug variant from source.

## What you get

- **The real runtime.** The host installs the package exactly as `build` makes it and runs the same
  checks as a store install: size, SHA-256, zip safety, `miniapp.json` against the listing, runtime
  and capabilities. The page runs under the runtime CSP with the same `window.SnapnoteMiniApp`
  bridge. If it works here, it will work after publishing.
- **Reload on save.** While an app is open, the host long-polls the server. When a file under
  `apps/<slug>/` or `kit/` changes, the host installs the new build and reloads it. Saved data is
  kept. Turn this off in the panel with **Reload on Save**.
- **Console in your terminal.** `console.log/info/warn/error/debug`, uncaught exceptions and
  unhandled promise rejections print where `dev` runs, tagged with the host and app id. Turn this
  off with **Send Console to Terminal**.
- **Web inspectors.** Developer installs are inspectable in every build of the host app:
  - Safari → Develop → *your iPhone* → the app's page. On the iPhone, turn on Settings → Apps →
    Safari → Advanced → Web Inspector.
  - Chrome → `chrome://inspect`.
- **Build problems on the phone.** An app that can't be packaged doesn't install. The panel lists it
  under *Cannot Be Packaged* with the same messages `npm run miniapps -- build` prints, for example
  an inline `<script>`, a remote font or a missing file. If you break the build while the app is
  open, the problems appear in place of the app, and the app comes back when you fix them.
- **Notes on store visibility.** The panel flags a listing that the store would hide on this host,
  for example when its `hosts` leaves the host out, it needs a newer host version, or it needs a
  runtime the build lacks. Developer mode still runs it when it can, so you can test it.
- **Drafts included.** Every folder in `apps/` is served, whatever its `status`.

### Isolation

Developer installs never mix with installs from the store:

| | Store install | Developer install |
|---|---|---|
| Files | the host's mini-app folder | a separate folder (`MiniAppsDeveloper/`, `miniapps-developer/`) |
| Origin | `snapnote-miniapp://<id>/` · `https://<id>.miniapp.invalid` | `snapnote-miniapp-dev://<id>/` · `https://dev.<id>.miniapp.invalid` |
| Saved data (IndexedDB, localStorage) | the app's own store | a separate store, so testing never touches real data |

From the panel you can clear one app's developer data or delete every developer install.
**Turn Off Developer Mode** deletes the installs and their data; the **Debug Miniapp** entry stays
in Settings, and opening it again turns developer mode back on.

## Troubleshooting

| Symptom | Fix |
|---|---|
| *Can't reach the dev server* on an iPhone | Use the same Wi-Fi as the computer, not a guest network. Allow Local Network for the host app in iOS Settings → Privacy & Security → Local Network. Make sure the macOS firewall allows incoming connections for `node`. |
| *Can't reach the dev server* on Android | Emulator: use `10.0.2.2`. Phone: run `adb reverse tcp:4310 tcp:4310` again after reconnecting the cable, then use `localhost:4310`. |
| *Plain http works only for…* | Hosts allow plain http only to local addresses: `localhost`, `10.0.2.2` and, on iOS, LAN IPs and `.local` names. Anything else must be https. |
| *miniapp.json does not match the listing* | You edited `miniapp.json` while the app was open. Tap **Reconnect**, then **Run** again. |
| The app shows *couldn't open* after 8 seconds | It never called `host.ready()`. Look for an exception in the terminal. |
| Port 4310 is taken | `npm run miniapps -- dev --port 4400` and use that port in the address. |
| Serve only to this computer | `npm run miniapps -- dev --local` binds to 127.0.0.1. This works with the simulator, the emulator through `10.0.2.2`, and `adb reverse`. |

The server is read-only. It serves the files a package would contain plus the status page at `/`. It
prints console lines that hosts send it. It never writes to your checkout. By default it listens on
every network interface so your phone can reach it. Use `--local` on networks you don't trust.

## Run a pull request by number

Every pull request gets a preview a few minutes after it is opened or updated:

1. **PR preview build** runs on the pull request, with no secrets, and writes the same files as
   `npm run miniapps -- dev --out preview --packages-only`, but only for the app folders the pull
   request added or changed (`tools/pr-preview-apps.js`). A pull request that changes no app gets an
   empty preview. For a first-time contributor from a fork, a maintainer approves the run first,
   like every other check.
2. **PR preview publish** runs from `main` with write access. It never runs the pull request's code.
   `tools/pr-preview-check.js` checks the artifact as data: the pull request must be open at that
   exact commit, the artifact may contain only `catalog.json` and `package.zip` files, and every size
   and SHA-256 must match. The check then publishes the files to GitHub Pages at
   `https://wai-laboratory.github.io/Open-Mini-Apps/pr/<number>/` and comments on the pull request
   with instructions. No HTML or SVG is published.
3. In the host: **Settings → Debug Miniapp → Pull Request**, enter the number, and tap **Run**.
   **Reload** fetches the newest build after you push again. GitHub Pages takes a minute or two to
   update.
4. After the pull request closes, **PR preview cleanup** deletes its preview within an hour. It runs
   from `main` every hour, and maintainers can run it from the Actions tab.

A preview is a static copy (`"live": false`), so the host doesn't reload on save and the console
stays on the device. Use Web Inspector or `chrome://inspect` instead. The published catalog adds
`pullRequest` (`number`, `headSha`, `url`, `title`, `author`, `changedApps`), and the panel shows it.
`changedApps` names the app folders the pull request added or changed; hosts list only those apps
(and their build problems). A preview built before this field existed lists every app.

## Sharing a build without a server: static export

```bash
npm run miniapps -- dev tip-split --out ./dev-preview
```

This writes `dev-preview/dev/v1/catalog.json` and each app's package and files. Put that folder behind
any https static host, such as a pull request preview deployment, GitHub Pages or an internal bucket.
Anyone with developer mode on can enter `https://<that host>/` and run the build. A static copy has
`"live": false`, so hosts don't poll it for changes.

---

## Protocol (for host implementers)

Pull request previews are the same document at
`https://wai-laboratory.github.io/Open-Mini-Apps/pr/<number>/dev/v1/catalog.json`, with `live: false`,
no `webUrl` or icon URLs, and an extra `pullRequest` object. GitHub Pages caches responses for up to
10 minutes, so hosts add a throwaway query such as `?t=<time>` when they fetch `catalog.json`.

The dev catalog is a second document beside the signed catalog. It is **unsigned**, so a host accepts
it only in a developer mode that the user turned on, and it keeps everything it installs from the
dev catalog apart from store installs (folder, origin, storage), as described above.

Base: `<address>/dev/v1/`. Format `open-mini-apps-dev`, version 1. A host refuses a higher
`formatVersion`.

### `GET catalog.json`

```jsonc
{
  "format": "open-mini-apps-dev",
  "formatVersion": 1,
  "live": true,                       // false for a static export: no changes endpoint
  "revision": "a852a7b63976a0bc",     // changes whenever any served file changes
  "server": { "name": "your-mac", "repository": "Open-Mini-Apps" },
  "catalog": { /* a catalog payload, contract §3: schemaVersion, sequence 1, categories, apps, ... */ },
  "problems": [ { "slug": "zz", "id": "io.github.you.zz", "messages": ["index.html: inline <script> ..."] } ],
  "states":   [ { "slug": "tally", "id": "com.sobabear.tally", "ok": true, "sha256": "...", "warnings": [] } ]
}
```

`catalog` has the shape of the signed payload, so hosts reuse their parsers and installers.
Differences from the published catalog:

- every listing has `status: "published"` (drafts included), `releaseNotes.en` names the build time,
  and `screenshots` is empty;
- `package.url` is relative to `catalog.json`: `apps/<slug>/package.zip?sha256=<hash>`. The server
  answers **409** when the sources changed after the catalog was read. The host then fetches
  `catalog.json` again and retries once;
- `webUrl` (`apps/<slug>/web/<entry>`) serves the package's files with the runtime CSP, for browsers.

An app that fails to build appears only in `problems`, never in `catalog.apps`.

### `GET changes?since=<revision>`

This is a long poll. If the current revision is different from `since`, the server answers right
away. Otherwise it answers when a file changes, or after 20 seconds with the unchanged revision.
Response: `{ "revision": "…" }`. Hosts poll only while a developer install is open and `live` is
true. They stop after repeated failures.

### `POST log`

Body: one entry or an array of up to 100 entries, 64 KiB at most.
`{ "appId", "level": "log|info|warn|error|debug", "message", "source"?, "line"?, "host"? }`.
Answer: 204. Hosts batch lines in order and drop them when the server is unreachable.

### Host checklist

- [ ] Listed in Settings as **Debug Miniapp**, so it is discoverable without a hidden gesture.
      Developer mode starts off; opening the entry turns it on.
- [ ] Accept plain http only to local addresses. Allow https anywhere.
- [ ] Install through the store's installer with the dev listing: same size, hash, zip, manifest and
      runtime checks.
- [ ] Use a separate install folder, a separate origin (for example a `-dev` scheme or a `dev.`
      host) and separate website data. Provide a way to clear them.
- [ ] Inject the same bridge for the app's runtime. Leave `appId` and `appVersion` unchanged.
- [ ] Forward console output and uncaught errors to `POST log`. Make the web view inspectable.
- [ ] Reload on `changes`. Show `problems` for the open app instead of a blank page.
- [ ] On a pull request preview, list only `pullRequest.changedApps` and their problems; fall back
      to every app when the field is absent.
- [ ] Never show developer installs in the store, the home grid or widgets.
