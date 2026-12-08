# Earth Live

**A map-first monitor for recent earthquakes and natural events around the world.**

Earth Live is for anyone following hazards at a global scale: students, map nerds, travelers,
journalists checking a region, or people who want to see what the planet has been doing in the last
day. It combines the USGS earthquake catalogue with NASA EONET's wildfire, volcano, storm, flood,
ice and climate reports, puts both on one map, and keeps a link to the agency that published each
event.

It is an **informational visualization, not an emergency warning, alert or evacuation service.**
It does not predict events and it does not send notifications.

## What it does

- A full-screen MapLibre map with clustered markers for earthquakes, wildfires, volcanoes, severe
  storms, floods, ice and snow, climate extremes and other EONET categories.
- 24-hour, 7-day, 30-day and custom UTC date ranges (up to one year).
- Category, approximate region and earthquake-magnitude filters, plus a map-synchronized "In view"
  mode.
- A chronological feed grouped by local day, with search for countries, 170 major cities and events.
- An event sheet with source measurements, status, timestamps, coordinates, source agencies and the
  official report link. Missing values say "Not reported" instead of being guessed.
- Insights for the current dataset: category counts, earthquake magnitude distribution, a time
  chart, approximate regional distribution and provider status.
- Saved map views, theme (auto/light/dark), basemap choice, country labels, recent-event cache,
  five-minute auto-refresh while active, and a last-refresh time.
- Distinct dark, light and satellite styles. Satellite is NASA GIBS Blue Marble imagery; a small
  bundled Blue Marble overview keeps the style usable when tiles cannot load.

## Data sources

