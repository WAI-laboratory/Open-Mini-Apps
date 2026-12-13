# Native host UI bridge

Runtime 3 lets an installed mini-app use its native host's screen, navigation bar, dialogs, and
system apps: keep the screen awake, set brightness, lock orientation, set the title and menu,
show a back button, confirm before closing, show native action sheets, popups, and toasts, open
the phone, messages, or email app, and copy text. It also delivers `pause`, `resume`, `back`,
and `menu` events. None of these operations reads personal data, so they do not carry the
media rules: a runtime 3 app without media operations can use the network and have a widget.

Runtime 3 includes the [Runtime 2 media operations](native-media-bridge.md). A runtime 3 app
that declares any media operation follows the media rules as well.

Runtime 4 includes these operations and adds the [native data bridge](native-data-bridge.md):
saving and opening generated files, composing a share, haptics, clipboard reads, and app-scoped
local or secure storage. Hosts that implement runtime 4 also implement runtime 3.

| Environment | Availability |
| --- | --- |
| [OpenMiniApp for Android](https://play.google.com/store/apps/details?id=com.sobabear.openminiapp) | Version 1.2.0 implements Runtime 3. |
| Snapnote for iOS | Snapnote 8.14.1 and later implement it; 8.15.0 has been on the App Store since 2026-12-11. A released build offers only the operations its approved-capability list (`MiniAppApprovedCapabilities`) enables, so a Runtime 3 app shows as needing an update until they are enabled. |
| Browser or Snapnote Explore widget | The bridge requires an installed package on the full app screen. A widget page gets Runtime 1 context. |

## Manifest

```json
{
  "executionMode": "packaged-web",
  "entry": "index.html",
  "runtime": 3,
  "offline": "full",
  "network": [],
  "hosts": ["openminiapp-android", "snapnote-ios"],
  "minimumHostVersion": "8.14.1",
  "hostVersions": { "openminiapp-android": "1.2.0" },
  "permissions": ["screen.keepAwake", "ui.navigation", "ui.dialogs"]
}
```

- `hosts` must name the hosts explicitly, and `minimumHostVersion` must be `8.14.1` or later,
  as in Runtime 2. Hosts that do not implement Runtime 3 show the app as needing an update.
- `permissions` lists the operations the package uses, from the table below and the
  [media operations](native-media-bridge.md#operations), without repeats. The signed listing and
  the installed manifest must agree.
- Without a media operation, `offline`, `network`, and `widget` follow the usual rules
  (Units-style `partial` apps with a declared origin are fine). With one, the package must be
  `offline: "full"`, declare no `network` origins, and omit `widget`.
- `"permissions": []` is valid: the app gets the events and nothing else.

## Calling the API

Use `window.SnapnoteMiniApp` directly. `capabilities` is a frozen array of the declared
operations that the current host build offers. Check the permission name before showing a
control. Every call returns a Promise and never throws; on unsupported hosts it resolves with
`{ status: "unsupported" }`. In the browser, `window.SnapnoteMiniApp` is undefined, so use web
fallbacks.

```js
const native = window.SnapnoteMiniApp;
const can = (permission) => native?.capabilities?.includes(permission) ?? false;

const startTimer = async () => {
  if (can('screen.keepAwake')) await native.screen.keepAwake({ enabled: true });
  if (can('ui.navigation')) await native.ui.setCloseConfirmation({ enabled: true });
};

if (can('ui.navigation')) {
  native.ui.setMenu({ items: [{ id: 'reset', title: 'Reset', destructive: true }] });
  native.on('menu', async ({ id }) => {
    if (id !== 'reset') return;
    const answer = await native.ui.showPopup({
      message: 'Reset the timer?',
      buttons: [{ id: 'cancel', title: 'Cancel', style: 'cancel' }, { id: 'reset', title: 'Reset', style: 'destructive' }],
    });
    if (answer.status === 'ok' && answer.value.id === 'reset') resetTimer();
  });
}

native?.ready();
```

## Operations

Here `native` is `window.SnapnoteMiniApp`. Each call takes one argument object; calls marked
"none" take no argument. Text limits count UTF-16 code units after trimming; control characters
are refused, and line breaks are allowed only where noted. An `id` is 1–64 characters from
`A–Z a–z 0–9 _ -`, unique within its list.

| Permission | Call | Value on success |
| --- | --- | --- |
| `screen.keepAwake` | `native.screen.keepAwake({ enabled })`. `enabled` is a boolean. | `{}` |
| `screen.brightness` | `native.screen.setBrightness({ value })` with a number from `0` to `1`. `native.screen.resetBrightness()` (none) returns to the system level. | `{}` |
| `screen.orientation` | `native.screen.lockOrientation({ orientation })` with `"portrait"` or `"landscape"`. `native.screen.unlockOrientation()` (none). | `{}` |
| `ui.navigation` | `native.ui.setTitle({ title })`: up to 64, no line breaks; `null` or blank restores the app's name. | `{}` |
| `ui.navigation` | `native.ui.setMenu({ items })`: up to 5 `{ id, title, destructive? }` items, titles up to 40. `[]` removes them. The host lists them above its own menu items and sends a `menu` event. | `{}` |
| `ui.navigation` | `native.ui.setBackButton({ visible })`: shows a back button next to Close. Taps, and the Android back gesture, send a `back` event instead of closing the app. | `{}` |
| `ui.navigation` | `native.ui.setCloseConfirmation({ enabled })`: the host's Close button (and the Android back gesture without a back button) asks "Close <app>? Changes you haven't saved may be lost." | `{}` |
| `ui.dialogs` | `native.ui.showActionSheet({ title?, message?, options })`: `title` up to 64, `message` up to 256 with line breaks, 1–8 `{ id, title, style? }` options, titles up to 64, `style` `"default"` or `"destructive"`. The host adds Cancel. | `{ id }` of the chosen option, or `cancelled` |
| `ui.dialogs` | `native.ui.showPopup({ title?, message, buttons })`: `title` up to 64 (the app's name when omitted), `message` 1–1,024 with line breaks, 1–3 `{ id, title, style? }` buttons with `style` `"default"`, `"cancel"` (at most one), or `"destructive"`. | `{ id }` of the pressed button. Without a cancel button the popup can only be closed with a button. |
| `ui.dialogs` | `native.ui.showToast({ message })`: 1–200 with line breaks, shown for about two seconds. | `{}` |
| `links.compose` | `native.links.open({ url })`: a `tel:`, `sms:`, or `mailto:` URL of 5–2,048 characters, without spaces. Opens the dialer (it never places a call), Messages, or the email app with the fields filled in. Call it from a user action. | `{}` once the system app opens |
| `clipboard.write` | `native.clipboard.writeText({ text })`: up to 50,000. Call it from a user action. iOS shows a "Copied" toast. Android 13 and later show the system's confirmation; older versions show a toast. | `{}` |

Only one dialog shows at a time; a second request while one is open returns `busy`. Dialogs,
links, and the clipboard need the app on screen with nothing presented over it
(`foreground_required` otherwise). With `links.compose`, a tapped `<a href="tel:…">`,
`sms:`, or `mailto:` link opens the same way.

## Events

```js
const stop = native.on('pause', () => saveDraft());
// later: stop();
```

`native.on(name, listener)` registers a listener and returns a function that removes it. An
unknown name throws a `TypeError`. Listeners receive a frozen object with `type` and, for
`menu`, `id`.

| Event | When |
| --- | --- |
| `pause` | The host app went to the background (iOS) or the runtime screen stopped (Android). |
| `resume` | The screen is back after a `pause`. |
| `back` | The back button from `ui.setBackButton` was tapped, or the Android back gesture while it shows. |
| `menu` | An item from `ui.setMenu` was chosen. The event carries its `id`. |

`pause` and `resume` reach every Runtime 3 app. `back` and `menu` need `ui.navigation`.

## Results and lifetime

Results use the [media bridge's statuses](native-media-bridge.md#results-and-limits): `ok` with
a `value`, `cancelled`, `denied` (with `user_action_required` or `foreground_required`),
`unsupported`, or `error` with a `code` such as `invalid_argument`, `busy`, or `unavailable`
(no app can open the link).

Everything an app sets ends with its document. When the page loads again, or the app closes,
the host restores the title, menu, back button, close confirmation, orientation, brightness,
and keep-awake state. iOS also restores brightness and keep-awake while Snapnote is in the
background and applies them again on `resume`; on Android they are window settings that end
when the screen is not visible.

## User actions and consent

The JavaScript wrapper returns `denied` with `user_action_required` for `links.open` and
`clipboard.writeText` when `navigator.userActivation.isActive` is false. Android also records
taps on the WebView itself: without a recent tap it asks first ("Open Phone?", "Copy text to the
clipboard?") and backs off after each refusal, like the media prompts. On iOS the visible
result (the system app opening, the "Copied" toast) shows the person what happened.

## Browser fallback

| Operation | Web fallback |
| --- | --- |
| Keep awake | `navigator.wakeLock.request('screen')` where available |
| Dialogs | `confirm()`, or the page's own sheet |
| Links | A plain `<a href="tel:…">` link (hosts without `links.compose` ignore it) |
| Clipboard | `copyText(text)` in `kit.js`, which uses the Clipboard API |
| Title and menu | The page's own header |
| `pause` / `resume` | `document.addEventListener('visibilitychange', …)` |

Related: [Telegram Mini Apps](https://core.telegram.org/bots/webapps) ·
[Apps in Toss SDK](https://developers-apps-in-toss.toss.im/) ·
[WeChat Mini Program APIs](https://developers.weixin.qq.com/miniprogram/en/dev/api/)
