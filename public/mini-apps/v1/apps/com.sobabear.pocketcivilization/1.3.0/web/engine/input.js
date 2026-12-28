/**
 * Camera and pointer input for the world map: one-finger pan or paint,
 * two-finger pinch, wheel zoom, tap to inspect.
 */

export class MapController {
  constructor(canvas, renderer, callbacks = {}) {
    this.canvas = canvas;
    this.renderer = renderer;
    this.callbacks = callbacks;
    this.tool = null;
    this.brush = 1;
    this.pointers = new Map();
    this.painting = false;
    this.panning = false;
    this.pinch = null;
    this.moved = 0;
    this.lastPaintAt = 0;
    this.lastPaint = null;
    this.enabled = true;
    this.bind();
  }

  setTool(tool) {
    // Finishing through stopPaint commits any in-progress terrain stroke to
    // undo history before the new tool/category takes over.
    this.stopPaint();
    this.tool = tool;
    this.painting = false;
    this.panning = false;
    this.pointers.clear();
    this.pinch = null;
    this.clearHover();
  }

  clearHover() {
    if (this.renderer.hover != null) this.renderer.hover = null;
    this.callbacks.onHover?.(null);
  }

  insideMap(world) {
    const size = this.renderer.world?.size || 0;
    return world.x >= 0 && world.y >= 0 && world.x < size && world.y < size;
  }

  setBrush(brush) {
    this.brush = brush;
  }