| Source | Used for | Authentication | Rate limits / policy | Commercial use |
| --- | --- | --- | --- | --- |
| [USGS FDSN Event API](https://earthquake.usgs.gov/fdsnws/event/1/) | Earthquakes: origin time, magnitude, depth, review status, PAGER alert, tsunami flag, significance | None | Public service; the app asks for at most 5,000 events per query, caches and retries politely | USGS data is public domain; attribution requested |
| [NASA EONET v3](https://eonet.gsfc.nasa.gov/docs/v3) | Wildfires, volcanoes, storms, floods, ice, climate extremes and other source-reported events | None | `X-RateLimit-Limit: 60` per minute; one recent query per status (open/closed) and edge caching | NASA data is generally public domain; source attribution is kept |
| [NASA GIBS](https://earthdata.nasa.gov/gibs) | Optional satellite basemap (`BlueMarble_ShadedRelief_Bathymetry`) | None | Public WMTS service, max level 8 for this layer; tiles load only when Satellite is selected | NASA imagery is public domain |
| [Natural Earth](https://www.naturalearthdata.com/) | Bundled 1:110m countries, lakes, rivers and city index | None | Data is bundled into the package, not requested at runtime | Public domain |
| [MapLibre GL JS](https://maplibre.org/) | Map renderer | None | BSD-3-Clause, bundled locally | Yes |

The app uses **no paid APIs, API keys, accounts, dedicated databases or third-party map-tile keys**.
The optional Cloudflare Worker endpoints added alongside the app
(`/api/mini-apps/v1/earthquakes` and `/api/mini-apps/v1/eonet`) add an edge cache and a single origin
for the iOS/Android hosts. The browser copy talks to the public APIs directly and falls back to the
Worker if needed. Neither endpoint requires a credential.

### Checked but not integrated

- **NASA FIRMS** publishes near-real-time fire detections, but its API requires a free `MAP_KEY`
  registration. A key would break the zero-configuration, no-credential model (and shipping one in
  client code would expose it), so Earth Live does not use FIRMS.
- **GDACS** has a public event API, but EONET already republishes many GDACS alerts. Adding both
  would duplicate events and complicate de-duplication; GDACS is therefore not included.
- **Commercial raster/vector map providers** (Mapbox, MapTiler, etc.) were not used: they require
  keys and their terms are not compatible with a free, keyless package distributed to every host.

## How the data is handled

- `src/providers.js` builds validated USGS/EONET requests, applies a 15-second timeout, two bounded
  retries with backoff, abort signals, in-flight de-duplication, and a short in-memory response
  cache. In a host it tries the sobabear.com proxy first; on the web it tries the public API first.
  If a proxy route is not deployed, the direct API is used.
- `src/earth.js` normalizes both providers into one event model. EONET earthquakes are dropped
  because USGS is the earthquake catalogue; duplicate EONET IDs from the open and closed feeds are
  merged. Missing measurements stay `null`.
- `src/geo.js` provides point-in-polygon lookup, antimeridian-aware rings and bounds, and place
  search. Regions and country areas are **approximate** 1:110m Natural Earth shapes.
- The app stores `settings`, `favorites` and one normalized `snapshot` in IndexedDB. The snapshot
  covers the whole query (not just the visible viewport) so filters keep working offline.
- Recent windows are rounded to the current minute for request stability, while the cache key for a
  rolling window is the range + magnitude, not the moving timestamps. A refresh therefore keeps the
  last complete dataset when one provider fails and reuses it on relaunch.
- Auto-refresh runs every five minutes only while the page is visible, skips historical custom
  ranges, and leaves the previous data visible with a warning if the refresh fails. Manual force
  refreshes are throttled to one every 10 seconds, well inside EONET's 60 requests/minute budget.

### Counts are dataset counts

Every chart and total describes the **current dataset**: the events returned by the selected
USGS/EONET queries after local filters. It is not a worldwide census. USGS only includes earthquakes
above the chosen magnitude, and EONET publishes a selected set of event types. The UI says so in the
Insights tab and in About.

Severity is never inferred. Earthquakes show the USGS magnitude and, when the agency supplies it, the
PAGER alert level; EONET events show only the source's reported magnitude (often none). Category
colors are for identification, not severity.

## Map data

`src/maplibre-gl.js` and `src/maplibre-gl.css` are the MapLibre GL JS 5.9.0 distribution
(BSD-3-Clause, license header retained). `src/data/countries.geo.json`, `lakes.geo.json`,
`rivers.geo.json` and `cities.json` are derived from Natural Earth 1:110m public-domain data, with
properties trimmed and coordinates rounded. `src/data/earth.webp` is a 2048×2048 Web Mercator
Blue Marble mosaic from NASA GIBS.

Regenerate the assets with:

```bash
python3 apps/earth-live/scripts/build-data.py
```

The script downloads Natural Earth and GIBS data, writes the compact JSON/texture assets, and does
not run as part of the app or a normal build.

## Attribution

- Earthquakes: **U.S. Geological Survey (USGS)**
- Other events: **NASA Earth Observatory Natural Event Tracker (EONET)**, with links to each source agency
- Satellite imagery: **NASA GIBS / Blue Marble**
- Basemap shapes: **Natural Earth**
- Map renderer: **MapLibre GL JS** (BSD-3-Clause)

These credits appear in the map attribution control, the sidebar footer and the About sheet.

## Limitations

- Data is the latest **available**, not guaranteed real-time. USGS updates continuously and may
  revise early solutions; EONET update cadence depends on each source agency.
- Recent EONET views combine open events and events closed within the period. Custom historical
  ranges ask EONET for events observed in that date range (including closed events).
- EONET recent queries are capped at 1,000 events per status, USGS at 5,000 events. When a cap is
  reached, the feed says the dataset is capped; raise the magnitude or narrow the dates.
- Country/region assignment uses coarse 1:110m shapes. Offshore events often fall into
  "Ocean / other"; this is shown as approximate.
- On a portrait phone the Mercator viewport shows a wide slice rather than every longitude at once.
  The feed starts with the whole period ("In view" is opt-in), and panning or search moves the map.
- Satellite tiles need a connection that permits direct HTTPS to NASA GIBS. When they fail, the
  bundled Blue Marble overview remains; the app notices repeated failures and says so.
- No location permission, notifications, forecasts or emergency alerts.

## Privacy

No account, ads, tracking, analytics, or location permission. Filters, saved views, appearance and
the event snapshot stay on the device. Requests carry only the public query parameters to USGS,
NASA and sobabear.com. See `miniapp.json` for the store privacy summary.

## Development

```bash
npm run miniapps -- preview earth-live
npm run miniapps -- build earth-live
npx jest test/apps/earth-live.test.ts test/earth-worker.test.ts
npm run miniapps -- screenshots earth-live
```

The package is built from `src/`; `scripts/`, `README.md` and `screenshots/` are not packaged. The
Cloudflare Worker additions live in `worker/earth.js` and the route table in `worker/index.js`.
