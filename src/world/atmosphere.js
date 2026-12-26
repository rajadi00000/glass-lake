import * as THREE from 'three';
import { PRESETS, PRESET_ORDER } from '../data/presets.js';

const COLOR_KEYS = ['top', 'horizon', 'glow', 'sunColor', 'cloud', 'light', 'hemiSky', 'hemiGround', 'ice', 'frost'];
const NUM_KEYS = ['disc', 'discSize', 'moon', 'stars', 'aurora', 'clouds', 'snow', 'lightI', 'hemiI', 'fogD', 'exposure', 'wind'];

function sunVector(el, az) {
  const e = THREE.MathUtils.degToRad(el);
  const a = THREE.MathUtils.degToRad(az);
  return new THREE.Vector3(Math.cos(e) * Math.sin(a), Math.sin(e), -Math.cos(e) * Math.cos(a));
}
function toState(p) {
  const s = { sunDir: sunVector(p.sun[0], p.sun[1]) };
  for (const k of COLOR_KEYS) s[k] = new THREE.Color(p[k]);
  for (const k of NUM_KEYS) s[k] = p[k];
  return s;
}
function copyState(s) {
  const o = { sunDir: s.sunDir.clone() };
  for (const k of COLOR_KEYS) o[k] = s[k].clone();
  for (const k of NUM_KEYS) o[k] = s[k];
  return o;
}

// The time of day and weather: presets, and a slow blend between them.
// `apply(state)` pushes the current (possibly blended) state into every system that cares.
export function createAtmosphere({ initial, apply, onChange, reduceMotion }) {
  const states = Object.fromEntries(PRESET_ORDER.map((k) => [k, toState(PRESETS[k])]));
  const current = copyState(states[initial]);
  let from = copyState(current);
  let to = states[initial];
  let blendT = 1;
  let active = initial;
  apply(current);

  return {
    get current() {
      return current;
    },
    get active() {
      return active;
    },
    get blending() {
      return blendT < 1;
    },
    set(name) {
      if (!states[name] || name === active) return;
      active = name;
      from = copyState(current);
      to = states[name];
      blendT = 0;
      onChange?.(name);
    },
    update(dt) {
      if (blendT >= 1) return;
      blendT = Math.min(blendT + dt / (reduceMotion ? 0.8 : 3.5), 1);
      const k = blendT * blendT * (3 - 2 * blendT);
      current.sunDir.copy(from.sunDir).lerp(to.sunDir, k).normalize();
      for (const key of COLOR_KEYS) current[key].copy(from[key]).lerp(to[key], k);
      for (const key of NUM_KEYS) current[key] = from[key] + (to[key] - from[key]) * k;
      apply(current);
    },
  };
}
