/**
 * Fluid Playground — WebGL fluid engine.
 *
 * A compact adaption of the simulation in Pavel Dobryakov's
 * WebGL-Fluid-Simulation (MIT). The solver is the same stable-fluids loop:
 * advect velocity and dye, add vorticity, project pressure, then draw with
 * bloom and shading. This file adds a mobile-first API, adaptive framebuffer
 * resizing, context-loss recovery, a light-background (ink) display path and
 * a reliable RGBA8 snapshot path.
 *
 * Copyright (c) 2017 Pavel Dobryakov — see THIRD_PARTY_NOTICES.txt.
 */

import { captureSize, canvasToBlob, flipPixels } from './capture.js';
import { canvasPixelSize, hexToUnit, isLightColor, qualityProfile, resolutionFor } from './presets.js';
import {
  BASE_VERTEX,
  BLOOM_BLUR_FRAGMENT,
  BLOOM_FINAL_FRAGMENT,
  BLOOM_PREFILTER_FRAGMENT,
  CLEAR_FRAGMENT,
  COPY_FRAGMENT,
  CURL_FRAGMENT,
  DISPLAY_FRAGMENT,
  DIVERGENCE_FRAGMENT,
  GRADIENT_SUBTRACT_FRAGMENT,
  PRESSURE_FRAGMENT,
  SPLAT_FRAGMENT,
  VORTICITY_FRAGMENT,
  advectionSource,
} from './shaders.js';

export class FluidSimulationError extends Error {
  constructor(reason) {
    super(`Fluid simulation unavailable: ${reason}`);
    this.name = 'FluidSimulationError';
    this.reason = reason;
  }
}

const CONTEXT_ATTRIBUTES = {
  alpha: false,
  depth: false,
  stencil: false,
  antialias: false,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
};

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new FluidSimulationError('shader-allocation');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    throw new FluidSimulationError('shader-compile');
  }
  return shader;
}

function createProgram(gl, vertexSource, fragmentSource) {
  const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
  const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
  const program = gl.createProgram();
  if (!program) throw new FluidSimulationError('program-allocation');
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.bindAttribLocation(program, 0, 'aPosition');
  gl.linkProgram(program);
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    gl.deleteProgram(program);
    throw new FluidSimulationError('program-link');
  }
  const uniforms = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < count; i += 1) {
    const info = gl.getActiveUniform(program, i);
    if (info) uniforms[info.name] = gl.getUniformLocation(program, info.name);
  }
  return { program, uniforms };
}

function supportsFormat(gl, internalFormat, format, type) {
  const texture = gl.createTexture();
  if (!texture) return false;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, type, null);
  const framebuffer = gl.createFramebuffer();
  if (!framebuffer) {
    gl.deleteTexture(texture);
    return false;
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.bindTexture(gl.TEXTURE_2D, null);
  gl.deleteFramebuffer(framebuffer);
  gl.deleteTexture(texture);
  return status === gl.FRAMEBUFFER_COMPLETE;
}

/** Finds the highest-precision renderable color format for this GL context. */
function findFormats(gl, isWebGL2) {
  if (isWebGL2) {
    gl.getExtension('EXT_color_buffer_float');
    gl.getExtension('EXT_color_buffer_half_float');
    const type = gl.HALF_FLOAT;
    const chain = (internalFormat, format) => {
      if (supportsFormat(gl, internalFormat, format, type)) return { internalFormat, format };
      if (internalFormat === gl.R16F) return chain(gl.RG16F, gl.RG);
      if (internalFormat === gl.RG16F) return chain(gl.RGBA16F, gl.RGBA);
      return null;
    };
    const rgba = chain(gl.RGBA16F, gl.RGBA);
    if (!rgba) throw new FluidSimulationError('no-float-render-target');
    return {
      type,
      supportLinear: true,
      rgba,
      rg: chain(gl.RG16F, gl.RG) || rgba,
      r: chain(gl.R16F, gl.RED) || rgba,
    };
  }

  const half = gl.getExtension('OES_texture_half_float');
  if (!half) throw new FluidSimulationError('no-half-float');
  const type = half.HALF_FLOAT_OES;
  if (!supportsFormat(gl, gl.RGBA, gl.RGBA, type)) throw new FluidSimulationError('no-float-render-target');
  const rgba = { internalFormat: gl.RGBA, format: gl.RGBA };
  return {
    type,
    supportLinear: Boolean(gl.getExtension('OES_texture_half_float_linear')),
    rgba,
    rg: rgba,
    r: rgba,
  };
}

