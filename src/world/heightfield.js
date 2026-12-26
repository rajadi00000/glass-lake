import { LAKE_R } from '../core/config.js';
import { smooth } from '../core/utils.js';
import { fbm, ridged, erodedFbm } from './noise.js';

function mountains(x, z) {
  // domain warp breaks the noise lattice into natural, uneven massifs
  const wx = x + (fbm(x * 0.0009, z * 0.0009, 3) - 0.5) * 700;
  const wz = z + (fbm(x * 0.0009 + 11.3, z * 0.0009 - 4.1, 3) - 0.5) * 700;
  const mass = 0.4 + 0.8 * smooth(0.25, 0.75, fbm(wx * 0.00045 + 7.7, wz * 0.00045 - 2.2, 2));
  const crest = ridged(wx * 0.0013 + 3.1, wz * 0.0013 - 1.3);
  const eroded = erodedFbm(wx * 0.0024 + 1.7, wz * 0.0024 + 4.4);
  return mass * (Math.pow(crest, 1.5) * 560 + eroded * 230) + 25;
}

// ground height anywhere: a gentle snowy bank around the lake rising into the mountains
export function heightAt(x, z) {
  const r = Math.hypot(x, z);
  let h = smooth(LAKE_R - 4, LAKE_R + 30, r) * 2.6 - 0.35;
  h += smooth(LAKE_R + 10, LAKE_R + 220, r) * fbm(x * 0.008, z * 0.008, 4) * 26;
  const m = smooth(280, 950, r);
  if (m > 0) h += m * mountains(x, z);
  return h;
}

export const treeLine = (x, z) => 150 + fbm(x * 0.003, z * 0.003, 2) * 130;
