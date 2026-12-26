import * as THREE from 'three';
import { LAKE_R } from '../core/config.js';

const MARK_RES = 2048;
const MAX_QUADS = 8;

// Skate marks: blade strokes drawn on the GPU into a texture laid over the lake.
// Strokes are queued with add() and drawn in one batch by flush() each frame.
export function createSkateMarks(renderer, anisotropy) {
  // mipmapped and anisotropic: the marks are mostly seen at grazing angles across the ice
  const target = new THREE.WebGLRenderTarget(MARK_RES, MARK_RES, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    anisotropy,
  });
  const cam = new THREE.OrthographicCamera(-LAKE_R, LAKE_R, LAKE_R, -LAKE_R, -1, 1);
  const markScene = new THREE.Scene();
  const markPos = new Float32Array(MAX_QUADS * 6 * 3);
  const markVal = new Float32Array(MAX_QUADS * 6);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(markPos, 3));
  geo.setAttribute('aVal', new THREE.BufferAttribute(markVal, 1));
  const mesh = new THREE.Mesh(
    geo,
    new THREE.ShaderMaterial({
      vertexShader: 'attribute float aVal; varying float vVal; void main(){ vVal = aVal; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: 'varying float vVal; void main(){ gl_FragColor = vec4(vec3(vVal), 1.0); }',
      blending: THREE.CustomBlending,
      blendEquation: THREE.MaxEquation,
      depthTest: false,
      depthWrite: false,
    }),
  );
  mesh.frustumCulled = false;
  markScene.add(mesh);
  let quads = 0;

  function clear() {
    quads = 0;
    renderer.setRenderTarget(target);
    renderer.clear();
    renderer.setRenderTarget(null);
  }
  renderer.setClearColor(0x000000, 1);
  clear();

  return {
    texture: target.texture,
    clear,
    // one stroke from a to b (lake XZ), `value` is how deep it cuts (0..1)
    add(ax, az, bx, bz, width, value) {
      if (quads >= MAX_QUADS) return;
      const dx = bx - ax;
      const dz = bz - az;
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
      const o = quads * 6;
      for (let i = 0; i < 6; i++) {
        markPos[(o + i) * 3] = quad[i * 2];
        markPos[(o + i) * 3 + 1] = quad[i * 2 + 1];
        markPos[(o + i) * 3 + 2] = 0;
        markVal[o + i] = value;
      }
      quads++;
    },
    flush() {
      if (!quads) return;
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aVal.needsUpdate = true;
      geo.setDrawRange(0, quads * 6);
      renderer.setRenderTarget(target);
      renderer.autoClear = false;
      renderer.render(markScene, cam);
      renderer.autoClear = true;
      renderer.setRenderTarget(null);
      quads = 0;
    },
  };
}
