/**
 * Night Street — GLSL ES 3.00 shader sources for the WebGL2 renderer.
 * Everything is generated and shaded on device; no external assets.
 */

export const FULLSCREEN_VS = `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

export const SKY_VS = `#version 300 es
out vec2 vNdc;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vNdc = p * 2.0 - 1.0;
  gl_Position = vec4(vNdc, 0.0, 1.0);
}`;

export const SKY_FS = `#version 300 es
precision highp float;
in vec2 vNdc;
out vec4 outColor;

uniform vec3 uForward;
uniform vec3 uRight;
uniform vec3 uUp;
uniform float uTanHalfFov;
uniform float uAspect;
uniform float uTime;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uMoonDir;
uniform float uMoonVis;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec3 dir = normalize(uForward + uRight * (vNdc.x * uAspect * uTanHalfFov) + uUp * (vNdc.y * uTanHalfFov));
  float h = dir.y;
  float up = clamp(h, 0.0, 1.0);

  vec3 col = mix(uHorizon, uSkyMid, smoothstep(0.0, 0.22, up));
  col = mix(col, uSkyTop, smoothstep(0.16, 0.68, up));

  float band = exp(-max(h, 0.0) * 10.0);
  float ahead = 0.4 + 0.6 * smoothstep(-0.6, 0.9, dir.z);
  col += uGlow * band * ahead * 0.16;

  vec2 skyUv = vec2(atan(dir.x, dir.z) * 1.4 + uTime * 0.004, up * 4.5);
  float cloud = vnoise(skyUv * vec2(1.8, 1.0)) * 0.65 + vnoise(skyUv * vec2(4.2, 2.3) + 3.1) * 0.35;
  cloud = smoothstep(0.46, 0.8, cloud);
  col += mix(uSkyMid, uHorizon, 0.5) * cloud * smoothstep(0.06, 0.38, up) * 0.35;

  vec2 sp = vec2(atan(dir.x, dir.z), asin(clamp(dir.y, -1.0, 1.0)));
  vec2 grid = sp * vec2(95.0, 72.0);
  vec2 cell = floor(grid);
  vec2 f = fract(grid) - 0.5;
  float sh = hash21(cell + 17.3);
  vec2 jitter = (vec2(hash21(cell + 5.1), hash21(cell + 9.7)) - 0.5) * 0.6;
  float star = step(0.972, sh) * (1.0 - smoothstep(0.0, 0.11, length(f - jitter)));
  float twinkle = 0.55 + 0.45 * sin(uTime * (0.7 + sh * 1.8) + sh * 60.0);
  col += vec3(0.72, 0.82, 1.0) * star * twinkle * smoothstep(0.08, 0.3, up) * (1.0 - band * 0.75) * 1.15;

  vec3 mdir = normalize(uMoonDir);
  float ang = acos(clamp(dot(dir, mdir), -1.0, 1.0));
  float disc = 1.0 - smoothstep(0.024, 0.03, ang);
  float halo = exp(-ang * 16.0) * 0.26 + exp(-ang * 60.0) * 0.35;
  col += vec3(0.95, 0.91, 0.78) * (disc * 1.05 + halo) * uMoonVis;

  if (h < 0.0) col = mix(uHorizon, uSkyTop, 0.15) * 0.7;
  outColor = vec4(max(col, 0.0), 1.0);
}`;

export const LIT_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec3 aColor;
layout(location = 3) in vec3 aEmissive;
layout(location = 4) in float aRough;

uniform mat4 uViewProj;

out vec3 vWorld;
out vec3 vNormal;
out vec3 vColor;
out vec3 vEmissive;
out float vRough;

void main() {
  vWorld = aPos;
  vNormal = aNormal;
  vColor = aColor;
  vEmissive = aEmissive;
  vRough = aRough;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const LIT_FS = `#version 300 es
precision highp float;

in vec3 vWorld;
in vec3 vNormal;
in vec3 vColor;
in vec3 vEmissive;
in float vRough;
out vec4 outColor;

uniform vec3 uCamPos;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform int uLightCount;
uniform vec4 uLightPos[10];
uniform vec4 uLightColor[10];

