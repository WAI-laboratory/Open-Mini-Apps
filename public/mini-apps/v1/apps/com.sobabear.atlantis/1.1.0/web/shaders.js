/** GLSL ES 3.00 shaders for the Atlantis WebGL2 renderer. No external assets. */

export const FULLSCREEN_VERT = `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0);
  vUv = p * 0.5 + 0.5;
  gl_Position = vec4(p, 0.0, 1.0);
}`;

export const SKY_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform mat4 uInvViewProj;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform float uTime;
out vec4 outColor;

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p) {
  float s = 0.0;
  float a = 0.5;
  mat2 rot = mat2(0.8, -0.6, 0.6, 0.8);
  for (int i = 0; i < 5; i++) {
    s += a * vnoise(p);
    p = rot * p * 2.03 + 11.7;
    a *= 0.5;
  }
  return s;
}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  vec4 far = uInvViewProj * vec4(ndc, 1.0, 1.0);
  far /= far.w;
  vec3 dir = normalize(far.xyz - uCamPos);
  float h = dir.y;

  vec3 col = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.3, h));
  col = mix(col, uSkyTop, smoothstep(0.15, 0.88, h));
  // Warm the horizon so the diorama sits in hazy Mediterranean light.
  col = mix(uSkyHorizon * 1.08, col, smoothstep(-0.03, 0.16, h));
  // A faint band of sea haze below the horizon (mostly hidden by the sea).
  col = mix(uSkyHorizon, col, smoothstep(-0.2, 0.02, h));

  float sd = max(dot(dir, normalize(uSunDir)), 0.0);
  vec3 sunGlow = uSunColor * (pow(sd, 1200.0) * 3.4 + pow(sd, 90.0) * 0.34 + pow(sd, 10.0) * 0.12);
  col += sunGlow;

  if (h > 0.008) {
    vec2 cuv = dir.xz / (h + 0.16) * 0.62 + vec2(uTime * 0.006, uTime * 0.0032);
    float base = fbm(cuv * 1.65 + 1.3);
    float detail = fbm(cuv * 4.1 - 2.2);
    float cov = smoothstep(0.5, 0.74, base * 0.82 + detail * 0.26);
    float lit = fbm(cuv * 2.7 + 7.2);
    vec3 cloudLit = vec3(1.0, 0.955, 0.885);
    vec3 cloudShade = vec3(0.66, 0.75, 0.86);
    vec3 ccol = mix(cloudShade, cloudLit, smoothstep(0.32, 0.72, lit + (sd * 0.22)));
    ccol += uSunColor * pow(sd, 8.0) * 0.22;
    float fade = smoothstep(0.008, 0.15, h);
    col = mix(col, ccol, cov * fade * 0.92);
  }

  outColor = vec4(col, 1.0);
}`;

export const SHADOW_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uLightVP;
void main() {
  gl_Position = uLightVP * vec4(aPos, 1.0);
}`;

export const SHADOW_FRAG = `#version 300 es
precision highp float;
void main() {}`;

export const SCENE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec4 aColor;
layout(location = 3) in vec4 aExtra;
uniform mat4 uViewProj;
uniform mat4 uLightVP;
uniform mat4 uModel;
uniform float uTime;
out vec3 vWorld;
out vec3 vNormal;
out vec4 vColor;
out vec4 vExtra;
out vec4 vLightPos;

