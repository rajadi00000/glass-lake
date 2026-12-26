import * as THREE from 'three';
import { AO_EXTENT, reduceMotion } from './core/config.js';
import { createRenderer } from './core/renderer.js';
import { createFrameLimiter } from './core/frame-limiter.js';
import { PRESETS, PRESET_ORDER } from './data/presets.js';
import { createSoundscape } from './audio/soundscape.js';
import { createPost } from './graphics/post.js';
import { createGraphicsSettings } from './graphics/settings.js';
import { createSnowTextures, createRockTextures, createContactAO } from './world/textures.js';
import { createTerrain } from './world/terrain.js';
import { createTrees, createFarForest } from './world/trees.js';
import { createRocks } from './world/rocks.js';
import { createLights } from './world/lights.js';
import { createSky, godRayStrength } from './world/sky.js';
import { createSkyLighting } from './world/sky-lighting.js';
import { createSkateMarks } from './world/skate-marks.js';
import { createIce } from './world/ice.js';
import { createSnow } from './world/snow.js';
import { createAtmosphere } from './world/atmosphere.js';
import { createSkater } from './player/skater.js';
import { createCameraRig } from './player/camera-rig.js';
import { createInput } from './player/input.js';
import { createRun } from './game/run.js';
import { createMenus } from './ui/menus.js';
import { createAudioUI } from './ui/audio-ui.js';
import { createGraphicsUI } from './ui/graphics-ui.js';
import { createPresetsUI, createModesUI } from './ui/scene-ui.js';

// ---------- renderer and post-processing ----------
const canvas = document.getElementById('scene');
const { renderer, scene, camera, maxAnisotropy } = createRenderer(canvas);
let pixelRatio = renderer.getPixelRatio();
const post = createPost(renderer, scene, camera, { reduceMotion });
const sound = createSoundscape();

// ---------- the world ----------
const snowTex = createSnowTextures(maxAnisotropy);
const rockTex = createRockTextures(maxAnisotropy);
const contactBlobs = [];
const terrain = createTerrain({ scene, snowTex, rockTex });
const trees = createTrees({ scene, contactBlobs });
const farForest = createFarForest({ scene });
createRocks({ scene, rockTex, contactBlobs });
terrain.material.aoMap = createContactAO(contactBlobs, AO_EXTENT);

const lights = createLights({ renderer, scene, camera });
const sky = createSky({ scene });
const skyLighting = createSkyLighting({ renderer, scene, skyMaterial: sky.material });
const marks = createSkateMarks(renderer, maxAnisotropy);
const ice = createIce({ scene, marks, lightDir: lights.lightDir, pixelRatio });
const snow = createSnow({ scene });

// ---------- time of day and weather ----------
const presetsUI = createPresetsUI((name) => atmosphere.set(name));
const atmosphere = createAtmosphere({
  initial: 'sunset',
  reduceMotion,
  apply(s) {
    sky.applyState(s);
    lights.applyState(s);
    scene.fog.color.copy(s.horizon);
    scene.fog.density = s.fogD;
    renderer.toneMappingExposure = s.exposure;
    ice.applyState(s, lights.shadowStrength);
    snow.applyState(s);
    post.setSun(s.sunDir, godRayStrength(s));
  },
  onChange(name) {
    presetsUI.show(name);
    sound.setScene(name);
  },
});
sound.setScene(atmosphere.active);

// ---------- the skater, the camera and the game ----------
const skater = createSkater({ marks, sound, speedEl: document.getElementById('speed') });
const rig = createCameraRig(camera, { reduceMotion });
const run = createRun({
  scene,
  sound,
  // each level moves the day on: morning, sunset, dusk, night, snow, aurora, and round again
  onLevel(level) {
    const name = PRESET_ORDER[(level - 1) % PRESET_ORDER.length];
    atmosphere.set(name);
    return PRESETS[name].label;
  },
});

