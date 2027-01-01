/**
 * Atlantis — WebGL2 renderer.
 *
 * Passes per frame:
 *   1. static sun shadow map (rendered once; the town is static)
 *   2. sky + opaque town + boats + water + ambient particles/birds -> scene FBO
 *   3. half-resolution depth-based SSAO -> AO FBO
 *   4. AO composite, filmic grade and vignette -> canvas
 */
import { SEA_RADIUS, cameraBasis, boatStateAt, mulberry32 } from './city.js';
import {
  MAT,
  buildBirds,
  buildBoatMesh,
  buildCloudField,
  buildLandField,
  buildParticles,
  buildStaticMesh,
} from './mesh.js';
import {
  mat4FromYawPitchRoll,
  mat4Identity,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Ortho,
  mat4Perspective,
  mat4ViewFromBasis,
  srgbToLinear,
} from './math.js';
import {
  AO_FRAG,
  BIRD_FRAG,
  BIRD_VERT,
  COMPOSITE_FRAG,
  FULLSCREEN_VERT,
  PARTICLE_FRAG,
  PARTICLE_VERT,
  SCENE_FRAG,
  SCENE_VERT,
  SHADOW_FRAG,
  SHADOW_VERT,
  SKY_FRAG,
  WATER_FRAG,
  WATER_VERT,
} from './shaders.js';

const FOV_WIDE = (52 * Math.PI) / 180;
const FOV_TALL = (74 * Math.PI) / 180;
const FOV_MID = (64 * Math.PI) / 180;
const WATER_RINGS = [0, 8, 16, 24, 32, 40, 48, 56, 64, 72, 80, 88, 95, 101, 106, 110, 112.1];
const WATER_SEGMENTS = 72;

function compileShader(gl, type, source, label) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader) || 'unknown shader error';
    gl.deleteShader(shader);
    throw new Error(`Atlantis ${label} shader: ${log}`);
  }
  return shader;
}

function createProgram(gl, vertexSource, fragmentSource, label) {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertexSource, `${label} vertex`);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragmentSource, `${label} fragment`);
  const program = gl.createProgram();
  gl.attachShader(program, vs);
  gl.attachShader(program, fs);
  gl.linkProgram(program);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(program) || 'unknown link error';
    gl.deleteProgram(program);
    throw new Error(`Atlantis ${label} program: ${log}`);
  }
  return program;
}

function uniforms(gl, program, names) {
  const out = {};
  for (const name of names) out[name] = gl.getUniformLocation(program, name);
  return out;
}

function createTexture(gl, width, height, { internal, format, type, filter, wrap, compare = false, data = null }) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, width, height, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  if (compare) {
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
  }
  return tex;
}

function makeWaterGeometry(radius) {
  const verts = [];
  const rings = WATER_RINGS.map((r) => Math.min(r, radius));
  // First ring is a fan from the centre.
  const step = (Math.PI * 2) / WATER_SEGMENTS;
  for (let k = 0; k < WATER_SEGMENTS; k += 1) {
    const a0 = k * step;
    const a1 = (k + 1) * step;
    const r1 = rings[1];
    verts.push(0, 0, 0, Math.sin(a0) * r1, 0, Math.cos(a0) * r1, Math.sin(a1) * r1, 0, Math.cos(a1) * r1);
  }
  for (let i = 1; i < rings.length - 1; i += 1) {
    const r0 = rings[i];
    const r1 = rings[i + 1];
    for (let k = 0; k < WATER_SEGMENTS; k += 1) {
      const a0 = k * step;
      const a1 = (k + 1) * step;
      const s0 = Math.sin(a0), c0 = Math.cos(a0), s1 = Math.sin(a1), c1 = Math.cos(a1);
      const p00 = [s0 * r0, 0, c0 * r0];
      const p01 = [s1 * r0, 0, c1 * r0];
      const p10 = [s0 * r1, 0, c0 * r1];
      const p11 = [s1 * r1, 0, c1 * r1];
      verts.push(...p00, ...p01, ...p11, ...p00, ...p11, ...p10);
    }
  }
  return new Float32Array(verts);
}

function makeKernel(count = 12) {
  const rng = mulberry32(1337);
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const x = rng() * 2 - 1;
    const y = rng() * 2 - 1;
    const z = 0.12 + rng() * 0.88;
    const len = Math.hypot(x, y, z) || 1;
    const scale = 0.16 + (i / count) * 0.84;
    out[i * 3] = (x / len) * scale;
    out[i * 3 + 1] = (y / len) * scale;
    out[i * 3 + 2] = Math.abs(z / len) * scale;
  }
  return out;
}

