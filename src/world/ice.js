import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { LAKE_R } from '../core/config.js';
import { iceShader } from './shaders/ice.glsl.js';

// The ice: a true mirror (Reflector), roughened by frost, cracks and your skate marks.
// The material receives the sun's shadow map on its frost, not on the reflection.
export function createIce({ scene, marks, lightDir, pixelRatio }) {
  const mesh = new Reflector(new THREE.CircleGeometry(LAKE_R, 128), {
    textureWidth: window.innerWidth * pixelRatio * 0.5,
    textureHeight: window.innerHeight * pixelRatio * 0.5,
    clipBias: 0.003,
    shader: iceShader,
  });
  mesh.rotation.x = -Math.PI / 2;
  mesh.material.lights = true;
  mesh.receiveShadow = true;
  const u = mesh.material.uniforms;
  u.uMarks.value = marks.texture;
  u.uLakeR.value = LAKE_R;
  u.uDeep.value = new THREE.Color();
  u.uFrost.value = new THREE.Color();
  u.uSunDir.value = lightDir;
  u.uSunColor.value = new THREE.Color();
  scene.add(mesh);

  const reflection = mesh.getRenderTarget();
  return {
    applyState(s, shadowStrength) {
      u.uDeep.value.copy(s.ice);
      u.uFrost.value.copy(s.frost);
      u.uSunColor.value.copy(s.light).multiplyScalar(s.lightI * shadowStrength);
    },
    setReflectionSize(width, height) {
      reflection.setSize(width, height);
    },
    setReflectionMsaa(samples) {
      if (reflection.samples === samples) return;
      reflection.samples = samples;
      reflection.dispose();
    },
  };
}
