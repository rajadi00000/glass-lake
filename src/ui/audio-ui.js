import { TRACKS } from '../audio/soundscape.js';
import { load, save } from '../core/storage.js';

const MUSIC_KEY = 'glass-lake-music';

// The Sound toggle and the Music menu; the chosen track is remembered.
export function createAudioUI(sound) {
  const soundBtn = document.getElementById('sound');
  const musicName = document.getElementById('music-name');
  const trackButtons = [...document.querySelectorAll('#music-list [data-track]')];

  function sync() {
    const on = sound.isOn();
    soundBtn.setAttribute('aria-pressed', String(on));
    soundBtn.textContent = on ? 'Sound on' : 'Sound off';
    const id = sound.track();
    musicName.textContent = TRACKS.find((t) => t.id === id).label;
    for (const b of trackButtons) b.setAttribute('aria-pressed', String(b.dataset.track === id));
  }
  function setTrack(id) {
    sound.setTrack(id);
    save(MUSIC_KEY, id);
    // choosing music means you want to hear it
    if (!sound.isOn() && id !== 'none') sound.toggle();
    else sound.wake();
  }

  soundBtn.addEventListener('click', () => sound.toggle());
  for (const b of trackButtons) b.addEventListener('click', () => setTrack(b.dataset.track));
  sound.onChange(sync);
  const saved = load(MUSIC_KEY);
  if (saved) sound.setTrack(saved);
  sync();

  return {
    nextTrack() {
      const i = TRACKS.findIndex((t) => t.id === sound.track());
      setTrack(TRACKS[(i + 1) % TRACKS.length].id);
    },
  };
}