function acquireContext(canvas) {
  let gl = null;
  let isWebGL2 = false;
  try {
    gl = canvas.getContext('webgl2', CONTEXT_ATTRIBUTES);
    isWebGL2 = Boolean(gl);
  } catch {
    gl = null;
  }
  if (!gl) {
    try {
      gl = canvas.getContext('webgl', CONTEXT_ATTRIBUTES) || canvas.getContext('experimental-webgl', CONTEXT_ATTRIBUTES);
    } catch {
      gl = null;
    }
  }
  if (!gl) throw new FluidSimulationError('no-webgl');
  return { gl, isWebGL2, formats: findFormats(gl, isWebGL2) };
}

function easeOutCubic(t) {
  return 1 - (1 - t) ** 3;
}

export class FluidSimulation {
  constructor(canvas, config = {}, callbacks = {}) {
    this.canvas = canvas;
    this.config = { ...config };
    this.callbacks = callbacks;
    this.kind = 'webgl1';
    this.lost = false;
    this.disposed = false;
    this.ready = false;
    this.clock = 0;
    this.bgProgress = 1;
    this.colorFrom = null;
    this.colorTo = null;
    this.lightFrom = 0;
    this.lightTo = 0;
    this.qualitySignature = '';

    const { gl, isWebGL2, formats } = acquireContext(canvas);
    this.gl = gl;
    this.isWebGL2 = isWebGL2;
    this.formats = formats;
    this.kind = isWebGL2 ? 'webgl2' : 'webgl1';

    this.onContextLost = (event) => {
      event.preventDefault();
      this.lost = true;
      this.callbacks.onContextLost?.();
    };
    this.onContextRestored = () => {
      try {
        this.rebuild();
        this.lost = false;
        this.callbacks.onContextRestored?.();
      } catch (error) {
        this.callbacks.onContextRestoreFailed?.(error);
      }
    };
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);

