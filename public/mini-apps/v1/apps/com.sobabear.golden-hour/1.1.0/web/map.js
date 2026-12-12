/**
 * The sun direction map: Leaflet over bundled Natural Earth land and borders (no tiles, no
 * network), with an SVG overlay centered on the shooting spot that shows the sunrise and
 * sunset bearings, the sun's path across the sky, and where the sun and moon are at the
 * selected time. Tapping the map picks a new spot.
 */
import { domePath, domePoint, rayEnd } from './geometry.js';

const SVG = 'http://www.w3.org/2000/svg';

function s(tag, attrs = {}, ...children) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attrs)) if (value !== null && value !== undefined && value !== false) node.setAttribute(name, String(value));
  for (const child of children) if (child) node.append(child);
  return node;
}

let dataPromise;
function loadShapes() {
  dataPromise ??= Promise.all(
    ['data/land.json', 'data/borders.json'].map((file) =>
      fetch(new URL(file, document.baseURI)).then((response) => {
        if (!response.ok) throw new Error(`${file}: ${response.status}`);
        return response.json();
      }),
    ),
  );
  return dataPromise;
}

function cssColor(element, name, fallback) {
  return getComputedStyle(element).getPropertyValue(name).trim() || fallback;
}

/**
 * @param {HTMLElement} container
 * @param {{ onPick: (lat: number, lon: number) => void, labels: { zoomIn: string, zoomOut: string, compass: string[] } }} options
 */
export async function createSunMap(container, { onPick, labels }) {
  const L = await import('./vendor/leaflet.js');
  const [land, borders] = await loadShapes();

  const map = L.map(container, {
    preferCanvas: true,
    zoomControl: false,
    attributionControl: false,
    worldCopyJump: true,
    minZoom: 1,
    maxZoom: 9,
    zoomSnap: 0.5,
    maxBounds: [
      [-89, -540],
      [89, 540],
    ],
    maxBoundsViscosity: 0.8,
  });
  L.control.zoom({ position: 'bottomright', zoomInTitle: labels.zoomIn, zoomOutTitle: labels.zoomOut }).addTo(map);

  const landLayer = L.geoJSON(land, { interactive: false }).addTo(map);
  const borderLayer = L.geoJSON(borders, { interactive: false }).addTo(map);
  const restyle = () => {
    landLayer.setStyle({ stroke: true, weight: 0.6, color: cssColor(container, '--map-coast', '#b9b2a2'), fill: true, fillOpacity: 1, fillColor: cssColor(container, '--map-land', '#efe9dc') });
    borderLayer.setStyle({ weight: 0.6, color: cssColor(container, '--map-border', '#c9c0ac'), dashArray: '3 3' });
  };
  restyle();
  const scheme = window.matchMedia('(prefers-color-scheme: dark)');
  scheme.addEventListener?.('change', restyle);

  const overlay = s('svg', { class: 'gh-map-overlay', 'aria-hidden': 'true' });
  container.append(overlay);

  let location = null;
  let view = null;

  map.on('click', (event) => {
    const { lat, lng } = event.latlng.wrap();
    onPick(lat, lng);
  });

  function draw() {
    overlay.replaceChildren();
    if (!location || !view) return;
    const size = map.getSize();
    overlay.setAttribute('viewBox', `0 0 ${size.x} ${size.y}`);
    overlay.setAttribute('width', size.x);
    overlay.setAttribute('height', size.y);
    const center = map.latLngToContainerPoint([location.lat, location.lon]);
    const { x: cx, y: cy } = center;
    const radius = Math.max(70, Math.min(size.x, size.y) * 0.36);

    const ring = s('g', { class: 'gh-dome' });
    ring.append(s('circle', { cx, cy, r: radius, class: 'gh-dome-rim' }));
    ring.append(s('circle', { cx, cy, r: radius * (1 - 30 / 90), class: 'gh-dome-grid' }));
    ring.append(s('circle', { cx, cy, r: radius * (1 - 60 / 90), class: 'gh-dome-grid' }));
    labels.compass.forEach((label, i) => {
      const p = rayEnd(i * 90, radius + 12, cx, cy);
      ring.append(s('text', { x: p.x, y: p.y, class: 'gh-dome-label', 'text-anchor': 'middle', 'dominant-baseline': 'central' }, document.createTextNode(label)));
    });
    overlay.append(ring);

    const ray = (azimuth, cls) => {
      if (azimuth === null || azimuth === undefined) return;
      const end = rayEnd(azimuth, radius, cx, cy);
      overlay.append(s('line', { x1: cx, y1: cy, x2: end.x, y2: end.y, class: cls }));
      overlay.append(s('circle', { cx: end.x, cy: end.y, r: 4.5, class: `${cls}-cap` }));
    };
    ray(view.sunriseAzimuth, 'gh-ray-rise');
    ray(view.sunsetAzimuth, 'gh-ray-set');

    const path = domePath(view.path, radius, cx, cy);
    if (path) overlay.append(s('path', { d: path, class: 'gh-dome-path' }));

    if (view.moon && view.moon.altitude > -1) {
      const m = domePoint(view.moon.azimuth, view.moon.altitude, radius, cx, cy);
      overlay.append(s('circle', { cx: m.x, cy: m.y, r: 6, class: 'gh-dome-moon' }));
    }
    if (view.sun) {
      const end = rayEnd(view.sun.azimuth, radius, cx, cy);
      overlay.append(s('line', { x1: cx, y1: cy, x2: end.x, y2: end.y, class: view.sun.altitude > -0.833 ? 'gh-ray-sun' : 'gh-ray-sun below' }));
      if (view.sun.altitude > -0.833) {
        const p = domePoint(view.sun.azimuth, view.sun.altitude, radius, cx, cy);
        overlay.append(s('circle', { cx: p.x, cy: p.y, r: 9, class: 'gh-dome-sun-glow' }));
        overlay.append(s('circle', { cx: p.x, cy: p.y, r: 6, class: 'gh-dome-sun' }));
      }
    }
    overlay.append(s('circle', { cx, cy, r: 5, class: 'gh-dome-center' }));
  }

  map.on('move zoom resize viewreset', draw);

  return {
    /** Centers on a new spot (keeps the zoom unless it is the first one). */
    setLocation(next, { recenter = true } = {}) {
      const first = !location;
      location = next;
      if (first) map.setView([next.lat, next.lon], 6, { animate: false });
      else if (recenter) map.panTo([next.lat, next.lon]);
      draw();
    },
    /** { sunriseAzimuth, sunsetAzimuth, path: [{azimuth, altitude}], sun: {azimuth, altitude}, moon } */
    setView(next) {
      view = next;
      draw();
    },
    invalidate() {
      map.invalidateSize();
      draw();
    },
  };
}
