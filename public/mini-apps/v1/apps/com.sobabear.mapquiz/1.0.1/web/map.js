/**
 * Map Quiz — pure map geometry helpers (no DOM).
 *
 * Turns Natural Earth 1:110m country features into equirectangular SVG paths.
 * The map uses one SVG unit per degree: x = lon + 180, y = 90 - lat, so the
 * world is 360 x 180 units. All features except Antarctica are drawn; features
 * without an ISO code or without a capital are styled as muted land by the app.
 */

export const MAP_WIDTH = 360;
export const MAP_HEIGHT = 180;

/** Territories and disputed areas that never become quiz questions. */
export const EXCLUDED_ISOS = new Set(['EH', 'FK', 'GL', 'PR', 'PS', 'NC', 'XK']);

const isNumber = (value) => typeof value === 'number' && Number.isFinite(value);

/** True for a drawable Natural Earth feature on the quiz map (everything except Antarctica). */
export function isDrawnCountry(feature) {
  const props = feature && feature.properties;
  const geometry = feature && feature.geometry;
  if (!props || !geometry) return false;
  if (props.continent === 'Antarctica' || props.name === 'Antarctica') return false;
  return geometry.type === 'Polygon' || geometry.type === 'MultiPolygon';
}

/** A drawn feature is a quiz target when it has a capital entry. */
export function isTargetCountry(country, capitals) {
  return Boolean(country && country.iso && capitals && Object.hasOwn(capitals, country.iso));
}

/** Equirectangular projection: longitude/latitude in degrees → SVG units. */
export function projectPoint(lon, lat) {
  return [lon + 180, 90 - lat];
}

function polygonsOf(geometry) {
  if (!geometry) return [];
  if (geometry.type === 'Polygon') return [geometry.coordinates];
  if (geometry.type === 'MultiPolygon') return geometry.coordinates || [];
  return [];
}

function formatNumber(value) {
  return String(Number(value.toFixed(2)));
}

function ringToPath(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return '';
  let d = '';
  for (let i = 0; i < ring.length; i += 1) {
    const point = ring[i];
    if (!Array.isArray(point) || !isNumber(point[0]) || !isNumber(point[1])) continue;
    const [x, y] = projectPoint(point[0], point[1]);
    d += `${i === 0 ? 'M' : 'L'}${formatNumber(x)} ${formatNumber(y)}`;
  }
  return d ? `${d}Z` : '';
}

/** SVG path data for a Polygon or MultiPolygon geometry. Holes use evenodd filling. */
export function geometryToPath(geometry) {
  const parts = [];
  for (const polygon of polygonsOf(geometry)) {
    for (const ring of polygon || []) {
      const path = ringToPath(ring);
      if (path) parts.push(path);
    }
  }
  return parts.join('');
}

function visitPoints(geometry, visit) {
  for (const polygon of polygonsOf(geometry)) {
    for (const ring of polygon || []) {
      for (const point of ring || []) {
        if (Array.isArray(point) && isNumber(point[0]) && isNumber(point[1])) visit(point[0], point[1]);
      }
    }
  }
}

/** Projected bounding box [minX, minY, maxX, maxY] in SVG units, or null. */
export function projectedBBox(geometry) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  visitPoints(geometry, (lon, lat) => {
    const [x, y] = projectPoint(lon, lat);
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  });
  return Number.isFinite(minX) ? [minX, minY, maxX, maxY] : null;
}

function ringArea(ring) {
  if (!Array.isArray(ring) || ring.length < 3) return 0;
  let sum = 0;
  let previous = null;
  for (const point of ring) {
    if (!Array.isArray(point) || !isNumber(point[0]) || !isNumber(point[1])) continue;
    const [x, y] = projectPoint(point[0], point[1]);
    if (previous) sum += previous[0] * y - x * previous[1];
    previous = [x, y];
  }
  if (!previous) return 0;
  return Math.abs(sum / 2);
}

/** Bbox of the largest polygon (outer ring shoelace area) in projected units. */
export function largestPolygonBBox(geometry) {
  let best = null;
  let bestArea = -1;
  for (const polygon of polygonsOf(geometry)) {
    const outer = Array.isArray(polygon) ? polygon[0] : null;
    const area = ringArea(outer);
    if (area <= bestArea) continue;
    const bbox = projectedBBox({ type: 'Polygon', coordinates: polygon });
    if (!bbox) continue;
    bestArea = area;
    best = bbox;
  }
  return best;
}

/** Build the drawable map from a GeoJSON FeatureCollection. */
export function buildMap(geojson) {
  const countries = [];
  for (const feature of (geojson && geojson.features) || []) {
    if (!isDrawnCountry(feature)) continue;
    const d = geometryToPath(feature.geometry);
    const bbox = projectedBBox(feature.geometry);
    const focusBBox = largestPolygonBBox(feature.geometry);
    if (!d || !bbox || !focusBBox) continue;
    const props = feature.properties;
    const iso = props.iso || '';
    const label = Array.isArray(props.label) && props.label.length === 2 ? projectPoint(props.label[0], props.label[1]) : null;
    countries.push({
      iso,
      name: props.name || iso,
      continent: props.continent || '',
      label,
      bbox,
      focusBBox,
      d,
    });
  }
  return { width: MAP_WIDTH, height: MAP_HEIGHT, viewBox: `0 0 ${MAP_WIDTH} ${MAP_HEIGHT}`, countries };
}

/**
 * Question viewBox [x, y, w, h] focused on the country's largest polygon.
 * The view is 4:3, at least 40 units wide, and shifted (never resized) to stay
 * inside the 360 x 180 world. Views wider than the world show the whole world.
 */
export function countryView(country) {
  const bbox = country && (country.focusBBox || country.bbox);
  if (!bbox) return [0, 0, MAP_WIDTH, MAP_HEIGHT];
  const [minX, minY, maxX, maxY] = bbox;
  const bw = maxX - minX;
  const bh = maxY - minY;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  let w = Math.max(40, bw * 3, (bh * 3 * 4) / 3);
  let h = (w * 3) / 4;
  if (w > MAP_WIDTH) return [0, 0, MAP_WIDTH, MAP_HEIGHT];
  if (h > MAP_HEIGHT) {
    h = MAP_HEIGHT;
    w = (h * 4) / 3;
  }
  let x = cx - w / 2;
  let y = cy - h / 2;
  x = Math.min(Math.max(0, x), MAP_WIDTH - w);
  y = Math.min(Math.max(0, y), MAP_HEIGHT - h);
  return [x, y, w, h];
}

/**
 * True when the largest polygon's shorter bbox side is under 12 CSS px in a
 * map rendered `mapPx` wide. Those answers get a 14 px label dot.
 */
export function needsRing(country, view, mapPx = 326) {
  const bbox = country && (country.focusBBox || country.bbox);
  if (!bbox || !view || !view[2] || mapPx <= 0) return false;
  const shortSide = Math.min(bbox[2] - bbox[0], bbox[3] - bbox[1]);
  return (shortSide * mapPx) / view[2] < 12;
}

/** Circle radius in viewBox units for a dot that is 14 CSS px on screen. */
export function ringRadius(view, mapPx = 326) {
  return (14 * view[2]) / mapPx;
}
