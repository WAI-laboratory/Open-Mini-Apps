# Sound Finder

Search Freesound effects through Openverse, listen to a preview, and copy a
ready-to-paste credit. For video editors, podcasters, game makers and students
who need a sound quickly and want the license terms attached.

## Data and network

- **Search:** `https://api.openverse.org/v1/audio/` with `source=freesound` and
  a license filter. Anonymous requests are limited to 100/minute and
  1,000/day; the app shows a rate-limit message on HTTP 429.
- **Preview:** the HQ or LQ MP3 on `https://cdn.freesound.org`. Previews are
  fetched only after a tap, held in memory as a Blob, and never written to
  storage. HQ previews above 6 MB fall back to the smaller LQ file.
- **Local data:** the first page of up to eight recent searches is stored in
  IndexedDB. The app does not send saved data anywhere.
- No API keys, accounts, analytics or ads. Search terms and license filters go
  to Openverse; Freesound serves the preview.

The runtime CSP allows `blob:` media but not the CDN in `media-src`, so the app
uses `fetch()` + `ObjectURL` rather than pointing `<audio>` at the CDN.

## Licenses and attribution

`All licenses` covers the CC0, PDM, CC BY variants and the legacy Freesound
Sampling+ licenses. `CC0 and public domain` narrows the list to CC0 and PDM.
License chips link to the Creative Commons terms.

Copy credit uses Openverse's attribution string and appends the Freesound source
page when it is missing. If Openverse has no attribution string, the app builds
one from the title, creator, license and license URL. The footer reminds people
that NC means noncommercial use only, ND means no derivatives, and the source
page is the final authority.

## Host compatibility

- Runtime 1, Snapnote 8.14.0 or later.
- Version 1.0.0 is **Snapnote-only** (`"hosts": ["snapnote-ios"]`). OpenMiniApp's
  current host allowlist does not include the Openverse and Freesound origins,
  so an Android listing would install an app whose search cannot reach the
  network. Once the host team allowlists the origins (or a Worker proxy path),
  add `"openminiapp-android"` to `hosts`; the contract lets that listing field
  change without a new package version. If a future version needs a newer
  Android build, add `"hostVersions": { "openminiapp-android": "<version>" }`
  before publishing it.
- iOS audio autoplay after an async preview fetch should be checked on a real
  device; the native audio controls remain available if autoplay is refused.

## Development

```bash
npm run miniapps -- preview sound-finder
npx jest test/apps/sound-finder.test.ts --runInBand
npm run miniapps -- build sound-finder
npm run miniapps -- screenshots sound-finder
```

The screenshot script mocks Openverse, resets the app's IndexedDB before each
shot, and seeds a recent search so light and dark screenshots are reproducible.
