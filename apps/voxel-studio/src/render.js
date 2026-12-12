import { basis } from './camera.js';
import { pack, VoxelWorld } from './model.js';
import { meshChunk, quad, rgb, STRIDE, wire } from './mesh.js';

const vertexSource = `
attribute vec3 position;
attribute vec3 color;
attribute vec3 normal;
uniform vec3 target, right, up, back;
uniform vec2 scale;
uniform float distance, farPlane, perspective;
varying vec3 vColor, vNormal, vPosition;
void main() {
  vec3 p = position - target;
  float z = distance - dot(p, back);
  float nearPlane = .12;
  float w = mix(1., z / distance, perspective);
  float depth = mix(2. * (z + farPlane) / (2. * farPlane) - 1.,
    ((farPlane + nearPlane) * z - 2. * farPlane * nearPlane) / ((farPlane - nearPlane) * distance), perspective);
  gl_Position = vec4(dot(p, right) * scale.x, dot(p, up) * scale.y, depth, w);
  vColor = color;
  vNormal = normal;
  vPosition = position;
}`;

const fragmentSource = `
precision mediump float;
varying vec3 vColor, vNormal, vPosition;
uniform vec3 lightDir, tint, gridColor;
uniform float ambient, diffuse, opacity, mode, size, grid, shadow;
uniform vec2 shadowShift;
uniform sampler2D footprint;
float shadowAt(vec2 p) {
  return texture2D(footprint, p / size).r * step(0., p.x) * step(p.x, size) * step(0., p.y) * step(p.y, size);
}
void main() {
  if (mode > 1.5) {
    vec2 p = vPosition.xz;
    if (mode > 3.5) p = vPosition.xy;
    else if (mode > 2.5) p = vPosition.yz;
    vec2 edge = abs(fract(p + .5) - .5);
    vec2 heavy = abs(fract(p / 4. + .5) - .5) * 4.;
    float line = max((1. - smoothstep(.008, .045, min(edge.x, edge.y))) * .40,
      (1. - smoothstep(.012, .075, min(heavy.x, heavy.y))) * .73);
    float boundary = min(min(p.x, p.y), min(size-p.x, size-p.y));
    line = max(line, 1. - smoothstep(.025, .09, boundary));
    vec2 s = p + shadowShift;
    float shade = shadowAt(s) * .24;
    shade += (shadowAt(s + vec2(1.5, 0.)) + shadowAt(s - vec2(1.5, 0.))
      + shadowAt(s + vec2(0., 1.5)) + shadowAt(s - vec2(0., 1.5))) * .12;
    shade += (shadowAt(s + vec2(2., 2.)) + shadowAt(s - vec2(2., 2.))
      + shadowAt(s + vec2(-2., 2.)) + shadowAt(s + vec2(2., -2.))) * .07;
    gl_FragColor = vec4(mix(gridColor, gridColor * .5, shade * shadow),
      (line * .46 + .10) * grid + shade * shadow * .44);
  } else {
    float amount = ambient + diffuse * max(0., dot(vNormal, lightDir));
    vec3 shaded = vColor * mix(amount, 1., mode) * mix(tint, vec3(1.), mode);
    gl_FragColor = vec4(shaded, opacity);
  }
}`;

const lighting = {
  studio: { ambient: .70, diffuse: .42, tint: [1.04, 1.01, .98], height: .76, azimuth: -0.64 },
  morning: { ambient: .73, diffuse: .47, tint: [1.12, 1.02, .89], height: .57, azimuth: .45 },
  sunset: { ambient: .59, diffuse: .60, tint: [1.25, .96, .81], height: .43, azimuth: -1.32 },
  night: { ambient: .48, diffuse: .44, tint: [.80, .97, 1.17], height: .72, azimuth: .9 },
  pastel: { ambient: .84, diffuse: .27, tint: [1.06, 1.02, 1.04], height: .92, azimuth: -.75 },
  dramatic: { ambient: .43, diffuse: .73, tint: [1.10, 1.02, .97], height: .48, azimuth: -.95 },
};

function makeProgram(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragmentSource]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  return program;
}

