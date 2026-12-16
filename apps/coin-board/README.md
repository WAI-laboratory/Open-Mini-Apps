# Coin Board

**A live crypto price board with a fiat–crypto converter.**

Coin Board is for anyone checking crypto prices and converting between coins and everyday
currencies. It shows up to twelve coins with live USD market prices, 24-hour change and a
24-hour range marker, lets the reader switch the quote currency among common fiat currencies,
and converts any amount between a coin and a fiat currency in either direction.

It is an **information tool, not a trading service, exchange, or investment advice.** There are
no accounts, orders, wallets, watchlists synced to a server, charts with forecasts, or price
alerts.

## What it does

- **Board tab**: live prices for a selectable set of 14 coins (default 8: BTC, ETH, XRP, SOL,
  DOGE, ADA, LINK, LTC), 24-hour percentage change, 24-hour low/high range bar, and a quote
  currency selector (USD by default, or the device's local currency from `host.currency` /
  `host.region`, e.g. KRW on a Korean device).
- **Edit sheet**: choose which coins appear, up to 12, with at least one kept on the board.
- **Convert tab**: type an amount, choose any supported coin or fiat currency on each side,
  swap sides, and read the converted amount, the unit rate, and the inverse rate. Tapping a coin
  row on the board opens the converter with that coin and the board's quote currency.
- **Asset picker**: a searchable bottom sheet with separate Crypto and Fiat sections; tapping an
  asset selects it immediately, and picking the asset already on the other side swaps the pair.
- **Refresh and offline**: prices refresh every 30 seconds while the page is visible, plus a
  manual refresh button and refresh on foreground/online events. The last prices, fiat rates,
  selected coins, quote currency and converter pair stay in IndexedDB, so the board and
  converter still work offline with a visible saved/offline status.

## Data sources

| Source | Used for | Authentication | Policy / limits |
| --- | --- | --- | --- |
| [Kraken public Ticker](https://docs.kraken.com/api/docs/rest-api/get-ticker-information) | Coin prices, 24-hour open/high/low/volume | None | Public market-data endpoint, no key, CORS allowed. One request per refresh for all supported pairs. |
| [Frankfurter v2](https://frankfurter.dev) | Fiat currency list and USD-based reference rates | None | Free, no key, CORS `*`. Daily reference rates, not live card or bank rates. |
| `sobabear.com` Worker routes | Edge-cached proxies for the two sources above | None | `GET /api/mini-apps/v1/crypto/tickers?symbols=…` and the existing `/api/mini-apps/v1/currency/*` routes. |

Coins are paired with USD on Kraken (`BTC` → `XBTUSD`, `DOGE` → `XDGUSD`, …). The exact map is in
`src/markets.js` and `worker/crypto.js`; both are checked against each other in Jest so they
cannot drift silently. Rates are computed through USD: a coin's USD price comes from Kraken, and
a fiat's USD value comes from Frankfurter's USD-based rows, so coin–coin and fiat–fiat cross
rates work without extra endpoints.

There are **no API keys, accounts, paid plans or personal data**. That is why the board uses
Kraken and Frankfurter rather than key-required services such as CoinGecko or CoinMarketCap.
Checked but not used: Binance and Upbit (region-blocked or not US-first), Coinbase (single-product
requests), and any service that requires a client-visible API key.

## Network and caching

- Preferred path inside a host: `GET /api/mini-apps/v1/crypto/tickers?symbols=…` and
  `GET /api/mini-apps/v1/currency/*` on `sobabear.com`, when the companion Worker routes are
  deployed.
- Web/preview path: Kraken and Frankfurter directly. The provider tries the direct source first
  on the web and the proxy first inside a host, and falls back to the other path on network,
  proxy, server or bad-response errors. It does not retry on rate limits or invalid input.
- Edge caching: crypto tickers for 30 seconds at the edge (10 seconds browser max-age,
  60 seconds stale-while-revalidate); Frankfurter currencies/rates use the existing currency
  route cache (one hour for latest rates, one day for the list).
- The app stores `settings`, `coins`, `converter`, `prices` and `fiat` in IndexedDB
  (`openStore({ schema: 1, keys: [...] })`). Prices are reused for up to 25 seconds when the app
  reopens; saved prices and rates remain available indefinitely for offline use and are labelled
  with their age.
- Host compatibility: the manifest lists `snapnote-ios` because OpenMiniApp's current network
  allowlist does not include the new `/api/mini-apps/v1/crypto/*` route or the direct Kraken and
  Frankfurter origins. Once OpenMiniApp allowlists the crypto route, the `hosts` restriction can
  be removed (with a suitable Android minimum host version, as FX Board does for its currency
  route). The browser copy on the website is unaffected.

## Privacy

Selected coins, quote currency, converter pair, amount and cached prices stay in this app's
IndexedDB. No account, analytics, ads, personal data or API key is involved. Requests to
Kraken, Frankfurter and sobabear.com are anonymous public market-data requests; no personal
data is sent.

## Attribution

- Crypto prices: Kraken public market data (`api.kraken.com`).
- Fiat reference rates: Frankfurter (`frankfurter.dev`), sourced from central banks.
- Both are credited in the app footer note. The app is informational and labels the data as such.

## Known limitations

- Kraken Ticker rows are USD pairs only; coins outside the curated 14-symbol list are not
  offered, and there is no coin search over Kraken's full catalogue.
- Fiat rates are daily reference rates and may lag real-time card, bank or exchange rates by a
  day or more; crypto prices are last-trade prices with up to the edge-cache age.
- No price charts, alerts, trading, wallets, fees model, or historical conversions. FX Board
  covers historical fiat charts.
- The apps' JSDoc comments and tests cover the pure market logic, provider fallbacks and the
  Worker route (`test/apps/coin-board.test.ts`, `test/crypto.test.ts`). Shared browser flow tests
  are added by a maintainer in the shared files.
