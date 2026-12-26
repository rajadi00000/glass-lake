import { UniformsLib, UniformsUtils } from 'three';
import { noiseGLSL } from './noise.glsl.js';

export const iceShader = {
  name: 'GlassIce',
  // the material is switched to `lights: true` so it can sample the sun's shadow map
  uniforms: UniformsUtils.merge([
    UniformsLib.lights,
    {
      color: { value: null },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uTime: { value: 0 },
      uMarks: { value: null },
      uLakeR: { value: 120 },
      uDeep: { value: null },
      uFrost: { value: null },
      uSunDir: { value: null },
      uSunColor: { value: null },
    },
  ]),
  vertexShader: /* glsl */ `
    #include <common>
    #include <shadowmap_pars_vertex>
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 worldPosition = modelMatrix * vec4(position, 1.0);
      vWorld = worldPosition.xyz;
      vec4 mvPosition = viewMatrix * worldPosition;
      vec3 transformedNormal = normalMatrix * normal;
      gl_Position = projectionMatrix * mvPosition;
      #include <shadowmap_vertex>
    }
  `,
  fragmentShader: /* glsl */ `
    #include <common>
    #include <bsdfs>
    #include <lights_pars_begin>
    #include <shadowmap_pars_fragment>
    #include <shadowmask_pars_fragment>
    uniform sampler2D tDiffuse;
    uniform sampler2D uMarks;
    uniform float uLakeR;
    uniform vec3 uDeep;
    uniform vec3 uFrost;
    uniform vec3 uSunDir;
    uniform vec3 uSunColor;
    varying vec4 vUv;
    varying vec3 vWorld;
    ${noiseGLSL}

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

      float near = 1.0 - smoothstep(25.0, 110.0, dist);
      // fine detail only where it's larger than a pixel, or it aliases into streaks
      float close = 1.0 - smoothstep(3.0, 14.0, dist);

      // ice is never perfectly flat: a slow wobble in the mirror, plus fine frozen ripples up close
      vec2 wob = vec2(snoise(vec3(p * 0.07, 1.0)), snoise(vec3(p * 0.07, 7.0)));
      vec2 micro = vec2(snoise(vec3(p * 1.6, 5.0)), snoise(vec3(p * 1.6, 11.0))) * close;
      vec4 uv = vUv;
      uv.xy += wob * 0.18 + micro * 0.035;
      vec3 refl = texture2DProj(tDiffuse, uv).rgb;

      // a mirror's reflection isn't shadowed; only the frost and the ice body are
      float sh = getShadowMask();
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

      // air bubbles frozen at two depths, seen through clear ice with refraction parallax
      vec3 refr = refract(-viewDir, vec3(0.0, 1.0, 0.0), 1.0 / 1.31);
      float bub = 0.0;
      for (int k = 0; k < 2; k++) {
        float depth = 0.3 + float(k) * 0.55;
        vec2 q = (p + refr.xz / max(-refr.y, 0.25) * depth) * (2.6 - float(k) * 0.9);
        vec2 qi = floor(q);
        vec2 o = hash22(qi + float(k) * 13.0);
        float rad = 0.04 + 0.08 * o.y;
        float d = length(fract(q) - 0.25 - o * 0.5);
        bub += step(0.82, hash13(vec3(qi, float(k)))) * (smoothstep(rad, rad * 0.55, d) * 0.6 + smoothstep(rad * 0.5, 0.0, d) * 0.4);
      }
      bub *= close * (1.0 - frost * 0.8) * (1.0 - fres);

      vec3 frostLit = uFrost * mix(0.62, 1.0, sh);
      vec3 col = uDeep * (1.0 - fres) * mix(0.8, 1.0, sh) + refl * reflAmt + frostLit * bub * 0.22;
      col = mix(col, frostLit, clamp(frost * 0.32 + mk * 0.5 + cr * 0.3, 0.0, 1.0));

      // frost crystals catch the sun as tiny glints
      vec2 g = p * 22.0;
      vec2 gi = floor(g);
      vec2 tilt = hash22(gi + 5.0) - 0.5;
      vec3 fn = normalize(vec3(tilt.x, 2.2, tilt.y));
      float facet = pow(max(dot(fn, normalize(viewDir + uSunDir)), 0.0), 600.0);
      float dotMask = smoothstep(0.22, 0.0, length(fract(g) - 0.5)) * step(0.7, hash13(vec3(gi, 7.0)));
      col += uSunColor * facet * dotMask * (frost * 0.7 + mk + 0.15) * (1.0 - smoothstep(5.0, 30.0, dist)) * sh * 6.0;

      col = mix(col, frostLit, shore);

      gl_FragColor = vec4(col, 1.0);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};
