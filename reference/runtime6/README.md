# Runtime 6 host reference

This directory contains starting-point skeletons of the
[Runtime 6 native input bridge](../../docs/native-input-bridge.md) for the two host apps:

| Host | File | Language |
| --- | --- | --- |
| Snapnote / MiniAppKit (iOS) | [`ios/Runtime6Bridge.swift`](ios/Runtime6Bridge.swift) | Swift 5.9+, UIKit, UniformTypeIdentifiers, AVFoundation, Speech |
| OpenMiniApp (Android) | [`android/Runtime6Bridge.kt`](android/Runtime6Bridge.kt) | Kotlin, AndroidX Activity, Storage Access Framework, MediaRecorder, SpeechRecognizer |

They are **reference code, not compiled in this repository**. They cover the six Runtime 6
permissions and leave the Runtime 2–5 operations in their own bridges; the host routes each call to
the bridge that owns its method. They hold the parts every host must get right, which are the same
on both platforms:

- gating by `declared ∩ approved` and by what the device can run;
- the tap list and the foreground rule;
- argument checks and limits for launch contexts, links, file picks and audio calls;
- the one-system-sheet rule (`busy`) and the `microphone` consent group;
- the link format (`?launch=<base64url>`) and launch context storage across reloads;
- `launch` events on a handoff while the app is open;
- `pause`, `resume`, `close` and uninstall;
- the result shapes.