export class Renderer {
  constructor(canvas, onStatus) {
    this.canvas = canvas;
    this.onStatus = onStatus;
    this.world = null;
    this.preview = null;
    this.previewChanged = true;
    this.lost = false;
    this.gl = canvas.getContext('webgl', { alpha: true, antialias: true, depth: true, premultipliedAlpha: true });
    if (this.gl) {
      this.init();
      canvas.addEventListener('webglcontextlost', (event) => {
        event.preventDefault();
        this.lost = true;
        this.onStatus('contextLost');
      });
      canvas.addEventListener('webglcontextrestored', () => {
        this.lost = false;
        try {
          this.init();
          this.onStatus('');
        } catch {
          this.lost = true;
          this.onStatus('noWebGL');
        }
      });
    }
  }

  get available() { return Boolean(this.gl && !this.lost); }

  init() {
    const gl = this.gl;
    const program = makeProgram(gl);
    this.attributes = ['position', 'color', 'normal'].map((name) => gl.getAttribLocation(program, name));
    this.uniforms = Object.fromEntries(
      ['target', 'right', 'up', 'back', 'scale', 'distance', 'farPlane', 'perspective', 'lightDir', 'tint', 'ambient',
        'diffuse', 'opacity', 'mode', 'size', 'grid', 'shadow', 'shadowShift', 'gridColor', 'footprint']
        .map((name) => [name, gl.getUniformLocation(program, name)]),
    );
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.cullFace(gl.BACK);
    this.buffers = new Map();
    this.ghost = this.lines = this.plane = null;
    this.texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.markWorld();
  }

  markWorld() {
    if (this.world) for (const id of this.world.chunks.keys()) this.world.dirty.add(id);
    this.footprintDirty = true;
    this.planeKey = '';
    this.previewChanged = true;
  }

  setWorld(world) {
    if (this.available) {
      for (const buffer of this.buffers.values()) this.gl.deleteBuffer(buffer.handle);
      this.buffers.clear();
    }
    this.world = world;
    this.sliceKey = '';
    this.setPreview(null);
    this.markWorld();
  }

  setPreview(preview) {
    this.preview = preview;
    this.previewChanged = true;
  }

