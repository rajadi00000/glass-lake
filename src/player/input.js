import { PRESET_ORDER } from '../data/presets.js';

const RUN_KEYS = {
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  ArrowUp: 'jump',
  KeyW: 'jump',
  Space: 'jump',
  Enter: 'jump',
  Escape: 'pause',
  KeyP: 'pause',
};
const ZEN_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyR', 'KeyF', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'];
const isTyping = (e) => e.target.closest?.('button, input, textarea');

// Keyboard, mouse and touch. Zen reads held keys and the pointer each frame; Run gets discrete actions.
export function createInput({ canvas, getMode, rig, onRunAction, onPreset, onNextTrack, wake }) {
  const keys = new Set();
  const pointer = { down: false, x: 0, y: 0 };
  // Run mode on touch: swipe sideways to change lane, swipe up or tap to jump
  const swipe = { x: 0, y: 0, t: 0 };

  window.addEventListener('keydown', (e) => {
    const mode = getMode();
    if (mode === 'run') {
      // a menu just consumed Escape, or a focused button wants Space/Enter
      if (e.defaultPrevented || (isTyping(e) && (e.code === 'Space' || e.code === 'Enter'))) return;
      const action = RUN_KEYS[e.code];
      if (action) {
        e.preventDefault();
        if (!e.repeat) onRunAction(action);
        wake();
        return;
      }
    }
    const n = Number(e.key);
    if (mode === 'zen' && n >= 1 && n <= PRESET_ORDER.length) {
      onPreset(PRESET_ORDER[n - 1]);
      return;
    }
    if (isTyping(e) && (e.code === 'Space' || e.code === 'Enter')) return;
    const k = e.code;
    if (k === 'KeyM' && !e.metaKey && !e.ctrlKey) {
      onNextTrack();
      return;
    }
    if (mode === 'zen' && ZEN_KEYS.includes(k)) {
      e.preventDefault();
      keys.add(k === 'Space' ? 'KeyW' : k);
      wake();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code === 'Space' ? 'KeyW' : e.code));
  window.addEventListener('blur', () => keys.clear());

  canvas.addEventListener('pointerdown', (e) => {
    wake();
    if (getMode() === 'run') {
      Object.assign(swipe, { x: e.clientX, y: e.clientY, t: performance.now() });
      return;
    }
    pointer.down = true;
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    if (!pointer.down) return;
    rig.tiltBy(((e.clientY - pointer.y) / window.innerHeight) * 2.6);
    pointer.y = e.clientY;
  });
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (getMode() === 'zen') rig.tiltBy(-e.deltaY * (e.deltaMode === 1 ? 0.04 : 0.0016));
    },
    { passive: false },
  );
  const release = (e) => {
    pointer.down = false;
    if (getMode() !== 'run' || e.type !== 'pointerup' || !swipe.t) return;
    const dx = e.clientX - swipe.x;
    const dy = e.clientY - swipe.y;
    swipe.t = 0;
    if (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy)) onRunAction(dx > 0 ? 'right' : 'left');
    else onRunAction('jump');
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);

  return {
    keys,
    pointer,
    // look up / down with R and F
    tiltAxis: () => (keys.has('KeyR') ? 1 : 0) - (keys.has('KeyF') ? 1 : 0),
    clear() {
      keys.clear();
      pointer.down = false;
    },
  };
}
