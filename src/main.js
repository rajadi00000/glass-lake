import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { skyVertex, skyFragment, iceShader, snowVertex, snowFragment } from './shaders.js';
import { PRESETS, PRESET_ORDER } from './presets.js';
import { createSoundscape, TRACKS } from './audio.js';

const LAKE_R = 120;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer / scene ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
const dpr = Math.min(window.devicePixelRatio, 2);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xffffff, 0.0006);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 9000);
camera.rotation.order = 'YXZ';

// ---------- seeded value noise for the terrain ----------
function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
function vnoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
function fbm(x, y, oct = 5) {
  let v = 0;
  let amp = 0.5;
  for (let i = 0; i < oct; i++) {
    v += amp * vnoise(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.2;
    amp *= 0.5;
  }
  return v;
}
function ridged(x, y) {
  let v = 0;
  let amp = 0.55;
  let prev = 1;
  for (let i = 0; i < 6; i++) {
    let n = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    n *= n;
    v += n * amp * prev;
    prev = n;
    x = x * 2.1 + 5.3;
    y = y * 2.1 + 1.7;
    amp *= 0.5;
  }
  return v;
}
const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

function heightAt(x, z) {
  const r = Math.hypot(x, z);
  let h = smooth(LAKE_R - 4, LAKE_R + 30, r) * 2.6 - 0.35;
  h += smooth(LAKE_R + 10, LAKE_R + 220, r) * fbm(x * 0.008, z * 0.008, 4) * 26;
  const m = smooth(280, 950, r);
  h += m * (ridged(x * 0.0015 + 3.1, z * 0.0015 - 1.3) * 560 + 40);
  return h;
}

// ---------- terrain: a polar grid, dense at the shore and coarse at the peaks ----------
function buildTerrain() {
  const RINGS = 170;
  const SEG = 420;
  const verts = [];
  const colors = [];
  const idx = [];
  for (let i = 0; i <= RINGS; i++) {
    const r = LAKE_R - 6 + Math.pow(i / RINGS, 2.1) * 2600;
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      verts.push(x, heightAt(x, z), z);
    }
  }
  for (let i = 0; i < RINGS; i++) {
    for (let j = 0; j < SEG; j++) {
      const a = i * (SEG + 1) + j;
      const b = a + SEG + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();

  const snow = new THREE.Color('#f3f6fb');
  const blue = new THREE.Color('#dfe7f3');
  const rock = new THREE.Color('#3c4049');
  const n = g.attributes.normal;
  const c = new THREE.Color();
  for (let k = 0; k < n.count; k++) {
    const x = verts[k * 3];
    const y = verts[k * 3 + 1];
    const z = verts[k * 3 + 2];
    const slope = n.getY(k);
    const bare = smooth(0.8, 0.6, slope + (fbm(x * 0.02, z * 0.02, 3) - 0.5) * 0.25) * smooth(30, 90, y);
    c.copy(snow).lerp(blue, fbm(x * 0.01 + 40, z * 0.01, 2)).lerp(rock, bare);
    colors.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }));
}
scene.add(buildTerrain());

