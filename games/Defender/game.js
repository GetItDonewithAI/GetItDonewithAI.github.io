/* Planet Guard — an original side-scrolling arcade shooter.
 * Plain HTML5 Canvas + JavaScript, no dependencies.
 * Stage 1: ship flight, laser, smart bomb charges, world, controls.
 */
'use strict';
(() => {
  // =====================================================================
  // Config
  // =====================================================================
  const H = 540;                 // logical height (fixed)
  let W = 960;                   // logical width adapts to screen aspect (720..1280)
  const HUD_H = 72;              // top band for score + radar
  const WORLD_W = 8192;          // wrap-around world width
  const GROUND_TOP = H - 120;    // highest mountain peak
  const GROUND_BOTTOM = H - 22;  // lowest valley

  const SHIP = {
    ACCEL: 1150, MAX_VX: 720,
    DRAG_COAST: 1.4, DRAG_THRUST: 0.35,
    // Below LOW_THRUST the ship ramps up steadily to MAX_VX instead of using
    // ACCEL/drag: 0.25 thrust takes LOW_TIME seconds, 0.1 takes 4x as long.
    LOW_THRUST: 0.25, LOW_TIME: 6, LOW_EXP: Math.log(4) / Math.log(2.5),
    VSPEED: 340,
    MIN_Y: HUD_H + 18, MAX_Y: H - 34,
  };
  const LASER = { SPEED: 2400, TAIL_DELAY: 0.08, TAIL_SPEED: 2900, MAX_LEN: 520, COOLDOWN: 0.14 };
  const LANDER = {
    SPEED: 70, VSPEED: 70, POINTS: 150, SHOT_SPEED: 230,
    SEEK_SPEED: 95, DESCEND: 70, ASCEND: 38,   // abduction behavior
  };
  const MUTANT = { SPEED: 210, VSPEED: 150, POINTS: 150, SHOT_SPEED: 280 };
  const HUMANOID = {
    COUNT: 10, WALK: 14,
    GRAVITY: 150, MAX_FALL: 190,
    SAFE_FALL: 150,               // a drop taller than this is fatal
    CATCH_PTS: 500, RETURN_PTS: 500, SAFE_PTS: 250,
  };
  const RESUPPLY_EVERY = 5;       // colonists topped up every Nth wave
  const SPAWN_WARP = 0.9;        // seconds an enemy takes to materialize (harmless meanwhile)
  const EXTRA_LIFE_EVERY = 10000;
  const START_LIVES = 3;
  const START_BOMBS = 3;
  const MAX_BOMBS = 9;
  const HISCORE_KEY = 'planetGuard.hiscore';

  // =====================================================================
  // Helpers
  // =====================================================================
  const mod = (a, n) => ((a % n) + n) % n;
  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const rand = (lo, hi) => lo + Math.random() * (hi - lo);
  /** Shortest signed distance from world x `a` to world x `b` (wrap-aware). */
  const wrapDX = (a, b) => { let d = mod(b - a, WORLD_W); if (d > WORLD_W / 2) d -= WORLD_W; return d; };

  // =====================================================================
  // Canvas + scaling
  // =====================================================================
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  function resize() {
    const vw = window.innerWidth, vh = window.innerHeight;
    // Height is fixed at 540 logical units; width follows the screen's aspect
    // ratio (clamped) so 4:3 iPads and 16:9/ultrawide monitors both fill nicely.
    W = Math.round(clamp(H * (vw / vh), 720, 1280));
    const scale = Math.min(vw / W, vh / H);
    const cw = Math.floor(W * scale), ch = Math.floor(H * scale);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = cw + 'px';
    canvas.style.height = ch + 'px';
    canvas.style.left = Math.floor((vw - cw) / 2) + 'px';
    canvas.style.top = Math.floor((vh - ch) / 2) + 'px';
    canvas.width = Math.round(cw * dpr);
    canvas.height = Math.round(ch * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  }
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  resize();

  // =====================================================================
  // Sound (Web Audio, synthesized — no files)
  // =====================================================================
  const sfx = (() => {
    let ac = null, master = null, noiseBuf = null, muted = false;

    function unlock() {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        ac = new AC();
        master = ac.createGain();
        master.gain.value = 0.35;
        master.connect(ac.destination);
        noiseBuf = ac.createBuffer(1, ac.sampleRate * 1.5, ac.sampleRate);
        const d = noiseBuf.getChannelData(0);
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      }
      if (ac.state === 'suspended') ac.resume();
    }
    const ready = () => ac && !muted && ac.state === 'running';

    function tone(type, f0, f1, dur, vol, delay = 0) {
      if (!ready()) return;
      const t = ac.currentTime + delay;
      const o = ac.createOscillator(), g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(master);
      o.start(t); o.stop(t + dur + 0.02);
    }
    function noise(dur, vol, freq0, freq1, delay = 0) {
      if (!ready()) return;
      const t = ac.currentTime + delay;
      const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = noiseBuf;
      f.type = 'lowpass';
      f.frequency.setValueAtTime(freq0, t);
      f.frequency.exponentialRampToValueAtTime(Math.max(20, freq1), t + dur);
      g.gain.setValueAtTime(vol, t);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      s.connect(f); f.connect(g); g.connect(master);
      s.start(t); s.stop(t + dur + 0.02);
    }

    return {
      unlock,
      toggleMute() { muted = !muted; return muted; },
      get muted() { return muted; },
      laser() { tone('square', 1700, 240, 0.11, 0.14); tone('sawtooth', 900, 120, 0.09, 0.07); },
      bomb() { noise(1.1, 0.9, 3000, 60); tone('sawtooth', 160, 25, 0.9, 0.35); },
      click() { tone('triangle', 660, 990, 0.08, 0.15); },
      explode() { noise(0.45, 0.5, 2400, 80); tone('square', 220, 40, 0.3, 0.10); },
      enemyShot() { tone('triangle', 900, 1400, 0.07, 0.05); },
      playerDie() {
        noise(1.6, 0.9, 1800, 40);
        tone('sawtooth', 600, 30, 1.4, 0.28);
        tone('square', 300, 20, 1.6, 0.14, 0.1);
      },
      waveStart() { [440, 554, 659, 880].forEach((f, i) => tone('square', f, f, 0.12, 0.07, i * 0.1)); },
      waveClear() { [880, 659, 784, 1046].forEach((f, i) => tone('triangle', f, f, 0.16, 0.12, i * 0.12)); },
      abduct() {
        for (let i = 0; i < 3; i++) {
          tone('square', 520, 780, 0.12, 0.06, i * 0.24);
          tone('square', 780, 520, 0.12, 0.06, i * 0.24 + 0.12);
        }
      },
      mutate() { tone('sawtooth', 1200, 80, 0.6, 0.18); noise(0.4, 0.3, 4000, 300); },
      catchHuman() { tone('triangle', 500, 1500, 0.18, 0.15); },
      rescue() { [784, 988, 1175, 1568].forEach((f, i) => tone('square', f, f, 0.09, 0.08, i * 0.07)); },
      humanDie() { tone('square', 300, 60, 0.35, 0.15); noise(0.2, 0.2, 1500, 200); },
      colonyLost() {
        noise(2.5, 1.0, 1200, 30);
        tone('sawtooth', 120, 20, 2.4, 0.4);
        tone('square', 90, 15, 2.6, 0.25, 0.2);
      },
      extraLife() { [660, 880, 1100, 1320, 1760].forEach((f, i) => tone('triangle', f, f, 0.1, 0.12, i * 0.08)); },
    };
  })();

  // =====================================================================
  // Input: keyboard, touch, gamepad → one unified control state
  // =====================================================================
  const keys = Object.create(null);
  const queued = new Set();   // one-shot events this frame: start, pause, bomb, reverse, mute

  window.addEventListener('keydown', (e) => {
    sfx.unlock();
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    keys[e.code] = true;
    if (e.repeat) return;
    switch (e.code) {
      case 'KeyB': queued.add('bomb'); break;
      case 'KeyP': case 'Escape': queued.add('pause'); break;
      case 'Space': case 'Enter': queued.add('start'); break;
      case 'KeyM': queued.add('mute'); break;
    }
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; });
  window.addEventListener('mousedown', () => sfx.unlock());

  // ---- Touch ----
  const touch = { x: 0, y: 0, fire: false };
  const touchUI = document.getElementById('touch');
  const padEl = document.getElementById('pad');
  const knobEl = document.getElementById('knob');
  let padId = null;

  function showTouchUI() {
    touchUI.classList.remove('hidden');
    document.body.classList.add('touch');
  }
  if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) showTouchUI();

  function updatePad(t) {
    const r = padEl.getBoundingClientRect();
    const rad = r.width / 2;
    let dx = (t.clientX - (r.left + rad)) / rad;
    let dy = (t.clientY - (r.top + rad)) / rad;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    touch.x = dx; touch.y = dy;
    knobEl.style.transform = `translate(${dx * rad * 0.6}px, ${dy * rad * 0.6}px)`;
  }
  function releasePad() {
    padId = null; touch.x = 0; touch.y = 0;
    knobEl.style.transform = '';
  }
  padEl.addEventListener('touchstart', (e) => {
    e.preventDefault(); sfx.unlock();
    const t = e.changedTouches[0];
    padId = t.identifier; updatePad(t);
  }, { passive: false });
  window.addEventListener('touchmove', (e) => {
    for (const t of e.changedTouches) if (t.identifier === padId) updatePad(t);
    e.preventDefault();
  }, { passive: false });
  const padEnd = (e) => { for (const t of e.changedTouches) if (t.identifier === padId) releasePad(); };
  window.addEventListener('touchend', padEnd);
  window.addEventListener('touchcancel', padEnd);

  function bindButton(id, onDown, onUp) {
    const el = document.getElementById(id);
    el.addEventListener('touchstart', (e) => {
      e.preventDefault(); sfx.unlock();
      el.classList.add('active'); onDown();
    }, { passive: false });
    const up = (e) => { e.preventDefault(); el.classList.remove('active'); if (onUp) onUp(); };
    el.addEventListener('touchend', up, { passive: false });
    el.addEventListener('touchcancel', up, { passive: false });
  }
  bindButton('btn-fire', () => { touch.fire = true; queued.add('start'); }, () => { touch.fire = false; });
  bindButton('btn-bomb', () => queued.add('bomb'));
  bindButton('btn-pause', () => queued.add('pause'));

  // Any touch reveals the controls (e.g. touchscreen laptops); tapping the
  // game area starts / resumes.
  document.addEventListener('touchstart', (e) => {
    showTouchUI(); sfx.unlock();
    if (e.target === canvas) { e.preventDefault(); queued.add('start'); }
  }, { passive: false });
  document.addEventListener('gesturestart', (e) => e.preventDefault());

  // ---- Gamepad ----
  // Standard mapping: 0=A 1=B 2=X 3=Y 7=RT 9=Start 12-15=D-pad
  // What the right trigger does: 'fire' or 'thrust'.
  const RT_MODE = 'fire';
  const pad = { x: 0, y: 0, thrust: 0, fire: false };
  let prevButtons = [];
  function pollGamepad() {
    pad.x = 0; pad.y = 0; pad.thrust = 0; pad.fire = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = null;
    for (const p of pads) if (p && p.connected) { gp = p; break; }
    if (!gp) { prevButtons = []; return; }

    const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
    const val = (i) => (gp.buttons[i] ? gp.buttons[i].value : 0);
    const edge = (i) => btn(i) && !prevButtons[i];

    // Left stick. Sideways only counts when it's past a 50% dead zone AND the
    // stick is pointed more sideways than up/down — so drifting a little to one
    // side while climbing or diving doesn't turn or thrust the ship.
    const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
    const X_DEAD = 0.5;
    const sideways = Math.abs(ax) > X_DEAD && Math.abs(ax) > Math.abs(ay) * 0.8;
    pad.x = sideways ? Math.sign(ax) : 0;
    let stickThrust = sideways ? Math.min(1, (Math.abs(ax) - X_DEAD) / (1 - X_DEAD) + 0.1) : 0;
    pad.y = Math.abs(ay) > 0.25 ? ay : 0;
    if (btn(14)) { pad.x = -1; stickThrust = 1; }
    if (btn(15)) { pad.x = 1; stickThrust = 1; }
    if (btn(12)) pad.y = -1;
    if (btn(13)) pad.y = 1;
    const rt = val(7) > 0.08 ? val(7) : 0;
    if (RT_MODE === 'thrust') {
      // RT thrusts the way the ship faces; the stick/D-pad also thrust sideways.
      pad.thrust = Math.max(stickThrust, rt);
      pad.fire = btn(0);
    } else {
      // RT fires (like A); thrust comes from the stick/D-pad only.
      pad.thrust = stickThrust;
      pad.fire = btn(0) || rt > 0.3;
    }

    if (edge(0)) queued.add('start');
    if (edge(1)) queued.add('bomb');
    if (edge(2)) queued.add('reverse');
    if (edge(9)) { queued.add('start'); queued.add('pause'); }

    prevButtons = gp.buttons.map((b) => b.pressed);
  }

  /** Merge all input sources. ix/iy in -1..1, thrust 0..1. */
  function readControls() {
    let ix = 0, iy = 0;
    if (keys.ArrowLeft || keys.KeyA) ix -= 1;
    if (keys.ArrowRight || keys.KeyD) ix += 1;
    if (keys.ArrowUp || keys.KeyW) iy -= 1;
    if (keys.ArrowDown || keys.KeyS) iy += 1;
    if (Math.abs(touch.x) > 0.3) ix += touch.x;
    if (Math.abs(touch.y) > 0.25) iy += touch.y;
    ix = clamp(ix, -1, 1);

    // Keyboard / touch: pushing left/right faces that way AND thrusts.
    const moveThrust = Math.abs(ix) > 0.3 ? Math.min(1, Math.abs(ix) * 1.25) : 0;
    // Gamepad: pad.thrust already combines RT and the filtered stick/D-pad.
    const thrust = Math.max(moveThrust, pad.thrust);

    ix = clamp(ix + pad.x, -1, 1);
    iy = clamp(iy + pad.y, -1, 1);
    const fire = !!(keys.Space || touch.fire || pad.fire);
    return { ix, iy, thrust, fire };
  }

  // =====================================================================
  // World: terrain + stars
  // =====================================================================
  const TERRAIN_STEP = 16;
  const terrain = new Float32Array(WORLD_W / TERRAIN_STEP);

  function genTerrain() {
    const n = terrain.length;
    // Integer harmonics of the world width guarantee a seamless wrap.
    const waves = [[3, 1], [7, 0.6], [13, 0.4], [29, 0.22], [53, 0.12]]
      .map(([k, a]) => ({ k, a, p: Math.random() * Math.PI * 2 }));
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) {
      let v = 0;
      for (const w of waves) v += Math.sin((i / n) * Math.PI * 2 * w.k + w.p) * w.a;
      v += (Math.random() - 0.5) * 0.12;  // a little jaggedness
      terrain[i] = v;
      if (v < lo) lo = v;
      if (v > hi) hi = v;
    }
    for (let i = 0; i < n; i++) {
      const t = (terrain[i] - lo) / (hi - lo);
      terrain[i] = GROUND_BOTTOM - t * (GROUND_BOTTOM - GROUND_TOP);
    }
  }
  function groundY(x) {
    const fx = mod(x, WORLD_W) / TERRAIN_STEP;
    const i = Math.floor(fx), f = fx - i;
    const a = terrain[i % terrain.length], b = terrain[(i + 1) % terrain.length];
    return a + (b - a) * f;
  }

  const stars = [];
  function genStars() {
    stars.length = 0;
    for (let i = 0; i < 140; i++) {
      const depth = Math.random();
      stars.push({
        x: Math.random() * 4096,
        y: rand(HUD_H + 4, GROUND_BOTTOM),
        depth: 0.05 + depth * 0.35,                 // parallax factor
        size: depth > 0.85 ? 2 : 1,
        tw: Math.random() * Math.PI * 2,
        hue: [200, 220, 50, 0, 280][i % 5],
      });
    }
  }

  // =====================================================================
  // Game state
  // =====================================================================
  const game = {
    state: 'title',          // title | playing | paused | gameover
    time: 0,
    score: 0,
    hiscore: 0,
    lives: START_LIVES,      // ships remaining, including the one in play
    bombs: START_BOMBS,
    wave: 1,
    toSpawn: 0,              // enemies still to arrive this wave
    spawnTimer: 0,
    waveDone: false,
    nextWaveTimer: 0,
    banner: '', bannerSub: '', bannerTimer: 0,
    overTimer: 0,
    colonyLost: false,       // all colonists gone: planet destroyed, landers become mutants
    flash: 0,                // smart-bomb screen flash timer
    shake: 0,
  };
  try { game.hiscore = parseInt(localStorage.getItem(HISCORE_KEY), 10) || 0; } catch (_) { /* private mode */ }

  let camX = 0;              // world x at the left edge of the screen
  const ship = {
    x: 0, y: 300, vx: 0, vy: 0, facing: 1, camOff: 300, fireCd: 0, thrust: 0,
    dead: false, deathTimer: 0, invuln: 0,
  };
  const lasers = [];
  const particles = [];
  const enemies = [];
  const enemyShots = [];
  const humanoids = [];
  const popups = [];         // floating score text

  /** Convert a world x to screen x (wrap-aware; things just left of the view go negative). */
  function toScreenX(wx) {
    let d = mod(wx - camX, WORLD_W);
    if (d > WORLD_W - 400) d -= WORLD_W;
    return d;
  }
  const onScreen = (wx, margin = 20) => { const sx = toScreenX(wx); return sx > -margin && sx < W + margin; };

  function startGame() {
    sfx.click();
    game.state = 'playing';
    game.score = 0;
    game.lives = START_LIVES;
    game.bombs = START_BOMBS;
    genTerrain();
    ship.x = 0; ship.y = (HUD_H + GROUND_TOP) / 2;
    ship.vx = 0; ship.vy = 0; ship.facing = 1;
    ship.camOff = W * 0.28;
    ship.dead = false; ship.invuln = 1.5;
    camX = mod(ship.x - ship.camOff, WORLD_W);
    lasers.length = 0;
    particles.length = 0;
    enemies.length = 0;
    enemyShots.length = 0;
    humanoids.length = 0;
    popups.length = 0;
    game.colonyLost = false;
    topUpHumanoids();
    startWave(1);
  }

  function popup(x, y, text, color = '#ffd34d') {
    popups.push({ x, y, text, color, life: 1.2 });
  }

  function showBanner(text, sub = '', time = 2.2) {
    game.banner = text; game.bannerSub = sub; game.bannerTimer = time;
  }

  function addScore(n) {
    const before = game.score;
    game.score += n;
    if (Math.floor(game.score / EXTRA_LIFE_EVERY) > Math.floor(before / EXTRA_LIFE_EVERY)) {
      game.lives++;
      game.bombs = Math.min(MAX_BOMBS, game.bombs + 1);
      sfx.extraLife();
      showBanner('BONUS SHIP', '+1 life  +1 smart bomb', 1.8);
    }
    if (game.score > game.hiscore) {
      game.hiscore = game.score;
      try { localStorage.setItem(HISCORE_KEY, String(game.hiscore)); } catch (_) { /* ignore */ }
    }
  }

  // =====================================================================
  // Particles
  // =====================================================================
  function spawnParticle(x, y, vx, vy, life, color, size = 2, drag = 0) {
    particles.push({ x, y, vx, vy, life, max: life, color, size, drag });
  }
  function explode(x, y, colors, count = 28, speed = 240) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = speed * (0.25 + Math.random() * 0.75);
      spawnParticle(x, y, Math.cos(a) * s, Math.sin(a) * s,
        rand(0.4, 1.0), colors[i % colors.length], rand(2, 4), 1.6);
    }
  }
  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life -= dt;
      if (p.life <= 0) { particles[i] = particles[particles.length - 1]; particles.pop(); continue; }
      if (p.drag) { const k = 1 - p.drag * dt; p.vx *= k; p.vy *= k; }
      p.x = mod(p.x + p.vx * dt, WORLD_W);
      p.y += p.vy * dt;
    }
  }

  // =====================================================================
  // Player actions
  // =====================================================================
  function fireLaser() {
    lasers.push({
      x: mod(ship.x + ship.facing * 24, WORLD_W),
      y: ship.y + 2,
      dir: ship.facing,
      head: 0, tail: 0, life: 0,
      hue: (game.time * 500) % 360,
    });
    sfx.laser();
  }

  function smartBomb() {
    if (game.bombs <= 0) return;
    game.bombs--;
    game.flash = 0.35;
    game.shake = 0.3;
    sfx.bomb();
    for (const e of enemies) if (!e.dead && e.warp <= 0 && onScreen(e.x)) killEnemy(e);
    enemyShots.length = 0;
  }

  function killShip() {
    ship.dead = true;
    ship.deathTimer = 2.4;
    ship.thrust = 0;
    game.lives--;
    game.shake = 0.6;
    sfx.playerDie();
    explode(ship.x, ship.y, ['#ffffff', '#e6ecff', '#39e6ff', '#ff4d6d', '#ffb347'], 70, 380);
    lasers.length = 0;
    // A colonist being carried by the ship is dropped.
    for (const h of humanoids) if (h.state === 'caught') dropHumanoid(h);
  }

  function respawnShip() {
    ship.dead = false;
    ship.invuln = 2.5;
    ship.vx = 0; ship.vy = 0;
    enemyShots.length = 0;
  }

  // =====================================================================
  // Waves + enemies
  // =====================================================================
  // Wave 1 runs 20% slower (movement, shot speed and fire rate) as a warm-up.
  const easeMul = () => (game.wave === 1 ? 0.8 : 1);
  const speedMul = () => Math.min(2.2, 1 + 0.12 * (game.wave - 1)) * easeMul();

  function startWave(n) {
    game.wave = n;
    game.toSpawn = Math.min(8 + n * 2, 32);
    game.spawnTimer = 3;
    game.waveDone = false;
    let sub = n === 1 ? 'Defend the colonists!' : '';
    if (n > 1 && n % RESUPPLY_EVERY === 0) {
      const wasLost = game.colonyLost;
      game.colonyLost = false;
      topUpHumanoids();
      sub = wasLost ? 'Planet restored · colonists resupplied' : 'Colonists resupplied';
    }
    showBanner('WAVE ' + n, sub);
    sfx.waveStart();
    const first = Math.min(5, game.toSpawn);
    for (let i = 0; i < first; i++) spawnLander();
  }

  function spawnLander() {
    game.toSpawn--;
    // Arrive somewhere off-screen, away from the player.
    const x = mod(ship.x + rand(W * 0.8, WORLD_W - W * 0.8), WORLD_W);
    const dir = Math.random() < 0.5 ? -1 : 1;
    enemies.push({
      type: game.colonyLost ? 'mutant' : 'lander',
      mode: 'wander',
      x, y: rand(HUD_H + 30, HUD_H + 130),
      vx: dir * LANDER.SPEED * rand(0.8, 1.2) * speedMul(), vy: 0,
      targetY: rand(HUD_H + 60, GROUND_TOP - 40), retarget: rand(1, 3),
      seekDelay: rand(3, 10) / speedMul(),   // time before it hunts a colonist
      target: null,
      fireCd: rand(1.5, 3.5),
      warp: SPAWN_WARP, anim: Math.random() * 10, seed: Math.random() * 10, dead: false,
    });
  }

  function killEnemy(e) {
    if (e.dead) return;
    e.dead = true;
    releaseTarget(e);
    if (e.type === 'mutant') {
      addScore(MUTANT.POINTS);
      explode(e.x, e.y, ['#ff3ad1', '#a14dff', '#ffffff', '#ff8af0']);
    } else {
      addScore(LANDER.POINTS);
      explode(e.x, e.y, ['#4be36a', '#b6ff9e', '#ffe066', '#ffffff']);
    }
    sfx.explode();
  }

  /** Lander lets go of its colonist (dropping it if carried) and forgets it. */
  function releaseTarget(e) {
    const h = e.target;
    e.target = null;
    if (!h) return;
    if (h.targetedBy === e) h.targetedBy = null;
    if (h.state === 'carried' && h.carrier === e) dropHumanoid(h);
  }

  function turnMutant(e) {
    releaseTarget(e);
    e.type = 'mutant';
    e.mode = null;
    e.vx = 0; e.vy = 0;
  }

  // =====================================================================
  // Humanoids (colonists)
  // =====================================================================
  function topUpHumanoids() {
    for (let i = humanoids.length - 1; i >= 0; i--) if (humanoids[i].dead) humanoids.splice(i, 1);
    while (humanoids.length < HUMANOID.COUNT) {
      const x = Math.random() * WORLD_W;
      humanoids.push({
        x, y: groundY(x),
        vx: (Math.random() < 0.5 ? -1 : 1) * HUMANOID.WALK * rand(0.6, 1.2),
        vy: 0, state: 'walk', fallStartY: 0,
        targetedBy: null, carrier: null,
        turn: rand(2, 8), anim: Math.random() * 10, dead: false,
      });
    }
  }
  const aliveHumanoids = () => humanoids.reduce((n, h) => n + (h.dead ? 0 : 1), 0);

  function dropHumanoid(h) {
    h.state = 'falling';
    h.carrier = null;
    h.targetedBy = null;
    h.vy = 0;
    h.fallStartY = h.y;
  }

  function killHumanoid(h) {
    if (h.dead) return;
    h.dead = true;
    explode(h.x, h.y - 6, ['#ffcc33', '#ffffff', '#ff6a3d'], 14, 140);
    sfx.humanDie();
    checkColony();
  }

  /** Every colonist gone: the planet is destroyed and all landers turn mutant. */
  function checkColony() {
    if (game.colonyLost || aliveHumanoids() > 0) return;
    game.colonyLost = true;
    for (const e of enemies) if (!e.dead && e.type === 'lander') turnMutant(e);
    game.flash = 0.6;
    game.shake = 1.2;
    sfx.colonyLost();
    showBanner('COLONY LOST', `The planet is overrun until wave ${Math.ceil((game.wave + 1) / RESUPPLY_EVERY) * RESUPPLY_EVERY}`, 3.5);
    for (let i = 0; i < 6; i++) {
      explode(mod(camX + rand(0, W), WORLD_W), rand(GROUND_TOP, H - 10),
        ['#ff9a3c', '#ff5a36', '#ffd34d', '#3a1640'], 30, 300);
    }
  }

  function updateHumanoids(dt) {
    for (let i = humanoids.length - 1; i >= 0; i--) {
      const h = humanoids[i];
      if (h.dead) { humanoids.splice(i, 1); continue; }
      h.anim += dt;
      switch (h.state) {
        case 'walk': {
          // Stand still while a lander is coming down on top of you.
          if (h.targetedBy && h.targetedBy.mode === 'descend') break;
          h.turn -= dt;
          if (h.turn <= 0) { h.vx = -h.vx; h.turn = rand(3, 9); }
          h.x = mod(h.x + h.vx * dt, WORLD_W);
          h.y = groundY(h.x);
          break;
        }
        case 'carried':
          if (h.carrier) { h.x = h.carrier.x; h.y = h.carrier.y + 26; }
          break;
        case 'falling': {
          h.vy = Math.min(HUMANOID.MAX_FALL, h.vy + HUMANOID.GRAVITY * dt);
          h.y += h.vy * dt;
          if (!ship.dead && Math.abs(wrapDX(ship.x, h.x)) < 20 && Math.abs(ship.y + 10 - h.y) < 20) {
            h.state = 'caught';
            addScore(HUMANOID.CATCH_PTS);
            popup(h.x, h.y - 20, '+' + HUMANOID.CATCH_PTS);
            sfx.catchHuman();
            break;
          }
          const gy = groundY(h.x);
          if (h.y >= gy) {
            h.y = gy;
            if (gy - h.fallStartY > HUMANOID.SAFE_FALL) {
              killHumanoid(h);
            } else {
              h.state = 'walk';
              addScore(HUMANOID.SAFE_PTS);
              popup(h.x, h.y - 20, '+' + HUMANOID.SAFE_PTS);
            }
          }
          break;
        }
        case 'caught': {
          h.x = ship.x;
          h.y = ship.y + 20;
          const gy = groundY(h.x);
          if (h.y >= gy - 4) {           // ship flew low enough to set them down
            h.y = gy;
            h.state = 'walk';
            addScore(HUMANOID.RETURN_PTS);
            popup(h.x, h.y - 24, 'SAVED +' + HUMANOID.RETURN_PTS, '#7dffb0');
            sfx.rescue();
          }
          break;
        }
      }
    }
  }

  function updatePopups(dt) {
    for (let i = popups.length - 1; i >= 0; i--) {
      const p = popups[i];
      p.life -= dt;
      p.y -= 30 * dt;
      if (p.life <= 0) popups.splice(i, 1);
    }
  }

  function updateSpawning(dt) {
    if (game.toSpawn <= 0) return;
    game.spawnTimer -= dt;
    if (game.spawnTimer <= 0) {
      const batch = Math.min(game.toSpawn, 3);
      for (let i = 0; i < batch; i++) spawnLander();
      game.spawnTimer = Math.max(3, 7 - game.wave * 0.4);
    }
  }

  function updateEnemies(dt) {
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      if (e.dead) { enemies.splice(i, 1); continue; }
      e.anim += dt;
      if (e.warp > 0) { e.warp -= dt; continue; }
      if (e.type === 'lander') updateLander(e, dt);
      else updateMutant(e, dt);
    }
  }

  /** Closest free colonist walking on the ground, if any. */
  function pickTarget(e) {
    let best = null, bestD = Infinity;
    for (const h of humanoids) {
      if (h.dead || h.state !== 'walk' || h.targetedBy) continue;
      const d = Math.abs(wrapDX(e.x, h.x));
      if (d < bestD) { bestD = d; best = h; }
    }
    return best;
  }

  function updateLander(e, dt) {
    const h = e.target;
    // Lost the colonist (shot, caught, grabbed by another...)? Go back to wandering.
    const lostTarget =
      ((e.mode === 'seek' || e.mode === 'descend') &&
        (!h || h.dead || h.state !== 'walk' || h.targetedBy !== e)) ||
      (e.mode === 'ascend' && (!h || h.dead || h.state !== 'carried' || h.carrier !== e));
    if (lostTarget) {
      releaseTarget(e);
      e.mode = 'wander';
      e.seekDelay = rand(1, 3);
      e.vx = (Math.random() < 0.5 ? -1 : 1) * LANDER.SPEED * speedMul();
    }

    switch (e.mode) {
      case 'wander': {
        const gy = groundY(e.x);
        e.retarget -= dt;
        if (e.retarget <= 0) {
          e.targetY = rand(HUD_H + 40, gy - 50);
          e.retarget = rand(1.5, 4);
          if (Math.random() < 0.2) e.vx = -e.vx;
        }
        const want = clamp((e.targetY - e.y) / 40, -1, 1) * LANDER.VSPEED * easeMul();
        e.vy += (want - e.vy) * Math.min(1, 2 * dt);
        e.x = mod(e.x + e.vx * dt, WORLD_W);
        e.y = clamp(e.y + e.vy * dt, HUD_H + 20, gy - 20);

        e.seekDelay -= dt;
        if (e.seekDelay <= 0) {
          const t = pickTarget(e);
          if (t) { e.target = t; t.targetedBy = e; e.mode = 'seek'; }
          else e.seekDelay = rand(2, 5);
        }
        break;
      }
      case 'seek': {
        // Cruise toward the colonist at low altitude.
        const dx = wrapDX(e.x, h.x);
        const step = LANDER.SEEK_SPEED * speedMul() * dt;
        e.x = mod(e.x + clamp(dx, -step, step), WORLD_W);
        const hoverY = groundY(e.x) - 80;
        e.y += clamp(hoverY - e.y, -LANDER.VSPEED * dt, LANDER.VSPEED * dt);
        if (Math.abs(dx) < 4) e.mode = 'descend';
        break;
      }
      case 'descend': {
        const dx = wrapDX(e.x, h.x);
        e.x = mod(e.x + clamp(dx, -60 * dt, 60 * dt), WORLD_W);
        e.y += LANDER.DESCEND * easeMul() * dt;
        if (e.y >= h.y - 26) {
          e.y = h.y - 26;
          e.mode = 'ascend';
          h.state = 'carried';
          h.carrier = e;
          if (onScreen(e.x, 200)) sfx.abduct();
        }
        break;
      }
      case 'ascend': {
        e.y -= LANDER.ASCEND * speedMul() * dt;
        e.x = mod(e.x + Math.sin(e.anim * 2) * 12 * dt, WORLD_W);
        if (e.y <= HUD_H + 22) {
          // Made it to the top: the colonist is lost and the lander mutates.
          const victim = e.target;
          turnMutant(e);
          if (victim) killHumanoid(victim);
          if (onScreen(e.x, 100)) sfx.mutate();
        }
        break;
      }
    }
    enemyFire(e, dt);
  }

  /** Mutants hunt the player fast and erratically. */
  function updateMutant(e, dt) {
    const sp = MUTANT.SPEED * speedMul();
    if (!ship.dead) {
      const dx = wrapDX(e.x, ship.x);
      e.vx += (Math.sign(dx) * sp - e.vx) * Math.min(1, 1.5 * dt);
      const ty = ship.y + Math.sin(e.anim * 3 + e.seed) * 60;
      const wantVy = clamp((ty - e.y) / 30, -1, 1) * MUTANT.VSPEED * easeMul();
      e.vy += (wantVy - e.vy) * Math.min(1, 3 * dt);
    }
    e.x = mod(e.x + e.vx * dt + rand(-1.5, 1.5), WORLD_W);
    e.y = clamp(e.y + e.vy * dt + rand(-1.5, 1.5), HUD_H + 16, H - 20);
    enemyFire(e, dt);
  }

  function enemyFire(e, dt) {
    const mutant = e.type === 'mutant';
    e.fireCd -= dt;
    if (e.fireCd > 0) return;
    e.fireCd = rand(1.4, 3.2) * (mutant ? 0.6 : 1) / ((1 + 0.1 * (game.wave - 1)) * easeMul());
    if (ship.dead || !onScreen(e.x, -30)) return;
    const dx = wrapDX(e.x, ship.x), dy = ship.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 60) return;
    const sp = (mutant ? MUTANT.SHOT_SPEED : LANDER.SHOT_SPEED) * (1 + 0.06 * (game.wave - 1)) * easeMul();
    // Lead the target a little, so standing still isn't safe and moving isn't hopeless.
    const tx = dx + ship.vx * (d / sp) * 0.5;
    const dd = Math.hypot(tx, dy);
    enemyShots.push({ x: e.x, y: e.y, vx: (tx / dd) * sp, vy: (dy / dd) * sp, life: 3 });
    sfx.enemyShot();
  }

  function updateEnemyShots(dt) {
    for (let i = enemyShots.length - 1; i >= 0; i--) {
      const s = enemyShots[i];
      s.life -= dt;
      s.x = mod(s.x + s.vx * dt, WORLD_W);
      s.y += s.vy * dt;
      if (s.life <= 0 || s.y < HUD_H || s.y > H) enemyShots.splice(i, 1);
    }
  }

  function checkShipCollisions() {
    if (ship.dead || ship.invuln > 0) return;
    for (const e of enemies) {
      if (e.dead || e.warp > 0) continue;
      if (Math.abs(wrapDX(ship.x, e.x)) < 20 && Math.abs(e.y - ship.y) < 14) {
        killEnemy(e);
        killShip();
        return;
      }
    }
    for (let i = enemyShots.length - 1; i >= 0; i--) {
      const s = enemyShots[i];
      if (Math.abs(wrapDX(ship.x, s.x)) < 16 && Math.abs(s.y - ship.y) < 8) {
        enemyShots.splice(i, 1);
        killShip();
        return;
      }
    }
  }

  function updateWaveProgress(dt) {
    if (!game.waveDone && game.toSpawn <= 0 && enemies.length === 0) {
      game.waveDone = true;
      game.nextWaveTimer = 3.5;
      // Bonus for every colonist still alive: 100 x wave (max 500 each).
      const alive = aliveHumanoids();
      const each = 100 * Math.min(game.wave, 5);
      const bonus = alive * each;
      if (bonus) addScore(bonus);
      game.bombs = Math.min(MAX_BOMBS, game.bombs + 1);
      showBanner(`WAVE ${game.wave} CLEARED`,
        alive ? `${alive} colonists x ${each} = ${bonus}   +1 smart bomb` : 'No colonists left   +1 smart bomb', 3.5);
      sfx.waveClear();
    }
    if (game.waveDone && !ship.dead) {
      game.nextWaveTimer -= dt;
      if (game.nextWaveTimer <= 0) startWave(game.wave + 1);
    }
  }

  // =====================================================================
  // Update
  // =====================================================================
  function update(dt) {
    game.time += dt;
    if (queued.has('mute')) sfx.toggleMute();

    switch (game.state) {
      case 'title':
        camX = mod(camX + 70 * dt, WORLD_W);
        if (queued.has('start')) startGame();
        break;
      case 'playing':
        if (queued.has('pause')) { game.state = 'paused'; break; }
        updatePlay(dt);
        break;
      case 'paused':
        if (queued.has('pause') || queued.has('start')) game.state = 'playing';
        break;
      case 'gameover':
        game.overTimer += dt;
        updateEnemies(dt);
        updateEnemyShots(dt);
        updateHumanoids(dt);
        updatePopups(dt);
        if (game.overTimer > 1.5 && queued.has('start')) startGame();
        break;
    }
    if (game.bannerTimer > 0) game.bannerTimer -= dt;
    if (game.state !== 'paused') updateParticles(dt);
    if (game.flash > 0) game.flash -= dt;
    if (game.shake > 0) game.shake -= dt;
  }

  function updatePlay(dt) {
    if (!ship.dead) {
      updateShip(dt);
    } else {
      ship.deathTimer -= dt;
      if (ship.deathTimer <= 0) {
        if (game.lives > 0) respawnShip();
        else { game.state = 'gameover'; game.overTimer = 0; }
      }
    }
    updateLasers(dt);
    updateSpawning(dt);
    updateEnemies(dt);
    updateEnemyShots(dt);
    updateHumanoids(dt);
    updatePopups(dt);
    checkShipCollisions();
    updateWaveProgress(dt);
  }

  function updateShip(dt) {
    const c = readControls();
    if (ship.invuln > 0) ship.invuln -= dt;

    // ---- Facing ----
    if (queued.has('reverse')) ship.facing *= -1;
    if (c.ix < -0.3) ship.facing = -1;
    else if (c.ix > 0.3) ship.facing = 1;

    // ---- Horizontal momentum ----
    ship.thrust = c.thrust;
    if (c.thrust > 0 && c.thrust < SHIP.LOW_THRUST) {
      // Gentle thrust: steady ramp, 0.25 -> 6 s to MAX_VX, 0.1 -> 24 s.
      const t = SHIP.LOW_TIME * Math.pow(SHIP.LOW_THRUST / c.thrust, SHIP.LOW_EXP);
      ship.vx += ship.facing * (SHIP.MAX_VX / t) * dt;
      // Still brake normally if moving against the way the ship faces.
      if (ship.vx * ship.facing < 0) ship.vx -= ship.vx * SHIP.DRAG_THRUST * dt;
    } else {
      if (c.thrust > 0) ship.vx += ship.facing * SHIP.ACCEL * c.thrust * dt;
      ship.vx -= ship.vx * (c.thrust > 0 ? SHIP.DRAG_THRUST : SHIP.DRAG_COAST) * dt;
    }
    ship.vx = clamp(ship.vx, -SHIP.MAX_VX, SHIP.MAX_VX);
    if (Math.abs(ship.vx) < 2 && c.thrust === 0) ship.vx = 0;
    ship.x = mod(ship.x + ship.vx * dt, WORLD_W);

    // ---- Vertical (direct but smoothed) ----
    const targetVy = c.iy * SHIP.VSPEED;
    ship.vy += (targetVy - ship.vy) * Math.min(1, 14 * dt);
    ship.y = clamp(ship.y + ship.vy * dt, SHIP.MIN_Y, SHIP.MAX_Y);

    // ---- Camera: ship sits toward the back of the screen, sliding across on reverse ----
    const targetOff = ship.facing > 0 ? W * 0.28 : W * 0.72;
    ship.camOff += (targetOff - ship.camOff) * Math.min(1, 2.6 * dt);
    camX = mod(ship.x - ship.camOff, WORLD_W);

    // ---- Weapons ----
    ship.fireCd -= dt;
    if (c.fire && ship.fireCd <= 0) { fireLaser(); ship.fireCd = LASER.COOLDOWN; }
    if (queued.has('bomb')) smartBomb();

    // ---- Engine exhaust ----
    if (c.thrust > 0.05 && Math.random() < 0.9) {
      spawnParticle(
        mod(ship.x - ship.facing * 20, WORLD_W), ship.y + rand(-2, 3),
        ship.vx * 0.3 - ship.facing * rand(120, 260), rand(-20, 20),
        rand(0.15, 0.35), Math.random() < 0.5 ? '#ffb347' : '#ff5a36', rand(1.5, 3), 2
      );
    }
  }

  function updateLasers(dt) {
    for (let i = lasers.length - 1; i >= 0; i--) {
      const l = lasers[i];
      l.life += dt;
      l.head += LASER.SPEED * dt;
      if (l.life > LASER.TAIL_DELAY) l.tail += LASER.TAIL_SPEED * dt;
      l.tail = Math.max(l.tail, l.head - LASER.MAX_LEN);

      // Hit the nearest thing touching the beam; the beam is spent on a hit.
      // Colonists in the air (carried or falling) can be hit too — careful!
      let best = null, bestD = Infinity, bestIsHuman = false;
      for (const e of enemies) {
        if (e.dead || e.warp > 0 || Math.abs(e.y - l.y) > 11 || !onScreen(e.x, 10)) continue;
        const d = wrapDX(l.x, e.x) * l.dir;
        if (d >= l.tail - 12 && d <= l.head + 12 && d < bestD) { best = e; bestD = d; bestIsHuman = false; }
      }
      for (const h of humanoids) {
        if (h.dead || (h.state !== 'carried' && h.state !== 'falling')) continue;
        if (Math.abs(h.y - 7 - l.y) > 7 || !onScreen(h.x, 10)) continue;
        const d = wrapDX(l.x, h.x) * l.dir;
        if (d >= l.tail - 4 && d <= l.head + 4 && d < bestD) { best = h; bestD = d; bestIsHuman = true; }
      }
      if (best) {
        if (bestIsHuman) killHumanoid(best); else killEnemy(best);
      }
      if (best || l.tail >= l.head || l.head > W + 200) lasers.splice(i, 1);
    }
  }

  // =====================================================================
  // Render
  // =====================================================================
  const groundGrad = ctx.createLinearGradient(0, GROUND_TOP, 0, H);
  groundGrad.addColorStop(0, '#3a1640');
  groundGrad.addColorStop(1, '#0c0414');

  function render() {
    ctx.save();
    if (game.shake > 0) ctx.translate(rand(-4, 4) * game.shake * 3, rand(-4, 4) * game.shake * 3);

    ctx.fillStyle = '#000';
    ctx.fillRect(-10, -10, W + 20, H + 20);

    drawStars();
    if (!game.colonyLost) drawTerrain();
    if (game.state !== 'title') {
      drawHumanoids();
      drawEnemies();
      drawEnemyShots();
    }
    drawParticles();
    if (game.state !== 'title') {
      drawLasers();
      const blink = ship.invuln > 0 && Math.floor(game.time * 12) % 2 === 0;
      if (!ship.dead && !blink) drawShip(toScreenX(ship.x), ship.y, ship.facing, ship.thrust);
      drawPopups();
    }
    ctx.restore();

    drawHUD();

    if (game.flash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${clamp(game.flash / 0.35, 0, 1) * 0.85})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (game.state === 'playing' && game.bannerTimer > 0) drawBanner();
    if (game.state === 'title') drawTitle();
    else if (game.state === 'paused') drawCenterText('PAUSED', 'P / Start / tap to resume');
    else if (game.state === 'gameover') {
      drawCenterText('GAME OVER',
        game.overTimer > 1.5 ? 'Press Space · tap · A to play again' : `Score ${game.score}`);
    }
  }

  function drawBanner() {
    ctx.globalAlpha = clamp(game.bannerTimer / 0.5, 0, 1);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 40px "Courier New", monospace';
    ctx.fillText(game.banner, W / 2, H * 0.4);
    if (game.bannerSub) {
      ctx.fillStyle = '#ffd34d';
      ctx.font = 'bold 18px "Courier New", monospace';
      ctx.fillText(game.bannerSub, W / 2, H * 0.4 + 32);
    }
    ctx.globalAlpha = 1;
  }

  function drawEnemies() {
    for (const e of enemies) {
      if (e.dead) continue;
      const sx = toScreenX(e.x);
      if (sx < -30 || sx > W + 30) continue;
      if (e.warp > 0) { drawWarpIn(sx, e.y, e.warp); continue; }
      if (e.type === 'lander') {
        if (e.mode === 'ascend' && e.target) drawTractorBeam(sx, e.y);
        drawLander(sx, e.y, e.anim);
      } else {
        drawMutant(sx, e.y, e.anim);
      }
    }
  }

  /** Flickering beam from a lander's legs down to the colonist it carries. */
  function drawTractorBeam(x, y) {
    ctx.globalAlpha = 0.35 + 0.25 * Math.sin(game.time * 30);
    ctx.fillStyle = '#7dff8a';
    ctx.beginPath();
    ctx.moveTo(x - 6, y + 8); ctx.lineTo(x + 6, y + 8);
    ctx.lineTo(x + 9, y + 27); ctx.lineTo(x - 9, y + 27);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  /** Mutant: spiky, color-flickering version of the lander. */
  function drawMutant(x, y, t) {
    ctx.save();
    ctx.translate(x, y);
    const flick = Math.floor(t * 14) % 2 === 0;
    ctx.fillStyle = flick ? '#ff3ad1' : '#a14dff';
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + t * 4;
      const r = i % 2 ? 6 : 12;
      const px = Math.cos(a) * r, py = Math.sin(a) * r * 0.8;
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = flick ? '#a14dff' : '#ff3ad1';
    ctx.fillRect(-6, -3, 12, 6);
    ctx.fillStyle = '#ff2a2a';
    ctx.fillRect(-4, -1.5, 3, 3);
    ctx.fillRect(1, -1.5, 3, 3);
    ctx.restore();
  }

  function drawHumanoids() {
    for (const h of humanoids) {
      if (h.dead) continue;
      const sx = toScreenX(h.x);
      if (sx < -20 || sx > W + 20) continue;
      drawHumanoid(sx, h.y, h);
    }
  }

  /** Colonist in a yellow suit and white helmet; arms up when in trouble. */
  function drawHumanoid(x, y, h) {
    const walking = h.state === 'walk' && !(h.targetedBy && h.targetedBy.mode === 'descend');
    const swing = walking ? Math.sin(h.anim * 10) * 2 : 0;
    const panic = h.state !== 'walk';
    ctx.save();
    ctx.translate(x, y);
    ctx.strokeStyle = '#ffcc33';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    // legs
    ctx.moveTo(-1, -5); ctx.lineTo(-2 + swing, 0);
    ctx.moveTo(1, -5); ctx.lineTo(2 - swing, 0);
    // arms
    if (panic) {
      const wave = Math.sin(h.anim * 16) * 1.5;
      ctx.moveTo(-2, -10); ctx.lineTo(-5, -15 + wave);
      ctx.moveTo(2, -10); ctx.lineTo(5, -15 - wave);
    } else {
      ctx.moveTo(-2, -10); ctx.lineTo(-3 - swing * 0.5, -6);
      ctx.moveTo(2, -10); ctx.lineTo(3 + swing * 0.5, -6);
    }
    ctx.stroke();
    // body
    ctx.fillStyle = '#ffcc33';
    ctx.fillRect(-2.5, -11, 5, 7);
    // helmet + visor
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-2.5, -15, 5, 4);
    ctx.fillStyle = '#39e6ff';
    ctx.fillRect(h.vx >= 0 ? 0 : -2, -14, 2, 2);
    ctx.restore();
  }

  function drawPopups() {
    ctx.textAlign = 'center';
    ctx.font = 'bold 14px "Courier New", monospace';
    for (const p of popups) {
      const sx = toScreenX(p.x);
      if (sx < -60 || sx > W + 60) continue;
      ctx.globalAlpha = clamp(p.life / 0.4, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, sx, p.y);
    }
    ctx.globalAlpha = 1;
  }

  /** Spiral of sparks closing in while an enemy materializes. */
  function drawWarpIn(x, y, t) {
    const k = t / SPAWN_WARP;    // 1 → 0
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2 + t * 5;
      const r = 4 + k * 46;
      ctx.fillStyle = i % 2 ? '#7dff8a' : '#ffe066';
      ctx.fillRect(x + Math.cos(a) * r - 1.5, y + Math.sin(a) * r - 1.5, 3, 3);
    }
  }

  /** Original lander: squat green pod with a scanning eye and three walking legs. */
  function drawLander(x, y, t) {
    ctx.save();
    ctx.translate(x, y);
    const s = Math.sin(t * 6) * 2;
    ctx.strokeStyle = '#ffa53a';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(-6, 4); ctx.lineTo(-10, 11 + s);
    ctx.moveTo(0, 5); ctx.lineTo(0, 12 - s);
    ctx.moveTo(6, 4); ctx.lineTo(10, 11 + s);
    ctx.stroke();
    ctx.fillStyle = '#4be36a';
    ctx.beginPath();
    ctx.moveTo(-11, -2); ctx.lineTo(-7, -9); ctx.lineTo(7, -9);
    ctx.lineTo(11, -2); ctx.lineTo(8, 5); ctx.lineTo(-8, 5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1b3a22';
    ctx.fillRect(-8, -4, 16, 3);
    ctx.fillStyle = '#ffe066';
    ctx.fillRect(-2 + Math.sin(t * 3) * 5, -4, 4, 3);
    ctx.restore();
  }

  function drawEnemyShots() {
    const flick = Math.floor(game.time * 20) % 2 === 0;
    for (const s of enemyShots) {
      const sx = toScreenX(s.x);
      if (sx < -10 || sx > W + 10) continue;
      ctx.fillStyle = flick ? '#ffffff' : '#ff4dd2';
      ctx.fillRect(sx - 2.5, s.y - 2.5, 5, 5);
    }
  }

  function drawStars() {
    for (const s of stars) {
      const sx = mod(s.x - camX * s.depth, W);
      const a = 0.45 + 0.55 * Math.abs(Math.sin(game.time * 1.7 + s.tw));
      ctx.fillStyle = `hsla(${s.hue}, 80%, 85%, ${a})`;
      ctx.fillRect(sx, s.y, s.size, s.size);
    }
  }

  function drawTerrain() {
    const step = 8;
    ctx.beginPath();
    ctx.moveTo(-step, H);
    for (let sx = -step; sx <= W + step; sx += step) ctx.lineTo(sx, groundY(camX + sx));
    ctx.lineTo(W + step, H);
    ctx.closePath();
    ctx.fillStyle = groundGrad;
    ctx.fill();

    ctx.beginPath();
    for (let sx = -step; sx <= W + step; sx += step) {
      const y = groundY(camX + sx);
      if (sx === -step) ctx.moveTo(sx, y); else ctx.lineTo(sx, y);
    }
    ctx.strokeStyle = '#ff9a3c';
    ctx.lineWidth = 2;
    ctx.stroke();
  }

  function drawParticles() {
    for (const p of particles) {
      const sx = toScreenX(p.x);
      if (sx < -10 || sx > W + 10) continue;
      ctx.globalAlpha = clamp(p.life / p.max, 0, 1);
      ctx.fillStyle = p.color;
      ctx.fillRect(sx - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.globalAlpha = 1;
  }

  function drawLasers() {
    for (const l of lasers) {
      const ox = toScreenX(l.x);
      const a = ox + l.dir * l.tail, b = ox + l.dir * l.head;
      if (Math.abs(b - a) < 1) continue;
      const g = ctx.createLinearGradient(a, 0, b, 0);
      g.addColorStop(0, `hsla(${l.hue}, 100%, 60%, 0)`);
      g.addColorStop(0.6, `hsla(${(l.hue + 60) % 360}, 100%, 65%, 0.9)`);
      g.addColorStop(1, '#ffffff');
      ctx.strokeStyle = g;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(a, l.y);
      ctx.lineTo(b, l.y);
      ctx.stroke();
      ctx.fillStyle = '#fff';
      ctx.fillRect(b - 2, l.y - 2, 4, 4);
    }
  }

  /** Original Planet Guard interceptor design. */
  function drawShip(x, y, facing, thrust, scale = 1) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(facing * scale, scale);

    if (thrust > 0.05) {
      const len = 10 + thrust * 14 + Math.random() * 8;
      ctx.fillStyle = '#ff7a2a';
      ctx.beginPath();
      ctx.moveTo(-17, -3); ctx.lineTo(-17 - len, 0); ctx.lineTo(-17, 4);
      ctx.fill();
      ctx.fillStyle = '#fff3a0';
      ctx.beginPath();
      ctx.moveTo(-17, -1.5); ctx.lineTo(-17 - len * 0.5, 0.5); ctx.lineTo(-17, 2.5);
      ctx.fill();
    }
    // tail fin
    ctx.fillStyle = '#4fb6ff';
    ctx.beginPath();
    ctx.moveTo(-16, -3); ctx.lineTo(-22, -12); ctx.lineTo(-12, -12); ctx.lineTo(-5, -4);
    ctx.fill();
    // hull
    ctx.fillStyle = '#e6ecff';
    ctx.beginPath();
    ctx.moveTo(-18, -4); ctx.lineTo(-8, -7); ctx.lineTo(8, -6);
    ctx.lineTo(24, 0); ctx.lineTo(8, 5); ctx.lineTo(-16, 6);
    ctx.closePath();
    ctx.fill();
    // belly stripe
    ctx.fillStyle = '#ff4d6d';
    ctx.fillRect(-15, 2, 22, 2);
    // canopy
    ctx.fillStyle = '#39e6ff';
    ctx.beginPath();
    ctx.moveTo(0, -6); ctx.lineTo(10, -5); ctx.lineTo(14, -1); ctx.lineTo(2, -1);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** Tiny round-bellied bomb, nose down, with a boxy tail fin. */
  function drawBombIcon(x, y) {
    // box tail fin
    ctx.strokeStyle = '#c9a227';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x - 4.5, y - 12, 9, 5);
    ctx.beginPath();
    ctx.moveTo(x, y - 12); ctx.lineTo(x, y - 5);
    ctx.stroke();
    // short neck joining tail to body
    ctx.fillStyle = '#c9a227';
    ctx.fillRect(x - 1.5, y - 7, 3, 3);
    // fat egg-shaped body
    ctx.fillStyle = '#ffd34d';
    ctx.beginPath();
    ctx.ellipse(x, y + 1.5, 5.5, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();
    // seam band around the middle
    ctx.fillStyle = '#9a7410';
    ctx.fillRect(x - 5.5, y + 0.5, 11, 1.5);
    // highlight
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillRect(x - 3, y - 3, 1.5, 2.5);
  }

  function radarRect() {
    const w = Math.min(W * 0.48, 560);
    return { x: (W - w) / 2, y: 6, w, h: HUD_H - 12 };
  }

  /**
   * Long-range scanner: the whole wrap-around planet squeezed into the HUD box,
   * centred on the middle of the current view.
   */
  function drawRadar(r) {
    const pad = 3;
    const ix = r.x + pad, iy = r.y + pad, iw = r.w - pad * 2, ih = r.h - pad * 2;
    const centerX = camX + W / 2;
    const rx = (wx) => {
      const d = mod(wx - centerX + WORLD_W / 2, WORLD_W) - WORLD_W / 2;
      return ix + iw / 2 + (d / WORLD_W) * iw;
    };
    const ry = (wy) => iy + clamp((wy - HUD_H) / (H - HUD_H), 0, 1) * ih;
    const blink = Math.floor(game.time * 6) % 2 === 0;

    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x + 1, r.y + 1, r.w - 1, r.h - 1);
    ctx.clip();

    // Planet surface (gone once the colony is lost).
    if (!game.colonyLost) {
      ctx.strokeStyle = '#b0452f';
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let px = 0; px <= iw; px += 2) {
        const wx = centerX - WORLD_W / 2 + (px / iw) * WORLD_W;
        const y = ry(groundY(wx));
        if (px === 0) ctx.moveTo(ix + px, y); else ctx.lineTo(ix + px, y);
      }
      ctx.stroke();
    }

    // Brackets marking what's on screen right now.
    const vw = (W / WORLD_W) * iw;
    const vl = ix + iw / 2 - vw / 2, vr = ix + iw / 2 + vw / 2;
    ctx.strokeStyle = '#ffffff';
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(vl + 4, iy); ctx.lineTo(vl, iy); ctx.lineTo(vl, iy + ih); ctx.lineTo(vl + 4, iy + ih);
    ctx.moveTo(vr - 4, iy); ctx.lineTo(vr, iy); ctx.lineTo(vr, iy + ih); ctx.lineTo(vr - 4, iy + ih);
    ctx.stroke();
    ctx.globalAlpha = 1;

    // Colonists: yellow; flashing red when a lander is after them, carried or falling.
    for (const h of humanoids) {
      if (h.dead) continue;
      const trouble = h.state !== 'walk' || (h.targetedBy && !h.targetedBy.dead);
      ctx.fillStyle = trouble && blink ? '#ff3a3a' : '#ffcc33';
      ctx.fillRect(rx(h.x) - 1, ry(h.y) - 2, 2, 2);
    }

    // Enemies: landers green (flashing when abducting), mutants magenta,
    // ones still warping in shown faint.
    for (const e of enemies) {
      if (e.dead) continue;
      let c;
      if (e.type === 'lander') c = e.mode === 'ascend' && e.target && blink ? '#ffffff' : '#4be36a';
      else c = blink ? '#ff3ad1' : '#a14dff';
      ctx.globalAlpha = e.warp > 0 ? 0.4 : 1;
      ctx.fillStyle = c;
      ctx.fillRect(rx(e.x) - 1.5, ry(e.y) - 1.5, 3, 3);
    }
    ctx.globalAlpha = 1;

    // Player ship: white arrow pointing the way it faces.
    if (!ship.dead) {
      const sx = rx(ship.x), sy = ry(ship.y);
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.moveTo(sx + 4 * ship.facing, sy);
      ctx.lineTo(sx - 3 * ship.facing, sy - 2.5);
      ctx.lineTo(sx - 3 * ship.facing, sy + 2.5);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();
  }

  function drawHUD() {
    ctx.fillStyle = '#04050d';
    ctx.fillRect(0, 0, W, HUD_H);
    ctx.fillStyle = '#2f3fd6';
    ctx.fillRect(0, HUD_H - 2, W, 2);

    const r = radarRect();
    ctx.strokeStyle = '#2f3fd6';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(r.x + 0.5, r.y + 0.5, r.w, r.h);
    if (game.state !== 'title') drawRadar(r);

    ctx.textBaseline = 'alphabetic';
    ctx.font = 'bold 22px "Courier New", monospace';
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'left';
    ctx.fillText(String(game.score).padStart(7, '0'), 14, 28);
    for (let i = 0; i < Math.min(game.lives, 6); i++) drawShip(26 + i * 30, 50, 1, 0, 0.55);
    for (let i = 0; i < Math.min(game.bombs, 8); i++) drawBombIcon(r.x - 16 - i * 16, 50);

    ctx.textAlign = 'right';
    ctx.font = 'bold 14px "Courier New", monospace';
    ctx.fillStyle = '#9fb0ff';
    ctx.fillText('HI ' + String(game.hiscore).padStart(7, '0'), W - 14, 22);
    ctx.fillText('WAVE ' + game.wave, W - 14, 41);
    // colonists remaining
    const alive = aliveHumanoids();
    if (game.state !== 'title') {
      ctx.fillStyle = game.colonyLost ? '#ff7a7a' : '#ffcc33';
      ctx.fillText(game.colonyLost ? 'COLONY LOST' : 'x' + alive, W - 14, 61);
    }
    if (game.state !== 'title' && !game.colonyLost) {
      drawHumanoid(W - 22 - ctx.measureText('x' + alive).width, 62,
        { state: 'walk', anim: 0, vx: 1, targetedBy: null });
    }
    if (sfx.muted) {
      ctx.textAlign = 'left';
      ctx.fillStyle = '#ff7a7a';
      ctx.fillText('MUTED', 118, 26);
    }
  }

  function drawCenterText(big, small) {
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(0, HUD_H, W, H - HUD_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 48px "Courier New", monospace';
    ctx.fillText(big, W / 2, H / 2);
    ctx.font = '18px "Courier New", monospace';
    ctx.fillStyle = '#9fb0ff';
    ctx.fillText(small, W / 2, H / 2 + 36);
  }

  function drawTitle() {
    ctx.textAlign = 'center';
    ctx.save();
    ctx.shadowColor = '#39e6ff';
    ctx.shadowBlur = 24;
    ctx.fillStyle = '#e6ecff';
    ctx.font = 'bold 72px "Courier New", monospace';
    ctx.fillText('PLANET GUARD', W / 2, 180);
    ctx.restore();

    ctx.fillStyle = '#ff9a3c';
    ctx.font = 'bold 18px "Courier New", monospace';
    ctx.fillText('Protect the colonists. Stop the abductions.', W / 2, 216);

    ctx.fillStyle = '#9fb0ff';
    ctx.font = '15px "Courier New", monospace';
    const lines = [
      'KEYBOARD  Arrows/WASD move · Space fire · B bomb · P pause · M mute',
      RT_MODE === 'fire'
        ? 'GAMEPAD   Stick/D-pad move · RT or A fire · B bomb · X reverse'
        : 'GAMEPAD   Stick/D-pad move · RT thrust · A fire · B bomb · X reverse',
      'TOUCH     Left pad move · FIRE · BOMB',
    ];
    lines.forEach((t, i) => ctx.fillText(t, W / 2, 268 + i * 24));

    if (Math.floor(game.time * 2) % 2 === 0) {
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 22px "Courier New", monospace';
      ctx.fillText('PRESS SPACE · TAP · A TO START', W / 2, 372);
    }
  }

  // =====================================================================
  // Main loop
  // =====================================================================
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.state === 'playing') game.state = 'paused';
  });

  genTerrain();
  genStars();

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    pollGamepad();
    update(dt);
    render();
    queued.clear();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