void main() {
  vec3 p = aPos;
  vec3 n = aNormal;
  float mat = aExtra.x;

  // The crystal spire turns slowly around the piazza centre.
  if (mat > 7.5 && mat < 8.5) {
    float ang = uTime * 0.24;
    float ca = cos(ang);
    float sa = sin(ang);
    mat2 rot = mat2(ca, -sa, sa, ca);
    p.xz = rot * p.xz;
    n.xz = rot * n.xz;
  }

  float sway = aExtra.y;
  if (sway > 0.0005) {
    float ph = aExtra.z + p.x * 0.21 + p.z * 0.17;
    float wind = sin(uTime * 2.05 + ph) * 0.62 + sin(uTime * 3.4 + ph * 1.7 + p.y * 0.35) * 0.38;
    float amp = (mat > 3.5 && mat < 4.5) ? 0.38 : ((mat > 10.5 && mat < 11.5) ? 0.11 : 0.085);
    vec3 windDir = vec3(0.8, 0.14, 0.56);
    p += windDir * (wind * sway * amp);
    p.y += sin(uTime * 4.2 + ph * 1.9) * sway * amp * 0.25;
  }

  vec4 world = uModel * vec4(p, 1.0);
  n = normalize(mat3(uModel) * n);

  vWorld = world.xyz;
  vNormal = n;
  vColor = aColor;
  vExtra = aExtra;
  vLightPos = uLightVP * world;
  gl_Position = uViewProj * world;
}`;

export const SCENE_FRAG = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vWorld;
in vec3 vNormal;
in vec4 vColor;
in vec4 vExtra;
in vec4 vLightPos;
uniform sampler2DShadow uShadowMap;
uniform sampler2D uCloud;
uniform sampler2D uField;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uCamPos;
uniform vec3 uFogColor;
uniform vec3 uSkyAmbient;
uniform vec3 uGroundAmbient;
uniform float uTime;
uniform float uShadowTexel;
uniform float uFieldExtent;
uniform float uCloudTime;
out vec4 outColor;

float causticPattern(vec2 p, float t) {
  vec2 q = p * 0.62;
  float c1 = sin(q.x * 1.7 + t * 0.62 + sin(q.y * 1.35 + t * 0.42) * 1.55)
           * cos(q.y * 1.45 - t * 0.48 + sin(q.x * 1.15 - t * 0.36) * 1.45);
  vec2 q2 = q * 1.62 + vec2(1.7, -0.8);
  float c2 = sin(q2.x * 1.5 - t * 0.8 + sin(q2.y * 1.25 + t * 0.5) * 1.35)
           * cos(q2.y * 1.6 + t * 0.55 + sin(q2.x * 1.1 - t * 0.3) * 1.25);
  float w = max(0.0, 0.52 - abs(c1 + c2 * 0.55) * 0.52);
  return pow(w, 3.2) * 3.2;
}

float shadowFactor(vec4 lightPos, vec3 N) {
  vec3 proj = lightPos.xyz / lightPos.w * 0.5 + 0.5;
  if (proj.x < 0.003 || proj.x > 0.997 || proj.y < 0.003 || proj.y > 0.997 || proj.z > 1.0) return 1.0;
  float ndl = max(dot(N, uSunDir), 0.0);
  float ref = proj.z - (0.0011 + 0.0023 * (1.0 - ndl));
  float sum = 0.0;
  for (int x = -1; x <= 1; x++) {
    for (int y = -1; y <= 1; y++) {
      vec2 uv = proj.xy + vec2(float(x), float(y)) * uShadowTexel;
      sum += texture(uShadowMap, vec3(uv, ref));
    }
  }
  return sum / 9.0;
}

void main() {
  vec3 V = normalize(uCamPos - vWorld);
  vec3 N = normalize(vNormal);
  float mat = vExtra.x;
  bool doubleSided = (mat > 2.5 && mat < 4.5) || (mat > 9.5 && mat < 10.5);
  if (doubleSided) {
    // Thin leaves, petals and cloth: use the camera-facing geometric normal.
    vec3 gn = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (dot(gn, V) < 0.0) gn = -gn;
    N = normalize(mix(N, gn, 0.7));
  }
  if (mat > 7.5 && mat < 8.5) {
    if (dot(N, V) < 0.0) N = -N;
  }

  vec3 base = vColor.rgb;
  float ao = vColor.a;
  vec2 fieldUv = (vWorld.xz + vec2(uFieldExtent)) / (2.0 * uFieldExtent);
  float field = texture(uField, fieldUv).r;
  float sunDist = field * 24.0;

  float sh = shadowFactor(vLightPos, N);
  vec2 cloudUv = vWorld.xz * 0.0068 + vec2(-0.011, -0.004) * uCloudTime + vWorld.y * 0.0018;
  float cloud = texture(uCloud, cloudUv).r;
  float cloudSh = 1.0 - cloud * 0.56;
  float sunVis = sh * cloudSh;

  float rawNdl = dot(N, uSunDir);
  float ndl = max(rawNdl, 0.0);
  float wrapped = clamp((rawNdl + 0.42) / 1.42, 0.0, 1.0);
  float diffuseTerm = doubleSided ? wrapped : ndl;

  float hemi = N.y * 0.5 + 0.5;
  vec3 ambient = mix(uGroundAmbient, uSkyAmbient, hemi) * ao;
  vec3 sun = uSunColor * (diffuseTerm * sunVis);
  vec3 col;

  if (mat > 12.5 && mat < 13.5) {
    // Fountain water: shallow turquoise with moving ripples.
    float ca = causticPattern(vWorld.xz * 1.15, uTime * 1.15);
    float rip = sin(length(vWorld.xz) * 5.2 - uTime * 2.4) * 0.5 + 0.5;
    vec3 body = mix(base, vec3(0.11, 0.6, 0.8), 0.3);
    col = body * (ambient * 1.05 + sun * 0.62);
    col += vec3(0.62, 1.0, 0.96) * (ca * 0.36 + rip * 0.07) * (0.45 + 0.55 * sunVis);
    vec3 Hh = normalize(uSunDir + V);
    col += uSunColor * pow(max(dot(normalize(vec3(N.x * 0.4, 1.0, N.z * 0.4)), Hh), 0.0), 90.0) * 1.8 * sunVis;
  } else if (mat > 7.5 && mat < 8.5) {
    // Crystal lotus: saturated turquoise-cyan glass with a bright fresnel rim.
    float fres = pow(1.0 - max(dot(N, V), 0.0), 2.1);
    vec3 glass = mix(base, vec3(0.5, 0.9, 1.0), fres * 0.4 + 0.03);
    col = glass * (ambient * 1.06 + uSunColor * (0.34 + 0.68 * ndl) * sunVis);
    col += vec3(0.16, 0.68, 1.0) * (0.11 + 0.06 * sin(uTime * 1.75 + vWorld.y * 0.55));
    vec3 Hh = normalize(uSunDir + V);
    col += vec3(0.82, 0.97, 1.0) * pow(max(dot(N, Hh), 0.0), 34.0) * 0.9 * sunVis;
    col += vec3(0.5, 0.9, 1.0) * fres * 0.32 * (0.55 + 0.45 * sunVis);
  } else if (mat > 8.5 && mat < 9.5) {
    // Shallow lagoon bed: animated caustic web (lives under the water layer).
    float shallow = smoothstep(0.015, 0.11, field) * (1.0 - smoothstep(0.34, 0.9, field));
    float ca = causticPattern(vWorld.xz, uTime);
    float ca2 = causticPattern(vWorld.xz * 1.9 + vec2(3.1, 1.7), uTime * 1.3 + 2.0);
    vec3 bed = base * (ambient * 0.82 + sun * 0.55);
    bed += vec3(0.55, 1.0, 0.95) * (ca * 0.62 + ca2 * 0.28) * (0.26 + 0.74 * shallow) * (0.35 + 0.65 * sunVis);
    col = bed;
  } else if (mat > 10.5 && mat < 11.5) {
    // Lantern glass: daylight glow.
    float pulse = 0.86 + 0.14 * sin(uTime * 2.1 + vWorld.x * 0.7 + vWorld.z * 0.4);
    col = base * (ambient * 0.5 + sun * 0.5);
    col += vec3(1.0, 0.64, 0.24) * vExtra.w * 0.72 * pulse;
  } else if (mat > 6.5 && mat < 7.5) {
    // Window glass with a cool sky reflection and a sun catch-light.
    vec3 Hh = normalize(uSunDir + V);
    float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
    col = base * (ambient * 0.62 + sun * 0.5);
    col += mix(uSkyAmbient, vec3(0.55, 0.8, 1.0), 0.45) * fres * 0.55;
    col += uSunColor * pow(max(dot(N, Hh), 0.0), 70.0) * 0.7 * sunVis;
    col += vec3(1.0, 0.72, 0.36) * vExtra.w * 0.35 * (0.7 + 0.3 * sin(uTime * 1.3 + vWorld.x));
  } else {
    float specPow = 24.0;
    float specAmt = 0.06;
    if (mat > 0.5 && mat < 1.5) { specPow = 18.0; specAmt = 0.14; }
    else if (mat > 1.5 && mat < 2.5) { specPow = 22.0; specAmt = 0.08; }
    else if (mat > 5.5 && mat < 6.5) { specPow = 56.0; specAmt = 0.62; }
    else if (mat > 11.5 && mat < 12.5) { specPow = 20.0; specAmt = 0.04; }
    else if (mat > 4.5 && mat < 5.5) { specPow = 14.0; specAmt = 0.025; }
    vec3 Hh = normalize(uSunDir + V);
    float spec = pow(max(dot(N, Hh), 0.0), specPow) * specAmt * sunVis;
    float trans = 0.0;
    if (mat > 2.5 && mat < 4.5) {
      trans = pow(max(dot(-N, uSunDir), 0.0), 1.4) * 0.24 * sunVis;
    }
    if (mat > 9.5 && mat < 10.5) {
      trans = pow(max(dot(-N, uSunDir), 0.0), 1.2) * 0.34 * sunVis;
    }
    vec3 lit = base * (ambient + sun) * ao + base * uSunColor * trans;
    lit += uSunColor * spec;
    if (mat > 5.5 && mat < 6.5) {
      // Warm metallic bounce on gold trims and domes.
      lit += base * vec3(1.0, 0.68, 0.3) * 0.12 * ao;
    }
    col = lit;
  }

  // Warm distance haze, strongest over the far cliffs.
  float dist = length(vWorld - uCamPos);
  float fog = 1.0 - exp(-pow(dist * 0.0042, 1.9));
  fog = clamp(fog, 0.0, 0.44);
  col = mix(col, uFogColor, fog);

  outColor = vec4(col, 1.0);
}`;

