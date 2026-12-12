# Mini-app analytics

## Collect an event

`POST /api/mini-apps/v1/events` takes a JSON object with four required strings and
an optional fifth, `section`.

```json
{"appId":"com.sobabear.units","version":"1.1.0","host":"web","event":"browser_open_clicked"}
{"appId":"com.sobabear.units","version":"1.1.0","host":"web","event":"app_card_clicked","section":"trending"}
```

| Host | Event | Trigger |
| --- | --- | --- |
| `web` | `app_card_clicked` | A visitor clicks a directory card. |
| `web` | `browser_open_clicked` | A visitor clicks **Open in browser** on the app's page. |
| `snapnote-ios`, `openminiapp-android` | `app_detail_viewed` | The host shows the detail screen with a known version. |
| `snapnote-ios`, `openminiapp-android` | `install_completed` | The host finishes committing a mini-app with no existing registry entry. An install after uninstalling can count again. |
| `snapnote-ios`, `openminiapp-android` | `update_completed`, `repair_completed` | The host commits a new version, or replaces a missing or same-version install. |

An optional fifth string, `section`, records where a person found the app. Accepted values are
`all`, `featured`, `trending`, `popular`, `new`, `recommended`, `related`, `search`, `category` and
`installed`. Four-field events from hosts that do not send it remain valid. The directory sends it
for cards cloned into a discovery row.

The path accepts published app/version pairs. A successful request returns `204`. The browser also
receives `204` when a Global Privacy Control or Do Not Track signal suppresses collection. Invalid
events receive `400`, oversized requests with a declared length receive `413`, and rate-limited
requests receive `429`. Browser events require a same-origin request. All event delivery is best effort.
These counts describe events and requests. They cannot establish unique users or prove that a caller
is a genuine copy of a host app.

Only the four required JSON fields, the optional `section`, and the Analytics Engine timestamp are
written to the dataset. The rate limiter uses the connection address supplied by Cloudflare. Browser
collection omits cookies and referrers. Signed mini-app packages and the JavaScript bridge have no
analytics code.

## Read aggregate stats

`GET /api/mini-apps/v1/stats?days=7` accepts `7` or `30` and requires an operator bearer token.
The response includes inclusive `from` and exclusive `to` timestamps in UTC and a list of apps.

- `traffic.rows` contains per-app `detailRequests`, `browserLaunchRequests`, `zipRequests`, and
  `zipRequestsByVersion` from Cloudflare's zone HTTP analytics. Counts include successful browser
  and host requests reaching Cloudflare, including cache hits, bots, re-downloads and retries.
  Client-side cache hits are invisible. ZIP counts use status `200` and exclude `HEAD` and partial
  responses. A ZIP request does not prove that the client received or installed the file.
- `events.rows` contains grouped `appId`, `version`, `host`, `event`, and `count` from Workers Analytics
  Engine. Collection starts after deployment for the web, and after host build enablement for native.
- `sections.rows` contains grouped `appId`, `event`, `section`, and `count` for events that carried a
  section. It shows which discovery row or store section led to a click or install.
- Each source reports `ok`, `not_configured`, or `unavailable`. A successful source can be read when
  the others are unavailable. If all are unavailable or unconfigured, the API returns `503` with
  each status. Analytics Engine creates the dataset on the first write.