  replace(previous, geometry) {
    const gl = this.gl;
    if (!geometry.length) {
      if (previous) gl.deleteBuffer(previous.handle);
      return null;
    }
    const buffer = previous || { handle: gl.createBuffer() };
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer.handle);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(geometry), gl.STATIC_DRAW);
    buffer.count = geometry.length / STRIDE;
    return buffer;
  }

  prepare(slice, planeAxis, planeLevel) {
    const { gl, world } = this;
    const sliceKey = slice ? slice.axis + ':' + slice.level : 'all';
    if (sliceKey !== this.sliceKey) {
      this.sliceKey = sliceKey;
      for (const id of world.chunks.keys()) world.dirty.add(id);
    }
    if (world.dirty.size) this.footprintDirty = true;
    for (const id of world.dirty) {
      const buffer = this.replace(this.buffers.get(id), meshChunk(world, id, slice));
      if (buffer) this.buffers.set(id, buffer);
      else this.buffers.delete(id);
    }
    world.dirty.clear();
    if (this.footprintDirty) {
      const pixels = Uint8Array.from(world.columns, (n) => n ? 255 : 0);
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, world.size, world.size, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, pixels);
      this.footprintDirty = false;
    }
    const key = planeAxis + ':' + planeLevel;
    if (key !== this.planeKey) {
      const geometry = [];
      quad(geometry, planeAxis, 1, planeLevel - .016, 0, 0, world.size, world.size, [0, 0, 0]);
      this.plane = this.replace(this.plane, geometry);
      this.planeKey = key;
    }
    if (this.previewChanged) {
      const geometry = [];
      const marks = [];
      if (this.preview?.cells?.length) {
        const ghost = new VoxelWorld(world.size, this.preview.cells.map(([p, color]) => [pack(p), color]));
        for (const id of ghost.chunks.keys()) {
          for (const value of meshChunk(ghost, id)) geometry.push(value);
        }
      }
      for (const [box, color] of this.preview?.boxes || []) marks.push(...wire(box, color));
      this.ghost = this.replace(this.ghost, geometry);
      this.lines = this.replace(this.lines, marks);
      this.previewChanged = false;
    }
  }

  drawBuffer(buffer, primitive) {
    if (!buffer) return;
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer.handle);
    this.attributes.forEach((index, i) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, 3, gl.FLOAT, false, STRIDE * 4, i * 12);
    });
    gl.drawArrays(primitive, 0, buffer.count);
  }

  draw(camera, view, settings, options = {}) {
    if (!this.available || !this.world) return;
    const { gl, canvas, world, uniforms: u } = this;
    const { right, up, back } = basis(camera);
    const slice = view.slice;
    const axis = slice?.axis ?? 1;
    const level = slice?.level ?? view.plane;
    this.prepare(slice, axis, level);
    const preset = lighting[settings.light] || lighting.studio;
    const azimuth = preset.azimuth + settings.direction * Math.PI / 180;
    const horizontal = Math.sqrt(1 - preset.height ** 2);
    const direction = [Math.sin(azimuth) * horizontal, preset.height, Math.cos(azimuth) * horizontal];
    const background = rgb(settings.background ?? (options.dark ? 0x182c29 : 0xe6eee4));
    gl.viewport(0, 0, canvas.width, canvas.height);
    if (options.transparent || (settings.background === null && !options.capture)) gl.clearColor(0, 0, 0, 0);
    else gl.clearColor(...background, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform3fv(u.target, camera.target);
    gl.uniform3fv(u.right, right);
    gl.uniform3fv(u.up, up);
    gl.uniform3fv(u.back, back);
    gl.uniform2f(u.scale, canvas.height / canvas.width / camera.span, 1 / camera.span);
    gl.uniform1f(u.distance, 2.6 * camera.span);
    gl.uniform1f(u.farPlane, world.size * 8);
    gl.uniform1f(u.perspective, camera.projection === 'perspective' ? 1 : 0);
    gl.uniform3fv(u.lightDir, direction);
    gl.uniform3fv(u.tint, preset.tint);
    gl.uniform1f(u.ambient, preset.ambient);
    gl.uniform1f(u.diffuse, preset.diffuse);
    gl.uniform1f(u.size, world.size);
    const grid = !options.capture && view.grid;
    const shadow = settings.ground && !options.previewOnly && !options.transparent && !slice && level === 0;
    if (grid || shadow) {
      gl.disable(gl.CULL_FACE);
      gl.depthMask(false);
      gl.uniform1f(u.mode, axis === 1 ? 2 : axis === 0 ? 3 : 4);
      gl.uniform1f(u.grid, grid ? 1 : 0);
      gl.uniform1f(u.shadow, shadow ? 1 : 0);
      gl.uniform2f(u.shadowShift, direction[0] * 2, direction[2] * 2);
      gl.uniform3fv(u.gridColor, rgb(options.dark ? 0x6d9489 : 0x74948a));
      this.drawBuffer(this.plane, gl.TRIANGLES);
      gl.depthMask(true);
    }
    gl.enable(gl.CULL_FACE);
    gl.uniform1f(u.mode, 0);
    gl.uniform1f(u.opacity, 1);
    if (!options.previewOnly) for (const buffer of this.buffers.values()) this.drawBuffer(buffer, gl.TRIANGLES);
    if (!options.capture) {
      gl.depthMask(Boolean(options.previewOnly));
      gl.uniform1f(u.opacity, options.previewOnly ? 1 : .52);
      this.drawBuffer(this.ghost, gl.TRIANGLES);
      gl.uniform1f(u.mode, 1);
      gl.uniform1f(u.opacity, 1);
      this.drawBuffer(this.lines, gl.LINES);
      gl.depthMask(true);
    }
  }

  capture(camera, view, settings, width, height, options) {
    if (!this.available) throw new Error('WebGL unavailable');
    const image = document.createElement('canvas');
    image.width = width;
    image.height = height;
    const oldWidth = this.canvas.width, oldHeight = this.canvas.height;
    try {
      this.canvas.width = width;
      this.canvas.height = height;
      this.draw(camera, view, settings, { ...options, capture: true });
      image.getContext('2d').drawImage(this.canvas, 0, 0);
    } finally {
      this.canvas.width = oldWidth;
      this.canvas.height = oldHeight;
      this.draw(camera, view, settings, options);
    }
    return image;
  }
}
