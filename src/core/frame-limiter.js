// Caps rendering at a frame rate on any display (60, 120, 144 Hz…): returns true when a frame is due.
// 2 ms of slack absorbs vsync jitter; falling far behind resyncs instead of bursting to catch up.
export function createFrameLimiter() {
  let last = -Infinity;
  return (now, fps) => {
    const interval = 1000 / fps;
    const since = now - last;
    if (since < interval - 2) return false;
    last = since > interval * 2 ? now : last + interval;
    return true;
  };
}
