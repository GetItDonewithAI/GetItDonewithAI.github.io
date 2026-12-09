const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");

// cowboy starts on the left side, facing the incoming herd
const PLAYER_START = { x: 60, y: 385 };
const player = {
  x: PLAYER_START.x, y: PLAYER_START.y,
  size: 40,       // hitbox and drawing size in pixels
  speed: 5,
  facing: 1,      // 1 = right, -1 = left
  walkPhase: 0,   // walking animation cycle
  stride: 0       // 0 = standing still, 1 = full stride (eases between)
};

// ---------- lives / game state ----------
const MAX_LIVES = 3;
const INVULN_MS = 1500;   // after a cow touches you, you're safe (and blinking) for this long
let lives = MAX_LIVES;
let invulnUntil = 0;
let gameOver = false;
let score = 0;
let bestScore = 0; // highest score reached this game (score drops to 0 on every cow touch,
                   // so this is what goes on the high score list)

// ---------- high scores (saved in this browser with localStorage) ----------
const HIGH_SCORE_KEY = "cowboyShooter.highScores";
const MAX_HIGH_SCORES = 10;
const NAME_LENGTH = 3;
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const GAME_OVER_INPUT_DELAY_MS = 1000; // ignore input briefly so a held button doesn't skip the screen

function loadHighScores() {
  try {
    const list = JSON.parse(localStorage.getItem(HIGH_SCORE_KEY));
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

function saveHighScores() {
  try {
    localStorage.setItem(HIGH_SCORE_KEY, JSON.stringify(highScores));
  } catch {
    // storage can be unavailable (e.g. some private browsing modes) - just skip saving
  }
}

let highScores = loadHighScores();
let gameOverAt = 0;
let nameEntry = null;     // { letters, cursor } while the player is entering initials
let lastEntryIndex = -1;  // row of the score just added, so it can be highlighted

function qualifiesForHighScore(s) {
  return s > 0 &&
    (highScores.length < MAX_HIGH_SCORES || s > highScores[highScores.length - 1].score);
}

function startGameOver(now) {
  gameOver = true;
  gameOverAt = now;
  lastEntryIndex = -1;
  nameEntry = qualifiesForHighScore(bestScore)
    ? { letters: Array(NAME_LENGTH).fill("A"), cursor: 0 }
    : null;
  sfx.gameOver();
}

// ---------- pause / quit ----------
let paused = false;
let pausedAt = 0;

function togglePause() {
  if (gameOver) return;
  const now = performance.now();
  if (!paused) {
    paused = true;
    pausedAt = now;
  } else {
    // push all timers forward by the time spent paused, so nothing expires while paused
    const d = now - pausedAt;
    invulnUntil += d;
    lastShot += d;
    herd.nextBeatAt += d;
    for (const barrel of barrels) if (barrel.dead) barrel.respawnAt += d;
    paused = false;
  }
}

// ends the current game early and goes to the game over / high score screen
function quitGame() {
  if (gameOver) return;
  paused = false;
  startGameOver(performance.now());
}

function submitHighScore() {
  const entry = { name: nameEntry.letters.join(""), score: bestScore, wave };
  highScores.push(entry);
  highScores.sort((a, b) => b.score - a.score);
  highScores = highScores.slice(0, MAX_HIGH_SCORES);
  lastEntryIndex = highScores.indexOf(entry);
  saveHighScores();
  nameEntry = null;
  gameOverAt = performance.now(); // fresh delay so the same press doesn't also restart
}

// handles one input action on the game over screen.
// actions: up, down, left, right, letter, confirm (A: next letter / save), submit (Enter: save), restart
function gameOverInput(action, letter) {
  if (performance.now() - gameOverAt < GAME_OVER_INPUT_DELAY_MS) return;

  if (!nameEntry) {
    if (action === "confirm" || action === "submit" || action === "restart") resetGame();
    return;
  }

  const e = nameEntry;
  const cycle = (delta) => {
    const i = ALPHABET.indexOf(e.letters[e.cursor]);
    e.letters[e.cursor] = ALPHABET[(i + delta + ALPHABET.length) % ALPHABET.length];
  };

  switch (action) {
    case "up":    cycle(1); break;
    case "down":  cycle(-1); break;
    case "left":  e.cursor = Math.max(0, e.cursor - 1); break;
    case "right": e.cursor = Math.min(NAME_LENGTH - 1, e.cursor + 1); break;
    case "letter":
      e.letters[e.cursor] = letter;
      if (e.cursor < NAME_LENGTH - 1) e.cursor++;
      break;
    case "confirm":
      if (e.cursor < NAME_LENGTH - 1) e.cursor++;
      else submitHighScore();
      break;
    case "submit":
      submitHighScore();
      break;
  }
}

// ---------- barrels ----------
// worth 10 points each when shot. They start scattered in front of the herd.
// shot barrels topple and reappear in front of the herd; barrels knocked over by a cow
// reappear behind the herd. Once no cows are marching, barrels reappear anywhere.
const BARREL_RESPAWN_MS = 900; // time a barrel stays on the ground before reappearing
const BARREL_COUNT = 10;
const BARREL_SIZE = 40;
const FIELD_TOP = 100;    // keep barrels below the score text
const FIELD_BOTTOM = 30;  // ...and above the controls line at the bottom
const barrels = Array.from({ length: BARREL_COUNT }, () => (
  { x: 0, y: 0, size: BARREL_SIZE, dead: false, fallT: 0, respawnAt: 0, respawnZone: "front" }
));

// box overlap with extra spacing around b
function overlapsPadded(a, b, pad) {
  return a.x < b.x + b.size + pad &&
         a.x + a.size + pad > b.x &&
         a.y < b.y + b.size + pad &&
         a.y + a.size + pad > b.y;
}

// left edge of the marching herd's front column, and right edge of its back column
// (null when no cows are marching)
function herdBounds() {
  const marching = cows.filter(c => !c.dead && !c.loose);
  if (marching.length === 0) return null;
  return {
    front: Math.min(...marching.map(c => c.x)),
    back: Math.max(...marching.map(c => c.x + c.size))
  };
}

// picks a random clear spot for a barrel in the given zone:
//   "front"  = between the left edge and the front of the herd
//   "behind" = between the back of the herd and the right edge
//   anything else, or no herd marching = anywhere on the field
function placeBarrel(barrel, zone) {
  const s = barrel.size;
  const bounds = herdBounds();
  let x0 = 20, x1 = canvas.width - 20; // anywhere
  if (bounds && zone === "front" && bounds.front - 30 - x0 >= s) {
    x1 = bounds.front - 30;
  } else if (bounds && zone === "behind") {
    x0 = Math.min(bounds.back + 10, canvas.width - s);
    x1 = canvas.width;
  }
  const y0 = FIELD_TOP, y1 = canvas.height - FIELD_BOTTOM;

  // try random spots until one is clear of the player, other barrels and cows
  for (let attempt = 0; attempt < 60; attempt++) {
    barrel.x = x0 + Math.random() * Math.max(0, x1 - x0 - s);
    barrel.y = y0 + Math.random() * (y1 - y0 - s);
    const blocked =
      overlapsPadded(barrel, player, 30) ||
      barrels.some(o => o !== barrel && !o.dead && overlapsPadded(barrel, o, 10)) ||
      cows.some(c => !c.dead && overlapsPadded(barrel, c, 10));
    if (!blocked) break;
  }
  barrel.dead = false;
  barrel.fallT = 0; // reset so the next hit animates the topple again
}

// scatter every barrel in front of the herd (game start and each new wave)
function resetBarrels() {
  for (const barrel of barrels) barrel.dead = true; // so they don't block each other's placement
  for (const barrel of barrels) placeBarrel(barrel, "front");
}

// a barrel was hit: it topples and comes back in the given zone after a moment
function knockOverBarrel(barrel, zone) {
  barrel.dead = true;
  barrel.respawnAt = performance.now() + BARREL_RESPAWN_MS;
  barrel.respawnZone = zone;
}

function respawnBarrel(barrel) {
  placeBarrel(barrel, barrel.respawnZone);
}

// ---------- cow herd (invaders-style) ----------
// cows start in a grid on the right and march as a group: up and down together,
// stepping left each time the herd touches the top or bottom edge.
// shooting a cow is +20. A cow that reaches the left edge breaks loose and wanders.
const HERD_COLS = 3;
const HERD_ROWS = 10;
const COW_SIZE = 30;
const HERD_SPACING_X = 50;
const HERD_SPACING_Y = 60;
const HERD_TOP = 60;
const HERD_BASE_SPEED = 1.5;    // vertical pixels per frame on wave 1
const HERD_STEP_X = 40;         // how far the herd steps left at each top/bottom turn
const WAVE_SPEEDUP = 0.15;      // each new wave is 15% faster
const THIN_HERD_SPEEDUP = 0.5;  // herd gets up to 50% faster as cows are shot
const LOOSE_MIN_SPEED = 1;      // speed range for cows that broke loose
const LOOSE_MAX_SPEED = 2;

const cows = [];
const herd = { dir: 1, beat: 0, nextBeatAt: 0 }; // dir: 1 = moving down, -1 = moving up
const MARCH_BEAT_MS = 600; // time between march beats at wave-1 base speed
let wave = 1;

function waveSpeedFactor() {
  return 1 + WAVE_SPEEDUP * (wave - 1);
}

// lay out a fresh grid of cows on the right side of the screen
function spawnWave() {
  cows.length = 0;
  herd.dir = 1;
  for (let c = 0; c < HERD_COLS; c++) {
    for (let r = 0; r < HERD_ROWS; r++) {
      cows.push({
        x: canvas.width - 50 - COW_SIZE - c * HERD_SPACING_X,
        y: HERD_TOP + r * HERD_SPACING_Y,
        size: COW_SIZE,
        dead: false,
        loose: false, // true once it reaches the left side and starts wandering
        vx: 0,
        vy: 0
      });
    }
  }
}

// a cow leaves the herd and wanders randomly from now on.
// default direction is rightward-ish (within 60° of straight right), for cows reaching the left wall.
function breakLoose(cow, angle = (Math.random() * 2 - 1) * (Math.PI / 3)) {
  cow.x = Math.max(0, cow.x);
  cow.loose = true;
  const speed = (LOOSE_MIN_SPEED + Math.random() * (LOOSE_MAX_SPEED - LOOSE_MIN_SPEED)) * waveSpeedFactor();
  cow.vx = Math.cos(angle) * speed;
  cow.vy = Math.sin(angle) * speed;
}

// a cow ran into a barrel: it bounces away from the barrel (with a little randomness)
// and wanders from then on; loose cows keep their speed, just change direction
function bounceOffBarrel(cow, barrel) {
  const away = Math.atan2(
    (cow.y + cow.size / 2) - (barrel.y + barrel.size / 2),
    (cow.x + cow.size / 2) - (barrel.x + barrel.size / 2)
  ) + (Math.random() - 0.5) * 0.8;

  if (!cow.loose) {
    breakLoose(cow, away);
  } else {
    const speed = Math.hypot(cow.vx, cow.vy);
    cow.vx = Math.cos(away) * speed;
    cow.vy = Math.sin(away) * speed;
  }
}

function updateCows() {
  // --- the marching herd ---
  const marching = cows.filter(c => !c.dead && !c.loose);
  if (marching.length > 0) {
    const thinned = 1 - marching.length / (HERD_COLS * HERD_ROWS); // 0 = full herd, ~1 = nearly gone
    const speed = HERD_BASE_SPEED * waveSpeedFactor() * (1 + THIN_HERD_SPEEDUP * thinned);
    const dy = herd.dir * speed;

    // marching beat: one bass note per beat, faster as the herd speeds up
    const now = performance.now();
    if (now >= herd.nextBeatAt) {
      sfx.march(herd.beat++);
      herd.nextBeatAt = now + MARCH_BEAT_MS / (speed / HERD_BASE_SPEED);
    }

    const hitsEdge = marching.some(c => c.y + dy < 0 || c.y + c.size + dy > canvas.height);
    if (hitsEdge) {
      // whole herd steps forward (left) and reverses vertical direction
      herd.dir *= -1;
      for (const c of marching) {
        c.x -= HERD_STEP_X;
        if (c.x <= 0) breakLoose(c);
      }
    } else {
      for (const c of marching) c.y += dy;
    }
  }

  // --- loose cows wander and bounce off the walls ---
  for (const cow of cows) {
    if (cow.dead || !cow.loose) continue;

    const cx = cow.x + cow.vx;
    if (cx < 0 || cx + cow.size > canvas.width) cow.vx *= -1;
    else cow.x = cx;

    const cy = cow.y + cow.vy;
    if (cy < 0 || cy + cow.size > canvas.height) cow.vy *= -1;
    else cow.y = cy;
  }

  // --- cows running into barrels: the cow bounces off, the barrel topples ---
  // the barrel reappears behind the herd (or anywhere once no cows are marching)
  for (const cow of cows) {
    if (cow.dead) continue;
    for (const barrel of barrels) {
      if (barrel.dead || !collides(cow, barrel)) continue;
      bounceOffBarrel(cow, barrel);
      knockOverBarrel(barrel, "behind");
      sfx.barrel();
      break;
    }
  }

  // --- all cows shot? next wave, a little faster, with barrels re-scattered in front ---
  if (cows.every(c => c.dead)) {
    wave++;
    spawnWave();
    resetBarrels();
    sfx.wave();
  }
}

// bullets fired by the player
const bullets = [];
let lastShot = 0; // timestamp of last shot, for cooldown

function resetGame() {
  score = 0;
  bestScore = 0;
  nameEntry = null;
  lastEntryIndex = -1;
  lives = MAX_LIVES;
  wave = 1;
  gameOver = false;
  invulnUntil = 0;
  bullets.length = 0;
  player.x = PLAYER_START.x;
  player.y = PLAYER_START.y;
  player.facing = 1;
  spawnWave();
  resetBarrels(); // after the herd exists, so barrels go in front of it
}

// axis-aligned bounding box collision check
function collides(a, b) {
  return a.x < b.x + b.size &&
         a.x + a.size > b.x &&
         a.y < b.y + b.size &&
         a.y + a.size > b.y;
}

// ---------- sound (synthesized with Web Audio, no sound files needed) ----------
// browsers only allow audio after the user interacts with the page,
// so the audio context is created/resumed on the first key press or click.
let audioCtx = null;
let noiseBuffer = null;
let muted = false;

function ensureAudio() {
  if (!audioCtx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    audioCtx = new AC();
    // one second of white noise, reused for gunshots and thuds
    noiseBuffer = audioCtx.createBuffer(1, audioCtx.sampleRate, audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  if (audioCtx.state === "suspended") audioCtx.resume();
}
window.addEventListener("pointerdown", ensureAudio);

function audioReady() {
  return !muted && audioCtx && audioCtx.state === "running";
}

// a single oscillator note with an optional pitch slide, fade-in and low-pass filter
function tone({ freq, freqEnd = freq, type = "square", duration = 0.1, volume = 0.2,
                delay = 0, attack = 0, filterFreq = 0 }) {
  if (!audioReady()) return;
  const t = audioCtx.currentTime + delay;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (freqEnd !== freq) osc.frequency.exponentialRampToValueAtTime(freqEnd, t + duration);

  if (attack > 0) {
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + attack);
  } else {
    gain.gain.setValueAtTime(volume, t);
  }
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);

  let node = osc;
  if (filterFreq) {
    const filter = audioCtx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = filterFreq;
    node = node.connect(filter);
  }
  node.connect(gain).connect(audioCtx.destination);
  osc.start(t);
  osc.stop(t + duration);
}

// a burst of filtered noise (gunshots, impacts)
function noise({ duration = 0.1, volume = 0.3, filterFreq = 2000, delay = 0 }) {
  if (!audioReady()) return;
  const t = audioCtx.currentTime + delay;
  const src = audioCtx.createBufferSource();
  src.buffer = noiseBuffer;
  const filter = audioCtx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = filterFreq;
  const gain = audioCtx.createGain();
  gain.gain.setValueAtTime(volume, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + duration);
  src.connect(filter).connect(gain).connect(audioCtx.destination);
  src.start(t);
  src.stop(t + duration);
}

const MARCH_NOTES = [98, 87, 78, 73]; // G2, F2, Eb2, D2 - the descending "march" loop
const sfx = {
  shoot() {
    noise({ duration: 0.12, volume: 0.35, filterFreq: 3500 });
    tone({ freq: 220, freqEnd: 60, duration: 0.08, volume: 0.12 });
  },
  barrel() {
    tone({ freq: 170, freqEnd: 70, type: "triangle", duration: 0.2, volume: 0.45 });
    noise({ duration: 0.08, volume: 0.2, filterFreq: 700 });
  },
  cow() {
    // a short "moo": swells in, then slides down in pitch
    tone({ freq: 210, freqEnd: 120, type: "sawtooth", duration: 0.45, volume: 0.18,
           attack: 0.08, filterFreq: 900 });
  },
  hurt() {
    tone({ freq: 420, freqEnd: 90, type: "sawtooth", duration: 0.4, volume: 0.25 });
  },
  gameOver() {
    [392, 330, 262, 196].forEach((f, i) =>
      tone({ freq: f, type: "triangle", duration: 0.35, volume: 0.3, delay: i * 0.28 }));
  },
  wave() {
    [523, 659, 784, 1047].forEach((f, i) =>
      tone({ freq: f, duration: 0.12, volume: 0.15, delay: i * 0.1 }));
  },
  march(step) {
    tone({ freq: MARCH_NOTES[step % MARCH_NOTES.length], duration: 0.09, volume: 0.25 });
  }
};

const keys = {};

window.addEventListener("keydown", (e) => {
  if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", " "].includes(e.key)) {
    e.preventDefault(); // stop the page from scrolling
  }
  ensureAudio();
  keys[e.key] = true;

  if (gameOver) {
    if (e.repeat && e.key === "Enter") return;
    if (nameEntry && /^[a-zA-Z]$/.test(e.key)) gameOverInput("letter", e.key.toUpperCase());
    else if (e.key === "ArrowUp") gameOverInput("up");
    else if (e.key === "ArrowDown") gameOverInput("down");
    else if (e.key === "ArrowLeft" || e.key === "Backspace") gameOverInput("left");
    else if (e.key === "ArrowRight") gameOverInput("right");
    else if (e.key === "Enter") gameOverInput("submit");
    else if (e.key === "r" || e.key === "R") gameOverInput("restart");
    if (nameEntry || e.key === "Enter") return; // don't let initials typing toggle mute
  }

  if (!e.repeat && !gameOver) {
    if (e.key === "p" || e.key === "P") togglePause();
    if (e.key === "q" || e.key === "Q") quitGame();
  }

  if ((e.key === "m" || e.key === "M") && !e.repeat) muted = !muted;
});

window.addEventListener("keyup", (e) => {
  keys[e.key] = false;
});

// if the window loses focus, clear all held keys so nothing gets "stuck"
// (the browser won't send keyup for keys that were released while away)
window.addEventListener("blur", () => {
  for (const k in keys) delete keys[k];
});

const DEADZONE = 0.2; // ignore small stick drift

// read the first connected gamepad each frame (standard Xbox layout).
// returns { dx, dy } in the range -1..1, plus button states
function getControllerInput() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  for (const pad of pads) {
    if (!pad || !pad.connected) continue;

    let dx = 0, dy = 0;

    // left stick: axes[0] = horizontal, axes[1] = vertical (analog)
    const ax = pad.axes[0] || 0;
    const ay = pad.axes[1] || 0;
    if (Math.abs(ax) > DEADZONE) dx = ax;
    if (Math.abs(ay) > DEADZONE) dy = ay;

    // d-pad (standard mapping): 12=up, 13=down, 14=left, 15=right
    if (pad.buttons[12]?.pressed) dy -= 1;
    if (pad.buttons[13]?.pressed) dy += 1;
    if (pad.buttons[14]?.pressed) dx -= 1;
    if (pad.buttons[15]?.pressed) dx += 1;

    // A button = fire
    const fire = pad.buttons[0]?.pressed || false;

    // right trigger (button 7) = sprint at double speed
    const sprint = (pad.buttons[7]?.value || 0) > 0.5;

    // Start button (9) = restart after game over
    const restart = pad.buttons[9]?.pressed || false;

    return { dx, dy, fire, sprint, restart };
  }
  return { dx: 0, dy: 0, fire: false, sprint: false, restart: false };
}