// ---------- pines ----------
function buildTrees() {
  const green = new THREE.Color('#1b3029');
  const dusted = new THREE.Color('#c9d4dc');
  const parts = [];
  const layers = [
    [0.36, 0.48, 0.3],
    [0.29, 0.4, 0.52],
    [0.2, 0.32, 0.72],
    [0.11, 0.22, 0.9],
  ];
  for (const [rad, hgt, y] of layers) {
    const cone = new THREE.ConeGeometry(rad, hgt, 7, 1, true);
    cone.translate(0, y, 0);
    const pos = cone.attributes.position;
    const col = [];
    for (let i = 0; i < pos.count; i++) {
      const rim = pos.getY(i) < y - hgt / 2 + 0.01;
      const cc = rim ? green.clone().lerp(dusted, 0.75) : green;
      col.push(cc.r, cc.g, cc.b);
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(cone);
  }
  const trunk = new THREE.CylinderGeometry(0.025, 0.035, 0.2, 5, 1, true);
  trunk.translate(0, 0.08, 0);
  const tc = new THREE.Color('#2a211c');
  trunk.setAttribute('color', new THREE.Float32BufferAttribute(Array(trunk.attributes.position.count).fill([tc.r, tc.g, tc.b]).flat(), 3));
  parts.push(trunk);
  const geo = mergeGeometries(parts.map((p) => p.toNonIndexed()));
  geo.computeVertexNormals();

  const COUNT = 1100;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  let guard = 0;
  while (placed < COUNT && guard++ < 20000) {
    const a = Math.random() * Math.PI * 2;
    const r = LAKE_R + 10 + Math.pow(Math.random(), 1.4) * 360;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // clumps: forest where the noise says so
    if (fbm(x * 0.012, z * 0.012, 3) < 0.42 + Math.random() * 0.1) continue;
    const y = heightAt(x, z);
    if (y > 120) continue;
    const hgt = 7 + Math.random() * 11;
    p.set(x, y - 0.4, z);
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
    s.set(hgt * (0.8 + Math.random() * 0.3), hgt, hgt * (0.8 + Math.random() * 0.3));
    mesh.setMatrixAt(placed++, m.compose(p, q, s));
  }
  mesh.count = placed;
  return mesh;
}
scene.add(buildTrees());

// ---------- lights ----------
const sunLight = new THREE.DirectionalLight(0xffffff, 1);
scene.add(sunLight);
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
scene.add(hemi);

// ---------- sky ----------
const skyMat = new THREE.ShaderMaterial({
  vertexShader: skyVertex,
  fragmentShader: skyFragment,
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  uniforms: {
    uTop: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uGlow: { value: new THREE.Color() },
    uSunDir: { value: new THREE.Vector3(0, 0.1, -1) },
    uSunColor: { value: new THREE.Color() },
    uDisc: { value: 1 },
    uDiscSize: { value: 0.9997 },
    uMoon: { value: 0 },
    uStars: { value: 0 },
    uAurora: { value: 0 },
    uClouds: { value: 0 },
    uCloudColor: { value: new THREE.Color() },
    uTime: { value: 0 },
  },
});
const sky = new THREE.Mesh(new THREE.SphereGeometry(6000, 64, 32), skyMat);
sky.renderOrder = -1;
sky.frustumCulled = false;
scene.add(sky);

// ---------- skate marks: drawn on the GPU into a texture laid over the lake ----------
const MARK_RES = 2048;
const marksRT = new THREE.WebGLRenderTarget(MARK_RES, MARK_RES, { depthBuffer: false });
const markCam = new THREE.OrthographicCamera(-LAKE_R, LAKE_R, LAKE_R, -LAKE_R, -1, 1);
const markScene = new THREE.Scene();
const MAX_QUADS = 8;
const markPos = new Float32Array(MAX_QUADS * 6 * 3);
const markVal = new Float32Array(MAX_QUADS * 6);
const markGeo = new THREE.BufferGeometry();
markGeo.setAttribute('position', new THREE.BufferAttribute(markPos, 3));
markGeo.setAttribute('aVal', new THREE.BufferAttribute(markVal, 1));
const markMesh = new THREE.Mesh(
  markGeo,
  new THREE.ShaderMaterial({
    vertexShader: 'attribute float aVal; varying float vVal; void main(){ vVal = aVal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying float vVal; void main(){ gl_FragColor = vec4(vec3(vVal), 1.0); }',
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    depthTest: false,
    depthWrite: false,
  })
);
markMesh.frustumCulled = false;
markScene.add(markMesh);
let markQuads = 0;
function addMark(ax, az, bx, bz, width, value) {
  if (markQuads >= MAX_QUADS) return;
  let dx = bx - ax;
  let dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 1e-4) return;
  // extend a little so consecutive segments overlap
  const ext = width * 0.5;
  ax -= (dx / len) * ext;
  az -= (dz / len) * ext;
  const nx = (-dz / len) * width * 0.5;
  const nz = (dx / len) * width * 0.5;
  const quad = [
    ax + nx, az + nz, ax - nx, az - nz, bx + nx, bz + nz,
    ax - nx, az - nz, bx - nx, bz - nz, bx + nx, bz + nz,
  ];
  const o = markQuads * 6;
  for (let i = 0; i < 6; i++) {
    markPos[(o + i) * 3] = quad[i * 2];
    markPos[(o + i) * 3 + 1] = quad[i * 2 + 1];
    markPos[(o + i) * 3 + 2] = 0;
    markVal[o + i] = value;
  }
  markQuads++;
}
function flushMarks() {
  if (!markQuads) return;
  markGeo.attributes.position.needsUpdate = true;
  markGeo.attributes.aVal.needsUpdate = true;
  markGeo.setDrawRange(0, markQuads * 6);
  renderer.setRenderTarget(marksRT);
  renderer.autoClear = false;
  renderer.render(markScene, markCam);
  renderer.autoClear = true;
  renderer.setRenderTarget(null);
  markQuads = 0;
}
renderer.setRenderTarget(marksRT);
renderer.setClearColor(0x000000, 1);
renderer.clear();
renderer.setRenderTarget(null);

