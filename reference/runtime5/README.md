# Runtime 5 host reference

This directory contains starting-point skeletons of the
[Runtime 5 native device bridge](../../docs/native-device-bridge.md) for the two host apps:

| Host | File | Language |
| --- | --- | --- |
| Snapnote / MiniAppKit (iOS) | [`ios/Runtime5Bridge.swift`](ios/Runtime5Bridge.swift) | Swift 5.9+, UIKit, Core Location |
| OpenMiniApp (Android) | [`android/Runtime5Bridge.kt`](android/Runtime5Bridge.kt) | Kotlin, AndroidX Activity, Google Play services |

They are **reference code, not compiled in this repository**. Unlike the
[Runtime 4 reference](../runtime4/README.md), they do not call the system frameworks. They hold the
parts every host must get right, which are the same on both platforms:

- gating by `declared ∩ approved` and by what the device can run;
- the tap list and the foreground rule;
- argument checks and limits (the parsers are plain functions you can unit-test);
- the one-system-sheet rule (`busy`) and the consent flow;
- the reminder limits (16 per mini-app, 32 in total);
- `pause`, `resume` and `close`;
- the result shapes.

Each call into Core Location, UserNotifications, DataScanner, Vision, ML Kit and the rest is a
`TODO` that returns `unavailable`. Fill them in with the host notes in
[`docs/native-device-bridge.md`](../../docs/native-device-bridge.md#host-implementation-notes). The
contract, limits and manifest rules are authoritative in that file and in
[`contract/README.md`](../../contract/README.md).

## What the host must expose

A runtime 5 package declares permissions in `miniapp.json`. The host must:

1. Offer only `declared ∩ approved` operations that this device can run in
   `window.SnapnoteMiniApp.capabilities`. Leave out an operation the device cannot run: no torch, no
   compass or motion sensor, no camera for scanning, no Google Play services for the Google-provided
   scanners and text recognition.
2. Refuse every call whose permission is not in that set (`unsupported`).
3. Return the result objects from the contract, not thrown errors. A `denied` result carries its
   reason in `code`: `{ "status": "denied", "code": "user_action_required" }`.
4. Check every argument exactly. Text limits count UTF-16 code units after trimming, and the host
   uses the trimmed text. Control characters are refused; line breaks are allowed only in a
   reminder's `body` and in the `text` of `speech.speak`. A value of the wrong JSON type is
   `error` / `invalid_argument` with no coercion: a boolean is not a number, a number is not a
   string, and `null` is not an omitted argument.
5. Pass `userActivated: true` only when the call came from a tap (or when
   `navigator.userActivation.isActive` is true). A tap is required for `scanner.scanCode`,
   `scanner.scanDocument`, `contacts.pick`, `speech.speak` and `torch.set` with `on: true`.
6. Require the app to be on screen for the scanners, the contact picker, `speech.speak`, turning the
   torch on, `location.getCurrent`, `location.watch` and `sensors.watch` (`foreground_required`).
7. Show the host's own consent sheet before the first system prompt for location and for reminders.
   Remember both answers per mini-app and group. After Don't Allow, return `denied` /
   `permission_denied` with no sheet until the person turns access on in the mini-app's info
   screen. Turning reminders off removes the app's pending reminders.
8. Add `location`, `sensor` and `notification` to the event names `native.on` accepts, each only when
   its permission is offered.
9. Stop the location watch, sensors, speech and torch on `pause`; restart the watch and sensors on
   `resume`; end everything on close or reload; remove reminders and consent answers on uninstall.

The operations:

| Permission | Methods |
| --- | --- |
| `location.current` | `location.getCurrent({ accuracy, maxAgeMs, timeoutMs })` |
| `location.watch` | `location.watch({ accuracy, distanceFilter })`, `location.stopWatch()` |
| `notifications.schedule` | `notifications.schedule({ id, title, body, at, repeat })`, `notifications.cancel({ id })`, `notifications.list()` |
| `scanner.scanCode` | `scanner.scanCode({ formats })` |
| `scanner.scanDocument` | `scanner.scanDocument({ maxPages })` (media rules) |
| `text.recognize` | `text.recognize({ file, languages })` (media rules) |
| `speech.speak` | `speech.speak({ text, language, rate })`, `speech.stop()` |
| `contacts.pick` | `contacts.pick({ field })` |
| `torch.set` | `torch.set({ on, level })` |
| `sensors.watch` | `sensors.watch({ type, intervalMs })`, `sensors.stop({ type })` |

`files.export`, `files.open` and `files.print` (Runtime 4) also take `file`, a media handle, in place
of `data`, so a scanned PDF needs no base64. `share.open` (Runtime 2) already takes handles. Pass
exactly one of `data` and `file`.

The JavaScript object is injected by the host, with the same `call` helper as the
[Runtime 4 wrapper](../runtime4/README.md#what-the-host-must-expose). Set `runtime: 5` and add these
groups inside the same `Object.freeze({ … })`:

```js
location: {
  getCurrent: (args) => call('location.getCurrent', args, false),
  watch: (args) => call('location.watch', args, false),
  stopWatch: () => call('location.stopWatch', {}, false),
},
notifications: {
  schedule: (args) => call('notifications.schedule', args, false),
  cancel: (args) => call('notifications.cancel', args, false),
  list: () => call('notifications.list', {}, false),
},
scanner: {
  scanCode: (args) => call('scanner.scanCode', args, true),
  scanDocument: (args) => call('scanner.scanDocument', args, true),
},
text: { recognize: (args) => call('text.recognize', args, false) },
speech: {
  speak: (args) => call('speech.speak', args, true),
  stop: () => call('speech.stop', {}, false),
},
contacts: { pick: (args) => call('contacts.pick', args, true) },
// The torch needs a tap only when it turns on.
torch: { set: (args) => call('torch.set', args, args?.on === true) },
sensors: {
  watch: (args) => call('sensors.watch', args, false),
  stop: (args) => call('sensors.stop', args, false),
},
```

The host resolves the pending Promise with the dictionary returned by `handle`.

## iOS

1. Add `Runtime5Bridge.swift` to the MiniAppKit target, or merge it into the existing device bridge.
2. Create one bridge per mini-app session, on the main actor, and wire the event sink:

```swift
let bridge = Runtime5Bridge(configuration: .init(
    appId: appId,
    appName: appName,
    approvedCapabilities: approvedCapabilities, // the build's approved list
    declaredCapabilities: packagePermissions,  // permissions in the installed miniapp.json
    networkOrigins: packageNetworkOrigins,
    presenter: miniAppViewController
))
bridge.emit = { name, payload in sendEventToPage(name, payload) }
bridge.deviceSupports = { permission in
    permission != "scanner.scanCode" || DataScannerViewController.isSupported
}
let capabilities = bridge.capabilities()
```

3. In the message handler:

```swift
let result = await bridge.handle(method, arguments, userActivated: userActivated)
reply(result)
```

4. Tie the lifecycle to the screen: `bridge.setActive(false)` on pause, `setActive(true)` on resume,
   `bridge.close()` when the page reloads or the app closes, and `Runtime5Bridge.removeAll(for:)` on
   uninstall.
5. Add the ten operations to the build's `MiniAppApprovedCapabilities` list only where Apple has
   approved them. Snapnote 8.15.0 enables all ten; another production build leaves out whatever it
   has not had approved, and a development build may enable them.
6. Info.plist: update `NSLocationWhenInUseUsageDescription` to mention mini-apps; add
   `NSLocationTemporaryUsageDescriptionDictionary` with `MiniAppPreciseLocation`; keep
   `NSCameraUsageDescription` for the code scanner. No contacts, motion or microphone strings.
7. Keep one `UNUserNotificationCenter` delegate in the host. Route an identifier that starts with
   `miniapp.` to the mini-app host, which opens the app and queues the `notification` event until the
   app calls `ready()`. For an uninstalled app, open the store page instead.

## Android

1. Add `Runtime5Bridge.kt` to the app module, or merge it into the existing device bridge.
2. Construct the bridge in `Activity.onCreate`, before the activity is `STARTED`, because the real
   implementation registers activity-result launchers:

```kotlin
private lateinit var runtime5: Runtime5Bridge

override fun onCreate(savedInstanceState: Bundle?) {
    super.onCreate(savedInstanceState)
    runtime5 = Runtime5Bridge(
        activity = this,
        appId = appId,
        appName = appName,
        approvedCapabilities = approvedCapabilities,
        declaredCapabilities = packagePermissions,
        networkOrigins = packageNetworkOrigins,
        deviceSupports = { permission -> deviceSupport.supports(permission) },
        emit = { name, payload -> sendEventToPage(name, payload) },
    )
}
```

3. Call `handle` from a coroutine and return the `JSONObject` to JavaScript:

```kotlin
scope.launch {
    val result = runtime5.handle(method, args, userActivated)
    reply(result)
}
```

4. Tie the lifecycle to the activity: `setActive(false)` in `onPause`, `setActive(true)` in
   `onResume`, `close()` when the page reloads or the activity finishes, and `removeAll()` on
   uninstall.
5. Manifest permissions: `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, `POST_NOTIFICATIONS`,
   `RECEIVE_BOOT_COMPLETED`. Do not declare `CAMERA`, `READ_CONTACTS` or an exact-alarm permission.
6. Dependencies: `play-services-location`, `play-services-code-scanner`,
   `play-services-mlkit-document-scanner`, `play-services-mlkit-text-recognition` and its Korean,
   Japanese and Chinese models. Check Google Play services before offering each Google operation.
   Location falls back to `LocationManager` without it.
7. Register a `BOOT_COMPLETED` receiver that restores saved reminders.

Platform differences:

- **Reminder timing.** Android uses `setAndAllowWhileIdle`, so a reminder can arrive a few minutes
  late. iOS delivers on time.
- **Camera access.** iOS asks for camera access the first time a scanner opens. Android's scanners
  are Google Play services screens and ask for nothing.
- **Precise location.** iOS may show the temporary-full-accuracy prompt; Android shows its
  precise-or-approximate choice. Both report what was granted in `precise`.
- **Torch strength.** Android sets it from API 33; elsewhere `level` is 1. iOS returns the requested
  level capped at the torch's maximum.
- **Without Google Play services.** Android leaves `scanner.scanCode`, `scanner.scanDocument` and
  `text.recognize` out of `capabilities`. Location, reminders, speech, contacts, torch and sensors
  keep working.

## Limits to enforce on both platforms

| Item | Limit |
| --- | --- |
| `getCurrent` | `maxAgeMs` 0–600,000 (default 0); `timeoutMs` 1,000–30,000 (default 15,000) |
| `watch` | one per app, a second call replaces it; `distanceFilter` 5–1,000 m (default 10) |
| Reminders | 16 pending per mini-app, 32 for all mini-apps; `id` 1–64 from `A–Z a–z 0–9 _ -`; `title` 1–64 (required); `body` 0–240 (optional); text is trimmed, no control characters, line breaks only in `body`; `at` from now + 60 s to now + 366 days, and for `repeat: "daily"` no later than now + 24 h, for `"weekly"` no later than now + 7 days; `repeat` is `none`, `daily` or `weekly`; repeating reminders fire at minute precision (seconds dropped), later fires keep the same local time (and weekday); `list` returns the scheduled `at`; `at` is checked when the reminder is scheduled, after any consent or system prompt; the same `id` replaces |
| `scanCode` | `formats` from `qr`, `ean13`, `ean8`, `upce`, `code128`, `code39`, `pdf417`, `aztec`, `datamatrix` |
| `scanDocument` | `maxPages` 1–20 (default 10); the result is a PDF media handle |
| `speech.speak` | `text` 1–4,000 after trimming (line breaks allowed); `rate` 0.5–2 |
| `contacts.pick` | `field` is `phone` or `email` |
| `torch.set` | `level` 0.1–1 |
| `sensors.watch` | `type` is `heading` or `motion`; `intervalMs` 50–1,000 (default 100) |

Result shapes:

```js
{ "status": "ok", "value": … }
{ "status": "cancelled" }
{ "status": "denied", "code": "user_action_required" | "foreground_required" | "permission_denied" }
{ "status": "unsupported" }
{ "status": "error", "code": "invalid_argument" | "busy" | "unavailable" | "timeout" | "limit_reached" | "wrong_media_type" | "session_limit" | "file_too_large" }
```

`session_limit` and `file_too_large` come only from `scanner.scanDocument` (the media bridge's codes).
Hosts accept at least 32 outstanding device calls; a host may answer more with `busy`.

## Device test matrix

Run every row on an iPhone with the Snapnote Dev build and on an Android phone with OpenMiniApp, and
once more on an Android device without Google Play services. Each cell is the result the app must
see; "n/a" means the scenario has no meaning for that operation. "No GMS" is a device without Google
Play services.

| Operation | Allow | Deny | Cancel | Pause / resume | No GMS (Android) |
| --- | --- | --- | --- | --- | --- |
| `location.getCurrent` | The first call shows the host's sheet, then the system prompt, then `ok` with a Location. `precise` matches what the person chose. A second call shows no sheet. | Don't Allow, or a refused system prompt: `denied` / `permission_denied`. The next call is `denied` / `permission_denied` with no sheet, until the info screen turns location on. Location off in Settings: the same, without a prompt. | n/a (no UI after consent) | A call made while paused: `denied` / `foreground_required`. | Works through `LocationManager`; `precise` is honest. |
| `location.watch` | `ok`, then `location` events about every `distanceFilter` meters. `stopWatch` ends them. A second `watch` replaces the first. | `denied` / `permission_denied`, with no sheet after a Don't Allow. | `stopWatch` stops the events; calling it with no watch is `ok`. | Events stop on pause. On resume they restart with the same options and no new prompt. | Events still arrive. |
| `notifications.schedule` | `ok` with `{ id }`. The reminder shows the mini-app's name. It fires at `at`. Tapping it opens the app and sends `notification { id }`. `list` shows it. The same `id` replaces it. | Don't Allow, or a refused system prompt: `denied` / `permission_denied`, and nothing scheduled; later calls ask nothing until the info screen turns reminders on. The 17th reminder: `error` / `limit_reached`. | `cancel(id)` before it fires: it never shows. An unknown `id` is `ok`. | Reminders still fire while the app is paused or closed. After an Android reboot they are restored. | Unchanged. Reminders do not need Google Play services. |
| `scanner.scanCode` | With a tap: `ok` with `{ text, format }` for each format. A restricted `formats` list ignores other codes. | iOS camera refused: `denied` / `permission_denied`. Without a tap: `denied` / `user_action_required`. | Closing the scanner: `cancelled`. | Backgrounding the app with the scanner open ends it without a crash, and the next call is not `busy`. | Left out of `capabilities`; a call is `unsupported`. |
| `scanner.scanDocument` | With a tap: `ok` with `{ file, pageCount }`, `pageCount` ≤ `maxPages`. The handle opens with `files.open`, saves with `files.export` and prints with `files.print`. | iOS camera refused: `denied` / `permission_denied`. | Closing the scanner: `cancelled`. | As for `scanCode`. | Left out of `capabilities`. |
| `text.recognize` | With an image handle from `media.pick` or `camera.capture`: `ok` with `text` and `blocks`. A box is 0–1 from the top-left. `languages: ["ko"]`, `["ja"]` and `["zh-Hans"]` read their scripts. | n/a (no prompt). An unknown, released or foreign handle: `error` / `invalid_argument`. A video: `error` / `wrong_media_type`. | n/a | Works any time the page runs. | Left out of `capabilities`. |
| `speech.speak` | With a tap: speaks; `ok` when it finishes. A new `speak` ends the first with `cancelled`. | n/a (no prompt). Without a tap: `denied` / `user_action_required`. | `speech.stop()`: the pending `speak` resolves `cancelled`. | Speech stops on pause and its call resolves `cancelled`. Resume does not restart it. | Uses the device's speech engine; left out of `capabilities` if there is none. |
| `contacts.pick` | With a tap: the picker opens; picking one number or address gives `ok` with `{ name, value }`. No Contacts permission is requested. | n/a (no permission). Without a tap: `denied` / `user_action_required`. | Closing the picker: `cancelled`. | As for `scanCode`. | Works. |
| `torch.set` | With a tap, `on: true`: the torch lights, `ok` with `{ on, level }`. `level` 1 where strength cannot be set. `on: false` needs no tap. | n/a (no prompt). Torch on without a tap: `denied` / `user_action_required`. Camera in use by another app: `error` / `unavailable`. | n/a | The torch goes off on pause and stays off on resume. | Works. No torch: left out of `capabilities`. |
| `sensors.watch` | `ok`, then `sensor` events for `heading` and for `motion` at about `intervalMs`. `stop({ type })` ends one type. | n/a (no prompt). | `stop` for a type that is not running is `ok`. | Events stop on pause and restart on resume with the same intervals. | Works. |

### Lifecycle and failure checks

1. **Location permission revoked while watching.** Start `location.watch`, then turn location off for
   the app in Settings. The app gets one `location` event `{ error: "permission_denied" }`, the watch
   ends, and a later `watch` or `getCurrent` is `denied` / `permission_denied` until location is
   allowed again in system Settings or the app's info screen.
2. **Pause with everything running.** With the torch on, speech playing, a location watch and both
   sensors, pause the app. All of it stops. On resume only the watch and the sensors restart.
3. **Uninstall with pending reminders.** Schedule two reminders, uninstall the mini-app (keep its data
   or not), and confirm both reminders are gone. Tap a stale reminder from before the uninstall; the
   host opens the store page and does not crash.
4. **Device without the hardware.** On a device with no torch, no scanner support or no Google Play
   services, the operation is not in `capabilities` and its call is `unsupported`.
5. **Two sheets at once.** Start `scanner.scanCode` and call `contacts.pick` before it closes: the
   second call is `error` / `busy`. A call while the consent sheet is open is `busy` too.
6. **No fix in time.** `location.getCurrent({ timeoutMs: 1000 })` in a place with no fix (airplane
   mode with Location Services on) resolves `error` / `timeout`.
7. **Consent sheet.** It names the mini-app, says what it will get, and adds "It can send data to:
   <origins>" for an app that declares `network`. Allow and Don't Allow are both remembered. After
   Don't Allow, calls return `denied` / `permission_denied` with no sheet, until the mini-app's info
   screen turns the group on. The info screen can turn either group off or on at any time, and turning
   off reminders removes the pending ones.
8. **Reminder limits.** 16 reminders for one mini-app, then `limit_reached`. With two mini-apps at 16
   each, a third mini-app cannot add one. Replacing an existing `id` at the limit is `ok`.
9. **Reminder window and text.** `at` less than 60 seconds ahead, or more than 366 days ahead, is
   `invalid_argument`. So are an empty or 65-character `title`, a 241-character `body`, a line break
   in `title`, and a control character anywhere. A missing or empty `body` is valid. With
   `repeat: "daily"`, `at` more than 24 hours ahead is `invalid_argument`, and so is `at` more than 7
   days ahead with `repeat: "weekly"`; exactly 24 hours (or 7 days) minus a few seconds is `ok`. On a
   first call, the consent sheet and system prompt come first and the bad `at` is refused after
   them. A repeating reminder fires at the same local time on the next days (same weekday for
   weekly), with seconds dropped, and `list` still shows the `at` that was scheduled.
10. **Handles.** `files.export`, `files.open` and `files.print` with `file` and no `data` work for a
    scanned PDF. Both `data` and `file`, or neither, is `invalid_argument`. `share.open` shares the PDF.
11. **Production gating.** The production Snapnote build offers none of the ten operations: a runtime
    5 app that declares them shows `unsupported` and an empty `capabilities`.
12. **Wrong JSON types.** `torch.set({ on: 1 })`, `location.getCurrent({ accuracy: 1 })`,
    `notifications.schedule({ …, repeat: 7 })`, `sensors.watch({ type: "heading", intervalMs: true })`
    and `speech.speak({ text: "hi", rate: "1" })` are all `error` / `invalid_argument`, not a default.
13. **Older apps.** Runtime 1–4 apps still load and behave as before on both hosts, and a runtime 5
    app shows as needing an update on Snapnote below 8.15.0 and OpenMiniApp below 1.4.0.

## Related

- [Runtime 5 contract](../../docs/native-device-bridge.md)
- [Contract compatibility](../../contract/README.md#6-compatibility)
- [Runtime 4 host reference](../runtime4/README.md)
- [Native bridge todo](../../docs/native-bridge-todo.md)
- [Security and trust model](../../docs/security.md)