// controller buttons that were *just* pressed this frame (not held), for menus.
// this runs every frame so a button held when you die doesn't count as a new press.
let prevPadButtons = {};
function readPadPresses() {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  let state = {};
  for (const pad of pads) {
    if (!pad || !pad.connected) continue;
    const ax = pad.axes[0] || 0, ay = pad.axes[1] || 0;
    state = {
      up:      pad.buttons[12]?.pressed || ay < -0.5,
      down:    pad.buttons[13]?.pressed || ay > 0.5,
      left:    pad.buttons[14]?.pressed || ax < -0.5,
      right:   pad.buttons[15]?.pressed || ax > 0.5,
      confirm: pad.buttons[0]?.pressed,  // A
      submit:  pad.buttons[9]?.pressed,  // Start (also pause during play)
      quit:    pad.buttons[8]?.pressed   // Back / View
    };
    break;
  }
  const presses = Object.keys(state).filter(k => state[k] && !prevPadButtons[k]);
  prevPadButtons = state;
  return presses;
}

function update() {
  const pad = getControllerInput();
  const padPresses = readPadPresses();
  const now = performance.now();

  // game over: gameplay is frozen; the controller drives the initials / restart screen
  if (gameOver) {
    for (const action of padPresses) gameOverInput(action);
    return;
  }

  // controller: Start = pause/resume, Back = quit
  for (const action of padPresses) {
    if (action === "submit") togglePause();
    else if (action === "quit") { quitGame(); return; }
  }

  // paused: freeze everything
  if (paused) return;

  // combine keyboard + controller input, then scale by speed
  let ix = 0, iy = 0;
  if (keys["ArrowLeft"]) ix -= 1;
  if (keys["ArrowRight"]) ix += 1;
  if (keys["ArrowUp"]) iy -= 1;
  if (keys["ArrowDown"]) iy += 1;

  ix += pad.dx;
  iy += pad.dy;

  // clamp combined input to -1..1 on each axis
  ix = Math.max(-1, Math.min(1, ix));
  iy = Math.max(-1, Math.min(1, iy));

  // sprint: right trigger doubles the speed
  const moveSpeed = pad.sprint ? player.speed * 2 : player.speed;

  // face the direction we're moving (only when actually moving)
  if (ix > 0) player.facing = 1;
  else if (ix < 0) player.facing = -1;

  // fire: A button or spacebar, with a short cooldown so holding it fires steadily
  if ((pad.fire || keys[" "]) && now - lastShot > 250) {
    const b = 6; // bullet size
    bullets.push({
      x: player.facing === 1 ? player.x + player.size + 1 : player.x - b - 1,
      y: player.y + MUZZLE.y * (player.size / COWBOY_GRID) - b / 2, // comes out of the gun barrel
      vx: player.facing * 12,
      size: b
    });
    lastShot = now;
    sfx.shoot();
  }

  // move the player, staying inside the canvas
  player.x = Math.max(0, Math.min(canvas.width - player.size, player.x + ix * moveSpeed));
  player.y = Math.max(0, Math.min(canvas.height - player.size, player.y + iy * moveSpeed));

  // walking animation: advance the stride while moving, ease the legs back together when stopped
  const moving = ix !== 0 || iy !== 0;
  player.stride += ((moving ? 1 : 0) - player.stride) * 0.2;
  if (moving) player.walkPhase += 0.07 * moveSpeed;

  // barrels: animate the topple (fallT goes 0 -> 1), then respawn once their time is up
  for (const barrel of barrels) {
    if (!barrel.dead) continue;
    if (barrel.fallT < 1) barrel.fallT = Math.min(1, barrel.fallT + 0.15);
    if (now >= barrel.respawnAt) respawnBarrel(barrel);
  }

  updateCows();

  // a live cow touching the player: score goes to 0 and you lose a life.
  // you're invulnerable for a moment afterwards so one touch only costs one life.
  if (now >= invulnUntil) {
    for (const cow of cows) {
      if (!cow.dead && collides(cow, player)) {
        score = 0;
        lives--;
        invulnUntil = now + INVULN_MS;
        if (lives <= 0) {
          startGameOver(now);
          return;
        } else {
          sfx.hurt();
        }
        break;
      }
    }
  }

  // move bullets and remove ones that leave the screen or hit something
  for (let i = bullets.length - 1; i >= 0; i--) {
    const b = bullets[i];
    b.x += b.vx;

    if (b.x + b.size < 0 || b.x > canvas.width) {
      bullets.splice(i, 1); // off-screen
      continue;
    }

    // check barrels: first one in the bullet's path takes the shot
    let hit = false;
    for (const barrel of barrels) {
      if (!barrel.dead && collides(b, barrel)) {
        knockOverBarrel(barrel, "front"); // shot barrels come back in front of the herd
        score += 10;
        sfx.barrel();
        hit = true;
        break;
      }
    }

    // check cows: shooting one is worth 20 points
    if (!hit) {
      for (const cow of cows) {
        if (!cow.dead && collides(b, cow)) {
          cow.dead = true;
          score += 20;
          sfx.cow();
          hit = true;
          break;
        }
      }
    }

    if (hit) bullets.splice(i, 1);
  }

  bestScore = Math.max(bestScore, score);
}

