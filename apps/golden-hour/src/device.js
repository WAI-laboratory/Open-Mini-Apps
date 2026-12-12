/**
 * The Runtime 5 bridge, with a browser fallback for every call. Nothing here
 * touches the DOM at import time, so Jest can drive it with fake bridges.
 *
 * Location and reminders go through the host (consent sheet included) when the
 * device offers them; otherwise location falls back to `navigator.geolocation`
 * and a reminder becomes a calendar file. The compass reads `sensors.watch` in
 * a host and `deviceorientation*` events in a browser.
 */
import { LocationError, locate } from './state.js';
import { normalizeCoordinates } from './places.js';

/** `window.SnapnoteMiniApp`, or null in a browser. */
export function bridgeFrom(scope = globalThis) {
  const bridge = scope && scope.SnapnoteMiniApp;
  return bridge && typeof bridge === 'object' ? bridge : null;
}

/** Whether the host build and this device offer a declared operation. */
export function supports(bridge, permission) {
  const capabilities = bridge && bridge.capabilities;
  return Boolean(capabilities && typeof capabilities.includes === 'function' && capabilities.includes(permission));
}

// MARK: - Location

/**
 * One fix, preferably from the host. The host's consent sheet names the app;
 * the browser asks for its own permission. `accuracy: "approximate"` is enough
 * for light times and keeps a street-level fix off the wire.
 * @returns {Promise<{lat: number, lon: number, accuracy: number, precise: boolean, source: 'native'|'web'}>}
 */
export async function readLocation(bridge, geolocation, { timeout = 15_000 } = {}) {
  if (supports(bridge, 'location.current') && bridge.location && typeof bridge.location.getCurrent === 'function') {
    let response;
    try {
      response = await bridge.location.getCurrent({ accuracy: 'approximate', timeoutMs: timeout });
    } catch {
      response = { status: 'error' };
    }
    if (response && response.status === 'ok') {
      const coords = normalizeCoordinates(response.value?.latitude, response.value?.longitude);
      if (!coords) throw new LocationError('unavailable');
      return {
        ...coords,
        accuracy: Number(response.value.accuracy) || 0,
        precise: response.value.precise !== false,
        source: 'native',
      };
    }
    if (response && response.status === 'denied') throw new LocationError('denied');
    if (response && response.status === 'error') throw new LocationError(response.code === 'timeout' ? 'timeout' : 'unavailable');
    // `cancelled` and anything else falls through only when the host has no support.
    if (response && response.status !== 'unsupported') throw new LocationError('unavailable');
  }
  const fix = await locate(geolocation, { timeout });
  return { ...fix, precise: true, source: 'web' };
}

// MARK: - Reminders

/** Schedules (or replaces) one reminder. `{ status, code? }`. */
export async function scheduleReminder(bridge, { id, at }, { title, body }) {
  if (!supports(bridge, 'notifications.schedule') || !bridge.notifications || typeof bridge.notifications.schedule !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    const response = await bridge.notifications.schedule({ id, title, body, at, repeat: 'none' });
    return { status: response?.status || 'unsupported', ...(response?.code ? { code: response.code } : {}) };
  } catch {
    return { status: 'error' };
  }
}

/** Cancels one reminder, whether or not it exists. */
export async function cancelReminder(bridge, id) {
  if (!supports(bridge, 'notifications.schedule') || !bridge.notifications || typeof bridge.notifications.cancel !== 'function') {
    return { status: 'unsupported' };
  }
  try {
    const response = await bridge.notifications.cancel({ id });
    return { status: response?.status || 'unsupported' };
  } catch {
    return { status: 'error' };
  }
}

/** The app's pending reminders. `{ status, items: [{ id, at, repeat }] }`. */
export async function listReminders(bridge) {
  if (!supports(bridge, 'notifications.schedule') || !bridge.notifications || typeof bridge.notifications.list !== 'function') {
    return { status: 'unsupported', items: [] };
  }
  try {
    const response = await bridge.notifications.list();
    if (response?.status !== 'ok') return { status: response?.status || 'unsupported', items: [] };
    const items = Array.isArray(response.value?.items)
      ? response.value.items.filter((item) => item && typeof item.id === 'string')
      : [];
    return { status: 'ok', items };
  } catch {
    return { status: 'error', items: [] };
  }
}

// MARK: - Compass heading

/** Degrees on 0–360. Returns null for anything that is not a number. */
export function normalizeHeading(value) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return ((value % 360) + 360) % 360;
}

