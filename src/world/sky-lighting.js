import * as THREE from 'three';

// Image-based lighting: the live procedural sky (plus a ground disc) is captured as an HDR cube map
// and prefiltered by PMREMGenerator into scene.environment.
export function createSkyLighting({ renderer, scene, skyMaterial }) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const envSky = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 24), skyMaterial);
  envSky.renderOrder = -1;
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(60, 48), new THREE.MeshBasicMaterial({ fog: false }));
  envGround.rotation.x = -Math.PI / 2;
  envGround.position.y = -4;
  envScene.add(envSky, envGround);

  let target = null;
  let age = Infinity;
  let dirty = false;

  function capture(groundColor) {
    envGround.material.color.copy(groundColor);
    const next = pmrem.fromScene(envScene, 0, 0.1, 100, { size: 256 });
    scene.environment = next.texture;
    target?.dispose();
    target = next;
    age = 0;
  }

  return {
    // re-capture often while scenes blend (and once more when they finish), otherwise now and then
    // for drifting clouds and aurora
    update(dt, { blending, every, blendEvery, groundColor }) {
      age += dt;
      if (age > (blending ? blendEvery : every) || (!blending && dirty)) {
        dirty = blending;
        capture(groundColor);
      }
    },
  };
}
