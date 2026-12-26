import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { setDefine } from '../core/utils.js';

// Everything here runs in linear HDR until OutputPass applies tone mapping and sRGB;
// grain and vignette are added last, in display space.

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

const DEPTH = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uProjInv;
varying vec2 vUv;
vec3 viewPos(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  vec4 v = uProjInv * vec4(vec3(uv, d) * 2.0 - 1.0, 1.0);
  return v.xyz / v.w;
}
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
`;

function fsMaterial(fragmentShader, uniforms, defines = {}) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false });
}
function bufferTarget() {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
}

// ---------- scene: MSAA into an HDR target that keeps its depth for the screen-space passes ----------
class ScenePass extends Pass {
  constructor(scene, camera, samples) {
    super();
    this.scene = scene;
    this.camera = camera;
    this.needsSwap = false;
    this.target = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples,
      depthTexture: new THREE.DepthTexture(1, 1),
    });
  }
  setSize(w, h) {
    this.target.setSize(w, h);
  }
  render(renderer) {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
  }
}

// ---------- SSAO + god rays, composited onto the scene colour ----------
const AO_FRAG = /* glsl */ `
uniform mat4 uProj;
uniform vec2 uTexel;
uniform float uRadius;
uniform float uFade;
${DEPTH}

// reconstruct at depth-texel centres, so points on a flat surface really lie on one plane
vec3 texelPos(vec2 uv) {
  return viewPos((floor(uv / uTexel) + 0.5) * uTexel);
}

// tc must already be a texel centre so its neighbours are distinct texels
vec3 normalAt(vec2 tc, vec3 c) {
  vec3 l = viewPos(tc - vec2(uTexel.x, 0.0));
  vec3 r = viewPos(tc + vec2(uTexel.x, 0.0));
  vec3 d = viewPos(tc - vec2(0.0, uTexel.y));
  vec3 u = viewPos(tc + vec2(0.0, uTexel.y));
  vec3 dx = abs(r.z - c.z) < abs(c.z - l.z) ? r - c : c - l;
  vec3 dy = abs(u.z - c.z) < abs(c.z - d.z) ? u - c : c - d;
  return normalize(cross(dx, dy));
}

void main() {
  if (texture2D(tDepth, vUv).x >= 1.0) { gl_FragColor = vec4(1.0, 1e4, 0.0, 1.0); return; }
  // nudge off the exact texel boundary a half-res pixel centre lands on
  vec2 tc = (floor(vUv / uTexel + 0.25) + 0.5) * uTexel;
  vec3 p = viewPos(tc);
  float dist = -p.z;
  if (dist > uFade) { gl_FragColor = vec4(1.0, dist, 0.0, 1.0); return; }
  vec3 n = normalAt(tc, p);
  vec3 t = normalize(cross(abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0), n));
  vec3 b = cross(n, t);
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float jit = ign(gl_FragCoord.yx + 17.0);
  float occ = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float fi = (float(i) + 0.5) / float(SAMPLES);
    float a = float(i) * 2.3999632 + rot;
    float sr = sqrt(fi);
    vec3 h = vec3(cos(a) * sr, sin(a) * sr, sqrt(1.0 - fi));
    float s = fract(float(i) * 0.618034 + jit);
    vec3 sp = p + (t * h.x + b * h.y + n * h.z) * uRadius * mix(0.1, 1.0, s * s);
    vec4 clip = uProj * vec4(sp, 1.0);
    vec2 suv = clip.xy / clip.w * 0.5 + 0.5;
    // occluded only if the surface found there rises above this point's tangent plane
    vec3 v = texelPos(suv) - p;
    float len = length(v);
    float cosA = dot(v, n) / max(len, 1e-4);
    occ += smoothstep(0.2, 0.5, cosA) * (1.0 - smoothstep(uRadius, uRadius * 2.0, len));
  }
  float ao = 1.0 - min(occ / float(SAMPLES) * 1.5, 1.0);
  ao = mix(1.0, ao, 1.0 - smoothstep(uFade * 0.5, uFade, dist));
  gl_FragColor = vec4(ao, dist, 0.0, 1.0);
}
`;

// only open sky near the sun lets light through, and only light brighter than the sky itself:
// a bright morning sky must not turn into one big glare
const RAY_MASK_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform mat4 uCamWorld;
uniform vec3 uSunDir;
uniform float uThreshold;
${DEPTH}
void main() {
  if (texture2D(tDepth, vUv).x < 1.0) { gl_FragColor = vec4(0.0); return; }
  vec4 v = uProjInv * vec4(vUv * 2.0 - 1.0, 1.0, 1.0);
  vec3 dir = normalize(mat3(uCamWorld) * (v.xyz / v.w));
  float s = max(dot(dir, uSunDir), 0.0);
  vec3 c = max(texture2D(tColor, vUv).rgb - uThreshold, 0.0);
  gl_FragColor = vec4(c * pow(s, 24.0), 1.0);
}
`;