void main() {
  vec3 N = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float rough = clamp(vRough, 0.0, 1.0);

  vec3 col = vColor * mix(uAmbientGround, uAmbientSky, clamp(N.y * 0.5 + 0.5, 0.0, 1.0));
  float shininess = mix(180.0, 14.0, rough);
  float specWeight = (1.0 - rough) * 0.42;

  for (int i = 0; i < 10; i++) {
    if (i >= uLightCount) break;
    vec4 lp = uLightPos[i];
    vec3 toLight = lp.xyz - vWorld;
    float dist = length(toLight);
    float q = clamp(1.0 - dist / max(lp.w, 0.001), 0.0, 1.0);
    if (q <= 0.0) continue;
    vec3 L = toLight / max(dist, 0.001);
    float wrap = clamp((dot(N, L) + 0.22) / 1.22, 0.0, 1.0);
    float spec = specWeight * pow(max(dot(N, normalize(L + V)), 0.0), shininess);
    col += uLightColor[i].rgb * (q * q) * (vColor * wrap + vec3(spec));
  }

  col += vEmissive;

  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-dist * uFogDensity);
  fog *= mix(0.82, 1.0, exp(-max(vWorld.y, 0.0) * 0.1));
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.9));
  outColor = vec4(col, 1.0);
}`;

export const SIGN_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aOrigin;
layout(location = 2) in vec3 aRight;
layout(location = 3) in vec3 aUp;
layout(location = 4) in vec4 aUv;
layout(location = 5) in vec4 aColor;
layout(location = 6) in float aFlicker;

uniform mat4 uViewProj;

out vec2 vUv;
out vec4 vColor;
out vec3 vWorld;

void main() {
  vec3 world = aOrigin + aRight * aCorner.x + aUp * aCorner.y;
  vUv = vec2(mix(aUv.x, aUv.z, aCorner.x), mix(aUv.w, aUv.y, aCorner.y));
  vColor = vec4(aColor.rgb * aColor.a * aFlicker, 1.0);
  vWorld = world;
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const SIGN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in vec3 vWorld;
out vec4 outColor;

uniform sampler2D uAtlas;
uniform vec3 uCamPos;
uniform float uFogDensity;

void main() {
  float glyph = texture(uAtlas, vUv).a;
  if (glyph < 0.012) discard;
  float dist = length(vWorld - uCamPos);
  float fog = clamp(1.0 - exp(-dist * uFogDensity), 0.0, 0.92);
  vec3 col = vColor.rgb * glyph * mix(1.0, 0.2, fog);
  outColor = vec4(col, 1.0);
}`;

export const ROAD_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aSurf;

uniform mat4 uViewProj;
uniform float uZ0;
uniform float uZSpan;

out vec3 vWorld;
out vec3 vNormal;
out float vSurf;

