/**
 * Touch, pointer and keyboard input for Pocket Pinball.
 *
 * The canvas is split into two flipper halves. Every pointer is tracked by id,
 * so two thumbs can press and release independently (and a second finger on
 * the same side does not release the first one). While the ball is in the
 * shooter lane, the same surface becomes a plunger: drag down and release for
 * power, or tap to launch when tap-to-launch is enabled.
 */

export function sideForX(x, width) {
  return x < width / 2 ? 'left' : 'right';
}

export function chargeForDrag(startY, currentY, travel = 150) {
  if (!Number.isFinite(startY) || !Number.isFinite(currentY)) return 0;
  return Math.min(1, Math.max(0, (currentY - startY) / travel));
}

export function clamp01(value) {
  return Math.min(1, Math.max(0, Number(value) || 0));
}

const FLIP_KEYS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
};

export function createInputController({
  canvas,
  getLaunching,
  getTapLaunch,
  onFlip,
  onPlungeStart,
  onPlungeCharge,
  onPlungeRelease,
  onPause,
  onGesture,
} = {}) {
  const pointers = new Map();
  const held = { left: new Set(), right: new Set() };
  let enabled = true;
  let launching = false;
  let drag = null;
  let space = null;
  let spaceTimer = 0;
  let disposed = false;

  const isLaunching = () => Boolean(getLaunching && getLaunching());
  const tapEnabled = () => (getTapLaunch ? Boolean(getTapLaunch()) : true);

  function press(side, source) {
    const set = held[side];
    const wasEmpty = set.size === 0;
    set.add(source);
    if (wasEmpty) onFlip && onFlip(side, true);
  }

  function release(side, source) {
    const set = held[side];
    if (!set.delete(source)) return;
    if (set.size === 0) onFlip && onFlip(side, false);
  }

  function releaseAll() {
    release('left', 'key');
    release('right', 'key');
    for (const key of [...held.left]) if (key !== 'key') release('left', key);
    for (const key of [...held.right]) if (key !== 'key') release('right', key);
    pointers.clear();
    drag = null;
    clearSpace();
  }

  function beginPlunge(pointerId, y) {
    launching = true;
    drag = { pointerId, startY: y, charge: 0, moved: false };
    onPlungeStart && onPlungeStart();
  }

  function updatePlunge(y) {
    if (!drag) return;
    const charge = chargeForDrag(drag.startY, y);
    drag.charge = charge;
    if (Math.abs(y - drag.startY) > 6) drag.moved = true;
    onPlungeCharge && onPlungeCharge(charge);
  }

  function endPlunge(tapped) {
    if (!drag && !tapped) return;
    const charge = drag ? drag.charge : 0;
    const moved = drag ? drag.moved : false;
    drag = null;
    launching = false;
    if (!moved && !tapEnabled()) {
      onPlungeCharge && onPlungeCharge(0);
      return;
    }
    const power = moved ? Math.max(0.08, charge) : 0.62;
    onPlungeRelease && onPlungeRelease(power, !moved);
  }

  function handlePointerDown(event) {
    if (!enabled || disposed) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    onGesture && onGesture();
    canvas.focus && canvas.focus({ preventScroll: true });
    const rect = canvas.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const y = event.clientY - rect.top;
    if (isLaunching()) {
      event.preventDefault();
      if (drag) {
        pointers.set(event.pointerId, { side: null, launch: false });
        return;
      }
      pointers.set(event.pointerId, { side: null, launch: true });
      beginPlunge(event.pointerId, y);
      // A pointer that goes down and up without moving is a tap launch.
      return;
    }
    const side = sideForX(x, rect.width);
    pointers.set(event.pointerId, { side, launch: false });
    press(side, event.pointerId);
    event.preventDefault();
  }

  function handlePointerMove(event) {
    if (!enabled || disposed) return;
    const info = pointers.get(event.pointerId);
    if (!info) return;
    if (info.launch && drag && drag.pointerId === event.pointerId) {
      const rect = canvas.getBoundingClientRect();
      updatePlunge(event.clientY - rect.top);
      event.preventDefault();
    }
  }

  function handlePointerUp(event) {
    if (disposed) return;
    const info = pointers.get(event.pointerId);
    if (!info) return;
    pointers.delete(event.pointerId);
    if (info.launch) {
      if (drag && drag.pointerId === event.pointerId) endPlunge(false);
      event.preventDefault();
      return;
    }
    if (info.side) release(info.side, event.pointerId);
    event.preventDefault();
  }

  function handlePointerCancel(event) {
    const info = pointers.get(event.pointerId);
    if (!info) return;
    pointers.delete(event.pointerId);
    if (info.launch) {
      if (drag && drag.pointerId === event.pointerId) {
        drag = null;
        launching = false;
        onPlungeCharge && onPlungeCharge(0);
      }
    } else if (info.side) {
      release(info.side, event.pointerId);
    }
  }

  function handleContextMenu(event) {
    event.preventDefault();
  }

  function clearSpace() {
    if (spaceTimer) {
      window.clearInterval(spaceTimer);
      spaceTimer = 0;
    }
    space = null;
  }

  function beginSpaceCharge() {
    if (space) return;
    if (!isLaunching()) return;
    space = { charge: 0 };
    onPlungeStart && onPlungeStart();
    spaceTimer = window.setInterval(() => {
      if (!space) return;
      space.charge = Math.min(1, space.charge + 0.055);
      onPlungeCharge && onPlungeCharge(space.charge);
    }, 30);
  }

  function endSpaceCharge() {
    if (!space) return;
    const charge = space.charge;
    clearSpace();
    if (charge < 0.04 && !tapEnabled()) {
      onPlungeCharge && onPlungeCharge(0);
      return;
    }
    onPlungeRelease && onPlungeRelease(charge < 0.04 ? 0.62 : charge, charge < 0.04);
  }

  function handleKeyDown(event) {
    if (!enabled || disposed) return;
    const target = event.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) return;
    onGesture && onGesture();
    if (event.code === 'Escape' || event.code === 'KeyP') {
      event.preventDefault();
      if (!event.repeat) onPause && onPause();
      return;
    }
    if (event.code === 'Space') {
      event.preventDefault();
      if (!event.repeat && isLaunching()) beginSpaceCharge();
      return;
    }
    const side = FLIP_KEYS[event.code];
    if (side) {
      event.preventDefault();
      if (!event.repeat) press(side, 'key');
    }
  }

  function handleKeyUp(event) {
    if (disposed) return;
    if (event.code === 'Space') {
      event.preventDefault();
      endSpaceCharge();
      return;
    }
    const side = FLIP_KEYS[event.code];
    if (side) {
      event.preventDefault();
      release(side, 'key');
    }
  }

  function handleBlur() {
    releaseAll();
  }

  function handleVisibility() {
    if (document.hidden) releaseAll();
  }

  canvas.addEventListener('pointerdown', handlePointerDown, { passive: false });
  canvas.addEventListener('pointermove', handlePointerMove, { passive: false });
  window.addEventListener('pointerup', handlePointerUp, { passive: false });
  window.addEventListener('pointercancel', handlePointerCancel, { passive: false });
  canvas.addEventListener('contextmenu', handleContextMenu);
  window.addEventListener('keydown', handleKeyDown, { passive: false });
  window.addEventListener('keyup', handleKeyUp, { passive: false });
  window.addEventListener('blur', handleBlur);
  document.addEventListener('visibilitychange', handleVisibility);

  return {
    setEnabled(value) {
      enabled = Boolean(value);
      if (!enabled) releaseAll();
    },
    releaseAll,
    get charge() {
      return drag ? drag.charge : space ? space.charge : 0;
    },
    get isCharging() {
      return Boolean(drag || space);
    },
    destroy() {
      disposed = true;
      releaseAll();
      canvas.removeEventListener('pointerdown', handlePointerDown);
      canvas.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerCancel);
      canvas.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      document.removeEventListener('visibilitychange', handleVisibility);
    },
  };
}
