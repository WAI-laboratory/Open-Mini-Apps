# Native bridge TODO

Proposed APIs for OpenMiniApp on Android and Snapnote on iOS. Runtime 1 currently exposes
`host.ready()`, `host.close()`, and read-only host context. Its manifest requires `permissions: []`.
The Android and Snapnote implementations share the [Runtime 2 media bridge](native-media-bridge.md)
and the [Runtime 3 host UI bridge](native-host-ui-bridge.md). The public catalog currently serves Runtime 1.
[Runtime 1 bridge](developer-guide.md#native-host-bridge) ·
[Runtime compatibility](../contract/README.md#6-compatibility)

## 1. Define the bridge contract

- [x] Specify the next runtime version and how a signed manifest declares the capabilities a
  mini-app needs. Use `host.capabilities` to report which declared operations the current host,
  device, and surface support. A supported operation can still require user consent.
- [x] Define Promise results for success, `cancelled`, `denied`, `unsupported`, and processing
  errors. Define progress and cancellation for long-running edits.
- [x] Bind calls to the verified package, its origin, and the top-level frame. Start with installed
  packages on the full app screen. Keep widgets on the existing launch and display flow.
- [x] Have the host present permission prompts and native UI with the mini-app's name and purpose.
  Require a user action for pickers, capture, export, and sensitive data access. Scope each grant to
  the mini-app and operation. [Android WebView bridge](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge)
- [x] Define an opaque `fileHandle` with minimal metadata such as MIME type, byte size, dimensions,
  and duration when available. Scope handles to the owning mini-app and session. Let native code
  stream and process the bytes, and define how previews, cleanup, and explicit export work.
- [x] Set limits on selection count, file size, dimensions, duration, and concurrent work. Strip
  GPS metadata from generated exports by default. Keep processing local and require a separate
  user decision for any future upload workflow.
- [x] Document browser fallbacks for file selection, downloads, and sharing where supported.
  Use the runtime version and host compatibility fields for mini-apps that require the new bridge.

## 2. Build the first Android media workflow

- [x] `media.pick({ types, limit })` opens the Android Photo Picker and returns handles for the
  selected photos and videos. Enforce the mini-app's selection limit on fallback paths too.
  [Android Photo Picker](https://developer.android.com/training/data-storage/shared/photo-picker)
- [x] `image.resize()` and `image.convert()` return new image handles. Start with JPEG and PNG
  output, and report HEIC input support according to device decoding capability.
- [x] `video.trim()` exports a selected time range. Show progress, support cancellation, and keep
  the selected source intact. [Android Media3 Transformer](https://developer.android.com/media/media3/transformer)
- [x] `media.saveToLibrary({ file })` writes a generated image or video as a new gallery item after
  the user taps Save. Android 10 and later can write app-owned media through `MediaStore` without
  a storage permission prompt. [Android MediaStore](https://developer.android.com/training/data-storage/shared/media#storage-permission)
- [x] `share.open({ text, files })` opens the system share sheet for text or explicit file handles.
- [ ] Validate the flow on a device with one photo resize and one video trim from selection through
  preview, save, and share. Check cancellation, oversized files, unsupported formats, expired
  handles, and attempts to read another mini-app's handles.

## 3. Expand the Android API when mini-apps need it

- [ ] **Media editing.** `image.crop()`, `video.compress()`, and `video.thumbnail()` return new
  file handles for an edited image, a compressed video, or a preview frame.
- [ ] **Documents.** `files.pick({ types })`, `files.export({ file, name })`, and `print.open({ file })`
  use system UI for selected files, export destinations, and printing.
- [ ] **Camera and scanning.** `camera.capturePhoto()` and `camera.recordVideo()` return a capture
  from foreground UI. `scanner.scanDocument()` returns a PDF, `image.recognizeText({ file })`
  extracts text locally, and `scanner.scanCode()` returns the scanned text for the user to act on.
  Keep camera and microphone requests tied to the selected capture mode.
- [ ] **Location and maps.** `location.getCurrent({ accuracy })` returns one foreground location
  fix with coordinates and accuracy. Default to approximate and honor the user's setting.
  `maps.open({ latitude, longitude })` opens a supplied point without reading the device location.
  [Android location permissions](https://developer.android.com/develop/sensors-and-location/location/permissions)
- [ ] **Audio.** `audio.record()` uses a visible recording screen and returns a file handle.
  `audio.transcribe({ file })` returns text using on-device recognition where supported.
- [ ] **Reminders and calendar.** `notifications.schedule()` and `notifications.cancel()` manage
  only the calling mini-app's reminders. `calendar.composeEvent()` opens the system editor for
  the user to save the event.
- [ ] **Contacts.** `contacts.pick({ fields })` returns only the user-selected contact fields,
  such as a phone number or email address.
- [ ] **Device feedback and sensors.** `haptics.play()`, `torch.set()`, and `sensors.subscribe()`
  provide haptics, flashlight control, and foreground motion or compass readings. Stop active
  hardware use when the mini-app closes or leaves the foreground.
- [ ] **Accessories.** `nfc.scanTag()` and `bluetooth.pickDevice({ service })` launch explicit
  scan or selection flows for a supported accessory use case.
- [x] **Native-to-JS events.** `on("pause" | "resume" | "back" | "menu", listener)` shipped in Runtime 3.
- [ ] **Launch context.** `host.getLaunchContext()` supplies a selected share-in file or an
  item ID from a widget or deep link. Route payloads only to the intended mini-app.

## 4. Runtime 3 host UI (from Toss, Telegram, and WeChat mini-app research)

Operations that read no personal data, so a runtime 3 app without media keeps network access and
widgets. [API reference](native-host-ui-bridge.md)

- [x] `screen.keepAwake`, `screen.brightness` (restored on pause and close), `screen.orientation`.
- [x] `ui.navigation`: title, up to five menu items with a `menu` event, a back button with a
  `back` event (and the Android back gesture), close confirmation.
- [x] `ui.dialogs`: action sheet (1–8 options), popup (1–3 buttons), toast.
- [x] `links.compose`: `tel:` (dialer only), `sms:`, `mailto:` from `links.open()` or a tapped link.
- [x] `clipboard.write`, tied to a user action; iOS shows a "Copied" toast.
- [x] `pause` and `resume` events for every runtime 3 app.
- [x] Publisher validation, JSON Schemas, and contract tests for runtime 3.
- [ ] Validate on a device: every operation, state reset on reload and close, brightness and
  keep-awake restore in the background, rotation, dialogs while another is open, links and
  clipboard without a tap (Android prompt), and that runtime 1 and 2 apps behave as before.
- [ ] Publish a runtime 3 sample (for example a Countdowns update that keeps the screen awake).

## 5. Next: proposals from the same research

Each needs its own review of data exposure and, for Snapnote, Apple's approval.

- [ ] **Files from JavaScript.** `files.export({ data, name, mimeType })` saves a Blob or base64 the
  app generated (CSV, JSON, PDF), not only media handles. Toss `saveBase64`, Telegram `downloadFile`.
- [ ] **Secure storage.** `secureStorage.get/set` backed by Keychain and Keystore, about ten items.
  Telegram `SecureStorage`.
- [ ] **Biometric lock.** `auth.biometric({ reason })` returns only success or failure. Telegram
  `BiometricManager`, WeChat SOTER.
- [ ] **Sync.** `cloudStorage` per app in iCloud key-value storage (about 1,024 keys of 4 KB) so
  data survives a new device. Telegram `CloudStorage`.
- [ ] **On-device AI.** `ai.generateText()`, `ai.summarize()`, `text.translate()` through the host's
  local models. WeChat `InferenceSession`.
- [ ] **App links.** `share.appLink({ path, params })` returns a universal link that opens the
  mini-app with launch parameters. Toss `Share.createLink`, Telegram `shareMessage`.
- [ ] **Open another mini-app.** `host.openMiniApp(id, params)`. WeChat `navigateToMiniProgram`.
- [ ] **Place picker.** `maps.pickPlace()` lets the person choose a place without location
  access. WeChat `chooseLocation`.
- [ ] **Add a contact.** `contacts.add()` through the system editor. WeChat `addPhoneContact`.
- [ ] **Pin.** `host.pin()` adds the app to the host's home grid or an Android shortcut. Telegram
  `addToHomeScreen`.
- [ ] **Later, platform decisions first:** in-app purchases through the host's store, rewarded
  ads, a host-signed anonymous user id for remote apps, and review prompts.

## 6. Review Snapnote iOS support

- [ ] Obtain Apple's prior permission for the specific native APIs the downloaded mini-apps
  would use. Document where Snapnote obtains explicit user consent each time it shares data
  or privacy permissions with an individual mini-app. [App Review Guidelines §§4.7.2–4.7.3](https://developer.apple.com/app-store/review/guidelines/#4.7.2)
- [x] Implement Photos Picker import, image resize and conversion, video trimming and progress,
  native preview, add-only Photos export, and sharing. The Snapnote build's API approval list is empty by default.
- [x] Prepare a draft media mini-app and a Snapnote release checklist.
- [ ] Validate format coverage, privacy prompts, and cancellation on an iPhone and iPad. Confirm
  equivalent results on Android and that runtime 1 apps still load on existing hosts.
- [ ] After approval, enable the approved operations in the Snapnote release and sign the
  selected media package through the normal owner-controlled publishing process.
