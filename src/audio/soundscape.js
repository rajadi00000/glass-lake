// Everything is synthesised; no audio files. Kept bright and airy:
// nothing sits below ~200 Hz, so there is no engine-like drone.

const SCENES = {
  morning: { wind: 0.45, windTone: 1500, pad: 0.15, singing: 2, birds: 9, sparkle: 0, music: 0.6 },
  sunset: { wind: 0.5, windTone: 1400, pad: 0.55, singing: 3, birds: 2, sparkle: 0, music: 0.8 },
  dusk: { wind: 0.4, windTone: 1300, pad: 0.75, singing: 4, birds: 0, sparkle: 1, music: 0.9 },
  night: { wind: 0.35, windTone: 1200, pad: 0.8, singing: 7, birds: 0, sparkle: 2, music: 0.9 },
  snowfall: { wind: 1, windTone: 850, pad: 0.45, singing: 2, birds: 0, sparkle: 0, music: 0.75 },
  aurora: { wind: 0.3, windTone: 1300, pad: 1, singing: 5, birds: 0, sparkle: 7, music: 1 },
};

export const TRACKS = [
  { id: 'air', label: 'Air' },
  { id: 'musicbox', label: 'Music box' },
  { id: 'piano', label: 'Piano' },
  { id: 'harp', label: 'Harp' },
  { id: 'none', label: 'None' },
];

const PENTA = [523.25, 587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66, 1318.51, 1567.98];

// Run-mode pickup tune: semitones above C6, one note per crystal. Phrases are played in TUNE_ORDER,
// so the melody keeps moving instead of climbing to a ceiling.
const TUNE_ROOT = 1046.5;
const PHRASES = [
  [4, 7, 9, 7, 4, 2, 0, 2],
  [4, 7, 9, 12, 9, 7, 4, 7],
  [9, 12, 14, 12, 9, 7, 9, 4],
  [12, 14, 16, 14, 12, 9, 7, 9],
  [7, 9, 12, 9, 7, 4, 2, 4],
  [4, 2, 0, 2, 4, 7, 4, 0],
];
const TUNE_ORDER = [0, 1, 0, 2, 3, 4, 3, 5];
const TUNE = TUNE_ORDER.flatMap((p, k) => PHRASES[p].map((n, i) => ({ n, phraseStart: i === 0, phrase: k })));
// pickups land on a 16th-note grid at 112 bpm, so bursts of crystals play in rhythm
const TUNE_GRID = 60 / 112 / 4;

const CHORDS = [
  [261.63, 329.63, 392.0, 493.88, 587.33],
  [329.63, 392.0, 440.0, 523.25],
  [349.23, 440.0, 523.25, 659.25],
  [293.66, 392.0, 493.88, 659.25],
];

function noiseBuffer(ctx, seconds, pink) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0, b1 = 0, b2 = 0;
  for (let i = 0; i < len; i++) {
    const w = Math.random() * 2 - 1;
    if (!pink) {
      d[i] = w * 0.5;
      continue;
    }
    b0 = 0.997 * b0 + w * 0.029591;
    b1 = 0.985 * b1 + w * 0.032534;
    b2 = 0.95 * b2 + w * 0.048056;
    d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.5;
  }
  return buf;
}

function impulse(ctx, seconds, decay) {
  const len = ctx.sampleRate * seconds;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
  }
  return buf;
}

