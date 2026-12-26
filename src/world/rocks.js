import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { LAKE_R } from '../core/config.js';
import { smooth } from '../core/utils.js';
import { fbm, noise3 } from './noise.js';
import { heightAt } from './heightfield.js';

const COUNT = 90;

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
    v.multiplyScalar(1 + (noise3(v.x * 1.8, v.y * 1.8, v.z * 1.8) - 0.5) * 0.5 + (noise3(v.x * 6, v.y * 6, v.z * 6) - 0.5) * 0.08);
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
    snow.push(smooth(0.5, 0.85, nrm.getY(i) + (noise3(x * 3, y * 3, z * 3) - 0.5) * 0.5));
  }
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aSnow', new THREE.Float32BufferAttribute(snow, 1));
  return g;
}

// Granite boulders along the shore, glazed with a clear skin of ice (clearcoat).
export function createRocks({ scene, rockTex, contactBlobs }) {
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
  scene.add(mesh);
  return mesh;
}
