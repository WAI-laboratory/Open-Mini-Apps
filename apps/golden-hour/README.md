# Golden Hour

A sun, light and moon planner for photographers, travelers and creators. Pick a place and a date
to see golden hour, blue hour, sunrise, sunset and twilight on a color-coded timeline. A time
slider moves the sun along its arc and around a direction map. The app also shows a seven-day
schedule, the moon's phase, its rise, set and direction, and short tips for each kind of light.
Everything is calculated on the device and works offline. On a phone, Runtime 5 adds three things:
your own location, a reminder before a golden or blue hour, and a compass that shows where the sun
is from the way you hold the phone.

## Libraries and data (all vendored, no network)

| What | Where | License | Notes |
| --- | --- | --- | --- |
| [SunCalc](https://github.com/mourner/suncalc) 2.1.4 | `src/vendor/suncalc.js` | BSD-2-Clause | Unmodified `index.js` from npm (an ES module), with a license header. Matches USNO and timeanddate.com within about a minute. |
| [Leaflet](https://leafletjs.com) 1.9.4 | `src/vendor/leaflet.js`, `leaflet.css` | BSD-2-Clause | Unminified `dist/leaflet-src.esm.js`. The CSS drops three rules that load PNGs the app doesn't use. |
| [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) | `src/data/*.json` | Public domain | 10m populated places, with IANA time zones and Korean names; 50m land; 110m borders. Rebuild with `node apps/golden-hour/scripts/build-data.mjs`. |

### Why no tile server or geocoding API

The spec suggested online map tiles and a geocoding service. The app bundles its data instead:

- The runtime CSP allows images only from the package (`img-src 'self' data: blob:`). On
  Android, Runtime 1 limits external network access to the fx endpoint.
- The OpenStreetMap tile policy forbids heavy use by distributed apps without permission.
  Nominatim forbids autocomplete search and requires an identifying User-Agent, which a
  WebView can't set. Open-Meteo's free geocoding is for non-commercial use only.
- Bundled data makes the map, city search and time zone lookup work offline, so nothing has
  to be turned off when the device has no connection. The manifest declares `network: []` and
  `offline: "full"`.

The cost is detail: the map shows coastlines and borders, not streets. For a precise spot,
type its coordinates in the location search.

## How it works

- **Days and time zones** (`src/tz.js`): a day is a date at the selected place. It runs from
  that zone's first instant of the date to the next date's, so it is 23 or 25 hours long when
  daylight saving time changes. Intl provides the zone rules; nothing depends on the device's
  own zone.
- **Sun** (`src/astro.js`): `sunDay` calls SunCalc's `getTimes` for the day before, the day
  and the day after, each at its own UTC offset, and keeps the crossings that fall inside the
  local day. The timeline cuts the day at every band boundary and names each piece by the
  sun's altitude in its middle. That handles polar day, polar night, missing events and
  golden hours that run past midnight.
- **Thresholds** are configurable (`PRESETS`, `normalizeThresholds`):
  - Photographer (default): golden hour from −4° to 6°, blue hour from −6° to −4°.
  - Classic: golden hour from sunrise to 6°, blue hour = civil twilight.
  - Twilight is fixed: civil −6°, nautical −12°, astronomical −18°. Sunrise and sunset are at
    −0.833°.
- **Moon**: SunCalc's position and illumination; rise and set within the local day. The next
  full and new moon come from bisecting the phase.
- **Places** (`src/places.js`): search is accent-insensitive, takes English or Korean names,
  and understands "Portland, Oregon" and typed coordinates. A point tapped on the map takes
  the time zone of the nearest place within 500 km. Otherwise it gets the nautical zone for
  its longitude, and you can change the zone in the location sheet.
- **Location**: asked for only when you tap "Use my location". In a host the app calls
  `location.getCurrent({ accuracy: "approximate" })`, so the host's consent sheet names the app; in
  a browser it uses `navigator.geolocation`. If it is denied, unavailable, times out or isn't
  supported, the sheet says so and offers search or the map.
- **Reminders** (`src/reminders.js`, `src/device.js`): each golden and blue window gets a bell for
  10, 30 or 60 minutes before it. In a host the app schedules `notifications.schedule` with one id
  per window (`gh-20261212-gm`), so changing the lead replaces the reminder; a notification tap
  opens the app at that date and window. A browser cannot schedule a later notification, so the
  same bell downloads an `.ics` file with a display alert. A window that has passed, or starts
  inside the shortest lead, has no bell.
- **Compass** (`src/device.js`): a gold marker sits at the sun's bearing and a grey one at the
  moon's. The dial turns with the phone: `sensors.watch({ type: "heading" })` in a host, or
  `deviceorientationabsolute` / `deviceorientation` in a browser (Safari asks for motion access
  from a tap). The watch stops when the section scrolls away, and the section hides itself when the
  device has no compass. The heading is true north when the host has a location fix; otherwise the
  app says it is magnetic.
- **Storage**: IndexedDB keys are `location`, `favorites` and `settings`.

Calculated times assume a flat, open horizon. They don't account for weather, haze, terrain
or buildings, and the app says so.

## Tests

`test/apps/golden-hour.test.ts` covers:

- Sun times against published values, in both hemispheres.
- Daylight saving days and time zone conversions.
- Polar night, midnight sun and missing events.
- Moon phases and rise and set.
- Offline place search and time zones for tapped points.
- The location permission outcomes, in a host and in a browser.
- Reminder ids, due times and the host's limits, and the calendar file.
- Compass heading maths and the host sensor subscription.
- Saved data persistence and repair.
- That calculations make no network calls.

## Runtime

`miniapp.json` declares `runtime: 5` with `snapnote-ios` and `openminiapp-android`, a
`minimumHostVersion` of `8.15.0`, and `hostVersions["openminiapp-android"] = "1.4.0"`. The package
declares `location.current`, `notifications.schedule` and `sensors.watch`. Every operation has a
browser fallback: `navigator.geolocation`, an `.ics` download, and `deviceorientation` events.
Older hosts show the app as needing an update.