function linear3(hex, factor = 1) {
  const c = srgbToLinear(hex);
  return [c[0] * factor, c[1] * factor, c[2] * factor];
}

/**
 * Create a WebGL2 renderer on `canvas`. Throws if WebGL2, shader compilation or
 * framebuffer setup fails; the renderer facade catches that and swaps to 2D.
 */
export function createWebGL2Renderer(canvas, city, options = {}) {
  const gl = canvas.getContext('webgl2', {
    alpha: false,
    antialias: false,
    depth: false,
    stencil: false,
    premultipliedAlpha: false,
    preserveDrawingBuffer: false,
    powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is unavailable');

  const onContextLost = options.onContextLost || (() => {});
  const maxTex = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 4096;
  const shadowSize = maxTex >= 4096 ? 2048 : 1024;

  // ---- programs
  const prog = {
    sky: createProgram(gl, FULLSCREEN_VERT, SKY_FRAG, 'sky'),
    scene: createProgram(gl, SCENE_VERT, SCENE_FRAG, 'scene'),
    shadow: createProgram(gl, SHADOW_VERT, SHADOW_FRAG, 'shadow'),
    water: createProgram(gl, WATER_VERT, WATER_FRAG, 'water'),
    ao: createProgram(gl, FULLSCREEN_VERT, AO_FRAG, 'ao'),
    composite: createProgram(gl, FULLSCREEN_VERT, COMPOSITE_FRAG, 'composite'),
    particle: createProgram(gl, PARTICLE_VERT, PARTICLE_FRAG, 'particle'),
    bird: createProgram(gl, BIRD_VERT, BIRD_FRAG, 'bird'),
  };
  const U = {
    sky: uniforms(gl, prog.sky, ['uInvViewProj', 'uCamPos', 'uSunDir', 'uSunColor', 'uSkyTop', 'uSkyMid', 'uSkyHorizon', 'uTime']),
    scene: uniforms(gl, prog.scene, [
      'uViewProj', 'uLightVP', 'uModel', 'uTime', 'uShadowMap', 'uCloud', 'uField', 'uSunDir', 'uSunColor',
      'uCamPos', 'uFogColor', 'uSkyAmbient', 'uGroundAmbient', 'uShadowTexel', 'uFieldExtent', 'uCloudTime',
    ]),
    shadow: uniforms(gl, prog.shadow, ['uLightVP']),
    water: uniforms(gl, prog.water, [
      'uViewProj', 'uField', 'uCloud', 'uCamPos', 'uSunDir', 'uSunColor', 'uSkyTop', 'uSkyMid', 'uSkyHorizon',
      'uFogColor', 'uShallow', 'uMid', 'uDeep', 'uFoam', 'uTime', 'uFieldExtent', 'uCloudTime',
    ]),
    ao: uniforms(gl, prog.ao, ['uDepth', 'uInvProj', 'uProj', 'uTexel', 'uKernel']),
    composite: uniforms(gl, prog.composite, ['uScene', 'uDepth', 'uAo', 'uSceneTexel']),
    particle: uniforms(gl, prog.particle, ['uViewProj', 'uCamRight', 'uCamUp', 'uTime']),
    bird: uniforms(gl, prog.bird, ['uViewProj', 'uCamRight', 'uCamUp', 'uTime']),
  };
  const emptyVAO = gl.createVertexArray();

  // ---- geometry buffers
  const staticMesh = buildStaticMesh(city);
  const staticVAO = gl.createVertexArray();
  const staticVBO = gl.createBuffer();
  gl.bindVertexArray(staticVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, staticVBO);
  gl.bufferData(gl.ARRAY_BUFFER, staticMesh.data, gl.STATIC_DRAW);
  const stride = 14 * 4;
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 24);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 40);

  // Boats each get a small local-space mesh and a model matrix per frame.
  const boats = city.boats.map((boat) => {
    const mesh = buildBoatMesh(city, boat);
    const vao = gl.createVertexArray();
    const vbo = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, stride, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 24);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, stride, 40);
    return { boat, vao, vbo, vertexCount: mesh.vertexCount };
  });

  // Water surface.
  const waterData = makeWaterGeometry(SEA_RADIUS + 0.15);
  const waterVAO = gl.createVertexArray();
  const waterVBO = gl.createBuffer();
  gl.bindVertexArray(waterVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, waterVBO);
  gl.bufferData(gl.ARRAY_BUFFER, waterData, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 12, 0);
  const waterVertexCount = waterData.length / 3;

  // Instanced particles (petals, leaves, fountain arcs, crystal motes).
  const particles = buildParticles(city);
  const particleVAO = gl.createVertexArray();
  const particleQuad = gl.createBuffer();
  const particleInstances = gl.createBuffer();
  const quadCorners = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
  gl.bindVertexArray(particleVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, particleQuad);
  gl.bufferData(gl.ARRAY_BUFFER, quadCorners, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, particleInstances);
  gl.bufferData(gl.ARRAY_BUFFER, particles.data, gl.STATIC_DRAW);
  const pStride = 15 * 4;
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 3, gl.FLOAT, false, pStride, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, pStride, 12);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 4, gl.FLOAT, false, pStride, 28);
  gl.vertexAttribDivisor(3, 1);
  gl.enableVertexAttribArray(4);
  gl.vertexAttribPointer(4, 4, gl.FLOAT, false, pStride, 44);
  gl.vertexAttribDivisor(4, 1);

  // Bird flocks.
  const birds = buildBirds(city);
  const birdVAO = gl.createVertexArray();
  const birdWingBuffer = gl.createBuffer();
  const birdInstanceBuffer = gl.createBuffer();
  const wingVerts = new Float32Array([
    0, 0, -1, 0.26, -0.52, -0.22,
    0, 0, 0.52, -0.22, 1, 0.26,
  ]);
  gl.bindVertexArray(birdVAO);
  gl.bindBuffer(gl.ARRAY_BUFFER, birdWingBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, wingVerts, gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 8, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, birdInstanceBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, birds.data, gl.STATIC_DRAW);
  const bStride = 9 * 4;
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 4, gl.FLOAT, false, bStride, 0);
  gl.vertexAttribDivisor(1, 1);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, bStride, 16);
  gl.vertexAttribDivisor(2, 1);
  gl.enableVertexAttribArray(3);
  gl.vertexAttribPointer(3, 1, gl.FLOAT, false, bStride, 32);
  gl.vertexAttribDivisor(3, 1);
  gl.bindVertexArray(null);

  // ---- procedural fields
  const landField = buildLandField(192, 124);
  const cloudField = buildCloudField(128);
  const fieldTex = createTexture(gl, landField.size, landField.size, {
    internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE, data: landField.data,
  });
  const cloudTex = createTexture(gl, cloudField.size, cloudField.size, {
    internal: gl.R8, format: gl.RED, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR, wrap: gl.REPEAT, data: cloudField.data,
  });

  // ---- shadow framebuffer
  const shadowTex = createTexture(gl, shadowSize, shadowSize, {
    internal: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT,
    filter: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE, compare: true,
  });
  const shadowFBO = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowTex, 0);
  gl.drawBuffers([gl.NONE]);
  gl.readBuffer(gl.NONE);
  if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
    throw new Error('Atlantis shadow framebuffer is incomplete');
  }

  // ---- sun matrices (static)
  const sunDir = city.sunDir;
  const lightCenter = [0, 3, 0];
  const lightEye = [
    lightCenter[0] + sunDir[0] * 180,
    lightCenter[1] + sunDir[1] * 180,
    lightCenter[2] + sunDir[2] * 180,
  ];
  const lightView = mat4LookAt(lightEye, lightCenter, [0, 1, 0]);
  const lightProj = mat4Ortho(-124, 124, -124, 124, 1, 400);
  const lightVP = mat4Multiply(lightProj, lightView);

  // Render the static shadow map once.
  gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
  gl.viewport(0, 0, shadowSize, shadowSize);
  gl.disable(gl.BLEND);
  gl.disable(gl.CULL_FACE);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LEQUAL);
  gl.depthMask(true);
  gl.clearDepth(1);
  gl.clear(gl.DEPTH_BUFFER_BIT);
  gl.useProgram(prog.shadow);
  gl.uniformMatrix4fv(U.shadow.uLightVP, false, lightVP);
  gl.bindVertexArray(staticVAO);
  gl.drawArrays(gl.TRIANGLES, 0, staticMesh.vertexCount);
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  // ---- dynamic targets
  let width = 0;
  let height = 0;
  let sceneW = 0;
  let sceneH = 0;
  let aoW = 0;
  let aoH = 0;
  let scale = 1;
  let sceneFBO = null;
  let sceneColorTex = null;
  let sceneDepthTex = null;
  let aoFBO = null;
  let aoTex = null;
  let lost = false;
  let frameCount = 0;
  let drawCalls = 0;
  const lastCamera = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 };

  const kernel = makeKernel(12);
  const fpsSamples = [];

  function destroyTargets() {
    if (sceneFBO) gl.deleteFramebuffer(sceneFBO);
    if (aoFBO) gl.deleteFramebuffer(aoFBO);
    if (sceneColorTex) gl.deleteTexture(sceneColorTex);
    if (sceneDepthTex) gl.deleteTexture(sceneDepthTex);
    if (aoTex) gl.deleteTexture(aoTex);
    sceneFBO = aoFBO = sceneColorTex = sceneDepthTex = aoTex = null;
  }

  function ensureTargets() {
    if (sceneFBO && sceneW === canvas.width && sceneH === canvas.height) return;
    destroyTargets();
    sceneW = Math.max(2, canvas.width);
    sceneH = Math.max(2, canvas.height);
    aoW = Math.max(1, Math.ceil(sceneW / 2));
    aoH = Math.max(1, Math.ceil(sceneH / 2));

    sceneColorTex = createTexture(gl, sceneW, sceneH, {
      internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE,
    });
    sceneDepthTex = createTexture(gl, sceneW, sceneH, {
      internal: gl.DEPTH_COMPONENT24, format: gl.DEPTH_COMPONENT, type: gl.UNSIGNED_INT, filter: gl.NEAREST, wrap: gl.CLAMP_TO_EDGE,
    });
    sceneFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sceneColorTex, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, sceneDepthTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Atlantis scene framebuffer is incomplete');
    }

    aoTex = createTexture(gl, aoW, aoH, {
      internal: gl.RGBA8, format: gl.RGBA, type: gl.UNSIGNED_BYTE, filter: gl.LINEAR, wrap: gl.CLAMP_TO_EDGE,
    });
    aoFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, aoFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, aoTex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      throw new Error('Atlantis AO framebuffer is incomplete');
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  function resize(force = false) {
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || canvas.clientWidth || 390));
    const cssH = Math.max(1, Math.round(rect.height || canvas.clientHeight || 844));
    const dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
    const nextW = Math.max(2, Math.round(cssW * dpr * scale));
    const nextH = Math.max(2, Math.round(cssH * dpr * scale));
    if (!force && cssW === width && cssH === height && nextW === canvas.width && nextH === canvas.height && sceneFBO) return;
    width = cssW;
    height = cssH;
    if (canvas.width !== nextW || canvas.height !== nextH) {
      canvas.width = nextW;
      canvas.height = nextH;
    }
    ensureTargets();
  }

  // ---- constant linear palette colours
  const sunColor = linear3('#fff3d6', 1.22);
  const skyAmbient = linear3('#a8d4ff', 0.62);
  const groundAmbient = linear3('#e4b88c', 0.42);
  const fogColor = linear3(city.theme.fog);

  const bindStaticTextures = () => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, cloudTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, fieldTex);
  };

  function render(camera, time) {
    if (lost) return;
    resize();
    lastCamera.x = camera.x; lastCamera.y = camera.y; lastCamera.z = camera.z;
    lastCamera.yaw = camera.yaw; lastCamera.pitch = camera.pitch; lastCamera.roll = camera.roll || 0;

    const aspect = width / Math.max(1, height);
    const fovY = aspect < 0.72 ? FOV_TALL : aspect < 1.05 ? FOV_MID : FOV_WIDE;
    const proj = mat4Perspective(fovY, aspect, 0.35, 520);
    const basis = cameraBasis(camera);
    const eye = [camera.x, camera.y, camera.z];
    const view = mat4ViewFromBasis(eye, basis);
    const viewProj = mat4Multiply(proj, view);
    const invViewProj = mat4Invert(viewProj);
    const invProj = mat4Invert(proj);
    const right = basis.right;
    const up = basis.up;
    drawCalls = 0;

    // ---------------------------------------------------- scene pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, sceneFBO);
    gl.viewport(0, 0, sceneW, sceneH);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.disable(gl.SCISSOR_TEST);
    gl.depthMask(true);
    gl.clearColor(0, 0, 0, 1);
    gl.clearDepth(1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(prog.sky);
    gl.uniformMatrix4fv(U.sky.uInvViewProj, false, invViewProj);
    gl.uniform3f(U.sky.uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform3fv(U.sky.uSunDir, sunDir);
    gl.uniform3fv(U.sky.uSunColor, sunColor);
    gl.uniform3fv(U.sky.uSkyTop, linear3(city.theme.skyTop));
    gl.uniform3fv(U.sky.uSkyMid, linear3(city.theme.skyMid));
    gl.uniform3fv(U.sky.uSkyHorizon, linear3(city.theme.skyHorizon));
    gl.uniform1f(U.sky.uTime, time);
    gl.bindVertexArray(emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls += 1;

    // Opaque town + boats.
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.useProgram(prog.scene);
    gl.uniformMatrix4fv(U.scene.uViewProj, false, viewProj);
    gl.uniformMatrix4fv(U.scene.uLightVP, false, lightVP);
    gl.uniform1f(U.scene.uTime, time);
    gl.uniform3fv(U.scene.uSunDir, sunDir);
    gl.uniform3fv(U.scene.uSunColor, sunColor);
    gl.uniform3f(U.scene.uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform3fv(U.scene.uFogColor, fogColor);
    gl.uniform3fv(U.scene.uSkyAmbient, skyAmbient);
    gl.uniform3fv(U.scene.uGroundAmbient, groundAmbient);
    gl.uniform1f(U.scene.uShadowTexel, 1.15 / shadowSize);
    gl.uniform1f(U.scene.uFieldExtent, landField.extent);
    gl.uniform1f(U.scene.uCloudTime, time);
    gl.uniform1i(U.scene.uShadowMap, 0);
    gl.uniform1i(U.scene.uCloud, 1);
    gl.uniform1i(U.scene.uField, 2);
    bindStaticTextures();
    const identity = mat4Identity();
    gl.uniformMatrix4fv(U.scene.uModel, false, identity);
    gl.bindVertexArray(staticVAO);
    gl.drawArrays(gl.TRIANGLES, 0, staticMesh.vertexCount);
    drawCalls += 1;
    for (const b of boats) {
      const s = boatStateAt(b.boat, time);
      const model = mat4FromYawPitchRoll(s.x, s.y, s.z, s.yaw, s.pitch, s.roll);
      gl.uniformMatrix4fv(U.scene.uModel, false, model);
      gl.bindVertexArray(b.vao);
      gl.drawArrays(gl.TRIANGLES, 0, b.vertexCount);
      drawCalls += 1;
    }

    // Water surface.
    gl.useProgram(prog.water);
    gl.uniformMatrix4fv(U.water.uViewProj, false, viewProj);
    bindStaticTextures();
    gl.uniform1i(U.water.uField, 2);
    gl.uniform1i(U.water.uCloud, 1);
    gl.uniform3f(U.water.uCamPos, eye[0], eye[1], eye[2]);
    gl.uniform3fv(U.water.uSunDir, sunDir);
    gl.uniform3fv(U.water.uSunColor, sunColor);
    gl.uniform3fv(U.water.uSkyTop, linear3(city.theme.skyTop));
    gl.uniform3fv(U.water.uSkyMid, linear3(city.theme.skyMid));
    gl.uniform3fv(U.water.uSkyHorizon, linear3(city.theme.skyHorizon));
    gl.uniform3fv(U.water.uFogColor, fogColor);
    gl.uniform3fv(U.water.uShallow, linear3(city.theme.waterShallow));
    gl.uniform3fv(U.water.uMid, linear3(city.theme.waterMid));
    gl.uniform3fv(U.water.uDeep, linear3(city.theme.waterDeep));
    gl.uniform3fv(U.water.uFoam, linear3(city.theme.foam));
    gl.uniform1f(U.water.uTime, time);
    gl.uniform1f(U.water.uFieldExtent, landField.extent);
    gl.uniform1f(U.water.uCloudTime, time);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    gl.bindVertexArray(waterVAO);
    gl.drawArrays(gl.TRIANGLES, 0, waterVertexCount);
    drawCalls += 1;

    // Ambient particles.
    gl.useProgram(prog.particle);
    gl.uniformMatrix4fv(U.particle.uViewProj, false, viewProj);
    gl.uniform3f(U.particle.uCamRight, right[0], right[1], right[2]);
    gl.uniform3f(U.particle.uCamUp, up[0], up[1], up[2]);
    gl.uniform1f(U.particle.uTime, time);
    gl.bindVertexArray(particleVAO);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, particles.count);
    drawCalls += 1;

    // Birds.
    gl.useProgram(prog.bird);
    gl.uniformMatrix4fv(U.bird.uViewProj, false, viewProj);
    gl.uniform3f(U.bird.uCamRight, right[0], right[1], right[2]);
    gl.uniform3f(U.bird.uCamUp, up[0], up[1], up[2]);
    gl.uniform1f(U.bird.uTime, time);
    gl.bindVertexArray(birdVAO);
    gl.drawArraysInstanced(gl.TRIANGLES, 0, 6, birds.count);
    drawCalls += 1;
    gl.disable(gl.BLEND);
    gl.depthMask(true);

    // ---------------------------------------------------- SSAO pass (half resolution)
    gl.bindFramebuffer(gl.FRAMEBUFFER, aoFBO);
    gl.viewport(0, 0, aoW, aoH);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(prog.ao);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneDepthTex);
    gl.uniform1i(U.ao.uDepth, 0);
    gl.uniformMatrix4fv(U.ao.uInvProj, false, invProj);
    gl.uniformMatrix4fv(U.ao.uProj, false, proj);
    gl.uniform2f(U.ao.uTexel, 1 / sceneW, 1 / sceneH);
    gl.uniform3fv(U.ao.uKernel, kernel);
    gl.bindVertexArray(emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls += 1;

    // ---------------------------------------------------- composite to canvas
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.useProgram(prog.composite);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, sceneColorTex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, sceneDepthTex);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, aoTex);
    gl.uniform1i(U.composite.uScene, 0);
    gl.uniform1i(U.composite.uDepth, 1);
    gl.uniform1i(U.composite.uAo, 2);
    gl.uniform2f(U.composite.uSceneTexel, 1 / sceneW, 1 / sceneH);
    gl.bindVertexArray(emptyVAO);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    drawCalls += 1;
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);

    frameCount += 1;
  }

  // Adaptive resolution: only reacts to sustained frame times from real rAF frames.

  function setFrameTime(ms) {
    fpsSamples.push(ms);
    if (fpsSamples.length > 55) fpsSamples.shift();
    if (frameCount > 50 && fpsSamples.length >= 40) {
      const avg = fpsSamples.reduce((a, b) => a + b, 0) / fpsSamples.length;
      let next = scale;
      if (avg > 27 && scale > 0.68) next = Math.max(0.68, scale * 0.88);
      else if (avg < 13 && scale < 1) next = Math.min(1, scale * 1.07);
      if (Math.abs(next - scale) > 0.02) {
        scale = next;
        fpsSamples.length = 0;
        resize(true);
      }
    }
  }

  function getInfo() {
    return {
      mode: 'webgl2',
      vertexCount: staticMesh.vertexCount,
      staticTriangles: staticMesh.triangles,
      waterVertices: waterVertexCount,
      shadowSize,
      particleCount: particles.count,
      birdCount: birds.count,
      boatCount: boats.length,
      sceneWidth: sceneW,
      sceneHeight: sceneH,
      renderScale: scale,
      drawCalls,
      lost,
      camera: { ...lastCamera },
      features: ['shadow-map', 'ssao', 'baked-vertex-ao', 'water-caustics', 'water-glitter', 'sky', 'cloud-shadows', 'instanced-particles', 'instanced-birds'],
      materials: Object.keys(MAT),
    };
  }

  function dispose() {
    lost = true;
    destroyTargets();
    gl.deleteFramebuffer(shadowFBO);
    gl.deleteTexture(shadowTex);
    gl.deleteTexture(fieldTex);
    gl.deleteTexture(cloudTex);
    gl.deleteVertexArray(staticVAO);
    gl.deleteVertexArray(waterVAO);
    gl.deleteVertexArray(particleVAO);
    gl.deleteVertexArray(birdVAO);
    gl.deleteVertexArray(emptyVAO);
    gl.deleteBuffer(staticVBO);
    gl.deleteBuffer(waterVBO);
    gl.deleteBuffer(particleQuad);
    gl.deleteBuffer(particleInstances);
    gl.deleteBuffer(birdWingBuffer);
    gl.deleteBuffer(birdInstanceBuffer);
    boats.forEach((b) => { gl.deleteVertexArray(b.vao); gl.deleteBuffer(b.vbo); });
    Object.values(prog).forEach((p) => gl.deleteProgram(p));
  }

  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
    onContextLost();
  }, false);

  return { render, resize, dispose, getInfo, setFrameTime, mode: 'webgl2' };
}
