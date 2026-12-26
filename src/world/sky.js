import * as THREE from 'three';
import { setDefine, smooth } from '../core/utils.js';
import { skyVertex, skyFragment } from './shaders/sky.glsl.js';

// One shader draws the gradient, sun or moon, stars, clouds and the ray-marched aurora.
export function createSky({ scene }) {
  const material = new THREE.ShaderMaterial({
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
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(6000, 64, 32), material);
  mesh.renderOrder = -1;
  mesh.frustumCulled = false;
  scene.add(mesh);

  const u = material.uniforms;
  return {
    material,
    applyState(s) {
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
    },
    setTime(t) {
      u.uTime.value = t;
    },
    setAuroraSteps(steps) {
      setDefine(material, 'AU_STEPS', steps);
    },
  };
}

// god rays: strongest for a low, clear sun; faint for the moon
export function godRayStrength(s) {
  return s.disc * smooth(-0.02, 0.03, s.sunDir.y) * (1 - 0.5 * s.clouds) * (1 - 0.7 * s.moon) * 1.4;
}
