import * as THREE from 'three';

// Run mode: an endless three-lane course looping around the lake. Speed, obstacle density and
// obstacle variety rise with each level, and every level moves the day on to the next scene.

const LANE_W = 2.6;
const LANE_U = [-LANE_W, 0, LANE_W];
const LIVES = 3;
const GRAVITY = 22;
const JUMP_V = 7.4;
const VIEW_AHEAD = 170;
const BEST_KEY = 'glass-lake-best';

const levelSpeed = (level) => Math.min(9 + (level - 1) * 1.7, 24);
const levelLength = (level) => 320 + level * 80;

const hash1 = (i) => {
  const s = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function noise1(x) {
  const i = Math.floor(x);
  const f = x - i;
  return hash1(i) + (hash1(i + 1) - hash1(i)) * f * f * (3 - 2 * f);
}

// the centre line, sampled every metre; its radius drifts with 1D noise so no lap repeats
function createPath() {
  const seed = Math.random() * 1000;
  const radius = (t) => 78 + 16 * (noise1(t * 0.85 + seed) * 2 - 1) + 4 * (noise1(t * 2.3 + seed * 3) * 2 - 1);
  const px = [];
  const pz = [];
  let th = Math.PI / 2;
  const push = () => {
    const r = radius(th);
    px.push(Math.cos(th) * r);
    pz.push(Math.sin(th) * r);
  };
  push();
  function ensure(n) {
    while (px.length < n) {
      const r = radius(th);
      const dr = (radius(th + 1e-3) - radius(th - 1e-3)) / 2e-3;
      th += 1 / Math.hypot(r, dr);
      push();
    }
  }
  return {
    // position and unit heading at distance s along the course
    at(s, pos, dir) {
      const i = Math.max(0, Math.floor(s));
      const f = s - i;
      ensure(i + 3);
      pos.set(px[i] + (px[i + 1] - px[i]) * f, 0, pz[i] + (pz[i + 1] - pz[i]) * f);
      // headings blend across the segment so the camera turns smoothly
      const a = Math.max(i - 1, 0);
      const t0x = px[i + 1] - px[a];
      const t0z = pz[i + 1] - pz[a];
      const t1x = px[i + 2] - px[i];
      const t1z = pz[i + 2] - pz[i];
      dir.set(t0x + (t1x - t0x) * f, 0, t0z + (t1z - t0z) * f).normalize();
    },
  };
}

// ---------- props ----------
function iceChunkGeometry() {
  const g = new THREE.IcosahedronGeometry(1, 1);
  const p = g.attributes.position;
  const jitter = new Map();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
    if (!jitter.has(key)) jitter.set(key, 0.75 + Math.random() * 0.45);
    const k = jitter.get(key);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

function logGeometry() {
  const g = new THREE.CylinderGeometry(0.3, 0.3, 1, 14, 1).rotateZ(Math.PI / 2);
  const n = g.attributes.normal;
  const bark = new THREE.Color('#3a2a1f');
  const cut = new THREE.Color('#9a774f');
  const snow = new THREE.Color('#eef3f8');
  const c = new THREE.Color();
  const col = [];
  for (let i = 0; i < n.count; i++) {
    if (Math.abs(n.getX(i)) > 0.9) c.copy(cut);
    else c.copy(bark).lerp(snow, THREE.MathUtils.smoothstep(n.getY(i), 0.3, 0.7));
    col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

function jaggedDisc(radius, jag) {
  const g = new THREE.CircleGeometry(radius, 30).rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  for (let i = 1; i < p.count; i++) {
    const k = 1 + (Math.random() - 0.5) * jag;
    p.setX(i, p.getX(i) * k);
    p.setZ(i, p.getZ(i) * k);
  }
  return g;
}

export function createRun({ scene, sound, onLevel }) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  const iceMat = new THREE.MeshPhysicalMaterial({
    color: 0xa9d8ee,
    roughness: 0.12,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    emissive: 0x0b2a3a,
    emissiveIntensity: 0.8,
    flatShading: true,
  });
  const chunkGeo = iceChunkGeometry();
  const logGeo = logGeometry();
  const logMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const waterMat = new THREE.MeshStandardMaterial({ color: 0x02070c, roughness: 0.04, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xe8eef6, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  const crystalGeo = new THREE.OctahedronGeometry(0.3, 0).scale(1, 1.4, 1);
  const crystalMat = new THREE.MeshStandardMaterial({ color: 0xcffaff, emissive: 0x6fe6ff, emissiveIntensity: 3, roughness: 0.2 });

  const makers = {
    block() {
      const g = new THREE.Group();
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(chunkGeo, iceMat);
        m.castShadow = true;
        m.receiveShadow = true;
        g.add(m);
      }
      return g;
    },
    log() {
      const m = new THREE.Mesh(logGeo, logMat);
      m.castShadow = true;
      m.receiveShadow = true;
      return m;
    },
    hole() {
      const g = new THREE.Group();
      const rim = new THREE.Mesh(jaggedDisc(1.3, 0.35), rimMat);
      rim.position.y = 0.02;
      const water = new THREE.Mesh(jaggedDisc(1.05, 0.3), waterMat);
      water.position.y = 0.04;
      g.add(rim, water);
      g.scale.set(1, 1, 1.5);
      return g;
    },
    crystal() {
      return new THREE.Mesh(crystalGeo, crystalMat);
    },
  };
  const free = { block: [], log: [], hole: [], crystal: [] };
  function acquire(kind) {
    const obj = free[kind].pop() ?? makers[kind]();
    obj.visible = true;
    group.add(obj);
    return obj;
  }
  function release(e) {
    e.obj.visible = false;
    free[e.kind].push(e.obj);
  }

  // course guides: orange cones on both edges and faint lane lines
  const CONE_STEP = 7;
  const CONES = 52;
  const cones = new THREE.InstancedMesh(
    new THREE.ConeGeometry(0.13, 0.42, 10).translate(0, 0.21, 0),
    new THREE.MeshStandardMaterial({ color: 0xff6a2b, roughness: 0.5, emissive: 0xff6a2b, emissiveIntensity: 0.25 }),
    CONES,
  );
  const DASH_STEP = 4.5;
  const DASHES = 76;
  const dashes = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.1, 1.8).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.3, depthWrite: false }),
    DASHES,
  );
  cones.frustumCulled = false;
  dashes.frustumCulled = false;
  group.add(cones, dashes);

  // ---------- HUD ----------
  const $ = (id) => document.getElementById(id);
  const hud = {
    root: $('run-hud'),
    level: $('run-level'),
    dist: $('run-dist'),
    score: $('run-score'),
    lives: $('run-lives'),
    bar: $('run-progress'),
    overlay: $('run-overlay'),
    title: $('run-title'),
    text: $('run-text'),
    cta: $('run-cta'),
    banner: $('run-banner'),
    flash: $('run-flash'),
    live: $('run-live'),
  };
  hud.overlay.addEventListener('click', () => input('jump'));
  let best = 0;
  try {
    best = Number(localStorage.getItem(BEST_KEY)) || 0;
  } catch {}

  function showOverlay(title, text, cta) {
    hud.title.textContent = title;
    hud.text.textContent = text;
    hud.cta.textContent = cta;
    hud.overlay.hidden = false;
  }
  function banner(title, sub) {
    hud.banner.innerHTML = '';
    const h = document.createElement('strong');
    h.textContent = title;
    const p = document.createElement('span');
    p.textContent = sub;
    hud.banner.append(h, p);
    hud.banner.classList.remove('show');
    void hud.banner.offsetWidth;
    hud.banner.classList.add('show');
    hud.live.textContent = `${title}. ${sub}`;
  }
  const shown = { dist: -1, score: -1, lives: -1, level: -1 };
  function syncHud(force) {
    const d = Math.floor(st.s);
    const sc = score();
    if (force || d !== shown.dist) hud.dist.textContent = `${(shown.dist = d)} m`;
    if (force || sc !== shown.score) hud.score.textContent = String((shown.score = sc));
    if (force || st.lives !== shown.lives) {
      shown.lives = st.lives;
      hud.lives.textContent = '\u25c6'.repeat(st.lives) + '\u25c7'.repeat(LIVES - st.lives);
      hud.lives.setAttribute('aria-label', `${st.lives} ${st.lives === 1 ? 'life' : 'lives'} left`);
    }
    if (force || st.level !== shown.level) hud.level.textContent = `Level ${(shown.level = st.level)}`;
    hud.bar.style.transform = `scaleX(${Math.min((st.s - st.levelStart) / levelLength(st.level), 1)})`;
  }

  // ---------- state ----------
  const st = {
    state: 'off',
    s: 0,
    lane: 1,
    u: 0,
    uVel: 0,
    y: 0,
    vy: 0,
    speed: 0,
    level: 1,
    levelStart: 0,
    lives: LIVES,
    bonus: 0,
    crystals: 0,
    invuln: 0,
    shake: 0,
    nextSpawn: 0,
  };
  let path = createPath();
  let ents = [];
  const score = () => Math.floor(st.s) + st.bonus;

  const P = new THREE.Vector3();
  const D = new THREE.Vector3();
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const S = new THREE.Vector3(1, 1, 1);
  const UP = new THREE.Vector3(0, 1, 0);
  const yawOf = (d) => Math.atan2(d.x, -d.z);
  function place(obj, s, u, y) {
    path.at(s, P, D);
    obj.position.set(P.x - D.z * u, y, P.z + D.x * u);
    obj.rotation.y = -yawOf(D);
  }

  // ---------- spawning: hand-made patterns, always leaving a way through ----------
  function block(s, lane) {
    const obj = acquire('block');
    obj.children.forEach((m, i) => {
      const big = i === 0;
      m.scale.set((big ? 0.85 : 0.45) + Math.random() * 0.15, (big ? 0.85 : 0.5) + Math.random() * 0.2, (big ? 0.7 : 0.4) + Math.random() * 0.15);
      m.position.set(big ? 0 : (i === 1 ? -0.6 : 0.6), m.scale.y * 0.8, big ? 0 : (Math.random() - 0.5) * 0.5);
      m.rotation.set(Math.random() * 0.4, Math.random() * Math.PI, Math.random() * 0.4);
    });
    place(obj, s, LANE_U[lane], 0);
    ents.push({ kind: 'block', obj, s, u: LANE_U[lane], hw: 0.95, hl: 0.7 });
  }
  function log(s, from, to) {
    const obj = acquire('log');
    const width = (to - from + 1) * LANE_W - 0.3;
    const u = (LANE_U[from] + LANE_U[to]) / 2;
    obj.scale.set(width, 1, 1);
    place(obj, s, u, 0.3);
    ents.push({ kind: 'log', obj, s, u, hw: width / 2, hl: 0.32, h: 0.62 });
  }
  function hole(s, lane) {
    const obj = acquire('hole');
    place(obj, s, LANE_U[lane], 0);
    ents.push({ kind: 'hole', obj, s, u: LANE_U[lane], hw: 1.05, hl: 1.6 });
  }
  function crystal(s, u, y = 0.9) {
    const obj = acquire('crystal');
    obj.scale.setScalar(1);
    place(obj, s, u, y);
    ents.push({ kind: 'crystal', obj, s, u, y, hw: 0.7, hl: 0.7 });
  }
  function crystalLine(s, lane, n) {
    for (let i = 0; i < n; i++) crystal(s + i * 3, LANE_U[lane]);
  }
  const r3 = () => Math.floor(Math.random() * 3);
  const other = (lane) => (lane + 1 + Math.floor(Math.random() * 2)) % 3;

  function pattern(s) {
    const L = st.level;
    const choices = [['block', 3], ['crystals', 1.6]];
    if (L >= 2) choices.push(['log2', 2.2]);
    if (L >= 3) choices.push(['hole', 2]);
    if (L >= 4) choices.push(['block2', 2.2]);
    if (L >= 5) choices.push(['log3', 1.5], ['combo', 1.4]);
    if (L >= 7) choices.push(['slalom', 1.4]);
    let r = Math.random() * choices.reduce((a, c) => a + c[1], 0);
    const kind = choices.find((c) => (r -= c[1]) < 0)[0];
    switch (kind) {
      case 'block': {
        const lane = r3();
        block(s, lane);
        if (Math.random() < 0.5) crystalLine(s - 6, other(lane), 3);
        return 2;
      }
      case 'block2': {
        const open = r3();
        for (const lane of [0, 1, 2]) if (lane !== open) block(s, lane);
        crystalLine(s - 4, open, 3);
        return 2;
      }
      case 'crystals':
        crystalLine(s, r3(), 5);
        return 14;
      case 'log2': {
        const from = Math.random() < 0.5 ? 0 : 1;
        log(s, from, from + 1);
        crystal(s, LANE_U[from + (Math.random() < 0.5 ? 0 : 1)], 1.8);
        return 2;
      }
      case 'log3':
        log(s, 0, 2);
        crystal(s, 0, 1.8);
        return 2;
      case 'hole': {
        const lane = r3();
        hole(s, lane);
        if (L >= 6 && Math.random() < 0.5) hole(s + 10, other(lane));
        return 12;
      }
      case 'combo': {
        // jump the log, land, then dodge
        log(s, 0, 2);
        const gap = 4 + st.speed * 0.95;
        block(s + gap, r3());
        return gap + 2;
      }
      case 'slalom': {
        let lane = r3();
        const gap = 3 + st.speed * 0.55;
        for (let k = 0; k < 3; k++) {
          block(s + k * gap, lane);
          lane = other(lane);
        }
        return gap * 2 + 2;
      }
    }
    return 2;
  }
  function spawnAhead() {
    while (st.nextSpawn < st.s + VIEW_AHEAD) {
      const len = pattern(st.nextSpawn);
      // the breather between patterns shrinks with level, measured in seconds of travel
      const breathe = Math.max(0.8, 2 - 0.13 * st.level) + Math.random() * 0.7;
      st.nextSpawn += len + Math.max(st.speed, levelSpeed(st.level)) * breathe;
    }
  }

  // ---------- collisions ----------
  function hit(e) {
    e.done = true;
    st.lives--;
    st.invuln = 1.6;
    st.shake = 1;
    st.speed *= 0.5;
    sound.bump(1);
    sound.restartTune(false);
    hud.flash.classList.remove('on');
    void hud.flash.offsetWidth;
    hud.flash.classList.add('on');
    if (st.lives <= 0) gameOver(e.kind === 'hole');
  }
  function collect(e) {
    e.done = true;
    e.pop = 0;
    st.crystals++;
    st.bonus += 20 + 5 * st.level;
    sound.pickup();
  }
  function collide() {
    for (const e of ents) {
      if (e.done) continue;
      const ds = e.s - st.s;
      if (Math.abs(ds) > e.hl + 0.4 || Math.abs(e.u - st.u) > e.hw + 0.3) continue;
      if (e.kind === 'crystal') {
        // the skater's body spans roughly 0.2–1.6 m above the blades
        if (Math.abs(e.y - (st.y + 0.9)) < 0.75) collect(e);
        continue;
      }
      if (st.invuln > 0) continue;
      if (e.kind === 'log' && st.y > e.h) continue;
      if (e.kind === 'hole' && st.y > 0.02) continue;
      hit(e);
    }
  }

  function gameOver(fell) {
    st.state = 'over';
    const sc = score();
    const isBest = sc > best;
    if (isBest) {
      best = sc;
      try {
        localStorage.setItem(BEST_KEY, String(best));
      } catch {}
    }
    showOverlay(
      fell ? 'Through the ice' : 'Run over',
      `Level ${st.level} \u00b7 ${Math.floor(st.s)} m \u00b7 ${st.crystals} crystals \u00b7 score ${sc}${isBest ? ' \u00b7 new best!' : ` \u00b7 best ${best}`}`,
      'Space, Enter or tap to skate again',
    );
    hud.live.textContent = `Run over. Score ${sc}.`;
  }

  function reset() {
    for (const e of ents) release(e);
    ents = [];
    path = createPath();
    Object.assign(st, {
      s: 0,
      lane: 1,
      u: 0,
      uVel: 0,
      y: 0,
      vy: 0,
      speed: 0,
      level: 1,
      levelStart: 0,
      lives: LIVES,
      bonus: 0,
      crystals: 0,
      invuln: 0,
      shake: 0,
      nextSpawn: 55,
    });
    sound.restartTune(true);
    onLevel(1);
    syncHud(true);
  }
  function start() {
    reset();
    st.state = 'playing';
    hud.overlay.hidden = true;
    sound.chime(2, 0.05);
    banner('Level 1', onLevel(1));
  }

  function input(action) {
    const s = st.state;
    if (action === 'pause') {
      if (s === 'playing') {
        st.state = 'paused';
        showOverlay('Paused', `Level ${st.level} \u00b7 ${Math.floor(st.s)} m \u00b7 score ${score()}`, 'Space, Enter or tap to carry on');
      } else if (s === 'paused') {
        st.state = 'playing';
        hud.overlay.hidden = true;
      }
      return;
    }
    if (action === 'jump') {
      if (s === 'ready' || s === 'over') return start();
      if (s === 'paused') return input('pause');
      if (s === 'playing' && st.y === 0) {
        st.vy = JUMP_V;
        st.y = 1e-4;
        sound.stride(1);
      }
      return;
    }
    if (s !== 'playing') return;
    const next = THREE.MathUtils.clamp(st.lane + (action === 'right' ? 1 : -1), 0, 2);
    if (next !== st.lane) {
      st.lane = next;
      sound.stride(0.55);
    }
  }

  const pose = { x: 0, z: 0, yaw: 0, y: 0, speed: 0, lean: 0, shake: 0, grounded: true, active: false };
  let clock = 0;
  function update(dt) {
    clock += dt;
    const playing = st.state === 'playing';
    if (st.state !== 'paused') {
      if (playing) {
        const progress = (st.s - st.levelStart) / levelLength(st.level);
        const target = levelSpeed(st.level) + progress * 1.2;
        st.speed += (target - st.speed) * Math.min(dt * 0.8, 1);
      } else if (st.state === 'over') {
        st.speed *= Math.exp(-dt * 1.6);
      }
      st.s += st.speed * dt;

      const prevU = st.u;
      st.u += (LANE_U[st.lane] - st.u) * Math.min(dt * 11, 1);
      st.uVel = (st.u - prevU) / Math.max(dt, 1e-4);

      if (st.y > 0) {
        st.vy -= GRAVITY * dt;
        st.y += st.vy * dt;
        if (st.y <= 0) {
          st.y = 0;
          st.vy = 0;
          sound.stride(0.8);
        }
      }
      st.invuln = Math.max(st.invuln - dt, 0);
      st.shake = Math.max(st.shake - dt * 2.2, 0);

      if (playing) {
        spawnAhead();
        collide();
        if (st.s - st.levelStart >= levelLength(st.level)) {
          st.level++;
          st.levelStart = st.s;
          st.bonus += 100 * st.level;
          sound.chime(4, 0.05);
          setTimeout(() => sound.chime(6, 0.05), 140);
          setTimeout(() => sound.chime(8, 0.05), 280);
          banner(`Level ${st.level}`, onLevel(st.level));
        }
        syncHud(false);
      }

      // passed props go back to the pool; collected crystals float up and vanish first
      ents = ents.filter((e) => {
        if (e.kind === 'crystal') {
          if (e.pop !== undefined) {
            e.pop += dt;
            e.obj.scale.setScalar(1 + e.pop * 4);
            e.obj.position.y = e.y + e.pop * 3;
            if (e.pop > 0.25) {
              release(e);
              return false;
            }
          } else {
            e.obj.rotation.y += dt * 2.4;
            e.obj.position.y = e.y + Math.sin(clock * 3 + e.s) * 0.08;
          }
        }
        if (e.s < st.s - 15) {
          release(e);
          return false;
        }
        return true;
      });
    }

    // guides follow the skater down the course
    const c0 = Math.floor((st.s - 10) / CONE_STEP) * CONE_STEP;
    const edge = LANE_W * 1.5 + 0.6;
    for (let i = 0; i < CONES; i++) {
      const s = c0 + Math.floor(i / 2) * CONE_STEP;
      const u = i % 2 ? edge : -edge;
      path.at(Math.max(s, 0), P, D);
      cones.setMatrixAt(i, M.compose(P.set(P.x - D.z * u, 0, P.z + D.x * u), Q.identity(), S));
    }
    const d0 = Math.floor((st.s - 10) / DASH_STEP) * DASH_STEP;
    for (let i = 0; i < DASHES; i++) {
      const s = Math.max(d0 + Math.floor(i / 2) * DASH_STEP, 0);
      const u = i % 2 ? LANE_W / 2 : -LANE_W / 2;
      path.at(s, P, D);
      Q.setFromAxisAngle(UP, -yawOf(D));
      dashes.setMatrixAt(i, M.compose(P.set(P.x - D.z * u, 0.015, P.z + D.x * u), Q, S));
    }
    cones.instanceMatrix.needsUpdate = true;
    dashes.instanceMatrix.needsUpdate = true;

    path.at(st.s, P, D);
    pose.x = P.x - D.z * st.u;
    pose.z = P.z + D.x * st.u;
    pose.yaw = yawOf(D);
    pose.y = st.y;
    pose.speed = st.speed;
    pose.lean = THREE.MathUtils.clamp(st.uVel * 0.25, -2, 2);
    pose.shake = st.shake;
    pose.grounded = st.y === 0;
    return pose;
  }

  return {
    update,
    input,
    get state() {
      return st.state;
    },
    enter() {
      group.visible = true;
      hud.root.hidden = false;
      reset();
      st.state = 'ready';
      showOverlay(
        'Run',
        'An endless course around the lake. Change lanes to dodge ice, jump logs and open water, and grab crystals. Every level is faster, and the day moves on.',
        best ? `Space, Enter or tap to start \u00b7 best ${best}` : 'Space, Enter or tap to start',
      );
    },
    exit() {
      st.state = 'off';
      group.visible = false;
      hud.root.hidden = true;
      hud.overlay.hidden = true;
    },
  };
}