let mode = 'zen';
const input = createInput({
  canvas,
  getMode: () => mode,
  rig,
  onRunAction: (action) => run.input(action),
  onPreset: (name) => atmosphere.set(name),
  onNextTrack: () => audioUI.nextTrack(),
  wake: () => sound.wake(),
});

// Zen remembers where you were while you play Run
const zenSaved = {};
const modesUI = createModesUI(setMode);
function setMode(next) {
  if (next === mode) return;
  mode = next;
  modesUI.show(mode);
  input.clear();
  skater.liftBlades();
  const player = skater.state;
  if (mode === 'run') {
    Object.assign(zenSaved, { x: player.x, z: player.z, yaw: player.yaw, preset: atmosphere.active, pitch: rig.look.target });
    marks.clear();
    rig.look.target = -0.06;
    run.enter();
  } else {
    run.exit();
    Object.assign(player, { x: zenSaved.x, z: zenSaved.z, yaw: zenSaved.yaw, moveYaw: zenSaved.yaw, speed: 0, yawRate: 0, lift: 0, shake: 0 });
    rig.look.target = zenSaved.pitch;
    atmosphere.set(zenSaved.preset);
  }
  // hand focus back to the scene so Space drives the game, not the button
  canvas.focus();
}

// ---------- menus and sound ----------
const audioUI = createAudioUI(sound);
// browsers only allow audio after a gesture: try now, then again on the first click, tap or key
sound.wake();
createMenus(
  document.querySelector('.audio'),
  [
    [document.getElementById('music-toggle'), document.getElementById('music-list')],
    [document.getElementById('gfx-toggle'), document.getElementById('gfx-list')],
  ],
  { onOutsideGesture: () => sound.wake() },
);

// ---------- graphics quality and resolution ----------
const graphics = createGraphicsSettings({
  renderer,
  apply(tier) {
    post.configure(tier);
    lights.setShadows(tier.shadows, tier.shadowRadius);
    ice.setReflectionMsaa(tier.reflectMsaa);
    sky.setAuroraSteps(tier.auroraSteps);
    snow.setCount(tier.snow);
    farForest.setDensity(tier.farForest);
    trees.setDetail(tier.treeDetail);
  },
  resize,
});
createGraphicsUI(graphics);

function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  const tier = graphics.tier;
  pixelRatio = Math.max(0.5, Math.min(window.devicePixelRatio, tier.maxDpr) * graphics.renderScale);
  renderer.setPixelRatio(pixelRatio);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h);
  post.setSize(w, h);
  ice.setReflectionSize(Math.round(w * pixelRatio * tier.reflect), Math.round(h * pixelRatio * tier.reflect));
  snow.setViewport(h * pixelRatio, camera.fov);
}
window.addEventListener('resize', resize);
graphics.start();

// ---------- the frame loop ----------
const frameDue = createFrameLimiter();
const timer = new THREE.Timer();
timer.connect(document);
let prevRender = -Infinity;

renderer.setAnimationLoop((now) => {
  if (!frameDue(now, graphics.fpsCap)) return;
  timer.update(now);
  const dt = Math.min(timer.getDelta(), 1 / 20);
  const t = timer.getElapsed();
  graphics.governor(now - prevRender, dt);
  prevRender = now;

  atmosphere.update(dt);

  const player = skater.state;
  const phase = mode === 'run' ? skater.updateRun(dt, run.update(dt)) : skater.updateZen(dt, input);
  rig.update(player, phase, t, dt, input.tiltAxis());
  lights.setHeadlamp(mode === 'run', atmosphere.current.lightI);
  lights.follow(player.x, player.z, player.yaw);
  marks.flush();

  sky.setTime(t);
  snow.update(t, camera.position);
  snow.setViewport(window.innerHeight * pixelRatio, camera.fov);
  skyLighting.update(dt, {
    blending: atmosphere.blending,
    every: graphics.tier.envEvery,
    blendEvery: graphics.tier.envBlendEvery,
    groundColor: atmosphere.current.hemiGround,
  });

  post.render(dt);
});
