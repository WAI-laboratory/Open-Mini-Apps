/**
 * Input controller for Underrun: touch dual sticks, keyboard + mouse/pointer,
 * and the pause shortcut. Produces the plain input snapshot consumed by
 * Simulation.update(). Pure vector/angle helpers live in controls.js.
 */
import {
  CANVAS_WIDTH,
  CANVAS_HEIGHT,
  aimAngleFromStick,
  keyboardMove,
  pointerToCanvas,
  stickVector,
} from './controls.js';

const GAME_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'KeyA', 'KeyD', 'KeyW', 'KeyS',
  'Space',
]);

export class InputController {
  constructor({ canvas, movePad, aimPad, onPause, touch = false }) {
    this.canvas = canvas;
    this.movePad = movePad;
    this.aimPad = aimPad;
    this.moveThumb = movePad ? movePad.querySelector('.ur-pad-thumb') : null;
    this.aimThumb = aimPad ? aimPad.querySelector('.ur-pad-thumb') : null;
    this.onPause = onPause || (() => {});
    this.touch = Boolean(touch);
    this.pointerMode = this.touch ? 'touch' : 'mouse';
    this.viewport = null;
    this.enabled = false;

    this.keys = new Set();
    this.mouse = { x: CANVAS_WIDTH * 0.72, y: CANVAS_HEIGHT * 0.45 };
    this.mouseDown = false;
    this.mousePointerId = null;
    this.moveStick = { pointerId: null, dx: 0, dy: 0, vector: { x: 0, y: 0, active: false, strength: 0 } };
    this.aimStick = { pointerId: null, dx: 0, dy: 0, vector: { x: 0, y: 0, active: false, strength: 0 } };

    this.bound = {
      keydown: (event) => this.onKeyDown(event),
      keyup: (event) => this.onKeyUp(event),
      blur: () => this.clear(),
      canvasPointerMove: (event) => this.onCanvasPointerMove(event),
      canvasPointerDown: (event) => this.onCanvasPointerDown(event),
      canvasPointerUp: (event) => this.onCanvasPointerUp(event),
      canvasContextMenu: (event) => event.preventDefault(),
      moveDown: (event) => this.onPadDown(event, 'move'),
      moveMove: (event) => this.onPadMove(event, 'move'),
      moveUp: (event) => this.onPadUp(event, 'move'),
      aimDown: (event) => this.onPadDown(event, 'aim'),
      aimMove: (event) => this.onPadMove(event, 'aim'),
      aimUp: (event) => this.onPadUp(event, 'aim'),
    };

    window.addEventListener('keydown', this.bound.keydown);
    window.addEventListener('keyup', this.bound.keyup);
    window.addEventListener('blur', this.bound.blur);
    canvas.addEventListener('pointermove', this.bound.canvasPointerMove);
    canvas.addEventListener('pointerdown', this.bound.canvasPointerDown);
    canvas.addEventListener('pointerup', this.bound.canvasPointerUp);
    canvas.addEventListener('pointercancel', this.bound.canvasPointerUp);
    canvas.addEventListener('contextmenu', this.bound.canvasContextMenu);

    if (movePad) {
      movePad.addEventListener('pointerdown', this.bound.moveDown);
      movePad.addEventListener('pointermove', this.bound.moveMove);
      movePad.addEventListener('pointerup', this.bound.moveUp);
      movePad.addEventListener('pointercancel', this.bound.moveUp);
      movePad.addEventListener('lostpointercapture', this.bound.moveUp);
    }
    if (aimPad) {
      aimPad.addEventListener('pointerdown', this.bound.aimDown);
      aimPad.addEventListener('pointermove', this.bound.aimMove);
      aimPad.addEventListener('pointerup', this.bound.aimUp);
      aimPad.addEventListener('pointercancel', this.bound.aimUp);
      aimPad.addEventListener('lostpointercapture', this.bound.aimUp);
    }
  }

  setEnabled(enabled) {
    this.enabled = Boolean(enabled);
    if (!this.enabled) this.clear();
  }

  setViewport(viewport) {
    this.viewport = viewport || null;
  }

  clear() {
    this.keys.clear();
    this.mouseDown = false;
    this.mousePointerId = null;
    this.clearStick('move');
    this.clearStick('aim');
  }

  destroy() {
    window.removeEventListener('keydown', this.bound.keydown);
    window.removeEventListener('keyup', this.bound.keyup);
    window.removeEventListener('blur', this.bound.blur);
    this.canvas.removeEventListener('pointermove', this.bound.canvasPointerMove);
    this.canvas.removeEventListener('pointerdown', this.bound.canvasPointerDown);
    this.canvas.removeEventListener('pointerup', this.bound.canvasPointerUp);
    this.canvas.removeEventListener('pointercancel', this.bound.canvasPointerUp);
    this.canvas.removeEventListener('contextmenu', this.bound.canvasContextMenu);
    if (this.movePad) {
      this.movePad.removeEventListener('pointerdown', this.bound.moveDown);
      this.movePad.removeEventListener('pointermove', this.bound.moveMove);
      this.movePad.removeEventListener('pointerup', this.bound.moveUp);
      this.movePad.removeEventListener('pointercancel', this.bound.moveUp);
      this.movePad.removeEventListener('lostpointercapture', this.bound.moveUp);
    }
    if (this.aimPad) {
      this.aimPad.removeEventListener('pointerdown', this.bound.aimDown);
      this.aimPad.removeEventListener('pointermove', this.bound.aimMove);
      this.aimPad.removeEventListener('pointerup', this.bound.aimUp);
      this.aimPad.removeEventListener('pointercancel', this.bound.aimUp);
      this.aimPad.removeEventListener('lostpointercapture', this.bound.aimUp);
    }
  }

