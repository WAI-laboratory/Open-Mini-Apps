# Mini-app analytics

## Collect an event

`POST /api/mini-apps/v1/events` takes a JSON object with four strings.

```json
{"appId":"com.sobabear.units","version":"1.1.0","host":"web","event":"browser_open_clicked"}
```

| Host | Event | Trigger |
| --- | --- | --- |
| `web` | `app_card_clicked` | A visitor clicks a directory card. |
| `web` | `browser_open_clicked` | A visitor clicks **Open in browser** on the app's page. |
| `snapnote-ios`, `openminiapp-android` | `app_detail_viewed` | The host shows the detail screen with a known version. |
| `snapnote-ios`, `openminiapp-android` | `install_completed` | The host finishes committing a mini-app with no existing registry entry. An install after uninstalling can count again. |
| `snapnote-ios`, `openminiapp-android` | `update_completed`, `repair_completed` | The host commits a new version, or replaces a missing or same-version install. |

The path accepts published app/version pairs. A successful request returns `204`. The browser also
receives `204` when a Global Privacy Control or Do Not Track signal suppresses collection. Invalid
events receive `400`, oversized requests with a declared length receive `413`, and rate-limited
requests receive `429`. Browser events require a same-origin request. All event delivery is best effort.
These counts describe events and requests. They cannot establish unique users or prove that a caller
is a genuine copy of a host app.

Only the four JSON fields and the Analytics Engine timestamp are written to the dataset. The rate
limiter uses the connection address supplied by Cloudflare. Browser collection omits cookies and
referrers. Signed mini-app packages and the JavaScript bridge have no analytics code.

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
- Each source reports `ok`, `not_configured`, or `unavailable`. A successful source can be read when
  the other is unavailable. If both are unavailable or unconfigured, the API returns `503` with
  both statuses. Analytics Engine creates the dataset on the first write.

Cloudflare may sample both sources. The event query weights samples by `_sample_interval`.
Browser HTTP launch requests can overlap with browser click events. Use the two metrics independently.
Analytics Engine retains events for [three months](https://developers.cloudflare.com/analytics/analytics-engine/limits/).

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
