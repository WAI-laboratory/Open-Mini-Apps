# Native bridge TODO

Proposed APIs for OpenMiniApp on Android and Snapnote on iOS. Runtime 1 currently exposes
`host.ready()`, `host.close()`, and read-only host context. Its manifest requires `permissions: []`.
The API names below are draft names. [Current bridge](developer-guide.md#native-host-bridge) ·
[Runtime compatibility](../contract/README.md#6-compatibility)

## 1. Define the bridge contract

- [ ] Specify the next runtime version and how a signed manifest declares the capabilities a
  mini-app needs. Use `host.capabilities` to report which declared operations the current host,
  device, and surface support. A supported operation can still require user consent.
- [ ] Define Promise results for success, `cancelled`, `denied`, `unsupported`, and processing
  errors. Define progress and cancellation for long-running edits.
- [ ] Bind calls to the verified package, its origin, and the top-level frame. Start with installed
  packages on the full app screen. Keep widgets on the existing launch and display flow.
- [ ] Have the host present permission prompts and native UI with the mini-app's name and purpose.
  Require a user action for pickers, capture, export, and sensitive data access. Scope each grant to
  the mini-app and operation. [Android WebView bridge](https://developer.android.com/develop/ui/views/layout/webapps/native-api-access-jsbridge)
- [ ] Define an opaque `fileHandle` with minimal metadata such as MIME type, byte size, dimensions,
  and duration when available. Scope handles to the owning mini-app and session. Let native code
  stream and process the bytes, and define how previews, cleanup, and explicit export work.
- [ ] Set limits on selection count, file size, dimensions, duration, and concurrent work. Strip
  GPS metadata from generated exports by default. Keep processing local and require a separate
  user decision for any future upload workflow.
- [ ] Document browser fallbacks for file selection, downloads, and sharing where supported.
  Use the runtime version and host compatibility fields for mini-apps that require the new bridge.

## 2. Build the first Android media workflow

- [ ] `media.pick({ types, limit })` opens the Android Photo Picker and returns handles for the
  selected photos and videos. Enforce the mini-app's selection limit on fallback paths too.
  [Android Photo Picker](https://developer.android.com/training/data-storage/shared/photo-picker)
- [ ] `image.resize()` and `image.convert()` return new image handles. Start with JPEG and PNG
  output, and report HEIC input support according to device decoding capability.
- [ ] `video.trim()` exports a selected time range. Show progress, support cancellation, and keep
  the selected source intact. [Android Media3 Transformer](https://developer.android.com/media/media3/transformer)
- [ ] `media.saveToLibrary({ file })` writes a generated image or video as a new gallery item after
  the user taps Save. Android 10 and later can write app-owned media through `MediaStore` without
  a storage permission prompt. [Android MediaStore](https://developer.android.com/training/data-storage/shared/media#storage-permission)
- [ ] `share.open({ text, files })` opens the system share sheet for text or explicit file handles.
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
- [ ] **Native-to-JS events.** `host.getLaunchContext()` supplies a selected share-in file or an
  item ID from a widget or deep link. `host.on("resume", listener)` lets the screen refresh on
  return. Route payloads only to the intended mini-app.

## 4. Review Snapnote iOS support

- [ ] Obtain Apple's prior permission for the specific native APIs the downloaded mini-apps
  would use. Document where Snapnote obtains explicit user consent each time it shares data
  or privacy permissions with an individual mini-app. [App Review Guidelines §§4.7.2–4.7.3](https://developer.apple.com/app-store/review/guidelines/#4.7.2)
- [ ] For approved media workflows, use Photos Picker for imports and add-only Photos access for
  supported gallery exports. Validate the selected export formats and privacy prompts on-device.
  [Photos Picker](https://developer.apple.com/documentation/PhotoKit/selecting-photos-and-videos-in-ios) ·
  [Add-only Photos access](https://developer.apple.com/documentation/photos/phaccesslevel/addonly)
- [ ] Verify that Snapnote and Android return equivalent results for supported operations, and
  that apps using runtime 1 still load on existing hosts.