// ---------- cowboy drawing ----------
// the cowboy is designed on a 40x40 grid, facing right, then scaled to player.size
// and mirrored when he faces left. Side view, gun arm forward.
const COWBOY_GRID = 40;
const MUZZLE = { x: 39.5, y: 24.3 }; // gun muzzle on the design grid (bullets start here)
const OUTLINE = "#1b120b";

const COLORS = {
  skin: "#f1c27d", skinShade: "#d9a066",
  hat: "#7b4b26", brim: "#5c3a1e", hatBand: "#2b1a0e",
  beard: "#5b3a22",
  bandana: "#c0392b", bandanaShade: "#a52a22",
  shirt: "#3a6ea5", shirtShade: "#2c5182",
  vest: "#6b4226",
  belt: "#2b1a0e", buckle: "#e3b341", holster: "#5a3518",
  jeans: "#2f5079", jeansShade: "#243c5e",
  boot: "#3b2414", bootShade: "#2a190d",
  gunMetal: "#4a5057", gunDark: "#3d4247", gunShine: "#9aa1a8", grip: "#6b3f1f"
};

// rounded rectangle path (works in every browser, unlike ctx.roundRect)
function roundedRectPath(x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

// fill the current path, then give it a thin dark outline so he reads against the background
function fillOutlined(color) {
  ctx.fillStyle = color;
  ctx.fill();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

// an arm or leg: a thick rounded line through the given points, with an outline
function drawLimb(points, width, color) {
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const trace = () => {
    ctx.beginPath();
    ctx.moveTo(points[0][0], points[0][1]);
    for (let i = 1; i < points.length; i++) ctx.lineTo(points[i][0], points[i][1]);
  };
  trace();
  ctx.strokeStyle = OUTLINE;
  ctx.lineWidth = width + 1.2;
  ctx.stroke();
  trace();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.stroke();
}

// a cowboy boot with a heel and pointed toe, centered on footX
function drawBoot(footX, color) {
  ctx.beginPath();
  ctx.moveTo(footX - 2.6, 35.2);
  ctx.lineTo(footX + 1.8, 35.2);
  ctx.lineTo(footX + 2.2, 37.6);
  ctx.quadraticCurveTo(footX + 5.5, 37.8, footX + 5.2, 40); // pointed toe
  ctx.lineTo(footX - 3, 40);                                 // sole + heel
  ctx.closePath();
  fillOutlined(color);
}

function drawPlayer() {
  // blink while invulnerable after being touched
  const now = performance.now();
  if (!gameOver && now < invulnUntil && Math.floor(now / 100) % 2 === 0) return;

  const k = player.size / COWBOY_GRID;
  const swing = Math.sin(player.walkPhase) * 3 * player.stride;              // legs swing while walking
  const bob = -Math.abs(Math.sin(player.walkPhase)) * 0.9 * player.stride;  // upper body bounces
  const recoil = Math.max(0, 1 - (now - lastShot) / 90);                     // 1 right after a shot, fades to 0
  const lift = recoil * 1.2;                                                 // gun hand kicks up on recoil

  ctx.save();
  ctx.translate(player.x, player.y);
  ctx.scale(k, k);
  if (player.facing === -1) {
    // mirror so he faces left
    ctx.translate(COWBOY_GRID, 0);
    ctx.scale(-1, 1);
  }

  // ground shadow
  ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
  ctx.beginPath();
  ctx.ellipse(20.5, 39.6, 10, 1.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // legs + boots (back leg darker so the two read apart)
  drawLimb([[19, 31], [18.5 - swing, 35.5]], 4.2, COLORS.jeansShade);
  drawBoot(18.5 - swing, COLORS.bootShade);
  drawLimb([[21.5, 31], [22 + swing, 35.5]], 4.2, COLORS.jeans);
  drawBoot(22 + swing, COLORS.boot);

  // everything above the belt bobs a little while walking
  ctx.save();
  ctx.translate(0, bob);

  // back arm, hanging behind the body
  drawLimb([[17.5, 23.5], [16.5, 29]], 3.2, COLORS.shirtShade);
  ctx.beginPath();
  ctx.arc(16.5, 29.4, 1.5, 0, Math.PI * 2);
  fillOutlined(COLORS.skinShade);

  // shirt
  roundedRectPath(15, 21.5, 10.5, 10, 2.5);
  fillOutlined(COLORS.shirt);

  // leather vest over the back of the shirt
  ctx.beginPath();
  ctx.moveTo(15.2, 22);
  ctx.lineTo(21, 22);
  ctx.lineTo(19.3, 26.5);
  ctx.lineTo(21.5, 31);
  ctx.lineTo(15.2, 31);
  ctx.closePath();
  fillOutlined(COLORS.vest);

  // holster on the hip
  roundedRectPath(13.3, 30, 3.6, 6.5, 1.2);
  fillOutlined(COLORS.holster);

  // belt + buckle
  ctx.fillStyle = COLORS.belt;
  ctx.fillRect(15, 29.8, 10.5, 2);
  ctx.fillStyle = COLORS.buckle;
  ctx.fillRect(22, 29.6, 2.6, 2.4);

  // bandana: knot trailing behind, band around the neck, point hanging in front
  ctx.beginPath();
  ctx.moveTo(16.5, 20.3);
  ctx.lineTo(13.8, 24);
  ctx.lineTo(17.5, 22.6);
  ctx.closePath();
  fillOutlined(COLORS.bandanaShade);
  roundedRectPath(16.3, 19.8, 8.6, 3, 1.2);
  fillOutlined(COLORS.bandana);
  ctx.beginPath();
  ctx.moveTo(21.5, 22.5);
  ctx.lineTo(25, 22.5);
  ctx.lineTo(23, 25.2);
  ctx.closePath();
  fillOutlined(COLORS.bandana);

  // head
  roundedRectPath(16, 11.5, 9.5, 9.5, 3);
  fillOutlined(COLORS.skin);

  // nose
  ctx.beginPath();
  ctx.arc(25.4, 16.3, 1.2, -Math.PI / 2, Math.PI / 2);
  fillOutlined(COLORS.skinShade);

  // ear
  ctx.beginPath();
  ctx.ellipse(18.6, 16, 1.1, 1.5, 0, 0, Math.PI * 2);
  fillOutlined(COLORS.skinShade);

  // beard
  ctx.beginPath();
  ctx.moveTo(17.5, 17.5);
  ctx.lineTo(25.5, 17.8);
  ctx.quadraticCurveTo(25.3, 21.5, 21.5, 21.6);
  ctx.quadraticCurveTo(18, 21.4, 17.5, 17.5);
  fillOutlined(COLORS.beard);

  // eye, brow, mouth
  ctx.fillStyle = OUTLINE;
  ctx.fillRect(22.6, 14.4, 1.2, 1.5);
  ctx.fillRect(22.1, 13.4, 2.2, 0.6);
  ctx.fillStyle = "#3a2414";
  ctx.fillRect(22.6, 18.8, 2, 0.6);

  // shadow from the hat brim across the forehead
  ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
  ctx.fillRect(16.2, 11.7, 9.1, 1.6);

  // hat crown with the classic pinched top
  ctx.beginPath();
  ctx.moveTo(15, 11);
  ctx.lineTo(15.6, 5);
  ctx.quadraticCurveTo(16, 3, 18.5, 3.2);
  ctx.quadraticCurveTo(20.7, 4.6, 23, 3.2);
  ctx.quadraticCurveTo(25.5, 3, 25.9, 5);
  ctx.lineTo(26.5, 11);
  ctx.closePath();
  fillOutlined(COLORS.hat);
  ctx.fillStyle = "rgba(255, 255, 255, 0.15)";
  ctx.fillRect(16.4, 5, 1.4, 4); // highlight
  ctx.fillStyle = COLORS.hatBand;
  ctx.fillRect(15.3, 8.6, 11, 1.7);

  // brim, curled up at both edges
  ctx.beginPath();
  ctx.moveTo(9.5, 9.3);
  ctx.quadraticCurveTo(20.7, 13.6, 32, 9.3);
  ctx.quadraticCurveTo(32.3, 10.6, 31, 11);
  ctx.quadraticCurveTo(20.7, 14.2, 10.5, 11);
  ctx.quadraticCurveTo(9.2, 10.6, 9.5, 9.3);
  ctx.closePath();
  fillOutlined(COLORS.brim);

  // gun arm reaching forward
  drawLimb([[21.5, 23.5], [25, 26.5], [29, 25.2 - lift]], 3.3, COLORS.shirt);

  // revolver (tilts up with recoil, pivoting on the hand)
  ctx.save();
  ctx.translate(29.5, 25 - lift);
  ctx.rotate(-0.35 * recoil);
  ctx.translate(-29.5, -25);

  ctx.beginPath(); // wooden grip
  ctx.moveTo(28.6, 24.8);
  ctx.lineTo(31, 24.8);
  ctx.lineTo(30.4, 28.6);
  ctx.lineTo(28.4, 28.2);
  ctx.closePath();
  fillOutlined(COLORS.grip);

  roundedRectPath(29.6, 22.9, 3.2, 2.9, 0.6); // cylinder
  fillOutlined(COLORS.gunDark);

  ctx.beginPath(); // barrel
  ctx.rect(32.6, 23.4, MUZZLE.x - 32.6, 1.8);
  fillOutlined(COLORS.gunMetal);
  ctx.fillStyle = COLORS.gunShine;
  ctx.fillRect(32.8, 23.5, 6.4, 0.5);

  ctx.fillStyle = "#2a2e32"; // hammer
  ctx.fillRect(29.2, 22.2, 1.2, 1.2);

  // muzzle flash right after a shot
  if (recoil > 0) {
    const fx = MUZZLE.x + 1.2, fy = MUZZLE.y, r = 1.5 + 3 * recoil;
    ctx.fillStyle = `rgba(255, 200, 50, ${recoil})`;
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const rr = i % 2 === 0 ? r : r * 0.45;
      ctx.lineTo(fx + Math.cos(a) * rr, fy + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = `rgba(255, 255, 220, ${recoil})`;
    ctx.beginPath();
    ctx.arc(fx, fy, r * 0.35, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  // hand wrapped around the grip
  ctx.beginPath();
  ctx.arc(29.5, 25.3 - lift, 1.7, 0, Math.PI * 2);
  fillOutlined(COLORS.skin);

  ctx.restore(); // end of upper-body bob
  ctx.restore();
}

// draws a simple cow: brown body, white spot, head with ears and legs
function drawCow(cow) {
  if (cow.dead) return;

  const x = Math.round(cow.x), y = Math.round(cow.y);
  const s = cow.size;

  ctx.save();
  // the marching herd always faces left; loose cows face the way they're walking
  const facingLeft = cow.loose ? cow.vx < 0 : true;
  if (facingLeft) {
    const cx = x + s / 2;
    ctx.translate(cx, 0);
    ctx.scale(-1, 1);
    ctx.translate(-cx, 0);
  }

  // body
  ctx.fillStyle = "#8B4513";
  ctx.fillRect(x, y + 6, s - 4, s - 12);

  // white spot on the back
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(x + 6, y + 8, 8, 8);

  // head (right side)
  ctx.fillStyle = "#A0522D";
  ctx.fillRect(x + s - 10, y + 4, 10, 10);

  // ears
  ctx.fillRect(x + s - 12, y + 2, 4, 3);

  // eye
  ctx.fillStyle = "#222";
  ctx.fillRect(x + s - 5, y + 7, 2, 2);

  // legs
  ctx.fillStyle = "#6B3410";
  ctx.fillRect(x + 2, y + s - 8, 3, 8);
  ctx.fillRect(x + 8, y + s - 8, 3, 8);
  ctx.fillRect(x + s - 10, y + s - 8, 3, 8);
  ctx.fillRect(x + s - 4, y + s - 8, 3, 8);

  // tail
  ctx.fillStyle = "#6B3410";
  ctx.fillRect(x - 2, y + 8, 2, 8);

  ctx.restore();
}

// draws one barrel; when dead it rotates 90° (topples over) around its bottom edge
function drawBarrel(barrel) {
  const s = barrel.size;

  ctx.save();
  if (barrel.dead) {
    // pivot on the bottom-right corner so it falls toward the player's gun side
    ctx.translate(barrel.x + s, barrel.y + s);
    ctx.rotate((Math.PI / 2) * barrel.fallT);
    ctx.translate(-(barrel.x + s), -(barrel.y + s));
  }

  // wood body
  ctx.fillStyle = "#8B5A2B";
  ctx.fillRect(barrel.x, barrel.y, s, s);

  // lighter staves down the middle
  ctx.fillStyle = "#a06a35";
  ctx.fillRect(barrel.x + 4, barrel.y, 6, s);
  ctx.fillRect(barrel.x + s - 10, barrel.y, 6, s);

  // metal hoops
  ctx.fillStyle = "#7f8c8d";
  ctx.fillRect(barrel.x - 2, barrel.y + 5, s + 4, 4);
  ctx.fillRect(barrel.x - 2, barrel.y + s - 9, s + 4, 4);

  // dark rim on top so it reads as a barrel mouth
  ctx.fillStyle = "#6B4423";
  ctx.fillRect(barrel.x, barrel.y, s, 3);

  ctx.restore();
}

function draw() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // barrels
  for (const barrel of barrels) drawBarrel(barrel);

  // cows
  for (const cow of cows) drawCow(cow);

  // player (cowboy)
  drawPlayer();

  // bullets
  ctx.fillStyle = "#FFD700";
  for (const b of bullets) {
    ctx.fillRect(b.x, b.y, b.size, b.size);
  }

  // HUD: score, lives, wave
  ctx.fillStyle = "#fff";
  ctx.font = "24px monospace";
  ctx.textAlign = "left";
  ctx.fillText("SCORE: " + score, 16, 34);
  ctx.fillText("LIVES: " + lives, 16, 64);
  ctx.fillText("WAVE: " + wave, 16, 94);
  ctx.font = "16px monospace";
  ctx.fillText("SOUND: " + (muted ? "OFF" : "ON") + "  (M)    P: pause    Q: quit", 16, canvas.height - 16);

  // best this game + all-time high score, top center
  ctx.font = "20px monospace";
  ctx.textAlign = "center";
  const topScore = Math.max(bestScore, highScores.length ? highScores[0].score : 0);
  ctx.fillText("BEST: " + bestScore + "    HI-SCORE: " + topScore, canvas.width / 2, 30);

  if (paused) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#fff";
    ctx.textAlign = "center";
    ctx.font = "64px monospace";
    ctx.fillText("PAUSED", canvas.width / 2, canvas.height / 2 - 20);
    ctx.font = "24px monospace";
    ctx.fillText("P (or Start) to resume    Q (or Back) to quit", canvas.width / 2, canvas.height / 2 + 30);
  }

  if (gameOver) drawGameOver();
}

// game over screen: your best score, initials entry (if it made the list), and the high score table
function drawGameOver() {
  const cx = canvas.width / 2;
  const now = performance.now();

  ctx.fillStyle = "rgba(0, 0, 0, 0.75)";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.textAlign = "center";

  ctx.fillStyle = "#fff";
  ctx.font = "64px monospace";
  ctx.fillText("GAME OVER", cx, 110);
  ctx.font = "24px monospace";
  ctx.fillText("YOUR BEST: " + bestScore + "    WAVE: " + wave, cx, 160);

  if (nameEntry) {
    ctx.fillStyle = "#FFD700";
    ctx.fillText("NEW HIGH SCORE!  ENTER YOUR INITIALS", cx, 215);

    ctx.font = "48px monospace";
    const spacing = 50;
    const startX = cx - spacing * (NAME_LENGTH - 1) / 2;
    nameEntry.letters.forEach((ch, i) => {
      const lx = startX + i * spacing;
      ctx.fillStyle = "#fff";
      ctx.fillText(ch, lx, 275);
      // blinking underline under the letter being edited
      if (i === nameEntry.cursor && Math.floor(now / 250) % 2 === 0) {
        ctx.fillStyle = "#FFD700";
        ctx.fillRect(lx - 16, 285, 32, 4);
      }
    });

    ctx.font = "16px monospace";
    ctx.fillStyle = "#aaa";
    ctx.fillText("Type letters, or use arrows / d-pad.  Enter, Start, or A on the last letter to save.", cx, 318);
  }

  // high score table
  ctx.font = "22px monospace";
  ctx.fillStyle = "#FFD700";
  ctx.fillText("HIGH SCORES", cx, 365);

  ctx.font = "20px monospace";
  if (highScores.length === 0) {
    ctx.fillStyle = "#aaa";
    ctx.fillText("No scores yet", cx, 400);
  }
  highScores.forEach((h, i) => {
    ctx.fillStyle = i === lastEntryIndex ? "#FFD700" : "#fff";
    const line = String(i + 1).padStart(2) + ".  " + String(h.name).padEnd(NAME_LENGTH) +
                 "  " + String(h.score).padStart(6) + "   WAVE " + h.wave;
    ctx.fillText(line, cx, 400 + i * 30);
  });

  if (!nameEntry && now - gameOverAt >= GAME_OVER_INPUT_DELAY_MS) {
    ctx.fillStyle = "#fff";
    ctx.font = "24px monospace";
    ctx.fillText("Press R / Enter (or A / Start) to play again", cx, 740);
  }
}

function loop() {
  update();
  draw();
  requestAnimationFrame(loop);
}

resetGame(); // sets up the herd and scatters the barrels
loop();