// ---------- the ice: a true mirror, roughened by frost, cracks and your marks ----------
const REFLECT_SCALE = 0.5;
const ice = new Reflector(new THREE.CircleGeometry(LAKE_R, 128), {
  textureWidth: window.innerWidth * dpr * REFLECT_SCALE,
  textureHeight: window.innerHeight * dpr * REFLECT_SCALE,
  clipBias: 0.003,
  shader: iceShader,
});
ice.rotation.x = -Math.PI / 2;
const iu = ice.material.uniforms;
iu.uMarks.value = marksRT.texture;
iu.uLakeR.value = LAKE_R;
iu.uDeep.value = new THREE.Color();
iu.uFrost.value = new THREE.Color();
scene.add(ice);

// ---------- falling snow ----------
const SNOW = 9000;
const SNOW_BOX = 60;
const snowGeo = new THREE.BufferGeometry();
const sp = new Float32Array(SNOW * 3);
const ss = new Float32Array(SNOW);
for (let i = 0; i < SNOW; i++) {
  sp[i * 3] = Math.random() * SNOW_BOX;
  sp[i * 3 + 1] = Math.random() * SNOW_BOX;
  sp[i * 3 + 2] = Math.random() * SNOW_BOX;
  ss[i] = Math.random();
}
snowGeo.setAttribute('position', new THREE.BufferAttribute(sp, 3));
snowGeo.setAttribute('aSeed', new THREE.BufferAttribute(ss, 1));
const snowMat = new THREE.ShaderMaterial({
  vertexShader: snowVertex,
  fragmentShader: snowFragment,
  transparent: true,
  depthWrite: false,
  uniforms: {
    uTime: { value: 0 },
    uCam: { value: new THREE.Vector3() },
    uBox: { value: SNOW_BOX },
    uSize: { value: 0.035 },
    uScale: { value: 1 },
    uWind: { value: 0.4 },
    uColor: { value: new THREE.Color() },
    uAmount: { value: 0 },
  },
});
const snow = new THREE.Points(snowGeo, snowMat);
snow.frustumCulled = false;
scene.add(snow);

// ---------- environment state and blending between presets ----------
const COLOR_KEYS = ['top', 'horizon', 'glow', 'sunColor', 'cloud', 'light', 'hemiSky', 'hemiGround', 'ice', 'frost'];
const NUM_KEYS = ['disc', 'discSize', 'moon', 'stars', 'aurora', 'clouds', 'snow', 'lightI', 'hemiI', 'fogD', 'exposure', 'wind'];

function sunVector(el, az) {
  const e = THREE.MathUtils.degToRad(el);
  const a = THREE.MathUtils.degToRad(az);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
}
function toState(p) {
  const s = { sunDir: sunVector(p.sun[0], p.sun[1]) };
  for (const k of COLOR_KEYS) s[k] = new THREE.Color(p[k]);
  for (const k of NUM_KEYS) s[k] = p[k];
  return s;
}
function copyState(s) {
  const o = { sunDir: s.sunDir.clone() };
  for (const k of COLOR_KEYS) o[k] = s[k].clone();
  for (const k of NUM_KEYS) o[k] = s[k];
  return o;
}

const states = Object.fromEntries(PRESET_ORDER.map((k) => [k, toState(PRESETS[k])]));
let current = copyState(states.sunset);
let from = copyState(current);
let to = states.sunset;
let blendT = 1;
let activePreset = 'sunset';

