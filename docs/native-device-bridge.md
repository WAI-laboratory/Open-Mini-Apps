# Native device bridge

Runtime 5 lets an installed mini-app use the phone itself. It can read where the device is, once or
as live updates while the app is on screen. It can schedule local reminders, scan a QR code or
barcode, scan a paper document into a PDF, read the text in a photo, speak text aloud, take one phone
number or email address from a contact the person picks, switch the flashlight, and read the compass
and motion sensors. It includes the [Runtime 4 data operations](native-data-bridge.md), the
[Runtime 3 host UI operations](native-host-ui-bridge.md) and the
[Runtime 2 media operations](native-media-bridge.md). Runtime 6 includes these operations alongside
the [native input bridge](native-input-bridge.md).

These operations reach the person's location, contacts, camera and documents, and each is gated in
the way that fits it. Location and reminders show the host's own consent sheet, which names the
mini-app, the first time it asks. Scanners and the contact picker open system screens, and the
mini-app gets only what the person scans or picks there. The torch, sensors and speech need no
consent, but they run only while the app is on screen. The mini-app never gets a contact list, a
camera feed or a location history.

Of the Runtime 5 operations, only `text.recognize` and `scanner.scanDocument` take on the
[media rules](#media-rules), because they expose the content of the person's photos and documents. The
rest keep network access and widgets, because a weather app, a nearby-search app and a QR-link
app need to reach a server. Where the host shows a consent sheet (location and reminders), the
sheet lists the origins the app declared in `network`.

| Environment | Availability |
| --- | --- |
| [OpenMiniApp for Android](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) | Version 1.4.0 is the first build that implements Runtime 5. Android has no approval list, so the operations are live as soon as that build is. The code scanner, document scanner and text recognition use Google Play services; a device without it leaves those operations out of `capabilities`. Location works on every device. |
| Snapnote for iOS | Snapnote 8.15.0 (App Store, 2026-12-11) is the first build, and it enables all ten operations in its approved-capability list (`MiniAppApprovedCapabilities`). |
| Browser or Snapnote Explore widget | The bridge requires an installed package on the full app screen. A widget page gets Runtime 1 context. |

The host versions above are the first builds that implement this contract. A runtime 5 app shows as
needing an update on hosts older than these builds.

## Manifest

```json
{
  "executionMode": "packaged-web",
  "entry": "index.html",
  "runtime": 5,
  "offline": "partial",
  "network": ["https://sobabear.com"],
  "hosts": ["openminiapp-android", "snapnote-ios"],
  "minimumHostVersion": "8.15.0",
  "hostVersions": { "openminiapp-android": "1.4.0" },
  "permissions": [
    "location.current",
    "location.watch",
    "notifications.schedule",
    "scanner.scanCode",
    "speech.speak",
    "contacts.pick",
    "torch.set",
    "sensors.watch"
  ]
}
```

- `hosts` must name the hosts explicitly. `minimumHostVersion` must be `8.15.0` or later, the first
  Snapnote build that implements Runtime 5. When the app lists `openminiapp-android`,
  `hostVersions["openminiapp-android"]` must be `1.4.0` or later. Hosts that do not implement
  Runtime 5 show the app as needing an update.
- `permissions` lists the operations the package uses, from this page and the
  [data](native-data-bridge.md#operations), [host UI](native-host-ui-bridge.md#operations) and
  [media](native-media-bridge.md#operations) operations, without repeats. The signed listing and the
  installed manifest must agree.
- The ten Runtime 5 permissions are `location.current`, `location.watch`, `notifications.schedule`,
  `scanner.scanCode`, `scanner.scanDocument`, `text.recognize`, `speech.speak`, `contacts.pick`,
  `torch.set` and `sensors.watch`. `notifications.schedule` covers `cancel` and `list` as well;
  `speech.speak` covers `stop`; `location.watch` covers `stopWatch`; `sensors.watch` covers `stop`.
- `"permissions": []` is valid: the app gets the events and nothing else.

### Media rules

An app that declares a media operation (`media.pick`, `camera.capture`, `media.read` and the other
Runtime 2 and 4 media operations), `scanner.scanDocument` or `text.recognize` must be
`offline: "full"`, declare no `network` origins, and omit `widget`. Whatever such an app sees can
leave the device only through a share, export or save that the person confirms in a system sheet.
`text.recognize` needs an image handle, which only the media operations produce, so it is offline
in practice anyway.

Without any of those, `offline`, `network` and `widget` follow the usual rules: a `partial` app with a
declared origin and a widget are fine.

## Calling the API

Use `window.SnapnoteMiniApp` directly. `capabilities` is a frozen array of the declared operations
that the current host build and this device offer. Check the permission name before showing a
control. Every call returns a Promise and never throws; on unsupported hosts it resolves with
`{ status: "unsupported" }`. In the browser, `window.SnapnoteMiniApp` is undefined, so use the
fallbacks below.

```js
const native = window.SnapnoteMiniApp;
const can = (permission) => native?.capabilities?.includes(permission) ?? false;

// A forecast on load: no tap needed. The first use shows the consent sheet.
if (can('location.current')) {
  const here = await native.location.getCurrent({ accuracy: 'approximate' });
  if (here.status === 'ok') {
    loadForecast(here.value.latitude, here.value.longitude);
  } else if (here.status === 'denied' || here.status === 'error') {
    showCityPicker(); // permission_denied, timeout, unavailable
  }
}

// Scanning opens system UI, so it must start from a tap.
scanButton.addEventListener('click', async () => {
  const scan = await native.scanner.scanCode({ formats: ['qr', 'ean13'] });
  if (scan.status === 'ok') showCode(scan.value.text, scan.value.format);
});
```

## Operations

Here `native` is `window.SnapnoteMiniApp`. Each call takes one argument object, except calls marked
"none". Text limits count UTF-16 code units after trimming, and the host uses the trimmed text.
Control characters are refused; line breaks are allowed only in a reminder's `body` and in the
`text` of `speech.speak`. Ranges are inclusive. An argument outside its range, or of the wrong JSON
type, resolves `error` with `invalid_argument`. The host converts nothing: a boolean is not a number,
a number is not a string, a string is not a boolean, and `null` is not an omitted argument.

### Location

| Permission | Call | Value on success |
| --- | --- | --- |
| `location.current` | `native.location.getCurrent({ accuracy?, maxAgeMs?, timeoutMs? })`: `accuracy` is `"approximate"` (default) or `"precise"`; `maxAgeMs` is 0–600,000 and defaults to 0 (accept a cached fix no older than this); `timeoutMs` is 1,000–30,000 and defaults to 15,000 | a Location (below) |
| `location.watch` | `native.location.watch({ accuracy?, distanceFilter? })`: `distanceFilter` is 5–1,000 meters and defaults to 10 | `{}` once updates start; the updates arrive as `location` events |
| `location.watch` | `native.location.stopWatch()` (none) | `{}`; stopping when no watch runs is not an error |

A Location is `{ latitude, longitude, accuracy, altitude?, altitudeAccuracy?, speed?, course?,
timestamp, precise }`: `accuracy` and `altitudeAccuracy` in meters, `speed` in meters per second,
`course` in degrees, `timestamp` in epoch milliseconds, and `precise` a boolean. Optional fields
are left out when the device has no valid value. The host does not round coordinates beyond what the
operating system provides.

- Ask for `"approximate"` unless the app needs a street-level fix. `"precise"` may show the
  system's precise-location choice. The person can still decline it, in which case the host returns
  the reduced fix with `precise: false`. Read `precise` instead of assuming.
- There is one watch per app. A second `watch` call replaces the first and its options.
- If no fix arrives within `timeoutMs`, `getCurrent` resolves `error` with `timeout`.
- Location is foreground only. There is no background location, geofencing or significant-change
  monitoring.

### Reminders

| Permission | Call | Value on success |
| --- | --- | --- |
| `notifications.schedule` | `native.notifications.schedule({ id, title, body, at, repeat? })`: `id` 1–64 characters from `A–Z a–z 0–9 _ -`; `title` 1–64 characters (required, no line breaks); `body` 0–240 characters (optional, line breaks allowed); `at` in epoch milliseconds, from 60 seconds to 366 days from now; `repeat` is `"none"` (default), `"daily"` or `"weekly"` | `{ id }` |
| `notifications.schedule` | `native.notifications.cancel({ id })` | `{}`; cancelling an absent `id` is not an error |
| `notifications.schedule` | `native.notifications.list()` (none) | `{ items: [{ id, at, repeat }] }` |

- A reminder with the same `id` replaces the earlier one. It does not count as a new reminder.
- Each app has at most 16 pending reminders, and all mini-apps together at most 32. Scheduling past
  either limit resolves `error` with `limit_reached`. The shared cap keeps room for the host's own
  reminders, because iOS allows only 64 pending requests in total.
- `repeat` fires again at the same time of day (`daily`) or on the same day of the week and time
  (`weekly`). The app cancels a repeating reminder with `cancel`.
- A repeating reminder also has a nearer window for `at`. With `repeat: "daily"`, `at` must be no
  later than 24 hours from now. With `repeat: "weekly"`, no later than 7 days from now. Otherwise
  the call resolves `error` with `invalid_argument`. The first fire is `at`, and later fires repeat
  at the same local time (and on the same weekday for `weekly`).
- Repeating reminders fire at minute precision; seconds are dropped.
- `notifications.list` returns the `at` that was scheduled, not the next fire time.
- The host checks `at` when it schedules the reminder, which comes after any consent sheet or
  system prompt. A call with a bad `at` can therefore show those prompts first.
- An app sees and cancels only its own reminders.
- Reminders always show the mini-app's name. The app cannot set the notification's app name or
  icon, so a reminder never looks like it came from the host itself or from another mini-app.
- When the person opens the app from a reminder, the host opens that mini-app and delivers a
  `notification` event with the reminder's `id` after the app calls `ready()`. If the mini-app was
  uninstalled, the tap opens the store page instead.
- Android may deliver a reminder a few minutes late, because it uses `setAndAllowWhileIdle`
  instead of an exact alarm, which would need a special permission. Reminders survive a reboot.
  iOS delivers on time.
- The first schedule call shows the host's reminders consent sheet, then the system notification
  prompt. After Don't Allow, the call resolves `denied` with `permission_denied` and shows no
  sheet (see [Consent](#consent)).

### Scanning and text recognition

| Permission | Call | Value on success |
| --- | --- | --- |
| `scanner.scanCode` | `native.scanner.scanCode({ formats? })`: `formats` is a list from `"qr"`, `"ean13"`, `"ean8"`, `"upce"`, `"code128"`, `"code39"`, `"pdf417"`, `"aztec"`, `"datamatrix"`; all of them when omitted. Opens the system scanner and returns the first code it reads. | `{ text, format }` with `format` one of the names above, or `cancelled` |
| `scanner.scanDocument` | `native.scanner.scanDocument({ maxPages? })`: `maxPages` is 1–20 and defaults to 10. Opens the system document scanner. | `{ file, pageCount }`: `file` is a handle to a PDF (`application/pdf`), or `cancelled` |
| `text.recognize` | `native.text.recognize({ file, languages? })`: `file` is an image handle from `media.pick` or `camera.capture`; `languages` is a list of BCP-47 tags that hint at the script. Runs on the device. | `{ text, blocks }`: `blocks` is a list of `{ text, box: { x, y, width, height } }`, with `box` normalized 0–1 and its origin at the top left |

- A scanned code is data from outside the app. Treat it as untrusted: show it and let the person
  decide before opening a link or acting on it. The host never opens it for you.
- The PDF handle behaves like any media handle: it belongs to this document and session, counts
  toward the media session limits (12 live handles, 192 MiB), and `media.release` frees it. Use it with
  [`share.open`, `files.export`, `files.open` and `files.print`](#using-a-handle-with-files-and-sharing).
- `text.recognize` takes only image handles. An unknown, released or foreign handle resolves
  `error` with `invalid_argument`; a video handle resolves `error` with `wrong_media_type`, as with
  `media.read`. Without `languages` the host picks the script itself. Recognition favors accuracy over
  speed, so a large photo can take a few seconds.
- iOS asks for camera access the first time the scanners open. Android's scanners are Google
  Play services screens and need no camera permission. A device without a camera, or without Google
  Play services on Android, leaves the scanner and text recognition operations out of `capabilities`.

### Speech

| Permission | Call | Value on success |
| --- | --- | --- |
| `speech.speak` | `native.speech.speak({ text, language?, rate? })`: `text` 1–4,000 with line breaks; `language` a BCP-47 tag; `rate` 0.5–2, where 1 (the default) is normal speed | `{}` when the speech finishes, or `cancelled` when it is stopped or replaced |
| `speech.speak` | `native.speech.stop()` (none) | `{}`; stopping when nothing is playing is not an error |

A new `speak` call stops the one playing, and that earlier call resolves `cancelled`. The host
chooses the voice for `language`, or the device voice when it is omitted. When speech cannot start
(no voice or speech engine is ready), the call resolves `error` with `unavailable`.

### Contacts

| Permission | Call | Value on success |
| --- | --- | --- |
| `contacts.pick` | `native.contacts.pick({ field })`: `field` is `"phone"` or `"email"`. Opens the system contact picker. | `{ name, value }` for the one contact and the one number or address the person picked, or `cancelled` |

The app gets one name and one value, only after the person picks them. The host never asks for
Contacts access, so the app cannot read or search the address book.

### Torch

| Permission | Call | Value on success |
| --- | --- | --- |
| `torch.set` | `native.torch.set({ on, level? })`: `on` is a boolean; `level` is 0.1–1 and defaults to 1 | `{ on, level }`. `level` is the level the hardware set: 1 on a device that cannot set the strength, and on iOS the requested level capped at the torch's maximum |

Turning the torch on needs a tap. Turning it off does not. If another app is using the camera or
torch, the call resolves `error` with `unavailable`. A device with no torch leaves `torch.set` out
of `capabilities`.

### Sensors

| Permission | Call | Value on success |
| --- | --- | --- |
| `sensors.watch` | `native.sensors.watch({ type, intervalMs? })`: `type` is `"heading"` or `"motion"`; `intervalMs` is 50–1,000 and defaults to 100 | `{}` once readings start; the readings arrive as `sensor` events |
| `sensors.watch` | `native.sensors.stop({ type })` | `{}`; stopping a sensor that is not running is not an error |

Heading and motion are separate watches. Calling `watch` again for a type replaces its interval.
Both are foreground only. A device without the sensors leaves `sensors.watch` out of `capabilities`.

## Events

```js
const stop = native.on('location', (event) => {
  if (event.error) return showLocationLost(event.error);
  moveMarker(event.latitude, event.longitude);
});
// later: stop();
```

`native.on(name, listener)` is the Runtime 3 call. Runtime 5 adds three names. Each reaches an app
only when the matching permission is declared and offered.

| Event | Payload | Needs |
| --- | --- | --- |
| `location` | A Location, or `{ error: "permission_denied" \| "unavailable" }`. After an error the watch has ended. | `location.watch` |
| `sensor` | Heading: `{ sensor: "heading", magneticHeading, trueHeading?, accuracy }`. Motion: `{ sensor: "motion", alpha, beta, gamma, x, y, z }` | `sensors.watch` |
| `notification` | `{ id }`, when the person opened the app from one of this mini-app's reminders | `notifications.schedule` |

- Headings are in degrees. `trueHeading` is present only after the app was allowed location (the
  host's location consent), and only where the host has a location fix to correct with. Without
  location consent the event carries `magneticHeading` only.
- Motion `alpha`, `beta` and `gamma` are in degrees, and `x`, `y` and `z` are the acceleration of
  the person's movement in m/s² with gravity removed. Axes and angles follow the W3C DeviceOrientation
  and DeviceMotion events, so code written for them works unchanged.
- If the person turns location off for the app in Settings while a watch runs, the app gets one
  `location` event with `{ error: "permission_denied" }` and the watch ends. A later `watch` or
  `getCurrent` call resolves `denied` / `permission_denied` until the person allows location again,
  in system Settings or in the app's info screen in the host.

## Using a handle with files and sharing

A scanned PDF stays a native handle, so the app never needs its bytes as base64. Pass the handle:

- `native.share.open({ files: [handle] })` already takes handles (Runtime 2) and accepts the PDF.
- `native.files.export({ name, mimeType, file })`, `native.files.open({ name, mimeType, file })` and
  `native.files.print({ name, mimeType, file })` accept `file`, a handle, in place of `data`.
  Pass exactly one of `data` and `file`; both or neither resolve `error` with
  `invalid_argument`. Everything else about these calls is unchanged: the same `name`, `mimeType`
  and extension rules, a tap, the app on screen, and the same results. The handle's type must match
  `mimeType`. An unknown, released or foreign handle resolves `error` with `invalid_argument`.

```js
const doc = await native.scanner.scanDocument({ maxPages: 5 });
if (doc.status === 'ok') {
  await native.files.export({ name: 'receipt.pdf', mimeType: 'application/pdf', file: doc.value.file });
}
```

## Taps and the foreground

Operations that open system UI or start sound or light need a user action
(`navigator.userActivation.isActive`); without one they resolve `denied` with
`user_action_required`:

| Needs a tap | Needs no tap |
| --- | --- |
| `scanner.scanCode`, `scanner.scanDocument`, `contacts.pick`, `speech.speak`, `torch.set` with `on: true` | `location.getCurrent`, `location.watch`, `location.stopWatch`, `notifications.*`, `text.recognize`, `sensors.watch`, `sensors.stop`, `speech.stop`, `torch.set` with `on: false` |

Location needs no tap, so a weather app can find the person on load. The first use still shows the
consent sheet, unless the person already answered it.

Every call that opens system UI, uses hardware or reads location needs the app on screen with
nothing presented over it (`foreground_required` otherwise). That covers the scanners, the contact
picker, `speech.speak`, turning the torch on, `location.getCurrent`, `location.watch` and
`sensors.watch`. Stopping something, `notifications.*` and `text.recognize` do not.

## Lifetime

- `pause` stops the location watch, the sensors, speech and the torch. `resume` restarts the
  location watch and the sensors with their last options. Speech and the torch stay off; the app
  starts them again from a tap.
- Closing the mini-app, or reloading its page, ends everything it started.
- Uninstalling the mini-app ends everything, and also removes its pending reminders and its
  consent answers. Keeping the app's data when removing it does not keep reminders.
- Only one system sheet shows at a time: the scanner, the document camera, the contact picker or a
  consent sheet. A second call while one is open resolves `error` with `busy`.

## Consent

- The operating system's permission prompts stay as they are: location while using the app,
  notifications, and on iOS the camera for the scanners.
- Before the first system prompt for a mini-app, the host shows its own sheet. It names the
  mini-app, says what it will get, and adds "It can send data to: <origins>" when the app declares
  `network`. Runtime 5 has two groups: location (both location operations share one answer) and
  reminders. Runtime 6 adds a third group, microphone (see the
  [input bridge](native-input-bridge.md#consent)). The choices are Allow and Don't Allow, and the
  host remembers both answers per mini-app and group. The sheet counts as the one system sheet, so a call that arrives while it is
  open resolves `busy`.
- Don't Allow, and a refused system prompt, both resolve `denied` with `permission_denied`. After
  Don't Allow, every later call in that group resolves `denied` with `permission_denied` and shows
  no sheet, until the person turns access on in the mini-app's info screen. The info screen shows
  each group and can turn it on or off at any time. Turning reminders off also removes the app's
  pending reminders.
- Contacts, scanners and text recognition need no extra sheet. The person's own pick or scan is the
  consent, and the system UI shows the data. The system scanner screens do not name the mini-app,
  which is one reason they need a tap. The torch, sensors and speech need no consent.

## Results and limits

Results use the [media bridge's statuses](native-media-bridge.md#results-and-limits):

| Status | Meaning |
| --- | --- |
| `ok` | The operation produced the value described above. |
| `cancelled` | The person closed the scanner, camera or picker, or speech was stopped or replaced. |
| `denied` | With a `code`: `user_action_required` (no tap), `foreground_required` (the app is not on screen), or `permission_denied` (the person declined the host's sheet or the system permission, or turned access off). Like `error`, it carries `code`, as in `{ status: "denied", code: "user_action_required" }`. |
| `unsupported` | The package, host build or device lacks the operation. It is not in `capabilities`. |
| `error` | With a `code`: `invalid_argument`, `busy`, `unavailable`, `timeout`, `limit_reached`, `wrong_media_type`, or, from `scanner.scanDocument`, the media bridge's `session_limit` and `file_too_large`. |

`permission_denied`, `timeout` and `limit_reached` are new in Runtime 5. `unavailable` covers a
fix that cannot be had (Location Services off), a torch or camera in use by another app, speech
that could not start (no voice or speech engine), or a system service that failed. `session_limit` and
`file_too_large` come from `scanner.scanDocument` when the scanned PDF would not fit the media
session's limits, exactly as the [media bridge](native-media-bridge.md#results-and-limits) reports them.

| Item | Limit |
| --- | --- |
| `getCurrent` | `maxAgeMs` 0–600,000; `timeoutMs` 1,000–30,000, default 15,000 |
| `watch` | one per app; `distanceFilter` 5–1,000 m, default 10 |
| Reminders | 16 pending per mini-app, 32 for all mini-apps; `id` 1–64; `title` 1–64; `body` 0–240; `at` from 60 s to 366 days ahead (no later than 24 h for `daily`, 7 days for `weekly`) |
| `scanDocument` | 1–20 pages, default 10 |
| `speech.speak` | `text` 4,000; `rate` 0.5–2 |
| `torch.set` | `level` 0.1–1 |
| `sensors.watch` | `intervalMs` 50–1,000, default 100 |
| Calls waiting at once | Hosts accept at least 32 outstanding device calls; a host may answer more with `error` / `busy` |

A device that cannot run an operation (no torch, no compass or motion sensor, no camera for
scanning, no speech engine, no Google Play services for the Google-provided scanners and text recognition) leaves it
out of `capabilities`, and a call resolves `unsupported`.

## Browser fallback

| Operation | Web fallback |
| --- | --- |
| `location.getCurrent`, `location.watch` | `navigator.geolocation.getCurrentPosition()`, `watchPosition()` and `clearWatch()` (HTTPS) |
| `notifications.schedule` | The `Notification` API while the page is open; a page cannot schedule one for later. Offer an `.ics` file (`files.export`) for a reminder that must last |
| `scanner.scanCode` | `BarcodeDetector` on a camera frame or a chosen photo where available; otherwise a text field |
| `scanner.scanDocument` | `<input type="file" accept="image/*" capture="environment">`, one photo per page |
| `text.recognize` | No portable equivalent. Let the person type the text |
| `speech.speak`, `speech.stop` | `speechSynthesis.speak(new SpeechSynthesisUtterance(text))` and `speechSynthesis.cancel()` |
| `contacts.pick` | `navigator.contacts.select(['tel'])` or `['email']` where available; otherwise a text field |
| `torch.set` | `track.applyConstraints({ advanced: [{ torch: true }] })` on a camera track, in Chrome on Android; otherwise omit the control |
| `sensors.watch` | `deviceorientation` (and `deviceorientationabsolute` for heading) and `devicemotion`. Safari needs `DeviceOrientationEvent.requestPermission()` from a tap |

## Host implementation notes

iOS:

- Add `MiniAppDeviceBridge` beside `MiniAppDataBridge`, gated by `approvedCapabilities`. Update
  `NSLocationWhenInUseUsageDescription` to mention mini-apps and add
  `NSLocationTemporaryUsageDescriptionDictionary` with the key `MiniAppPreciseLocation`.
  `NSCameraUsageDescription` covers the code scanner. No contacts, motion or microphone usage strings.
- Location uses `CLLocationManager`, when-in-use only. For `"precise"` after the person allowed
  reduced accuracy, call
  `requestTemporaryFullAccuracyAuthorization(withPurposeKey: "MiniAppPreciseLocation")`; if it is
  declined, return the reduced fix with `precise: false`.
- Reminders use `UNUserNotificationCenter` with the identifier `miniapp.<appId>.<id>` and the app id
  in `userInfo`. Set the mini-app's name as the subtitle and `miniapp.<appId>` as the thread
  identifier. Keep one notification delegate in the host, and route a `miniapp.` identifier to
  the mini-app host that opens the app and queues the `notification` event.
- Code scanner: `DataScannerViewController` (`unsupported` when `isSupported` is false). Document
  scanner: `VNDocumentCameraViewController`, with the pages drawn into a PDF in the media handle
  store. Text: Vision `VNRecognizeTextRequest` at `.accurate`, flipping Vision's bottom-left
  boxes to a top-left origin.
- Speech: `AVSpeechSynthesizer`. Contacts: `CNContactPickerViewController` with a property
  predicate, which needs no Contacts permission. Torch: `AVCaptureDevice` torch. Heading:
  `CLLocationManager` heading. Motion: `CMMotionManager` device motion, mapped to the W3C angles
  and axes.

Android:

- Add `MiniAppDeviceBridge` beside `MiniAppDataBridge`. Declare `ACCESS_COARSE_LOCATION`,
  `ACCESS_FINE_LOCATION`, `POST_NOTIFICATIONS` (API 33 and later) and `RECEIVE_BOOT_COMPLETED`.
  Do not declare `CAMERA`, `READ_CONTACTS` or an exact-alarm permission.
- Location: `FusedLocationProviderClient` (`getCurrentLocation`, `requestLocationUpdates`). A
  precise request asks for both permissions and the person chooses; an approximate one asks for
  coarse only. Fall back to `LocationManager` when Google Play services is missing.
- Reminders: `AlarmManager.setAndAllowWhileIdle`, with the schedules saved per app and restored by a
  `BOOT_COMPLETED` receiver. Use a "Mini-app reminders" notification channel and the mini-app's name
  as the subtext. A tap opens the mini-app's activity and queues the `notification` event.
- Scanners and OCR: `GmsBarcodeScanning` (no CAMERA permission), `GmsDocumentScanning` with a PDF
  result, `SCANNER_MODE_FULL` and the page limit, and ML Kit `TextRecognition` with the unbundled
  Latin, Korean, Japanese and Chinese models. Check Google Play services before offering each one.
- Speech: `TextToSpeech`. Contacts: `ACTION_PICK` on `Phone.CONTENT_URI` or `Email.CONTENT_URI`,
  which grants one row without `READ_CONTACTS`. Torch: `CameraManager.setTorchMode`, with strength on
  API 33 and later. Sensors: `TYPE_ROTATION_VECTOR` and `TYPE_LINEAR_ACCELERATION`; the heading comes
  from the rotation vector.
- Play data safety: approximate and precise location and contacts are handled on the device and
  passed to the mini-app the person chose. Update the data-safety form before this release goes to
  production.

## Security and privacy

- Location and reminders are the operations behind the host's consent sheet. It names the mini-app
  before the first system prompt, remembers the answer, and the person can turn each group on or off
  in the app's info screen or in system Settings. A mini-app cannot read the location or schedule a
  reminder without that answer.
- Scanners, text recognition and the contact picker have no consent sheet, and the system scanner
  screens do not name the mini-app. They need a tap (text recognition needs an image handle the
  person already picked or took), and the app sees only what the person scans or picks: one scanned
  code, one scanned document, the text in one chosen image, one contact value. There is no address
  book, no camera feed and no location history.
- Sensors, the torch and speech need no consent. They work only while the app is on screen and stop
  when it is paused or closed; the torch and speech also start only from a tap.
- Reminders always carry the mini-app's name, so one app cannot pass its reminder off as the host's
  or as another app's.
- Nothing keeps using the GPS, torch, sensors or speaker in the background.
- `text.recognize` and `scanner.scanDocument` keep the media rules, so the app that reads a photo
  or document has no network to send it over. Apps that use only location, contacts, scanning
  codes, reminders, speech, torch or sensors can reach their declared origins. For location and
  reminders, the consent sheet lists those origins.
- A location can leave the device through a declared origin. Send as little as the feature needs, and
  prefer `"approximate"` accuracy.

Related: [Runtime 4 native data](native-data-bridge.md) ·
[Runtime 3 host UI](native-host-ui-bridge.md) ·
[Runtime 2 media](native-media-bridge.md) ·
[Host reference implementation](../reference/runtime5/README.md) ·
[Contract](../contract/README.md#6-compatibility) ·
[Security and trust model](security.md)
