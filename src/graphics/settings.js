import { TIERS, TIER_ORDER, detectTier } from './quality.js';
import { load, save } from '../core/storage.js';

const QUALITY_KEY = 'glass-lake-quality';
const FPS_KEY = 'glass-lake-fps';

// The chosen quality tier and frame-rate cap, remembered between visits.
// `apply(tier)` pushes a tier into every system; `resize()` re-derives resolution-dependent buffers.
// In Auto mode, governor() lowers the render resolution, then the tier, when frames keep missing the cap.
export function createGraphicsSettings({ renderer, apply, resize }) {
  const detected = detectTier(renderer);
  let mode = load(QUALITY_KEY) ?? 'auto';
  if (mode !== 'auto' && !TIERS[mode]) mode = 'auto';
  let fpsCap = Number(load(FPS_KEY)) || (detected === 'low' ? 30 : 60);
  let activeTier = 'high';
  let tier = TIERS.high;
  let renderScale = 1;
  let warmup = 0;
  const perf = { sum: 0, n: 0 };
  const listeners = [];
  const notify = () => listeners.forEach((fn) => fn());

  function applyTier(name) {
    activeTier = name;
    tier = TIERS[name];
    apply(tier);
    // shaders recompile and buffers reallocate: don't judge frame times for a moment
    warmup = 3;
    resize();
  }

  return {
    get tier() {
      return tier;
    },
    get mode() {
      return mode;
    },
    get fpsCap() {
      return fpsCap;
    },
    get renderScale() {
      return renderScale;
    },
    onChange(fn) {
      listeners.push(fn);
    },
    start() {
      applyTier(mode === 'auto' ? detected : mode);
      notify();
    },
    setQuality(next) {
      mode = next;
      save(QUALITY_KEY, next);
      renderScale = 1;
      applyTier(next === 'auto' ? detected : next);
      notify();
    },
    setFps(fps) {
      fpsCap = fps;
      save(FPS_KEY, String(fps));
      warmup = 2;
      notify();
    },
    governor(frameMs, dt) {
      if (warmup > 0) {
        warmup -= dt;
        perf.sum = perf.n = 0;
        return;
      }
      // a long gap is a hidden tab or a hitch, not the steady frame rate
      if (mode !== 'auto' || frameMs > 250) return;
      perf.sum += frameMs;
      perf.n++;
      if (perf.n < 90) return;
      const avg = perf.sum / perf.n;
      perf.sum = perf.n = 0;
      if (avg < (1000 / fpsCap) * 1.2) return;
      const lower = TIER_ORDER[TIER_ORDER.indexOf(activeTier) - 1];
      if (renderScale > 0.75) {
        renderScale -= 0.15;
        warmup = 1;
        resize();
      } else if (lower) {
        renderScale = 1;
        applyTier(lower);
      } else return;
      notify();
    },
  };
}