  onKeyDown(event) {
    const target = event.target;
    if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable)) return;
    if (!this.enabled) return;
    if (event.code === 'Escape' || event.code === 'KeyP') {
      if (!event.repeat) this.onPause();
      event.preventDefault();
      return;
    }
    if (GAME_KEYS.has(event.code)) {
      this.keys.add(event.code);
      event.preventDefault();
    }
  }

  onKeyUp(event) {
    if (GAME_KEYS.has(event.code)) {
      this.keys.delete(event.code);
      if (this.enabled) event.preventDefault();
    }
  }

  onCanvasPointerMove(event) {
    if (event.pointerType === 'touch') return;
    this.pointerMode = 'mouse';
    const point = pointerToCanvas(event.clientX, event.clientY, this.canvas.getBoundingClientRect(), this.viewport);
    this.mouse.x = point.x;
    this.mouse.y = point.y;
  }

  onCanvasPointerDown(event) {
    if (event.pointerType === 'touch') return;
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    if (!this.enabled) return;
    this.pointerMode = 'mouse';
    const point = pointerToCanvas(event.clientX, event.clientY, this.canvas.getBoundingClientRect(), this.viewport);
    this.mouse.x = point.x;
    this.mouse.y = point.y;
    this.mouseDown = true;
    this.mousePointerId = event.pointerId;
    try {
      this.canvas.setPointerCapture(event.pointerId);
    } catch {
      // pointer capture can be unavailable for synthetic events
    }
    event.preventDefault();
  }

  onCanvasPointerUp(event) {
    if (event.pointerType === 'touch') return;
    if (this.mousePointerId !== null && event.pointerId !== this.mousePointerId) return;
    this.mouseDown = false;
    this.mousePointerId = null;
  }

  padInfo(pad) {
    const rect = pad.getBoundingClientRect();
    const radius = Math.max(1, Math.min(rect.width, rect.height) * 0.3);
    return {
      centerX: rect.left + rect.width / 2,
      centerY: rect.top + rect.height / 2,
      radius,
    };
  }

  onPadDown(event, which) {
    if (!this.enabled) return;
    const stick = this[`${which}Stick`];
    if (stick.pointerId !== null) return;
    const pad = which === 'move' ? this.movePad : this.aimPad;
    if (!pad) return;
    this.pointerMode = 'touch';
    stick.pointerId = event.pointerId;
    try {
      pad.setPointerCapture(event.pointerId);
    } catch {
      // ignore synthetic capture failures
    }
    event.preventDefault();
    event.stopPropagation();
    this.updatePad(event, which);
  }

  onPadMove(event, which) {
    const stick = this[`${which}Stick`];
    if (stick.pointerId !== event.pointerId) return;
    event.preventDefault();
    this.updatePad(event, which);
  }

  onPadUp(event, which) {
    const stick = this[`${which}Stick`];
    if (stick.pointerId === null) return;
    if (event.pointerId !== undefined && event.pointerId !== stick.pointerId) return;
    event.preventDefault?.();
    this.clearStick(which);
  }

  clearStick(which) {
    const pad = which === 'move' ? this.movePad : this.aimPad;
    const stick = this[`${which}Stick`];
    stick.pointerId = null;
    stick.dx = 0;
    stick.dy = 0;
    stick.vector = { x: 0, y: 0, active: false, strength: 0 };
    const thumb = which === 'move' ? this.moveThumb : this.aimThumb;
    if (thumb) thumb.style.transform = 'translate3d(0px, 0px, 0)';
    if (pad) pad.classList.remove('is-active');
  }

  updatePad(event, which) {
    const pad = which === 'move' ? this.movePad : this.aimPad;
    if (!pad) return;
    const stick = this[`${which}Stick`];
    const thumb = which === 'move' ? this.moveThumb : this.aimThumb;
    const { centerX, centerY, radius } = this.padInfo(pad);
    let dx = event.clientX - centerX;
    let dy = event.clientY - centerY;
    const distance = Math.hypot(dx, dy);
    if (distance > radius) {
      dx = (dx / distance) * radius;
      dy = (dy / distance) * radius;
    }
    stick.dx = dx;
    stick.dy = dy;
    stick.vector = stickVector(dx, dy, radius);
    if (thumb) thumb.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0)`;
    pad.classList.toggle('is-active', stick.vector.active);
  }

  /** Snapshot passed to Simulation.update(). */
  getState() {
    const move = keyboardMove(this.keys);
    const analogMove = this.moveStick.vector.active;
    const aimAngle = this.aimStick.vector.active ? aimAngleFromStick(this.aimStick.vector) : null;
    const useMouseAim = this.pointerMode === 'mouse';
    return {
      move: analogMove
        ? { x: this.moveStick.vector.x, z: this.moveStick.vector.y }
        : move,
      aimAngle,
      mouse: useMouseAim && aimAngle === null ? { x: this.mouse.x, y: this.mouse.y } : null,
      shoot: Boolean(this.mouseDown || this.keys.has('Space') || this.aimStick.vector.active),
    };
  }
}