void main() {
  vec3 world = vec3(aPos.x, aPos.y, uZ0 + aPos.z * uZSpan);
  vWorld = world;
  vNormal = aNormal;
  vSurf = aSurf;
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const ROAD_FS = `#version 300 es
precision highp float;

in vec3 vWorld;
in vec3 vNormal;
in float vSurf;
out vec4 outColor;

uniform vec3 uCamPos;
uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uAmbientSky;
uniform vec3 uAmbientGround;
uniform vec3 uFogColor;
uniform float uFogDensity;
uniform int uLightCount;
uniform vec4 uLightPos[10];
uniform vec4 uLightColor[10];
uniform sampler2D uPuddleTex;
uniform sampler2D uReflection;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  vec2 wxz = vWorld.xz;
  vec3 baseN = normalize(vNormal);
  vec3 V = normalize(uCamPos - vWorld);
  float dist = length(vWorld - uCamPos);

  float isSide = step(0.5, vSurf) * step(vSurf, 1.5);
  float isCurb = step(1.5, vSurf);
  float isRoad = 1.0 - step(0.5, vSurf);

  // Tileable puddle mask, gently warped and biased toward the gutters.
  vec2 puv = wxz / 26.0;
  float warpA = vnoise(wxz * 0.06 + 1.7) - 0.5;
  float warpB = vnoise(wxz * 0.05 + 8.3) - 0.5;
  puv += vec2(warpA, warpB) * 0.045;
  vec4 pfield = texture(uPuddleTex, puv);
  float absX = abs(wxz.x);
  float gutter = smoothstep(2.35, 3.1, absX) * (1.0 - smoothstep(3.26, 3.56, absX));
  float bias = 0.12 * gutter * isRoad + 0.03 * isSide;
  float puddle = smoothstep(0.49, 0.61, pfield.r + bias);
  puddle *= (1.0 - isCurb);

  float grain = vnoise(wxz * 42.0) * 0.55 + vnoise(wxz * 11.0) * 0.45;
  float wearNoise = vnoise(wxz * 6.5 + 9.0);

  vec3 asphalt = mix(vec3(0.024, 0.028, 0.038), vec3(0.055, 0.061, 0.078), grain);
  vec3 albedo = asphalt * (0.82 + 0.34 * pfield.g);
  float rough = mix(0.4 + 0.24 * pfield.g, 0.035, puddle);

  if (isRoad > 0.5) {
    float zmod = mod(wxz.y, 6.0);
    float dash = step(1.0, zmod) * (1.0 - step(3.5, zmod));
    float yellow = dash * (1.0 - smoothstep(0.07, 0.1, abs(wxz.x)));
    float white = 1.0 - smoothstep(0.032, 0.062, abs(absX - 3.06));

    float chunkIdx = floor(wxz.y / 16.0);
    float crossOn = 1.0 - step(0.5, mod(chunkIdx, 4.0));
    float zLocal = wxz.y - chunkIdx * 16.0;
    float zBand = step(0.6, zLocal) * (1.0 - step(3.6, zLocal));
    float stripe = step(fract((wxz.x + 2.6) / 1.04), 0.54) * step(-2.62, wxz.x) * step(wxz.x, 2.62);
    float crossPaint = crossOn * zBand * stripe;
    white = max(white, crossPaint);

    float wear = 0.42 + 0.58 * smoothstep(0.25, 0.72, wearNoise * 0.65 + grain * 0.35);
    float paintMask = clamp(yellow + white, 0.0, 1.0);
    albedo = mix(albedo, vec3(0.78, 0.55, 0.12), yellow * wear * 0.9);
    albedo = mix(albedo, vec3(0.52, 0.57, 0.66), white * wear * 0.82);
    rough = mix(rough, 0.15 + 0.1 * pfield.g, paintMask * wear * 0.72);
  }

  if (isSide > 0.5) {
    vec2 tileCoord = wxz / vec2(0.92, 0.92);
    vec2 tile = fract(tileCoord);
    float joint = 1.0 - smoothstep(0.0, 0.05, min(min(tile.x, 1.0 - tile.x), min(tile.y, 1.0 - tile.y)));
    float tileTone = hash21(floor(tileCoord) + 4.7);
    vec3 pavers = mix(vec3(0.062, 0.066, 0.084), vec3(0.105, 0.108, 0.13), tileTone * 0.55 + grain * 0.45);
    albedo = pavers * (1.0 - joint * 0.55);
    rough = mix(0.44 + 0.24 * pfield.g, 0.05, puddle * 0.9);
  }

  if (isCurb > 0.5) {
    albedo = mix(vec3(0.075, 0.08, 0.098), vec3(0.11, 0.115, 0.135), grain);
    rough = 0.28;
  }

  // Standing water reads darker and clearer than the damp film around it.
  albedo *= mix(1.0, 0.62, puddle);

  // Micro normals + rain ripples (two jittered ripple layers in world space).
  vec2 micro = (pfield.ba * 2.0 - 1.0) * mix(0.5, 0.24, puddle);
  micro += (vec2(vnoise(wxz * 58.0 + 1.3), vnoise(wxz * 58.0 + 9.7)) - 0.5) * mix(0.65, 0.12, puddle);
  vec2 rippleN = vec2(0.0);
  float ring = 0.0;
  if (isCurb < 0.5) {
    float wetMask = 0.06 + 0.94 * puddle;
    for (int layer = 0; layer < 2; layer++) {
      float fl = float(layer);
      float sc = layer == 0 ? 0.82 : 1.47;
      vec2 pos = wxz / sc + vec2(fl * 3.7, fl * 1.9);
      vec2 cell = floor(pos);
      vec2 f = fract(pos);
      // Ring centres and radii stay inside each cell, so ripples never clip at borders.
      float tt = uTime * (layer == 0 ? 1.2 : 0.86) + hash21(cell + fl * 17.0) * 11.0;
      vec2 center = cell + 0.5 + (vec2(hash21(cell + floor(tt) * 1.7), hash21(cell + floor(tt) * 2.3 + 5.1)) - 0.5) * 0.28;
      vec2 d = (cell + f - center) / sc;
      float cycle = fract(tt);
      float r = length(d) + 1e-4;
      float radius = cycle * 0.33;
      float ringWidth = 0.012 + 0.018 * cycle;
      float ringMask = (1.0 - smoothstep(0.0, ringWidth, abs(r - radius))) * (1.0 - cycle) * (1.0 - cycle) * wetMask;
      ring += ringMask;
      rippleN += (d / r) * ringMask;
    }
    ring *= 0.34 + 0.66 * puddle;
    micro += rippleN * 0.42;
  }

  vec3 N = normalize(vec3(baseN.x + micro.x * 0.62, baseN.y, baseN.z + micro.y * 0.62));

  vec3 col = albedo * mix(uAmbientGround, uAmbientSky, 0.8);
  float shininess = mix(190.0, 14.0, clamp(rough, 0.0, 1.0));
  float specWeight = mix(1.1, 0.36, puddle) * (1.0 - isCurb * 0.8);

  for (int i = 0; i < 10; i++) {
    if (i >= uLightCount) break;
    vec4 lp = uLightPos[i];
    vec3 toLight = lp.xyz - vWorld;
    float lightDist = length(toLight);
    float q = clamp(1.0 - lightDist / max(lp.w, 0.001), 0.0, 1.0);
    if (q <= 0.0) continue;
    vec3 L = toLight / max(lightDist, 0.001);
    float wrap = clamp((dot(N, L) + 0.1) / 1.1, 0.0, 1.0);
    float spec = specWeight * pow(max(dot(N, normalize(L + V)), 0.0), shininess);
    col += uLightColor[i].rgb * (q * q) * (albedo * wrap + vec3(spec));
  }

  // Planar reflection, blurred by roughness and stretched down wet asphalt.
  if (isCurb < 0.5) {
    vec2 screenUv = gl_FragCoord.xy / uResolution;
    float persp = clamp(1.0 / (1.0 + dist * 0.055), 0.22, 1.0);
    vec2 distort = micro * mix(0.03, 0.015, puddle) * persp;
    float lod = clamp(rough * 6.5, 0.0, 6.0);
    float spread = mix(0.084, 0.004, puddle) + rough * 0.01;
    vec3 refl = vec3(0.0);
    for (int i = 0; i < 5; i++) {
      float o = (float(i) - 2.0) * 0.5;
      vec2 uv = clamp(screenUv + distort + vec2(micro.x * 0.007 * o, o * spread), vec2(0.001), vec2(0.999));
      refl += textureLod(uReflection, uv, clamp(lod + abs(o) * rough * 1.4, 0.0, 6.0)).rgb;
    }
    refl *= 0.2;
    float ndv = clamp(dot(N, V), 0.0, 1.0);
    float fresnel = 0.025 + 0.975 * pow(1.0 - ndv, 5.0);
    float strength = mix(0.17, 0.98, puddle) * mix(0.25, 1.0, fresnel);
    strength += isRoad * (1.0 - puddle) * 0.045 * fresnel;
    col += refl * strength;
    col += vec3(0.4, 0.5, 0.7) * ring * 0.16;
  }

  float fog = 1.0 - exp(-dist * uFogDensity);
  fog *= mix(0.86, 1.0, exp(-max(vWorld.y + 0.1, 0.0) * 0.18));
  col = mix(col, uFogColor, clamp(fog, 0.0, 0.93));
  outColor = vec4(max(col, 0.0), 1.0);
}`;

export const CONE_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in float aT;

uniform mat4 uViewProj;

out vec3 vWorld;
out vec3 vNormal;
out float vT;

void main() {
  vWorld = aPos;
  vNormal = aNormal;
  vT = aT;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const CONE_FS = `#version 300 es
precision highp float;
in vec3 vWorld;
in vec3 vNormal;
in float vT;
out vec4 outColor;

uniform vec3 uCamPos;
uniform vec3 uColor;
uniform float uIntensity;
uniform float uFogDensity;
uniform float uTime;

void main() {
  vec3 V = normalize(uCamPos - vWorld);
  vec3 N = normalize(vNormal);
  float facing = pow(abs(dot(N, V)), 1.5);
  float grain = 0.82 + 0.18 * sin(vWorld.x * 2.3 + vWorld.z * 1.7 + uTime * 0.35 + sin(vWorld.z * 1.1 + uTime * 0.2));
  float vertical = mix(1.15, 0.22, pow(clamp(vT, 0.0, 1.0), 0.85));
  float edge = smoothstep(0.0, 0.05, vT) * (1.0 - smoothstep(0.94, 1.0, vT));
  float dist = length(vWorld - uCamPos);
  float fog = exp(-dist * uFogDensity * 0.9);
  float alpha = facing * grain * vertical * edge * fog;
  outColor = vec4(uColor * uIntensity * alpha, 1.0);
}`;

export const GLOW_VS = `#version 300 es
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aCenter;
layout(location = 2) in float aSize;
layout(location = 3) in vec3 aColor;
layout(location = 4) in float aIntensity;

uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;

out vec2 vUv;
out vec3 vColor;

void main() {
  vec3 world = aCenter + uCamRight * (aCorner.x * aSize) + uCamUp * (aCorner.y * aSize);
  vUv = aCorner;
  vColor = aColor * aIntensity;
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const GLOW_FS = `#version 300 es
precision highp float;
in vec2 vUv;
in vec3 vColor;
out vec4 outColor;

void main() {
  float r = length(vUv);
  if (r > 1.0) discard;
  float core = exp(-r * r * 5.0);
  float halo = pow(max(1.0 - r, 0.0), 3.0) * 0.3;
  outColor = vec4(vColor * (core + halo), 1.0);
}`;

export const RAIN_VS = `#version 300 es
uniform mat4 uViewProj;
uniform vec3 uCamPos;
uniform float uTime;
uniform float uDropCount;

out vec2 vCorner;
out float vAlpha;
out float vTint;

float h11(float n) {
  return fract(sin(n * 127.1 + 311.7) * 43758.5453123);
}

void main() {
  float fi = float(gl_InstanceID);
  vec2 corner = vec2(float(gl_VertexID & 1), float((gl_VertexID >> 1) & 1));
  float rx = h11(fi * 0.173 + 1.7);
  float ry = h11(fi * 0.291 + 5.1);
  float rz = h11(fi * 0.419 + 9.3);
  float rs = h11(fi * 0.557 + 2.9);

  float speed = 12.0 + rs * 9.0;
  float y = mod(ry * 15.0 - uTime * speed, 15.0);
  float x = mod(rx * 22.0 - uCamPos.x + 11.0, 22.0) + uCamPos.x - 11.0;
  float z = mod(rz * 28.0 - uCamPos.z + 1.0, 28.0) + uCamPos.z;

  vec3 base = vec3(x, y, z);
  vec3 dir = normalize(vec3(-0.22, -1.0, 0.04));
  vec3 toCam = uCamPos - base;
  float dist = length(toCam);
  vec3 side = normalize(cross(dir, toCam));
  float width = mix(0.0021, 0.0038, rx);
  float len = mix(0.36, 0.82, rz) * (0.7 + rs * 0.5);
  vec3 world = base + side * (corner.x - 0.5) * width * 2.0 - dir * corner.y * len;

  vCorner = corner;
  float nearFade = smoothstep(0.8, 2.4, dist);
  float farFade = 1.0 - smoothstep(20.0, 29.0, dist);
  float verticalFade = (1.0 - smoothstep(13.5, 15.0, y)) * smoothstep(0.0, 0.4, y);
  vAlpha = nearFade * farFade * verticalFade * (0.2 + 0.22 * rx) * (0.8 + 0.2 * rs);
  vTint = rx;
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const RAIN_FS = `#version 300 es
precision highp float;
in vec2 vCorner;
in float vAlpha;
in float vTint;
out vec4 outColor;

uniform vec3 uRainColor;

void main() {
  float across = 1.0 - abs(vCorner.x * 2.0 - 1.0);
  float a = smoothstep(0.0, 0.65, across) * (1.0 - vCorner.y * 0.82) * vAlpha;
  vec3 col = mix(uRainColor, vec3(1.0, 0.78, 0.9), vTint * 0.22);
  outColor = vec4(col * a, 1.0);
}`;

export const BLOOM_DOWN_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uThreshold;
uniform float uKnee;
uniform float uFirst;

vec3 tap(vec2 uv) {
  return texture(uSource, clamp(uv, vec2(0.0005), vec2(0.9995))).rgb;
}

void main() {
  vec2 t = uTexel;
  vec3 a = tap(vUv + t * vec2(-2.0, -2.0));
  vec3 b = tap(vUv + t * vec2(0.0, -2.0));
  vec3 c = tap(vUv + t * vec2(2.0, -2.0));
  vec3 d = tap(vUv + t * vec2(-2.0, 0.0));
  vec3 e = tap(vUv);
  vec3 f = tap(vUv + t * vec2(2.0, 0.0));
  vec3 g = tap(vUv + t * vec2(-2.0, 2.0));
  vec3 h = tap(vUv + t * vec2(0.0, 2.0));
  vec3 i = tap(vUv + t * vec2(2.0, 2.0));
  vec3 j = tap(vUv + t * vec2(-1.0, -1.0));
  vec3 k = tap(vUv + t * vec2(1.0, -1.0));
  vec3 l = tap(vUv + t * vec2(-1.0, 1.0));
  vec3 m = tap(vUv + t * vec2(1.0, 1.0));
  vec3 col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  col = min(col, vec3(48.0));

  if (uFirst > 0.5) {
    float br = max(col.r, max(col.g, col.b));
    float soft = clamp(br - uThreshold + uKnee, 0.0, 2.0 * uKnee);
    soft = soft * soft / (4.0 * uKnee + 0.0001);
    float contribution = max(soft, br - uThreshold) / max(br, 0.0001);
    col *= contribution;
  }
  outColor = vec4(max(col, 0.0), 1.0);
}`;

export const BLOOM_UP_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uSource;
uniform sampler2D uBase;
uniform vec2 uTexel;

vec3 tap(vec2 uv) {
  return texture(uSource, clamp(uv, vec2(0.0005), vec2(0.9995))).rgb;
}

void main() {
  vec2 t = uTexel;
  vec3 up = vec3(0.0);
  up += tap(vUv + vec2(-t.x, -t.y));
  up += tap(vUv + vec2(0.0, -t.y)) * 2.0;
  up += tap(vUv + vec2(t.x, -t.y));
  up += tap(vUv + vec2(-t.x, 0.0)) * 2.0;
  up += tap(vUv) * 4.0;
  up += tap(vUv + vec2(t.x, 0.0)) * 2.0;
  up += tap(vUv + vec2(-t.x, t.y));
  up += tap(vUv + vec2(0.0, t.y)) * 2.0;
  up += tap(vUv + vec2(t.x, t.y));
  up /= 16.0;
  vec3 base = texture(uBase, clamp(vUv, vec2(0.0005), vec2(0.9995))).rgb;
  outColor = vec4(up + base, 1.0);
}`;

export const COMPOSITE_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uScene;
uniform sampler2D uBloom;
uniform float uBloomStrength;
uniform float uExposure;
uniform float uAspect;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}

vec3 linearToSrgb(vec3 c) {
  vec3 lo = c * 12.92;
  vec3 hi = 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055;
  return mix(lo, hi, step(vec3(0.0031308), c));
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  vec3 bloom = texture(uBloom, vUv).rgb;
  // Subtle warm halation on the bloom, strongest in the wider low mips.
  vec3 halation = bloom * mix(vec3(1.0), vec3(1.14, 0.9, 0.84), 0.25);
  vec3 hdr = (scene + halation * uBloomStrength) * uExposure;
  vec3 mapped = aces(hdr);

  float luma = dot(mapped, vec3(0.2126, 0.7152, 0.0722));
  vec3 shadowTint = vec3(0.92, 1.0, 1.09);
  vec3 highTint = vec3(1.05, 1.0, 0.94);
  vec3 graded = mapped * mix(shadowTint, highTint, smoothstep(0.05, 0.75, luma));
  graded = mix(vec3(dot(graded, vec3(0.2126, 0.7152, 0.0722))), graded, 1.1);
  graded += vec3(0.006, 0.008, 0.016) * (1.0 - smoothstep(0.0, 0.45, luma));
  vec3 srgb = linearToSrgb(clamp(graded, 0.0, 1.0));
  // Gentle edge vignette baked before FXAA so the grain stays clean.
  vec2 q = (vUv - 0.5) * vec2(1.15, 1.28);
  float vig = 1.0 - smoothstep(0.28, 0.86, length(q));
  srgb *= mix(0.7, 1.0, vig);
  outColor = vec4(srgb, 1.0);
}`;

export const FINAL_FS = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;

uniform sampler2D uLdr;
uniform vec2 uResolution;
uniform float uTime;
uniform float uFxaa;

float luma(vec3 c) {
  return dot(c, vec3(0.299, 0.587, 0.114));
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  vec3 rgbM = texture(uLdr, vUv).rgb;
  if (uFxaa > 0.5) {
    vec2 rcp = 1.0 / uResolution;
    float lumaM = luma(rgbM);
    float lumaNW = luma(texture(uLdr, vUv + vec2(-1.0, -1.0) * rcp).rgb);
    float lumaNE = luma(texture(uLdr, vUv + vec2(1.0, -1.0) * rcp).rgb);
    float lumaSW = luma(texture(uLdr, vUv + vec2(-1.0, 1.0) * rcp).rgb);
    float lumaSE = luma(texture(uLdr, vUv + vec2(1.0, 1.0) * rcp).rgb);

    float lumaMin = min(lumaM, min(min(lumaNW, lumaNE), min(lumaSW, lumaSE)));
    float lumaMax = max(lumaM, max(max(lumaNW, lumaNE), max(lumaSW, lumaSE)));
    vec2 dir = vec2(
      -((lumaNW + lumaNE) - (lumaSW + lumaSE)),
      ((lumaNW + lumaSW) - (lumaNE + lumaSE))
    );
    float dirReduce = max((lumaNW + lumaNE + lumaSW + lumaSE) * 0.25 * 0.125, 1.0 / 128.0);
    float rcpDirMin = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = clamp(dir * rcpDirMin, vec2(-8.0), vec2(8.0)) * rcp;

    vec3 rgbA = 0.5 * (
      texture(uLdr, vUv + dir * (1.0 / 3.0 - 0.5)).rgb +
      texture(uLdr, vUv + dir * (2.0 / 3.0 - 0.5)).rgb
    );
    vec3 rgbB = rgbA * 0.5 + 0.25 * (
      texture(uLdr, vUv + dir * -0.5).rgb +
      texture(uLdr, vUv + dir * 0.5).rgb
    );
    float lumaB = luma(rgbB);
    if (lumaB < lumaMin || lumaB > lumaMax) rgbM = rgbA;
    else rgbM = rgbB;
  }

  // Fine 35mm-style grain, frozen with time, plus dithering against banding.
  vec2 px = gl_FragCoord.xy;
  float grain = hash12(px + floor(uTime * 24.0) * vec2(17.13, 9.71));
  vec3 col = rgbM + (grain - 0.5) * 0.026;
  col += (hash12(px * 1.7 + 3.1) - 0.5) / 255.0;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}`;
