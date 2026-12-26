import * as THREE from 'three';

// Procedural, tileable texture maps (no image files). Colour maps are authored in sRGB,
// data maps (normal, roughness, AO) are linear.

function hash(x, y, seed) {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed + 1, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// value noise whose lattice wraps every `period` cells, so the result tiles
function tnoise(x, y, period, seed) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const x0 = ((ix % period) + period) % period;
  const y0 = ((iy % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y1 = (y0 + 1) % period;
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

function tfbm(u, v, period, octaves, seed) {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let p = period;
  for (let o = 0; o < octaves; o++) {
    sum += amp * tnoise(u * p, v * p, p, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    p *= 2;
  }
  return sum / norm;
}

function field(size, fn) {
  const f = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) f[y * size + x] = fn(x / size, y / size, x, y);
  }
  return f;
}

function toNormals(h, size, strength) {
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = h[y * size + ((x - 1 + size) % size)];
      const r = h[y * size + ((x + 1) % size)];
      const d = h[((y - 1 + size) % size) * size + x];
      const u = h[((y + 1) % size) * size + x];
      const nx = (l - r) * strength;
      const ny = (d - u) * strength;
      const len = Math.hypot(nx, ny, 1);
      const i = (y * size + x) * 4;
      out[i] = (nx / len * 0.5 + 0.5) * 255;
      out[i + 1] = (ny / len * 0.5 + 0.5) * 255;
      out[i + 2] = (1 / len * 0.5 + 0.5) * 255;
      out[i + 3] = 255;
    }
  }
  return out;
}

function toGrey(f) {
  const out = new Uint8Array(f.length * 4);
  for (let i = 0; i < f.length; i++) {
    const v = Math.min(Math.max(f[i], 0), 1) * 255;
    out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = v;
    out[i * 4 + 3] = 255;
  }
  return out;
}

function makeTexture(data, size, colorSpace, anisotropy, format = THREE.RGBAFormat) {
  const t = new THREE.DataTexture(data, size, size, format);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = anisotropy;
  t.colorSpace = colorSpace;
  t.needsUpdate = true;
  return t;
}

// wind-packed snow: soft drifts, sastrugi ripples and a fine crystalline grain
export function createSnowTextures(anisotropy, size = 512) {
  const ripple = new Float32Array(size * size);
  const h = field(size, (u, v, x, y) => {
    const warp = tfbm(u, v, 3, 3, 7);
    const r = Math.pow(0.5 + 0.5 * Math.sin(Math.PI * 2 * (7 * u + 3 * v) + warp * 9), 3) * tfbm(u, v, 2, 2, 11);
    ripple[y * size + x] = r;
    return tfbm(u, v, 4, 5, 1) * 0.6 + r * 0.25 + hash(x, y, 99) * 0.035;
  });
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const u = x / size;
      const v = y / size;
      const t = tfbm(u, v, 5, 4, 31);
      // hollows hold a faint blue; crests are clean white
      const k = 0.9 + 0.1 * Math.min(Math.max(t * 1.2 - 0.1 + ripple[i] * 0.3, 0), 1);
      albedo[i * 4] = 255 * k * 0.985;
      albedo[i * 4 + 1] = 255 * k * 0.99;
      albedo[i * 4 + 2] = 255 * Math.min(k * 1.02, 1);
      albedo[i * 4 + 3] = 255;
      // wind crust is a little glossier than powder
      rough[i] = 0.62 + 0.33 * tfbm(u, v, 6, 3, 21) - ripple[i] * 0.08;
    }
  }
  return {
    map: makeTexture(albedo, size, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeTexture(toNormals(h, size, 38), size, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeTexture(toGrey(rough), size, THREE.NoColorSpace, anisotropy),
  };
}

// granite: mottled grey with dark and pale crystals, and hairline cracks
export function createRockTextures(anisotropy, size = 512) {
  const crack = new Float32Array(size * size);
  const base = new Float32Array(size * size);
  const h = field(size, (u, v, x, y) => {
    const n = tfbm(u, v, 6, 6, 41);
    const c = Math.pow(1 - Math.abs(tfbm(u, v, 3, 4, 53) * 2 - 1), 8);
    crack[y * size + x] = c;
    base[y * size + x] = n;
    return n * 0.7 - c * 0.25 + hash(x, y, 61) * 0.05;
  });
  const albedo = new Uint8Array(size * size * 4);
  const rough = new Float32Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      let g = 0.36 + (base[i] - 0.5) * 0.3;
      const s = hash(x >> 1, y >> 1, 71);
      if (s > 0.93) g = 0.13;
      else if (s < 0.05) g = 0.68;
      g *= 1 - crack[i] * 0.55;
      albedo[i * 4] = 255 * g * 1.02;
      albedo[i * 4 + 1] = 255 * g;
      albedo[i * 4 + 2] = 255 * g * 0.97;
      albedo[i * 4 + 3] = 255;
      rough[i] = 0.74 + 0.18 * tfbm(x / size, y / size, 5, 3, 83) + crack[i] * 0.08;
    }
  }
  return {
    map: makeTexture(albedo, size, THREE.SRGBColorSpace, anisotropy),
    normalMap: makeTexture(toNormals(h, size, 60), size, THREE.NoColorSpace, anisotropy),
    roughnessMap: makeTexture(toGrey(rough), size, THREE.NoColorSpace, anisotropy),
  };
}

// baked contact occlusion: a soft dark pool under every tree and rock, in world XZ
// over [-extent, extent]. Read through the terrain's second UV set.
export function createContactAO(blobs, extent, size = 2048) {
  const ao = new Float32Array(size * size).fill(1);
  const px = size / (2 * extent);
  for (const { x, z, r, k } of blobs) {
    const cx = (x / (2 * extent) + 0.5) * size;
    const cy = (z / (2 * extent) + 0.5) * size;
    const rr = Math.max(r * px, 1.5);
    const x0 = Math.max(Math.floor(cx - rr * 1.6), 0);
    const x1 = Math.min(Math.ceil(cx + rr * 1.6), size - 1);
    const y0 = Math.max(Math.floor(cy - rr * 1.6), 0);
    const y1 = Math.min(Math.ceil(cy + rr * 1.6), size - 1);
    for (let y = y0; y <= y1; y++) {
      for (let xx = x0; xx <= x1; xx++) {
        const d2 = ((xx - cx) ** 2 + (y - cy) ** 2) / (rr * rr);
        ao[y * size + xx] *= 1 - k * Math.exp(-d2 * 2.2);
      }
    }
  }
  const data = new Uint8Array(size * size);
  for (let i = 0; i < data.length; i++) data[i] = ao[i] * 255;
  const t = makeTexture(data, size, THREE.NoColorSpace, 1, THREE.RedFormat);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.channel = 1;
  return t;
}
