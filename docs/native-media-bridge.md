# Native media bridge

Runtime 2 lets an installed mini-app ask its native host to pick, process, preview, save, or share
selected photos and videos. Native code processes files on the device. JavaScript receives metadata
and session-scoped handles.

| Environment | Availability |
| --- | --- |
| Public Open Mini Apps catalog | Runtime 1, except listings that declare Runtime 2–6; those install only on a compatible signed host. Use the [lifecycle bridge](developer-guide.md#native-host-bridge) for published Runtime 1 packages. |
| [OpenMiniApp for Android](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) | Version 1.1.0 and later implement Runtime 2 for compatible signed packages. Gallery export requires Android 10 (API 29) or later. |
| Snapnote for iOS | Snapnote 8.14.1 and later implement it, and 8.15.0 (App Store, 2026-12-11) enables the approved operations under App Store Guideline 4.7.2. An older build offers only the operations its approved-capability list enables. |
| Browser or Snapnote Explore widget | The native media API requires an installed package on the full app screen. |

Runtime 3 includes these operations alongside the [host UI operations](native-host-ui-bridge.md).
Runtime 4 includes them alongside the host UI and [data operations](native-data-bridge.md).
A runtime 3 or 4 package that declares any media operation follows the same rules as runtime 2.

## Manifest

This example targets OpenMiniApp for Android 1.1.0. The publisher validates Runtime 2 manifests.
Use a compatible test host and a signed test catalog to exercise the native calls. A Runtime 2
listing installs only where `minimumHostVersion` and `hosts` allow it.

```json
{
  "executionMode": "packaged-web",
  "entry": "index.html",
  "runtime": 2,
  "offline": "full",
  "network": [],
  "hosts": ["openminiapp-android"],
  "minimumHostVersion": "8.14.1",
  "hostVersions": { "openminiapp-android": "1.1.0" },
  "permissions": ["media.pick", "image.resize", "media.preview", "media.saveToLibrary", "share.open"]
}
```

Declare only the operations the package uses. The signed listing and installed manifest must agree
on runtime and permissions. Runtime 2 packages omit the widget entry and run offline. Android
uses `hostVersions["openminiapp-android"]`. For a future approved Snapnote release, add
`snapnote-ios` to `hosts` and use the minimum compatible release in both
`minimumHostVersion` and `hostVersions["snapnote-ios"]`.

## Calling the API

Use `window.SnapnoteMiniApp` directly. The kit's `host` wrapper supplies lifecycle calls and
formatting preferences. The injected `capabilities` array is frozen and reports which declared
operations the current host build and device offer. Capability detection is per operation.

Call `ready()` after rendering the page. Call `media.pick()`, `media.preview()`,
`media.saveToLibrary()`, and `share.open()` directly from a user action. An asynchronous step
can consume the gesture. Provide a separate button for gallery export or sharing an edited result.
The native host asks for consent before media import, gallery export, and sharing.

In an external module, register this handler on a button with ID `pick-photo` and render the
selected file's details in an element with ID `status`.

```js
const native = window.SnapnoteMiniApp;
const pickButton = document.querySelector('#pick-photo');
const status = document.querySelector('#status');
const supported = native?.capabilities?.includes('media.pick') ?? false;

pickButton.disabled = !supported;
if (!supported) status.textContent = 'Photo selection needs a compatible native host.';

pickButton.addEventListener('click', async () => {
  if (!supported) return;
  const result = await native.media.pick({ types: ['image'], limit: 1 });
  if (result.status === 'ok') {
    const { width, height, fileHandle } = result.value[0];
    status.textContent = `Selected ${width} × ${height} photo.`;
    await native.media.release({ file: fileHandle });
  } else if (result.status !== 'cancelled') {
    status.textContent = 'Could not select a photo.';
  }
});

native?.ready();
```

## Operations

Here `native` is `window.SnapnoteMiniApp`. Each API takes an argument object. Where supported,
pass the edit options as the second argument.

| Manifest permission | Call | Value on success |
| --- | --- | --- |
| `media.pick` | `native.media.pick({ types, limit })`. Pass `["image"]`, `["video"]`, or both. `limit` is an integer from 1 to 5 and defaults to 1. | Array of file descriptors from the system picker. |
| `media.preview` | `native.media.preview({ file })`. Opens a native preview for the selected or generated item. | Empty object after presentation and dismissal. |
| `image.resize` | `native.image.resize({ file, maxWidth, maxHeight, format, quality }, { signal })`. Bounds are integer pixels from 1 to 4,096. The output keeps its aspect ratio and avoids upscaling. | New JPEG or PNG descriptor. |
| `image.convert` | `native.image.convert({ file, format, quality }, { signal })`. Re-encodes the image at its current dimensions, up to 4,096 pixels on either edge. | New JPEG or PNG descriptor. |
| `video.trim` | `native.video.trim({ file, startMs, endMs }, { signal, onProgress })`. Pass integer offsets with `0 <= startMs < endMs <= durationMs`. | New MP4 descriptor. The source file remains available for further edits. |
| `media.saveToLibrary` | `native.media.saveToLibrary({ file })`. Requires a generated media file. Uses add-only Photos access on iOS and Android MediaStore on API 29 or later. | Empty object after creating a gallery item. |
| `share.open` | `native.share.open({ text, files })`. Pass nonblank text, up to five file handles, or both. Text is limited to 4,000 UTF-16 code units. | Empty object on Android share-sheet launch or iOS dismissal. Delivery is determined by the receiving app. |
| Runtime 2 built-in | `native.media.release({ file })`. Deletes the temporary file for that handle. | Empty object after cleanup. |

Image options are `format: "jpeg" | "png"` (default `"jpeg"`) and integer JPEG quality from
`1` to `100` (default `90`). Each `file` or element in `files` is a descriptor's opaque
`fileHandle` string. Descriptors also contain `mimeType`, `sizeBytes`, `width`, and `height`.
Videos include `durationMs`.

Keep handles in memory. They belong to the active mini-app document and expire when it reloads
or closes. Release unused sources and generated results to free temporary storage.
`media.release` requires the Runtime 2 media API and is omitted from `permissions` and
`capabilities`. Check for `native?.media?.release` before calling it.

Picker access is scoped to selected items. Android can fall back to the system file picker.
Each descriptor contains only the listed metadata and handle. Selecting media grants access to
those items for this session.

Runtime 4 adds the system camera (`camera.capture`, which returns a descriptor like `media.pick`) and
`media.read`, which hands the app an image's pixels as base64. Both follow the media rules on this
page. See [Camera and photo data](native-data-bridge.md#camera-and-photo-data). Runtime 5 adds
`text.recognize` (text from an image handle) and `scanner.scanDocument` (a PDF handle), which follow
the same rules, and location in the [native device bridge](native-device-bridge.md). Runtime 6 adds
`files.pick` (existing files as handles), `audio.record` (a visible recording screen returning an
audio handle) and `audio.transcribe` (on-device text from an audio handle), which follow the same
rules, in the [native input bridge](native-input-bridge.md). Broader gallery access remains a
proposal in the [native bridge roadmap](native-bridge-todo.md).

## Results and limits

Each operation resolves a Promise with `status`, a `value` on success, and an optional `code`.

| Status | Meaning |
| --- | --- |
| `ok` | The requested operation produced the value described above. |
| `cancelled` | The picker closed without a selection or an edit was cancelled. |
| `denied` | Consent or OS access was declined, or a foreground user action is required. |
| `unsupported` | The package, host build, or device lacks the operation. |
| `error` | An input, storage, or processing error. Example codes include `not_ready`, `invalid_handle`, `unsupported_format`, and `busy`. |

Pass an `AbortSignal` to image or video edits to cancel them. The optional video `onProgress`
callback receives whole percentages from 1 to 99 when available. The final result signals completion.
Await requests sequentially. The host processes one native request at a time.

Limits are 96 MiB per file, 192 MiB across 12 live handles, 48 megapixels per source image,
and two minutes per video. A video frame can have at most 8,294,400 pixels and a maximum
edge of 3,840 pixels. Supported imports depend on device decoding, with JPEG, PNG, WebP,
HEIC/HEIF, MP4, and MOV as common inputs. Animated images are outside this version.

Generated images are re-encoded without source metadata. Both hosts reject generated video when
they detect retained location metadata. Original files keep their metadata when shared, and the
host asks for confirmation. Android grants the receiving app read-only access to the selected
share copies and cleans up expired copies after 24 hours at the next launch or share.

## Browser fallback

Use a standard file input with `accept="image/*,video/*"` for browser selection and object URLs
for local previews. Both hosts also honor `<input type="file">` in every runtime, without a declared
permission: Snapnote shows the iOS photo, camera, and file menu, and OpenMiniApp opens the Android
system picker. The page receives only the files the person chose. Revoke object URLs after use. Offer downloads of results that the browser can
generate. Check `navigator.canShare({ files })` before offering file sharing.

[Apple Photos Picker](https://developer.apple.com/documentation/photokit/selecting-photos-and-videos-in-ios) ·
[Android Photo Picker](https://developer.android.com/training/data-storage/shared/photo-picker) ·
[Android MediaStore](https://developer.android.com/training/data-storage/shared/media)
