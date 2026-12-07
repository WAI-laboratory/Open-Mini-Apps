# FX Board

A multi-currency reference-rate board for Open Mini Apps. One amount is edited in
any currency and up to seven other currencies update at once. It also shows a
historical chart, converts a past date, estimates a percentage markup plus a
fixed fee, and keeps the last rates on the device for offline use.

## Data source

- [Frankfurter v2](https://frankfurter.dev): free, no API key, CORS `*`, no
  quotas (abuse-protected), caching encouraged, commercial use allowed. The v1
  API is deprecated; FX Board uses v2.
- The app uses **daily reference rates**, not live market, card, or bank rates.
  It labels the rate date and the last successful sync.
- `/v2/currencies` returns fiat currencies plus crypto and metals. FX Board
  keeps `type === "currency"` only; there is no crypto or trading UI.
- Historical rows are blended across providers. On a weekend the API may label
  a row with the requested date while most providers last observed on the
  previous business day. The date converter shows the **mode of the provider
  observation dates** when it differs, rather than presenting the requested
  date as the observation date.
- Charts use `group=week` for 3M/1Y and `group=month` for 5Y to bound the number
  of points.

## Network and caching

- Preferred path in a host: `GET /api/mini-apps/v1/currency/currencies` and
  `GET /api/mini-apps/v1/currency/rates` on `sobabear.com`, when the companion
  cache route is deployed.
- Web/preview fallback: `https://api.frankfurter.dev/v2` directly. The provider
  tries the host cache first inside a host and the public API first on the web,
  and falls back between them when the first path is unavailable.
- The companion Worker route sets a descriptive `User-Agent` and edge-caches
  currencies and historical series for a day, latest rates for an hour. It is
  reviewed separately as a platform change; until it is deployed the app uses
  the direct API.
- The app caches the currency list, latest rates, chart series and historical
  conversions in IndexedDB. Latest rates are reused for up to one hour; offline
  conversions use the cached table with a visible offline badge.
- `network` declares both origins. OpenMiniApp 1.3.1 adds the
  `/api/mini-apps/v1/currency/*` paths to its host allowlist; the manifest
  requires that version so older Android builds show "needs an update" instead
  of failing network calls. The web and Snapnote direct fallback works without
  the host cache.

## Privacy

Selected currencies, favorites, fees and cached rates stay in this app's
IndexedDB. No account, analytics, personal data or API key is involved. The
public API queries are anonymous reference-rate requests.

## Attribution

Exchange rates: Frankfurter (frankfurter.dev). The project does not require
credit, but the footer includes it. Provider-specific endpoints, if added later,
carry the underlying provider's terms.

## Known limitations

- Fiat currencies only; no crypto, metals, trading, portfolio or payments.
- The fee model is an estimate: percentage markup plus a fixed fee in the
  current base currency. It is not a bank or card quote.
- Frankfurter is a blended reference feed without an SLA; cached data can be a
  few hours old. The UI always shows the rate date and sync age.
- The public catalog currently serves Runtime 1. A host build that allows the
  companion currency endpoint is required for the cached host path on Android.
- This app has no lint or TypeScript build. The repository runs Jest, browser
  tests and the package build; pure FX logic and the provider normalizers are
  covered by `test/apps/fx-board.test.ts`. The companion Worker route has its
  own tests under `test/currency.test.ts`.