function applyState(s) {
  const u = skyMat.uniforms;
  u.uTop.value.copy(s.top);
  u.uHorizon.value.copy(s.horizon);
  u.uGlow.value.copy(s.glow);
  u.uSunDir.value.copy(s.sunDir);
  u.uSunColor.value.copy(s.sunColor);
  u.uDisc.value = s.disc;
  u.uDiscSize.value = s.discSize;
  u.uMoon.value = s.moon;
  u.uStars.value = s.stars;
  u.uAurora.value = s.aurora;
  u.uClouds.value = s.clouds;
  u.uCloudColor.value.copy(s.cloud);

  sunLight.color.copy(s.light);
  sunLight.intensity = s.lightI;
  sunLight.position.copy(s.sunDir).setY(Math.max(s.sunDir.y, 0.12)).multiplyScalar(1000);
  hemi.color.copy(s.hemiSky);
  hemi.groundColor.copy(s.hemiGround);
  hemi.intensity = s.hemiI;

  scene.fog.color.copy(s.horizon);
  scene.fog.density = s.fogD;
  renderer.toneMappingExposure = s.exposure;

  iu.uDeep.value.copy(s.ice);
  iu.uFrost.value.copy(s.frost);
  snowMat.uniforms.uColor.value.copy(s.frost).lerp(new THREE.Color(1, 1, 1), 0.4);
  snowMat.uniforms.uAmount.value = s.snow;
  snowMat.uniforms.uWind.value = s.wind;
}

function blendStates(a, b, k) {
  current.sunDir.copy(a.sunDir).lerp(b.sunDir, k).normalize();
  for (const key of COLOR_KEYS) current[key].copy(a[key]).lerp(b[key], k);
  for (const key of NUM_KEYS) current[key] = a[key] + (b[key] - a[key]) * k;
}

const presetButtons = [...document.querySelectorAll('[data-preset]')];
const presetLive = document.getElementById('preset-live');
function setPreset(name) {
  if (!states[name] || name === activePreset) return;
  activePreset = name;
  from = copyState(current);
  to = states[name];
  blendT = 0;
  for (const b of presetButtons) b.setAttribute('aria-pressed', String(b.dataset.preset === name));
  presetLive.textContent = PRESETS[name].label;
  sound.setScene(name);
}
for (const b of presetButtons) b.addEventListener('click', () => setPreset(b.dataset.preset));
applyState(current);

// ---------- skater ----------
const player = {
  x: 0,
  z: 40,
  yaw: 0,
  moveYaw: 0,
  yawRate: 0,
  speed: 0,
  strideT: 0,
  strideOn: false,
  side: 1,
  bob: 0,
};
const MAX_SPEED = 12;
const blades = { l: new THREE.Vector2(), r: new THREE.Vector2(), init: false };

const keys = new Set();
const pointer = { down: false, x: 0, y: 0 };
// look up and down: drag vertically, scroll, or hold R / F
const look = { pitch: 0, target: 0 };
const PITCH_MIN = -0.35;
const PITCH_MAX = 1.5;
const tiltBy = (v) => {
  look.target = THREE.MathUtils.clamp(look.target + v, PITCH_MIN, PITCH_MAX);
};
const isTyping = (e) => e.target.closest?.('button, input, textarea');

window.addEventListener('keydown', (e) => {
  const n = Number(e.key);
  if (n >= 1 && n <= PRESET_ORDER.length) {
    setPreset(PRESET_ORDER[n - 1]);
    return;
  }
  if (isTyping(e) && (e.code === 'Space' || e.code === 'Enter')) return;
  const k = e.code;
  if (k === 'KeyM' && !e.metaKey && !e.ctrlKey) {
    const i = TRACKS.findIndex((t) => t.id === sound.track());
    setTrack(TRACKS[(i + 1) % TRACKS.length].id);
    return;
  }
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) {
    e.preventDefault();
    keys.add(k === 'Space' ? 'KeyW' : k);
    sound.wake();
  }
});
window.addEventListener('keyup', (e) => keys.delete(e.code === 'Space' ? 'KeyW' : e.code));
window.addEventListener('blur', () => keys.clear());

