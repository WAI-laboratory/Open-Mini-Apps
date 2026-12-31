/**
 * Earth Live — MapLibre GL view.
 *
 * The basemap is bundled: Natural Earth country shapes, lakes and rivers, a
 * graticule, and a low-resolution NASA Blue Marble texture. Satellite mode
 * adds NASA GIBS raster tiles when the device can reach them; the bundled
 * texture stays underneath, so the style never becomes a blank canvas.
 *
 * No remote style, sprite or glyph URL is used. Labels are HTML markers, which
 * keeps the package offline and the CSP image rules untouched.
 */

const GIB_TILES = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg';

const RAW_COLORS = {
  earthquake: '#f2a93b',
  wildfires: '#ff6b35',
  volcanoes: '#e5484d',
  severeStorms: '#5b8def',
  floods: '#2ec4b6',
  drought: '#d4a017',
  dustHaze: '#b08968',
  landslides: '#8d6e63',
  manmade: '#9b5de5',
  seaLakeIce: '#8dd3e8',
  snow: '#a7c7e7',
  tempExtremes: '#e4572e',
  waterColor: '#2a9d8f',
  other: '#8e8e93',
};

const GLYPHS = {
  earthquake: 'quake',
  wildfires: 'fire',
  volcanoes: 'volcano',
  severeStorms: 'storm',
  floods: 'flood',
  drought: 'sun',
  dustHaze: 'dust',
  landslides: 'slope',
  manmade: 'grid',
  seaLakeIce: 'ice',
  snow: 'snow',
  tempExtremes: 'thermo',
  waterColor: 'drop',
  other: 'dot',
};

/**
 * Country labels are HTML markers (the package has no glyph PBF). Tier 1
 * appears at the world view, tier 2 on a continent, tier 3 when zoomed in;
 * above zoom 4 the map is detailed enough without them.
 */
const LABEL_TIERS = {
  US: 1, CA: 1, MX: 1, BR: 1, AR: 1, RU: 1, CN: 1, IN: 1, AU: 1, ZA: 1, DZ: 1, CD: 1, ID: 1, SA: 1, JP: 1,
  GB: 2, FR: 2, DE: 2, ES: 2, IT: 2, TR: 2, IR: 2, PK: 2, NG: 2, ET: 2, KE: 2, EG: 2, MA: 2, UA: 2, SE: 2,
  NZ: 2, KR: 2, PH: 3, VN: 3, TH: 3, CO: 3, PE: 3, CL: 3, NO: 3, FI: 3, PL: 3, GR: 3,
};

const THEMES = {
  light: {
    ocean: '#e7eef4',
    land: '#f6f3ea',
    landLine: 'rgba(53, 76, 94, 0.26)',
    lake: '#d8e7f0',
    river: 'rgba(91, 143, 174, 0.55)',
    graticule: 'rgba(43, 75, 98, 0.09)',
    graticuleMajor: 'rgba(43, 75, 98, 0.16)',
    cluster: '#0f766e',
    clusterStroke: '#f6f3ea',
    clusterHalo: 'rgba(15, 118, 110, 0.16)',
    ring: '#0b1420',
    halo: 'rgba(15, 118, 110, 0.28)',
    satelliteSaturation: 0.04,
    satelliteBrightness: 1,
  },
  dark: {
    ocean: '#050d17',
    land: '#101d2c',
    landLine: 'rgba(157, 193, 216, 0.24)',
    lake: '#091827',
    river: 'rgba(83, 139, 170, 0.4)',
    graticule: 'rgba(178, 216, 238, 0.065)',
    graticuleMajor: 'rgba(178, 216, 238, 0.13)',
    cluster: '#2dd4bf',
    clusterStroke: '#050d17',
    clusterHalo: 'rgba(45, 212, 191, 0.2)',
    ring: '#f4f8fb',
    halo: 'rgba(45, 212, 191, 0.3)',
    satelliteSaturation: -0.16,
    satelliteBrightness: 0.88,
  },
};

