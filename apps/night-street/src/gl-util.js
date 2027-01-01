/**
 * Night Street — tiny matrix / colour helpers and raw WebGL2 utilities.
 * No libraries, no assets.
 */

export function vecAdd(a, b) {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function vecSub(a, b) {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function vecScale(a, s) {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function vecDot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function vecCross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function vecLength(a) {
  return Math.hypot(a[0], a[1], a[2]);
}
export function vecNormalize(a) {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}

export function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

/** sRGB hex string → linear-light RGB triple. */
export function hexToLinear(hex) {
  const value = parseInt(String(hex).replace('#', ''), 16);
  const srgb = [((value >> 16) & 255) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255];
  return srgb.map((c) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)));
}

export function scaleRgb(rgb, factor) {
  return [rgb[0] * factor, rgb[1] * factor, rgb[2] * factor];
}

export function mixRgb(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

// ------------------------------------------------------------ column-major mat4

/** Build camera basis vectors for the custom left-handed look-down-+z camera. */
export function cameraBasis(cam) {
  const yaw = cam.yaw || 0;
  const pitch = cam.pitch || 0;
  const roll = cam.roll || 0;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const forward = [sy * cp, sp, cy * cp];
  const rightBase = [cy, 0, -sy];
  const upBase = vecNormalize(vecCross(forward, rightBase));
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const right = vecNormalize(vecAdd(vecScale(rightBase, cr), vecScale(upBase, sr)));
  const up = vecNormalize(vecSub(vecScale(upBase, cr), vecScale(rightBase, sr)));
  return { forward, right, up, eye: [cam.x, cam.eye, cam.z] };
}

/**
 * Perspective projection for the custom camera: +z is in front, w = z,
 * near maps to NDC -1 and far maps to NDC +1.
 */
export function perspectiveMatrix(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2);
  const a = (far + near) / (far - near);
  const b = (-2 * far * near) / (far - near);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, a, 1,
    0, 0, b, 0,
  ]);
}

/** View matrix for camera space xc = dot(right, p-eye), yc = dot(up, p-eye), zc = dot(forward, p-eye). */
export function viewMatrixFromBasis(basis) {
  const { right: r, up: u, forward: f, eye: e } = basis;
  return new Float32Array([
    r[0], u[0], f[0], 0,
    r[1], u[1], f[1], 0,
    r[2], u[2], f[2], 0,
    -vecDot(r, e), -vecDot(u, e), -vecDot(f, e), 1,
  ]);
}

/** Column-major a * b. */
export function mat4Multiply(a, b) {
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

export function mirrorBasisY(basis) {
  return {
    right: [basis.right[0], -basis.right[1], basis.right[2]],
    up: [basis.up[0], -basis.up[1], basis.up[2]],
    forward: [basis.forward[0], -basis.forward[1], basis.forward[2]],
    eye: [basis.eye[0], -basis.eye[1], basis.eye[2]],
  };
}

// ------------------------------------------------------------ WebGL2 helpers

export function compileShader(gl, type, source, label = 'shader') {
  const shader = gl.createShader(type);
  if (!shader) throw new Error(`Could not create ${label}`);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'unknown compile error';
    gl.deleteShader(shader);
    throw new Error(`${label}: ${log}`);
  }
  return shader;
}

export function createProgram(gl, vertexSource, fragmentSource, label = 'program') {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource, `${label} vertex`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, `${label} fragment`);
  const program = gl.createProgram();
  if (!program) throw new Error(`Could not create ${label}`);
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(`${label}: ${log}`);
  }
  return program;
}

export function getUniforms(gl, program, names) {
  const out = {};
  for (const name of names) out[name] = gl.getUniformLocation(program, name);
  return out;
}

export function createColorTexture(gl, width, height, internalFormat = gl.RGBA16F, format = gl.RGBA, type = gl.HALF_FLOAT, filter = gl.LINEAR, wrap = gl.CLAMP_TO_EDGE) {
  const texture = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, width, height, 0, format, type, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.bindTexture(gl.TEXTURE_2D, null);
  return texture;
}

export function createTarget(gl, width, height, options = {}) {
  const {
    hdr = true,
    depth = false,
    wrap = gl.CLAMP_TO_EDGE,
    mipmap = false,
  } = options;
  const internalFormat = hdr ? gl.RGBA16F : gl.RGBA8;
  const type = hdr ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
  let texture = null;
  let framebuffer = null;
  let depthBuffer = null;
  try {
    texture = createColorTexture(gl, width, height, internalFormat, gl.RGBA, type, gl.LINEAR, wrap);
    if (mipmap) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
    framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    if (depth) {
      depthBuffer = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
    }
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error(`Framebuffer incomplete: 0x${status.toString(16)}`);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { framebuffer, texture, depthBuffer, width, height };
  } catch (error) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (framebuffer) gl.deleteFramebuffer(framebuffer);
    if (texture) gl.deleteTexture(texture);
    if (depthBuffer) gl.deleteRenderbuffer(depthBuffer);
    throw error;
  }
}

export function deleteTarget(gl, target) {
  if (!target) return;
  if (target.framebuffer) gl.deleteFramebuffer(target.framebuffer);
  if (target.texture) gl.deleteTexture(target.texture);
  if (target.depthBuffer) gl.deleteRenderbuffer(target.depthBuffer);
}