Cloudflare may sample both sources. The event query weights samples by `_sample_interval`.
Browser HTTP launch requests can overlap with browser click events. Use the two metrics independently.
Analytics Engine retains events for [three months](https://developers.cloudflare.com/analytics/analytics-engine/limits/).

## Read discovery data

`GET /api/mini-apps/v1/discover` is public, cached and unsigned. It returns app ids and slugs for
store sections; it never returns install counts or user data. The app arrays below are shortened
for readability.

```json
{
  "schemaVersion": 1,
  "generatedAt": "2026-12-11T04:00:00.000Z",
  "status": "ok",
  "windows": {
    "week":  { "from": "2026-12-04T04:00:00.000Z", "to": "2026-12-11T04:00:00.000Z" },
    "month": { "from": "2026-11-11T04:00:00.000Z", "to": "2026-12-11T04:00:00.000Z" }
  },
  "sections": [
    { "id": "featured", "window": null,    "basis": "editorial",         "apps": [{ "id": "com.sobabear.units", "slug": "units" }] },
    { "id": "trending", "window": "week",  "basis": "native_installs",   "apps": [{ "id": "com.sobabear.units", "slug": "units" }] },
    { "id": "popular",  "window": "month", "basis": "native_installs",   "apps": [{ "id": "com.sobabear.units", "slug": "units" }] },
    { "id": "new",      "window": null,    "basis": "first_published_at", "apps": [{ "id": "com.sobabear.units", "slug": "units" }] }
  ]
}
```

- `trending` counts `install_completed` events from native hosts in the last 7 days; `popular` uses
  the last 30 days. `app_detail_viewed` breaks ties. Updates and repairs are not popularity.
- Each ranked section needs at least three apps with at least three installs in its window. Until
  then the section is omitted and `status` is `insufficient_data`.
- Ranked sections return up to five apps, with at most two from one category, so one large category
  does not fill the list.
- `new` uses the app's first published release in the last 14 days, not its latest update. It excludes
  apps already in `featured`, `trending` or `popular`.
- `featured` comes from `site.config.json` → `discover.featured` (up to three app ids). Unknown or
  unpublished ids are ignored.
- `status` is `ok` (at least one ranked section), `insufficient_data` (analytics worked, too few
  installs), or `unavailable` (analytics is not configured or failed). `featured` and `new` can still
  be present in the last case.
- Responses are cached for 5 minutes at the edge (10 minutes shared) and 1 minute when rankings are
  unavailable. The endpoint sends CORS `*`, no cookies and no credentials.

**Clients must intersect these ids with the signed catalog.** The response is advisory and cannot
make an app installable. Unknown ids are ignored, and a missing or offline response falls back to the
catalog. Ranking is deliberately kept out of the catalog: a ranking change must not need a new
`sequence`, a re-sign, or a full catalog download.

**Native analytics must be enabled.** Both host builds default their analytics switch to off (see
below). Until a shipped build enables it, the endpoint has no native installs and reports
`insufficient_data`; only `featured` and `new` appear.

## Set up the Worker

1. Deploy the Worker from `main`. Wrangler declares the `miniapp_events_v1` dataset and the rate limiter.
2. In the Worker's **Settings → Variables and Secrets**, register all four values below using the
   **Secret** type. This also keeps the account and zone IDs configured across Wrangler deploys.
   [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
3. Set `MINIAPP_ACCOUNT_ID` and `MINIAPP_ZONE_ID` to the Cloudflare account and the `sobabear.com` zone IDs.
   Set `MINIAPP_ANALYTICS_TOKEN` to a Cloudflare token scoped to this account and zone with
   **Account Analytics Read** and **Zone Analytics Read**. Set `MINIAPP_STATS_TOKEN` to a separate randomly
   generated, high-entropy secret for operator requests. Keep both tokens out of GitHub, browser code
   and native builds. [Cloudflare analytics token setup](https://developers.cloudflare.com/analytics/graphql-api/getting-started/authentication/api-token-auth/)
4. Open the directory and click an app card. After Cloudflare ingests the event, query the report
   with your operator token set in the shell.

```sh
curl --silent --show-error \
  --header "Authorization: Bearer $MINIAPP_STATS_TOKEN" \
  'https://sobabear.com/api/mini-apps/v1/stats?days=7'
```

## Enable the native host clients

The iOS and Android build switches default to off. Review the host's disclosures and applicable
consent settings before enabling collection in a distributed build.

- Snapnote sets the Boolean `MiniAppAnalyticsEnabled` in the host's Info.plist.
- OpenMiniApp sets the Gradle property `miniAppAnalyticsEnabled=true`, for example via
  `-PminiAppAnalyticsEnabled=true` on the chosen build.

The clients send the same four fields from the host. Delivery is online-only. The analytics payload
is independent of the content a user enters into a mini-app or the media it handles.
