import * as THREE from 'three';
import { LAKE_R } from '../core/config.js';

export const MAX_SPEED = 12;

// The skater: position, heading, stride rhythm and the blade marks they leave.
// Zen mode runs its own physics; Run mode takes its pose from the course.
export function createSkater({ marks, sound, speedEl }) {
  const player = {
    x: 0,
    z: 40,
    yaw: 0,
    moveYaw: 0,
    yawRate: 0,
    speed: 0,
    strideT: 0,
    strideOn: false,
    side: 1,
    bob: 0,
    // Run mode: jump height and hit shake
    lift: 0,
    shake: 0,
  };
  const blades = { l: new THREE.Vector2(), r: new THREE.Vector2(), init: false };
  let shownSpeed = -1;

  // blades: the pushing foot swings out, carving S-curves
  function carve(phase, brake) {
    const swing = Math.sin(phase * Math.PI) * 0.38;
    const rx = Math.cos(player.yaw);
    const rz = Math.sin(player.yaw);
    const offL = 0.14 + (player.side < 0 ? swing : 0);
    const offR = 0.14 + (player.side > 0 ? swing : 0);
    const lx = player.x - rx * offL;
    const lz = player.z - rz * offL;
    const bx = player.x + rx * offR;
    const bz = player.z + rz * offR;
    if (blades.init && player.speed > 0.15) {
      marks.add(blades.l.x, blades.l.y, lx, lz, 0.22, 0.8);
      marks.add(blades.r.x, blades.r.y, bx, bz, 0.22, 0.8);
      if (brake) {
        marks.add((blades.l.x + blades.r.x) / 2, (blades.l.y + blades.r.y) / 2, player.x, player.z, 0.9, 0.38);
      }
    }
    blades.l.set(lx, lz);
    blades.r.set(bx, bz);
    blades.init = true;
  }

  function showSpeed() {
    const kmh = Math.round(player.speed * 3.6);
    if (kmh !== shownSpeed) {
      shownSpeed = kmh;
      speedEl.textContent = `${kmh} km/h`;
    }
  }

  // Zen: push to stride, steer, brake; a little drift on the ice; the snowy bank keeps you on the lake
  function updateZen(dt, { keys, pointer }) {
    const push = keys.has('KeyW') || keys.has('ArrowUp') || pointer.down;
    const brake = keys.has('KeyS') || keys.has('ArrowDown');
    let turn = (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
    if (pointer.down) turn += THREE.MathUtils.clamp(pointer.x * 1.6, -1, 1);
    turn = THREE.MathUtils.clamp(turn, -1, 1);

    // strides: each push adds speed, alternating feet
    const period = THREE.MathUtils.lerp(0.95, 0.68, player.speed / MAX_SPEED);
    if (push && !brake) {
      if (!player.strideOn) {
        player.strideOn = true;
        player.strideT = 0;
      }
      const before = player.strideT;
      player.strideT += dt / period;
      if (Math.floor(player.strideT) !== Math.floor(before) || before === 0) {
        player.side *= -1;
        player.speed += 2.1 * (1 - player.speed / MAX_SPEED);
        sound.stride(0.5 + 0.5 * (1 - player.speed / MAX_SPEED));
      }
    } else {
      player.strideOn = false;
    }

    player.speed *= Math.exp(-dt * (brake ? 1.9 : 0.07));
    if (player.speed < 0.02) player.speed = 0;

    const turnRate = turn * (0.75 + 0.45 * Math.min(player.speed / 6, 1));
    player.yawRate += (turnRate - player.yawRate) * Math.min(dt * 5, 1);
    player.yaw += player.yawRate * dt;
    // the body turns first; momentum follows (a little drift on the ice)
    let dy = player.yaw - player.moveYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    player.moveYaw += dy * Math.min(dt * (brake ? 1.2 : 2.6), 1);

    player.x += Math.sin(player.moveYaw) * player.speed * dt;
    player.z += -Math.cos(player.moveYaw) * player.speed * dt;

    // the snowy bank: slide along it instead of leaving the ice
    const r = Math.hypot(player.x, player.z);
    const LIMIT = LAKE_R - 7;
    if (r > LIMIT) {
      const nx = player.x / r;
      const nz = player.z / r;
      player.x = nx * LIMIT;
      player.z = nz * LIMIT;
      let vx = Math.sin(player.moveYaw) * player.speed;
      let vz = -Math.cos(player.moveYaw) * player.speed;
      const vn = vx * nx + vz * nz;
      if (vn > 0) {
        vx -= nx * vn * 1.4;
        vz -= nz * vn * 1.4;
        player.speed = Math.hypot(vx, vz) * 0.85;
        player.moveYaw = Math.atan2(vx, -vz);
        if (vn > 3) sound.bump(Math.min(vn / 10, 1));
      }
    }

    const phase = player.strideOn ? player.strideT % 1 : 0;
    carve(phase, brake);
    sound.motion(player.speed / MAX_SPEED, Math.abs(player.yawRate), brake && player.speed > 0.3 ? 1 : 0);
    showSpeed();
    return phase;
  }

  // Run: the course sets position and heading; strides and blade marks follow automatically
  function updateRun(dt, pose) {
    player.x = pose.x;
    player.z = pose.z;
    player.yaw = player.moveYaw = pose.yaw;
    player.yawRate = pose.lean;
    player.speed = pose.speed;
    player.lift = pose.y;
    player.shake = pose.shake;
    player.strideOn = pose.grounded && pose.speed > 0.5;
    if (player.strideOn) {
      const before = player.strideT;
      player.strideT += dt / THREE.MathUtils.lerp(0.85, 0.5, Math.min(pose.speed / 24, 1));
      if (Math.floor(player.strideT) !== Math.floor(before)) {
        player.side *= -1;
        sound.stride(0.35);
      }
    }
    const phase = player.strideOn ? player.strideT % 1 : 0;
    if (pose.grounded && pose.speed > 0.15) carve(phase, false);
    else blades.init = false;
    sound.motion(Math.min(pose.speed / 20, 1), Math.abs(pose.lean), 0);
    showSpeed();
    return phase;
  }

  return {
    state: player,
    updateZen,
    updateRun,
    // the next stroke starts fresh instead of joining up with where the blades last were
    liftBlades() {
      blades.init = false;
    },
  };
}
