import * as THREE from 'three';
import { MAX_SPEED } from './skater.js';

const PITCH_MIN = -0.35;
const PITCH_MAX = 1.5;

// First-person camera: eye height, stride bob, lean into turns, speed-widened view and look up/down.
export function createCameraRig(camera, { reduceMotion }) {
  // look up and down: drag vertically, scroll, or hold R / F
  const look = { pitch: 0, target: 0 };
  const tiltBy = (v) => {
    look.target = THREE.MathUtils.clamp(look.target + v, PITCH_MIN, PITCH_MAX);
  };

  return {
    look,
    tiltBy,
    // tilt: -1..1 from held keys
    update(player, phase, t, dt, tilt) {
      tiltBy(tilt * dt * 1.1);
      look.pitch += (look.target - look.pitch) * Math.min(dt * 8, 1);
      const motion = reduceMotion ? 0.25 : 1;
      const bobTarget = player.strideOn ? Math.sin(phase * Math.PI * 2) * 0.035 : 0;
      player.bob += (bobTarget - player.bob) * 0.2;
      camera.position.set(player.x, 1.62 + player.lift + player.bob * motion + Math.sin(t * 0.7) * 0.004, player.z);
      if (player.shake > 0) {
        const k = player.shake * player.shake * 0.25 * motion;
        camera.position.x += (Math.random() - 0.5) * k;
        camera.position.y += (Math.random() - 0.5) * k;
      }
      camera.rotation.y = -player.yaw;
      camera.rotation.x = -0.05 + look.pitch;
      camera.rotation.z = -player.yawRate * 0.07 * Math.min(player.speed / 5, 1) * motion;
      const fov = 62 + Math.min(player.speed / MAX_SPEED, 1.8) * 8 * motion;
      if (Math.abs(camera.fov - fov) > 0.01) {
        camera.fov = fov;
        camera.updateProjectionMatrix();
      }
    },
  };
}
