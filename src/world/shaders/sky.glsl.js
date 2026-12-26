import { noiseGLSL } from './noise.glsl.js';

export const skyVertex = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const skyFragment = /* glsl */ `
uniform vec3 uTop;
uniform vec3 uHorizon;
uniform vec3 uGlow;
uniform vec3 uSunDir;
uniform vec3 uSunColor;
uniform float uDisc;
uniform float uDiscSize;
uniform float uMoon;
uniform float uStars;
uniform float uAurora;
uniform float uClouds;
uniform vec3 uCloudColor;
uniform float uTime;
varying vec3 vDir;
${noiseGLSL}

float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash13(vec3(i, 1.0));
  float b = hash13(vec3(i + vec2(1.0, 0.0), 1.0));
  float c = hash13(vec3(i + vec2(0.0, 1.0), 1.0));
  float e = hash13(vec3(i + vec2(1.0, 1.0), 1.0));
  return mix(mix(a, b, f.x), mix(c, e, f.x), f.y);
}

// Aurora: a thin layer of glowing air, 100–300 km up. Seen from below, sweeping ribbons
// (defined in plan view) light up from a crisp lower edge and fade upward through
// green into crimson. Marching the view ray through that layer turns the ribbons into
// curtains, and perspective makes their rays converge overhead.
// Units: 1 = the aurora's lower edge (~100 km up). Ribbons are a few km thin,
// tens of km apart, and visible out to the horizon ~1000 km away.
const float AU_BASE = 1.0;
const float AU_THICK = 2.2;
// AU_STEPS comes from the material defines (set by the graphics tier)

// x: brightness of the ribbons at this map point, y: pink lower fringe
vec2 ribbons(vec2 w) {
  vec2 q = w + (vec2(vnoise(w * 0.3 + vec2(uTime * 0.008, 0.0)),
                     vnoise(w * 0.3 + vec2(7.3, uTime * 0.007))) - 0.5) * 4.5;
  float f = vnoise(q * 0.45 + vec2(0.0, uTime * 0.012)) * 0.8
          + vnoise(q * 1.3 - vec2(uTime * 0.02, 1.7)) * 0.2;
  float a = (f - 0.55) * 42.0;
  float b = (f - 0.4) * 32.0;
  float k = exp(-a * a) + 0.7 * exp(-b * b);
  return vec2(k, smoothstep(0.5, 0.75, vnoise(w * 0.4 + 11.0)));
}

vec3 aurora(vec3 d, float jitter) {
  vec3 acc = vec3(0.0);
  float stepLen = min(AU_THICK / float(AU_STEPS) / d.y, 1.4);
  for (int i = 0; i < AU_STEPS; i++) {
    // samples bunch up near the lower edge, where the light is brightest and sharpest
    float s = (float(i) + jitter) / float(AU_STEPS);
    float a = s * s;
    vec2 w = d.xz / d.y * (AU_BASE + a * AU_THICK);
    float dist = length(w);
    if (dist > 16.0) break;
    vec2 rb = ribbons(w);
    if (rb.x < 0.015) continue;
    // fine vertical rays: some reach high, some barely leave the edge
    float r1 = vnoise(w * 14.0 + vec2(uTime * 0.18, 0.0));
    float r2 = vnoise(w * 38.0 - vec2(0.0, uTime * 0.3));
    float rays = mix(0.35 + 0.65 * (r1 * 0.6 + r2 * 0.4), 0.65, smoothstep(2.0, 7.0, dist));
    float reach = mix(3.4, 1.0, r1 * r1);
    float prof = smoothstep(0.0, 0.012, a) * exp(-a * reach * 2.0) * 2.0 * s;
    // some stretches of a ribbon flare, others fade almost out
    float flare = 0.2 + 1.3 * smoothstep(0.25, 0.85, vnoise(w * 0.55 + vec2(-uTime * 0.05, 3.0)));
    vec3 c = mix(vec3(0.55, 1.0, 0.72), vec3(0.06, 0.95, 0.36), smoothstep(0.0, 0.05, a));
    c = mix(c, vec3(1.0, 0.28, 0.72), rb.y * (1.0 - smoothstep(0.0, 0.04, a)));
    // oxygen's red glow lingers high above the green, fading far more slowly
    float red = smoothstep(0.15, 0.55, a) * exp(-a * 1.1) * (0.5 + rb.y * 1.4);
    vec3 e = c * prof + vec3(0.55, 0.06, 0.32) * red;
    acc += e * rb.x * rays * flare * exp(-dist * 0.13);
  }
  float breathe = 0.85 + 0.15 * sin(uTime * 0.21) * sin(uTime * 0.13 + 1.0);
  return acc * stepLen * 1.1 * breathe;
}

void main() {
  vec3 d = normalize(vDir);
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uTop, pow(smoothstep(0.0, 0.65, h), 0.65));

  float sd = dot(d, uSunDir);
  float sdp = max(sd, 0.0);
  col += uGlow * pow(sdp, 5.0) * (1.0 - smoothstep(0.0, 0.45, h)) * 0.9;
  col += uGlow * pow(sdp, 48.0) * 0.5;

  // stars
  vec3 sp = d * 260.0;
  vec3 cell = floor(sp);
  float r = hash13(cell);
  float stars = 0.0;
  if (r > 0.989 - 0.006 * clamp(uStars - 1.0, 0.0, 1.0)) {
    vec3 o = vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.9)) - 0.5;
    float dist = length(fract(sp) - 0.5 - o * 0.6);
    float tw = 0.6 + 0.4 * sin(uTime * (0.7 + r * 3.0) + r * 140.0);
    stars = smoothstep(0.11, 0.0, dist) * tw * smoothstep(0.03, 0.35, h) * (0.5 + 1.2 * fract(r * 97.0));
  }
  col += vec3(0.92, 0.95, 1.0) * stars * uStars;

  if (uAurora > 0.01 && d.y > 0.0) {
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
    vec3 au = aurora(d, jitter) * uAurora * smoothstep(0.0, 0.08, d.y);
    // the sky itself glows faintly green under a strong display
    col += au + vec3(0.015, 0.06, 0.045) * uAurora * (1.0 - smoothstep(0.0, 0.4, h));
  }

  // celestial disc: sun, or moon when uMoon = 1
  float disc = smoothstep(uDiscSize, uDiscSize + 0.00008, sd);
  float mare = snoise(d * 900.0) * 0.5 + 0.5;
  // the sun is far brighter than the sky in HDR, so it drives bloom, god rays and IBL highlights
  vec3 discCol = uSunColor * mix(4.0, 0.9 - mare * 0.22, uMoon);
  col += uSunColor * pow(sdp, 900.0) * 0.35 * uDisc;
  col = mix(col, discCol, disc * uDisc);

  // clouds over everything else
  if (uClouds > 0.01 && d.y > 0.0) {
    vec2 cp = d.xz / (d.y + 0.09) * 0.8 + vec2(uTime * 0.004, 0.0);
    float n = snoise(vec3(cp * vec2(0.8, 1.9), uTime * 0.006)) * 0.6
            + snoise(vec3(cp * 2.3, 3.0)) * 0.28
            + snoise(vec3(cp * 5.1, 7.0)) * 0.12;
    float t0 = 1.0 - uClouds;
    float c = smoothstep(t0, t0 + 0.45, n * 0.5 + 0.5) * smoothstep(0.0, 0.1, d.y);
    vec3 cc = uCloudColor + uGlow * pow(sdp, 4.0) * 0.55;
    col = mix(col, cc, c * 0.92);
  }

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;
