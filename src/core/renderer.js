import * as THREE from 'three';

export function createRenderer(canvas) {
  // antialiasing happens with MSAA on the HDR scene target (see graphics/post.js), not on the canvas
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  // the graphics tier sets the real pixel ratio once everything exists
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;

  const scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0xffffff, 0.0006);
  const camera = new THREE.PerspectiveCamera(62, window.innerWidth / window.innerHeight, 0.05, 9000);
  camera.rotation.order = 'YXZ';

  return { renderer, scene, camera, maxAnisotropy: renderer.capabilities.getMaxAnisotropy() };
}