function drawGlyph(ctx, glyph, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 4.6;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const s = size / 2;
  if (glyph === 'quake') {
    ctx.beginPath();
    ctx.moveTo(-s, 2);
    ctx.lineTo(-s * 0.52, 2);
    ctx.lineTo(-s * 0.26, -s * 0.68);
    ctx.lineTo(0, s * 0.62);
    ctx.lineTo(s * 0.28, -s * 0.42);
    ctx.lineTo(s * 0.52, 2);
    ctx.lineTo(s, 2);
    ctx.stroke();
  } else if (glyph === 'fire') {
    ctx.beginPath();
    ctx.moveTo(0, -s);
    ctx.bezierCurveTo(s * 0.78, -s * 0.28, s * 0.66, s * 0.42, 0, s);
    ctx.bezierCurveTo(-s * 0.72, s * 0.4, -s * 0.7, -s * 0.2, 0, -s);
    ctx.fill();
    ctx.fillStyle = 'rgba(8, 18, 31, 0.25)';
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.16);
    ctx.bezierCurveTo(s * 0.34, s * 0.08, s * 0.28, s * 0.5, 0, s * 0.66);
    ctx.bezierCurveTo(-s * 0.3, s * 0.45, -s * 0.3, s * 0.06, 0, -s * 0.16);
    ctx.fill();
  } else if (glyph === 'volcano') {
    ctx.beginPath();
    ctx.moveTo(-s, s * 0.62);
    ctx.lineTo(-s * 0.28, -s * 0.5);
    ctx.lineTo(s * 0.28, -s * 0.5);
    ctx.lineTo(s, s * 0.62);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-s * 0.22, -s * 0.62);
    ctx.lineTo(0, -s);
    ctx.lineTo(s * 0.22, -s * 0.62);
    ctx.stroke();
  } else if (glyph === 'storm') {
    ctx.beginPath();
    ctx.arc(-s * 0.06, -s * 0.06, s * 0.64, -0.25, Math.PI * 1.4);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(s * 0.06, s * 0.06, s * 0.3, Math.PI * 1.1, Math.PI * 2.65);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, 2.4, 0, Math.PI * 2);
    ctx.fill();
  } else if (glyph === 'flood') {
    for (let row = -1; row <= 1; row += 1) {
      ctx.beginPath();
      ctx.moveTo(-s, row * s * 0.42 + 1);
      ctx.bezierCurveTo(-s * 0.5, row * s * 0.42 - s * 0.26, -s * 0.1, row * s * 0.42 + s * 0.26, s * 0.36, row * s * 0.42);
      ctx.stroke();
    }
  } else if (glyph === 'ice' || glyph === 'snow') {
    for (let i = 0; i < 3; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 3);
      ctx.beginPath();
      ctx.moveTo(-s * 0.92, 0);
      ctx.lineTo(s * 0.92, 0);
      ctx.moveTo(s * 0.45, 0);
      ctx.lineTo(s * 0.66, -s * 0.22);
      ctx.moveTo(s * 0.45, 0);
      ctx.lineTo(s * 0.66, s * 0.22);
      ctx.stroke();
      ctx.restore();
    }
  } else if (glyph === 'sun') {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.38, 0, Math.PI * 2);
    ctx.fill();
    for (let i = 0; i < 8; i += 1) {
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.beginPath();
      ctx.moveTo(s * 0.62, 0);
      ctx.lineTo(s * 0.95, 0);
      ctx.stroke();
      ctx.restore();
    }
  } else if (glyph === 'dust') {
    for (let row = -1; row <= 1; row += 1) {
      ctx.beginPath();
      ctx.moveTo(-s * 0.9, row * s * 0.45);
      ctx.bezierCurveTo(-s * 0.25, row * s * 0.45 - s * 0.3, s * 0.3, row * s * 0.45 + s * 0.3, s * 0.9, row * s * 0.45);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(s * 0.72, -s * 0.72, 3.2, 0, Math.PI * 2);
    ctx.fill();
  } else if (glyph === 'slope') {
    ctx.beginPath();
    ctx.moveTo(-s, s * 0.65);
    ctx.lineTo(s * 0.25, -s * 0.72);
    ctx.lineTo(s, s * 0.65);
    ctx.closePath();
    ctx.fill();
    ctx.beginPath();
    ctx.arc(s * 0.55, -s * 0.55, 3.6, 0, Math.PI * 2);
    ctx.fill();
  } else if (glyph === 'grid') {
    ctx.strokeRect(-s * 0.72, -s * 0.72, s * 1.44, s * 1.44);
    ctx.beginPath();
    ctx.moveTo(-s * 0.72, 0);
    ctx.lineTo(s * 0.72, 0);
    ctx.moveTo(0, -s * 0.72);
    ctx.lineTo(0, s * 0.72);
    ctx.stroke();
  } else if (glyph === 'thermo') {
    ctx.beginPath();
    ctx.arc(0, s * 0.5, s * 0.26, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(-s * 0.12, s * 0.34);
    ctx.lineTo(-s * 0.12, -s * 0.68);
    ctx.quadraticCurveTo(0, -s * 0.9, s * 0.12, -s * 0.68);
    ctx.lineTo(s * 0.12, s * 0.34);
    ctx.stroke();
  } else if (glyph === 'drop') {
    ctx.beginPath();
    ctx.moveTo(0, -s * 0.92);
    ctx.bezierCurveTo(s * 0.72, -s * 0.1, s * 0.58, s * 0.9, 0, s * 0.9);
    ctx.bezierCurveTo(-s * 0.58, s * 0.9, -s * 0.72, -s * 0.1, 0, -s * 0.92);
    ctx.fill();
  } else {
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.34, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.7, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

function markerImage(rawCategory) {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const color = RAW_COLORS[rawCategory] || RAW_COLORS.other;
  const glyph = GLYPHS[rawCategory] || GLYPHS.other;
  const light = rawCategory === 'earthquake' || rawCategory === 'seaLakeIce' || rawCategory === 'snow' || rawCategory === 'drought';
  const glyphColor = light ? '#08121f' : '#ffffff';
  ctx.beginPath();
  ctx.arc(48, 48, 38, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(2, 9, 16, 0.35)';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(48, 46, 34, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.42)';
  ctx.stroke();
  drawGlyph(ctx, glyph, 48, 46, 42, glyphColor);
  // MapLibre's addImage takes ImageData, not a canvas.
  return ctx.getImageData(0, 0, 96, 96);
}

function emptyCollection() {
  return { type: 'FeatureCollection', features: [] };
}

function graticuleData() {
  const features = [];
  for (let lon = -180; lon <= 180; lon += 30) {
    features.push({
      type: 'Feature',
      properties: { major: lon === 0 },
      geometry: {
        type: 'LineString',
        coordinates: [[lon, -85], [lon, 85]],
      },
    });
  }
  for (let lat = -60; lat <= 60; lat += 30) {
    features.push({
      type: 'Feature',
      properties: { major: lat === 0 },
      geometry: {
        type: 'LineString',
        coordinates: [[-180, lat], [180, lat]],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

function featureForEvent(event) {
  return {
    type: 'Feature',
    id: event.key,
    geometry: { type: 'Point', coordinates: [event.lon, event.lat] },
    properties: {
      key: event.key,
      icon: `marker-${RAW_COLORS[event.rawCategory] ? event.rawCategory : 'other'}`,
      color: RAW_COLORS[event.rawCategory] || RAW_COLORS.other,
      group: event.group,
      mag: Number.isFinite(event.magnitude) ? event.magnitude : 0,
      time: event.time,
    },
  };
}

function areaFeatureForEvent(event) {
  if (!event.geometry || event.geometry.type === 'Point') return null;
  if (!Array.isArray(event.geometry.coordinates) || !event.geometry.coordinates.length) return null;
  return {
    type: 'Feature',
    id: event.key,
    properties: { key: event.key, color: RAW_COLORS[event.rawCategory] || RAW_COLORS.other },
    geometry: event.geometry,
  };
}

/**
 * @param {{
 *   container: HTMLElement,
 *   countries: object,
 *   lakes?: object,
 *   rivers?: object,
 *   theme?: 'light'|'dark',
 *   basemap?: 'atlas'|'satellite',
 *   labels?: boolean,
 *   measurementSystem?: string,
 *   locale?: string,
 *   countryLabel?: (iso: string, fallback: string) => string,
 *   onSelect?: (key: string|null) => void,
 *   onViewChange?: (view: {bounds: object, zoom: number, center: {lat: number, lon: number}}) => void,
 *   onReady?: () => void,
 *   onFatal?: (error: Error) => void,
 *   onNotice?: (notice: string) => void,
 * }} options
 */
export function createMapView({
  container,
  countries,
  lakes,
  rivers,
  theme = 'dark',
  basemap = 'atlas',
  labels = true,
  measurementSystem = 'metric',
  locale = 'en',
  countryLabel = (iso, fallback) => fallback,
  onSelect = () => {},
  onViewChange = () => {},
  onReady = () => {},
  onFatal = () => {},
  onNotice = () => {},
}) {
  const maplibregl = typeof window !== 'undefined' ? window.maplibregl : undefined;
  if (!maplibregl) {
    const error = new Error('MapLibre GL is unavailable');
    onFatal(error);
    return null;
  }
  let map;
  try {
    map = new maplibregl.Map({
      container,
      style: {
        version: 8,
        name: 'Earth Live Atlas',
        sources: {
          countries: { type: 'geojson', data: countries },
          lakes: { type: 'geojson', data: lakes || emptyCollection() },
          rivers: { type: 'geojson', data: rivers || emptyCollection() },
          graticule: { type: 'geojson', data: graticuleData() },
          earth: {
            type: 'image',
            url: new URL('data/earth.webp', document.baseURI).href,
            coordinates: [[-180, 85.0511], [180, 85.0511], [180, -85.0511], [-180, -85.0511]],
          },
          gibs: {
            type: 'raster',
            tiles: [GIB_TILES],
            tileSize: 256,
            maxzoom: 8,
            attribution: 'NASA GIBS',
          },
          areas: { type: 'geojson', data: emptyCollection() },
          events: {
            type: 'geojson',
            data: emptyCollection(),
            cluster: true,
            clusterRadius: 46,
            clusterMaxZoom: 6,
            promoteId: 'key',
          },
          selected: { type: 'geojson', data: emptyCollection() },
        },
        layers: [
          { id: 'background', type: 'background', paint: { 'background-color': THEMES[theme].ocean } },
          {
            // Hidden until the style is loaded so the map's first render never
            // waits for remote satellite tiles.
            id: 'earth-raster',
            type: 'raster',
            source: 'earth',
            layout: { visibility: 'none' },
            paint: { 'raster-opacity': 0.95, 'raster-fade-duration': 200 },
          },
          {
            id: 'gibs-raster',
            type: 'raster',
            source: 'gibs',
            layout: { visibility: 'none' },
            paint: {
              'raster-opacity': 1,
              'raster-fade-duration': 240,
              'raster-saturation': THEMES[theme].satelliteSaturation,
              'raster-brightness-max': THEMES[theme].satelliteBrightness,
            },
          },
          {
            id: 'land-fill',
            type: 'fill',
            source: 'countries',
            layout: { visibility: 'visible' },
            paint: { 'fill-color': THEMES[theme].land, 'fill-opacity': 1 },
          },
          {
            id: 'land-line',
            type: 'line',
            source: 'countries',
            paint: {
              'line-color': THEMES[theme].landLine,
              'line-width': ['interpolate', ['linear'], ['zoom'], 0, 0.45, 4, 0.8, 8, 1.2],
            },
          },
          {
            id: 'lake-fill',
            type: 'fill',
            source: 'lakes',
            layout: { visibility: basemap === 'atlas' ? 'visible' : 'none' },
            paint: { 'fill-color': THEMES[theme].lake, 'fill-opacity': 0.9 },
          },
          {
            id: 'river-line',
            type: 'line',
            source: 'rivers',
            layout: { visibility: basemap === 'atlas' ? 'visible' : 'none' },
            paint: {
              'line-color': THEMES[theme].river,
              'line-width': ['interpolate', ['linear'], ['zoom'], 1, 0.4, 5, 0.9],
            },
          },
          {
            id: 'graticule',
            type: 'line',
            source: 'graticule',
            filter: ['==', ['get', 'major'], false],
            paint: {
              'line-color': THEMES[theme].graticule,
              'line-width': 0.7,
              'line-dasharray': [2, 3],
            },
          },
          {
            id: 'graticule-major',
            type: 'line',
            source: 'graticule',
            filter: ['==', ['get', 'major'], true],
            paint: { 'line-color': THEMES[theme].graticuleMajor, 'line-width': 0.9 },
          },
          {
            id: 'area-fill',
            type: 'fill',
            source: 'areas',
            paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.08 },
          },
          {
            id: 'area-line',
            type: 'line',
            source: 'areas',
            paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-opacity': 0.7 },
          },
          {
            id: 'event-glow',
            type: 'circle',
            source: 'events',
            filter: ['!', ['has', 'point_count']],
            paint: {
              'circle-color': ['get', 'color'],
              'circle-radius': ['interpolate', ['linear'], ['zoom'], 1, 8, 5, 14, 9, 20],
              'circle-blur': 1,
              'circle-opacity': 0.16,
            },
          },
          {
            id: 'cluster-halo',
            type: 'circle',
            source: 'events',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': THEMES[theme].clusterHalo,
              'circle-radius': ['step', ['get', 'point_count'], 18, 8, 22, 40, 27, 200, 33, 1000, 40],
              'circle-blur': 1,
            },
          },
          {
            id: 'clusters',
            type: 'circle',
            source: 'events',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': THEMES[theme].cluster,
              'circle-radius': ['step', ['get', 'point_count'], 11, 8, 15, 40, 19, 200, 24, 1000, 29],
              'circle-stroke-color': THEMES[theme].clusterStroke,
              'circle-stroke-width': 3,
              'circle-opacity': 0.95,
            },
          },
          {
            id: 'cluster-core',
            type: 'circle',
            source: 'events',
            filter: ['has', 'point_count'],
            paint: {
              'circle-color': THEMES[theme].clusterStroke,
              'circle-radius': ['step', ['get', 'point_count'], 2.5, 8, 3, 40, 3.5, 200, 4.5, 1000, 5.5],
              'circle-opacity': 0.85,
            },
          },
          {
            id: 'events-points',
            type: 'symbol',
            source: 'events',
            filter: ['!', ['has', 'point_count']],
            layout: {
              'icon-image': ['get', 'icon'],
              'icon-size': ['interpolate', ['linear'], ['zoom'], 0, 0.5, 3, 0.62, 6, 0.76, 10, 0.9],
              'icon-allow-overlap': true,
              'icon-ignore-placement': true,
            },
          },
          {
            id: 'selected-halo',
            type: 'circle',
            source: 'selected',
            paint: {
              'circle-color': THEMES[theme].halo,
              'circle-radius': 26,
              'circle-blur': 0.8,
            },
          },
          {
            id: 'selected-ring',
            type: 'circle',
            source: 'selected',
            paint: {
              'circle-color': 'rgba(0,0,0,0)',
              'circle-radius': 15,
              'circle-stroke-color': THEMES[theme].ring,
              'circle-stroke-width': 2.5,
            },
          },
        ],
      },
      center: [12, 18],
      zoom: 1.2,
      minZoom: -1,
      maxZoom: 12,
      attributionControl: false,
      // World copies let the padded viewport show the full world on a wide
      // screen. The app gives the right edge no padding, so the visible copy
      // is the only one outside the sidebar.
      renderWorldCopies: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      fadeDuration: 150,
      maxTileCacheSize: 64,
    });
  } catch (error) {
    onFatal(error);
    return null;
  }

  const labelMarkers = [];
  let markerFailures = 0;
  let notifiedSatellite = false;
  let ready = false;
  let pendingEvents = [];
  let pendingSelected = null;
  let padding = { top: 84, bottom: 44, left: 16, right: 16 };
  let currentTheme = theme;
  let currentBasemap = basemap;

  map.dragRotate.disable();
  map.touchZoomRotate.disableRotation();
  if (map.keyboard && typeof map.keyboard.disableRotation === 'function') map.keyboard.disableRotation();

  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 100, unit: measurementSystem === 'us' ? 'imperial' : 'metric' }), 'bottom-left');
  map.addControl(
    new maplibregl.AttributionControl({
      compact: true,
      customAttribution:
        '<a href="https://www.naturalearthdata.com/" target="_blank" rel="noopener noreferrer">Natural Earth</a> · ' +
        '<a href="https://earthquake.usgs.gov/" target="_blank" rel="noopener noreferrer">USGS</a> · ' +
        '<a href="https://eonet.gsfc.nasa.gov/" target="_blank" rel="noopener noreferrer">NASA EONET</a> · ' +
        '<a href="https://earthdata.nasa.gov/gibs" target="_blank" rel="noopener noreferrer">NASA GIBS</a> · ' +
        '<a href="https://maplibre.org/" target="_blank" rel="noopener noreferrer">MapLibre</a>',
    }),
    'bottom-right',
  );

  function addMarkerImages() {
    for (const raw of Object.keys(RAW_COLORS)) {
      if (map.hasImage(`marker-${raw}`)) continue;
      const image = markerImage(raw);
      if (!image) continue;
      try {
        map.addImage(`marker-${raw}`, image, { pixelRatio: 3 });
      } catch {
        // A style reload can race an image insertion; the next render retries.
      }
    }
  }

  // Symbol layers can ask for an icon before the map's load event. Answer the
  // request immediately instead of letting MapLibre draw a blank marker.
  map.on('styleimagemissing', (event) => {
    const id = event && event.id;
    if (!id || !String(id).startsWith('marker-')) return;
    const raw = String(id).slice('marker-'.length);
    if (!RAW_COLORS[raw] || map.hasImage(id)) return;
    const image = markerImage(raw);
    if (!image) return;
    try {
      map.addImage(id, image, { pixelRatio: 3 });
    } catch {
      // Ignore a duplicate insertion from the load handler.
    }
  });
  map.on('style.load', addMarkerImages);
  if (map.isStyleLoaded && map.isStyleLoaded()) addMarkerImages();

  function applyLabels() {
    if (!ready) return;
    const zoom = map.getZoom();
    const tier = zoom < 1.35 ? 1 : zoom < 2.7 ? 2 : 3;
    for (const entry of labelMarkers) {
      entry.element.hidden = !labels || zoom > 4.2 || Number(entry.element.dataset.tier || 3) > tier;
    }
  }

  function addCountryLabels() {
    for (const feature of countries && countries.features ? countries.features : []) {
      const iso = feature.properties && feature.properties.iso;
      if (!iso || !LABEL_TIERS[iso] || !feature.properties.label) continue;
      const element = document.createElement('span');
      element.className = 'earth-map-label';
      element.dataset.tier = String(LABEL_TIERS[iso]);
      element.textContent = countryLabel(iso, feature.properties.name || iso);
      element.setAttribute('aria-hidden', 'true');
      const marker = new maplibregl.Marker({ element, anchor: 'center', pitchAlignment: 'viewport' })
        .setLngLat(feature.properties.label)
        .addTo(map);
      labelMarkers.push({ marker, element });
    }
    applyLabels();
  }

  function publishView() {
    const bounds = map.getBounds();
    if (!bounds) return;
    let west = bounds.getWest();
    let east = bounds.getEast();
    const south = bounds.getSouth();
    const north = bounds.getNorth();
    // MapLibre can report longitudes outside [-180, 180] after a pan across
    // the antimeridian or a world copy. Wrap them so a very wide view is the
    // world and a narrow view becomes a west > east crossing pair.
    if (east - west >= 350) {
      west = -180;
      east = 180;
    } else {
      const wrap = (lng) => ((((lng + 180) % 360) + 360) % 360) - 180;
      const rawWest = west;
      const rawEast = east;
      west = wrap(rawWest);
      east = wrap(rawEast);
      if (Math.abs(rawEast - rawWest) >= 350) {
        west = -180;
        east = 180;
      }
    }
    onViewChange({
      bounds: { west, south, east, north },
      zoom: map.getZoom(),
      center: { lat: map.getCenter().lat, lon: map.getCenter().lng },
    });
  }

  function setEvents(events) {
    pendingEvents = events || [];
    if (!ready) return;
    const points = [];
    const areas = [];
    for (const event of pendingEvents) {
      if (!event.hasLocation || !Number.isFinite(event.lat) || !Number.isFinite(event.lon)) continue;
      points.push(featureForEvent(event));
      const area = areaFeatureForEvent(event);
      if (area) areas.push(area);
    }
    const source = map.getSource('events');
    if (source) source.setData({ type: 'FeatureCollection', features: points });
    const areaSource = map.getSource('areas');
    if (areaSource) areaSource.setData({ type: 'FeatureCollection', features: areas.slice(0, 500) });
  }

  function setSelected(event) {
    pendingSelected = event;
    if (!ready) return;
    const source = map.getSource('selected');
    if (!source) return;
    if (!event || !event.hasLocation || !Number.isFinite(event.lat) || !Number.isFinite(event.lon)) {
      source.setData(emptyCollection());
      return;
    }
    source.setData({
      type: 'FeatureCollection',
      features: [{ type: 'Feature', properties: { key: event.key }, geometry: { type: 'Point', coordinates: [event.lon, event.lat] } }],
    });
  }

  function setTheme(nextTheme) {
    currentTheme = THEMES[nextTheme] ? nextTheme : 'dark';
    const palette = THEMES[currentTheme];
    const setPaint = (layer, property, value) => {
      try {
        if (map.getLayer(layer)) map.setPaintProperty(layer, property, value);
      } catch {
        // The style may be mid-load while the theme changes.
      }
    };
    setPaint('background', 'background-color', palette.ocean);
    setPaint('land-fill', 'fill-color', palette.land);
    setPaint('land-line', 'line-color', palette.landLine);
    setPaint('lake-fill', 'fill-color', palette.lake);
    setPaint('river-line', 'line-color', palette.river);
    setPaint('graticule', 'line-color', palette.graticule);
    setPaint('graticule-major', 'line-color', palette.graticuleMajor);
    setPaint('clusters', 'circle-color', palette.cluster);
    setPaint('clusters', 'circle-stroke-color', palette.clusterStroke);
    setPaint('cluster-halo', 'circle-color', palette.clusterHalo);
    setPaint('cluster-core', 'circle-color', palette.clusterStroke);
    setPaint('selected-ring', 'circle-stroke-color', palette.ring);
    setPaint('selected-halo', 'circle-color', palette.halo);
    setPaint('gibs-raster', 'raster-saturation', palette.satelliteSaturation);
    setPaint('gibs-raster', 'raster-brightness-max', palette.satelliteBrightness);
  }

  function setBasemap(nextBasemap) {
    currentBasemap = nextBasemap === 'satellite' ? 'satellite' : 'atlas';
    const satellite = currentBasemap === 'satellite';
    const setLayout = (layer, value) => {
      try {
        if (map.getLayer(layer)) map.setLayoutProperty(layer, 'visibility', value);
      } catch {
        // Ignore a style that is still loading.
      }
    };
    setLayout('earth-raster', satellite ? 'visible' : 'none');
    setLayout('gibs-raster', satellite ? 'visible' : 'none');
    setLayout('land-fill', satellite ? 'none' : 'visible');
    setLayout('lake-fill', satellite ? 'none' : 'visible');
    setLayout('river-line', satellite ? 'none' : 'visible');
  }

  function setLabels(visible) {
    labels = visible;
    applyLabels();
  }

  function updateMinZoom() {
    if (!ready) return;
    const containerWidth = map.getContainer().clientWidth || 360;
    const usable = Math.max(160, containerWidth - padding.left - padding.right);
    const min = Math.max(-1, Math.min(2.5, Math.log2(usable / 512) - 0.02));
    if (Math.abs(map.getMinZoom() - min) > 0.01) map.setMinZoom(min);
  }

  function setPadding(next) {
    padding = { ...padding, ...next };
    if (ready) {
      map.setPadding(padding);
      updateMinZoom();
    }
  }

  function fitBounds(bounds, { maxZoom = 8, duration = 900, padding: extra } = {}) {
    if (!bounds || !Array.isArray(bounds) || bounds.length < 2) return;
    const target = extra ? { ...padding, ...extra } : padding;
    const west = Number(bounds[0][0]);
    const south = Number(bounds[0][1]);
    const east = Number(bounds[1][0]);
    const north = Number(bounds[1][1]);
    if (![west, south, east, north].every(Number.isFinite)) return;
    const width = east >= west ? east - west : east + 360 - west;
    const clampedSouth = Math.max(-85.0511, south);
    const clampedNorth = Math.min(85.0511, north);
    const mercator = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
    const ySouth = mercator(clampedSouth);
    const yNorth = mercator(clampedNorth);
    const container = map.getContainer();
    const availableWidth = Math.max(120, (container.clientWidth || 360) - target.left - target.right - 2);
    const availableHeight = Math.max(120, (container.clientHeight || 400) - target.top - target.bottom - 8);
    const widthAtZero = (width / 360) * 512;
    const heightAtZero = (Math.abs(ySouth - yNorth) / (2 * Math.PI)) * 512;
    if (widthAtZero <= 0 || heightAtZero <= 0) return;
    const zoomByWidth = Math.log2(availableWidth / widthAtZero);
    const zoomByHeight = Math.log2(availableHeight / heightAtZero);
    const zoom = Math.max(map.getMinZoom(), Math.min(maxZoom, zoomByWidth, zoomByHeight));
    const center = [(west + width / 2 + 180) % 360 - 180, (2 * Math.atan(Math.exp((ySouth + yNorth) / 2)) - Math.PI / 2) * (180 / Math.PI)];
    map.easeTo({
      center,
      zoom,
      bearing: 0,
      duration: reduceMotion() ? 0 : duration,
      essential: true,
    });
  }

  function flyToPoint(lat, lon, zoom = 5) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
    map.flyTo({
      center: [lon, lat],
      zoom: Math.max(Number(zoom) || 5, Math.min(map.getZoom(), 7)),
      duration: reduceMotion() ? 0 : 850,
      essential: true,
    });
  }

  function flyToEvent(event) {
    if (!event) return;
    const bounds = event.bbox && event.bbox.every(Number.isFinite)
      ? [[event.bbox[0], event.bbox[1]], [event.bbox[2], event.bbox[3]]]
      : Number.isFinite(event.lat) && Number.isFinite(event.lon)
        ? [[event.lon - 0.4, event.lat - 0.4], [event.lon + 0.4, event.lat + 0.4]]
        : null;
    if (!bounds) return;
    const width = bounds[1][0] - bounds[0][0];
    const height = bounds[1][1] - bounds[0][1];
    if (width > 1.2 || height > 1.2) fitBounds(bounds, { maxZoom: 7.2, duration: 800 });
    else {
      map.flyTo({
        center: [(bounds[0][0] + bounds[1][0]) / 2, (bounds[0][1] + bounds[1][1]) / 2],
        zoom: Math.max(map.getZoom(), 6.2),
        duration: reduceMotion() ? 0 : 800,
        essential: true,
      });
    }
  }

  function reset() {
    const container = map.getContainer();
    // Portrait phones cannot show 360° of Mercator without clipping the
    // poles. Start on the Pacific Ring of Fire, where the day's activity is
    // usually concentrated, rather than on an arbitrary Atlantic meridian.
    if (container.clientHeight > container.clientWidth * 1.1) {
      map.easeTo({
        center: [150, 12],
        zoom: 0.75,
        bearing: 0,
        duration: reduceMotion() ? 0 : 900,
        essential: true,
      });
      return;
    }
    fitBounds([[-172, -52], [180, 74]], { maxZoom: 2.1, duration: 900 });
  }

  function reduceMotion() {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }

  map.on('load', () => {
    ready = true;
    addMarkerImages();
    addCountryLabels();
    setEvents(pendingEvents);
    setSelected(pendingSelected);
    setBasemap(currentBasemap);
    map.setPadding(padding);
    updateMinZoom();
    applyLabels();
    setTheme(currentTheme);
    map.on('zoom', applyLabels);
    // Start with the compact attribution collapsed; tapping it still expands
    // the full source list.
    const attribution = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
    if (attribution) {
      attribution.classList.remove('maplibregl-compact-show');
      const toggle = attribution.querySelector('.maplibregl-ctrl-attrib-button');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
    }
    publishView();
    onReady();
  });

  map.on('moveend', publishView);
  map.on('error', (event) => {
    const sourceId = event && event.sourceId;
    if (sourceId === 'gibs') {
      markerFailures += 1;
      if (markerFailures >= 5 && !notifiedSatellite) {
        notifiedSatellite = true;
        onNotice('satellite');
      }
      return;
    }
    if (event && event.error && /webgl|context/i.test(String(event.error.message || ''))) onFatal(event.error);
  });

  map.on('click', 'events-points', (event) => {
    const feature = event.features && event.features[0];
    if (feature && feature.properties && feature.properties.key) onSelect(feature.properties.key);
  });
  map.on('click', 'area-fill', (event) => {
    const feature = event.features && event.features[0];
    if (feature && feature.properties && feature.properties.key) onSelect(feature.properties.key);
  });
  map.on('click', 'clusters', (event) => {
    const feature = event.features && event.features[0];
    if (!feature) return;
    const clusterId = feature.properties.cluster_id;
    const source = map.getSource('events');
    if (!source || clusterId === undefined) return;
    Promise.resolve(source.getClusterExpansionZoom(clusterId))
      .then((zoom) => {
        if (!Number.isFinite(zoom)) return;
        map.easeTo({
          center: feature.geometry.coordinates,
          zoom: Math.min(10, Math.max(2, zoom + 0.35)),
          duration: reduceMotion() ? 0 : 600,
        });
      })
      .catch(() => {
        map.easeTo({ center: feature.geometry.coordinates, zoom: Math.min(8, map.getZoom() + 2), duration: reduceMotion() ? 0 : 600 });
      });
  });
  const pointer = () => {
    map.getCanvas().style.cursor = 'pointer';
  };
  const normal = () => {
    map.getCanvas().style.cursor = '';
  };
  map.on('mouseenter', 'events-points', pointer);
  map.on('mouseleave', 'events-points', normal);
  map.on('mouseenter', 'clusters', pointer);
  map.on('mouseleave', 'clusters', normal);
  map.on('click', (event) => {
    const hits = map.queryRenderedFeatures(event.point, { layers: ['events-points', 'clusters', 'area-fill'] });
    if (!hits.length) onSelect(null);
  });

  return {
    map,
    setEvents,
    setSelected,
    setTheme,
    setBasemap,
    setLabels,
    setPadding,
    fitBounds,
    flyToPoint,
    flyToEvent,
    reset,
    resize: () => {
      map.resize();
      updateMinZoom();
    },
    getBounds: () => {
      const bounds = map.getBounds();
      return bounds
        ? { west: bounds.getWest(), south: bounds.getSouth(), east: bounds.getEast(), north: bounds.getNorth() }
        : null;
    },
    getZoom: () => map.getZoom(),
    getCenter: () => ({ lat: map.getCenter().lat, lon: map.getCenter().lng }),
    /** The visual centre of the padded map area, not the covered screen centre. */
    getFocusCenter: () => {
      const width = map.getContainer().clientWidth || 360;
      const height = map.getContainer().clientHeight || 400;
      const x = padding.left + (width - padding.left - padding.right) / 2;
      const y = padding.top + (height - padding.top - padding.bottom) / 2;
      const point = map.unproject([x, y]);
      return { lat: point.lat, lon: point.lng };
    },
    isReady: () => ready,
  };
}