export function createSoundscape() {
  let ctx = null;
  let wanted = true;
  let on = false;
  let scene = SCENES.sunset;
  let track = 'air';
  let listeners = [];
  let tunePos = 0;
  let tuneLast = 0;
  const n = {};

  function loop(buf) {
    const s = ctx.createBufferSource();
    s.buffer = buf;
    s.loop = true;
    s.start(0, Math.random() * buf.duration);
    return s;
  }

  function build() {
    ctx = new AudioContext();
    n.master = ctx.createGain();
    n.master.gain.value = 0;
    n.master.connect(ctx.destination);

    n.reverb = ctx.createConvolver();
    n.reverb.buffer = impulse(ctx, 4, 2.6);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    n.reverb.connect(wet).connect(n.master);

    n.white = noiseBuffer(ctx, 4, false);
    n.pink = noiseBuffer(ctx, 8, true);

    // blades gliding: bright hiss that follows speed
    const glideSrc = loop(n.white);
    n.glideBP = ctx.createBiquadFilter();
    n.glideBP.type = 'bandpass';
    n.glideBP.frequency.value = 3000;
    n.glideBP.Q.value = 0.8;
    n.glide = ctx.createGain();
    n.glide.gain.value = 0;
    glideSrc.connect(n.glideBP).connect(n.glide).connect(n.master);

    // braking: a harsher scrape
    const scrapeSrc = loop(n.white);
    const scrapeHP = ctx.createBiquadFilter();
    scrapeHP.type = 'highpass';
    scrapeHP.frequency.value = 1900;
    n.scrape = ctx.createGain();
    n.scrape.gain.value = 0;
    scrapeSrc.connect(scrapeHP).connect(n.scrape);
    n.scrape.connect(n.master);
    n.scrape.connect(n.reverb);

    // wind across the lake
    const windSrc = loop(n.pink);
    const windHP = ctx.createBiquadFilter();
    windHP.type = 'highpass';
    windHP.frequency.value = 260;
    n.windLP = ctx.createBiquadFilter();
    n.windLP.type = 'lowpass';
    n.windLP.frequency.value = scene.windTone;
    n.wind = ctx.createGain();
    n.wind.gain.value = 0;
    const gust = ctx.createOscillator();
    gust.frequency.value = 0.07;
    n.gustDepth = ctx.createGain();
    n.gustDepth.gain.value = 0;
    gust.connect(n.gustDepth).connect(n.wind.gain);
    gust.start();
    windSrc.connect(windHP).connect(n.windLP).connect(n.wind).connect(n.master);

    // music: one bus per track so switching is a crossfade
    n.tracks = {};
    const mix = { air: [0.3, 1], musicbox: [0.55, 0.8], piano: [0.6, 0.7], harp: [0.5, 0.85], none: [0, 0] };
    for (const { id } of TRACKS) {
      const g = ctx.createGain();
      g.gain.value = 0;
      const dry = ctx.createGain();
      dry.gain.value = mix[id][0];
      const wetSend = ctx.createGain();
      wetSend.gain.value = mix[id][1];
      g.connect(dry).connect(n.master);
      g.connect(wetSend).connect(n.reverb);
      n.tracks[id] = g;
    }

    applyScene(0.1);
    harmony();
    melody();
    events();
  }

  function applyScene(tc) {
    if (!ctx) return;
    const now = ctx.currentTime;
    n.wind.gain.setTargetAtTime(scene.wind * 0.045, now, tc);
    n.gustDepth.gain.setTargetAtTime(scene.wind * 0.03, now, tc);
    n.windLP.frequency.setTargetAtTime(scene.windTone, now, tc);
    for (const { id } of TRACKS) {
      const level = id !== track ? 0 : id === 'air' ? scene.pad : scene.music;
      n.tracks[id].gain.setTargetAtTime(level, now, tc);
    }
  }

  // the harmony clock: every track reads the same chord, so switching never clashes
  let chord = 0;
  const currentChord = () => CHORDS[chord % CHORDS.length];
  function harmony() {
    if (track === 'air' && audible()) airPad();
    chord++;
    setTimeout(harmony, 10000);
  }

  function airPad() {
    const now = ctx.currentTime;
    for (const f of CHORDS[chord % CHORDS.length]) {
      for (const det of [-3, 3]) {
        const o = ctx.createOscillator();
        o.frequency.value = f;
        o.detune.value = det + (Math.random() - 0.5) * 4;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, now);
        g.gain.linearRampToValueAtTime(0.006, now + 4);
        g.gain.setValueAtTime(0.006, now + 9);
        g.gain.linearRampToValueAtTime(0, now + 15);
        o.connect(g).connect(n.tracks.air);
        o.start(now);
        o.stop(now + 15.1);
      }
    }
  }

  // ---- instruments: plain sine/triangle partials, no samples ----
  function partials(f, at, dest, amp, list, attack) {
    for (const [mult, a, decay] of list) {
      const o = ctx.createOscillator();
      o.frequency.value = f * mult;
      o.detune.value = (Math.random() - 0.5) * 4;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(amp * a, at + attack);
      g.gain.exponentialRampToValueAtTime(0.00001, at + decay);
      o.connect(g).connect(dest);
      o.start(at);
      o.stop(at + decay + 0.05);
    }
  }
  function panned(dest, spread) {
    return voice(dest, (Math.random() - 0.5) * spread);
  }
  // a tuned steel tine: bright strike partial that fades fast, round body that rings
  function musicBoxNote(f, at, amp) {
    partials(f, at, panned(n.tracks.musicbox, 0.8), amp, [[1, 1, 2.6], [2, 0.12, 1.2], [4.02, 0.22, 0.45]], 0.003);
  }
  // soft felted piano: upper partials die first
  function pianoNote(f, at, amp) {
    partials(f, at, panned(n.tracks.piano, 0.5), amp, [[1, 1, 4.2], [2, 0.38, 2.2], [3, 0.12, 1.2], [4, 0.05, 0.7]], 0.012);
  }
  // plucked harp: triangle through a lowpass that closes after the pluck
  function harpNote(f, at, amp) {
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(f * 9, at);
    lp.frequency.exponentialRampToValueAtTime(f * 1.6, at + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(amp, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.00001, at + 2.6);
    o.connect(lp).connect(g).connect(panned(n.tracks.harp, 0.9));
    o.start(at);
    o.stop(at + 2.7);
  }

  // ---- generative players, scheduled slightly ahead on the audio clock ----
  let nextAt = 0;
  let step = 0;
  let walk = 4;
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  function nearestPenta(f) {
    let best = 0;
    for (let i = 0; i < PENTA.length; i++) if (Math.abs(PENTA[i] - f) < Math.abs(PENTA[best] - f)) best = i;
    return best;
  }
  function wander() {
    walk = Math.max(0, Math.min(PENTA.length - 1, walk + pick([-2, -1, -1, 1, 1, 2])));
    return PENTA[walk];
  }

  const players = {
    musicbox(at) {
      // a slow, wandering tune; every 8th step a chord tone underneath
      if (step % 8 === 0) musicBoxNote(currentChord()[0], at, 0.036);
      if (step % 16 >= 14) return 0.6;
      if (Math.random() < 0.7) {
        const f = wander();
        musicBoxNote(f, at, 0.042);
        if (Math.random() < 0.18) musicBoxNote(PENTA[Math.max(0, walk - 2)], at + 0.01, 0.025);
      }
      return Math.random() < 0.2 ? 0.9 : 0.6;
    },
    piano(at) {
      // a rolled chord to open each bar, then a few unhurried melody notes
      if (step % 4 === 0) {
        currentChord().forEach((f, i) => pianoNote(f, at + i * 0.09, i === 0 ? 0.05 : 0.032));
        walk = nearestPenta(currentChord()[currentChord().length - 1] * 2);
        return 1.3;
      }
      if (Math.random() < 0.65) pianoNote(wander(), at, 0.04);
      return 1.3;
    },
    harp(at) {
      // rippling arpeggios across two octaves, sometimes falling back down
      if (step % 3 === 0) {
        const c = currentChord();
        const notes = [...c, ...c.map((f) => f * 2)].slice(0, 6 + Math.floor(Math.random() * 3));
        if (Math.random() < 0.3) notes.reverse();
        notes.forEach((f, i) => harpNote(f, at + i * 0.13, 0.05 * (1 - i * 0.05)));
        return 2.4;
      }
      if (Math.random() < 0.5) harpNote(wander(), at, 0.045);
      return 1.6;
    },
  };

  function melody() {
    const play = players[track];
    if (audible() && play) {
      const now = ctx.currentTime;
      if (nextAt < now) nextAt = now + 0.05;
      while (nextAt < now + 0.25) {
        nextAt += play(nextAt);
        step++;
      }
    }
    setTimeout(melody, 100);
  }

  function voice(dest, panValue) {
    const pan = ctx.createStereoPanner();
    pan.pan.value = panValue;
    pan.connect(dest);
    return pan;
  }

  // frozen lakes "sing": fast, descending, laser-like chirps that echo away
  function sing() {
    const now = ctx.currentTime;
    const out = ctx.createGain();
    out.gain.value = 0.6;
    const pan = voice(out, Math.random() * 1.6 - 0.8);
    out.connect(n.master);
    out.connect(n.reverb);
    const f0 = 1600 + Math.random() * 2400;
    const reps = 1 + Math.floor(Math.random() * 3);
    for (let k = 0; k < reps; k++) {
      const at = now + k * (0.09 + Math.random() * 0.16);
      const dur = 0.25 + Math.random() * 0.45;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f0 * (1 - k * 0.12), at);
      o.frequency.exponentialRampToValueAtTime(220 + Math.random() * 160, at + dur);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.03 / (k + 1), at + 0.006);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      o.connect(g).connect(pan);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  }

  // a chickadee-like "fee-bee" from the trees
  function bird() {
    const now = ctx.currentTime;
    const out = voice(n.master, Math.random() * 1.6 - 0.8);
    const wet = ctx.createGain();
    wet.gain.value = 0.6;
    out.connect(wet).connect(n.reverb);
    const base = 3700 + Math.random() * 500;
    const notes = [
      [0, base, 0.32],
      [0.38, base * 0.85, 0.3],
    ];
    for (const [off, f, len] of notes) {
      const at = now + off;
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(f * 1.01, at);
      o.frequency.linearRampToValueAtTime(f * 0.99, at + len);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, at);
      g.gain.linearRampToValueAtTime(0.012, at + 0.04);
      g.gain.setValueAtTime(0.012, at + len - 0.08);
      g.gain.linearRampToValueAtTime(0, at + len);
      o.connect(g).connect(out);
      o.start(at);
      o.stop(at + len + 0.02);
    }
  }

  // tiny glassy bells for clear, starry skies
  function sparkle() {
    const now = ctx.currentTime;
    const pent = [1046.5, 1174.7, 1318.5, 1568, 1760, 2093];
    const f = pent[Math.floor(Math.random() * pent.length)];
    const out = voice(n.reverb, Math.random() * 1.4 - 0.7);
    for (const [mult, amp] of [[1, 0.012], [2.76, 0.004]]) {
      const o = ctx.createOscillator();
      o.frequency.value = f * mult;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(amp, now + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 3);
      o.connect(g).connect(out);
      o.start(now);
      o.stop(now + 3.1);
    }
  }

  function events() {
    if (audible()) {
      const tick = 0.25 / 60;
      if (Math.random() < scene.singing * tick) sing();
      if (Math.random() < scene.birds * tick) bird();
      if (Math.random() < scene.sparkle * tick) sparkle();
    }
    setTimeout(events, 250);
  }

  const notify = () => listeners.forEach((f) => f());
  function start() {
    if (!ctx) {
      build();
      ctx.onstatechange = () => {
        if (audible() && track === 'air') airPad();
        notify();
      };
    }
    ctx.resume().catch(() => {});
    on = true;
    n.master.gain.setTargetAtTime(0.9, ctx.currentTime, 0.8);
    notify();
  }
  function stop() {
    on = false;
    if (ctx) n.master.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
    notify();
  }
  // browsers keep audio suspended until the first click, tap or key press
  const audible = () => on && ctx && ctx.state === 'running';

  return {
    // sound is on by default; this is called on load and again on the first gesture
    wake() {
      if (wanted && !audible()) start();
    },
    toggle() {
      if (wanted && !audible()) return start();
      wanted = !on;
      if (wanted) start();
      else stop();
    },
    isOn: () => wanted,
    track: () => track,
    setTrack(id) {
      if (!TRACKS.some((t) => t.id === id)) return;
      track = id;
      nextAt = 0;
      step = 0;
      if (ctx) {
        applyScene(0.6);
        if (id === 'air' && audible()) airPad();
      }
      notify();
    },
    onChange(fn) {
      listeners.push(fn);
    },
    // a bright tine; higher steps climb the pentatonic scale (pickups, level-ups)
    chime(step = 0, amp = 0.05) {
      if (!audible()) return;
      const out = ctx.createGain();
      out.connect(n.master);
      out.connect(n.reverb);
      const f = PENTA[Math.min(step, PENTA.length - 1)] * 2;
      partials(f, ctx.currentTime + 0.005, out, amp, [[1, 1, 1.4], [2, 0.18, 0.5], [4.02, 0.12, 0.25]], 0.002);
    },
    // the next note of the pickup tune; each phrase opens with a soft octave below for body
    pickup() {
      const note = TUNE[tunePos % TUNE.length];
      tunePos++;
      if (!audible()) return;
      const at = Math.max(Math.ceil(ctx.currentTime / TUNE_GRID) * TUNE_GRID, tuneLast + TUNE_GRID);
      tuneLast = at;
      const out = ctx.createGain();
      out.connect(n.master);
      out.connect(n.reverb);
      const f = TUNE_ROOT * Math.pow(2, note.n / 12);
      partials(f, at, out, 0.045, [[1, 1, 1.6], [2, 0.16, 0.55], [4.02, 0.1, 0.25]], 0.002);
      if (note.phraseStart) partials(f / 2, at, out, 0.03, [[1, 1, 2.2], [2, 0.1, 0.8]], 0.004);
    },
    // a fresh run starts the tune over; a crash restarts the current phrase
    restartTune(fromTop) {
      const k = TUNE[tunePos % TUNE.length].phrase;
      tunePos = fromTop ? 0 : Math.floor(tunePos / TUNE.length) * TUNE.length + k * 8;
    },
    setScene(name) {
      scene = SCENES[name] || scene;
      applyScene(1.5);
    },
    motion(speed, turn, brake) {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      n.glide.gain.setTargetAtTime(Math.pow(speed, 1.1) * 0.08 * (1 + turn * 0.3), now, 0.08);
      n.glideBP.frequency.setTargetAtTime(2200 + speed * 2800 + turn * 600, now, 0.1);
      n.scrape.gain.setTargetAtTime(brake * (0.03 + speed * 0.12), now, 0.05);
    },
    stride(strength) {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = n.white;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(1400, now);
      bp.frequency.exponentialRampToValueAtTime(4200, now + 0.2);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.16 * strength, now + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.32);
      const out = voice(n.master, (Math.random() - 0.5) * 0.4);
      src.connect(bp).connect(g).connect(out);
      src.start(now, Math.random() * 3);
      src.stop(now + 0.35);
    },
    bump(strength) {
      if (!ctx || !on) return;
      const now = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = n.pink;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 220;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1200;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0, now);
      g.gain.linearRampToValueAtTime(0.35 * strength, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.4);
      src.connect(hp).connect(lp).connect(g).connect(n.master);
      src.start(now, Math.random() * 5);
      src.stop(now + 0.45);
    },
  };
}
