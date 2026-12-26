// Graphics tiers. Every setting here can change at runtime, without a reload.
export const TIERS = {
  low: {
    label: 'Low',
    maxDpr: 1,
    msaa: 0,
    shadows: 0,
    shadowRadius: 2,
    reflect: 0.3,
    reflectMsaa: 0,
    ao: 0,
    aoSamples: 8,
    rays: 0,
    raySteps: 24,
    dof: false,
    bloom: false,
    auroraSteps: 14,
    snow: 3000,
    farForest: 0.35,
    treeDetail: 'low',
    envEvery: 10,
    envBlendEvery: 0.6,
  },
  medium: {
    label: 'Medium',
    maxDpr: 1.5,
    msaa: 2,
    shadows: 2048,
    shadowRadius: 3,
    reflect: 0.4,
    reflectMsaa: 0,
    ao: 0.7,
    aoSamples: 8,
    rays: 1,
    raySteps: 32,
    dof: false,
    bloom: true,
    auroraSteps: 22,
    snow: 6000,
    farForest: 0.7,
    treeDetail: 'high',
    envEvery: 6,
    envBlendEvery: 0.35,
  },
  high: {
    label: 'High',
    maxDpr: 2,
    msaa: 4,
    shadows: 4096,
    shadowRadius: 4,
    reflect: 0.5,
    reflectMsaa: 4,
    ao: 0.8,
    aoSamples: 12,
    rays: 1,
    raySteps: 56,
    dof: true,
    bloom: true,
    auroraSteps: 32,
    snow: 9000,
    farForest: 1,
    treeDetail: 'high',
    envEvery: 4,
    envBlendEvery: 0.25,
  },
};
export const TIER_ORDER = ['low', 'medium', 'high'];

// a best guess from the GPU name and device; Auto mode corrects it from measured frame times
export function detectTier(renderer) {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const gpu = (info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '').toLowerCase();
  const mobile = window.matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
  const memory = navigator.deviceMemory ?? 8;

  if (/swiftshader|llvmpipe|software|basic render/.test(gpu) || memory < 4) return 'low';
  if (mobile) return /apple gpu|adreno \(tm\) [7-9]\d\d/.test(gpu) ? 'medium' : 'low';
  if (/nvidia|geforce|rtx|radeon rx|radeon pro|apple m\d|apple gpu/.test(gpu)) return 'high';
  return 'medium';
}
