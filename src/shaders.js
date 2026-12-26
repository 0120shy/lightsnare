const HEAD = `#version 300 es
precision highp float;
`;

const LIGHTS = `
uniform vec4 uLightPos[10];
uniform vec3 uLightColor[10];
vec3 pointLights(vec3 p, vec3 n, vec3 v, float gloss) {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < 10; i++) {
    vec3 d = uLightPos[i].xyz - p;
    float l = length(d);
    float fall = 1.0 / (1.0 + l * l * 0.35) * smoothstep(uLightPos[i].w, 0.0, l);
    vec3 dir = d / max(l, 0.001);
    float spec = pow(max(dot(n, normalize(dir + v)), 0.0), 40.0) * gloss;
    sum += uLightColor[i] * fall * (max(dot(n, dir), 0.0) + spec);
  }
  return sum;
}
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

export const MODEL = {
  vertex: `${HEAD}
layout(location=0) in vec3 aPos;
layout(location=1) in vec3 aNormal;
layout(location=2) in float aPart;
layout(location=3) in vec4 iPlace;   // x y z yaw
layout(location=4) in vec4 iScale;   // x y z roll
layout(location=5) in vec4 iColor;   // rgb, light strength
uniform mat4 uView;
uniform float uMirror;
out vec3 vPos; out vec3 vNormal; out vec4 vColor; out float vPart; out vec3 vLocal;
void main() {
  float cr = cos(iScale.w), sr = sin(iScale.w), cy = cos(iPlace.w), sy = sin(iPlace.w);
  vec3 p = aPos * iScale.xyz, n = aNormal / iScale.xyz;
  p.xy = mat2(cr, sr, -sr, cr) * p.xy;
  n.xy = mat2(cr, sr, -sr, cr) * n.xy;
  p = vec3(cy * p.x + sy * p.z, p.y, cy * p.z - sy * p.x) + iPlace.xyz;
  n = vec3(cy * n.x + sy * n.z, n.y, cy * n.z - sy * n.x);
  p.y *= uMirror; n.y *= uMirror;
  vPos = p; vNormal = n; vColor = iColor; vPart = aPart; vLocal = aPos * iScale.xyz;
  gl_Position = uView * vec4(p, 1.0);
}`,
  fragment: `${HEAD}${LIGHTS}
in vec3 vPos; in vec3 vNormal; in vec4 vColor; in float vPart; in vec3 vLocal;
uniform vec3 uEye;
uniform float uMirror, uTime;
out vec4 color;
void main() {
  if (uMirror < 0.0 && vPos.y > 0.0) discard;
  vec3 n = normalize(vNormal), v = normalize(uEye - vPos);
  if (vPart > 0.5 && vPart < 1.5) { color = vec4(vColor.rgb * vColor.a, 1.0); return; }
  vec3 base = vPart > 1.5 ? vec3(0.035, 0.04, 0.055) : mix(vec3(0.05, 0.06, 0.08), vColor.rgb, 0.075);
  float moon = max(dot(n, normalize(vec3(-0.5, 0.8, -0.45))), 0.0);
  // The cap keeps shapes readable next to explosions.
  vec3 lit = base * (vec3(0.2, 0.24, 0.36) + vec3(0.9, 1.1, 1.5) * moon + min(pointLights(vPos, n, v, 1.0) * 0.35, vec3(1.6)));
  float rim = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  lit += rim * (vec3(0.05, 0.09, 0.2) + vColor.rgb * 0.22);
  color = vec4(lit, 1.0);
}`,
};

export const CITY = {
  vertex: MODEL.vertex,
  fragment: `${HEAD}${LIGHTS}
