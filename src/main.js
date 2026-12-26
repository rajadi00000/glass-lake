import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { skyVertex, skyFragment, iceShader, snowVertex, snowFragment } from './shaders.js';
import { PRESETS, PRESET_ORDER } from './presets.js';
import { createSoundscape, TRACKS } from './audio.js';
import { createSnowTextures, createRockTextures, createContactAO } from './textures.js';
import { createPost } from './post.js';
import { TIERS, TIER_ORDER, detectTier } from './quality.js';

const LAKE_R = 120;
const AO_EXTENT = 520;
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- renderer / scene ----------
const canvas = document.getElementById('scene');
// antialiasing happens with MSAA on the HDR scene target (see post.js), not on the canvas
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
// set again by the graphics tier
let dpr = Math.min(window.devicePixelRatio, 2);
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const maxAniso = renderer.capabilities.getMaxAnisotropy();

const scene = new THREE.Scene();
scene.fog = new THREE.FogExp2(0xffffff, 0.0006);
const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 9000);
camera.rotation.order = 'YXZ';
const post = createPost(renderer, scene, camera, { reduceMotion });

const snowTex = createSnowTextures(maxAniso);
const rockTex = createRockTextures(maxAniso);
const contactBlobs = [];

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

// value noise with analytic derivatives, written into ND to avoid allocations
const ND = { v: 0, x: 0, y: 0 };
function vnoised(x, y) {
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
  const k = a - b - c + d;
  ND.v = a + (b - a) * ux + (c - a) * uy + k * ux * uy;
  ND.x = 6 * fx * (1 - fx) * (b - a + k * uy);
  ND.y = 6 * fy * (1 - fy) * (c - a + k * ux);
}
// fbm damped by its own slope: sharp crests, smooth valleys and branching erosion gullies
function erodedFbm(x, y) {
  let a = 0;
  let b = 1;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < 7; i++) {
    vnoised(x, y);
    dx += ND.x;
    dy += ND.y;
    a += (b * ND.v) / (1 + dx * dx + dy * dy);
    b *= 0.5;
    const nx = 1.6 * x - 1.2 * y;
    y = 1.2 * x + 1.6 * y;
    x = nx;
  }
  return a;
}
function mountains(x, z) {
  // domain warp breaks the noise lattice into natural, uneven massifs
  const wx = x + (fbm(x * 0.0009, z * 0.0009, 3) - 0.5) * 700;
  const wz = z + (fbm(x * 0.0009 + 11.3, z * 0.0009 - 4.1, 3) - 0.5) * 700;
  const mass = 0.4 + 0.8 * smooth(0.25, 0.75, fbm(wx * 0.00045 + 7.7, wz * 0.00045 - 2.2, 2));
  const crest = ridged(wx * 0.0013 + 3.1, wz * 0.0013 - 1.3);
  const eroded = erodedFbm(wx * 0.0024 + 1.7, wz * 0.0024 + 4.4);
  return mass * (Math.pow(crest, 1.5) * 560 + eroded * 230) + 25;
}

function heightAt(x, z) {
  const r = Math.hypot(x, z);
  let h = smooth(LAKE_R - 4, LAKE_R + 30, r) * 2.6 - 0.35;
  h += smooth(LAKE_R + 10, LAKE_R + 220, r) * fbm(x * 0.008, z * 0.008, 4) * 26;
  const m = smooth(280, 950, r);
  if (m > 0) h += m * mountains(x, z);
  return h;
}
const treeLine = (x, z) => 150 + fbm(x * 0.003, z * 0.003, 2) * 130;

