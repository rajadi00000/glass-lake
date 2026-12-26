import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAKE_R } from '../core/config.js';
import { fbm, rng } from './noise.js';
import { heightAt, treeLine } from './heightfield.js';

const TREE_SEEDS = [11, 23, 37];
const NEAR_COUNT = 1400;
const FAR_COUNT = 6000;

function colored(geo, color) {
  geo.deleteAttribute('uv');
  geo.deleteAttribute('normal');
  const c = [];
  for (let i = 0; i < geo.attributes.position.count; i++) c.push(color.r, color.g, color.b);
  geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
  return geo;
}

// a spruce one unit tall: ragged whorls of drooping branches carrying snow on top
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

// Spruces around the lake, in clumps, three shape variants. Each tree adds a contact blob for grounding.
// setDetail swaps every variant's geometry (built lazily per detail level) without moving any tree.
export function createTrees({ scene, contactBlobs }) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const meshes = TREE_SEEDS.map(() => {
    const mesh = new THREE.InstancedMesh(new THREE.BufferGeometry(), mat, NEAR_COUNT);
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
  while (placed < NEAR_COUNT && guard++ < 30000) {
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
  scene.add(...meshes);

  const geos = {};
  return {
    setDetail(detail) {
      geos[detail] ??= TREE_SEEDS.map((seed) => spruceGeometry(seed, detail));
      meshes.forEach((mesh, i) => {
        if (mesh.geometry === geos[detail][i]) return;
        mesh.geometry = geos[detail][i];
        mesh.computeBoundingSphere();
      });
    },
  };
}

// Distant forest: cheap trees cloaking the lower mountain slopes up to the tree line.
// Trees are placed in random order, so showing the first N is an even thinning.
export function createFarForest({ scene }) {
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
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), FAR_COUNT);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  let placed = 0;
  let guard = 0;
  while (placed < FAR_COUNT && guard++ < 60000) {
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
  scene.add(mesh);

  return {
    setDensity(fraction) {
      mesh.count = Math.round(placed * fraction);
    },
  };
}
