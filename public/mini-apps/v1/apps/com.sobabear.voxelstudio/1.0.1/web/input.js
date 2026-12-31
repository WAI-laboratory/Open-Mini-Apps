import { orbit, pan, zoom } from './camera.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function attachInput(canvas, api) {
  const pointers = new Map();
  let gesture = null;
  let longPress;
  let pendingTap;
  let tapTimer;
  let wheelTimer;
  let lastMouseTap;

  function position(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top, width: rect.width, height: rect.height };
  }

  function clearTap() {
    clearTimeout(tapTimer);
    pendingTap = null;
  }

  function commitTap() {
    const tap = pendingTap;
    clearTap();
    if (tap) api.tap(tap);
  }

  function end(cancelled = false) {
    clearTimeout(longPress);
    if (gesture?.stroke) api.endStroke(cancelled);
    if (gesture?.camera) api.saveCamera();
    gesture = null;
  }

  canvas.addEventListener('pointerdown', (event) => {
    if (event.button > 2 || (event.pointerType === 'mouse' && event.button === 2 && api.editing() && !event.altKey)) return;
    if (!api.available()) return;
    const p = position(event);
    canvas.setPointerCapture(event.pointerId);
    pointers.set(event.pointerId, p);
    if (pointers.size > 1) {
      clearTap();
      end(true);
      gesture = { multi: true, camera: true };
      api.hover(null);
      return;
    }
    const touch = event.pointerType === 'touch';
    const navigation = !api.editing() || event.button !== 0 || event.altKey;
    gesture = { start: p, touch, navigation, pan: event.button === 1 || event.shiftKey };
    if (!navigation) {
      api.hover(p);
      if (touch) longPress = setTimeout(() => {
        if (!gesture || gesture.multi) return;
        clearTap();
        gesture.sampled = true;
        api.sample(p);
      }, 520);
    }
  });

  canvas.addEventListener('pointermove', (event) => {
    const p = position(event);
    const previous = pointers.get(event.pointerId);
    if (!previous || !gesture) {
      if (event.pointerType === 'mouse' && api.editing()) api.hover(p);
      return;
    }
    const other = [...pointers.entries()].find(([id]) => id !== event.pointerId)?.[1];
    pointers.set(event.pointerId, p);
    const dx = p.x - previous.x, dy = p.y - previous.y;
    const { camera, size } = api.view();
    if (gesture.multi) {
      if (other && pointers.size === 2) {
        const before = Math.max(6, gap(previous, other)), after = Math.max(6, gap(p, other));
        pan(camera, dx / 2, dy / 2, p.height, size);
        zoom(camera, before / after, size);
        api.cameraChanged();
      }
      return;
    }
    if (gesture.sampled) return;
    if (!gesture.moved && gap(p, gesture.start) < (gesture.touch ? 8 : 4)) {
      if (!gesture.navigation) api.hover(p);
      return;
    }
    clearTimeout(longPress);
    clearTap();
    const firstMove = !gesture.moved;
    gesture.moved = true;
    if (gesture.navigation) {
      gesture.camera = true;
      if (gesture.pan) pan(camera, dx, dy, p.height, size);
      else orbit(camera, dx, dy);
      api.cameraChanged();
    } else if (api.canStroke()) {
      if (firstMove) {
        gesture.stroke = true;
        api.startStroke(gesture.start);
      }
      api.moveStroke(p);
    } else api.hover(p);
  });

  function release(event, cancelled) {
    if (!pointers.delete(event.pointerId)) return;
    if (pointers.size) return;
    clearTimeout(longPress);
    if (!cancelled && gesture && !gesture.multi && !gesture.moved && !gesture.sampled) {
      const p = position(event);
      if (gesture.touch) {
        if (pendingTap && api.canDoubleTap() && gap(p, pendingTap) <= 22) {
          clearTap();
          api.focus(p);
        } else {
          const navigation = gesture.navigation;
          commitTap();
          pendingTap = { ...p, navigation };
          tapTimer = setTimeout(commitTap, 245);
        }
      } else if (gesture.navigation) {
        if (lastMouseTap && event.timeStamp - lastMouseTap.time < 300 && gap(p, lastMouseTap) <= 16) {
          api.focus(p);
          lastMouseTap = null;
        } else lastMouseTap = { ...p, time: event.timeStamp };
      } else api.tap(p);
    }
    end(cancelled);
    if (event.pointerType !== 'mouse' && !pendingTap) api.hover(null);
  }

  canvas.addEventListener('pointerup', (event) => release(event, false));
  canvas.addEventListener('pointercancel', (event) => release(event, true));
  canvas.addEventListener('lostpointercapture', (event) => release(event, true));
  canvas.addEventListener('pointerleave', () => { if (!pointers.size) api.hover(null); });
  canvas.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    if (api.editing() && !pointers.size) api.sample(position(event));
  });
  canvas.addEventListener('wheel', (event) => {
    if (!api.available()) return;
    event.preventDefault();
    clearTap();
    const { camera, size } = api.view();
    zoom(camera, Math.exp(event.deltaY * (event.deltaMode === 1 ? .04 : .0014)), size);
    api.cameraChanged();
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(api.saveCamera, 180);
  }, { passive: false });

  return () => {
    clearTap();
    end(true);
    pointers.clear();
  };
}