Each call into the document picker, `MediaRecorder`, `AVAudioRecorder`, Speech and SpeechRecognizer
is a `TODO` that returns `unavailable`. Fill them in with the host notes in
[`docs/native-input-bridge.md`](../../docs/native-input-bridge.md#host-implementation-notes). The
contract, limits and manifest rules are authoritative in that file and in
[`contract/README.md`](../../contract/README.md).

## What the host must expose

A runtime 6 package declares permissions in `miniapp.json`. The host must:

1. Offer only `declared ∩ approved` operations that this device can run in
   `window.SnapnoteMiniApp.capabilities`. Leave out `audio.transcribe` on a device without an
   on-device speech recognizer.
2. Refuse every call whose permission is not in that set (`unsupported`).
3. Return the result objects from the contract, not thrown errors. A `denied` result carries its
   reason in `code`: `{ "status": "denied", "code": "user_action_required" }`.
4. Check every argument exactly. A JSON boolean is not a number, a number is not a string, and an
   explicit `null` is not an omitted argument. Invalid arguments resolve `error` /
   `invalid_argument`.
5. Pass `userActivated: true` only when the call came from a tap (or when
   `navigator.userActivation.isActive` is true). Taps are required for `launch.openApp`, `files.pick`
   and `audio.record`.
6. Require the app on screen for those three (`foreground_required`). `launch.getContext`,
   `share.appLink` and `audio.transcribe` work whenever the page runs.
7. Queue the LaunchContext from the opening link, share or handoff before the page loads, so
   `launch.getContext()` works at any time, including before `ready()`. Keep it across reloads;
   clear it on close and uninstall. Deliver a `launch` event only after `ready()`, for a handoff
   that arrives while the app is open, and update `getContext()` to match.
8. Add `microphone` as a third consent group beside `location` and `reminders`. Remember both
   answers per mini-app; after Don't Allow return `denied` / `permission_denied` with no sheet until
   the info screen turns it on. Turning it off stops an active recording (`cancelled`).
9. Show one system sheet at a time: document picker, recording screen, consent sheet, or any
   Runtime 2–5 sheet. A second call is `error` / `busy`.
10. On `pause`, stop an active recording and resolve it `cancelled`; an interrupted system UI
    resolves `cancelled` and frees its sheet. Closing the page or app ends everything. Uninstall
    removes shared copies, recordings and the microphone consent answer.
11. Route a link or share only to the intended app. Never let one mini-app read another's launch
    context. `launch.openApp` must not expose an installed-app list.

The operations:

| Permission | Methods | Media rules |
| --- | --- | --- |
| `launch.context` | `launch.getContext()`, `launch` event | only shared files need `files.pick` |
| `share.appLink` | `share.appLink({ path?, params? })` | no |
| `launch.openApp` | `launch.openApp({ id, path?, params? })` | no |
| `files.pick` | `files.pick({ types?, limit? })` | yes |
| `audio.record` | `audio.record({ maxDurationMs? })` | yes |
| `audio.transcribe` | `audio.transcribe({ file, language? })` | yes |

A LaunchContext is `{ source, path?, params?, shared? }` with `source` one of `open`, `link`,
`share`, `app` or `widget`. `shared` is `{ text?, url?, files? }` and only appears for `share`;
`files` only appears when the app also declares `files.pick`. Handles from shared files, picked
files and recordings use the existing media handle store (`media.release`, `files.open`,
`files.export`, `share.open`, and `media.read` / `text.recognize` / `audio.transcribe` for matching
types).

`files.pick` descriptor: `{ fileHandle, name, mimeType, sizeBytes, width?, height?, durationMs? }`.
`audio.record` value: `{ file, mimeType: "audio/mp4", sizeBytes, durationMs }`.
`audio.transcribe` value: `{ text, segments: [{ text, startMs, endMs }] }`.
`share.appLink` value: `{ url }`.

The JavaScript object is injected by the host, with the same `call` helper as the
[Runtime 5 wrapper](../runtime5/README.md#what-the-host-must-expose). Set `runtime: 6` and add these
groups inside the same `Object.freeze({ … })`:

```js
launch: {
  getContext: () => call('launch.getContext', {}, false),
  openApp: (args) => call('launch.openApp', args, true),
},
share: {
  // keep share.open (Runtime 2) and share.compose (Runtime 4)
  appLink: (args) => call('share.appLink', args, false),
},
files: {
  // keep files.export, files.open and files.print (Runtime 4)
  pick: (args) => call('files.pick', args, true),
},
audio: {
  record: (args) => call('audio.record', args, true),
  transcribe: (args) => call('audio.transcribe', args, false),
},
```

Add `launch` to the event names `native.on` accepts, only when `launch.context` is offered.

## Link format

A link is the app's canonical public page plus `?launch=<token>`:

```
https://sobabear.com/mini-apps/<slug>?launch=<token>
```

`<token>` is base64url (RFC 4648 §5, no `=` padding) of the UTF-8 JSON `{ "path"?, "params"? }`,
for example `{"params":{"filter":"today"},"path":"/note/42"}`. With neither path nor params the URL
is the canonical page with no query. A missing or malformed `launch` value adds no path or params.
The value is public and unsigned: never put secrets in it and never treat it as authorization.
Both hosts and the browser fallback decode the same token. Web-side routing or worker changes are
not needed: the token lives on the existing canonical page URL.

## iOS

1. Add `Runtime6Bridge.swift` to the MiniAppKit target, or merge it into the existing input bridge.
2. Create one bridge per mini-app session, on the main actor, with the context the host received
   before the page loaded:

```swift
let bridge = Runtime6Bridge(configuration: .init(
    appId: appId,
    appName: appName,
    canonicalURL: "https://sobabear.com/mini-apps/\(slug)",
    approvedCapabilities: approvedCapabilities, // the build's approved list
    declaredCapabilities: packagePermissions,  // permissions in the installed miniapp.json
    launchContext: launchContextForThisOpening, // ["source": "open"], link, share or app
    presenter: miniAppViewController
))
bridge.emit = { name, payload in sendEventToPage(name, payload) }
bridge.deviceSupports = { permission in
    permission != "audio.transcribe" || speechRecognizer.supportsOnDeviceRecognition
}
bridge.openAppHandler = { id, context in
    openInstalledMiniApp(id: id, launchContext: context, from: miniAppViewController)
}
let capabilities = bridge.capabilities()
```

3. In the message handler, route `launch.*`, `share.appLink`, `files.pick` and `audio.*` to this
   bridge and Runtime 2–5 methods to their bridges:

```swift
let result = await bridge.handle(method, arguments, userActivated: userActivated)
reply(result)
```

4. Lifecycle: `bridge.setActive(false)` on pause, `setActive(true)` on resume, `close()` when the
   page reloads or the app closes, and `Runtime6Bridge.removeAll(for:)` on uninstall. Resolve an
   active recording `cancelled` before `setActive(false)` returns to the page.
5. Handoffs: parse `launch` from incoming universal links for the app's canonical page; register
   the app as a share target (share extension) when it declares `launch.context` (and both
   `launch.context` and `files.pick` for files). Copy shared files into the media handle store as
   temporary copies, build `["source": "share", "shared": [...]]`, and open the chosen app. For a
   handoff while the page is open, after `ready()` call `bridge.deliverLaunch(context)`.
6. Info.plist: `NSMicrophoneUsageDescription` (mention mini-apps) and
   `NSSpeechRecognitionUsageDescription`. Keep the existing camera and location strings.
7. Consent: add the `microphone` group to the host consent sheet and the mini-app info screen;
   turning it off stops an active recording.

## Android

1. Add `Runtime6Bridge.kt` to the app module, or merge it into the existing input bridge.
2. Construct it in `Activity.onCreate`, before `STARTED`:

```kotlin
private lateinit var runtime6: Runtime6Bridge

override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    runtime6 = Runtime6Bridge(
        activity = this,
        appId = appId,
        appName = appName,
        canonicalUrl = "https://sobabear.com/mini-apps/$slug",
        approvedCapabilities = approvedCapabilities,
        declaredCapabilities = packagePermissions,
        launchContext = launchContextFromIntent(intent), // ["source": "open"], link, share or app
        deviceSupports = { permission -> deviceSupport.supports(permission) },
        openAppHandler = { id, context -> openInstalledMiniApp(id, context) },
        emit = { name, payload -> sendEventToPage(name, payload) },
    )
}
```

3. Route `launch.*`, `share.appLink`, `files.pick` and `audio.*` to `runtime6.handle(...)` and
   Runtime 2–5 methods to their bridges. Re-throw `CancellationException` as the skeleton does.
4. Lifecycle: `setActive(false)` in `onPause`, `setActive(true)` in `onResume`, `close()` when the
   page reloads or the activity finishes, `removeAll()` on uninstall. Resolve an active recording
   `cancelled` in `onPause`.
5. Intents: keep the app-link `ACTION_VIEW` handler and decode `launch` from the URI; add
   `ACTION_SEND` / `ACTION_SEND_MULTIPLE` filters for `text/plain` and the allowed file MIME types.
   After the person picks an eligible installed mini-app, copy `EXTRA_TEXT` and `EXTRA_STREAM` /
   `clipData` items into the media handle store as temporary copies and open that app. Handle cold
   starts (`launchContextFromIntent` before `getContext`) and `onNewIntent` (`deliverLaunch` after
   `ready()`).
6. Permissions and dependencies: declare `RECORD_AUDIO` and request it at runtime; do not declare
   storage permissions or a foreground recording service. Use `ACTION_OPEN_DOCUMENT` for files and
   an on-device `SpeechRecognizer` (`createOnDeviceSpeechRecognizer` API 31+, `EXTRA_AUDIO_SOURCE`
   API 33+). Check availability before offering `audio.transcribe`.
7. Consent: add the `microphone` group to the host consent dialog and the mini-app info screen.

Platform differences:

- **Share-in UI.** iOS uses a share extension; Android uses `ACTION_SEND` / `ACTION_SEND_MULTIPLE`
  and an in-host target chooser. Both list only installed mini-apps that declare `launch.context`
  (and `files.pick` for files) and deliver the payload only to the chosen app.
- **Recording container.** Both record AAC in MP4 (`.m4a`, `audio/mp4`): `AVAudioRecorder` on iOS,
  `MediaRecorder` with MPEG-4 on Android.
- **Transcription.** iOS uses `SFSpeechRecognizer` with `requiresOnDeviceRecognition = true` and
  asks for speech authorization on first use. Android uses the on-device `SpeechRecognizer` with an
  audio source on API 33+; older devices leave `audio.transcribe` out of `capabilities`.
- **File picker.** `UIDocumentPickerViewController(asCopy: true)` on iOS and `ACTION_OPEN_DOCUMENT`
  on Android. Neither asks for a storage permission. Both reject selections over `limit` with
  `limit_reached`.

## Limits to enforce on both platforms

| Item | Limit |
| --- | --- |
| Launch payload | `path` 1–128 characters, 1–8 segments of 1–32 from `A–Z a–z 0–9 _ - .` (not `.` or `..`); `params` at most 16 keys, key 1–32 from `A–Z a–z 0–9 _ -`, string values 0–256 without control characters, finite numbers or booleans; UTF-8 JSON of `{ path?, params? }` at most 1,024 bytes |
| `shared.text` | 1–4,000 after trimming; line breaks allowed, other control characters refused |
| `shared.url` | 1–2,048; `http://` or `https://` |
| `shared.files` | 1–5 handles, each ≤ 96 MiB; needs `launch.context` and `files.pick`; counts toward the media session limits |
| `files.pick` | `types` from `application/pdf`, `text/plain`, `text/csv`, `text/markdown`, `application/json`, `image/jpeg`, `image/png`, `image/webp`, `image/heic`, `audio/mp4`, `audio/mpeg`, `audio/wav`, no repeats (all when omitted); `limit` 1–5 (default 1); ≤ 96 MiB per file; 12 live handles and 192 MiB per session; `name` 1–128 |
| `audio.record` | `maxDurationMs` 1,000–600,000 (default 120,000); output `audio/mp4`; `durationMs` 1 to `maxDurationMs`; counts as one handle |
| `audio.transcribe` | audio handle only; `language` BCP-47 tag 2–35 characters; one transcription at a time per app |
| Calls waiting at once | Hosts accept at least 32 outstanding calls; a host may answer more with `busy` |

Result shapes:

```js
{ "status": "ok", "value": … }
{ "status": "cancelled" }
{ "status": "denied", "code": "user_action_required" | "foreground_required" | "permission_denied" }
{ "status": "unsupported" }
{ "status": "error", "code": "invalid_argument" | "busy" | "unavailable" | "limit_reached" | "wrong_media_type" | "unsupported_format" | "session_limit" | "file_too_large" }
```

## Device test matrix

Run every row on an iPhone with the Snapnote Dev build and on an Android phone with OpenMiniApp,
plus an Android device with no on-device speech recognizer. Each cell is the result the app must
see; "n/a" means the scenario has no meaning for that operation.

| Operation | Allow | Deny | Cancel | Pause / resume | No on-device recognizer |
| --- | --- | --- | --- | --- | --- |
| `launch.getContext` (link) | A link made by `share.appLink` opens the app with `{ source: "link", path, params }`, the same before and after `ready()` and after reload. | n/a | n/a | The context is still there after resume. | Works. |
| `launch.getContext` (share / app) | A share to the app gives `{ source: "share", shared }`; shared files appear only when `files.pick` is declared and open with `files.open` / `audio.transcribe`. A handoff from another app gives `{ source: "app", path?, params? }`. | n/a | n/a | Shared handles expire on reload; text and params stay. | Works. |
| `launch` event | With the app open and ready, another link or handoff emits `launch` with the new context, and `getContext()` returns it too. | n/a | n/a | Not emitted before `ready()`. | Works. |
| `share.appLink` | With no path or params returns the canonical page URL; with them returns the same URL plus `launch=<base64url>`; the URL opens the app with the same payload. | n/a | n/a | Needs no tap; builds links before and after resume. | Works. |
| `launch.openApp` | With a tap, an installed Runtime 6 app that declares `launch.context` opens and gets `{ source: "app", path?, params? }`; the caller pauses. | Without a tap: `denied` / `user_action_required`. A missing or ineligible target: `error` / `unavailable`. Own id or bad params: `error` / `invalid_argument`. | n/a | n/a | Works. |
| `files.pick` | With a tap, picks 1–`limit` files of the requested types and returns descriptors; each opens with `files.open`, exports with `files.export`, shares with `share.open`, releases with `media.release`; images read with `media.read`. | Without a tap: `denied` / `user_action_required`. Over `limit`: `error` / `limit_reached`. Wrong type: `unsupported_format`. File > 96 MiB: `file_too_large`. | Closing the picker: `cancelled`. | Leaving the app with the picker open: `cancelled`, next call not `busy`. | Works. |
| `audio.record` | With a tap: consent sheet first (once), then microphone prompt, then a visible recording screen with app name, elapsed time, Stop and Cancel. Stop: `ok` with `{ file, mimeType: "audio/mp4", sizeBytes, durationMs }`; `maxDurationMs` stops it by itself. The handle plays, exports and transcribes. | Don't Allow or refused prompt: `denied` / `permission_denied`, remembered; later calls show no sheet. Without a tap: `denied` / `user_action_required`. | Cancel: `cancelled`, no file kept. | Pause or interruption: `cancelled`, no background recording; resume starts nothing. | Works. |
| `audio.transcribe` | A recording or picked audio handle returns `{ text, segments }` on device; `language: "ko"` / `"en"` hints the recognizer. Silent audio gives empty `text` and `segments`. | A speech authorization refusal on iOS: `denied` / `permission_denied`. | n/a | Works whenever the page runs. | Left out of `capabilities`; a call is `unsupported`. |

### Lifecycle and failure checks

1. **Link round trip.** Call `share.appLink({ path: '/note/42', params: { filter: 'today' } })`, open
   the URL on a device with the app installed, and confirm the same path and params arrive (cold
   start, warm start and after reload). A malformed `launch` value adds no path or params.
2. **Share isolation.** Share a file to app A that declares `launch.context` and `files.pick`; app
   B (same device) sees none of it, and its own `getContext()` is unchanged. A file-only share is
   not offered to an app without `files.pick`; a text share is offered to both.
3. **Untrusted payload.** A link with a `javascript:` or `data:` URL in a param, or shared text
   containing a link, is delivered as plain string data; the host never opens or navigates to it.
4. **Media rules.** An app declaring `files.pick` or `audio.record` is `offline: "full"`, has no
   `network` origins and no widget; `audio.transcribe` is left out when the device has no
   on-device recognizer.
5. **Microphone consent.** After Don't Allow, `audio.record` is `denied` / `permission_denied`
   with no sheet, until the info screen turns `microphone` on. Turning it off while recording
   resolves `cancelled`. The consent sheet lists no network origins.
6. **One sheet at a time.** Start `files.pick` and call `scanner.scanCode` before closing: the
   second call is `error` / `busy`. A call while the microphone consent sheet is open is `busy`.
7. **Pause with a recording.** Start `audio.record`, then background the app: the call resolves
   `cancelled`, the temporary file is gone, and no recording continues in the background.
8. **Playback of a recording.** After `audio.record` returns `ok`, `files.open` or `share.open` with
   the returned `file` works, `media.release` frees it, and a later `audio.transcribe` with the
   released handle is `error` / `invalid_argument`.
9. **Wrong handle kinds.** `audio.transcribe` with an image or PDF handle is `error` /
   `wrong_media_type`; with another app's handle or a released handle, `error` /
   `invalid_argument`.
10. **Wrong JSON types.** `files.pick({ limit: "2" })`, `audio.record({ maxDurationMs: true })`,
    `audio.transcribe({ file: 7 })`, `share.appLink({ params: { a: null } })`, `params` nested
    object, `path: "/a//b"`, a 33-character key and a payload over 1,024 bytes are all `error` /
    `invalid_argument`, not defaults. `launch.openApp({ id: ownAppId })` is `invalid_argument`.
11. **Older apps and hosts.** Runtime 1–5 apps still load and behave as before on both hosts, and a
    runtime 6 app shows as needing an update on Snapnote below 8.16.0 and OpenMiniApp below 1.5.0.
12. **Uninstall.** Uninstalling a recording app removes its shared copies, recordings and
    microphone consent answer; reinstalling asks again.

## Related

- [Runtime 6 contract](../../docs/native-input-bridge.md)
- [Contract compatibility](../../contract/README.md#6-compatibility)
- [Runtime 5 host reference](../runtime5/README.md)
- [Native bridge todo](../../docs/native-bridge-todo.md)
- [Security and trust model](../../docs/security.md)