canvas.addEventListener('pointerdown', (e) => {
  pointer.down = true;
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  pointer.y = e.clientY;
  canvas.setPointerCapture(e.pointerId);
  sound.wake();
});
canvas.addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
  if (!pointer.down) return;
  tiltBy(((e.clientY - pointer.y) / window.innerHeight) * 2.6);
  pointer.y = e.clientY;
});
canvas.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    tiltBy(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0016));
  },
  { passive: false },
);
const release = () => {
  pointer.down = false;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

const speedEl = document.getElementById('speed');
let shownSpeed = -1;

function updatePlayer(dt) {
  const push = keys.has('KeyW') || keys.has('ArrowUp') || pointer.down;
  const brake = keys.has('KeyS') || keys.has('ArrowDown');
  let turn = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
  if (pointer.down) turn += THREE.MathUtils.clamp(pointer.x * 1.6, -1, 1);
  turn = THREE.MathUtils.clamp(turn, -1, 1);

  // strides: each push adds speed, alternating feet
  const period = THREE.MathUtils.lerp(0.95, 0.68, player.speed / MAX_SPEED);
  if (push && !brake) {
    if (!player.strideOn) {
      player.strideOn = true;
      player.strideT = 0;
    }
    const before = player.strideT;
    player.strideT += dt / period;
    if (Math.floor(player.strideT) !== Math.floor(before) || before === 0) {
      player.side *= -1;
      player.speed += 2.1 * (1 - player.speed / MAX_SPEED);
      sound.stride(0.5 + 0.5 * (1 - player.speed / MAX_SPEED));
    }
  } else {
    player.strideOn = false;
  }

  player.speed *= Math.exp(-dt * (brake ? 1.9 : 0.07));
  if (player.speed < 0.02) player.speed = 0;

  const turnRate = turn * (0.75 + 0.45 * Math.min(player.speed / 6, 1));
  player.yawRate += (turnRate - player.yawRate) * Math.min(dt * 5, 1);
  player.yaw += player.yawRate * dt;
  // the body turns first; momentum follows (a little drift on the ice)
  let dy = player.yaw - player.moveYaw;
  dy = Math.atan2(Math.sin(dy), Math.cos(dy));
  player.moveYaw += dy * Math.min(dt * (brake ? 1.2 : 2.6), 1);

  player.x += Math.sin(player.moveYaw) * player.speed * dt;
  player.z += -Math.cos(player.moveYaw) * player.speed * dt;

  // the snowy bank: slide along it instead of leaving the ice
  const r = Math.hypot(player.x, player.z);
  const LIMIT = LAKE_R - 7;
  if (r > LIMIT) {
    const nx = player.x / r;
    const nz = player.z / r;
    player.x = nx * LIMIT;
    player.z = nz * LIMIT;
    let vx = Math.sin(player.moveYaw) * player.speed;
    let vz = -Math.cos(player.moveYaw) * player.speed;
    const vn = vx * nx + vz * nz;
    if (vn > 0) {
      vx -= nx * vn * 1.4;
      vz -= nz * vn * 1.4;
      player.speed = Math.hypot(vx, vz) * 0.85;
      player.moveYaw = Math.atan2(vx, -vz);
      if (vn > 3) sound.bump(Math.min(vn / 10, 1));
    }
  }

  // blades: the pushing foot swings out, carving S-curves
  const phase = player.strideOn ? player.strideT % 1 : 0;
  const swing = Math.sin(phase * Math.PI) * 0.38;
  const rx = Math.cos(player.yaw);
  const rz = Math.sin(player.yaw);
  const offL = 0.14 + (player.side < 0 ? swing : 0);
  const offR = 0.14 + (player.side > 0 ? swing : 0);
  const lx = player.x - rx * offL;
  const lz = player.z - rz * offL;
  const bx = player.x + rx * offR;
  const bz = player.z + rz * offR;
  if (blades.init && player.speed > 0.15) {
    addMark(blades.l.x, blades.l.y, lx, lz, 0.22, 0.8);
    addMark(blades.r.x, blades.r.y, bx, bz, 0.22, 0.8);
    if (brake) {
      addMark((blades.l.x + blades.r.x) / 2, (blades.l.y + blades.r.y) / 2, player.x, player.z, 0.9, 0.38);
    }
  }
  blades.l.set(lx, lz);
  blades.r.set(bx, bz);
  blades.init = true;

  sound.motion(player.speed / MAX_SPEED, Math.abs(player.yawRate), brake && player.speed > 0.3 ? 1 : 0);

  const kmh = Math.round(player.speed * 3.6);
  if (kmh !== shownSpeed) {
    shownSpeed = kmh;
    speedEl.textContent = `${kmh} km/h`;
  }
  return phase;
}

function updateCamera(phase, t, dt) {
  tiltBy(((keys.has('KeyR') ? 1 : 0) - (keys.has('KeyF') ? 1 : 0)) * dt * 1.1);
  look.pitch += (look.target - look.pitch) * Math.min(dt * 8, 1);
  const motion = reduceMotion ? 0.25 : 1;
  const bobTarget = player.strideOn ? Math.sin(phase * Math.PI * 2) * 0.035 : 0;
  player.bob += (bobTarget - player.bob) * 0.2;
  camera.position.set(player.x, 1.62 + player.bob * motion + Math.sin(t * 0.7) * 0.004, player.z);
  camera.rotation.y = -player.yaw;
  camera.rotation.x = -0.05 + look.pitch;
  camera.rotation.z = -player.yawRate * 0.07 * Math.min(player.speed / 5, 1) * motion;
  const fov = 62 + (player.speed / MAX_SPEED) * 8 * motion;
  if (Math.abs(camera.fov - fov) > 0.01) {
    camera.fov = fov;
    camera.updateProjectionMatrix();
  }
}

// ---------- sound: on by default, plus a choice of music ----------
const sound = createSoundscape();
sound.setScene(activePreset);
const soundBtn = document.getElementById('sound');
const musicBtn = document.getElementById('music-toggle');
const musicName = document.getElementById('music-name');
const musicList = document.getElementById('music-list');
const trackButtons = [...musicList.querySelectorAll('[data-track]')];
const MUSIC_KEY = 'glass-lake-music';

function syncSoundUI() {
  const on = sound.isOn();
  soundBtn.setAttribute('aria-pressed', String(on));
  soundBtn.textContent = on ? 'Sound on' : 'Sound off';
  const id = sound.track();
  musicName.textContent = TRACKS.find((t) => t.id === id).label;
  for (const b of trackButtons) b.setAttribute('aria-pressed', String(b.dataset.track === id));
}
function setTrack(id) {
  sound.setTrack(id);
  try {
    localStorage.setItem(MUSIC_KEY, id);
  } catch {}
  // choosing music means you want to hear it
  if (!sound.isOn() && id !== 'none') sound.toggle();
  else sound.wake();
}
function setMenu(open) {
  musicBtn.setAttribute('aria-expanded', String(open));
  musicList.hidden = !open;
}

soundBtn.addEventListener('click', () => sound.toggle());
musicBtn.addEventListener('click', () => setMenu(musicList.hidden));
for (const b of trackButtons) b.addEventListener('click', () => setTrack(b.dataset.track));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !musicList.hidden) {
    setMenu(false);
    musicBtn.focus();
  }
});
sound.onChange(syncSoundUI);