/** `target` as seen while facing `heading`: −180 (left) to 180 (right). */
export function relativeBearing(target, heading) {
  if (typeof target !== 'number' || typeof heading !== 'number' || !Number.isFinite(target) || !Number.isFinite(heading)) return null;
  return ((target - heading + 540) % 360) - 180;
}

/** The device's screen rotation in degrees, for the web heading maths. */
export function screenAngle(scope = globalThis) {
  const angle = scope?.screen?.orientation?.angle ?? scope?.orientation;
  return typeof angle === 'number' && Number.isFinite(angle) ? angle : 0;
}

/**
 * A compass heading from a `deviceorientation` or `deviceorientationabsolute`
 * event. Safari's `webkitCompassHeading` is already a heading; an absolute
 * alpha is the device's rotation, so the heading is its complement, corrected
 * for the screen rotation when the phone is held sideways.
 */
export function headingFromOrientation(event, angle = 0) {
  if (!event || typeof event !== 'object') return null;
  if (typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading)) {
    return normalizeHeading(event.webkitCompassHeading);
  }
  const absolute = event.absolute === true || event.type === 'deviceorientationabsolute';
  if (!absolute || typeof event.alpha !== 'number' || !Number.isFinite(event.alpha)) return null;
  return normalizeHeading(360 - event.alpha + (Number.isFinite(angle) ? angle : 0));
}

/** iOS asks for motion access from a tap; other browsers do not. */
export function needsHeadingPermission(scope = globalThis) {
  return typeof scope?.DeviceOrientationEvent?.requestPermission === 'function';
}

/** Resolves true when motion access is already or newly granted. */
export async function requestHeadingPermission(scope = globalThis) {
  const request = scope?.DeviceOrientationEvent?.requestPermission;
  if (typeof request !== 'function') return true;
  try {
    return (await request.call(scope.DeviceOrientationEvent)) === 'granted';
  } catch {
    return false;
  }
}

function startNativeHeading(bridge, onReading) {
  if (!bridge.sensors || typeof bridge.sensors.watch !== 'function') return null;
  if (typeof bridge.on !== 'function' || typeof bridge.sensors.stop !== 'function') return null;
  let stopped = false;
  let stop = () => {};
  const off = bridge.on('sensor', (event) => {
    if (stopped || !event || event.sensor !== 'heading') return;
    const trueHeading = normalizeHeading(event.trueHeading);
    const heading = trueHeading ?? normalizeHeading(event.magneticHeading);
    if (heading === null) return;
    try {
      onReading({ heading, trueNorth: trueHeading !== null, accuracy: typeof event.accuracy === 'number' ? event.accuracy : 0 });
    } catch {
      // A broken listener should not keep the sensor running.
      stop();
    }
  });
  stop = () => {
    if (stopped) return;
    stopped = true;
    off?.();
    Promise.resolve(bridge.sensors.stop({ type: 'heading' })).catch(() => {});
  };
  Promise.resolve(bridge.sensors.watch({ type: 'heading', intervalMs: 250 }))
    .then((response) => {
      if (stopped) return;
      if (response?.status !== 'ok') {
        stop();
        onReading(null);
      }
    })
    .catch(() => {
      if (!stopped) {
        stop();
        onReading(null);
      }
    });
  return stop;
}

function startWebHeading(onReading, scope) {
  if (!scope || typeof scope.addEventListener !== 'function' || typeof scope.DeviceOrientationEvent === 'undefined') return null;
  const handler = (event) => {
    const heading = headingFromOrientation(event, screenAngle(scope));
    if (heading === null) return;
    onReading({ heading, trueNorth: typeof event.webkitCompassHeading === 'number' && Number.isFinite(event.webkitCompassHeading), accuracy: 0 });
  };
  scope.addEventListener('deviceorientationabsolute', handler);
  scope.addEventListener('deviceorientation', handler);
  return () => {
    scope.removeEventListener('deviceorientationabsolute', handler);
    scope.removeEventListener('deviceorientation', handler);
  };
}

/**
 * Starts heading readings. `onReading` gets `{ heading, trueNorth, accuracy }`,
 * or null when the host cannot start the sensor. Stop with `.stop()`.
 * @returns {{ kind: 'native'|'device'|'none', stop: () => void }}
 */
export function startHeading(bridge, onReading, scope = globalThis) {
  if (supports(bridge, 'sensors.watch')) {
    const stop = startNativeHeading(bridge, onReading);
    if (stop) return { kind: 'native', stop };
  }
  const stop = startWebHeading(onReading, scope);
  if (stop) return { kind: 'device', stop };
  return { kind: 'none', stop() {} };
}
