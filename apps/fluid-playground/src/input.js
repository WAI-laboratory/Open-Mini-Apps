/**
 * Fluid Playground — pointer and multi-touch input.
 *
 * The pure helpers map a viewport point into texcoord space, apply an
 * aspect-corrected delta, and keep each pointer's history. The DOM glue at the
 * bottom only translates Pointer Events; it does not know about the engine.
 */

export const MAX_POINTERS = 10;

export function pointerPoint(clientX, clientY, rect) {
  const width = rect && rect.width ? rect.width : 1;
  const height = rect && rect.height ? rect.height : 1;
  const x = (Number(clientX) - (rect ? rect.left : 0)) / width;
  const y = 1 - (Number(clientY) - (rect ? rect.top : 0)) / height;
  return {
    x: Math.max(0, Math.min(1, Number.isFinite(x) ? x : 0)),
    y: Math.max(0, Math.min(1, Number.isFinite(y) ? y : 0)),
  };
}

export function createPointer(id = 0) {
  return {
    id,
    x: 0,
    y: 0,
    prevX: 0,
    prevY: 0,
    down: false,
    moved: false,
    distance: 0,
    colorSeed: 0,
    startedAt: 0,
  };
}

export function beginPointer(pointer, point, colorSeed = 0, now = 0) {
  pointer.x = point.x;
  pointer.y = point.y;
  pointer.prevX = point.x;
  pointer.prevY = point.y;
  pointer.down = true;
  pointer.moved = false;
  pointer.distance = 0;
  pointer.colorSeed = colorSeed;
  pointer.startedAt = now;
  return pointer;
}

/** Applies an aspect-corrected delta; returns whether the point moved. */
export function movePointer(pointer, point, aspect = 1) {
  pointer.prevX = pointer.x;
  pointer.prevY = pointer.y;
  pointer.x = point.x;
  pointer.y = point.y;
  const ratio = Number(aspect) > 0 ? Number(aspect) : 1;
  let dx = pointer.x - pointer.prevX;
  let dy = pointer.y - pointer.prevY;
  if (ratio < 1) dx *= ratio;
  if (ratio > 1) dy /= ratio;
  pointer.dx = dx;
  pointer.dy = dy;
  pointer.moved = Math.abs(dx) > 0 || Math.abs(dy) > 0;
  pointer.distance += Math.hypot(point.x - pointer.prevX, point.y - pointer.prevY);
  return pointer.moved;
}

export function endPointer(pointer) {
  pointer.down = false;
  pointer.moved = false;
  pointer.dx = 0;
  pointer.dy = 0;
  return pointer;
}

/**
 * Translates Pointer Events on a canvas into normalized start/move/end calls.
 * Multi-touch works because each pointer id is tracked separately.
 * @returns {() => void} detach
 */
export function attachPointerInput(canvas, callbacks = {}) {
  const active = new Set();
  const options = { passive: false };
  const pointFor = (event) => pointerPoint(event.clientX, event.clientY, canvas.getBoundingClientRect());
  const onDown = (event) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (active.size >= MAX_POINTERS) return;
    event.preventDefault();
    active.add(event.pointerId);
    try {
      canvas.setPointerCapture(event.pointerId);
    } catch {
      // Capture is a nicety; dragging still works without it.
    }
    callbacks.onStart?.({
      id: event.pointerId,
      point: pointFor(event),
      pointerType: event.pointerType || 'touch',
      timeStamp: event.timeStamp,
    });
  };
  const onMove = (event) => {
    if (!active.has(event.pointerId)) return;
    event.preventDefault();
    callbacks.onMove?.({
      id: event.pointerId,
      point: pointFor(event),
      timeStamp: event.timeStamp,
    });
  };
  const finish = (event) => {
    if (!active.has(event.pointerId)) return;
    active.delete(event.pointerId);
    try {
      canvas.releasePointerCapture(event.pointerId);
    } catch {
      // It may already be released.
    }
    callbacks.onEnd?.({ id: event.pointerId, timeStamp: event.timeStamp });
  };
  const onContextMenu = (event) => event.preventDefault();

  canvas.addEventListener('pointerdown', onDown, options);
  canvas.addEventListener('pointermove', onMove, options);
  canvas.addEventListener('pointerup', finish, options);
  canvas.addEventListener('pointercancel', finish, options);
  canvas.addEventListener('contextmenu', onContextMenu);

  return () => {
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerup', finish);
    canvas.removeEventListener('pointercancel', finish);
    canvas.removeEventListener('contextmenu', onContextMenu);
  };
}