  bind() {
    this.onPointerDown = (event) => this.pointerDown(event);
    this.onPointerMove = (event) => this.pointerMove(event);
    this.onPointerUp = (event) => this.pointerUp(event);
    this.onPointerCancel = (event) => this.pointerUp(event, true);
    this.onWheel = (event) => this.wheel(event);
    this.onContext = (event) => event.preventDefault();
    this.onLeave = () => this.clearHover();
    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerCancel);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('contextmenu', this.onContext);
    this.canvas.addEventListener('pointerleave', this.onLeave);
  }

  local(event) {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  touched() {
    this.callbacks.onInteract?.();
  }

  pointerDown(event) {
    if (!this.enabled) return;
    event.preventDefault();
    this.canvas.setPointerCapture?.(event.pointerId);
    const point = this.local(event);
    this.pointers.set(event.pointerId, { ...point, startX: point.x, startY: point.y, lastX: point.x, lastY: point.y, time: performance.now() });
    this.touched();
    if (this.pointers.size === 2) {
      this.stopPaint();
      this.clearHover();
      this.panning = false;
      const values = [...this.pointers.values()];
      const mid = { x: (values[0].x + values[1].x) / 2, y: (values[0].y + values[1].y) / 2 };
      const dist = Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y);
      this.pinch = {
        distance: Math.max(1, dist),
        zoom: this.renderer.camera.zoom,
        worldAtMid: this.renderer.screenToWorld(mid.x, mid.y),
      };
      return;
    }
    if (this.pointers.size > 2) return;
    const world = this.renderer.screenToWorld(point.x, point.y);
    this.moved = 0;
    this.lastPaint = point;
    this.lastPaintAt = performance.now();
    if (this.tool) {
      if (!this.insideMap(world)) {
        this.painting = false;
        this.clearHover();
        return;
      }
      this.painting = true;
      this.renderer.hover = world;
      this.callbacks.onHover?.(world);
      this.callbacks.onPaintStart?.(world.x, world.y, event);
    } else {
      this.clearHover();
      this.panning = true;
    }
  }

  pointerMove(event) {
    if (!this.enabled) return;
    const point = this.local(event);
    if (this.pointers.has(event.pointerId)) {
      const stored = this.pointers.get(event.pointerId);
      this.moved = Math.max(this.moved, Math.hypot(point.x - stored.startX, point.y - stored.startY));
      stored.x = point.x;
      stored.y = point.y;
    }
    if (this.pointers.size >= 2 && this.pinch) {
      event.preventDefault();
      this.clearHover();
      const values = [...this.pointers.values()];
      const mid = { x: (values[0].x + values[1].x) / 2, y: (values[0].y + values[1].y) / 2 };
      const dist = Math.max(1, Math.hypot(values[0].x - values[1].x, values[0].y - values[1].y));
      const camera = this.renderer.getCamera();
      const zoom = this.pinch.zoom * (dist / this.pinch.distance);
      camera.zoom = Math.max(this.renderer.minZoom() * 0.85, Math.min(this.renderer.maxZoom(), zoom));
      camera.x = this.pinch.worldAtMid.x - (mid.x - this.renderer.width / 2) / camera.zoom;
      camera.y = this.pinch.worldAtMid.y - (mid.y - this.renderer.height / 2 - (this.renderer.viewOffsetY || 0)) / camera.zoom;
      this.renderer.setCamera(camera);
      this.callbacks.onCameraChange?.(this.renderer.getCamera());
      return;
    }
    if (this.painting) {
      event.preventDefault();
      const world = this.renderer.screenToWorld(point.x, point.y);
      const inside = this.insideMap(world);
      // Touch painting follows the finger with the exact tile footprint ring.
      if (inside) {
        this.renderer.hover = world;
        this.callbacks.onHover?.(world);
      } else {
        this.clearHover();
      }
      const now = performance.now();
      const distance = this.lastPaint
        ? Math.hypot(point.x - this.lastPaint.x, point.y - this.lastPaint.y)
        : 10;
      // The eraser reflects every small movement so the shown path cannot
      // diverge from the release-time application; drawing tools keep latching.
      if (inside && (this.tool === 'erase' || distance >= Math.max(4, this.renderer.camera.zoom * 0.35) || now - this.lastPaintAt > 80)) {
        this.lastPaint = point;
        this.lastPaintAt = now;
        this.callbacks.onPaintMove?.(world.x, world.y, event);
      }
      return;
    }
    if (this.panning && this.pointers.size === 1) {
      event.preventDefault();
      const camera = this.renderer.getCamera();
      const zoom = camera.zoom;
      const stored = this.pointers.get(event.pointerId);
      if (!stored) return;
      const dx = point.x - stored.lastX;
      const dy = point.y - stored.lastY;
      if (dx || dy) {
        camera.x -= dx / zoom;
        camera.y -= dy / zoom;
        this.renderer.setCamera(camera);
        this.callbacks.onCameraChange?.(this.renderer.getCamera());
      }
      stored.lastX = point.x;
      stored.lastY = point.y;
      return;
    }
    // Desktop hover for the brush ring (only inside the world).
    if (event.pointerType === 'mouse') {
      const world = this.renderer.screenToWorld(point.x, point.y);
      const hover = this.tool && this.insideMap(world) ? world : null;
      this.renderer.hover = hover;
      this.callbacks.onHover?.(hover);
    }
  }

  pointerUp(event, cancelled = false) {
    const point = this.local(event);
    const stored = this.pointers.get(event.pointerId);
    this.pointers.delete(event.pointerId);
    if (this.pointers.size < 2) this.pinch = null;
    if (this.painting && stored) {
      this.callbacks.onPaintEnd?.(cancelled ? 'cancel' : 'up');
      this.painting = false;
      this.panning = false;
      this.clearHover();
    } else if (this.panning && stored) {
      this.panning = false;
      if (!cancelled && this.moved < 9) {
        const world = this.renderer.screenToWorld(point.x, point.y);
        this.callbacks.onTap?.(world.x, world.y, event);
      }
    }
    if (this.pointers.size === 0) this.clearHover();
  }

  stopPaint() {
    if (this.painting) this.callbacks.onPaintEnd?.('cancel');
    this.painting = false;
    this.clearHover();
  }

  wheel(event) {
    if (!this.enabled) return;
    event.preventDefault();
    this.touched();
    const point = this.local(event);
    const before = this.renderer.screenToWorld(point.x, point.y);
    const camera = this.renderer.getCamera();
    const factor = Math.exp(-event.deltaY * 0.0016);
    camera.zoom = Math.max(this.renderer.minZoom() * 0.85, Math.min(this.renderer.maxZoom(), camera.zoom * factor));
    camera.x = before.x - (point.x - this.renderer.width / 2) / camera.zoom;
    camera.y = before.y - (point.y - this.renderer.height / 2 - (this.renderer.viewOffsetY || 0)) / camera.zoom;
    this.renderer.setCamera(camera);
    this.callbacks.onCameraChange?.(this.renderer.getCamera());
  }

  focus(x, y, zoom = null) {
    this.renderer.centerOn(x, y, zoom ?? Math.max(this.renderer.camera.zoom, this.renderer.minZoom() * 2.2));
    this.callbacks.onCameraChange?.(this.renderer.getCamera());
  }

  fit() {
    this.renderer.fitWorld();
    this.callbacks.onCameraChange?.(this.renderer.getCamera());
  }

  zoomBy(factor) {
    const camera = this.renderer.getCamera();
    camera.zoom *= factor;
    this.renderer.setCamera(camera);
    this.callbacks.onCameraChange?.(this.renderer.getCamera());
  }

  destroy() {
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerCancel);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('contextmenu', this.onContext);
    this.canvas.removeEventListener('pointerleave', this.onLeave);
  }
}
