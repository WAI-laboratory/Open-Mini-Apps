# Native input bridge

Runtime 6 lets an installed mini-app receive what the person shares or opens with it, import
existing files, record audio and transcribe that audio on the device. It can read its launch
context (a link's path and parameters, a share from another app, or a handoff from another
mini-app), make a universal link that opens the app with that context, open another mini-app with
parameters, pick existing documents, photos and audio files, record audio behind a visible
recording screen, and get an on-device transcript of an audio handle. It includes the
[Runtime 5 device operations](native-device-bridge.md), the
[Runtime 4 data operations](native-data-bridge.md), the
[Runtime 3 host UI operations](native-host-ui-bridge.md) and the
[Runtime 2 media operations](native-media-bridge.md).

Three Runtime 6 operations — `files.pick`, `audio.record` and `audio.transcribe` — take on the
[media rules](#media-rules), because they put the person's files and voice in front of the app. A
shared file received through the launch context also needs `files.pick`, so it follows the same
rules. The rest — the launch context for links, shared text and URLs and app handoffs, app links
and opening another mini-app — read no personal data and keep network access, partial offline
support and widgets.

| Environment | Availability |
| --- | --- |
| [OpenMiniApp for Android](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) | Version 1.5.0 is the first build that implements Runtime 6. |
| Snapnote for iOS | Snapnote 8.16.0 is the first build that implements Runtime 6, behind its approved-capability list (`MiniAppApprovedCapabilities`). An older build shows a Runtime 6 app as needing an update. |
| Browser or Snapnote Explore widget | The bridge requires an installed package on the full app screen. A widget page gets Runtime 1 context. |

The host versions above are the first builds that implement this contract. A runtime 6 app shows as
needing an update on hosts older than these builds.

## Manifest

```json
{
  "executionMode": "packaged-web",
  "entry": "index.html",
  "runtime": 6,
  "offline": "full",
  "network": [],
  "hosts": ["openminiapp-android", "snapnote-ios"],
  "minimumHostVersion": "8.16.0",
  "hostVersions": { "openminiapp-android": "1.5.0" },
  "permissions": [
    "launch.context",
    "share.appLink",
    "launch.openApp",
    "files.pick",
    "audio.record",
    "audio.transcribe"
  ]
}
```

- `hosts` must name the hosts explicitly. `minimumHostVersion` must be `8.16.0` or later, the first
  Snapnote build that implements Runtime 6. When the app lists `openminiapp-android`,
  `hostVersions["openminiapp-android"]` must be `1.5.0` or later. Hosts that do not implement
  Runtime 6 show the app as needing an update.
- `permissions` lists the operations the package uses, from this page and the
  [device](native-device-bridge.md#operations), [data](native-data-bridge.md#operations),
  [host UI](native-host-ui-bridge.md#operations) and [media](native-media-bridge.md#operations)
  operations, without repeats. The signed listing and the installed manifest must agree.
- The six Runtime 6 permissions are `launch.context`, `share.appLink`, `launch.openApp`,
  `files.pick`, `audio.record` and `audio.transcribe`. `launch.context` covers `launch.getContext`
  and the `launch` event as well; `share.appLink` covers the link builder; `files.pick` covers the
  document picker and shared files in the launch context.
- `"permissions": []` is valid: the app gets the events and nothing else.

### Media rules

An app that declares a media operation (`media.pick`, `camera.capture`, `media.read` and the other
Runtime 2 and 4 media operations), `scanner.scanDocument`, `text.recognize`, `files.pick`,
`audio.record` or `audio.transcribe` must be `offline: "full"`, declare no `network` origins, and
omit `widget`. Whatever such an app sees can leave the device only through a share, export or save
that the person confirms in a system sheet.

A shared file in the launch context is delivered only when the app declares both `launch.context`
and `files.pick`; because `files.pick` carries the media rules, an app that accepts shared files is
offline too. An app that declares only `launch.context` still receives shared text and URLs, but a
file-only share is not offered to it.

Without any of those operations, `offline`, `network` and `widget` follow the usual rules: a
`partial` app with a declared origin and a widget are fine.

## Calling the API

Use `window.SnapnoteMiniApp` directly. `capabilities` is a frozen array of the declared operations
that the current host build and this device offer. Check the permission name before showing a
control. Every call returns a Promise and never throws; on unsupported hosts it resolves with
`{ status: "unsupported" }`. In the browser, `window.SnapnoteMiniApp` is undefined, so use the
fallbacks below.

```js
const native = window.SnapnoteMiniApp;
const can = (permission) => native?.capabilities?.includes(permission) ?? false;

// Read the context as soon as the app starts: no tap needed.
if (can('launch.context')) {
  const context = await native.launch.getContext();
  if (context.status === 'ok') {
    const { source, path, params, shared } = context.value;
    if (source === 'share' && shared?.text) showSharedText(shared.text);
    if (source === 'share' && shared?.files) showSharedFiles(shared.files);
    if (source === 'link' && path) openRoute(path, params ?? {});
  }
  native.on('launch', (context) => openRoute(context.path ?? '/', context.params ?? {}));
}

// Hand off to a link with parameters.
const link = await native.share.appLink({ path: '/note/42', params: { filter: 'today' } });
// link.value.url is https://sobabear.com/mini-apps/<slug>?launch=<base64url>

// Record from a tap, then transcribe the handle on device.
recordButton.addEventListener('click', async () => {
  const recorded = await native.audio.record({ maxDurationMs: 120000 });
  if (recorded.status !== 'ok') return;
  const transcript = await native.audio.transcribe({ file: recorded.value.file, language: 'en' });
  if (transcript.status === 'ok') showTranscript(transcript.value.text, transcript.value.segments);
});
```

## Operations

Here `native` is `window.SnapnoteMiniApp`. Each call takes one argument object, except calls marked
"none". Text limits count UTF-16 code units. Control characters (U+0000–U+001F and U+007F) are
refused unless a rule allows line breaks. The host converts nothing: a boolean is not a number, a
number is not a string, a string is not a boolean, and `null` is not an omitted argument.

### Launch context

| Permission | Call | Value on success |
| --- | --- | --- |
| `launch.context` | `native.launch.getContext()` (none) | a LaunchContext (below) |
| `launch.context` | `native.on('launch', listener)` | the Runtime 3 event call; see [Events](#events) |

A LaunchContext is one of:

```json
{ "source": "open" }
{ "source": "link", "path": "/note/42", "params": { "filter": "today" } }
{ "source": "app", "params": { "step": 3 } }
{ "source": "widget" }
{ "source": "share", "shared": { "text": "Try this", "url": "https://example.com" } }
{ "source": "share", "shared": { "files": ["<fileHandle>"] } }
```

- `source` is `"open"` for a normal launch, `"link"` when the app was opened from its universal
  link, `"app"` when another mini-app opened it with `launch.openApp`, `"widget"` when the person
  opened the app from its widget, and `"share"` when the person shared something to the app from
  another app's share sheet or the system share sheet.
- `path` is absent or a string of 1–128 characters that starts with `/`, has 1–8 segments separated
  by `/`, and each segment is 1–32 characters from `A–Z a–z 0–9 _ - .`, never `.` or `..`. The app
  interprets the path; the host never maps it to a file or a web route.
- `params` is absent or a flat object with at most 16 keys. A key is 1–32 characters from
  `A–Z a–z 0–9 _ -`. A value is a string of 0–256 characters without control characters, a finite
  number, or a boolean. Nested objects, arrays and `null` are refused. The UTF-8 JSON of the
  payload `{ "path"?, "params"? }` is at most 1,024 bytes.
- `shared` is present only for `source: "share"` and has at least one of:
  - `text`: 1–4,000 characters after trimming; line breaks are allowed, other control characters
    are not;
  - `url`: 1–2,048 characters, an `http://` or `https://` URL;
  - `files`: up to five file handles, present only when the app declares `files.pick`. Each handle
    is a temporary copy of a shared file, is in one of the `files.pick` types, counts toward the
    media session limits (12 live handles, 192 MiB), and is released with `media.release`. A file
    the host cannot hand over (too large, too many, or over the session limit) is left out; a share
    with only such files is not offered to the app.
- The host records the context before the page loads. `getContext()` may be called at any time,
  including before `ready()`, and repeated calls return the same value while the page stays open. A
  handoff that arrives while the app is already open emits a `launch` event and replaces the
  current context. The context (source, path, params and shared text and URL) survives a page
  reload; shared file handles follow the media session and expire on reload. Closing the app or
  uninstalling it clears the context.
- Shared text, URLs, files and link parameters are data from outside the app. Treat them as
  untrusted: show them and let the person decide before opening a link, fetching a URL or acting on
  them. The host never opens a shared URL or acts on the payload for you.
- A widget tap opens the app with `{ "source": "widget" }`; widgets still receive no touch of
  their own.
- The host routes a launch only to the intended mini-app: a universal link belongs to one app's
  canonical page, and a share is delivered only to the mini-app the person chose in the share UI.
  Another app's launch payload is never visible to the running app.

#### Link format

A link is the app's canonical page (`https://sobabear.com/mini-apps/<slug>`) with one query
parameter, `launch`. Its value is the base64url encoding (RFC 4648 §5, no `=` padding) of the UTF-8
JSON payload `{ "path"?, "params"? }`. A link with neither a path nor params is the canonical page
without a query. The host and the website's browser fallback decode the same parameter: a missing or
invalid value adds no path or params, and the app opens with `source: "link"` on a host and
`source: "open"` in a browser. The parameter is visible in the URL and is neither signed nor
encrypted: never put secrets in it, and never use it to authorize anything.

### App links and handoff

| Permission | Call | Value on success |
| --- | --- | --- |
| `share.appLink` | `native.share.appLink({ path?, params? })`: `path` and `params` follow the LaunchContext rules; both are optional | `{ url }`, the canonical page URL with the `launch` parameter when a path or params were given |
| `launch.openApp` | `native.launch.openApp({ id, path?, params? })`: `id` is a mini-app id; `path` and `params` follow the LaunchContext rules | `{}` once the target app opens |

- `share.appLink` only builds a link: it shows no sheet, reads no data, and needs no tap or
  foreground. The person still chooses how to share the link. A link without a path or params is the
  app's canonical page.
- `launch.openApp` opens another installed mini-app with the same handoff. `id` must be a valid
  mini-app id and not the calling app's own id (`invalid_argument` otherwise). The target must be
  installed on this device, offered to this host, implement Runtime 6 and declare `launch.context`;
  otherwise the call resolves `error` with `unavailable`. The host offers no list, search or query
  of installed apps. The call needs a tap and the app on screen; opening the target pauses the
  caller. The target receives `{ "source": "app", "path"?, "params"? }`.
- The target applies its own permissions and consent to anything it then does. A handoff never
  grants the target an operation, and the caller has no access to the target's data.
- Both calls check every argument before doing anything. An invalid `id`, `path`, `params` or a
  payload over 1,024 bytes resolves `error` with `invalid_argument`.

### Files

| Permission | Call | Value on success |
| --- | --- | --- |
| `files.pick` | `native.files.pick({ types?, limit? })`: `types` is a list of MIME types from the table below without repeats (all of them when omitted); `limit` is an integer from 1 to 5 and defaults to 1. Opens the system document picker. | `{ files: [descriptor] }`: file descriptors for the chosen files, or `cancelled` |
| `files.pick` | `native.media.release({ file })` (Runtime 2 built-in) | `{}` after the temporary copy is deleted |

Allowed `types` and the descriptor each returns:

| MIME type | Common extensions | Extra descriptor fields |
| --- | --- | --- |
| `application/pdf` | `.pdf` | none |
| `text/plain` | `.txt` | none |
| `text/csv` | `.csv` | none |
| `text/markdown` | `.md` | none |
| `application/json` | `.json` | none |
| `image/jpeg` | `.jpg`, `.jpeg` | `width`, `height` |
| `image/png` | `.png` | `width`, `height` |
| `image/webp` | `.webp` | `width`, `height` |
| `image/heic` | `.heic` | `width`, `height` |
| `audio/mp4` | `.m4a` | `durationMs` |
| `audio/mpeg` | `.mp3` | `durationMs` |
| `audio/wav` | `.wav` | `durationMs` |

A descriptor is `{ fileHandle, name, mimeType, sizeBytes }` plus the extra fields above when the
host can read them. `name` is the display name, 1–128 characters without path separators;
`sizeBytes` is an integer of at most 96 MiB; `fileHandle` is the opaque handle used by later calls.

- `files.pick` needs a tap and the app on screen, and opens the system document picker. The app sees
  only the copies the person selected; it cannot list folders, search the file system or read the
  original files. No storage permission is requested. The originals are never changed.
- `limit` caps how many files a call may return. If a platform picker lets the person select more
  than `limit`, the call resolves `error` with `limit_reached` and creates no handles.
- Every chosen file counts toward the media session limits (12 live handles and 192 MiB across the
  session, 96 MiB per file). A file over 96 MiB resolves `error` with `file_too_large`; adding files
  past a session limit resolves `error` with `session_limit`; a selected file whose type is not in
  `types` resolves `error` with `unsupported_format`. On an error no handle is kept and the
  temporary copies are deleted.
- Handles belong to the app and the page session, expire on reload or close, and are freed with
  `media.release`. They work where a `file` handle is accepted with a matching MIME type:
  `files.open`, `files.export`, `files.print` (PDF and images) and `share.open`. Image handles also
  work with `media.preview`, `media.read` and `text.recognize`; audio handles work with
  `audio.transcribe`. A wrong kind of handle resolves `error` with `wrong_media_type` where the
  operation requires a kind.

### Audio

| Permission | Call | Value on success |
| --- | --- | --- |
| `audio.record` | `native.audio.record({ maxDurationMs? })`: `maxDurationMs` is an integer from 1,000 to 600,000 and defaults to 120,000. Opens a visible recording screen and records AAC in an MP4 (`.m4a`) file. | `{ file, mimeType, sizeBytes, durationMs }`: `file` is an audio handle, `mimeType` is `"audio/mp4"`, and `durationMs` is the recording length in milliseconds; or `cancelled` |
| `audio.transcribe` | `native.audio.transcribe({ file, language? })`: `file` is an audio handle from `audio.record` or `files.pick`; `language` is an optional BCP-47 tag such as `"en"` or `"ko-KR"`, 2–35 characters matching `^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$`. Runs on the device. | `{ text, segments }`: the recognized text (possibly empty) and a list of `{ text, startMs, endMs }` segments in order |

- `audio.record` needs a tap and the app on screen. The host shows its own consent sheet for the
  microphone group before the first system microphone prompt (see [Consent](#consent)), then opens a
  visible recording screen titled with the mini-app's name, showing the elapsed time and Stop and
  Cancel controls. Recording runs only while that screen is open and the app is in front; there is
  no silent, background or locked-screen recording. A recording that reaches `maxDurationMs` stops
  by itself and resolves `ok`.
- A recording that is stopped before any audio is captured resolves `error` with `unavailable`.
  Cancel, leaving the app (pause), an incoming call or another app taking the microphone resolves
  `cancelled` and deletes the temporary file.
- The result counts as a generated media handle: it is at most 96 MiB and counts toward the session
  limits (12 live handles, 192 MiB), is released with `media.release`, and works with
  `files.open`, `files.export`, `share.open` and `audio.transcribe`. It carries no recording
  metadata beyond what the container needs.
- `audio.transcribe` takes only an audio handle. A handle of another media type resolves `error`
  with `wrong_media_type`; an unknown, released or foreign handle resolves `error` with
  `invalid_argument`. It runs on the device, keeps the media rules (offline, no network, no
  widget), and needs no tap or foreground. Only one transcription runs per app at a time; another
  call while one runs resolves `error` with `busy`. A device without an on-device recognizer leaves
  `audio.transcribe` out of `capabilities` and a call resolves `unsupported`. On iOS the first use
  asks for speech recognition authorization; a refused prompt resolves `denied` with
  `permission_denied`.
- `segments` is ordered and its times are whole milliseconds with
  `0 <= startMs <= endMs <= durationMs`. It may be empty when the recognizer returns only text, and
  `text` is empty when no speech is found. A recognizer failure resolves `error` with `unavailable`.

## Events

`native.on(name, listener)` is the Runtime 3 call. Runtime 6 adds one name. It reaches an app only
when `launch.context` is declared and offered.

| Event | Payload | Needs |
| --- | --- | --- |
| `launch` | A LaunchContext, for a handoff that arrives while the app is already open | `launch.context` |

- The host delivers a `launch` event after the page has called `ready()`. `getContext()` then
  returns the new context too.
- The first launch (the one that opened the app) is read with `getContext()`, not delivered as a
  `launch` event.

## Taps and the foreground

Operations that open system UI, use the microphone or switch apps need a user action
(`navigator.userActivation.isActive`); without one they resolve `denied` with
`user_action_required`:

| Needs a tap | Needs no tap |
| --- | --- |
| `launch.openApp`, `files.pick`, `audio.record` | `launch.getContext`, `share.appLink`, `audio.transcribe` |

`launch.openApp`, `files.pick` and `audio.record` also need the app on screen with nothing
presented over it (`foreground_required` otherwise). `launch.getContext`, `share.appLink` and
`audio.transcribe` work whenever the page runs.

## Lifetime

- The launch context survives `pause` and `resume` and a page reload, except that shared file
  handles follow the media session and expire on reload. Closing the mini-app or uninstalling it
  clears the context, its shared copies and any recorded files.
- `pause` stops an active recording, which resolves `cancelled`. An open document picker or
  recording screen that is interrupted by leaving the app resolves `cancelled` and frees the system
  sheet, so the next call is not `busy`. Nothing started by Runtime 6 runs in the background.
- Uninstalling the mini-app removes its shared copies, recordings and microphone consent answer.
- Only one system sheet shows at a time: the document picker, the recording screen, the Runtime 5
  scanner, document camera or contact picker, a Runtime 4 sheet, or a consent sheet. A second call
  while one is open resolves `error` with `busy`.

## Consent

- **Launch context.** The person's own share, link tap or app-open tap is the consent: the app gets
  only the shared item or link payload the person sent to it, and no access to other apps' shares.
  There is no extra sheet.
- **Files.** The system document picker is the consent: the app gets only copies of the files the
  person selected. There is no extra sheet and no storage permission.
- **Microphone.** Runtime 6 adds a third group to the host's consent sheet, `microphone`, beside
  `location` and `reminders`. Before the first system microphone prompt for a mini-app, the host
  shows its own sheet naming the mini-app and saying it will record audio. Allow and Don't Allow
  are remembered per mini-app. After Don't Allow, every `audio.record` resolves `denied` with
  `permission_denied` and shows no sheet until the person turns the microphone group on in the
  mini-app's info screen. Turning the group off stops an active recording (which resolves
  `cancelled`) and denies later calls. A refused system prompt resolves the same way. The consent
  sheet for a recording app never lists network origins, because the media rules keep it offline.
- **Handoff and links.** `share.appLink` and `launch.openApp` show no consent sheet. Opening another
  mini-app starts that app with its own permissions and consent; the handoff itself grants nothing.
- **Transcription.** `audio.transcribe` shows no host sheet; it uses a handle the person already
  recorded or picked. iOS may show the system speech recognition authorization prompt on first use.
- Launch payloads, shared text and shared files are untrusted external data. The host never opens a
  shared link or acts on the payload.

## Results and limits

Results use the same statuses as the [device bridge](native-device-bridge.md#results-and-limits):

| Status | Meaning |
| --- | --- |
| `ok` | The operation produced the value described above. |
| `cancelled` | The person closed the picker, cancelled the recording screen, or the recording was stopped by a pause or interruption. |
| `denied` | With a `code`: `user_action_required`, `foreground_required` or `permission_denied`. |
| `unsupported` | The package, host build or device lacks the operation. It is not in `capabilities`. |
| `error` | With a `code`: `invalid_argument`, `busy`, `unavailable`, `limit_reached`, `wrong_media_type`, `unsupported_format`, `session_limit`, `file_too_large`. |

`unsupported_format` is new in Runtime 6 (a picked file is not one of the requested types);
`limit_reached` also covers a `files.pick` selection larger than `limit`. `file_too_large` and
`session_limit` come from the media session limits, as in the media bridge.

| Item | Limit |
| --- | --- |
| Launch payload | `path` 1–128 characters, 1–8 segments of 1–32 from `A–Z a–z 0–9 _ - .` (not `.` or `..`); `params` at most 16 keys, key 1–32 from `A–Z a–z 0–9 _ -`, string values 0–256 without control characters, finite numbers or booleans; UTF-8 JSON of `{ path?, params? }` at most 1,024 bytes |
| `shared.text` | 1–4,000 after trimming; line breaks allowed, other control characters refused |
| `shared.url` | 1–2,048; `http://` or `https://` |
| `shared.files` | 1–5 file handles, each ≤ 96 MiB; needs `launch.context` and `files.pick` |
| `files.pick` | `types` from the table, no repeats; `limit` 1–5 (default 1); ≤ 96 MiB per file; 12 live handles and 192 MiB per session; `name` 1–128 |
| `audio.record` | `maxDurationMs` 1,000–600,000 (default 120,000); output `audio/mp4`; `durationMs` 1 to `maxDurationMs`; counts as one handle |
| `audio.transcribe` | audio handle only; `language` BCP-47 tag 2–35 characters; one call at a time per app |
| Calls waiting at once | Hosts accept at least 32 outstanding calls; a host may answer more with `error` / `busy` |

## Browser fallback

| Operation | Web fallback |
| --- | --- |
| `launch.getContext` | Read `launch` from the page URL: decode base64url JSON to `{ path?, params? }` and use `{ source: "link", ... }`; without a valid value use `{ source: "open" }`. OS share-in and another app's handoff have no browser equivalent: let the person paste text or choose files |
| `share.appLink` | Build the same URL from the app's canonical public page and the `launch` parameter; use `navigator.share` or copy it |
| `launch.openApp` | No portable equivalent. If you know the target app's public page, link to it; otherwise omit the control |
| `files.pick` | `<input type="file" accept="…" multiple>` and read the chosen `File` objects directly; there are no handles |
| `audio.record` | `MediaRecorder` with `getUserMedia({ audio: true })` inside a visible recording view with Stop and Cancel; the browser picks the container (commonly WebM/Opus), not MP4 |
| `audio.transcribe` | No portable equivalent for a recorded file. Live browser speech recognition is not on-device across browsers; let the person type or edit the transcript |

## Host implementation notes

iOS:

- **Launch context.** Parse `launch` from the incoming universal link (`launch` base64url, UTF-8
  JSON, shape and limits as above). Keep the context in MiniAppKit keyed by the app id, available to
  `getContext()` as soon as the bridge is created, and keep it across page reloads until the app
  closes. A new link or handoff for an already open app emits `launch` after `ready()`. Route a
  payload only to the app whose canonical page or share target was chosen.
- **Share-in.** A share extension lists installed mini-apps that declare `launch.context` (or both
  `launch.context` and `files.pick` for files) as share targets. Copy shared files into the media
  handle store as temporary copies (security-scoped URLs copied before access ends), build the
  LaunchContext with `source: "share"`, and open that app. Text within 4,000 characters and URLs up
  to 2,048 characters are passed as shared; other items are left out. File-only shares are offered
  only when the app declares `files.pick`.
- **App handoff.** `share.appLink` builds the canonical URL from the app's public page and the
  `launch` query. `launch.openApp` checks the target is installed, eligible and declares
  `launch.context`, then opens its mini-app screen with `source: "app"`. Do not expose an installed
  app list to the caller.
- **Files.** `UIDocumentPickerViewController(forOpeningContentTypes:asCopy:true)` with the UTType
  for each requested MIME type, multiple selection when `limit > 1`. Reject selections over `limit`
  with `limit_reached`. Copy the chosen files into the media handle store, read `name`, `sizeBytes`
  and image or audio metadata, enforce 96 MiB per file and the session limits, and delete copies on
  release, reload or close. No photo library or file provider permission is requested.
- **Recording.** Request microphone authorization (`AVAudioApplication.requestRecordPermission` on
  iOS 17 and later); refused -> `denied` / `permission_denied`. Present a recording screen that
  names the mini-app, shows elapsed time, and has Stop and Cancel. Record AAC in an `.m4a` with
  `AVAudioRecorder` into the media handle store; stop at `maxDurationMs`. Stop with `cancelled` on
  Cancel, pause, interruption or route loss, and delete the file. Update `NSMicrophoneUsageDescription`
  to mention mini-apps.
- **Transcription.** `SFSpeechRecognizer(locale:)` (or the device locale) with
  `supportsOnDeviceRecognition`; when false, leave `audio.transcribe` out of `capabilities`. Use
  `SFSpeechURLRecognitionRequest` with `requiresOnDeviceRecognition = true` and
  `shouldReportPartialResults = false`, split results into `segments` with `startMs` and `endMs`
  from `SFTranscriptionSegment`. Request speech authorization on first use; refused ->
  `denied` / `permission_denied`. Add `NSSpeechRecognitionUsageDescription` to Info.plist. Reject
  non-audio handles with `wrong_media_type` and concurrent calls with `busy`.
- **Consent.** Add `microphone` to the host's consent groups and to the mini-app info screen, with
  the same remember-answer rules as `location` and `reminders`. No network origins are listed for a
  recording app because the media rules keep it offline.

Android:

- **Launch context.** Receive `ACTION_VIEW` links (the host's app link handler) and decode the
  `launch` query the same way. Add `ACTION_SEND` and `ACTION_SEND_MULTIPLE` intent filters for
  `text/plain` and the allowed file MIME types; after the person picks a target mini-app among the
  installed apps that declare `launch.context` (and `files.pick` for files), copy `EXTRA_TEXT`,
  `EXTRA_STREAM` items and clip data into the media handle store, build the LaunchContext with
  `source: "share"`, and open that app. Handle cold starts (queued before `getContext`) and
  `onNewIntent` (emits `launch` after `ready()`).
- **App handoff.** Build the canonical URL for `share.appLink`. `launch.openApp` checks the target
  is installed and eligible, then opens its activity with the path and params in extras. Keep
  params small (1,024 bytes) and validate them again in the target.
- **Files.** `ACTION_OPEN_DOCUMENT` with `EXTRA_ALLOW_MULTIPLE` when `limit > 1` and
  `EXTRA_MIME_TYPES` for the requested types; no storage permission and no broad `READ_EXTERNAL_STORAGE`.
  Enforce `limit` (`limit_reached` when more are returned), copy the chosen `content://` URIs into
  the media handle store, read display name, size and dimensions or duration, and enforce the file
  and session limits. Delete copies on release, reload or close.
- **Recording.** Declare `RECORD_AUDIO` and request it at runtime after the host consent sheet;
  refused -> `denied` / `permission_denied`. Use a visible recording screen (activity or dialog
  owned by the mini-app host) with the mini-app's name, elapsed time, Stop and Cancel. Record AAC in
  MPEG-4 with `MediaRecorder` into the media handle store; stop at `maxDurationMs`; release the
  recorder and delete the file on Cancel, `onPause`, audio focus loss or interruption. Do not run a
  foreground service for recording.
- **Transcription.** Use an on-device `SpeechRecognizer` (`createOnDeviceSpeechRecognizer`, API 31+)
  with `EXTRA_AUDIO_SOURCE` on API 33+ and `EXTRA_PREFER_OFFLINE`; leave `audio.transcribe` out of
  `capabilities` on devices without an on-device recognizer or audio-source support. Convert the
  audio handle to 16 kHz mono PCM with `MediaExtractor` and `MediaCodec` for the recognizer, map
  partial and final results to `text` and `segments`, and map errors to `unavailable`. Reject
  non-audio handles with `wrong_media_type` and concurrent calls with `busy`.
- **Consent.** Add the `microphone` group to the host consent sheet and the mini-app info screen.
  Do not declare a foreground service or background recording permission.

## Security and privacy

- Launch payloads, shared text and shared files arrive from other apps and are untrusted. The host
  passes them only to the mini-app the person chose, never opens or fetches them itself, and the
  app must show them before acting.
- Shared files and picked files are temporary copies, never the originals, and are reachable only
  through handles scoped to the owning mini-app and session. No storage, photo library or broad
  file permission is requested.
- `files.pick`, `audio.record` and `audio.transcribe`, and any app that accepts shared files, keep
  the media rules: offline package, no network origins, no widget. Recordings, picked files,
  shared files and transcripts cannot leave the device except through a share, export or save the
  person confirms.
- The microphone is behind the host's consent sheet (naming the mini-app) and the system prompt,
  and records only behind a visible screen while the app is in front. There is no background
  recording.
- `audio.transcribe` runs on the device and is left out of `capabilities` where the device has no
  on-device recognizer.
- App links are public URLs: their `path` and `params` are visible and unsigned. Do not put secrets
  in them or treat them as authorization.
- `launch.openApp` cannot enumerate installed mini-apps, cannot open the same app onto itself, and
  grants no permissions to the target. The target's own permissions and consent still apply.

Related: [Runtime 5 native device](native-device-bridge.md) ·
[Runtime 4 native data](native-data-bridge.md) ·
[Runtime 3 host UI](native-host-ui-bridge.md) ·
[Runtime 2 media](native-media-bridge.md) ·
[Host reference implementation](../reference/runtime6/README.md) ·
[Contract](../contract/README.md#6-compatibility) ·
[Security and trust model](security.md)