let savedTrack = null;
try {
  savedTrack = localStorage.getItem(MUSIC_KEY);
} catch {}
if (savedTrack) sound.setTrack(savedTrack);

// browsers only allow audio after a gesture: try now, then again on the first click, tap or key
sound.wake();
const audioUI = document.querySelector('.audio');
const firstGesture = (e) => {
  if (!musicList.hidden && !audioUI.contains(e.target)) setMenu(false);
  if (!audioUI.contains(e.target)) sound.wake();
};
for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, firstGesture, true);
syncSoundUI();

// ---------- loop ----------
function snowScale() {
  snowMat.uniforms.uScale.value = (window.innerHeight * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  ice.getRenderTarget().setSize(w * dpr * REFLECT_SCALE, h * dpr * REFLECT_SCALE);
  snowScale();
}
window.addEventListener('resize', resize);
snowScale();

const timer = new THREE.Timer();
timer.connect(document);

renderer.setAnimationLoop(() => {
  timer.update();
  const dt = Math.min(timer.getDelta(), 1 / 30);
  const t = timer.getElapsed();

  if (blendT < 1) {
    blendT = Math.min(blendT + dt / (reduceMotion ? 0.8 : 3.5), 1);
    const k = blendT * blendT * (3 - 2 * blendT);
    blendStates(from, to, k);
    applyState(current);
  }

  const phase = updatePlayer(dt);
  updateCamera(phase, t, dt);
  flushMarks();

  skyMat.uniforms.uTime.value = t;
  snowMat.uniforms.uTime.value = t;
  snowMat.uniforms.uCam.value.copy(camera.position);
  snowScale();

  renderer.render(scene, camera);
});
