import * as THREE from 'three';
import { smooth } from '../core/utils.js';

const SHADOW_R = 110;
// image-based lighting carries most of the ambient; the hemisphere light keeps the presets' tint
const HEMI_SHARE = 0.35;
const ENV_SHARE = 0.55;
const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();

// Sun (or moon), sky fill and the skater's headlamp. Physical light units, the default since r155.
export function createLights({ renderer, scene, camera }) {
  const sun = new THREE.DirectionalLight(0xffffff, 1);
  const shadow = sun.shadow;
  shadow.mapSize.setScalar(Math.min(4096, renderer.capabilities.maxTextureSize));
  Object.assign(shadow.camera, { left: -SHADOW_R, right: SHADOW_R, top: SHADOW_R, bottom: -SHADOW_R, near: 1, far: 2600 });
  shadow.camera.updateProjectionMatrix();
  shadow.radius = 4;
  shadow.bias = -0.0003;
  shadow.normalBias = 0.06;
  sun.castShadow = true;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0xffffff, 0xffffff, 1);
  scene.add(hemi);

  // a skater's headlamp (candela, inverse-square falloff), lit in Run mode when the light is low
  const headlamp = new THREE.SpotLight(0xfff1dc, 0, 90, 0.55, 0.65, 2);
  headlamp.position.set(0, 0.1, 0);
  headlamp.target.position.set(0, -1.4, -12);
  camera.add(headlamp, headlamp.target);
  scene.add(camera);

  // where the light comes from; shared with the ice shader for its glints
  const lightDir = new THREE.Vector3(0, 1, 0);
  const basis = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const rot = new THREE.Matrix4();
  const center = new THREE.Vector3();
  let shadowStrength = 0;

  return {
    lightDir,
    get shadowStrength() {
      return shadowStrength;
    },
    applyState(s) {
      sun.color.copy(s.light);
      sun.intensity = s.lightI;
      lightDir.copy(s.sunDir).setY(Math.max(s.sunDir.y, 0.12)).normalize();
      // no shadows from a sun below the horizon; overcast skies soften them
      shadowStrength = smooth(-0.04, 0.06, s.sunDir.y) * (1 - 0.7 * s.clouds * s.clouds);
      shadow.intensity = shadowStrength;
      hemi.color.copy(s.hemiSky);
      hemi.groundColor.copy(s.hemiGround);
      hemi.intensity = s.hemiI * HEMI_SHARE;
      scene.environmentIntensity = s.hemiI * ENV_SHARE;
    },
    // centre the shadow box ahead of the skater, snapped to whole texels so edges don't shimmer
    follow(x, z, yaw) {
      const [bx, by, bz] = basis;
      rot.lookAt(lightDir, ORIGIN, UP).extractBasis(bx, by, bz);
      const texel = (2 * SHADOW_R) / shadow.mapSize.x;
      center.set(x + Math.sin(yaw) * SHADOW_R * 0.5, 0, z - Math.cos(yaw) * SHADOW_R * 0.5);
      const u = Math.round(center.dot(bx) / texel) * texel;
      const v = Math.round(center.dot(by) / texel) * texel;
      const w = center.dot(bz);
      center.copy(bx).multiplyScalar(u).addScaledVector(by, v).addScaledVector(bz, w);
      sun.target.position.copy(center);
      sun.position.copy(center).addScaledVector(lightDir, 1200);
      sun.target.updateMatrixWorld();
    },
    // size 0 turns shadows off; a new size reallocates the shadow map
    setShadows(size, radius) {
      const on = size > 0;
      renderer.shadowMap.enabled = on;
      sun.castShadow = on;
      const mapSize = Math.min(size, renderer.capabilities.maxTextureSize);
      if (on && shadow.mapSize.x !== mapSize) {
        shadow.mapSize.setScalar(mapSize);
        shadow.map?.dispose();
        shadow.map = null;
      }
      shadow.radius = radius;
    },
    setHeadlamp(on, daylight) {
      headlamp.intensity = on ? 140 * smooth(1.3, 0.3, daylight) : 0;
    },
  };
}