in vec3 vPos; in vec3 vNormal; in vec4 vColor; in float vPart; in vec3 vLocal;
uniform vec3 uEye; uniform float uTime, uMirror;
out vec4 color;
void main() {
  vec3 n = normalize(vNormal);
  float side = abs(n.y) > 0.5 ? 0.0 : 1.0;
  float along = abs(n.x) > 0.5 ? vLocal.z : vLocal.x;
  vec2 grid = vec2(along * 1.5, vPos.y * 1.05);
  vec2 cell = floor(grid), f = fract(grid);
  float id = hash(cell + vColor.a * 17.0 + n.x * 5.0);
  float pane = smoothstep(0.12, 0.2, f.x) * smoothstep(0.88, 0.8, f.x) * smoothstep(0.25, 0.32, f.y) * smoothstep(0.8, 0.72, f.y);
  float on = step(0.74, id) * (0.35 + 0.65 * hash(cell + 3.1));
  float band = step(0.86, hash(vec2(cell.y, vColor.a)));
  vec3 warm = mix(vec3(1.0, 0.62, 0.3), vec3(0.45, 0.75, 1.0), step(0.5, hash(cell.yy + vColor.a)));
  vec3 c = vec3(0.012, 0.017, 0.035) + side * pane * warm * max(on, band * 0.5) * 0.6;
  c += side * vec3(0.02, 0.03, 0.07) * max(n.z, 0.0);
  float fog = smoothstep(-46.0, -4.0, vPos.y);
  float far = smoothstep(20.0, 95.0, length(vPos.xz - uEye.xz));
  vec3 haze = mix(vec3(0.045, 0.034, 0.085), vec3(0.008, 0.014, 0.036), smoothstep(-24.0, 14.0, vPos.y));
  c = mix(haze, c, fog * (1.0 - far * 0.72));
  color = vec4(c, 1.0);
}`,
};

export const FLOOR = {
  vertex: `${HEAD}
layout(location=0) in vec2 aPos;
uniform mat4 uView; uniform vec2 uHalf;
out vec3 vPos;
void main() { vPos = vec3(aPos.x * uHalf.x, 0.0, aPos.y * uHalf.y); gl_Position = uView * vec4(vPos, 1.0); }`,
  fragment: `${HEAD}${LIGHTS}
in vec3 vPos;
uniform vec3 uEye; uniform float uTime; uniform vec2 uHalf;
uniform vec4 uWave[4]; // x z radius strength
out vec4 color;
float lineAt(float d, float w) { return smoothstep(w + fwidth(d), w, abs(d)); }
void main() {
  vec2 p = vPos.xz;
  float wet = smoothstep(0.3, 0.75, noise(p * 0.32 + 7.0) * 0.55 + noise(p * 1.1) * 0.3 + noise(p * 3.0) * 0.15);
  // Rain rings on the puddles
  vec2 cell = floor(p * 1.3), f = fract(p * 1.3) - 0.5;
  float t = fract(uTime * 1.1 + hash(cell));
  vec2 jitter = vec2(hash(cell + floor(uTime * 1.1 + hash(cell))), hash(cell + 9.0)) - 0.5;
  float r = length(f - jitter * 0.4);
  float ring = smoothstep(0.05, 0.0, abs(r - t * 0.42)) * (1.0 - t);
  vec3 n = normalize(vec3((noise(p * 5.0) - 0.5) * 0.14 + ring * f.x * 0.9, 1.0, (noise(p * 5.0 + 31.0) - 0.5) * 0.14 + ring * f.y * 0.9));
  float push = 0.0;
  for (int i = 0; i < 4; i++) push += uWave[i].w * smoothstep(0.9, 0.0, abs(length(p - uWave[i].xy) - uWave[i].z));
  vec3 v = normalize(uEye - vPos);
  vec2 tile = abs(fract(p / 2.0) - 0.5);
  float seam = smoothstep(0.485, 0.497, max(tile.x, tile.y));
  vec3 base = mix(vec3(0.03, 0.034, 0.045), vec3(0.012, 0.014, 0.021), wet) * (0.75 + 0.5 * noise(p * 14.0));
  base *= 1.0 - 0.55 * seam;
  vec3 c = base * (vec3(0.5, 0.62, 1.0) + pointLights(vPos, n, v, 1.0 + wet * 9.0) * 1.7);
  float d = length(p);
  float mark = lineAt(d - 5.2, 0.07) + lineAt(d - 5.6, 0.025) * 0.6;
  mark += lineAt(abs(p.x) - 1.1, 0.06) * step(abs(p.y), 1.9) + lineAt(p.y, 0.06) * step(abs(p.x), 1.1);
  c += mark * vec3(0.16, 0.26, 0.42) * (0.5 + 0.5 * noise(p * 4.0));
  vec2 e = uHalf - abs(p);
  float edge = min(e.x, e.y);
  c += lineAt(edge - 0.35, 0.05) * vec3(0.25, 0.9, 1.6) * 0.9;
  c += smoothstep(1.6, 0.0, edge) * vec3(0.02, 0.07, 0.14);
  c += push * vec3(0.35, 0.8, 1.5) * (0.25 + seam);
  float fresnel = pow(1.0 - max(dot(n, v), 0.0), 3.0);
  c += wet * fresnel * vec3(0.16, 0.13, 0.32);
  color = vec4(c, 1.0 - (0.1 + wet * 0.42) * (1.0 - 0.5 * seam) + ring * wet * 0.1);
}`,
};

export const GLOW = {
  vertex: `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec2 aUv; layout(location=2) in vec4 aColor;