const RAY_BLUR_FRAG = /* glsl */ `
uniform sampler2D tMask;
uniform vec2 uSunUv;
uniform float uDensity;
uniform float uDecay;
varying vec2 vUv;
float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main() {
  vec2 delta = (vUv - uSunUv) * uDensity / float(STEPS);
  vec2 uv = vUv - delta * ign(gl_FragCoord.xy);
  float w = 1.0;
  vec3 acc = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    acc += texture2D(tMask, uv).rgb * w;
    w *= uDecay;
    uv -= delta;
  }
  gl_FragColor = vec4(acc / float(STEPS), 1.0);
}
`;

const COMPOSITE_FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tAO;
uniform sampler2D tRays;
uniform vec2 uAoTexel;
uniform float uAo;
uniform float uRays;
${DEPTH}
void main() {
  vec3 c = texture2D(tColor, vUv).rgb;
  float d = texture2D(tDepth, vUv).x;
  if (uAo > 0.0 && d < 1.0) {
    // depth-aware 3x3 blur of the half-res AO
    float z = -viewPos(vUv).z;
    float sum = 0.0;
    float wsum = 0.0;
    for (int y = -1; y <= 1; y++) {
      for (int x = -1; x <= 1; x++) {
        vec2 s = texture2D(tAO, vUv + vec2(float(x), float(y)) * uAoTexel).rg;
        float w = exp(-abs(s.g - z) / (0.04 * z + 0.05));
        sum += s.r * w;
        wsum += w;
      }
    }
    // no AO sample shares this depth (a thin edge): leave it unoccluded rather than divide by ~0
    c *= mix(1.0, wsum > 1e-3 ? sum / wsum : 1.0, uAo);
  }
  c += texture2D(tRays, vUv).rgb * uRays;
  gl_FragColor = vec4(c, 1.0);
}
`;

class LightingPass extends Pass {
  constructor(source, camera) {
    super();
    this.source = source;
    this.camera = camera;
    this.ao = 0.8;
    this.rays = 0;
    this.raysScale = 1;
    this.sunDir = new THREE.Vector3(0, 1, 0);
    this.aoTarget = bufferTarget();
    this.maskTarget = bufferTarget();
    this.raysTarget = bufferTarget();
    this.quad = new FullScreenQuad();

    const depth = { value: source.target.depthTexture };
    const projInv = { value: camera.projectionMatrixInverse };
    this.aoMat = fsMaterial(AO_FRAG, {
      tDepth: depth,
      uProjInv: projInv,
      uProj: { value: camera.projectionMatrix },
      uTexel: { value: new THREE.Vector2() },
      uRadius: { value: 1.1 },
      uFade: { value: 90 },
    }, { SAMPLES: 12 });
    this.maskMat = fsMaterial(RAY_MASK_FRAG, {
      tDepth: depth,
      uProjInv: projInv,
      tColor: { value: source.target.texture },
      uCamWorld: { value: camera.matrixWorld },
      uSunDir: { value: this.sunDir },
      uThreshold: { value: 1.2 },
    });
    this.blurMat = fsMaterial(RAY_BLUR_FRAG, {
      tMask: { value: this.maskTarget.texture },
      uSunUv: { value: new THREE.Vector2() },
      uDensity: { value: 0.92 },
      uDecay: { value: 0.975 },
    }, { STEPS: 56 });
    this.compMat = fsMaterial(COMPOSITE_FRAG, {
      tDepth: depth,
      uProjInv: projInv,
      tColor: { value: source.target.texture },
      tAO: { value: this.aoTarget.texture },
      tRays: { value: this.raysTarget.texture },
      uAoTexel: { value: new THREE.Vector2() },
      uAo: { value: 0 },
      uRays: { value: 0 },
    });
    this._sun = new THREE.Vector3();
    this._fwd = new THREE.Vector3();
  }
  setSize(w, h) {
    const hw = Math.max(1, Math.round(w / 2));
    const hh = Math.max(1, Math.round(h / 2));
    for (const t of [this.aoTarget, this.maskTarget, this.raysTarget]) t.setSize(hw, hh);
    this.aoMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    this.compMat.uniforms.uAoTexel.value.set(1 / hw, 1 / hh);
  }
  draw(renderer, material, target) {
    this.quad.material = material;
    renderer.setRenderTarget(target);
    this.quad.render(renderer);
  }
  render(renderer, writeBuffer) {
    const cu = this.compMat.uniforms;
    cu.uAo.value = this.ao;
    if (this.ao > 0) this.draw(renderer, this.aoMat, this.aoTarget);

    // rays fade out as the sun leaves the view
    this.camera.getWorldDirection(this._fwd);
    const facing = THREE.MathUtils.smoothstep(this._fwd.dot(this.sunDir), -0.1, 0.4);
    cu.uRays.value = this.rays * this.raysScale * facing;
    if (cu.uRays.value > 0.001) {
      this._sun.copy(this.camera.position).addScaledVector(this.sunDir, 1000).project(this.camera);
      this.blurMat.uniforms.uSunUv.value.set(this._sun.x * 0.5 + 0.5, this._sun.y * 0.5 + 0.5);
      this.draw(renderer, this.maskMat, this.maskTarget);
      this.draw(renderer, this.blurMat, this.raysTarget);
    }

    this.draw(renderer, this.compMat, this.renderToScreen ? null : writeBuffer);
  }
}

// ---------- depth of field with a slowly settling autofocus ----------
const FOCUS_FRAG = /* glsl */ `
uniform sampler2D tPrev;
uniform float uBlend;
${DEPTH}
void main() {
  // average in diopters, so a near branch doesn't swing focus as hard as distance would
  float inv = 0.0;
  for (int i = 0; i < 9; i++) {
    float a = float(i) * 2.3999632;
    vec2 o = i == 0 ? vec2(0.0) : vec2(cos(a), sin(a)) * 0.05 * sqrt(float(i) / 8.0);
    inv += 1.0 / max(-viewPos(vec2(0.5) + o).z, 0.1);
  }
  inv = clamp(inv / 9.0, 1.0 / 600.0, 1.0 / 2.5);
  float prev = texture2D(tPrev, vec2(0.5)).r;
  gl_FragColor = vec4(prev <= 0.0 ? inv : mix(prev, inv, uBlend), 0.0, 0.0, 1.0);
}
`;

const DOF_FRAG = /* glsl */ `
#define TAPS 24
uniform sampler2D tColor;
uniform sampler2D tFocus;
uniform vec2 uTexel;
uniform float uAperture;
uniform float uMaxCoc;
${DEPTH}
float focusInv;
float coc(float z) { return min(uAperture * abs(1.0 / z - focusInv), uMaxCoc); }
void main() {
  focusInv = texture2D(tFocus, vec2(0.5)).r;
  vec3 c0 = texture2D(tColor, vUv).rgb;
  float z0 = -viewPos(vUv).z;
  float r0 = coc(z0);
  if (r0 < 0.5) { gl_FragColor = vec4(c0, 1.0); return; }
  vec3 acc = c0;
  float wsum = 1.0;
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  for (int i = 0; i < TAPS; i++) {
    float fi = (float(i) + 0.5) / float(TAPS);
    float r = sqrt(fi) * r0;
    float a = float(i) * 2.3999632 + rot;
    vec2 uv = vUv + vec2(cos(a), sin(a)) * r * uTexel;
    float zs = -viewPos(uv).z;
    // a sharp foreground sample must not bleed into the blurred background behind it
    float reach = zs < z0 ? coc(zs) : r0;
    float w = clamp(reach - r + 1.0, 0.0, 1.0);
    acc += texture2D(tColor, uv).rgb * w;
    wsum += w;
  }
  gl_FragColor = vec4(acc / wsum, 1.0);
}
`;

class DofPass extends Pass {
  constructor(source, camera) {
    super();
    this.aperture = 3.5;
    this.maxCoc = 4;
    this.scale = 1;
    this.focusA = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
    this.focusB = this.focusA.clone();
    this.quad = new FullScreenQuad();
    const depth = { value: source.target.depthTexture };
    const projInv = { value: camera.projectionMatrixInverse };
    this.focusMat = fsMaterial(FOCUS_FRAG, {
      tDepth: depth,
      uProjInv: projInv,
      tPrev: { value: null },
      uBlend: { value: 1 },
    });
    this.dofMat = fsMaterial(DOF_FRAG, {
      tDepth: depth,
      uProjInv: projInv,
      tColor: { value: null },
      tFocus: { value: null },
      uTexel: { value: new THREE.Vector2() },
      uAperture: { value: 0 },
      uMaxCoc: { value: 0 },
    });
  }
  setSize(w, h) {
    this.dofMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    // apertures are in CSS pixels at 1080p; keep the look the same at any resolution
    this.scale = h / 1080;
  }
  render(renderer, writeBuffer, readBuffer, dt) {
    const fu = this.focusMat.uniforms;
    fu.tPrev.value = this.focusA.texture;
    fu.uBlend.value = 1 - Math.exp(-(dt || 0.016) * 2.5);
    this.quad.material = this.focusMat;
    renderer.setRenderTarget(this.focusB);
    this.quad.render(renderer);
    [this.focusA, this.focusB] = [this.focusB, this.focusA];

    const u = this.dofMat.uniforms;
    u.tColor.value = readBuffer.texture;
    u.tFocus.value = this.focusA.texture;
    u.uAperture.value = this.aperture * this.scale;
    u.uMaxCoc.value = this.maxCoc * this.scale;
    this.quad.material = this.dofMat;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

// ---------- film grain and vignette, in display space ----------
const GRAIN_FRAG = /* glsl */ `
uniform sampler2D tDiffuse;
uniform float uSeed;
uniform float uGrain;
uniform float uVignette;
uniform float uAspect;
uniform float uGrainSize;
varying vec2 vUv;
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - uVignette * smoothstep(0.35, 1.05, length(q));
  vec2 g = floor(gl_FragCoord.xy / uGrainSize) + uSeed;
  float n = hash12(g) + hash12(g + 71.3) - 1.0;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c += n * uGrain * (0.4 + 0.6 * (1.0 - l));
  gl_FragColor = vec4(c, 1.0);
}
`;

class GrainPass extends Pass {
  constructor() {
    super();
    this.material = fsMaterial(GRAIN_FRAG, {
      tDiffuse: { value: null },
      uSeed: { value: 0 },
      uGrain: { value: 0.028 },
      uVignette: { value: 0.22 },
      uAspect: { value: 1 },
      uGrainSize: { value: 1 },
    });
    this.quad = new FullScreenQuad(this.material);
  }
  setSize(w, h) {
    this.material.uniforms.uAspect.value = w / h;
  }
  render(renderer, writeBuffer, readBuffer) {
    this.material.uniforms.tDiffuse.value = readBuffer.texture;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }
}

export function createPost(renderer, scene, camera, { reduceMotion = false } = {}) {
  const samples = Math.min(4, renderer.capabilities.maxSamples);
  const composer = new EffectComposer(renderer);
  const scenePass = new ScenePass(scene, camera, samples);
  const lighting = new LightingPass(scenePass, camera);
  const dof = new DofPass(scenePass, camera);
  // threshold sits above the brightest sky, so only the sun, glints and the aurora bloom
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.22, 0.55, 1.5);
  const grain = new GrainPass();
  for (const p of [scenePass, lighting, dof, bloom, new OutputPass(), grain]) composer.addPass(p);

  let frame = 0;
  let grainClock = 0;
  return {
    lighting,
    dof,
    bloom,
    grain,
    configure(tier) {
      if (scenePass.target.samples !== Math.min(tier.msaa, samples)) {
        scenePass.target.samples = Math.min(tier.msaa, samples);
        scenePass.target.dispose();
      }
      lighting.ao = tier.ao;
      lighting.raysScale = tier.rays;
      setDefine(lighting.aoMat, 'SAMPLES', tier.aoSamples);
      setDefine(lighting.blurMat, 'STEPS', tier.raySteps);
      dof.enabled = tier.dof;
      bloom.enabled = tier.bloom;
    },
    setSize(w, h) {
      composer.setPixelRatio(renderer.getPixelRatio());
      composer.setSize(w, h);
      grain.material.uniforms.uGrainSize.value = Math.max(1, Math.round(renderer.getPixelRatio()));
    },
    setSun(dir, rays) {
      lighting.sunDir.copy(dir);
      lighting.rays = rays;
    },
    render(dt) {
      // grain refreshes at film speed; with reduced motion it holds still
      grainClock += dt;
      if (!reduceMotion && grainClock > 1 / 24) {
        grainClock = 0;
        grain.material.uniforms.uSeed.value = (++frame % 97) * 13.7;
      }
      composer.render(dt);
    },
  };
}
