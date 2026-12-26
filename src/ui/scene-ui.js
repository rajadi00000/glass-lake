import { PRESETS } from '../data/presets.js';

// The time-of-day strip at the bottom (Zen mode) and its screen-reader announcement.
export function createPresetsUI(onPick) {
  const buttons = [...document.querySelectorAll('[data-preset]')];
  const live = document.getElementById('preset-live');
  for (const b of buttons) b.addEventListener('click', () => onPick(b.dataset.preset));

  return {
    show(name) {
      for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.preset === name));
      live.textContent = PRESETS[name].label;
    },
  };
}

// The Zen · Run switch; the body class lets CSS swap the hints and HUD.
export function createModesUI(onPick) {
  const buttons = [...document.querySelectorAll('[data-mode]')];
  for (const b of buttons) b.addEventListener('click', () => onPick(b.dataset.mode));

  return {
    show(mode) {
      document.body.classList.toggle('mode-run', mode === 'run');
      for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
    },
  };
}
