# Runtime 4 host reference

This directory contains starting-point implementations of the
[Runtime 4 native data bridge](../../docs/native-data-bridge.md) for the two host apps:

| Host | File | Language |
| --- | --- | --- |
| Snapnote / MiniAppKit (iOS) | [`ios/Runtime4Bridge.swift`](ios/Runtime4Bridge.swift) | Swift 5.9+, UIKit, Quick Look |
| OpenMiniApp (Android) | [`android/Runtime4Bridge.kt`](android/Runtime4Bridge.kt) | Kotlin, AndroidX Activity, Keystore |

They are **reference code, not compiled in this repository**. Adapt the entry point and the
presentation code to the host's existing bridge. The contract, limits, result shapes and manifest
rules are authoritative in [`docs/native-data-bridge.md`](../../docs/native-data-bridge.md) and
[`contract/README.md`](../../contract/README.md).

## What the host must expose

A runtime 4 package declares permissions in `miniapp.json`. The host must:

1. Offer only `declared ∩ approved` operations in `window.SnapnoteMiniApp.capabilities`.
2. Refuse every call whose permission is not in that intersection (`unsupported`).
3. Return the result objects from the contract, not thrown errors.
4. Pass `userActivated: true` only when the call came from a tap (or when
   `navigator.userActivation.isActive` is true).
5. Require the app to be on screen for `files.*`, `share.compose`, `clipboard.readText`,
   `calendar.composeEvent`, `maps.open` and `auth.authenticate` (`foreground_required`).

The operations:

| Permission | Methods |
| --- | --- |
| `files.export` | `files.export({ name, mimeType, data })` |
| `files.open` | `files.open({ name, mimeType, data })` |
| `share.compose` | `share.compose({ text?, url?, files? })` |
| `haptics.play` | `haptics.play({ style })` |
| `clipboard.read` | `clipboard.readText()` |
| `storage.local` | `storage.local.get/set/remove/keys/clear` |
| `storage.secure` | `storage.secure.get/set/remove/clear` |
| `files.print` | `files.print({ name, mimeType, data })` |
| `calendar.compose` | `calendar.composeEvent({ title, start, end, allDay, location, notes, url })` |
| `maps.open` | `maps.open({ latitude, longitude, name })` |
| `auth.biometric` | `auth.status()`, `auth.authenticate({ reason })` |
| `camera.capture` | `camera.capture({ type, maxDurationMs })` (media channel; media rules) |
| `media.read` | `media.read({ file, maxEdge, format, quality })` (media channel; media rules) |

