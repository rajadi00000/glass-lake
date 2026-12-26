// Seeded value noise for the landscape (CPU side). Deterministic: the same inputs always give the same world.

export function hash2(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function vnoise(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

export function fbm(x, y, oct = 5) {
  let v = 0;
  let amp = 0.5;
  for (let i = 0; i < oct; i++) {
    v += amp * vnoise(x, y);
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.2;
    amp *= 0.5;
  }
  return v;
}

export function ridged(x, y) {
  let v = 0;
  let amp = 0.55;
  let prev = 1;
  for (let i = 0; i < 6; i++) {
    let n = 1 - Math.abs(vnoise(x, y) * 2 - 1);
    n *= n;
    v += n * amp * prev;
    prev = n;
    x = x * 2.1 + 5.3;
    y = y * 2.1 + 1.7;
    amp *= 0.5;
  }
  return v;
}

// value noise with analytic derivatives, written into ND to avoid allocations
const ND = { v: 0, x: 0, y: 0 };
function vnoised(x, y) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  const k = a - b - c + d;
  ND.v = a + (b - a) * ux + (c - a) * uy + k * ux * uy;
  ND.x = 6 * fx * (1 - fx) * (b - a + k * uy);
  ND.y = 6 * fy * (1 - fy) * (c - a + k * ux);
}

// fbm damped by its own slope: sharp crests, smooth valleys and branching erosion gullies
export function erodedFbm(x, y) {
  let a = 0;
  let b = 1;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < 7; i++) {
    vnoised(x, y);
    dx += ND.x;
    dy += ND.y;
    a += (b * ND.v) / (1 + dx * dx + dy * dy);
    b *= 0.5;
    const nx = 1.6 * x - 1.2 * y;
    y = 1.2 * x + 1.6 * y;
    x = nx;
  }
  return a;
}

// cheap 3D noise from three 2D slices, for shaping small objects
export function noise3(x, y, z) {
  return (vnoise(x + z * 0.7, y) + vnoise(y + 31.4, z - x * 0.3) + vnoise(z + 17.2, x + 5.1)) / 3;
}

// small seeded PRNG (mulberry32), so generated meshes are repeatable
export function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