// ---------- terrain: a polar grid, dense at the shore and coarse at the peaks ----------
function buildTerrain() {
  const RINGS = 240;
  const SEG = 640;
  const ringR = [];
  const verts = [];
  const uvs = [];
  const uv1 = [];
  const colors = [];
  const idx = [];
  for (let i = 0; i <= RINGS; i++) {
    const r = LAKE_R - 6 + Math.pow(i / RINGS, 2.1) * 2600;
    ringR.push(r);
    for (let j = 0; j <= SEG; j++) {
      const a = (j / SEG) * Math.PI * 2;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      verts.push(x, heightAt(x, z), z);
      uvs.push(x / 8, z / 8);
      uv1.push(x / (2 * AO_EXTENT) + 0.5, z / (2 * AO_EXTENT) + 0.5);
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
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('uv1', new THREE.Float32BufferAttribute(uv1, 2));
  g.setIndex(idx);
  g.computeVertexNormals();

  const snowW = new THREE.Color('#f4f7fb');
  const snowB = new THREE.Color('#d6e0ee');
  const rockDark = new THREE.Color('#2b2a2a');
  const rockLight = new THREE.Color('#77736f');
  const rockWarm = new THREE.Color('#5a4c42');
  const n = g.attributes.normal;
  const sc = new THREE.Color();
  const rc = new THREE.Color();
  const rockAttr = [];
  const hAt = (i, j) => verts[(i * (SEG + 1) + j) * 3 + 1];
  for (let k = 0; k < n.count; k++) {
    const x = verts[k * 3];
    const y = verts[k * 3 + 1];
    const z = verts[k * 3 + 2];
    const i = Math.floor(k / (SEG + 1));
    const j = k % (SEG + 1);
    // curvature from the grid: > 0 in gullies and hollows, < 0 on crests
    const i0 = Math.max(i - 1, 0);
    const i1 = Math.min(i + 1, RINGS);
    const jl = j === 0 ? SEG - 1 : j - 1;
    const jr = j === SEG ? 1 : j + 1;
    const dr = Math.max((ringR[i1] - ringR[i0]) / 2, 0.5);
    const da = (2 * Math.PI * ringR[i]) / SEG;
    const conc = ((hAt(i0, j) + hAt(i1, j)) / 2 - y) / dr + ((hAt(i, jl) + hAt(i, jr)) / 2 - y) / da;

    const slope = n.getY(k);
    const vary = fbm(x * 0.006, z * 0.006, 4) - 0.5;
    // snow clings to gentle slopes and fills gullies; steep faces and wind-scoured crests stay bare
    const hold = slope + vary * 0.3 + THREE.MathUtils.clamp(conc, -0.4, 0.4) * 0.6;
    const rockF = smooth(0.74, 0.56, hold) * smooth(20, 70, y);
    // sedimentary bands, bent by the noise so they read as folded strata
    const strata = 0.5 + 0.5 * Math.sin(y * 0.11 + fbm(x * 0.004 + 3, z * 0.004, 3) * 8);
    rc.copy(rockDark)
      .lerp(rockLight, strata * 0.6 + (vary + 0.5) * 0.4)
      .lerp(rockWarm, smooth(0.45, 0.75, fbm(x * 0.002 + 9, z * 0.002, 2)) * 0.35);
    sc.copy(snowW).lerp(snowB, fbm(x * 0.01 + 40, z * 0.01, 2) * 0.6 + smooth(0.95, 0.7, slope) * 0.3);
    colors.push(sc.r, sc.g, sc.b);
    rockAttr.push(rc.r, rc.g, rc.b, rockF);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.setAttribute('aRock', new THREE.Float32BufferAttribute(rockAttr, 4));
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    map: snowTex.map,
    normalMap: snowTex.normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughnessMap: snowTex.roughnessMap,
    roughness: 1,
    metalness: 0,
  });
  // exposed rock: triplanar granite (fine + macro scale) so cliffs aren't stretched, breaking up the snow edge
  mat.onBeforeCompile = (s) => {
    s.uniforms.tRock = { value: rockTex.map };
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRock;\nvarying vec4 vRock;\nvarying vec3 vWPos;\nvarying vec3 vWNormal;')
      .replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\nvRock = aRock;\nvWPos = (modelMatrix * vec4(position, 1.0)).xyz;\nvWNormal = normalize(mat3(modelMatrix) * normal);',
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform sampler2D tRock;
varying vec4 vRock;
varying vec3 vWPos;
varying vec3 vWNormal;
vec3 triplanar(vec3 p, vec3 w) {
  return texture2D(tRock, p.zy).rgb * w.x + texture2D(tRock, p.xz).rgb * w.y + texture2D(tRock, p.xy).rgb * w.z;
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 tw = pow(abs(normalize(vWNormal)), vec3(4.0));
tw /= dot(tw, vec3(1.0));
// the granite map averages ~0.11 linear; x9 turns it into a multiplier around 1
vec3 rockFine = triplanar(vWPos / 9.0, tw) * 9.0;
float rockMacro = triplanar(vWPos / 140.0, tw).g * 9.0;
float rockAmt = smoothstep(0.25, 0.75, vRock.a + (rockMacro - 1.0) * 0.4 + (rockFine.g - 1.0) * 0.45);
diffuseColor.rgb = mix(diffuseColor.rgb, vRock.rgb * rockFine * (0.45 + 0.55 * rockMacro), rockAmt);`,
      )
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.88, rockAmt);')
      .replace(
        '#include <normal_fragment_maps>',
        '#include <normal_fragment_maps>\nnormal = normalize(mix(normal, nonPerturbedNormal, rockAmt * 0.85));',
      );
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
const terrain = buildTerrain();
scene.add(terrain);

// ---------- spruces: ragged whorls of drooping branches carrying snow on top ----------
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function colored(geo, color) {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const c = [];
  for (let i = 0; i < geo.attributes.position.count; i++) c.push(color.r, color.g, color.b);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return geo;
}
function spruceGeometry(seed, detail) {
  const lo = detail === 'low';
  const rnd = rng(seed);
  const needle = new THREE.Color('#16291d');
  const shade = new THREE.Color('#0a140e');
  const tip = new THREE.Color('#25402c');
  const snow = new THREE.Color('#e9eef5');
  const c = new THREE.Color();
  const pos = [];
  const col = [];
  const idx = [];
  const vert = (x, y, z, color) => {
    pos.push(x, y, z);
    col.push(color.r, color.g, color.b);
    return pos.length / 3 - 1;
  };
  const tiers = lo ? 6 + Math.floor(rnd() * 2) : 10 + Math.floor(rnd() * 4);
  const N = (lo ? 5 + Math.floor(rnd() * 2) : 7 + Math.floor(rnd() * 3)) * 2;
  const slim = 0.85 + rnd() * 0.3;
  for (let k = 0; k < tiers; k++) {
    const t = k / (tiers - 1);
    const y = 0.1 + t * 0.8 + (rnd() - 0.5) * 0.02;
    const R = (0.34 * Math.pow(1 - t, 0.9) + 0.03) * slim * (0.88 + rnd() * 0.24);
    const droop = R * (0.4 + rnd() * 0.3);
    const snowK = 0.3 + rnd() * 0.45;
    const rot = rnd() * Math.PI * 2;
    const top = vert(0, y + R * 0.2, 0, shade);
    const bottom = vert(0, y - R * 0.25, 0, shade);
    const mid = [];
    const rim = [];
    // a star: branch tips alternate with notches, tips sag under their own weight
    for (let j = 0; j < N; j++) {
      const isTip = j % 2 === 0;
      const f = isTip ? 1 - rnd() * 0.2 : 0.45 + rnd() * 0.15;
      const a = rot + (j / N) * Math.PI * 2 + (rnd() - 0.5) * 0.2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      c.copy(needle).lerp(snow, snowK * (0.55 + rnd() * 0.45));
      mid.push(vert(ca * f * R * 0.5, y + R * 0.08 - droop * 0.15 * f, sa * f * R * 0.5, c));
      c.copy(isTip ? tip : needle).lerp(snow, snowK * (isTip ? 0.15 : 0.4) * rnd());
      rim.push(vert(ca * f * R, y - droop * f * f, sa * f * R, c));
    }
    for (let j = 0; j < N; j++) {
      const j1 = (j + 1) % N;
      idx.push(top, mid[j1], mid[j], mid[j], rim[j1], rim[j], mid[j], mid[j1], rim[j1], bottom, rim[j], rim[j1]);
    }
  }
  const crown = new THREE.BufferGeometry();
  crown.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  crown.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  crown.setIndex(idx);
  const trunk = colored(new THREE.CylinderGeometry(0.018, 0.03, 0.9, 6, 1, true).translate(0, 0.45, 0), new THREE.Color('#2a211c'));
  const leader = colored(new THREE.ConeGeometry(0.028, 0.14, 6).translate(0, 0.96, 0), tip);
  const geo = mergeGeometries([crown, trunk, leader]);
  geo.computeVertexNormals();
  return geo;
}

const TREE_SEEDS = [11, 23, 37];
const treeGeos = {};
function buildTrees() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const COUNT = 1400;
  const meshes = TREE_SEEDS.map((seed) => {
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), mat, COUNT);
    mesh.count = 0;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
  });
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const tint = new THREE.Color();
  let placed = 0;
  let guard = 0;
  while (placed < COUNT && guard++ < 30000) {
    const a = Math.random() * Math.PI * 2;
    const r = LAKE_R + 10 + Math.pow(Math.random(), 1.4) * 360;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    // clumps: forest where the noise says so
    if (fbm(x * 0.012, z * 0.012, 3) < 0.42 + Math.random() * 0.1) continue;
    const y = heightAt(x, z);
    if (y > treeLine(x, z)) continue;
    const hgt = 4 + Math.pow(Math.random(), 0.8) * 15;
    p.set(x, y - 0.4, z);
    q.setFromEuler(e.set((Math.random() - 0.5) * 0.06, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.06));
    s.set(hgt * (0.85 + Math.random() * 0.3), hgt, hgt * (0.85 + Math.random() * 0.3));
    const mesh = meshes[Math.floor(Math.random() * meshes.length)];
    mesh.setMatrixAt(mesh.count, m.compose(p, q, s));
    mesh.setColorAt(mesh.count, tint.setRGB(0.92 + Math.random() * 0.1, 0.9 + Math.random() * 0.16, 0.9 + Math.random() * 0.1));
    mesh.count++;
    placed++;
    contactBlobs.push({ x, z, r: hgt * 0.42, k: 0.55 });
  }
  return meshes;
}
const treeMeshes = buildTrees();
scene.add(...treeMeshes);
function setTreeDetail(detail) {
  treeGeos[detail] ??= TREE_SEEDS.map((seed) => spruceGeometry(seed, detail));
  treeMeshes.forEach((mesh, i) => {
    if (mesh.geometry === treeGeos[detail][i]) return;
    mesh.geometry = treeGeos[detail][i];
    mesh.computeBoundingSphere();
  });
}

// ---------- distant forest: cheap trees cloaking the lower mountain slopes up to the tree line ----------
function buildFarForest() {
  const green = new THREE.Color('#1c2d25');
  const snowy = new THREE.Color('#a9b8c0');
  const parts = [];
  for (const [rad, hgt, y] of [
    [0.34, 0.5, 0.32],
    [0.25, 0.42, 0.56],
    [0.14, 0.34, 0.8],
  ]) {
    const cone = new THREE.ConeGeometry(rad, hgt, 6, 1, true).translate(0, y, 0);
    cone.deleteAttribute('uv');
    const pos = cone.attributes.position;
    const col = [];
    for (let i = 0; i < pos.count; i++) {
      const cc = pos.getY(i) < y ? green.clone().lerp(snowy, 0.55) : green;
      col.push(cc.r, cc.g, cc.b);
    }
    cone.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    parts.push(cone);
  }
  const geo = mergeGeometries(parts);
  geo.computeVertexNormals();
  const COUNT = 6000;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  let guard = 0;
  while (placed < COUNT && guard++ < 60000) {
    const a = Math.random() * Math.PI * 2;
    const r = 440 + Math.pow(Math.random(), 1.3) * 1100;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (fbm(x * 0.004 + 21, z * 0.004 - 8, 3) < 0.45) continue;
    const y = heightAt(x, z);
    if (y > treeLine(x, z)) continue;
    // no trees on cliffs
    const gx = heightAt(x + 6, z) - heightAt(x - 6, z);
    const gz = heightAt(x, z + 6) - heightAt(x, z - 6);
    if (Math.hypot(gx, gz) / 12 > 0.85) continue;
    const hgt = 11 + Math.random() * 12;
    p.set(x, y - 0.6, z);
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, Math.random() * Math.PI * 2);
    s.set(hgt * (0.8 + Math.random() * 0.3), hgt, hgt * (0.8 + Math.random() * 0.3));
    mesh.setMatrixAt(placed++, m.compose(p, q, s));
  }
  mesh.count = placed;
  return mesh;
}
const farForest = buildFarForest();
const farForestFull = farForest.count;
scene.add(farForest);

// ---------- rocks: granite boulders along the shore, glazed with a clear skin of ice ----------
function n3(x, y, z) {
  return (vnoise(x + z * 0.7, y) + vnoise(y + 31.4, z - x * 0.3) + vnoise(z + 17.2, x + 5.1)) / 3;
}
function rockGeometry() {
  let g = new THREE.IcosahedronGeometry(1, 4);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.attributes.position;
  const v = new THREE.Vector3();
  // a few planar cuts give the lump fractured faces
  const cuts = Array.from({ length: 7 }, () => [new THREE.Vector3().randomDirection(), 0.55 + Math.random() * 0.3]);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    v.multiplyScalar(1 + (n3(v.x * 1.8, v.y * 1.8, v.z * 1.8) - 0.5) * 0.5 + (n3(v.x * 6, v.y * 6, v.z * 6) - 0.5) * 0.08);
    for (const [n, c] of cuts) {
      const d = v.dot(n);
      if (d > c) v.addScaledVector(n, (c - d) * 0.85);
    }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  // UVs projected along the (1,1,1) diagonal so no face is stretched too far
  const nrm = g.attributes.normal;
  const uv = [];
  const snow = [];
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    uv.push((x - z) * 0.35, (x + z - 2 * y) * 0.2);
    snow.push(smooth(0.5, 0.85, nrm.getY(i) + (n3(x * 3, y * 3, z * 3) - 0.5) * 0.5));
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSnow', new THREE.Float32BufferAttribute(snow, 1));
  return g;
}
function buildRocks() {
  const mat = new THREE.MeshPhysicalMaterial({
    map: rockTex.map,
    normalMap: rockTex.normalMap,
    normalScale: new THREE.Vector2(1.2, 1.2),
    roughnessMap: rockTex.roughnessMap,
    roughness: 1,
    metalness: 0,
    clearcoat: 1,
    clearcoatRoughness: 0.07,
  });
  // snow settles on the upward faces: whiter, rougher and with less glaze
  mat.onBeforeCompile = (s) => {
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSnow;\nvarying float vSnow;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = aSnow;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vSnow;')
      .replace('#include <map_fragment>', '#include <map_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.88, 0.91, 0.96), vSnow);')
      .replace(
        '#include <lights_physical_fragment>',
        '#include <lights_physical_fragment>\nmaterial.roughness = mix(material.roughness, 0.85, vSnow);\nmaterial.clearcoat *= 1.0 - 0.65 * vSnow;',
      );
  };
  const COUNT = 90;
  const mesh = new THREE.InstancedMesh(rockGeometry(), mat, COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  let guard = 0;
  while (placed < COUNT && guard++ < 8000) {
    const a = Math.random() * Math.PI * 2;
    const r = LAKE_R - 5 + Math.pow(Math.random(), 1.6) * 60;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (fbm(x * 0.03 + 50, z * 0.03, 3) < 0.5) continue;
    const size = 0.35 + Math.pow(Math.random(), 2.5) * 2.6;
    p.set(x, Math.max(heightAt(x, z), 0) - size * 0.25, z);
    q.setFromEuler(e.set((Math.random() - 0.5) * 0.4, Math.random() * Math.PI * 2, (Math.random() - 0.5) * 0.4));
    s.set(size * (0.9 + Math.random() * 0.5), size * (0.55 + Math.random() * 0.35), size * (0.9 + Math.random() * 0.5));
    mesh.setMatrixAt(placed++, m.compose(p, q, s));
    contactBlobs.push({ x, z, r: size * 1.5, k: 0.6 });
  }
  mesh.count = placed;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
scene.add(buildRocks());
terrain.material.aoMap = createContactAO(contactBlobs, AO_EXTENT);

// ---------- lights: physical units (the default since r155), soft PCF shadows that follow the skater ----------
const sunLight = new THREE.DirectionalLight(0xffffff, 1);
const SHADOW_R = 110;
const shadow = sunLight.shadow;
shadow.mapSize.setScalar(Math.min(4096, renderer.capabilities.maxTextureSize));
Object.assign(shadow.camera, { left: -SHADOW_R, right: SHADOW_R, top: SHADOW_R, bottom: -SHADOW_R, near: 1, far: 2600 });
shadow.camera.updateProjectionMatrix();
shadow.radius = 4;
shadow.bias = -0.0003;
shadow.normalBias = 0.06;
sunLight.castShadow = true;
scene.add(sunLight, sunLight.target);
const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
scene.add(hemi);
// image-based lighting carries most of the ambient now; the hemisphere light keeps the presets' tint
const HEMI_SHARE = 0.35;
const ENV_SHARE = 0.55;

const lightDir = new THREE.Vector3(0, 1, 0);
const shadowBasis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
const shadowRot = new THREE.Matrix4();
const shadowCenter = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();
function updateSunShadow() {
  // centre the shadow box ahead of the skater, snapped to whole texels so edges don't shimmer
  const [bx, by, bz] = shadowBasis;
  shadowRot.lookAt(lightDir, ORIGIN, UP).extractBasis(bx, by, bz);
  const texel = (2 * SHADOW_R) / shadow.mapSize.x;
  shadowCenter.set(player.x + Math.sin(player.yaw) * SHADOW_R * 0.5, 0, player.z - Math.cos(player.yaw) * SHADOW_R * 0.5);
  const u = Math.round(shadowCenter.dot(bx) / texel) * texel;
  const v = Math.round(shadowCenter.dot(by) / texel) * texel;
  const w = shadowCenter.dot(bz);
  shadowCenter.copy(bx).multiplyScalar(u).addScaledVector(by, v).addScaledVector(bz, w);
  sunLight.target.position.copy(shadowCenter);
  sunLight.position.copy(shadowCenter).addScaledVector(lightDir, 1200);
  sunLight.target.updateMatrixWorld();
}

// ---------- sky ----------
const skyMat = new THREE.ShaderMaterial({
  vertexShader: skyVertex,
  fragmentShader: skyFragment,
  side: THREE.BackSide,
  depthWrite: false,
  fog: false,
  defines: { AU_STEPS: 32 },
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

// ---------- IBL: the live procedural sky is captured as an HDR cube map and prefiltered by PMREMGenerator ----------
const pmrem = new THREE.PMREMGenerator(renderer);
const envScene = new THREE.Scene();
const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMat);
envSky.renderOrder = -1;
const envGround = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ fog: false }));
envGround.rotation.x = -Math.PI / 2;
envGround.position.y = -4;
envScene.add(envSky, envGround);
let envRT = null;
let envAge = Infinity;
let envDirty = false;
function refreshEnvironment() {
  envGround.material.color.copy(current.hemiGround);
  const next = pmrem.fromScene(envScene, 0, 0.1, 100, { size: 256 });
  scene.environment = next.texture;
  envRT?.dispose();
  envRT = next;
  envAge = 0;
}

// ---------- skate marks: drawn on the GPU into a texture laid over the lake ----------
const MARK_RES = 2048;
// mipmapped and anisotropic: the marks are mostly seen at grazing angles across the ice
const marksRT = new THREE.WebGLRenderTarget(MARK_RES, MARK_RES, {
  depthBuffer: false,
  generateMipmaps: true,
  minFilter: THREE.LinearMipmapLinearFilter,
  anisotropy: maxAniso,
});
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
const ice = new Reflector(new THREE.CircleGeometry(LAKE_R, 128), {
  textureWidth: window.innerWidth * dpr * 0.5,
  textureHeight: window.innerHeight * dpr * 0.5,
  clipBias: 0.003,
  shader: iceShader,
});
ice.rotation.x = -Math.PI / 2;
ice.material.lights = true;
ice.receiveShadow = true;
const iu = ice.material.uniforms;
iu.uMarks.value = marksRT.texture;
iu.uLakeR.value = LAKE_R;
iu.uDeep.value = new THREE.Color();
iu.uFrost.value = new THREE.Color();
iu.uSunDir.value = lightDir;
iu.uSunColor.value = new THREE.Color();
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
  lightDir.copy(s.sunDir).setY(Math.max(s.sunDir.y, 0.12)).normalize();
  // no shadows from a sun below the horizon; overcast skies soften them
  const shadowK = smooth(-0.04, 0.06, s.sunDir.y) * (1 - 0.7 * s.clouds * s.clouds);
  shadow.intensity = shadowK;
  hemi.color.copy(s.hemiSky);
  hemi.groundColor.copy(s.hemiGround);
  hemi.intensity = s.hemiI * HEMI_SHARE;
  scene.environmentIntensity = s.hemiI * ENV_SHARE;

  scene.fog.color.copy(s.horizon);
  scene.fog.density = s.fogD;
  renderer.toneMappingExposure = s.exposure;

  iu.uDeep.value.copy(s.ice);
  iu.uFrost.value.copy(s.frost);
  iu.uSunColor.value.copy(s.light).multiplyScalar(s.lightI * shadowK);
  snowMat.uniforms.uColor.value.copy(s.frost).lerp(new THREE.Color(1, 1, 1), 0.4);
  snowMat.uniforms.uAmount.value = s.snow;
  snowMat.uniforms.uWind.value = s.wind;

  // god rays: strongest for a low, clear sun; faint for the moon
  const rays = s.disc * smooth(-0.02, 0.03, s.sunDir.y) * (1 - 0.5 * s.clouds) * (1 - 0.7 * s.moon);
  post.setSun(s.sunDir, rays * 1.4);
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
const gfxBtn = document.getElementById('gfx-toggle');
const gfxList = document.getElementById('gfx-list');
const menus = [
  [musicBtn, musicList],
  [gfxBtn, gfxList],
];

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
function setMenu(list, open) {
  for (const [btn, l] of menus) {
    const o = open && l === list;
    btn.setAttribute('aria-expanded', String(o));
    l.hidden = !o;
  }
}

soundBtn.addEventListener('click', () => sound.toggle());
for (const [btn, list] of menus) btn.addEventListener('click', () => setMenu(list, list.hidden));
for (const b of trackButtons) b.addEventListener('click', () => setTrack(b.dataset.track));
document.addEventListener('keydown', (e) => {
  const open = menus.find(([, list]) => !list.hidden);
  if (e.key === 'Escape' && open) {
    setMenu(null, false);
    open[0].focus();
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
  if (!audioUI.contains(e.target)) {
    setMenu(null, false);
    sound.wake();
  }
};
for (const type of ['pointerdown', 'keydown', 'touchend']) window.addEventListener(type, firstGesture, true);
syncSoundUI();

// ---------- graphics: quality tier and frame-rate cap, remembered between visits ----------
const QUALITY_KEY = 'glass-lake-quality';
const FPS_KEY = 'glass-lake-fps';
const gfxName = document.getElementById('gfx-name');
const qualityButtons = [...gfxList.querySelectorAll('[data-quality]')];
const fpsButtons = [...gfxList.querySelectorAll('[data-fps]')];
const detectedTier = detectTier(renderer);
const load = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};
let qualityMode = load(QUALITY_KEY) ?? 'auto';
if (qualityMode !== 'auto' && !TIERS[qualityMode]) qualityMode = 'auto';
let fpsCap = Number(load(FPS_KEY)) || (detectedTier === 'low' ? 30 : 60);
let activeTier = 'high';
let tier = TIERS.high;
// Auto lowers this first, then the tier, when frames run long
let renderScale = 1;
let warmup = 0;

const setDefine = (mat, key, value) => {
  if (mat.defines[key] === value) return;
  mat.defines[key] = value;
  mat.needsUpdate = true;
};
function applyQuality(name) {
  activeTier = name;
  tier = TIERS[name];
  post.configure(tier);

  const castShadows = tier.shadows > 0;
  renderer.shadowMap.enabled = castShadows;
  sunLight.castShadow = castShadows;
  const mapSize = Math.min(tier.shadows, renderer.capabilities.maxTextureSize);
  if (castShadows && shadow.mapSize.x !== mapSize) {
    shadow.mapSize.setScalar(mapSize);
    shadow.map?.dispose();
    shadow.map = null;
  }
  shadow.radius = tier.shadowRadius;

  const reflectRT = ice.getRenderTarget();
  if (reflectRT.samples !== tier.reflectMsaa) {
    reflectRT.samples = tier.reflectMsaa;
    reflectRT.dispose();
  }
  setDefine(skyMat, 'AU_STEPS', tier.auroraSteps);
  snowGeo.setDrawRange(0, tier.snow);
  farForest.count = Math.round(farForestFull * tier.farForest);
  setTreeDetail(tier.treeDetail);
  // shaders recompile and buffers reallocate: don't judge frame times for a moment
  warmup = 3;
  resize();
}
function syncGfxUI() {
  const fpsLabel = `${fpsCap} fps`;
  gfxName.textContent = qualityMode === 'auto' ? `Auto · ${tier.label} · ${fpsLabel}` : `${tier.label} · ${fpsLabel}`;
  for (const b of qualityButtons) b.setAttribute('aria-pressed', String(b.dataset.quality === qualityMode));
  for (const b of fpsButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.fps) === fpsCap));
}
function setQuality(mode) {
  qualityMode = mode;
  save(QUALITY_KEY, mode);
  renderScale = 1;
  applyQuality(mode === 'auto' ? detectedTier : mode);
  syncGfxUI();
}
function setFps(fps) {
  fpsCap = fps;
  save(FPS_KEY, String(fps));
  warmup = 2;
  syncGfxUI();
}
for (const b of qualityButtons) b.addEventListener('click', () => setQuality(b.dataset.quality));
for (const b of fpsButtons) b.addEventListener('click', () => setFps(Number(b.dataset.fps)));

// Auto: if frames keep missing the cap, drop render resolution, then the tier
const perf = { sum: 0, n: 0 };
function governor(frameMs, dt) {
  if (warmup > 0) {
    warmup -= dt;
    perf.sum = perf.n = 0;
    return;
  }
  // a long gap is a hidden tab or a hitch, not the steady frame rate
  if (qualityMode !== 'auto' || frameMs > 250) return;
  perf.sum += frameMs;
  perf.n++;
  if (perf.n < 90) return;
  const avg = perf.sum / perf.n;
  perf.sum = perf.n = 0;
  if (avg < (1000 / fpsCap) * 1.2) return;
  const lower = TIER_ORDER[TIER_ORDER.indexOf(activeTier) - 1];
  if (renderScale > 0.75) {
    renderScale -= 0.15;
    warmup = 1;
    resize();
  } else if (lower) {
    renderScale = 1;
    applyQuality(lower);
  } else return;
  syncGfxUI();
}

// ---------- loop ----------
function snowScale() {
  snowMat.uniforms.uScale.value = (window.innerHeight * dpr) / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)));
}
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  dpr = Math.max(0.5, Math.min(window.devicePixelRatio, tier.maxDpr) * renderScale);
  renderer.setPixelRatio(dpr);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h);
  ice.getRenderTarget().setSize(Math.round(w * dpr * tier.reflect), Math.round(h * dpr * tier.reflect));
  snowScale();
}
window.addEventListener('resize', resize);
applyQuality(qualityMode === 'auto' ? detectedTier : qualityMode);
syncGfxUI();

const timer = new THREE.Timer();
timer.connect(document);
let lastFrame = -Infinity;
let prevRender = -Infinity;

renderer.setAnimationLoop((now) => {
  // frame cap: skip display refreshes until the next frame is due (2 ms of slack absorbs vsync jitter)
  const interval = 1000 / fpsCap;
  const since = now - lastFrame;
  if (since < interval - 2) return;
  lastFrame = since > interval * 2 ? now : lastFrame + interval;

  timer.update(now);
  const dt = Math.min(timer.getDelta(), 1 / 20);
  const t = timer.getElapsed();
  governor(now - prevRender, dt);
  prevRender = now;

  if (blendT < 1) {
    blendT = Math.min(blendT + dt / (reduceMotion ? 0.8 : 3.5), 1);
    const k = blendT * blendT * (3 - 2 * blendT);
    blendStates(from, to, k);
    applyState(current);
  }

  const phase = updatePlayer(dt);
  updateCamera(phase, t, dt);
  updateSunShadow();
  flushMarks();

  skyMat.uniforms.uTime.value = t;
  snowMat.uniforms.uTime.value = t;
  snowMat.uniforms.uCam.value.copy(camera.position);
  snowScale();

  // re-capture the sky for lighting: often while scenes blend, otherwise now and then for drifting clouds and aurora
  envAge += dt;
  const blending = blendT < 1;
  if (envAge > (blending ? tier.envBlendEvery : tier.envEvery) || (!blending && envDirty)) {
    envDirty = blending;
    refreshEnvironment();
  }

  post.render(dt);
});