The code in this directory covers the first seven. `files.print`, `calendar.compose`, `maps.open`,
`auth.biometric`, `camera.capture` and `media.read` were added to Runtime 4 before its first release; their host notes are in the
[contract](../../docs/native-data-bridge.md#host-implementation-notes), and Snapnote's MiniAppKit
(`MiniAppDataBridge.swift`, `MiniAppMediaBridge.swift`) and OpenMiniApp (`MiniAppDataBridge.kt`,
`MiniAppMediaBridge.kt`) implement them.

The JavaScript object is injected by the host. A minimal wrapper looks like this; keep the host's
existing `ready`, `close`, locale and lifecycle fields:

```js
const pending = new Map();
let nextId = 1;

function call(method, args, needsUserAction) {
  const id = nextId++;
  return new Promise((resolve) => {
    pending.set(id, resolve);
    native.postMessage({
      id,
      method,
      args,
      userActivated: needsUserAction ? Boolean(navigator.userActivation?.isActive) : false,
    });
  });
}

window.SnapnoteMiniApp = Object.freeze({
  runtime: 4,
  capabilities: [/* declared ∩ approved */],
  files: {
    export: (args) => call('files.export', args, true),
    open: (args) => call('files.open', args, true),
  },
  share: { compose: (args) => call('share.compose', args, true) },
  haptics: { play: (args) => call('haptics.play', args, false) },
  clipboard: { readText: () => call('clipboard.readText', {}, true) },
  storage: {
    local: {
      get: (args) => call('storage.local.get', args, false),
      set: (args) => call('storage.local.set', args, false),
      remove: (args) => call('storage.local.remove', args, false),
      keys: () => call('storage.local.keys', {}, false),
      clear: () => call('storage.local.clear', {}, false),
    },
    secure: {
      get: (args) => call('storage.secure.get', args, false),
      set: (args) => call('storage.secure.set', args, false),
      remove: (args) => call('storage.secure.remove', args, false),
      clear: () => call('storage.secure.clear', {}, false),
    },
  },
});
```

The host resolves the pending Promise with the dictionary returned by `handle`.

## iOS

1. Add `Runtime4Bridge.swift` to the MiniAppKit target.
2. Create one bridge per mini-app session, on the main actor:

```swift
let bridge = Runtime4Bridge(configuration: .init(
    appId: appId,
    appName: appName,
    approvedCapabilities: approvedCapabilities, // the build's approved list
    declaredCapabilities: packagePermissions,  // permissions in the installed miniapp.json
    presenter: miniAppViewController
))

let capabilities = bridge.capabilities(declared: packagePermissions)
```

3. In the message handler:

```swift
let result = await bridge.handle(method, arguments, userActivated: userActivated)
reply(result)
```

4. Add the seven operations to the build's `MiniAppApprovedCapabilities` list; without them the
   bridge returns `unsupported`.
5. No new `Info.plist` usage strings are required. The document picker, Quick Look, share sheet,
   pasteboard, Core Haptics and Keychain calls do not add one.
6. `Runtime4SecureStorage` uses the service `runtime4.<appId>`. Delete that service when the person
   uninstalls the mini-app; iOS keeps Keychain items after app deletion otherwise.

Notes:

- `files.export` presents `UIDocumentPickerViewController(forExporting:asCopy:)`; the result is
  `ok` after the person picks a destination, `cancelled` when the picker is dismissed.
- `files.open` presents `QLPreviewController` and returns after it is dismissed.
- `share.compose` presents `UIActivityViewController`; `completed == false` maps to `cancelled`.
- `storage.local` is a JSON file under Application Support / `Runtime4` / `<appId>-local.json`.
- Haptics use `UIImpactFeedbackGenerator`, `UINotificationFeedbackGenerator` and
  `UISelectionFeedbackGenerator`.
- The reference code is `@MainActor`. If the host uses Swift 6 strict concurrency, keep the bridge
  on the main actor and hop before calling it from the message handler.

## Android

1. Add `Runtime4Bridge.kt` to the app module.
2. Construct the bridge in `Activity.onCreate`, before the activity is `STARTED`, because it
   registers activity-result launchers:

```kotlin
private lateinit var runtime4: Runtime4Bridge

override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    runtime4 = Runtime4Bridge(
        activity = this,
        appId = appId,
        appName = appName,
        approvedCapabilities = approvedCapabilities,
        declaredCapabilities = packagePermissions,
    )
}
```

3. Call `handle` from a coroutine and return the `JSONObject` to JavaScript:

```kotlin
scope.launch {
    val result = runtime4.handle(method, args, userActivated)
    reply(result)
}
```

4. Add the FileProvider to `AndroidManifest.xml`:

```xml
<provider
    android:name="androidx.core.content.FileProvider"
    android:authorities="${applicationId}.runtime4"
    android:exported="false"
    android:grantUriPermissions="true">
    <meta-data
        android:name="android.support.FILE_PROVIDER_PATHS"
        android:resource="@xml/runtime4_paths" />
</provider>
```

`res/xml/runtime4_paths.xml`:

```xml
<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="runtime4" path="runtime4/" />
</paths>
```

5. No new runtime permissions are required. SAF (`ACTION_CREATE_DOCUMENT`), `ACTION_VIEW`,
   `ACTION_SEND`, `performHapticFeedback`, `ClipboardManager` and Keystore work without one.
   If the host wants stronger vibration than `performHapticFeedback`, it must add
   `android.permission.VIBRATE` and use `Vibrator`; the reference does not.
6. `Runtime4SecureStorage` stores AES-GCM ciphertext in app-private SharedPreferences and keeps the
   key in the Android Keystore (`runtime4_<appId>`). Uninstalling removes both.

Platform differences:

- **Share result.** Android's chooser does not report whether the person sent or dismissed the
  content. `share.compose` returns `ok` once the chooser starts; iOS returns `cancelled` when the
  share sheet is dismissed.
- **Open result.** The reference waits for the viewer activity to return, then deletes the temporary
  file. Some viewers keep the file open longer; keeping the cache copy until the next launch is a
  safe alternative.
- **File name.** `ACTION_CREATE_DOCUMENT` lets the person rename the file; the bridge reads the
  final display name from the returned URI.
- **Clipboard.** Android 13 and later show a confirmation when an app reads the clipboard.
- **Background.** All sheet operations return `foreground_required` when the activity is not
  resumed.

## Limits to enforce on both platforms

| Item | Limit |
| --- | --- |
| File data | 10 MiB decoded; base64 standard alphabet, optional padding |
| File name | 1–128 characters, no `/` or `\`, no control characters, extension matches MIME |
| Allowed MIME | `text/plain`, `text/csv`, `application/json`, `text/calendar`, `text/markdown`, `application/pdf`, `image/png`, `image/jpeg`, `image/webp`, `image/gif` |
| Share text | 50,000 UTF-16 code units |
| Share URL | `https:`, 2,048 characters |
| Share files | 1–5 files, 5 MiB each, 15 MiB total |
| Clipboard | 50,000 UTF-16 code units |
| `storage.local` | 1,024 keys, 64 KiB per value, 5 MiB per app |
| `storage.secure` | 10 keys, 4 KiB per value |
| Key | 1–128 characters from `A–Z a–z 0–9 _ . -` |

Result shapes:

```js
{ "status": "ok", "value": … }
{ "status": "cancelled" }
{ "status": "denied", "code": "user_action_required" | "foreground_required" }
{ "status": "unsupported" }
{ "status": "error", "code": "invalid_argument" | "too_large" | "quota_exceeded" | "unavailable" | "busy" }
```

## Device test matrix

- Save a CSV, a JSON file, an `.ics` file, a PDF and a PNG; cancel the picker; save a file with the
  same name twice.
- Open the same files; close the viewer; rotate the device while the viewer is open.
- Share text only, a URL only, one file, and five files; cancel the sheet.
- Tap haptics for every style; confirm the device setting that disables system feedback is honored.
- Read the clipboard with a tap, without a tap, while the app is backgrounded, and with a large
  value.
- Fill `storage.local` to its key and byte limits; check `quota_exceeded`; restart the app; check the
  data survives; clear it.
- Store ten secure items; check the eleventh fails; lock the device and read; uninstall the app and
  confirm the data is gone.
- Confirm an app that declares no new permission gets `unsupported` for every Runtime 4 call.
- Confirm runtime 1–3 apps still load and behave as before.

## Related

- [Runtime 4 contract](../../docs/native-data-bridge.md)
- [Contract compatibility](../../contract/README.md#6-compatibility)
- [Native bridge todo](../../docs/native-bridge-todo.md)
- [Security and trust model](../../docs/security.md)
