import * as THREE from 'three';
import { snowVertex, snowFragment } from './shaders/snow.glsl.js';

const MAX_FLAKES = 9000;
const BOX = 60;
const WHITE = new THREE.Color(1, 1, 1);

// Falling snow: points in a box that wraps around the camera, so it never runs out.
export function createSnow({ scene }) {
  const geometry = new THREE.BufferGeometry();
  const pos = new Float32Array(MAX_FLAKES * 3);
  const seed = new Float32Array(MAX_FLAKES);
  for (let i = 0; i < MAX_FLAKES; i++) {
    pos[i * 3] = Math.random() * BOX;
    pos[i * 3 + 1] = Math.random() * BOX;
    pos[i * 3 + 2] = Math.random() * BOX;
    seed[i] = Math.random();
  }
  geometry.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geometry.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const material = new THREE.ShaderMaterial({
    vertexShader: snowVertex,
    fragmentShader: snowFragment,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCam: { value: new THREE.Vector3() },
      uBox: { value: BOX },
      uSize: { value: 0.035 },
      uScale: { value: 1 },
      uWind: { value: 0.4 },
      uColor: { value: new THREE.Color() },
      uAmount: { value: 0 },
    },
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  scene.add(points);

  const u = material.uniforms;
  return {
    applyState(s) {
      u.uColor.value.copy(s.frost).lerp(WHITE, 0.4);
      u.uAmount.value = s.snow;
      u.uWind.value = s.wind;
    },
    setCount(count) {
      geometry.setDrawRange(0, count);
    },
    update(t, cameraPosition) {
      u.uTime.value = t;
      u.uCam.value.copy(cameraPosition);
    },
    // point sizes are in pixels, so they follow the drawing-buffer height and field of view
    setViewport(heightPx, fovDeg) {
      u.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg / 2)));
    },
  };
}
