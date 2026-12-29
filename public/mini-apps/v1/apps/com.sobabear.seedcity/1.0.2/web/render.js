/**
 * Seed City — a tiny WebGL renderer for city boxes. No libraries, no assets.
 */

import { hexToRgb } from './city.js';

const FLOATS_PER_VERTEX = 13;
const VERTICES_PER_BOX = 30; // five faces, two triangles each; the bottom is never seen

const VERTEX_SHADER = `
attribute vec3 aPos;
attribute vec3 aNormal;
attribute vec3 aColor;
attribute vec4 aMeta;
uniform mat4 uViewProj;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying vec4 vMeta;
void main() {
  vWorld = aPos;
  vNormal = aNormal;
  vColor = aColor;
  vMeta = aMeta;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}
`;

const FRAGMENT_SHADER = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
varying vec4 vMeta;
uniform vec3 uLightDir;
uniform float uAmbient;
uniform vec3 uFog;
uniform float uFogNear;
uniform float uFogFar;
uniform vec3 uCamPos;
uniform vec3 uWindowLit;
uniform vec3 uWindowDark;
uniform float uLitRate;
uniform float uTime;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

void main() {
  vec3 normal = normalize(vNormal);
  vec3 lightDir = normalize(uLightDir);
  float ndl = max(dot(normal, lightDir), 0.0);
  float sky = 0.5 + 0.5 * normal.y;
  float shade = uAmbient + (1.0 - uAmbient) * (ndl * 0.85 + sky * 0.15);
  vec3 color = vColor * shade;
  float kind = vMeta.x;

  if (kind > 0.5 && kind < 1.5 && abs(normal.y) < 0.5) {
    float u = abs(normal.x) > 0.5 ? vWorld.z : vWorld.x;
    float v = vWorld.y;
    vec2 grid = vec2(u, v) / vec2(1.55, 1.9);
    vec2 cell = floor(grid);
    vec2 f = fract(grid);
    if (f.x > 0.22 && f.x < 0.78 && f.y > 0.24 && f.y < 0.76) {
      float side = (abs(normal.x) > 0.5 ? sign(normal.x) : 2.0 * sign(normal.z)) * 13.0;
      float h = hash21(cell + vec2(vMeta.y * 37.0 + side, vMeta.y * 91.0));
      float lit = step(h, uLitRate);
      vec3 glass = mix(uWindowDark, uWindowLit, lit);
      glass *= mix(0.78, 1.12, lit);
      color = mix(color, glass, 0.88);
    }
  }

  if (kind > 2.5) {
    float shimmer = 0.5 + 0.5 * sin(vWorld.x * 0.35 + vWorld.z * 0.22 + uTime * 1.2);
    color += vec3(0.05, 0.07, 0.09) * shimmer;
  }

  float dist = length(vWorld - uCamPos);
  float fog = smoothstep(uFogNear, uFogFar, dist);
  color = mix(color, uFog, fog);
  gl_FragColor = vec4(color, 1.0);
}
`;

const SKY_VERTEX_SHADER = `
attribute vec2 aPos;
varying float vT;
void main() {
  vT = 0.5 - 0.5 * aPos.y;
  gl_Position = vec4(aPos, 1.0, 1.0);
}
`;

const SKY_FRAGMENT_SHADER = `
precision mediump float;
varying float vT;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uHorizon;
void main() {
  vec3 color = mix(uSkyTop, uSkyMid, smoothstep(0.0, 0.08, vT));
  color = mix(color, uHorizon, smoothstep(0.08, 0.18, vT));
  gl_FragColor = vec4(color, 1.0);
}
`;

function compileShader(gl, type, source) {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Could not create shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'shader compile failed';
    gl.deleteShader(shader);
    throw new Error(log);
  }
  return shader;
}

function buildGeometry(boxes) {
  const data = new Float32Array(boxes.length * VERTICES_PER_BOX * FLOATS_PER_VERTEX);
  let offset = 0;
  const push = (x, y, z, nx, ny, nz, color, kind, seed) => {
    data[offset] = x;
    data[offset + 1] = y;
    data[offset + 2] = z;
    data[offset + 3] = nx;
    data[offset + 4] = ny;
    data[offset + 5] = nz;
    data[offset + 6] = color[0];
    data[offset + 7] = color[1];
    data[offset + 8] = color[2];
    data[offset + 9] = kind;
    data[offset + 10] = seed;
    data[offset + 11] = 0;
    data[offset + 12] = 0;
    offset += FLOATS_PER_VERTEX;
  };
  const quad = (a, b, c, d, nx, ny, nz, color, kind, seed) => {
    push(a[0], a[1], a[2], nx, ny, nz, color, kind, seed);
    push(b[0], b[1], b[2], nx, ny, nz, color, kind, seed);
    push(c[0], c[1], c[2], nx, ny, nz, color, kind, seed);
    push(a[0], a[1], a[2], nx, ny, nz, color, kind, seed);
    push(c[0], c[1], c[2], nx, ny, nz, color, kind, seed);
    push(d[0], d[1], d[2], nx, ny, nz, color, kind, seed);
  };

  for (const box of boxes) {
    const { x, y, z, sx, sy, sz, color, kind, seed } = box;
    const hx = sx / 2;
    const hy = sy / 2;
    const hz = sz / 2;
    // top (+Y)
    quad(
      [x - hx, y + hy, z - hz],
      [x - hx, y + hy, z + hz],
      [x + hx, y + hy, z + hz],
      [x + hx, y + hy, z - hz],
      0,
      1,
      0,
      color,
      kind,
      seed,
    );
    // +X
    quad(
      [x + hx, y - hy, z - hz],
      [x + hx, y - hy, z + hz],
      [x + hx, y + hy, z + hz],
      [x + hx, y + hy, z - hz],
      1,
      0,
      0,
      color,
      kind,
      seed,
    );
    // -X
    quad(
      [x - hx, y - hy, z + hz],
      [x - hx, y - hy, z - hz],
      [x - hx, y + hy, z - hz],
      [x - hx, y + hy, z + hz],
      -1,
      0,
      0,
      color,
      kind,
      seed,
    );
    // +Z
    quad(
      [x - hx, y - hy, z + hz],
      [x + hx, y - hy, z + hz],
      [x + hx, y + hy, z + hz],
      [x - hx, y + hy, z + hz],
      0,
      0,
      1,
      color,
      kind,
      seed,
    );
    // -Z
    quad(
      [x + hx, y - hy, z - hz],
      [x - hx, y - hy, z - hz],
      [x - hx, y + hy, z - hz],
      [x + hx, y + hy, z - hz],
      0,
      0,
      -1,
      color,
      kind,
      seed,
    );
  }
  return data;
}

function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}

function lookAt(eye, target, up) {
  const zx = eye[0] - target[0];
  const zy = eye[1] - target[1];
  const zz = eye[2] - target[2];
  const zl = Math.hypot(zx, zy, zz) || 1;
  const fx = zx / zl;
  const fy = zy / zl;
  const fz = zz / zl;
  // x = normalize(cross(up, f))
  let xx = up[1] * fz - up[2] * fy;
  let xy = up[2] * fx - up[0] * fz;
  let xz = up[0] * fy - up[1] * fx;
  const xl = Math.hypot(xx, xy, xz) || 1;
  xx /= xl;
  xy /= xl;
  xz /= xl;
  // y = cross(f, x)
  const yx = fy * xz - fz * xy;
  const yy = fz * xx - fx * xz;
  const yz = fx * xy - fy * xx;
  const ex = eye[0];
  const ey = eye[1];
  const ez = eye[2];
  return new Float32Array([
    xx,
    yx,
    fx,
    0,
    xy,
    yy,
    fy,
    0,
    xz,
    yz,
    fz,
    0,
    -(xx * ex + xy * ey + xz * ez),
    -(yx * ex + yy * ey + yz * ez),
    -(fx * ex + fy * ey + fz * ez),
    1,
  ]);
}

function multiply(a, b) {
  const out = new Float32Array(16);
  for (let col = 0; col < 4; col += 1) {
    for (let row = 0; row < 4; row += 1) {
      out[col * 4 + row] =
        a[row] * b[col * 4] +
        a[4 + row] * b[col * 4 + 1] +
        a[8 + row] * b[col * 4 + 2] +
        a[12 + row] * b[col * 4 + 3];
    }
  }
  return out;
}

function unit3(vector) {
  const length = Math.hypot(vector[0], vector[1], vector[2]) || 1;
  return [vector[0] / length, vector[1] / length, vector[2] / length];
}

/**
 * Returns null when WebGL is unavailable so the app can show its fallback.
 */
export function createCityRenderer(canvas) {
  let gl = null;
  try {
    const options = { antialias: true, alpha: false, preserveDrawingBuffer: true };
    gl = canvas.getContext('webgl', options) || canvas.getContext('experimental-webgl', options);
  } catch {
    gl = null;
  }
  if (!gl) return null;

  function linkProgram(vertexSource, fragmentSource) {
    const vertex = compileShader(gl, gl.VERTEX_SHADER, vertexSource);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource);
    const linked = gl.createProgram();
    gl.attachShader(linked, vertex);
    gl.attachShader(linked, fragment);
    gl.linkProgram(linked);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(linked, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(linked) || 'link failed');
    }
    return linked;
  }

  let program;
  let skyProgram;
  try {
    program = linkProgram(VERTEX_SHADER, FRAGMENT_SHADER);
    skyProgram = linkProgram(SKY_VERTEX_SHADER, SKY_FRAGMENT_SHADER);
  } catch {
    return null;
  }

  const skyAttribute = gl.getAttribLocation(skyProgram, 'aPos');
  const skyUniforms = {
    top: gl.getUniformLocation(skyProgram, 'uSkyTop'),
    mid: gl.getUniformLocation(skyProgram, 'uSkyMid'),
    horizon: gl.getUniformLocation(skyProgram, 'uHorizon'),
  };
  const skyBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, skyBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);

  const attributes = {
    pos: gl.getAttribLocation(program, 'aPos'),
    normal: gl.getAttribLocation(program, 'aNormal'),
    color: gl.getAttribLocation(program, 'aColor'),
    meta: gl.getAttribLocation(program, 'aMeta'),
  };
  const uniforms = {
    viewProj: gl.getUniformLocation(program, 'uViewProj'),
    lightDir: gl.getUniformLocation(program, 'uLightDir'),
    ambient: gl.getUniformLocation(program, 'uAmbient'),
    fog: gl.getUniformLocation(program, 'uFog'),
    fogNear: gl.getUniformLocation(program, 'uFogNear'),
    fogFar: gl.getUniformLocation(program, 'uFogFar'),
    camPos: gl.getUniformLocation(program, 'uCamPos'),
    windowLit: gl.getUniformLocation(program, 'uWindowLit'),
    windowDark: gl.getUniformLocation(program, 'uWindowDark'),
    litRate: gl.getUniformLocation(program, 'uLitRate'),
    time: gl.getUniformLocation(program, 'uTime'),
  };

  const buffer = gl.createBuffer();
  let vertexCount = 0;
  let current = null;
  let theme = null;

  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.disable(gl.CULL_FACE);

  function setCity(city) {
    current = city;
    const data = buildGeometry(city.boxes);
    vertexCount = data.length / FLOATS_PER_VERTEX;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    theme = {
      lightDir: unit3(city.theme.light),
      ambient: city.theme.ambient,
      skyTop: hexToRgb(city.theme.skyTop),
      skyMid: hexToRgb(city.theme.skyMid),
      fog: hexToRgb(city.theme.horizon),
      windowLit: hexToRgb(city.theme.windowLit),
      windowDark: hexToRgb(city.theme.windowDark),
      litRate: city.theme.litRate,
    };
  }

  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== width || canvas.height !== height) {
      canvas.width = width;
      canvas.height = height;
    }
  }

  function render(camera, time = 0) {
    if (!current || !theme) return;
    resize();
    gl.viewport(0, 0, canvas.width, canvas.height);

    // Sky gradient first (no depth), then clear depth and draw the city.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(skyProgram);
    gl.uniform3fv(skyUniforms.top, theme.skyTop);
    gl.uniform3fv(skyUniforms.mid, theme.skyMid);
    gl.uniform3fv(skyUniforms.horizon, theme.fog);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuffer);
    gl.enableVertexAttribArray(skyAttribute);
    gl.vertexAttribPointer(skyAttribute, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
    gl.disableVertexAttribArray(skyAttribute);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.useProgram(program);

    const aspect = canvas.width / canvas.height;
    const fovy = aspect < 0.75 ? 1.05 : 0.85;
    const projection = perspective(fovy, aspect, 1, 1600);
    const target = [0, 15, 0];
    const cosElevation = Math.cos(camera.elevation);
    const sinElevation = Math.sin(camera.elevation);
    const eye = [
      target[0] + camera.distance * cosElevation * Math.sin(camera.azimuth),
      target[1] + camera.distance * sinElevation,
      target[2] + camera.distance * cosElevation * Math.cos(camera.azimuth),
    ];
    const view = lookAt(eye, target, [0, 1, 0]);
    const viewProj = multiply(projection, view);

    gl.uniformMatrix4fv(uniforms.viewProj, false, viewProj);
    gl.uniform3fv(uniforms.lightDir, theme.lightDir);
    gl.uniform1f(uniforms.ambient, theme.ambient);
    gl.uniform3fv(uniforms.fog, theme.fog);
    gl.uniform1f(uniforms.fogNear, 160);
    gl.uniform1f(uniforms.fogFar, 500);
    gl.uniform3fv(uniforms.camPos, eye);
    gl.uniform3fv(uniforms.windowLit, theme.windowLit);
    gl.uniform3fv(uniforms.windowDark, theme.windowDark);
    gl.uniform1f(uniforms.litRate, theme.litRate);
    gl.uniform1f(uniforms.time, time);

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    const stride = FLOATS_PER_VERTEX * 4;
    gl.enableVertexAttribArray(attributes.pos);
    gl.vertexAttribPointer(attributes.pos, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(attributes.normal);
    gl.vertexAttribPointer(attributes.normal, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(attributes.color);
    gl.vertexAttribPointer(attributes.color, 3, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(attributes.meta);
    gl.vertexAttribPointer(attributes.meta, 4, gl.FLOAT, false, stride, 36);
    gl.drawArrays(gl.TRIANGLES, 0, vertexCount);
  }

  return { setCity, render, resize, gl };
}
