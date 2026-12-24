const simplex = /* glsl */ `
vec4 permute(vec4 x) { return mod(((x * 34.0) + 1.0) * x, 289.0); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + 2.0 * C.xxx;
  vec3 x3 = x0 - 1.0 + 3.0 * C.xxx;
  i = mod(i, 289.0);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  float n_ = 1.0 / 7.0;
  vec3 ns = n_ * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
`;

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
${simplex}

vec3 aurora(vec3 d) {
  vec3 acc = vec3(0.0);
  for (int i = 0; i < 16; i++) {
    float fi = float(i) / 16.0;
    // one curtain hung across the northern sky; stacked planes draw its rays upward
    float h = 1.0 + fi * 1.1;
    vec2 p = d.xz * h / max(d.y, 0.03);
    float wav = 1.8 * snoise(vec3(p.x * 0.16, 0.0, uTime * 0.03)) + 0.5 * snoise(vec3(p.x * 0.55, 1.0, uTime * 0.06));
    float dz = p.y + 2.8 - wav;
    float band = exp(-dz * dz * 1.8);
    float ray = 0.35 + 0.65 * smoothstep(-0.4, 0.8, snoise(vec3(p.x * 2.6, 2.0, uTime * 0.1)));
    vec3 c = mix(vec3(0.15, 1.0, 0.6), vec3(0.6, 0.3, 1.0), smoothstep(0.3, 1.0, fi));
    float w = (1.0 - fi);
    acc += c * band * ray * w * w;
  }
  return acc / 16.0 * 2.5;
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
  if (r > 0.989) {
    vec3 o = vec3(hash13(cell + 1.7), hash13(cell + 3.1), hash13(cell + 5.9)) - 0.5;
    float dist = length(fract(sp) - 0.5 - o * 0.6);
    float tw = 0.6 + 0.4 * sin(uTime * (0.7 + r * 3.0) + r * 140.0);
    stars = smoothstep(0.11, 0.0, dist) * tw * smoothstep(0.03, 0.35, h) * (0.5 + 1.2 * fract(r * 97.0));
  }
  col += vec3(0.92, 0.95, 1.0) * stars * uStars;

  if (uAurora > 0.01 && d.y > 0.0) {
    col += aurora(d) * uAurora * smoothstep(0.0, 0.12, d.y);
  }

  // celestial disc: sun, or moon when uMoon = 1
  float disc = smoothstep(uDiscSize, uDiscSize + 0.00008, sd);
  float mare = snoise(d * 900.0) * 0.5 + 0.5;
  vec3 discCol = uSunColor * mix(1.6, 0.9 - mare * 0.22, uMoon);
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

export const iceShader = {
  name: 'GlassIce',
  uniforms: {
    color: { value: null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uTime: { value: 0 },
    uMarks: { value: null },
    uLakeR: { value: 120 },
    uDeep: { value: null },
    uFrost: { value: null },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorld = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D uMarks;
    uniform float uLakeR;
    uniform vec3 uDeep;
    uniform vec3 uFrost;
    varying vec4 vUv;
    varying vec3 vWorld;
    ${simplex}

    float cracks(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      float d1 = 8.0, d2 = 8.0;
      for (int y = -1; y <= 1; y++)
        for (int x = -1; x <= 1; x++) {
          vec2 o = vec2(float(x), float(y));
          vec2 r = o + hash22(i + o) - f;
          float d = dot(r, r);
          if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
        }
      return 1.0 - smoothstep(0.0, 0.03, sqrt(d2) - sqrt(d1));
    }

    void main() {
      vec2 p = vWorld.xz;
      float r = length(p);
      float dist = length(p - cameraPosition.xz);

      // ice is never perfectly flat: a slow wobble in the mirror
      vec2 wob = vec2(snoise(vec3(p * 0.07, 1.0)), snoise(vec3(p * 0.07, 7.0)));
      vec4 uv = vUv;
      uv.xy += wob * 0.18;
      vec3 refl = texture2DProj(tDiffuse, uv).rgb;

      float near = 1.0 - smoothstep(25.0, 110.0, dist);
      vec2 muv = p / (2.0 * uLakeR) + 0.5;
      float tx = 1.0 / 2048.0;
      float mk = texture2D(uMarks, muv).r * 0.4
        + (texture2D(uMarks, muv + vec2(tx, 0.0)).r + texture2D(uMarks, muv - vec2(tx, 0.0)).r
         + texture2D(uMarks, muv + vec2(0.0, tx)).r + texture2D(uMarks, muv - vec2(0.0, tx)).r) * 0.2;
      mk = clamp(mk, 0.0, 1.0) * (1.0 - smoothstep(35.0, 100.0, dist));
      float frost = smoothstep(0.15, 0.9, snoise(vec3(p * 0.025, 2.0)) * 0.5 + 0.5 + snoise(vec3(p * 0.2, 4.0)) * 0.12);
      float cr = cracks(p * 0.07) * smoothstep(0.1, 0.55, snoise(vec3(p * 0.012, 9.0))) * near;
      float shore = smoothstep(uLakeR - 16.0, uLakeR - 1.0, r + snoise(vec3(p * 0.15, 3.0)) * 3.0);

      vec3 viewDir = normalize(cameraPosition - vWorld);
      float fres = 0.04 + 0.96 * pow(clamp(1.0 - viewDir.y, 0.0, 1.0), 5.0);
      float reflAmt = mix(0.4, 1.0, fres) * (1.0 - frost * 0.55) * (1.0 - mk * 0.6);
      vec3 col = uDeep * (1.0 - fres) + refl * reflAmt;
      col = mix(col, uFrost, clamp(frost * 0.32 + mk * 0.5 + cr * 0.3, 0.0, 1.0));
      col = mix(col, uFrost, shore);

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export const snowVertex = /* glsl */ `
attribute float aSeed;
uniform float uTime;
uniform vec3 uCam;
uniform float uBox;
uniform float uSize;
uniform float uScale;
uniform float uWind;
varying float vFade;
void main() {
  vec3 p = position;
  p.y -= uTime * (0.9 + aSeed * 0.9);
  p.x += sin(uTime * 0.6 + aSeed * 20.0) * 0.7 + uTime * uWind;
  p.z += cos(uTime * 0.45 + aSeed * 13.0) * 0.6;
  p = mod(p - uCam + uBox * 0.5, uBox) - uBox * 0.5 + uCam;
  vec4 mv = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = uSize * (0.6 + aSeed * 0.8) * uScale / max(-mv.z, 0.1);
  vFade = 1.0 - smoothstep(uBox * 0.3, uBox * 0.5, length(p - uCam));
}
`;

export const snowFragment = /* glsl */ `
uniform vec3 uColor;
uniform float uAmount;
varying float vFade;
void main() {
  float d = length(gl_PointCoord - 0.5);
  float a = smoothstep(0.5, 0.1, d) * vFade * uAmount;
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;