    this.initialize();
  }

  // MARK: - Setup

  initialize() {
    const { gl } = this;
    gl.clearColor(0, 0, 0, 1);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.CULL_FACE);
    this.initQuad();
    this.initPrograms();
    this.ready = false;
    this.initFramebuffers({ preserve: false });
    this.ready = true;
    this.syncBackground(false);
  }

  rebuild() {
    this.lost = false;
    this.ready = false;
    // Every GL object from the old context is invalid now; start clean instead
    // of asking the new context to delete stale names.
    this.dye = null;
    this.velocity = null;
    this.pressure = null;
    this.divergence = null;
    this.curl = null;
    this.bloom = null;
    this.bloomChain = [];
    this.quadBuffer = null;
    this.indexBuffer = null;
    this.qualitySignature = '';
    this.initQuad();
    this.initPrograms();
    this.initFramebuffers({ preserve: false });
    this.ready = true;
  }

  initQuad() {
    const { gl } = this;
    if (this.quadBuffer) gl.deleteBuffer(this.quadBuffer);
    if (this.indexBuffer) gl.deleteBuffer(this.indexBuffer);
    this.quadBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
    this.indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.enableVertexAttribArray(0);
  }

  initPrograms() {
    const { gl, formats } = this;
    const base = BASE_VERTEX;
    this.programs = {
      copy: createProgram(gl, base, COPY_FRAGMENT),
      clear: createProgram(gl, base, CLEAR_FRAGMENT),
      splat: createProgram(gl, base, SPLAT_FRAGMENT),
      advection: createProgram(gl, base, advectionSource(!formats.supportLinear)),
      divergence: createProgram(gl, base, DIVERGENCE_FRAGMENT),
      curl: createProgram(gl, base, CURL_FRAGMENT),
      vorticity: createProgram(gl, base, VORTICITY_FRAGMENT),
      pressure: createProgram(gl, base, PRESSURE_FRAGMENT),
      gradient: createProgram(gl, base, GRADIENT_SUBTRACT_FRAGMENT),
      bloomPrefilter: createProgram(gl, base, BLOOM_PREFILTER_FRAGMENT),
      bloomBlur: createProgram(gl, base, BLOOM_BLUR_FRAGMENT),
      bloomFinal: createProgram(gl, base, BLOOM_FINAL_FRAGMENT),
      display: createProgram(gl, base, DISPLAY_FRAGMENT),
    };
  }

  program(name) {
    const entry = this.programs[name];
    this.gl.useProgram(entry.program);
    return entry.uniforms;
  }

  bindTexture(texture, unit) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    return unit;
  }

  blit(target, clear = false) {
    const { gl } = this;
    if (target) {
      gl.viewport(0, 0, target.width, target.height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    } else {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    if (clear) {
      gl.clearColor(0, 0, 0, 1);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  }

  createFBO(width, height, internalFormat, format, type, filter) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.viewport(0, 0, width, height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D, null);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      throw new FluidSimulationError('incomplete-framebuffer');
    }
    return {
      texture,
      fbo,
      width,
      height,
      texelSizeX: 1 / width,
      texelSizeY: 1 / height,
      attach: (unit) => this.bindTexture(texture, unit),
    };
  }

  deleteFBO(target) {
    if (!target) return;
    try {
      this.gl.deleteFramebuffer(target.fbo);
      this.gl.deleteTexture(target.texture);
    } catch {
      // A lost context has already released them.
    }
  }

  createDoubleFBO(width, height, internalFormat, format, type, filter) {
    const fbo1 = this.createFBO(width, height, internalFormat, format, type, filter);
    const fbo2 = this.createFBO(width, height, internalFormat, format, type, filter);
    return {
      width,
      height,
      texelSizeX: fbo1.texelSizeX,
      texelSizeY: fbo1.texelSizeY,
      read: fbo1,
      write: fbo2,
      swap() {
        const temp = this.read;
        this.read = this.write;
        this.write = temp;
      },
    };
  }

  deleteDoubleFBO(target) {
    if (!target) return;
    this.deleteFBO(target.read);
    this.deleteFBO(target.write);
  }

  resizeFBO(target, width, height, internalFormat, format, type, filter) {
    const replacement = this.createFBO(width, height, internalFormat, format, type, filter);
    const { gl } = this;
    gl.disable(gl.BLEND);
    const uniforms = this.program('copy');
    gl.uniform1i(uniforms.uTexture, target.attach(0));
    this.blit(replacement);
    this.deleteFBO(target);
    return replacement;
  }

  resizeDoubleFBO(target, width, height, internalFormat, format, type, filter) {
    if (target.width === width && target.height === height) return target;
    const read = this.resizeFBO(target.read, width, height, internalFormat, format, type, filter);
    this.deleteFBO(target.write);
    const write = this.createFBO(width, height, internalFormat, format, type, filter);
    return {
      width,
      height,
      texelSizeX: 1 / width,
      texelSizeY: 1 / height,
      read,
      write,
      swap() {
        const temp = this.read;
        this.read = this.write;
        this.write = temp;
      },
    };
  }

  clearFBO(target) {
    const { gl } = this;
    // Clear with the framebuffer's own clear, not by sampling the target into
    // itself (which is a feedback loop and leaves old dye behind). This is what
    // makes switching worlds start from a clean canvas.
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    gl.viewport(0, 0, target.width, target.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  clearDoubleFBO(target) {
    this.clearFBO(target.read);
    this.clearFBO(target.write);
  }

  initFramebuffers({ preserve = true } = {}) {
    const { gl, formats } = this;
    const { width, height } = this.canvasSize();
    const quality = this.config.quality || qualityProfile('balanced');
    const sim = resolutionFor(quality.sim, width, height);
    const dye = resolutionFor(quality.dye, width, height);
    const filter = formats.supportLinear ? gl.LINEAR : gl.NEAREST;
    const { type, rgba, rg, r } = formats;

    gl.disable(gl.BLEND);
    const canPreserve = preserve && this.ready && this.dye && this.velocity;
    if (canPreserve) {
      this.dye = this.resizeDoubleFBO(this.dye, dye.width, dye.height, rgba.internalFormat, rgba.format, type, filter);
      this.velocity = this.resizeDoubleFBO(this.velocity, sim.width, sim.height, rg.internalFormat, rg.format, type, filter);
    } else {
      this.deleteDoubleFBO(this.dye);
      this.deleteDoubleFBO(this.velocity);
      this.dye = this.createDoubleFBO(dye.width, dye.height, rgba.internalFormat, rgba.format, type, filter);
      this.velocity = this.createDoubleFBO(sim.width, sim.height, rg.internalFormat, rg.format, type, filter);
    }

    this.deleteFBO(this.divergence);
    this.deleteFBO(this.curl);
    this.deleteDoubleFBO(this.pressure);
    this.divergence = this.createFBO(sim.width, sim.height, r.internalFormat, r.format, type, gl.NEAREST);
    this.curl = this.createFBO(sim.width, sim.height, r.internalFormat, r.format, type, gl.NEAREST);
    this.pressure = this.createDoubleFBO(sim.width, sim.height, r.internalFormat, r.format, type, gl.NEAREST);

    this.initBloomFramebuffers();
    this.qualitySignature = this.signature();
    this.clock = 0;
  }

  initBloomFramebuffers() {
    const { gl, formats } = this;
    const { width, height } = this.canvasSize();
    const quality = this.config.quality || qualityProfile('balanced');
    const res = resolutionFor(quality.bloomResolution, width, height);
    const filter = formats.supportLinear ? gl.LINEAR : gl.NEAREST;
    if (this.bloom) this.deleteFBO(this.bloom);
    for (const fbo of this.bloomChain || []) this.deleteFBO(fbo);
    this.bloom = this.createFBO(res.width, res.height, formats.rgba.internalFormat, formats.rgba.format, formats.type, filter);
    this.bloomChain = [];
    for (let i = 0; i < quality.bloomIterations; i += 1) {
      const width = res.width >> (i + 1);
      const height = res.height >> (i + 1);
      if (width < 2 || height < 2) break;
      this.bloomChain.push(this.createFBO(width, height, formats.rgba.internalFormat, formats.rgba.format, formats.type, filter));
    }
  }

  signature() {
    const quality = this.config.quality || {};
    return [
      quality.sim,
      quality.dye,
      quality.pressureIterations,
      quality.bloomIterations,
      quality.bloomResolution,
      this.canvas.width,
      this.canvas.height,
    ].join(':');
  }

  canvasSize() {
    return { width: Math.max(1, this.canvas.width), height: Math.max(1, this.canvas.height) };
  }

  // MARK: - Public API

  setConfig(next = {}) {
    const previous = this.config;
    this.config = { ...previous, ...next };
    const qualityChanged = this.signature() !== this.qualitySignature;
    if (qualityChanged && this.ready && !this.lost) {
      this.initFramebuffers({ preserve: true });
    }
    if (previous.background !== this.config.background || previous.background2 !== this.config.background2) {
      this.syncBackground(true);
    }
  }

  syncBackground(animate) {
    const { background, background2 } = this.config;
    const first = hexToUnit(background) || [0, 0, 0];
    const second = hexToUnit(background2) || first;
    const light = isLightColor(background) ? 1 : 0;
    if (!animate || !this.colorTo) {
      this.colorFrom = [first, second];
      this.colorTo = [first, second];
      this.lightFrom = light;
      this.lightTo = light;
      this.bgProgress = 1;
      return;
    }
    this.colorFrom = [this.currentBackground(), this.currentBackground2()];
    this.lightFrom = this.currentLight();
    this.colorTo = [first, second];
    this.lightTo = light;
    this.bgProgress = 0;
  }

  currentBackground() {
    const t = easeOutCubic(this.bgProgress);
    const from = (this.colorFrom && this.colorFrom[0]) || [0, 0, 0];
    const to = (this.colorTo && this.colorTo[0]) || from;
    return from.map((channel, index) => channel + (to[index] - channel) * t);
  }

  currentBackground2() {
    const t = easeOutCubic(this.bgProgress);
    const from = (this.colorFrom && this.colorFrom[1]) || [0, 0, 0];
    const to = (this.colorTo && this.colorTo[1]) || from;
    return from.map((channel, index) => channel + (to[index] - channel) * t);
  }

  currentLight() {
    return this.lightFrom + (this.lightTo - this.lightFrom) * easeOutCubic(this.bgProgress);
  }

  get size() {
    return this.canvasSize();
  }

  get aspect() {
    const { width, height } = this.canvasSize();
    return width / height;
  }

  resizeIfNeeded() {
    if (this.disposed || this.lost || !this.ready) return false;
    const cssWidth = this.canvas.clientWidth || this.canvas.getBoundingClientRect().width;
    const cssHeight = this.canvas.clientHeight || this.canvas.getBoundingClientRect().height;
    if (!cssWidth || !cssHeight) return false;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const quality = this.config.quality || qualityProfile('balanced');
    const target = canvasPixelSize(cssWidth, cssHeight, dpr, quality.dprCap || 1.5);
    const width = target.width;
    const height = target.height;
    if (width < 2 || height < 2) return false;
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
      this.qualitySignature = '';
      this.initFramebuffers({ preserve: true });
      return true;
    }
    return false;
  }

  step(dt) {
    if (!this.ready || this.lost || this.disposed) return;
    const { gl } = this;
    const config = this.config;
    const quality = config.quality || qualityProfile('balanced');
    const speed = Number.isFinite(config.speed) ? config.speed : 1;
    const delta = Math.min(Math.max(0.001, Number(dt) || 0.016), 1 / 30) * speed;
    this.clock += delta;
    gl.disable(gl.BLEND);

    let uniforms = this.program('curl');
    gl.uniform2f(uniforms.texelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    gl.uniform1i(uniforms.uVelocity, this.velocity.read.attach(0));
    this.blit(this.curl);

    uniforms = this.program('vorticity');
    gl.uniform2f(uniforms.texelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    gl.uniform1i(uniforms.uVelocity, this.velocity.read.attach(0));
    gl.uniform1i(uniforms.uCurl, this.curl.attach(1));
    gl.uniform1f(uniforms.curl, config.swirl);
    gl.uniform1f(uniforms.dt, delta);
    this.blit(this.velocity.write);
    this.velocity.swap();

    uniforms = this.program('divergence');
    gl.uniform2f(uniforms.texelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    gl.uniform1i(uniforms.uVelocity, this.velocity.read.attach(0));
    this.blit(this.divergence);

    uniforms = this.program('clear');
    gl.uniform1i(uniforms.uTexture, this.pressure.read.attach(0));
    gl.uniform1f(uniforms.value, config.pressure);
    this.blit(this.pressure.write);
    this.pressure.swap();

    uniforms = this.program('pressure');
    gl.uniform2f(uniforms.texelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    gl.uniform1i(uniforms.uDivergence, this.divergence.attach(0));
    for (let i = 0; i < quality.pressureIterations; i += 1) {
      gl.uniform1i(uniforms.uPressure, this.pressure.read.attach(1));
      this.blit(this.pressure.write);
      this.pressure.swap();
    }

    uniforms = this.program('gradient');
    gl.uniform2f(uniforms.texelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    gl.uniform1i(uniforms.uPressure, this.pressure.read.attach(0));
    gl.uniform1i(uniforms.uVelocity, this.velocity.read.attach(1));
    this.blit(this.velocity.write);
    this.velocity.swap();

    uniforms = this.program('advection');
    gl.uniform2f(uniforms.texelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    if (!this.formats.supportLinear) {
      gl.uniform2f(uniforms.dyeTexelSize, this.velocity.texelSizeX, this.velocity.texelSizeY);
    }
    const velocityId = this.velocity.read.attach(0);
    gl.uniform1i(uniforms.uVelocity, velocityId);
    gl.uniform1i(uniforms.uSource, velocityId);
    gl.uniform1f(uniforms.dt, delta);
    gl.uniform1f(uniforms.dissipation, config.velocityFade);
    this.blit(this.velocity.write);
    this.velocity.swap();

    if (!this.formats.supportLinear) {
      gl.uniform2f(uniforms.dyeTexelSize, this.dye.texelSizeX, this.dye.texelSizeY);
    }
    gl.uniform1i(uniforms.uVelocity, this.velocity.read.attach(0));
    gl.uniform1i(uniforms.uSource, this.dye.read.attach(1));
    gl.uniform1f(uniforms.dissipation, config.colorFade);
    this.blit(this.dye.write);
    this.dye.swap();
  }

  splat(x, y, dx, dy, color, { radius = this.config.brush || 0.25, strength = 1 } = {}) {
    if (!this.ready || this.lost || this.disposed) return;
    const { gl } = this;
    gl.disable(gl.BLEND);
    const uniforms = this.program('splat');
    gl.uniform1i(uniforms.uTarget, this.velocity.read.attach(0));
    gl.uniform1f(uniforms.aspectRatio, this.aspect);
    gl.uniform2f(uniforms.point, x, y);
    gl.uniform3f(uniforms.color, dx, dy, 0);
    const aspect = this.aspect;
    let splatRadius = Math.max(0.0001, radius) / 100;
    if (aspect > 1) splatRadius *= aspect;
    gl.uniform1f(uniforms.radius, splatRadius);
    this.blit(this.velocity.write);
    this.velocity.swap();

    const scale = Math.max(0.1, strength);
    gl.uniform1i(uniforms.uTarget, this.dye.read.attach(0));
    gl.uniform3f(uniforms.color, color[0] * scale, color[1] * scale, color[2] * scale);
    this.blit(this.dye.write);
    this.dye.swap();
  }

  clear() {
    if (!this.ready || this.lost || this.disposed) return;
    const { gl } = this;
    gl.disable(gl.BLEND);
    this.clearDoubleFBO(this.dye);
    this.clearDoubleFBO(this.velocity);
    this.clearDoubleFBO(this.pressure);
    this.clearFBO(this.divergence);
    this.clearFBO(this.curl);
    if (this.bloom) this.clearFBO(this.bloom);
    for (const fbo of this.bloomChain || []) this.clearFBO(fbo);
  }

  render() {
    if (!this.ready || this.lost || this.disposed) return;
    this.renderDisplay({ target: null, width: this.canvas.width, height: this.canvas.height });
  }

  applyBloom() {
    const { gl } = this;
    const config = this.config;
    if (!this.bloom || this.bloomChain.length < 2 || !(config.bloom > 0.001)) return false;
    let last = this.bloom;
    gl.disable(gl.BLEND);

    let uniforms = this.program('bloomPrefilter');
    const threshold = Number(this.config.bloomThreshold) || 0.55;
    const knee = threshold * 0.7 + 0.0001;
    gl.uniform3f(uniforms.curve, threshold - knee, knee * 2, 0.25 / knee);
    gl.uniform1f(uniforms.threshold, threshold);
    gl.uniform1i(uniforms.uTexture, this.dye.read.attach(0));
    this.blit(last);

    uniforms = this.program('bloomBlur');
    for (const destination of this.bloomChain) {
      gl.uniform2f(uniforms.texelSize, last.texelSizeX, last.texelSizeY);
      gl.uniform1i(uniforms.uTexture, last.attach(0));
      this.blit(destination);
      last = destination;
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = this.bloomChain.length - 2; i >= 0; i -= 1) {
      const destination = this.bloomChain[i];
      gl.uniform2f(uniforms.texelSize, last.texelSizeX, last.texelSizeY);
      gl.uniform1i(uniforms.uTexture, last.attach(0));
      this.blit(destination);
      last = destination;
    }
    gl.disable(gl.BLEND);

    uniforms = this.program('bloomFinal');
    gl.uniform2f(uniforms.texelSize, last.texelSizeX, last.texelSizeY);
    gl.uniform1i(uniforms.uTexture, last.attach(0));
    gl.uniform1f(uniforms.intensity, config.bloom);
    this.blit(this.bloom);
    return true;
  }

  renderDisplay({ target, width, height }) {
    const { gl } = this;
    if (this.bgProgress < 1) this.bgProgress = Math.min(1, this.bgProgress + 1 / 54);
    const bloomReady = this.applyBloom();
    if (target) {
      gl.viewport(0, 0, width, height);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
    } else {
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    gl.disable(gl.BLEND);
    const uniforms = this.program('display');
    gl.uniform2f(uniforms.texelSize, 1 / width, 1 / height);
    gl.uniform1i(uniforms.uTexture, this.dye.read.attach(0));
    gl.uniform1i(uniforms.uBloom, bloomReady ? this.bloom.attach(1) : this.dye.read.attach(1));
    gl.uniform3f(uniforms.uBackground, ...this.currentBackground());
    gl.uniform3f(uniforms.uBackground2, ...this.currentBackground2());
    gl.uniform1f(uniforms.uGradient, 0.85);
    gl.uniform1f(uniforms.uLight, this.currentLight());
    gl.uniform1f(uniforms.uBloomOn, bloomReady ? 1 : 0);
    gl.uniform1f(uniforms.uBloomAmount, Number(this.config.bloom) || 0);
    gl.uniform1f(uniforms.uStars, Number(this.config.stars) || 0);
    gl.uniform1f(uniforms.uVignette, Number(this.config.vignette) || 0);
    gl.uniform1f(uniforms.uAspect, width / height);
    gl.uniform1f(uniforms.uTime, this.clock);
    this.blit(target);
  }

  /** Renders one PNG at up to 2560 px on the long edge. */
  async capture() {
    if (!this.ready || this.lost || this.disposed) throw new FluidSimulationError('not-ready');
    this.resizeIfNeeded();
    const { gl } = this;
    const maxTexture = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 2048;
    const maxEdge = Math.min(2560, maxTexture);
    const cssWidth = this.canvas.clientWidth || Math.round(this.canvas.width / (window.devicePixelRatio || 1));
    const cssHeight = this.canvas.clientHeight || Math.round(this.canvas.height / (window.devicePixelRatio || 1));
    // Render above the on-screen backing store so saving a moment feels like a
    // photograph, not a screenshot of a lower-resolution buffer.
    const { width, height } = captureSize(cssWidth * 3, cssHeight * 3, maxEdge);
    const internalFormat = this.isWebGL2 ? gl.RGBA8 : gl.RGBA;
    const target = this.createFBO(width, height, internalFormat, gl.RGBA, gl.UNSIGNED_BYTE, gl.NEAREST);
    if (!target) throw new FluidSimulationError('capture-target');
    try {
      this.renderDisplay({ target, width, height });
      const pixels = new Uint8Array(width * height * 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      const flipped = flipPixels(pixels, width, height);
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new FluidSimulationError('capture-canvas');
      const image = context.createImageData(width, height);
      image.data.set(flipped);
      context.putImageData(image, 0, 0);
      const blob = await canvasToBlob(canvas);
      if (!blob) throw new FluidSimulationError('capture-encode');
      return { blob, width, height };
    } finally {
      this.deleteFBO(target);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
      if (this.ready && !this.lost && !this.disposed) {
        try {
          this.renderDisplay({ target: null, width: this.canvas.width, height: this.canvas.height });
        } catch {
          // The next frame will draw again.
        }
      }
    }
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onContextRestored);
    try {
      const { gl } = this;
      this.deleteDoubleFBO(this.dye);
      this.deleteDoubleFBO(this.velocity);
      this.deleteDoubleFBO(this.pressure);
      this.deleteFBO(this.divergence);
      this.deleteFBO(this.curl);
      this.deleteFBO(this.bloom);
      for (const fbo of this.bloomChain || []) this.deleteFBO(fbo);
      for (const entry of Object.values(this.programs || {})) gl.deleteProgram(entry.program);
      gl.deleteBuffer(this.quadBuffer);
      gl.deleteBuffer(this.indexBuffer);
    } catch {
      // The context may already be gone.
    }
  }
}

/** Factory; throws FluidSimulationError when WebGL or float targets are missing. */
export function createFluidSimulation(canvas, config, callbacks) {
  return new FluidSimulation(canvas, config, callbacks);
}
