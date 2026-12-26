// The Graphics menu: quality (Auto / Low / Medium / High) and frame-rate cap, plus the summary label.
export function createGraphicsUI(graphics) {
  const name = document.getElementById('gfx-name');
  const qualityButtons = [...document.querySelectorAll('#gfx-list [data-quality]')];
  const fpsButtons = [...document.querySelectorAll('#gfx-list [data-fps]')];

  function sync() {
    const fps = `${graphics.fpsCap} fps`;
    const label = graphics.tier.label;
    name.textContent = graphics.mode === 'auto' ? `Auto \u00b7 ${label} \u00b7 ${fps}` : `${label} \u00b7 ${fps}`;
    for (const b of qualityButtons) b.setAttribute('aria-pressed', String(b.dataset.quality === graphics.mode));
    for (const b of fpsButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.fps) === graphics.fpsCap));
  }

  for (const b of qualityButtons) b.addEventListener('click', () => graphics.setQuality(b.dataset.quality));
  for (const b of fpsButtons) b.addEventListener('click', () => graphics.setFps(Number(b.dataset.fps)));
  graphics.onChange(sync);
}
