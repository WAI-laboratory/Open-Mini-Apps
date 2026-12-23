/**
 * Underrun WebGL renderer.
 *
 * Adapted from UNDERRUN by Dominic Szablewski (phoboslab.org), MIT License.
 * Original source: https://github.com/phoboslab/underrun
 * Copyright (c) 2018 Dominic Szablewski.
 *
 * Renders the original game world into a WebGL framebuffer. Widescreen boxes
 * keep the original 320x180 framebuffer, shader maths, texture tile layout,
 * fog and lighting model. Taller boxes use viewportFor() in controls.js for the
 * framebuffer size, an x/y projection-scale uniform and a vertical lens-shift
 * uniform (applied to clip-space y) while shader lighting, fog and texture
 * maths stay unchanged. The other structural changes are a class wrapper,
 * readable names, a single static/dynamic vertex split (the original
 * re-uploaded the whole 64k-vertex buffer every frame) and graceful shader
 * error reporting.
 */
import { viewportFor } from './controls.js';

const TEXTURE_SIZE = 1024;
const TILE_SIZE = 16;
const TILE_FRACTION = TILE_SIZE / TEXTURE_SIZE;
const PIXEL_NUDGE = 0.5 / TEXTURE_SIZE;
const MAX_VERTICES = 1024 * 64;
const MAX_LIGHTS = 16;

const VERTEX_SHADER = `
attribute vec3 p;
attribute vec2 uv;
attribute vec3 n;
uniform vec3 cam;
uniform vec2 viewScale;
uniform float viewShiftY;
uniform float l[${7 * MAX_LIGHTS}];
varying vec3 vl;
varying vec2 vuv;
const mat4 v = mat4(1,0,0,0, 0,.707,.707,0, 0,-.707,.707,0, 0,-22.627,-22.627,1);
const mat4 r = mat4(1,0,0,0, 0,1,0,0, 0,0,-1,-1, 0,0,-2,0);
void main(void) {
  vl = vec3(0.3, 0.3, 0.6);
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    vec3 lp = vec3(l[i*7], l[i*7+1], l[i*7+2]);
    vl += vec3(l[i*7+3], l[i*7+4], l[i*7+5])
      * max(dot(n, normalize(lp - p)), 0.0)
      * (1.0 / (l[i*7+6] * length(lp - p)));
  }
  vuv = uv;
  gl_Position = r * v * vec4(p + cam, 1.0);
  gl_Position.x *= viewScale.x;
  gl_Position.y *= viewScale.y;
  gl_Position.y += viewShiftY * gl_Position.w;
}
`;

const FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vl;
varying vec2 vuv;
uniform sampler2D s;
void main(void) {
  vec4 t = texture2D(s, vuv);
  if (t.a < 0.8) discard;
  if (t.r > 0.95 && t.g > 0.25 && t.b == 0.0) {
    gl_FragColor = t;
  } else {
    gl_FragColor = t * vec4(vl, 1.0);
    gl_FragColor.rgb *= smoothstep(112.0, 16.0, gl_FragCoord.z / gl_FragCoord.w);
  }
  gl_FragColor.rgb = floor(gl_FragColor.rgb * 6.35) / 6.35;
}
`;

export class UnderrunRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    const options = { alpha: false, antialias: false, preserveDrawingBuffer: true };
    const gl = canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options);
    if (!gl) throw new Error('WebGL is unavailable');
    this.gl = gl;
    this.vertexBuffer = null;
    this.program = null;
    this.cameraUniform = null;
    this.scaleUniform = null;
    this.shiftUniform = null;
    this.lightUniform = null;
    this.viewport = viewportFor(320, 180);
    this.bufferData = new Float32Array(MAX_VERTICES * 8);
    this.lightData = new Float32Array(MAX_LIGHTS * 7);
    this.numVertices = 0;
    this.levelVertices = 0;
    this.numLights = 0;
    this.cameraX = 0;
    this.cameraY = 0;
    this.cameraZ = 0;
    this.init();
  }

  init() {
    const gl = this.gl;
    this.vertexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);

    this.program = gl.createProgram();
    gl.attachShader(this.program, this.compileShader(gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(this.program, this.compileShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(this.program);
    if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(this.program) || 'WebGL program link failed');
    }
    gl.useProgram(this.program);

    this.cameraUniform = gl.getUniformLocation(this.program, 'cam');
    this.scaleUniform = gl.getUniformLocation(this.program, 'viewScale');
    this.shiftUniform = gl.getUniformLocation(this.program, 'viewShiftY');
    this.lightUniform = gl.getUniformLocation(this.program, 'l');

    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);

    this.enableAttribute('p', 3, 8, 0);
    this.enableAttribute('uv', 2, 8, 3);
    this.enableAttribute('n', 3, 8, 5);
  }

  compileShader(type, source) {
    const gl = this.gl;
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader) || 'WebGL shader compile failed');
    }
    return shader;
  }

  enableAttribute(name, count, stride, offset) {
    const gl = this.gl;
    const location = gl.getAttribLocation(this.program, name);
    if (location < 0) throw new Error(`Missing shader attribute ${name}`);
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, count, gl.FLOAT, false, stride * 4, offset * 4);
  }

  setTexture(image) {
    const gl = this.gl;
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  setViewport(viewport) {
    if (!viewport) return;
    this.viewport = viewport;
    if (this.canvas.width !== viewport.width) this.canvas.width = viewport.width;
    if (this.canvas.height !== viewport.height) this.canvas.height = viewport.height;
    this.gl.viewport(0, 0, viewport.width, viewport.height);
  }

  beginGeometry() {
    this.numVertices = 0;
    this.numLights = 0;
    this.lightData.fill(1);
  }

  commitGeometry() {
    const gl = this.gl;
    this.levelVertices = this.numVertices;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.bufferData.byteLength, gl.DYNAMIC_DRAW);
    if (this.levelVertices > 0) {
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        this.bufferData.subarray(0, this.levelVertices * 8),
      );
    }
  }

  beginFrame(cameraX = this.cameraX, cameraZ = this.cameraZ) {
    this.cameraX = cameraX;
    this.cameraZ = cameraZ;
    this.numVertices = this.levelVertices;
    this.numLights = 0;
    this.lightData.fill(1);
  }

  endFrame(cameraX, cameraY, cameraZ) {
    const gl = this.gl;
    this.cameraX = cameraX;
    this.cameraY = cameraY;
    this.cameraZ = cameraZ;

    gl.uniform3f(this.cameraUniform, cameraX, cameraY, cameraZ);
    gl.uniform2f(this.scaleUniform, this.viewport.scaleX, this.viewport.scaleY);
    gl.uniform1f(this.shiftUniform, this.viewport.shiftY || 0);
    gl.uniform1fv(this.lightUniform, this.lightData);

    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
    if (this.numVertices > this.levelVertices) {
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        this.levelVertices * 8 * 4,
        this.bufferData.subarray(this.levelVertices * 8, this.numVertices * 8),
      );
    }
    gl.drawArrays(gl.TRIANGLES, 0, this.numVertices);
  }

  pushQuad(x1, y1, z1, x2, y2, z2, x3, y3, z3, x4, y4, z4, nx, ny, nz, tile) {
    if (this.numVertices + 6 > MAX_VERTICES) return;
    const data = this.bufferData;
    let index = this.numVertices * 8;
    const u1 = tile * TILE_FRACTION + PIXEL_NUDGE;
    const u2 = u1 + TILE_FRACTION - 2 * PIXEL_NUDGE;

    data[index++] = x1; data[index++] = y1; data[index++] = z1;
    data[index++] = u1; data[index++] = 0; data[index++] = nx; data[index++] = ny; data[index++] = nz;

    data[index++] = x2; data[index++] = y2; data[index++] = z2;
    data[index++] = u2; data[index++] = 0; data[index++] = nx; data[index++] = ny; data[index++] = nz;

    data[index++] = x3; data[index++] = y3; data[index++] = z3;
    data[index++] = u1; data[index++] = 1; data[index++] = nx; data[index++] = ny; data[index++] = nz;

    data[index++] = x2; data[index++] = y2; data[index++] = z2;
    data[index++] = u2; data[index++] = 0; data[index++] = nx; data[index++] = ny; data[index++] = nz;

    data[index++] = x3; data[index++] = y3; data[index++] = z3;
    data[index++] = u1; data[index++] = 1; data[index++] = nx; data[index++] = ny; data[index++] = nz;

    data[index++] = x4; data[index++] = y4; data[index++] = z4;
    data[index++] = u2; data[index++] = 1; data[index++] = nx; data[index++] = ny; data[index++] = nz;

    this.numVertices += 6;
  }

  pushSprite(x, y, z, tile) {
    // Only push sprites near to the camera.
    if (Math.abs(-x - this.cameraX) >= 128 || Math.abs(-z - this.cameraZ) >= 128) return;
    const tilt = 3 + (this.cameraZ + z) / 12;
    this.pushQuad(x, y + 6, z, x + 6, y + 6, z, x, y, z + tilt, x + 6, y, z + tilt, 0, 0, 1, tile);
  }

  pushFloor(x, z, tile) {
    this.pushQuad(x, 0, z, x + 8, 0, z, x, 0, z + 8, x + 8, 0, z + 8, 0, 1, 0, tile);
  }

  pushBlock(x, z, tileTop, tileSides) {
    const y = [8, 9, 17].includes(tileSides) ? 16 : 8;
    this.pushQuad(x, y, z, x + 8, y, z, x, y, z + 8, x + 8, y, z + 8, 0, 1, 0, tileTop);
    this.pushQuad(x + 8, y, z, x + 8, y, z + 8, x + 8, 0, z, x + 8, 0, z + 8, 1, 0, 0, tileSides);
    this.pushQuad(x, y, z + 8, x + 8, y, z + 8, x, 0, z + 8, x + 8, 0, z + 8, 0, 0, 1, tileSides);
    this.pushQuad(x, y, z, x, y, z + 8, x, 0, z, x, 0, z + 8, -1, 0, 0, tileSides);
  }

  pushLight(x, y, z, r, g, b, falloff) {
    if (!(falloff > 0) || this.numLights >= MAX_LIGHTS) return;
    const maxDistance = 128 + 1 / falloff;
    if (Math.abs(-x - this.cameraX) >= maxDistance || Math.abs(-z - this.cameraZ) >= maxDistance) return;
    const offset = this.numLights * 7;
    this.lightData[offset] = x;
    this.lightData[offset + 1] = y;
    this.lightData[offset + 2] = z;
    this.lightData[offset + 3] = r;
    this.lightData[offset + 4] = g;
    this.lightData[offset + 5] = b;
    this.lightData[offset + 6] = falloff;
    this.numLights += 1;
  }
}
