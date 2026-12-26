import * as THREE from 'three';
import { LAKE_R, AO_EXTENT } from '../core/config.js';
import { smooth } from '../core/utils.js';
import { fbm } from './noise.js';
import { heightAt } from './heightfield.js';

const RINGS = 240;
const SEG = 640;

// A polar grid, dense at the shore and coarse at the peaks. Snow and rock are decided per vertex
// (slope, curvature, height) and refined per pixel with a triplanar granite texture.
export function createTerrain({ scene, snowTex, rockTex }) {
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
  scene.add(mesh);
  return mesh;
}