export const WATER_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
uniform mat4 uViewProj;
out vec3 vWorld;
void main() {
  vWorld = aPos;
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

export const WATER_FRAG = `#version 300 es
precision highp float;
in vec3 vWorld;
uniform sampler2D uField;
uniform sampler2D uCloud;
uniform vec3 uCamPos;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform vec3 uSkyTop;
uniform vec3 uSkyMid;
uniform vec3 uSkyHorizon;
uniform vec3 uFogColor;
uniform vec3 uShallow;
uniform vec3 uMid;
uniform vec3 uDeep;
uniform vec3 uFoam;
uniform float uTime;
uniform float uFieldExtent;
uniform float uCloudTime;
out vec4 outColor;

float waveHeight(vec2 p, float t) {
  float h = 0.0;
  h += sin(dot(p, vec2(0.8, 0.35)) * 0.82 + t * 1.05) * 0.05;
  h += sin(dot(p, vec2(-0.52, 0.85)) * 1.24 - t * 1.28) * 0.034;
  h += sin(dot(p, vec2(0.25, -0.95)) * 2.05 + t * 1.7) * 0.019;
  h += sin(dot(p, vec2(0.95, 0.2)) * 3.9 - t * 2.2) * 0.009;
  h += sin(dot(p, vec2(-0.7, 0.6)) * 6.4 + t * 2.9) * 0.004;
  return h;
}

vec3 waterNormal(vec2 p, float t) {
  float e = 0.25;
  float h = waveHeight(p, t);
  float hx = waveHeight(p + vec2(e, 0.0), t);
  float hz = waveHeight(p + vec2(0.0, e), t);
  return normalize(vec3(-(hx - h) / e * 1.75, 1.0, -(hz - h) / e * 1.75));
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 345.45));
  p += dot(p, p + 34.345);
  return fract(p.x * p.y);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
             mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x), u.y);
}

// Same caustic web as the lagoon bed, painted into shallow surface water so
// the canal glints read clearly from above even when the bed is hidden.
float causticPattern(vec2 p, float t) {
  vec2 q = p * 0.72;
  float c1 = sin(q.x * 1.7 + t * 0.62 + sin(q.y * 1.35 + t * 0.42) * 1.55)
           * cos(q.y * 1.45 - t * 0.48 + sin(q.x * 1.15 - t * 0.36) * 1.45);
  vec2 q2 = q * 1.62 + vec2(1.7, -0.8);
  float c2 = sin(q2.x * 1.5 - t * 0.8 + sin(q2.y * 1.25 + t * 0.5) * 1.35)
           * cos(q2.y * 1.6 + t * 0.55 + sin(q2.x * 1.1 - t * 0.3) * 1.25);
  float w = max(0.0, 0.52 - abs(c1 + c2 * 0.55) * 0.52);
  return pow(w, 3.0) * 3.0;
}

void main() {
  vec2 p = vWorld.xz;
  float t = uTime;
  vec2 fieldUv = (p + vec2(uFieldExtent)) / (2.0 * uFieldExtent);
  float field = texture(uField, fieldUv).r;
  float dist = field * 24.0;

  vec3 N = waterNormal(p, t);
  vec3 V = normalize(uCamPos - vWorld);
  float ndv = max(dot(N, V), 0.0);
  float fres = 0.025 + 0.975 * pow(1.0 - ndv, 5.0);

  // Sky reflection.
  vec3 R = reflect(-V, N);
  R.y = abs(R.y);
  vec3 refl = mix(uSkyHorizon, uSkyMid, smoothstep(0.0, 0.36, R.y));
  refl = mix(refl, uSkyTop, smoothstep(0.32, 0.94, R.y));

  // Water body colour: clear turquoise near quays and canals, teal-blue offshore.
  float shallowT = smoothstep(0.08, 3.0, dist);
  float deepT = smoothstep(4.5, 18.0, dist);
  vec3 body = mix(mix(uShallow, uMid, shallowT), uDeep, deepT);
  float band = vnoise(p * 0.17 + vec2(t * 0.028, -t * 0.02)) * 0.6
             + vnoise(p * 0.43 - vec2(t * 0.04, t * 0.015)) * 0.4;
  body *= 0.93 + 0.14 * band;
  // Sun-facing wave sides pick up a soft aqua lift.
  float waveLift = smoothstep(0.0, 0.065, waveHeight(p * 0.9, t));
  body += uShallow * waveLift * 0.085 * (1.0 - deepT * 0.55);
  body += uShallow * 0.13 * (1.0 - deepT) * pow(1.0 - ndv, 2.0);

  // Moving caustic web on shallow surfaces (canals, harbour edges, fountain bay).
  float shallowMask = 1.0 - smoothstep(1.15, 4.2, dist);
  float ca = causticPattern(p, t);
  float ca2 = causticPattern(p * 1.47 + vec2(4.1, -2.3), t * 1.22 + 1.7);
  float caustic = (ca + ca2 * 0.42) * shallowMask;
  body += vec3(0.52, 1.0, 0.93) * caustic * 0.42;

  vec2 cloudUv = p * 0.0068 + vec2(-0.011, -0.004) * uCloudTime;
  float cloud = texture(uCloud, cloudUv).r;
  float cloudSh = 1.0 - cloud * 0.5;

  // Sun glitter: a tight highlight plus fine sparkles along the sun path.
  vec3 Hh = normalize(uSunDir + V);
  float ndh = max(dot(N, Hh), 0.0);
  float sunRef = max(dot(R, uSunDir), 0.0);
  float glint = pow(ndh, 190.0) * 1.7 + pow(sunRef, 44.0) * 0.32 + pow(sunRef, 8.0) * 0.055;
  float grain = hash21(floor(p * 8.5 + vec2(t * 0.7, -t * 0.5)));
  float sparkle = smoothstep(0.86, 0.99, grain) * smoothstep(0.55, 0.95, vnoise(p * 1.7 + vec2(t * 0.45, t * 0.3)));
  glint += sparkle * (0.1 + pow(sunRef, 7.0) * 0.85) * (0.5 + 0.5 * cloudSh);

  vec3 col = mix(body, refl, clamp(fres * 0.82 + 0.045, 0.0, 0.86));
  col *= 1.0 - cloud * 0.1;
  col += uSunColor * glint * cloudSh;

  // Foam and soft ripple lines hugging quays and the shoreline.
  float shore = 1.0 - smoothstep(0.0, 1.05, dist);
  float ripple = sin(p.x * 1.8 + p.y * 1.3 + t * 1.5 + sin(p.y * 2.3 - t * 0.8) * 1.6) * 0.5 + 0.5;
  float grainFoam = vnoise(p * 2.1 + vec2(t * 0.35, -t * 0.2));
  float foam = smoothstep(0.67, 0.9, shore + ripple * 0.2 + grainFoam * 0.12) * (1.0 - smoothstep(0.0, 1.25, dist));
  float secondLine = smoothstep(1.85, 2.05, dist) * (1.0 - smoothstep(2.05, 2.65, dist));
  foam += secondLine * smoothstep(0.72, 0.94, ripple + grainFoam * 0.15) * 0.36;
  foam = clamp(foam, 0.0, 1.0);
  col = mix(col, uFoam * (0.64 + 0.36 * cloudSh), foam * 0.86);

  float alpha = mix(0.43, 0.9, smoothstep(0.15, 7.0, dist));
  alpha = clamp(alpha + fres * 0.24 + foam * 0.62 + shallowMask * caustic * 0.08, 0.0, 0.985);

  float camDist = length(vWorld - uCamPos);
  float fog = clamp(1.0 - exp(-pow(camDist * 0.0042, 1.9)), 0.0, 0.4);
  col = mix(col, uFogColor, fog);

  outColor = vec4(col, alpha);
}`;

export const AO_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uDepth;
uniform mat4 uInvProj;
uniform mat4 uProj;
uniform vec2 uTexel;
uniform vec3 uKernel[12];
out vec4 outColor;

vec3 viewPos(vec2 uv, float d) {
  vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  return p.xyz / p.w;
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

void main() {
  float d = texture(uDepth, vUv).r;
  if (d >= 0.9999) {
    outColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }
  vec3 P = viewPos(vUv, d);
  float dR = texture(uDepth, vUv + vec2(uTexel.x, 0.0)).r;
  float dL = texture(uDepth, vUv - vec2(uTexel.x, 0.0)).r;
  float dU = texture(uDepth, vUv + vec2(0.0, uTexel.y)).r;
  float dD = texture(uDepth, vUv - vec2(0.0, uTexel.y)).r;
  vec3 PR = viewPos(vUv + vec2(uTexel.x, 0.0), dR);
  vec3 PL = viewPos(vUv - vec2(uTexel.x, 0.0), dL);
  vec3 PU = viewPos(vUv + vec2(0.0, uTexel.y), dU);
  vec3 PD = viewPos(vUv - vec2(0.0, uTexel.y), dD);
  if (max(max(abs(PR.z - P.z), abs(PL.z - P.z)), max(abs(PU.z - P.z), abs(PD.z - P.z))) > 2.8) {
    outColor = vec4(1.0, 1.0, 1.0, 1.0);
    return;
  }
  vec3 N = normalize(cross(PR - PL, PU - PD));
  if (N.z < 0.0) N = -N;
  float ang = hash12(gl_FragCoord.xy) * 6.2831853;
  vec3 rv = vec3(cos(ang), sin(ang), 0.0);
  vec3 T = normalize(rv - N * dot(rv, N) + vec3(0.0001));
  vec3 B = cross(N, T);
  mat3 TBN = mat3(T, B, N);
  float radius = 1.2;
  float bias = 0.03;
  float occ = 0.0;
  for (int i = 0; i < 12; i++) {
    vec3 sp = P + (TBN * uKernel[i]) * radius;
    vec4 off = uProj * vec4(sp, 1.0);
    vec2 suv = clamp(off.xy / off.w * 0.5 + 0.5, vec2(0.002), vec2(0.998));
    float sd = texture(uDepth, suv).r;
    vec3 SP = viewPos(suv, sd);
    // In view space the camera looks down -Z: geometry closer than the sample
    // has a larger (less negative) z and therefore occludes it.
    float dz = SP.z - sp.z;
    float range = smoothstep(0.0, 1.0, radius / max(abs(SP.z - P.z), 0.001));
    if (dz > bias && dz < 2.2) occ += range;
  }
  float ao = clamp(1.0 - (occ / 12.0) * 1.35, 0.0, 1.0);
  outColor = vec4(ao, ao, ao, 1.0);
}`;

export const COMPOSITE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uScene;
uniform sampler2D uDepth;
uniform sampler2D uAo;
uniform vec2 uSceneTexel;
out vec4 outColor;

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 grade(vec3 c) {
  c = max(c, 0.0) * 1.12;
  c = c / (1.0 + c * 0.16);
  c = pow(c, vec3(1.0 / 2.2));
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 1.22);
  c = clamp(c, 0.0, 1.0);
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.22);
  return c;
}

void main() {
  vec3 scene = texture(uScene, vUv).rgb;
  float depth = texture(uDepth, vUv).r;
  float ao = texture(uAo, vUv).r;
  if (depth < 0.9999) {
    // Depth-aware 4-tap soften while sampling the half-resolution AO buffer.
    float wsum = 2.0;
    float asum = ao * 2.0;
    vec2 off = uSceneTexel * 1.7;
    for (int i = 0; i < 4; i++) {
      vec2 o = vec2(i == 0 || i == 3 ? off.x : -off.x, i < 2 ? off.y : -off.y);
      float d2 = texture(uDepth, vUv + o).r;
      float w = 1.0 / (1.0 + abs(d2 - depth) * 110.0);
      asum += texture(uAo, vUv + o).r * w;
      wsum += w;
    }
    ao = asum / wsum;
    scene *= mix(1.0, ao, 0.6);
  }
  vec3 col = grade(scene);
  // Subtle warm vignette for the miniature-diorama focus.
  vec2 q = vUv - 0.5;
  float vig = 1.0 - smoothstep(0.48, 0.95, length(q * vec2(1.0, 1.12))) * 0.16;
  col *= vig;
  // Fine, nearly invisible dither to stop sky banding.
  col += (hash12(gl_FragCoord.xy) - 0.5) * 0.006;
  outColor = vec4(col, 1.0);
}`;

export const PARTICLE_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
layout(location = 1) in vec3 aOrigin;
layout(location = 2) in vec4 aOrbit;
layout(location = 3) in vec4 aColor;
layout(location = 4) in vec4 aMeta;
uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTime;
out vec2 vUv;
out vec4 vColor;
out float vType;
out float vAlpha;

void main() {
  int type = int(aMeta.x + 0.5);
  vec3 center = aOrigin;
  float t = uTime;
  float seed = aMeta.z;
  float cyc = 0.5;
  float scale = aMeta.y;
  vec2 corner = aCorner;

  if (type == 0 || type == 1) {
    cyc = fract(seed + t * aOrbit.w);
    center.x += sin(t * 0.62 + seed * 23.0 + cyc * 2.6) * aOrbit.x + cyc * 1.35;
    center.z += cos(t * 0.47 + seed * 17.0 + cyc * 1.9) * aOrbit.y + cyc * 0.7;
    center.y += 0.45 - cyc * aOrbit.z;
    float spin = seed * 6.283 + t * (type == 0 ? 1.1 : -0.75) + cyc * 4.0;
    float cs = cos(spin);
    float sn = sin(spin);
    corner = mat2(cs, -sn, sn, cs) * corner;
    scale *= 1.35;
  } else if (type == 2) {
    cyc = fract(t * aOrbit.w + seed);
    float ang = aMeta.w;
    center.x += cos(ang) * aOrbit.x * cyc;
    center.z += sin(ang) * aOrbit.x * cyc;
    center.y += 4.0 * aOrbit.y * cyc * (1.0 - cyc);
    scale *= 1.15;
  } else {
    float ang = aMeta.w + t * aOrbit.w + sin(t * 0.7 + seed * 6.0) * 0.4;
    float rr = aOrbit.x * (0.78 + 0.22 * sin(t * 0.45 + seed * 8.0));
    center.x += cos(ang) * rr;
    center.z += sin(ang) * rr;
    center.y += fract(seed + t * aOrbit.w * 0.55) * aOrbit.z;
    cyc = 0.5 + 0.5 * sin(t * 0.9 + seed * 5.0);
    scale *= 1.2 + 0.5 * cyc;
  }

  vec3 world = center + (uCamRight * corner.x + uCamUp * corner.y) * scale;
  vUv = aCorner;
  vColor = aColor;
  vType = aMeta.x;
  if (type == 0 || type == 1) {
    vAlpha = smoothstep(0.0, 0.06, cyc) * (1.0 - smoothstep(0.9, 1.0, cyc));
  } else if (type == 2) {
    vAlpha = smoothstep(0.0, 0.07, cyc) * (1.0 - smoothstep(0.86, 1.0, cyc));
  } else {
    vAlpha = 0.55 + 0.45 * cyc;
  }
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const PARTICLE_FRAG = `#version 300 es
precision highp float;
in vec2 vUv;
in vec4 vColor;
in float vType;
in float vAlpha;
out vec4 outColor;

void main() {
  int type = int(vType + 0.5);
  float shape;
  vec3 col = vColor.rgb;
  if (type == 0) {
    // Petal: small teardrop with a notched tip.
    float r = length(vUv * vec2(1.0, 1.7));
    shape = 1.0 - smoothstep(0.68, 1.0, r);
    shape *= smoothstep(-0.98, -0.55, vUv.y);
    col = mix(col, vec3(1.0, 0.95, 0.97), 0.25);
  } else if (type == 1) {
    // Leaf: long pointed ellipse with a darker midrib.
    float r = length(vUv * vec2(1.9, 0.72));
    shape = 1.0 - smoothstep(0.62, 1.0, r);
    float rib = 1.0 - smoothstep(0.0, 0.11, abs(vUv.x));
    col = mix(col, col * 0.68, rib * 0.5);
  } else if (type == 2) {
    // Fountain droplet: soft round splash.
    float r = length(vUv * vec2(1.0, 0.62));
    shape = 1.0 - smoothstep(0.45, 1.0, r);
    col = mix(col, vec3(1.0), 0.4);
  } else {
    // Crystal mote: glowing diamond.
    float r = abs(vUv.x) + abs(vUv.y);
    shape = pow(max(0.0, 1.0 - r), 1.8);
    col *= 1.5;
  }
  if (shape <= 0.004) discard;
  outColor = vec4(col, shape * vAlpha * vColor.a);
}`;

export const BIRD_VERT = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aVertex;
layout(location = 1) in vec4 aFlock;
layout(location = 2) in vec4 aBird;
layout(location = 3) in float aExtra;
uniform mat4 uViewProj;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform float uTime;
out float vShade;

void main() {
  float ang = aBird.y + uTime * aBird.x;
  vec3 center = vec3(
    aFlock.x + cos(ang) * aFlock.z,
    aFlock.w + sin(ang * 2.0 + aBird.y * 1.7) * 1.65,
    aFlock.y + sin(ang) * aFlock.z * 0.78
  );
  float flap = sin(uTime * 6.5 + aBird.y * 3.7);
  float span = aBird.z;
  float x = aVertex.x * span * 2.1;
  float y = (aVertex.y * 0.55 + abs(aVertex.x) * flap * 0.46 + aExtra * 0.08) * span * 1.9;
  vec3 world = center + uCamRight * x + uCamUp * y;
  vShade = aBird.w;
  gl_Position = uViewProj * vec4(world, 1.0);
}`;

export const BIRD_FRAG = `#version 300 es
precision highp float;
in float vShade;
out vec4 outColor;
void main() {
  vec3 white = vec3(0.93, 0.94, 0.9);
  vec3 slate = vec3(0.17, 0.22, 0.28);
  vec3 col = mix(white, slate, smoothstep(0.55, 0.94, vShade));
  outColor = vec4(col, 0.92);
}`;