uniform mat4 uView;
out vec2 vUv; out vec4 vColor;
void main() { vUv = aUv; vColor = aColor; gl_Position = uView * vec4(aPos, 1.0); }`,
  // uv.x: 0..1 across the shape; uv.y above 1.5 marks a flat fill, below it a soft edge.
  fragment: `${HEAD}
in vec2 vUv; in vec4 vColor; out vec4 color;
void main() {
  float a = vUv.y > 1.5 ? 1.0 : pow(max(0.0, 1.0 - length(vUv)), 1.6);
  color = vec4(vColor.rgb * vColor.a * a, 0.0);
}`,
};

const SCREEN = `${HEAD}
layout(location=0) in vec2 aPos; out vec2 uv;
void main() { uv = aPos * 0.5 + 0.5; gl_Position = vec4(aPos, 0.0, 1.0); }`;

export const SKY = {
  vertex: SCREEN,
  fragment: `${HEAD}${LIGHTS}
in vec2 uv; out vec4 color;
void main() { color = vec4(mix(vec3(0.06, 0.04, 0.11), vec3(0.008, 0.014, 0.04), smoothstep(0.3, 1.0, uv.y)) * (0.75 + 0.5 * noise(uv * vec2(7.0, 4.0))), 1.0); }`,
};

export const BLUR = {
  vertex: SCREEN,
  fragment: `${HEAD}
in vec2 uv; uniform sampler2D uImage; uniform vec2 uStep; uniform float uCut; out vec4 color;
void main() {
  vec3 sum = vec3(0.0);
  float w[5] = float[](0.227, 0.194, 0.121, 0.054, 0.016);
  for (int i = -4; i <= 4; i++) {
    vec3 c = min(texture(uImage, uv + uStep * float(i)).rgb, 12.0);
    float l = max(c.r, max(c.g, c.b));
    sum += c * (uCut > 0.0 ? max(l - uCut, 0.0) / max(l, 0.001) : 1.0) * w[abs(i)];
  }
  color = vec4(sum, 1.0);
}`,
};

export const FINISH = {
  vertex: SCREEN,
  fragment: `${HEAD}
in vec2 uv; uniform sampler2D uImage, uBloomA, uBloomB, uBloomC; uniform float uTime, uHurt, uPunch, uAspect; out vec4 color;
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
void main() {
  vec2 c = uv - 0.5;
  vec2 shift = c * dot(c, c) * (0.004 + 0.022 * uPunch + 0.05 * uHurt);
  vec3 s = vec3(texture(uImage, uv + shift).r, texture(uImage, uv).g, texture(uImage, uv - shift).b);
  s += texture(uBloomA, uv).rgb * 0.32 + texture(uBloomB, uv).rgb * 0.3 + texture(uBloomC, uv).rgb * 0.34;
  // Rain streaks
  vec2 q = vec2(uv.x * uAspect * 210.0 + uv.y * 22.0, uv.y * 1.5 + uTime * 4.2);
  float id = hash(vec2(floor(q.x), 3.0));
  float drop = smoothstep(0.82, 1.0, fract(q.y * (0.8 + id * 0.5) + id * 9.0)) * step(0.7, fract(id * 7.7)) * smoothstep(0.5, 0.0, abs(fract(q.x) - 0.5));
  s += drop * vec3(0.022, 0.032, 0.05);
  s = mix(s, vec3(dot(s, vec3(0.3, 0.6, 0.1))) * vec3(1.6, 0.35, 0.4), uHurt * 0.6);
  s *= 1.35;
  s = (s * (2.51 * s + 0.03)) / (s * (2.43 * s + 0.59) + 0.14);
  s *= 1.0 - dot(c, c) * 0.85;
  s = pow(clamp(s, 0.0, 1.0), vec3(1.0 / 2.0)) + (hash(uv * 900.0 + uTime) - 0.5) * 0.022;
  color = vec4(s, 1.0);
}`,
};
