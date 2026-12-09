/* ============================================================================
 *  GAS MAN
 *  ---------------------------------------------------------------------------
 *  A highway-maze arcade game. Drive the white SUV, scoop up gas cans, dodge
 *  the four chasers, and never let the tank run dry.
 *
 *  Everything (graphics and sound) is generated at runtime: one <canvas>, the
 *  Web Audio API, and no external files or libraries.
 *
 *  File layout
 *    1. CONFIG      - every tuning value (speeds, fuel, points, timings)
 *    2. MAZE        - layout data and tile helpers
 *    3. STORAGE     - preferences and the top-ten high score list
 *    4. AUDIO       - synthesised sound effects
 *    5. ENTITIES    - grid movement, player, chasers, tankers
 *    6. GAME LOGIC  - state machine, fuel, scoring, waves
 *    7. INPUT       - keyboard, swipe, on-screen pad, buttons
 *    8. RENDERING   - maze, vehicles, HUD, screens
 *    9. MAIN LOOP   - canvas sizing and the frame loop
 * ========================================================================== */
'use strict';

/* ============================================================================
 * 1. CONFIG - tune the game here
 * ========================================================================== */
const CONFIG = {
  // --- Layout (logical units; the canvas is scaled to fit the screen) -------
  TILE: 16,                   // size of one maze tile
  HUD_TOP: 40,                // height of the score bar above the maze
  HUD_BOTTOM: 40,             // height of the fuel / lives bar below the maze

  // --- Fuel -----------------------------------------------------------------
  TANK_CAPACITY: 200,         // gallons the SUV can hold
  WAVE_START_FUEL: 100,       // gallons at the start of each wave (and after a lost life)
  GALLONS_PER_OUTER_LAP: 50,  // fuel burned driving once round the outer edge...
  OUTER_LAP_TILES: 106,       // ...which is this many tiles long
  IDLE_BURN_PER_SEC: 0.3,     // engine idling while parked against a wall
  BURN_INCREASE_PER_WAVE: 0.05, // each wave burns 5% more than the last (compounding)
  CAN_GALLONS: 1,             // each red gas can
  TANKER_GALLONS: 100,        // the cruising yellow tanker
  RESCUE_GALLONS: 50,         // the rescue tanker that appears when fuel is low
  LOW_FUEL_FRACTION: 0.25,    // "low fuel" threshold (also summons the rescue tanker)
  TICKET_GALLONS: 50,         // cost of being caught by a chaser

  // --- Points ---------------------------------------------------------------
  POINTS_PER_CAN: 10,
  POINTS_PER_COFFEE: 50,
  POINTS_PER_GALLON: 10,      // overflow fuel and leftover fuel at wave end
  CHASER_POINTS: [200, 400, 800, 2000], // 1st..4th chaser caught in one coffee burst

  // --- Speeds (tiles per second) --------------------------------------------
  PLAYER_SPEED: 7.0,
  PLAYER_BURST_SPEED: 8.6,    // during a coffee burst
  CHASER_SPEED: 6.3,          // wave 1 base speed
  CHASER_SPEED_PER_WAVE: 0.2, // added each wave...
  CHASER_SPEED_MAX: 7.6,      // ...up to this cap
  CHASER_FRIGHT_SPEED: 4.0,   // while the player is on a coffee burst
  CHASER_RETURN_SPEED: 12.0,  // racing back to the impound after being caught
  CHASER_TUNNEL_SPEED: 3.5,   // side tunnels slow chasers down
  CHASER_BOX_SPEED: 3.0,      // driving out of the impound
  SHERIFF_HURRY_CANS: 20,     // when this few items remain the Sheriff speeds up...
  SHERIFF_HURRY_BONUS: 0.6,   // ...by this much and stops taking breaks
  TANKER_SPEED: 4.5,

  // --- Timings (seconds) ----------------------------------------------------
  COFFEE_BURST_SEC: 8,        // speed burst + chasers flee
  FRIGHT_FLASH_SEC: 2,        // chasers flash for this long before the burst ends
  TURN_BUFFER_SEC: 1.0,       // how long an early turn request is remembered
  READY_SEC: 2.4,             // "WAVE n / GET READY" banner
  RESUME_SEC: 1.2,            // short banner after a ticket
  TICKET_PAUSE_SEC: 1.8,
  OUT_OF_GAS_SEC: 2.8,
  GAME_OVER_SEC: 3.5,
  CATCH_FREEZE_SEC: 0.5,      // brief freeze when a chaser is caught
  WAVE_CLEAR_FLASH_SEC: 1.6,  // maze flashes before the fuel tally starts
  WAVE_TALLY_GALLONS_PER_SEC: 70,
  MODE_SCHEDULE: [7, 20, 7, 20, 5, 20, 5, Infinity], // alternating scatter / chase
  CHASER_RELEASE_SEC: [0, 1.5, 5, 9], // when each chaser leaves the impound
  RELEASE_SHRINK_PER_WAVE: 0.85,      // later waves release them sooner
  CHASER_REENTER_SEC: 0.8,    // pause in the impound after being caught
  TANKER_TRIGGER_CANS: [70, 170], // cans collected before each tanker appears
  TANKER_CRUISE_SEC: 18,      // how long it cruises before heading for a tunnel
  LOW_FUEL_BEEP_SEC: 1.5,
  MESSAGE_SEC: 2.5,
  TITLE_PAGE_SEC: 7,

  // --- Collision radii (tiles) ----------------------------------------------
  CATCH_RADIUS: 0.7,
  TANKER_RADIUS: 1.1,
  PICKUP_RADIUS: 0.35,

  // --- Misc -----------------------------------------------------------------
  LIVES: 3,
  HIGH_SCORE_COUNT: 10,
  SWIPE_THRESHOLD_PX: 18,
  STICK_DEADZONE: 0.5,        // how far the controller stick must tilt to count (0..1)
  STICK_REPEAT_DELAY: 0.4,    // initials screen: hold the stick this long before letters repeat...
  STICK_REPEAT_SEC: 0.15,     // ...then step a letter this often
  MASTER_VOLUME: 0.5,
};

/* ============================================================================
 * 2. MAZE
 * ----------------------------------------------------------------------------
 * The maze is symmetric, so only the left half is written out; the right half
 * is its mirror image.  Legend:
 *   #  wall (grass median)      .  road with a gas can     o  road with coffee
 *      (space) empty road       B  impound interior        -  impound gate
 * Row 14 is open at both edges: the wrap-around side tunnels.
 * ========================================================================== */
const MAZE_LEFT_HALF = [
  '##############', //  0
  '#o...........#', //  1
  '#.####.#####.#', //  2
  '#.####.#####.#', //  3
  '#.............', //  4
  '#.####.##.####', //  5
  '#......##....#', //  6
  '######.#####.#', //  7
  '######.#####.#', //  8
  '######.##....#', //  9
  '######.##.####', // 10
  '######.##     ', // 11  road above the impound
  '######.## ###-', // 12  impound top wall and gate
  '######.## #BBB', // 13
  '      .   #BBB', // 14  side tunnel row
  '######.## #BBB', // 15
  '######.## ####', // 16
  '######.##     ', // 17  road below the impound
  '######.## ####', // 18
  '#............#', // 19
  '#.####.#####.#', // 20  the pump sits on this median
  '#...##....... ', // 21  START HERE (player starts on column 13)
  '###.##.##.####', // 22
  '###.##.##.####', // 23
  '#......##....#', // 24
  '#.####.##.##.#', // 25
  '#.####.##.##.#', // 26
  '#.............', // 27
  '#.##########.#', // 28
  '#o...........#', // 29
  '##############', // 30
];

const MAZE_ROWS = MAZE_LEFT_HALF.map(half => half + half.split('').reverse().join(''));
const COLS = MAZE_ROWS[0].length;    // 28
const ROWS = MAZE_ROWS.length;       // 31
const T = CONFIG.TILE;
const MAZE_W = COLS * T;
const MAZE_H = ROWS * T;
const MAZE_Y = CONFIG.HUD_TOP;       // maze's top edge in logical units
const LW = MAZE_W;                   // logical canvas width
const LH = CONFIG.HUD_TOP + MAZE_H + CONFIG.HUD_BOTTOM; // logical canvas height

// Landmarks (tile coordinates; tile centres are whole numbers).
const TUNNEL_ROW = 14;
const PUMP = { x: 13, y: 21 };             // where the player starts and returns after a ticket
const IMPOUND_EXIT_Y = 11;                 // road just above the gate
const IMPOUND_CENTER = { x: 13.5, y: 14 };
const RESCUE_SPOTS = [                     // candidate parking spots, far side chosen
  { x: 3, y: 1 }, { x: 24, y: 1 }, { x: 3, y: 29 }, { x: 24, y: 29 },
  { x: 4, y: 19 }, { x: 23, y: 19 },
];

const TILE_WALL = 0, TILE_ROAD = 1, TILE_BOX = 2, TILE_DOOR = 3;
const ITEM_NONE = 0, ITEM_CAN = 1, ITEM_COFFEE = 2;

const TILES = new Uint8Array(COLS * ROWS);
const START_ITEMS = new Uint8Array(COLS * ROWS);

MAZE_ROWS.forEach((row, r) => {
  console.assert(row.length === COLS, `Maze row ${r} has the wrong width`);
  [...row].forEach((ch, c) => {
    const i = r * COLS + c;
    TILES[i] = ch === '#' ? TILE_WALL : ch === 'B' ? TILE_BOX : ch === '-' ? TILE_DOOR : TILE_ROAD;
    START_ITEMS[i] = ch === '.' ? ITEM_CAN : ch === 'o' ? ITEM_COFFEE : ITEM_NONE;
  });
});

/** Wrap a column index into range (used on the tunnel row). */
const wrapCol = c => ((c % COLS) + COLS) % COLS;

/** Tile type at a column/row. Off-map is wall, except the tunnel row, which wraps. */
function tileAt(c, r) {
  if (r < 0 || r >= ROWS) return TILE_WALL;
  if (r === TUNNEL_ROW) c = wrapCol(c);
  else if (c < 0 || c >= COLS) return TILE_WALL;
  return TILES[r * COLS + c];
}
const isRoad = (c, r) => tileAt(c, r) === TILE_ROAD;
const inTunnel = e => Math.abs(e.y - TUNNEL_ROW) < 0.01 && (e.x < 5.5 || e.x > COLS - 6.5);

/* Directions. Objects are compared by identity. */
const DIR = {
  UP:    { x: 0,  y: -1, angle: -Math.PI / 2 },
  DOWN:  { x: 0,  y: 1,  angle: Math.PI / 2 },
  LEFT:  { x: -1, y: 0,  angle: Math.PI },
  RIGHT: { x: 1,  y: 0,  angle: 0 },
};
const DIR_ORDER = [DIR.UP, DIR.LEFT, DIR.DOWN, DIR.RIGHT]; // tie-break order for chasers
const OPPOSITE = new Map([
  [DIR.UP, DIR.DOWN], [DIR.DOWN, DIR.UP], [DIR.LEFT, DIR.RIGHT], [DIR.RIGHT, DIR.LEFT],
]);

/* ============================================================================
 * 3. STORAGE - preferences and high scores in localStorage
 * ========================================================================== */
const Prefs = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('gasman.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (err) {
      return fallback; // storage blocked (e.g. private browsing)
    }
  },
  set(key, value) {
    try { localStorage.setItem('gasman.' + key, JSON.stringify(value)); } catch (err) { /* ignore */ }
  },
};

const HighScores = {
  DEFAULTS: [
    ['GAS', 20000, 6], ['MPG', 15000, 5], ['SUV', 12000, 4], ['OIL', 10000, 4], ['PMP', 8000, 3],
    ['CAN', 6000, 3], ['VAN', 4000, 2], ['JET', 3000, 2], ['CAR', 2000, 1], ['BUS', 1000, 1],
  ].map(([name, score, wave]) => ({ name, score, wave })),

  list() {
    const saved = Prefs.get('highscores', null);
    return Array.isArray(saved) && saved.length ? saved : this.DEFAULTS.map(e => ({ ...e }));
  },
  best() { return this.list()[0].score; },
  qualifies(score) {
    const list = this.list();
    return score > 0 && (list.length < CONFIG.HIGH_SCORE_COUNT || score > list[list.length - 1].score);
  },
  /** Insert an entry and return its rank (0-based), or -1 if it didn't make the list. */
  insert(name, score, wave) {
    const entry = { name, score, wave };
    const list = this.list();
    list.push(entry);
    list.sort((a, b) => b.score - a.score);
    const rank = list.indexOf(entry);
    Prefs.set('highscores', list.slice(0, CONFIG.HIGH_SCORE_COUNT));
    return rank < CONFIG.HIGH_SCORE_COUNT ? rank : -1;
  },
};

/* ============================================================================
 * 4. AUDIO - every sound is synthesised with the Web Audio API
 * ----------------------------------------------------------------------------
 * Browsers (especially iPad Safari) only allow audio after a user gesture, so
 * the AudioContext is created lazily by Sfx.unlock() from input handlers.
 * ========================================================================== */
const Sfx = (() => {
  let ac = null;
  let master = null;
  let noiseBuffer = null;
  let muted = Prefs.get('muted', false);
  let canFlip = false;

  function ensure() {
    if (!ac) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ac = new AC();
      master = ac.createGain();
      master.gain.value = muted ? 0 : CONFIG.MASTER_VOLUME;
      master.connect(ac.destination);
      // One second of white noise, reused for engine sputters and slurps.
      noiseBuffer = ac.createBuffer(1, ac.sampleRate, ac.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    }
    if (ac.state === 'suspended') ac.resume();
    return ac;
  }

  /** Attack/decay envelope on a gain node. */
  function envelope(gain, t0, vol, dur) {
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.exponentialRampToValueAtTime(vol, t0 + Math.min(0.01, dur / 4));
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  }

  /** A single oscillator note, optionally sliding to another pitch. */
  function tone(freq, dur, { type = 'square', vol = 0.1, to = null, delay = 0 } = {}) {
    const t0 = ac.currentTime + delay;
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (to) osc.frequency.exponentialRampToValueAtTime(to, t0 + dur);
    envelope(gain, t0, vol, dur);
    osc.connect(gain).connect(master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** A burst of band-passed noise. */
  function noise(dur, { vol = 0.15, freq = 1000, delay = 0 } = {}) {
    const t0 = ac.currentTime + delay;
    const src = ac.createBufferSource();
    const filter = ac.createBiquadFilter();
    const gain = ac.createGain();
    src.buffer = noiseBuffer;
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    envelope(gain, t0, vol, dur);
    src.connect(filter).connect(gain).connect(master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  /** Play a list of [frequency, duration] notes back to back. */
  function melody(notes, opts) {
    let t = 0;
    for (const [f, d] of notes) {
      tone(f, d * 0.95, { ...opts, delay: t });
      t += d;
    }
  }

  const SOUNDS = {
    can() {            // alternating two-note "glug" as cans are scooped up
      canFlip = !canFlip;
      const f = canFlip ? 520 : 440;
      tone(f, 0.06, { vol: 0.05, to: f * 1.3 });
    },
    coffee() {         // rising arpeggio plus a slurp
      [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.09, { type: 'triangle', vol: 0.15, delay: i * 0.06 }));
      noise(0.3, { vol: 0.05, freq: 2500, delay: 0.05 });
    },
    burstPulse() {     // heartbeat throb during a coffee burst
      tone(150, 0.09, { type: 'triangle', vol: 0.09, to: 80 });
    },
    catchChaser() {    // downward zap then a ding
      tone(1400, 0.3, { type: 'sawtooth', vol: 0.06, to: 180 });
      tone(880, 0.1, { vol: 0.07, delay: 0.28 });
      tone(1320, 0.18, { vol: 0.07, delay: 0.38 });
    },
    ticket() {         // two-tone siren
      for (let i = 0; i < 3; i++) {
        tone(660, 0.22, { vol: 0.08, to: 880, delay: i * 0.44 });
        tone(880, 0.22, { vol: 0.08, to: 660, delay: i * 0.44 + 0.22 });
      }
    },
    tankerHorn() {     // deep two-note air horn
      [0, 0.45].forEach(d => {
        tone(233, 0.32, { type: 'sawtooth', vol: 0.06, delay: d });
        tone(294, 0.32, { type: 'sawtooth', vol: 0.06, delay: d });
      });
    },
    rescueHorn() {     // three bright toots
      [0, 0.2, 0.4].forEach(d => {
        tone(392, 0.15, { vol: 0.06, delay: d });
        tone(523, 0.15, { vol: 0.06, delay: d });
      });
    },
    refuel() {         // big glug-glug fill
      for (let i = 0; i < 8; i++) tone(260 - i * 12, 0.07, { type: 'sine', vol: 0.2, to: 110, delay: i * 0.07 });
    },
    overflow() {       // ka-ching: spare fuel turned into points
      tone(1568, 0.08, { vol: 0.05 });
      tone(2093, 0.25, { vol: 0.05, delay: 0.08 });
    },
    lowFuel() {        // warning double beep
      tone(988, 0.07, { vol: 0.06 });
      tone(988, 0.07, { vol: 0.06, delay: 0.12 });
    },
    outOfGas() {       // engine sputters and dies
      for (let i = 0; i < 6; i++) noise(0.08, { vol: 0.22 - i * 0.03, freq: 300 + i * 40, delay: i * 0.17 });
      tone(220, 1.3, { type: 'sawtooth', vol: 0.07, to: 40, delay: 0.1 });
    },
    waveStart() {      // little "on the road" jingle
      melody([[392, 0.12], [523, 0.12], [659, 0.12], [784, 0.24], [659, 0.12], [784, 0.36]], { vol: 0.07 });
    },
    waveClear() {
      melody([[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.1], [1319, 0.3]], { type: 'triangle', vol: 0.14 });
    },
    tally() { tone(1200, 0.025, { vol: 0.035 }); },
    gameOver() {
      melody([[392, 0.28], [370, 0.28], [349, 0.28], [330, 0.28], [262, 0.7]], { type: 'triangle', vol: 0.15 });
    },
    blip() { tone(760, 0.04, { vol: 0.05 }); },
    start() { melody([[523, 0.07], [784, 0.07], [1047, 0.14]], { vol: 0.07 }); },
  };

  return {
    unlock: ensure,
    play(name) {
      if (muted || !ensure()) return;
      const fn = SOUNDS[name];
      if (fn) fn();
    },
    toggleMute() {
      muted = !muted;
      Prefs.set('muted', muted);
      if (master) master.gain.value = muted ? 0 : CONFIG.MASTER_VOLUME;
      return muted;
    },
    get muted() { return muted; },
  };
})();

/* ============================================================================
 * 5. ENTITIES
 * ----------------------------------------------------------------------------
 * Every vehicle lives on the tile grid: x/y are tile coordinates and tile
 * centres are whole numbers. A vehicle moves along one axis at a time and only
 * chooses a new direction when it lands exactly on a tile centre.
 * ========================================================================== */
const EPS = 1e-4;

const isCentered = e => Math.abs(e.x - Math.round(e.x)) < EPS && Math.abs(e.y - Math.round(e.y)) < EPS;

/** Shortest distance between two entities, allowing for the wrap-around tunnel. */
function distance(a, b) {
  let dx = Math.abs(a.x - b.x);
  dx = Math.min(dx, COLS - dx);
  return Math.hypot(dx, a.y - b.y);
}

/**
 * Move an entity `dist` tiles along the grid.
 * `decide(e)` is called at each tile centre and returns the next direction,
 * or null to stop there. Returns the distance actually travelled.
 */
function moveAlongGrid(e, dist, decide) {
  let moved = 0;
  let guard = 0;
  while (dist > EPS && guard++ < 16) {
    if (isCentered(e)) {
      e.x = Math.round(e.x);
      e.y = Math.round(e.y);
      const next = decide(e);
      // Tunnel wrap happens after deciding, so the decision can see x = -1 or x = COLS.
      if (e.x < -0.5) e.x += COLS;
      else if (e.x > COLS - 0.5) e.x -= COLS;
      if (!next) { e.moving = false; break; }
      e.dir = next;
      e.moving = true;
    }
    // Travel towards the next tile centre in the current direction.
    const horizontal = e.dir.x !== 0;
    const sign = horizontal ? e.dir.x : e.dir.y;
    const pos = horizontal ? e.x : e.y;
    const target = sign > 0 ? Math.floor(pos + EPS) + 1 : Math.ceil(pos - EPS) - 1;
    const step = Math.min(dist, Math.abs(target - pos));
    let newPos = pos + sign * step;
    if (Math.abs(newPos - target) < EPS) newPos = target;
    if (horizontal) e.x = newPos; else e.y = newPos;
    dist -= step;
    moved += step;
  }
  return moved;
}

/** Move along a list of waypoints (used for driving in and out of the impound). */
function followPath(e, dist) {
  while (dist > 0 && e.path.length) {
    const p = e.path[0];
    const dx = p.x - e.x, dy = p.y - e.y;
    const d = Math.hypot(dx, dy);
    if (d > EPS) e.angle = Math.atan2(dy, dx);
    if (d <= dist) {
      e.x = p.x; e.y = p.y;
      dist -= d;
      e.path.shift();
    } else {
      e.x += (dx / d) * dist;
      e.y += (dy / d) * dist;
      dist = 0;
    }
  }
  return e.path.length === 0;
}

/* --- Player ---------------------------------------------------------------- */
function makePlayer() {
  return { x: PUMP.x, y: PUMP.y, dir: DIR.LEFT, moving: true, want: null, wantTime: 0 };
}

/** At a tile centre: take the buffered turn if possible, else keep going, else stop. */
function decidePlayer(p) {
  if (p.want && isRoad(p.x + p.want.x, p.y + p.want.y)) return p.want;
  if (isRoad(p.x + p.dir.x, p.y + p.dir.y)) return p.dir;
  return null;
}

/* --- Chasers ----------------------------------------------------------------
 *  All four chasers drive the same black-and-white police cruiser with a
 *  red/blue light bar; they differ only in how they hunt.
 *
 *  | Name        | Behaviour (chase mode)                                       |
 *  |-------------|--------------------------------------------------------------|
 *  | SHERIFF     | Heads straight for the SUV. Speeds up and never rests when   |
 *  |             | few items are left.                                          |
 *  | TROOPER     | Aims 4 tiles ahead of the SUV to cut it off.                 |
 *  | TOW TRUCK   | Flanks: mirrors the Sheriff around a point 2 tiles ahead of  |
 *  |             | the SUV.                                                     |
 *  | METER MAID  | Chases from afar, gives up when close and heads back to her  |
 *  |             | corner.                                                      |
 *  In scatter mode each chaser circles its own corner. During a coffee burst
 *  they turn violet, slow down and wander at random.
 * -------------------------------------------------------------------------- */
const CHASER_DEFS = [
  { name: 'SHERIFF',    kind: 'sheriff', color: '#f1f3f5', blurb: 'Comes straight for you', home: { x: 13.5, y: 14 }, scatter: { x: 25, y: -3 } },
  { name: 'TROOPER',    kind: 'trooper', color: '#4dabf7', blurb: 'Cuts you off up ahead',  home: { x: 13.5, y: 14 }, scatter: { x: 2,  y: -3 } },
  { name: 'TOW TRUCK',  kind: 'tow',     color: '#ff922b', blurb: 'Boxes you in with the Sheriff', home: { x: 11.5, y: 14 }, scatter: { x: 27, y: 33 } },
  { name: 'METER MAID', kind: 'maid',    color: '#51cf66', blurb: 'Chases, then loses interest', home: { x: 15.5, y: 14 }, scatter: { x: 0,  y: 33 } },
];

function makeChaser(id) {
  const def = CHASER_DEFS[id];
  const c = { id, def, dir: DIR.LEFT, moving: true, frightened: false, path: [], angle: -Math.PI / 2, release: 0 };
  if (id === 0) {
    // The Sheriff starts outside, on the road above the impound gate.
    Object.assign(c, { x: 13, y: IMPOUND_EXIT_Y, state: 'active' });
  } else {
    const shrink = Math.pow(CONFIG.RELEASE_SHRINK_PER_WAVE, game.wave - 1);
    Object.assign(c, { x: def.home.x, y: def.home.y, state: 'inBox', release: CONFIG.CHASER_RELEASE_SEC[id] * shrink });
  }
  return c;
}

/** True while chasers are in "scatter" (head for their corners) rather than "chase". */
const isScatter = () => game.modeIndex % 2 === 0;

/** The tile a chaser is currently steering towards. */
function chaserTarget(c) {
  if (c.state === 'returning') return { x: 13, y: IMPOUND_EXIT_Y };
  const p = game.player;
  const px = Math.round(p.x), py = Math.round(p.y);
  const hurry = c.def.kind === 'sheriff' && game.itemsLeft <= CONFIG.SHERIFF_HURRY_CANS;
  if (isScatter() && !hurry) return c.def.scatter;

  switch (c.def.kind) {
    case 'sheriff':
      return { x: px, y: py };
    case 'trooper':
      return { x: px + 4 * p.dir.x, y: py + 4 * p.dir.y };
    case 'tow': {
      const sheriff = game.chasers[0];
      const ax = px + 2 * p.dir.x, ay = py + 2 * p.dir.y;
      return { x: 2 * ax - sheriff.x, y: 2 * ay - sheriff.y };
    }
    case 'maid':
    default:
      return Math.hypot(c.x - px, c.y - py) > 8 ? { x: px, y: py } : c.def.scatter;
  }
}

/** At a tile centre: never reverse; pick the open road closest to the target (random when frightened). */
function decideChaser(c) {
  // A caught chaser that has reached the gate drives back into the impound.
  if (c.state === 'returning' && c.y === IMPOUND_EXIT_Y && (c.x === 13 || c.x === 14)) {
    c.state = 'entering';
    c.path = [{ x: 13.5, y: IMPOUND_EXIT_Y }, { x: 13.5, y: IMPOUND_CENTER.y }, { x: c.def.home.x, y: IMPOUND_CENTER.y }];
    return null;
  }
  const reverse = OPPOSITE.get(c.dir);
  let options = DIR_ORDER.filter(d => d !== reverse && isRoad(c.x + d.x, c.y + d.y));
  if (!options.length) options = [reverse];
  if (c.frightened && c.state === 'active') return options[Math.floor(Math.random() * options.length)];

  const target = chaserTarget(c);
  let best = options[0], bestDist = Infinity;
  for (const d of options) {
    const dist = (c.x + d.x - target.x) ** 2 + (c.y + d.y - target.y) ** 2;
    if (dist < bestDist) { best = d; bestDist = dist; }
  }
  return best;
}

function chaserSpeed(c) {
  if (c.state === 'returning') return CONFIG.CHASER_RETURN_SPEED;
  if (inTunnel(c)) return CONFIG.CHASER_TUNNEL_SPEED;
  if (c.frightened) return CONFIG.CHASER_FRIGHT_SPEED;
  let speed = Math.min(CONFIG.CHASER_SPEED + (game.wave - 1) * CONFIG.CHASER_SPEED_PER_WAVE, CONFIG.CHASER_SPEED_MAX);
  if (c.def.kind === 'sheriff' && game.itemsLeft <= CONFIG.SHERIFF_HURRY_CANS) speed += CONFIG.SHERIFF_HURRY_BONUS;
  return speed;
}

function updateChaser(c, dt) {
  switch (c.state) {
    case 'inBox': // idle in the impound, bobbing, until released
      c.y = IMPOUND_CENTER.y + Math.sin(game.t * 4 + c.id * 2) * 0.25;
      c.angle = -Math.PI / 2;
      c.release -= dt;
      if (c.release <= 0) {
        c.state = 'leaving';
        const exitX = Math.random() < 0.5 ? 13 : 14;
        c.path = [{ x: 13.5, y: IMPOUND_CENTER.y }, { x: 13.5, y: IMPOUND_EXIT_Y }, { x: exitX, y: IMPOUND_EXIT_Y }];
      }
      break;
    case 'leaving':
      if (followPath(c, CONFIG.CHASER_BOX_SPEED * dt)) {
        c.state = 'active';
        c.dir = c.x === 13 ? DIR.LEFT : DIR.RIGHT;
      }
      break;
    case 'entering':
      if (followPath(c, CONFIG.CHASER_RETURN_SPEED * 0.5 * dt)) {
        c.state = 'inBox';
        c.frightened = false;
        c.release = CONFIG.CHASER_REENTER_SEC;
      }
      break;
    case 'active':
    case 'returning':
      moveAlongGrid(c, chaserSpeed(c) * dt, decideChaser);
      if (c.state !== 'entering') c.angle = c.dir.angle;
      break;
  }
}

/* --- Cruising tanker --------------------------------------------------------
 * Rolls in from a side tunnel, wanders the roads for a while, then heads for
 * the nearest tunnel and leaves. Always faces its direction of travel.
 * -------------------------------------------------------------------------- */
function spawnTanker() {
  const fromLeft = Math.random() < 0.5;
  // Start just inside the tunnel mouth (x is not a tile centre, so it rolls in smoothly).
  game.tanker = { x: fromLeft ? -0.45 : COLS - 0.55, y: TUNNEL_ROW, dir: fromLeft ? DIR.RIGHT : DIR.LEFT,
                  moving: true, time: 0, leaving: false, gone: false, exit: null };
  showMessage('FUEL TANKER ON THE ROAD!', '#ffd43b');
  Sfx.play('tankerHorn');
}

function decideTanker(tk) {
  if (tk.leaving && (tk.x <= -1 || tk.x >= COLS)) { tk.gone = true; return null; }
  const reverse = OPPOSITE.get(tk.dir);
  let options = DIR_ORDER.filter(d => d !== reverse && isRoad(tk.x + d.x, tk.y + d.y));
  if (!options.length) options = [reverse];
  if (tk.leaving) {
    let best = options[0], bestDist = Infinity;
    for (const d of options) {
      const dist = (tk.x + d.x - tk.exit.x) ** 2 + (tk.y + d.y - tk.exit.y) ** 2;
      if (dist < bestDist) { best = d; bestDist = dist; }
    }
    return best;
  }
  // Cruising: prefer to keep going straight, otherwise turn at random.
  if (options.includes(tk.dir) && Math.random() < 0.55) return tk.dir;
  return options[Math.floor(Math.random() * options.length)];
}

function updateTanker(dt) {
  const tk = game.tanker;
  if (!tk) return;
  tk.time += dt;
  if (!tk.leaving && tk.time >= CONFIG.TANKER_CRUISE_SEC) {
    tk.leaving = true;
    tk.exit = tk.x < COLS / 2 ? { x: -3, y: TUNNEL_ROW } : { x: COLS + 2, y: TUNNEL_ROW };
  }
  const speed = inTunnel(tk) ? CONFIG.CHASER_TUNNEL_SPEED : CONFIG.TANKER_SPEED;
  moveAlongGrid(tk, speed * dt, decideTanker);
  // Safety net: if it somehow can't find the tunnel, it simply leaves.
  if (tk.gone || tk.time > CONFIG.TANKER_CRUISE_SEC + 25) game.tanker = null;
}

/* --- Rescue tanker ----------------------------------------------------------
 * Appears once per life when fuel drops to 25%, parked on the far side of the
 * maze from the player. Stays until collected.
 * -------------------------------------------------------------------------- */
function spawnRescue() {
  const p = game.player;
  const spot = RESCUE_SPOTS.reduce((a, b) => (distance(a, p) >= distance(b, p) ? a : b));
  game.rescue = { x: spot.x, y: spot.y, angle: spot.x < COLS / 2 ? 0 : Math.PI };
  game.rescueUsed = true;
  showMessage('LOW FUEL - RESCUE TANKER ARRIVED!', '#69db7c');
  Sfx.play('rescueHorn');
}

/* ============================================================================
 * 6. GAME LOGIC
 * ----------------------------------------------------------------------------
 * States: title -> ready -> playing -> (ticket | outOfGas | waveClear) ...
 *         -> gameOver -> initials (if a top-ten score) -> title
 * ========================================================================== */
const game = {
  state: 'title',
  stateTime: 0,
  t: 0,                      // total running time, drives animations
  paused: false,
  showPad: Prefs.get('showPad', ('ontouchstart' in window) || navigator.maxTouchPoints > 0),

  score: 0, best: 0, lives: 0, wave: 1, fuel: 0,
  burnMultiplier: 1,
  items: new Uint8Array(COLS * ROWS), itemsLeft: 0, cansEaten: 0,

  player: null, chasers: [], tanker: null, rescue: null,
  rescueUsed: false, tankerSpawns: 0,

  burstTime: 0, burstPulse: 0, chain: 0,  // coffee burst
  modeIndex: 0, modeTime: 0,              // scatter/chase schedule
  freezeTime: 0,                          // brief freeze after catching a chaser
  lowFuelBeep: 0,

  readyDuration: 0, banner: null,         // wave / ready banners
  message: null,                          // short on-screen notices
  popups: [], particles: [],

  tallyPoints: 0, tallyCarry: 0, tallyTick: 0, tallyDoneAt: 0, // wave-end fuel tally
  titlePage: 0, titlePageTime: 0, lastEntryRank: -1,
  initials: null,
};

const PLAY_STATES = new Set(['ready', 'playing', 'ticket', 'outOfGas', 'waveClear', 'gameOver']);
const inGame = () => PLAY_STATES.has(game.state);

function setState(state) {
  game.state = state;
  game.stateTime = 0;
}

function showMessage(text, color = '#ffffff') {
  game.message = { text, color, t: 0 };
}

function addPopup(x, y, text, color = '#ffffff') {
  game.popups.push({ x, y, text, color, t: 0 });
}

function addScore(points) {
  game.score += points;
}

/** Add fuel; anything over the tank's capacity is converted to points. */
function addFuel(gallons, popupAt = null) {
  game.fuel += gallons;
  if (game.fuel > CONFIG.TANK_CAPACITY) {
    const overflow = game.fuel - CONFIG.TANK_CAPACITY;
    game.fuel = CONFIG.TANK_CAPACITY;
    const points = Math.round(overflow * CONFIG.POINTS_PER_GALLON);
    addScore(points);
    if (popupAt && points >= 50) {
      addPopup(popupAt.x, popupAt.y - 1, `OVERFLOW +${points}`, '#ffd43b');
      Sfx.play('overflow');
    }
  }
}

/* --- Starting games, waves and lives --------------------------------------- */
function startGame() {
  game.score = 0;
  game.best = HighScores.best();
  game.lives = CONFIG.LIVES;
  game.wave = 1;
  game.paused = false;
  game.lastEntryRank = -1;
  Sfx.play('start');
  startWave();
}

function startWave() {
  game.items.set(START_ITEMS);
  game.itemsLeft = START_ITEMS.reduce((n, v) => n + (v ? 1 : 0), 0);
  game.cansEaten = 0;
  game.fuel = CONFIG.WAVE_START_FUEL;
  game.burnMultiplier = Math.pow(1 + CONFIG.BURN_INCREASE_PER_WAVE, game.wave - 1);
  game.tanker = null;
  game.rescue = null;
  game.rescueUsed = false;
  game.tankerSpawns = 0;
  resetPositions();
  const extra = Math.round((game.burnMultiplier - 1) * 100);
  beginReady(CONFIG.READY_SEC, `WAVE ${game.wave}`, game.wave === 1 ? 'GET READY!' : `FUEL BURN +${extra}%`);
  Sfx.play('waveStart');
}

/** Put the player back at the pump and the chasers back in the impound. */
function resetPositions() {
  game.player = makePlayer();
  game.chasers = CHASER_DEFS.map((_, i) => makeChaser(i));
  game.burstTime = 0;
  game.chain = 0;
  game.modeIndex = 0;
  game.modeTime = 0;
  game.freezeTime = 0;
  game.lowFuelBeep = 0;
}

function beginReady(duration, title, sub) {
  game.readyDuration = duration;
  game.banner = { title, sub };
  setState('ready');
}

/* --- The main "playing" update ------------------------------------------- */
function updatePlaying(dt) {
  const p = game.player;

  // Held keys / pad keep the buffered turn fresh; otherwise it expires.
  const held = heldDirection();
  if (held) setWant(held);
  if (p.wantTime > 0) {
    p.wantTime -= dt;
    if (p.wantTime <= 0) p.want = null;
  }

  if (game.freezeTime > 0) { game.freezeTime -= dt; return; }

  updateBurstAndMode(dt);
  movePlayer(dt);
  collectItems();
  game.chasers.forEach(c => updateChaser(c, dt));
  updateTanker(dt);

  checkCollisions();
  if (game.state !== 'playing') return;

  updateFuel(dt);
  if (game.state !== 'playing') return;

  if (game.itemsLeft === 0) beginWaveClear();
}

function updateBurstAndMode(dt) {
  if (game.burstTime > 0) {
    game.burstTime -= dt;
    game.burstPulse -= dt;
    if (game.burstPulse <= 0) { Sfx.play('burstPulse'); game.burstPulse = 0.45; }
    if (game.burstTime <= 0) {
      game.burstTime = 0;
      game.chasers.forEach(c => { c.frightened = false; });
    }
    return; // the scatter/chase clock is paused during a burst
  }
  const schedule = CONFIG.MODE_SCHEDULE;
  game.modeTime += dt;
  if (game.modeIndex < schedule.length && game.modeTime >= schedule[game.modeIndex]) {
    game.modeTime = 0;
    game.modeIndex++;
    // Chasers make a U-turn whenever the mode changes - a classic tell.
    game.chasers.forEach(c => { if (c.state === 'active') c.dir = OPPOSITE.get(c.dir); });
  }
}

function movePlayer(dt) {
  const p = game.player;
  const speed = game.burstTime > 0 ? CONFIG.PLAYER_BURST_SPEED : CONFIG.PLAYER_SPEED;
  // U-turns are allowed instantly, even between tiles.
  if (p.want && p.moving && p.want === OPPOSITE.get(p.dir)) p.dir = p.want;

  const moved = moveAlongGrid(p, speed * dt, decidePlayer);

  // Fuel burn: by distance driven, or a trickle while idling against a wall.
  const gallonsPerTile = CONFIG.GALLONS_PER_OUTER_LAP / CONFIG.OUTER_LAP_TILES;
  const burn = moved > EPS ? moved * gallonsPerTile : CONFIG.IDLE_BURN_PER_SEC * dt;
  game.fuel -= burn * game.burnMultiplier;
}

function collectItems() {
  const p = game.player;
  const cx = Math.round(p.x), cy = Math.round(p.y);
  if (Math.abs(p.x - cx) > CONFIG.PICKUP_RADIUS || Math.abs(p.y - cy) > CONFIG.PICKUP_RADIUS) return;
  if (cy < 0 || cy >= ROWS) return;
  const index = cy * COLS + wrapCol(cx);
  const item = game.items[index];
  if (!item) return;

  game.items[index] = ITEM_NONE;
  game.itemsLeft--;

  if (item === ITEM_CAN) {
    game.cansEaten++;
    addScore(CONFIG.POINTS_PER_CAN);
    addFuel(CONFIG.CAN_GALLONS);
    Sfx.play('can');
    const triggers = CONFIG.TANKER_TRIGGER_CANS;
    if (!game.tanker && game.tankerSpawns < triggers.length && game.cansEaten >= triggers[game.tankerSpawns]) {
      game.tankerSpawns++;
      spawnTanker();
    }
  } else {
    // Coffee: 8-second burst. Faster SUV, and the chasers turn tail.
    addScore(CONFIG.POINTS_PER_COFFEE);
    game.burstTime = CONFIG.COFFEE_BURST_SEC;
    game.burstPulse = 0;
    game.chain = 0;
    game.chasers.forEach(c => {
      if (c.state === 'returning' || c.state === 'entering') return;
      if (c.state === 'active' && !c.frightened) c.dir = OPPOSITE.get(c.dir);
      c.frightened = true;
    });
    addPopup(cx, cy, 'COFFEE!', '#ffd8a8');
    Sfx.play('coffee');
  }
}

function checkCollisions() {
  const p = game.player;
  for (const c of game.chasers) {
    if (c.state !== 'active' || distance(p, c) > CONFIG.CATCH_RADIUS) continue;
    if (c.frightened) {
      catchChaser(c);
    } else {
      issueTicket();
      return;
    }
  }
  if (game.tanker && distance(p, game.tanker) < CONFIG.TANKER_RADIUS) {
    const tk = game.tanker;
    game.tanker = null;
    addPopup(tk.x, tk.y, `+${CONFIG.TANKER_GALLONS} GAL`, '#ffd43b');
    addFuel(CONFIG.TANKER_GALLONS, tk);
    Sfx.play('refuel');
  }
  if (game.rescue && distance(p, game.rescue) < CONFIG.TANKER_RADIUS) {
    const r = game.rescue;
    game.rescue = null;
    addPopup(r.x, r.y, `+${CONFIG.RESCUE_GALLONS} GAL`, '#69db7c');
    addFuel(CONFIG.RESCUE_GALLONS, r);
    Sfx.play('refuel');
  }
}

function catchChaser(c) {
  const table = CONFIG.CHASER_POINTS;
  const points = table[Math.min(game.chain, table.length - 1)];
  game.chain++;
  addScore(points);
  addPopup(c.x, c.y, String(points), '#74c0fc');
  c.state = 'returning';
  c.frightened = false;
  game.freezeTime = CONFIG.CATCH_FREEZE_SEC;
  Sfx.play('catchChaser');
}

/** Caught by a chaser: pay 50 gallons and go back to the pump. */
function issueTicket() {
  game.fuel = Math.max(0, game.fuel - CONFIG.TICKET_GALLONS);
  addPopup(game.player.x, game.player.y, `-${CONFIG.TICKET_GALLONS} GAL`, '#ff6b6b');
  Sfx.play('ticket');
  if (game.fuel <= 0) {
    runOutOfGas();
    return;
  }
  setState('ticket');
}

function updateFuel(dt) {
  if (game.fuel <= 0) {
    game.fuel = 0;
    runOutOfGas();
    return;
  }
  if (game.fuel <= CONFIG.TANK_CAPACITY * CONFIG.LOW_FUEL_FRACTION) {
    game.lowFuelBeep -= dt;
    if (game.lowFuelBeep <= 0) {
      Sfx.play('lowFuel');
      game.lowFuelBeep = CONFIG.LOW_FUEL_BEEP_SEC;
    }
    if (!game.rescueUsed && !game.rescue) spawnRescue();
  } else {
    game.lowFuelBeep = 0;
  }
}

/* --- Lives: only lost by running out of fuel ------------------------------ */
function runOutOfGas() {
  game.fuel = 0;
  game.burstTime = 0;
  setState('outOfGas');
  Sfx.play('outOfGas');
}

function finishOutOfGas() {
  game.lives--;
  if (game.lives <= 0) {
    setState('gameOver');
    Sfx.play('gameOver');
    return;
  }
  game.fuel = CONFIG.WAVE_START_FUEL;
  game.rescue = null;
  game.rescueUsed = false;
  resetPositions();
  beginReady(CONFIG.READY_SEC, `WAVE ${game.wave}`, `FRESH TANK - ${game.lives} ${game.lives === 1 ? 'LIFE' : 'LIVES'} LEFT`);
}

/* --- Wave end: leftover fuel becomes points --------------------------------- */
function beginWaveClear() {
  game.tanker = null;
  game.rescue = null;
  game.burstTime = 0;
  game.tallyPoints = 0;
  game.tallyCarry = 0;
  game.tallyTick = 0;
  game.tallyDoneAt = CONFIG.WAVE_CLEAR_FLASH_SEC;
  setState('waveClear');
  Sfx.play('waveClear');
}

function updateWaveClear(dt) {
  const t = game.stateTime;
  if (t < CONFIG.WAVE_CLEAR_FLASH_SEC) return;
  if (game.fuel > 0) {
    const gallons = Math.min(game.fuel, CONFIG.WAVE_TALLY_GALLONS_PER_SEC * dt);
    game.fuel -= gallons;
    game.tallyCarry += gallons * CONFIG.POINTS_PER_GALLON;
    if (game.fuel <= EPS) {          // pay out any fraction left over
      game.fuel = 0;
      game.tallyCarry = Math.round(game.tallyCarry);
      game.tallyDoneAt = t;
    }
    const whole = Math.floor(game.tallyCarry);
    game.tallyCarry -= whole;
    addScore(whole);
    game.tallyPoints += whole;
    game.tallyTick -= dt;
    if (game.tallyTick <= 0) { Sfx.play('tally'); game.tallyTick = 0.06; }
  } else if (t - game.tallyDoneAt > 1.5) {
    game.wave++;
    startWave();
  }
}

/* --- Game over and initials ------------------------------------------------ */
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function finishGame() {
  if (HighScores.qualifies(game.score)) {
    game.initials = { letters: [0, 0, 0], pos: 0 };
    setState('initials');
  } else {
    goToTitle(1);
  }
}

function goToTitle(page = 0) {
  setState('title');
  game.paused = false;
  game.titlePage = page;
  game.titlePageTime = 0;
}

function changeInitial(delta) {
  const ini = game.initials;
  ini.letters[ini.pos] = (ini.letters[ini.pos] + delta + 26) % 26;
  Sfx.play('blip');
}

function moveInitialCursor(delta) {
  const ini = game.initials;
  ini.pos = Math.max(0, Math.min(2, ini.pos + delta));
  Sfx.play('blip');
}

function typeInitial(ch) {
  const ini = game.initials;
  ini.letters[ini.pos] = ALPHABET.indexOf(ch);
  if (ini.pos < 2) ini.pos++;
  Sfx.play('blip');
}

function submitInitials() {
  const name = game.initials.letters.map(i => ALPHABET[i]).join('');
  game.lastEntryRank = HighScores.insert(name, game.score, game.wave);
  Sfx.play('waveClear');
  goToTitle(1);
}

/* --- Top-level update ---------------------------------------------------- */
function update(dt) {
  game.t += dt;
  if (game.paused) return;
  game.stateTime += dt;

  // Floating score text and exhaust smoke.
  game.popups.forEach(p => { p.t += dt; });
  game.popups = game.popups.filter(p => p.t < 1.2);
  game.particles.forEach(s => { s.t += dt; s.x += s.vx * dt; s.y += s.vy * dt; s.r += 6 * dt; });
  game.particles = game.particles.filter(s => s.t < s.life);
  if (game.message) {
    game.message.t += dt;
    if (game.message.t > CONFIG.MESSAGE_SEC) game.message = null;
  }

  switch (game.state) {
    case 'title':
      game.titlePageTime += dt;
      if (game.titlePageTime > CONFIG.TITLE_PAGE_SEC) {
        game.titlePageTime = 0;
        game.titlePage = 1 - game.titlePage;
      }
      break;
    case 'ready':
      if (game.stateTime >= game.readyDuration) setState('playing');
      break;
    case 'playing':
      updatePlaying(dt);
      break;
    case 'ticket':
      if (game.stateTime >= CONFIG.TICKET_PAUSE_SEC) {
        resetPositions();
        beginReady(CONFIG.RESUME_SEC, 'BACK TO THE PUMP', 'DRIVE CAREFULLY!');
      }
      break;
    case 'outOfGas':
      if (Math.random() < dt * 14) emitSmoke(game.player);
      if (game.stateTime >= CONFIG.OUT_OF_GAS_SEC) finishOutOfGas();
      break;
    case 'waveClear':
      updateWaveClear(dt);
      break;
    case 'gameOver':
      if (game.stateTime >= CONFIG.GAME_OVER_SEC) finishGame();
      break;
  }
}

function emitSmoke(e) {
  game.particles.push({
    x: e.x * T + T / 2 + (Math.random() - 0.5) * 6,
    y: MAZE_Y + e.y * T + T / 2 + (Math.random() - 0.5) * 6,
    vx: (Math.random() - 0.5) * 10, vy: -12 - Math.random() * 10,
    r: 2 + Math.random() * 2, t: 0, life: 1.2,
  });
}

/* ============================================================================
 * 7. INPUT - keyboard, swipe, on-screen pad and buttons
 * ========================================================================== */
const KEY_DIRS = {
  ArrowUp: DIR.UP, KeyW: DIR.UP, ArrowDown: DIR.DOWN, KeyS: DIR.DOWN,
  ArrowLeft: DIR.LEFT, KeyA: DIR.LEFT, ArrowRight: DIR.RIGHT, KeyD: DIR.RIGHT,
};

const input = {
  heldKey: null, heldKeyDir: null,   // most recent direction key still held down
  swipe: null,                       // active swipe gesture
};

// On-screen arrow pad (screen-space CSS pixels; laid out by layoutPad()).
const pad = { cx: 0, cy: 0, r: 0, alpha: 1, pointerId: null, dir: null };

function heldDirection() {
  return pad.dir || gamepad.dir || input.heldKeyDir;
}

/** Buffer a turn: it is taken at the next tile centre where it fits. */
function setWant(dir) {
  const p = game.player;
  if (!p) return;
  p.want = dir;
  p.wantTime = CONFIG.TURN_BUFFER_SEC;
}

/** A direction from any source: keys, swipe or pad. */
function onDirection(dir) {
  if (game.state === 'initials') {
    if (dir === DIR.UP) changeInitial(1);
    else if (dir === DIR.DOWN) changeInitial(-1);
    else moveInitialCursor(dir.x);
  } else if (inGame() && !game.paused) {
    setWant(dir);
  }
}

/** Enter key, or a plain tap. */
function onConfirm() {
  if (game.paused) { togglePause(); return; }
  switch (game.state) {
    case 'title': startGame(); break;
    case 'gameOver': if (game.stateTime > 1) finishGame(); break;
    case 'initials': submitInitials(); break;
  }
}

function togglePause() {
  if (!inGame()) return;
  game.paused = !game.paused;
  Sfx.play('blip');
}

function toggleMute() {
  Sfx.toggleMute();
  Sfx.play('blip');
}

function togglePad() {
  game.showPad = !game.showPad;
  Prefs.set('showPad', game.showPad);
  Sfx.play('blip');
}

/* --- Keyboard -------------------------------------------------------------- */
window.addEventListener('keydown', e => {
  Sfx.unlock();
  if (game.state === 'initials') {
    handleInitialsKey(e);
    return;
  }
  const dir = KEY_DIRS[e.code];
  if (dir) {
    e.preventDefault();
    input.heldKey = e.code;
    input.heldKeyDir = dir;
    onDirection(dir);
    return;
  }
  switch (e.code) {
    case 'KeyP': togglePause(); break;
    case 'KeyM': toggleMute(); break;
    case 'Enter': case 'NumpadEnter': case 'Space':
      e.preventDefault();
      onConfirm();
      break;
  }
});

window.addEventListener('keyup', e => {
  if (e.code === input.heldKey) { input.heldKey = null; input.heldKeyDir = null; }
});

function handleInitialsKey(e) {
  if (e.code.startsWith('Arrow')) {
    e.preventDefault();
    onDirection(KEY_DIRS[e.code]);
  } else if (e.code === 'Enter' || e.code === 'NumpadEnter') {
    submitInitials();
  } else if (e.code === 'Backspace') {
    e.preventDefault();
    moveInitialCursor(-1);
  } else if (/^Key[A-Z]$/.test(e.code)) {
    typeInitial(e.code.slice(3));
  }
}

/* --- Game controller (Xbox and other "standard" layout pads) ----------------
 * The Gamepad API has no events for sticks or buttons, so it is polled once
 * per frame. Left stick (or D-pad) steers; A confirms / starts; Menu (Start)
 * pauses; View (Back) mutes. Browsers only reveal a controller after one of
 * its buttons has been pressed while the page is open.
 * -------------------------------------------------------------------------- */
const GP_BUTTON = { A: 0, VIEW: 8, MENU: 9, DPAD_UP: 12, DPAD_DOWN: 13, DPAD_LEFT: 14, DPAD_RIGHT: 15 };
const gamepad = { dir: null, repeat: 0, wasPressed: [] };

function pollGamepad(dt) {
  const pads = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = Array.from(pads).find(p => p && p.connected);
  if (!gp) { gamepad.dir = null; gamepad.wasPressed = []; return; }

  const pressed = i => !!(gp.buttons[i] && gp.buttons[i].pressed);
  const justPressed = i => pressed(i) && !gamepad.wasPressed[i];

  // Left stick: the axis tilted furthest wins, once past the dead zone.
  const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
  let dir = null;
  if (Math.hypot(ax, ay) > CONFIG.STICK_DEADZONE) {
    dir = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? DIR.RIGHT : DIR.LEFT) : (ay > 0 ? DIR.DOWN : DIR.UP);
  }
  // The D-pad works too and takes priority.
  if (pressed(GP_BUTTON.DPAD_UP)) dir = DIR.UP;
  else if (pressed(GP_BUTTON.DPAD_DOWN)) dir = DIR.DOWN;
  else if (pressed(GP_BUTTON.DPAD_LEFT)) dir = DIR.LEFT;
  else if (pressed(GP_BUTTON.DPAD_RIGHT)) dir = DIR.RIGHT;

  if (dir && dir !== gamepad.dir) {
    onDirection(dir);                        // new tilt: act once
    gamepad.repeat = CONFIG.STICK_REPEAT_DELAY;
  } else if (dir && game.state === 'initials') {
    gamepad.repeat -= dt;                    // held on the initials screen: auto-repeat
    if (gamepad.repeat <= 0) {
      onDirection(dir);
      gamepad.repeat = CONFIG.STICK_REPEAT_SEC;
    }
  }
  gamepad.dir = dir; // while driving, heldDirection() keeps the buffered turn fresh

  if (justPressed(GP_BUTTON.A) || justPressed(GP_BUTTON.MENU) || justPressed(GP_BUTTON.VIEW)) Sfx.unlock();
  if (justPressed(GP_BUTTON.A)) onConfirm();
  if (justPressed(GP_BUTTON.MENU)) { if (inGame()) togglePause(); else onConfirm(); }
  if (justPressed(GP_BUTTON.VIEW)) toggleMute();

  gamepad.wasPressed = gp.buttons.map(b => b.pressed);
}

window.addEventListener('gamepadconnected', () => showMessage('CONTROLLER CONNECTED', '#74c0fc'));

/* --- Pointer: buttons, on-screen pad and swipes --------------------------- */
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

/** Convert a screen (CSS pixel) point into logical game coordinates. */
function toLogical(sx, sy) {
  return { x: (sx - view.ox) / view.scale, y: (sy - view.oy) / view.scale };
}

function padVisible() {
  return game.showPad && (inGame() || game.state === 'initials');
}

/** Which arrow of the pad (if any) is under a screen point. */
function padDirectionAt(sx, sy) {
  const dx = sx - pad.cx, dy = sy - pad.cy;
  if (Math.hypot(dx, dy) < pad.r * 0.18) return null; // dead zone in the centre
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? DIR.RIGHT : DIR.LEFT;
  return dy > 0 ? DIR.DOWN : DIR.UP;
}
const padHit = (sx, sy) => Math.hypot(sx - pad.cx, sy - pad.cy) <= pad.r * 1.1;

canvas.addEventListener('pointerdown', e => {
  e.preventDefault();
  Sfx.unlock();
  canvas.focus();
  const sx = e.clientX, sy = e.clientY;

  if (padVisible() && padHit(sx, sy)) {
    pad.pointerId = e.pointerId;
    pad.dir = padDirectionAt(sx, sy);
    if (pad.dir) onDirection(pad.dir);
    if (canvas.setPointerCapture) canvas.setPointerCapture(e.pointerId);
    return;
  }

  const l = toLogical(sx, sy);
  const button = currentButtons().find(b => l.x >= b.x && l.x <= b.x + b.w && l.y >= b.y && l.y <= b.y + b.h);
  if (button) {
    button.action();
    return;
  }

  input.swipe = { id: e.pointerId, x: sx, y: sy, moved: false };
});

canvas.addEventListener('pointermove', e => {
  const sx = e.clientX, sy = e.clientY;
  if (e.pointerId === pad.pointerId) {
    const dir = padDirectionAt(sx, sy);
    if (dir && dir !== pad.dir && game.state === 'initials') onDirection(dir);
    pad.dir = dir;
    return;
  }
  const s = input.swipe;
  if (!s || s.id !== e.pointerId) return;
  const dx = sx - s.x, dy = sy - s.y;
  if (Math.hypot(dx, dy) < CONFIG.SWIPE_THRESHOLD_PX) return;
  const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? DIR.RIGHT : DIR.LEFT) : (dy > 0 ? DIR.DOWN : DIR.UP);
  onDirection(dir);
  // Restart from here, so one continuous finger stroke can chain several turns.
  s.x = sx; s.y = sy; s.moved = true;
});

function endPointer(e) {
  if (e.pointerId === pad.pointerId) {
    pad.pointerId = null;
    pad.dir = null;
    return;
  }
  const s = input.swipe;
  if (s && s.id === e.pointerId) {
    input.swipe = null;
    // A plain tap confirms (but initials are only saved with the OK button).
    if (!s.moved && e.type === 'pointerup' && game.state !== 'initials') onConfirm();
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault()); // iPad pinch-zoom

// Pause automatically when the tab is hidden or the window loses focus.
document.addEventListener('visibilitychange', () => {
  if (document.hidden && inGame() && !game.paused) game.paused = true;
});
window.addEventListener('blur', () => {
  input.heldKey = null;
  input.heldKeyDir = null;
  if (inGame() && !game.paused) game.paused = true;
});

/** Clickable buttons for the current screen, in logical coordinates. */
function currentButtons() {
  const size = 24, y = 8;
  const buttons = [
    { id: 'mute', x: LW - 32, y, w: size, h: size, action: toggleMute },
    { id: 'pad', x: LW - 88, y, w: size, h: size, action: togglePad },
  ];
  if (inGame()) buttons.push({ id: 'pause', x: LW - 60, y, w: size, h: size, action: togglePause });
  if (game.state === 'initials') {
    const lay = initialsLayout();
    lay.slots.forEach((slot, i) => {
      buttons.push({ id: 'up' + i, ...slot.up, action: () => { game.initials.pos = i; changeInitial(1); } });
      buttons.push({ id: 'down' + i, ...slot.down, action: () => { game.initials.pos = i; changeInitial(-1); } });
    });
    buttons.push({ id: 'ok', ...lay.ok, action: submitInitials });
  }
  return buttons;
}

/* ============================================================================
 * 8. RENDERING
 * ========================================================================== */
const FONT = 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace';
const view = { dpr: 1, cw: 0, ch: 0, scale: 1, ox: 0, oy: 0 };
const mazeCache = document.createElement('canvas'); // static maze artwork, redrawn on resize

/* --- Small drawing helpers -------------------------------------------------- */
function roundRectPath(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function drawText(str, x, y, size, color, align = 'left', opts = {}) {
  ctx.font = `${opts.weight || 'bold'} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  if (opts.stroke) {
    ctx.lineJoin = 'round';
    ctx.lineWidth = opts.strokeWidth || 3;
    ctx.strokeStyle = opts.stroke;
    ctx.strokeText(str, x, y);
  }
  ctx.fillStyle = color;
  ctx.fillText(str, x, y);
}

function drawArrow(cx, cy, size, dir, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(dir.angle);
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(size, 0);
  ctx.lineTo(-size * 0.6, -size * 0.85);
  ctx.lineTo(-size * 0.6, size * 0.85);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Tile coordinates -> logical pixel centre. */
const tileToPx = (x, y) => ({ px: x * T + T / 2, py: MAZE_Y + y * T + T / 2 });

/** Deterministic random numbers, so the grass texture is the same every time. */
function seededRandom(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* --- Static maze artwork (cached) --------------------------------------------
 * Roads are asphalt with faint yellow lane dashes; walls are grass medians
 * edged with concrete kerbs. The impound is concrete with a striped gate.
 * -------------------------------------------------------------------------- */
function buildMazeCache() {
  const k = view.scale * view.dpr;
  mazeCache.width = Math.max(1, Math.ceil(MAZE_W * k));
  mazeCache.height = Math.max(1, Math.ceil(MAZE_H * k));
  const c = mazeCache.getContext('2d');
  c.setTransform(k, 0, 0, k, 0, 0);
  drawMazeArt(c);
}

function isImpoundWall(col, row) {
  return col >= 10 && col <= 17 && row >= 12 && row <= 16;
}

/**
 * A tall, old-style gas pump standing on a concrete island.
 * cx = horizontal centre, top/bottom = the grass median's top and bottom edges.
 * Everything stays inside cx +/- 14 so it never spills onto the road.
 */
function drawGasPump(c, cx, top, bottom) {
  const y0 = top + 3;           // just inside the kerb
  const yb = bottom - 3;

  // Concrete island the pump stands on.
  roundRectPath(c, cx - 14, yb - 7, 28, 7, 2);
  c.fillStyle = '#adb5bd';
  c.fill();
  c.fillStyle = '#dee2e6';
  c.fillRect(cx - 13, yb - 7, 26, 1.5);            // lit top edge
  c.fillStyle = '#ffd43b';                          // yellow safety stripes
  for (let i = 0; i < 4; i++) c.fillRect(cx - 12 + i * 7, yb - 3.5, 3.5, 2);

  // Soft shadow behind the pump.
  c.fillStyle = 'rgba(0,0,0,0.3)';
  roundRectPath(c, cx - 9, y0 + 2, 20, yb - 7 - y0, 4);
  c.fill();

  // Pump cabinet.
  const bx = cx - 10, bw = 20, bTop = y0 + 1, bBot = yb - 7;
  roundRectPath(c, bx, bTop, bw, bBot - bTop, 4);
  const body = c.createLinearGradient(bx, 0, bx + bw, 0);
  body.addColorStop(0, '#c92a2a');
  body.addColorStop(0.35, '#ff6b6b');
  body.addColorStop(1, '#a51d1d');
  c.fillStyle = body;
  c.fill();
  c.strokeStyle = '#5c0b0b';
  c.lineWidth = 0.8;
  c.stroke();

  // Glowing globe sign on top with "GAS".
  c.fillStyle = '#fff3bf';
  c.beginPath();
  c.arc(cx, bTop + 5, 6, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = '#e03131';
  c.lineWidth = 1;
  c.stroke();
  c.fillStyle = '#c92a2a';
  c.font = `bold 4.5px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('GAS', cx, bTop + 5.3);

  // Price / gallons display.
  const dTop = bTop + 13;
  roundRectPath(c, cx - 7, dTop, 14, 8, 1.5);
  c.fillStyle = '#212529';
  c.fill();
  c.fillStyle = '#69db7c';
  c.font = `bold 3.6px ${FONT}`;
  c.fillText('$3.99', cx, dTop + 2.6);
  c.fillStyle = '#ffd43b';
  c.fillText('88.8', cx, dTop + 5.9);

  // Three grade buttons.
  ['#ffd43b', '#f8f9fa', '#74c0fc'].forEach((col, i) => {
    c.fillStyle = col;
    c.fillRect(cx - 6.5 + i * 5, dTop + 10, 3, 2.5);
  });

  // White stripe with a fuel-drop logo.
  c.fillStyle = '#f8f9fa';
  c.fillRect(bx + 1, dTop + 15, bw - 2, 5);
  c.fillStyle = '#e03131';
  c.beginPath();
  c.moveTo(cx, dTop + 15.6);
  c.quadraticCurveTo(cx + 2.2, dTop + 18, cx, dTop + 19.4);
  c.quadraticCurveTo(cx - 2.2, dTop + 18, cx, dTop + 15.6);
  c.fill();

  // Nozzle hanging in its holster on the right side.
  c.fillStyle = '#495057';
  c.fillRect(bx + bw - 1, dTop + 2, 3, 6);          // holster
  c.fillStyle = '#212529';
  c.fillRect(bx + bw, dTop + 1, 3.5, 2.5);          // nozzle handle
  c.fillRect(bx + bw + 2.5, dTop + 2, 1.2, 4);      // spout pointing down

  // Hose loops from the cabinet base up to the nozzle.
  c.strokeStyle = '#111';
  c.lineWidth = 1.3;
  c.lineCap = 'round';
  c.beginPath();
  c.moveTo(bx + bw - 2, bBot - 1);
  c.bezierCurveTo(cx + 15, bBot - 1, cx + 15, dTop + 8, bx + bw + 1.5, dTop + 3);
  c.stroke();
  c.lineCap = 'butt';
}

function drawMazeArt(c) {
  const rand = seededRandom(42);
  const tile = (col, row) => tileAt(col, row);

  // Asphalt.
  c.fillStyle = '#202329';
  c.fillRect(0, 0, MAZE_W, MAZE_H);
  for (let i = 0; i < 900; i++) {
    c.fillStyle = rand() < 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.12)';
    c.fillRect(rand() * MAZE_W, rand() * MAZE_H, 1, 1);
  }

  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) {
      const x = col * T, y = row * T;
      const type = tile(col, row);

      if (type === TILE_WALL) {
        const impound = isImpoundWall(col, row);
        c.fillStyle = impound ? '#5c636e' : '#2b6a3a';
        c.fillRect(x, y, T, T);
        // Grass tufts (or concrete speckle).
        for (let i = 0; i < 5; i++) {
          c.fillStyle = impound ? 'rgba(255,255,255,0.08)' : (rand() < 0.5 ? '#3a8049' : '#235a31');
          c.fillRect(x + rand() * (T - 2), y + rand() * (T - 2), 2, impound ? 1 : 2);
        }
        // Concrete kerb on every edge that meets road.
        c.fillStyle = impound ? '#adb5bd' : '#cfd4da';
        const k = 2;
        if (tile(col, row - 1) !== TILE_WALL) c.fillRect(x, y, T, k);
        if (tile(col, row + 1) !== TILE_WALL) c.fillRect(x, y + T - k, T, k);
        if (tile(col - 1, row) !== TILE_WALL) c.fillRect(x, y, k, T);
        if (tile(col + 1, row) !== TILE_WALL) c.fillRect(x + T - k, y, k, T);
      } else if (type === TILE_ROAD) {
        // Lane dashes along straight stretches.
        const h = tile(col - 1, row) === TILE_ROAD && tile(col + 1, row) === TILE_ROAD;
        const v = tile(col, row - 1) === TILE_ROAD && tile(col, row + 1) === TILE_ROAD;
        c.fillStyle = 'rgba(255, 212, 59, 0.28)';
        if (h && !v) c.fillRect(x + 4, y + T / 2 - 0.6, 8, 1.2);
        if (v && !h) c.fillRect(x + T / 2 - 0.6, y + 4, 1.2, 8);
      } else if (type === TILE_BOX) {
        c.fillStyle = '#151a2c';
        c.fillRect(x, y, T, T);
        c.strokeStyle = 'rgba(116, 192, 252, 0.15)';
        c.lineWidth = 0.6;
        c.strokeRect(x + 0.5, y + 0.5, T - 1, T - 1);
      }
    }
  }

  // Impound gate: a red-and-white boom barrier.
  const gateX = 13 * T, gateY = 12 * T + T / 2;
  c.fillStyle = '#151a2c';
  c.fillRect(gateX, 12 * T, 2 * T, T);
  for (let i = 0; i < 8; i++) {
    c.fillStyle = i % 2 ? '#f8f9fa' : '#e03131';
    c.fillRect(gateX + i * 4, gateY - 1.5, 4, 3);
  }

  // Impound sign on its bottom wall.
  c.fillStyle = '#212529';
  c.font = `bold 8px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('IMPOUND', 14 * T, 16 * T + T / 2 + 0.5);

  // The big gas pump on the median above the start point. That median is
  // columns 13-14, rows 18-20 (32 x 48 units), so the pump fills that block.
  drawGasPump(c, 14 * T, 18 * T, 21 * T);

  // "START HERE" on the median below the start point.
  const labelY = 22 * T + T;
  c.fillStyle = '#ffd43b';
  c.font = `bold 10px ${FONT}`;
  c.fillText('START HERE', 14 * T, labelY + 2);
  c.beginPath();
  c.moveTo(14 * T - 3, labelY - 6);
  c.lineTo(14 * T + 3, labelY - 6);
  c.lineTo(14 * T, labelY - 11);
  c.closePath();
  c.fill();

  // Tunnel mouths fade to black at both edges.
  [[0, 1], [MAZE_W, -1]].forEach(([edge, dir]) => {
    const g = c.createLinearGradient(edge, 0, edge + dir * 2 * T, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.95)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = g;
    c.fillRect(dir > 0 ? 0 : MAZE_W - 2 * T, TUNNEL_ROW * T - 1, 2 * T, T + 2);
  });
}

/* --- Pickups ---------------------------------------------------------------- */
/** Red 1-gallon gas can with a yellow spout. */
function drawCan(px, py, s = 1) {
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(s, s);
  ctx.fillStyle = '#d62828';
  roundRectPath(ctx, -3, -2.5, 6, 6.5, 1.2);
  ctx.fill();
  ctx.fillRect(-3, -3.6, 3, 1.4);              // handle
  ctx.strokeStyle = '#ffd43b';                 // spout
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(1.5, -2.5);
  ctx.lineTo(3.6, -5);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255,255,255,0.35)';    // shine
  ctx.fillRect(-2, -1.5, 1, 4);
  ctx.restore();
}

/** Steaming coffee cup (pulses to catch the eye). */
function drawCoffee(px, py, s = 1) {
  const pulse = 1 + 0.12 * Math.sin(game.t * 6);
  ctx.save();
  ctx.translate(px, py);
  ctx.scale(s * pulse, s * pulse);
  // Steam.
  ctx.strokeStyle = 'rgba(255,255,255,0.55)';
  ctx.lineWidth = 0.8;
  for (let i = -1; i <= 1; i += 2) {
    const sway = Math.sin(game.t * 5 + i) * 1.2;
    ctx.beginPath();
    ctx.moveTo(i * 1.5, -6);
    ctx.quadraticCurveTo(i * 1.5 + sway, -8, i * 1.5, -10);
    ctx.stroke();
  }
  // Cup, sleeve and lid.
  ctx.fillStyle = '#f8f9fa';
  ctx.beginPath();
  ctx.moveTo(-4, -4); ctx.lineTo(4, -4); ctx.lineTo(3, 5); ctx.lineTo(-3, 5);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#a0522d';
  ctx.fillRect(-3.7, -1, 7.4, 3);
  ctx.fillStyle = '#5c3a1e';
  roundRectPath(ctx, -4.8, -5.8, 9.6, 2.2, 1);
  ctx.fill();
  ctx.restore();
}

/* --- Vehicles ----------------------------------------------------------------
 * Every vehicle is drawn top-down, centred on the origin, facing +x.
 * `opts`: frightened, flash, ghost (being towed back), burst (coffee).
 * -------------------------------------------------------------------------- */
function bodyColor(opts, normal) {
  if (opts.ghost) return '#ced4da';
  if (opts.frightened) return opts.flash ? '#f8f9fa' : '#7048e8';
  return normal;
}

function vehicleBody(L, W, fill, stroke, r = 3) {
  ctx.fillStyle = 'rgba(0,0,0,0.35)';           // drop shadow
  roundRectPath(ctx, -L / 2 + 1, -W / 2 + 1.5, L, W, r);
  ctx.fill();
  ctx.fillStyle = fill;
  roundRectPath(ctx, -L / 2, -W / 2, L, W, r);
  ctx.fill();
  ctx.strokeStyle = stroke;
  ctx.lineWidth = 0.8;
  ctx.stroke();
}

function windows(L, W, frontX, color = '#253445') {
  ctx.fillStyle = color;
  roundRectPath(ctx, frontX, -W / 2 + 1.6, 3.4, W - 3.2, 1.1);  // windscreen
  ctx.fill();
  roundRectPath(ctx, -L / 2 + 1.6, -W / 2 + 2, 2.2, W - 4, 0.8); // rear glass
  ctx.fill();
}

function lights(L, W) {
  ctx.fillStyle = '#fff3a0';
  ctx.fillRect(L / 2 - 1.4, -W / 2 + 1.2, 1.2, 2.2);
  ctx.fillRect(L / 2 - 1.4, W / 2 - 3.4, 1.2, 2.2);
  ctx.fillStyle = '#e03131';
  ctx.fillRect(-L / 2 + 0.2, -W / 2 + 1, 1.1, 2);
  ctx.fillRect(-L / 2 + 0.2, W / 2 - 3, 1.1, 2);
}

/** Flashing roof light with a soft glow. */
function beacon(x, y, r, color, on) {
  if (on) {
    ctx.fillStyle = color + '55';
    ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = on ? color : '#495057';
  ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}

const blink = (rate, offset = 0) => Math.floor(game.t * rate + offset) % 2 === 0;

/** The player: a white SUV with a roof rack. */
function drawSUV(opts) {
  const L = 22, W = 13;
  // Headlight beams (not on the small spare-life icons).
  if (!opts.scale) {
    ctx.fillStyle = 'rgba(255, 243, 160, 0.10)';
    ctx.beginPath();
    ctx.moveTo(L / 2, -W / 2 + 2); ctx.lineTo(L / 2 + 14, -W / 2 - 3);
    ctx.lineTo(L / 2 + 14, W / 2 + 3); ctx.lineTo(L / 2, W / 2 - 2);
    ctx.closePath(); ctx.fill();
  }
  // Coffee burst: exhaust flames.
  if (opts.burst) {
    for (let i = 0; i < 3; i++) {
      ctx.fillStyle = i % 2 ? '#ffd43b' : '#ff922b';
      const len = 3 + Math.random() * 5;
      ctx.fillRect(-L / 2 - len, -3 + i * 2.5, len, 1.4);
    }
  }
  vehicleBody(L, W, '#f4f6f8', '#7d8794', 3.5);
  windows(L, W, 2.5);
  ctx.fillStyle = '#253445';
  ctx.fillRect(-6, -W / 2 + 0.6, 8, 1.3);       // side windows
  ctx.fillRect(-6, W / 2 - 1.9, 8, 1.3);
  ctx.strokeStyle = '#9aa4b1';                  // roof rack
  ctx.lineWidth = 0.9;
  ctx.beginPath();
  ctx.moveTo(-6, -2.6); ctx.lineTo(1.5, -2.6);
  ctx.moveTo(-6, 2.6); ctx.lineTo(1.5, 2.6);
  ctx.moveTo(-4, -2.6); ctx.lineTo(-4, 2.6);
  ctx.moveTo(-0.5, -2.6); ctx.lineTo(-0.5, 2.6);
  ctx.stroke();
  lights(L, W);
}

/**
 * Police cruiser: black-and-white with a red/blue light bar. All four chasers
 * use it; `opts.phase` staggers each car's lights so they don't flash in unison.
 */
function drawPolice(opts) {
  const L = 20, W = 12;
  vehicleBody(L, W, bodyColor(opts, '#16181b'), '#000', 3);
  if (!opts.frightened && !opts.ghost) {
    ctx.fillStyle = '#f1f3f5';
    ctx.fillRect(-4.5, -W / 2 + 0.4, 7, W - 0.8);  // white doors / roof
  }
  windows(L, W, 3.5);
  const lit = !opts.frightened && !opts.ghost;
  ctx.fillStyle = '#343a40';
  ctx.fillRect(-2, -W / 2 + 1.8, 2.6, W - 3.6);
  const phase = opts.phase || 0;
  beacon(-0.7, -2.2, 1.3, '#ff2d2d', lit && blink(8, phase));
  beacon(-0.7, 2.2, 1.3, '#339af0', lit && blink(8, phase + 1));
  lights(L, W);
}

/** Yellow fuel tanker (the rescue version has a flashing green beacon and a cross). */
function drawTanker(opts) {
  const L = 32, W = 13;
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  roundRectPath(ctx, -L / 2 + 1, -W / 2 + 1.5, L, W, 4);
  ctx.fill();
  // Tank.
  ctx.fillStyle = '#ffd43b';
  roundRectPath(ctx, -L / 2, -W / 2 + 0.5, L - 9.5, W - 1, 5);
  ctx.fill();
  ctx.strokeStyle = '#b08900';
  ctx.lineWidth = 0.9;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.beginPath();
  [-9, -1, 6].forEach(x => { ctx.moveTo(x, -W / 2 + 1); ctx.lineTo(x, W / 2 - 1); });
  ctx.stroke();
  if (opts.rescue) {
    ctx.fillStyle = '#2b8a3e';
    ctx.fillRect(-6, -1.2, 7, 2.4);
    ctx.fillRect(-3.7, -3.5, 2.4, 7);
  } else {
    ctx.save();                                // hazard placard
    ctx.translate(-5, 0);
    ctx.rotate(Math.PI / 4);
    ctx.fillStyle = '#e03131';
    ctx.fillRect(-2.3, -2.3, 4.6, 4.6);
    ctx.restore();
  }
  // Cab.
  ctx.fillStyle = '#fab005';
  roundRectPath(ctx, L / 2 - 8.5, -W / 2, 8.5, W, 2.5);
  ctx.fill();
  ctx.strokeStyle = '#b08900';
  ctx.stroke();
  ctx.fillStyle = '#253445';
  roundRectPath(ctx, L / 2 - 4, -W / 2 + 1.6, 2.6, W - 3.2, 1);
  ctx.fill();
  lights(L, W);
  if (opts.rescue) beacon(L / 2 - 6.5, 0, 1.6, '#51cf66', blink(4));
}

const VEHICLES = { suv: drawSUV, police: drawPolice, tanker: drawTanker };

function drawVehicle(kind, px, py, angle, opts = {}) {
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  if (opts.scale) ctx.scale(opts.scale, opts.scale);
  if (opts.ghost) ctx.globalAlpha = 0.45;
  VEHICLES[kind](opts);
  if (opts.ghost && blink(6)) {                 // hazard lights while being towed home
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ff922b';
    [[-8, -5], [-8, 5], [8, -5], [8, 5]].forEach(([x, y]) => ctx.fillRect(x - 1, y - 1, 2, 2));
  }
  ctx.restore();
}

/** Draw something on the maze, duplicating it at the far edge while it is in a tunnel. */
function drawOnMaze(x, y, fn) {
  const { px, py } = tileToPx(x, y);
  fn(px, py);
  if (x < 1.5) fn(px + MAZE_W, py);
  if (x > COLS - 2.5) fn(px - MAZE_W, py);
}

/* --- Playfield -------------------------------------------------------------- */
function drawPlayfield() {
  drawHudTop();

  // Maze (flashes white during the wave-clear celebration).
  ctx.drawImage(mazeCache, 0, MAZE_Y, MAZE_W, MAZE_H);
  if (game.state === 'waveClear' && game.stateTime < CONFIG.WAVE_CLEAR_FLASH_SEC && blink(5)) {
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(0, MAZE_Y, MAZE_W, MAZE_H);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(0, MAZE_Y, MAZE_W, MAZE_H);
  ctx.clip();

  drawItems();
  if (game.rescue) {
    const r = game.rescue;
    drawOnMaze(r.x, r.y, (px, py) => drawVehicle('tanker', px, py, r.angle, { rescue: true }));
  }
  if (game.tanker) {
    const tk = game.tanker;
    drawOnMaze(tk.x, tk.y, (px, py) => drawVehicle('tanker', px, py, tk.dir.angle));
  }
  drawChasers();
  drawPlayer();
  drawParticles();
  drawPopups();
  ctx.restore();

  drawMessage();
  drawStateBanner();
  drawHudBottom();
}

function drawItems() {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const item = game.items[r * COLS + c];
      if (!item) continue;
      const { px, py } = tileToPx(c, r);
      if (item === ITEM_CAN) drawCan(px, py);
      else drawCoffee(px, py);
    }
  }
}

function drawChasers() {
  const flash = game.burstTime > 0 && game.burstTime < CONFIG.FRIGHT_FLASH_SEC && blink(6);
  // Draw the impound occupants first so cars on the road appear on top.
  const ordered = [...game.chasers].sort((a, b) => (a.state === 'inBox' ? -1 : 0) - (b.state === 'inBox' ? -1 : 0));
  for (const c of ordered) {
    if (game.state === 'gameOver') continue;
    const opts = {
      frightened: c.frightened,
      flash,
      ghost: c.state === 'returning' || c.state === 'entering',
    };
    opts.phase = c.id * 0.5;
    drawOnMaze(c.x, c.y, (px, py) => drawVehicle('police', px, py, c.angle, opts));
  }
}

function drawPlayer() {
  const p = game.player;
  if (!p) return;
  if (game.state === 'ticket' && blink(8)) return; // flash while being ticketed
  drawOnMaze(p.x, p.y, (px, py) => drawVehicle('suv', px, py, p.dir.angle, { burst: game.burstTime > 0 }));
}

function drawParticles() {
  for (const s of game.particles) {
    ctx.fillStyle = `rgba(173, 181, 189, ${0.6 * (1 - s.t / s.life)})`;
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawPopups() {
  for (const p of game.popups) {
    const { px, py } = tileToPx(p.x, p.y);
    ctx.globalAlpha = Math.max(0, 1 - p.t / 1.2);
    drawText(p.text, Math.max(30, Math.min(MAZE_W - 30, px)), py - 10 - p.t * 14, 10, p.color, 'center',
      { stroke: '#000', strokeWidth: 3 });
    ctx.globalAlpha = 1;
  }
}

function drawMessage() {
  const m = game.message;
  if (!m) return;
  const alpha = Math.min(1, (CONFIG.MESSAGE_SEC - m.t) * 3);
  ctx.globalAlpha = Math.max(0, alpha);
  ctx.fillStyle = 'rgba(0,0,0,0.75)';
  roundRectPath(ctx, 40, MAZE_Y + T * 2.4, MAZE_W - 80, 20, 10);
  ctx.fill();
  drawText(m.text, LW / 2, MAZE_Y + T * 2.4 + 10.5, 10, m.color, 'center');
  ctx.globalAlpha = 1;
}

/** A wide banner across the road just below the impound. */
function drawBanner(title, sub, color = '#ffd43b') {
  const y = MAZE_Y + 17.2 * T;
  ctx.fillStyle = 'rgba(8, 10, 14, 0.82)';
  ctx.fillRect(0, y, MAZE_W, 46);
  ctx.fillStyle = color;
  ctx.fillRect(0, y, MAZE_W, 2);
  ctx.fillRect(0, y + 44, MAZE_W, 2);
  drawText(title, LW / 2, y + 17, 18, color, 'center', { stroke: '#000', strokeWidth: 4 });
  if (sub) drawText(sub, LW / 2, y + 35, 10, '#f1f3f5', 'center');
}

function drawStateBanner() {
  switch (game.state) {
    case 'ready':
      if (game.banner) drawBanner(game.banner.title, game.banner.sub);
      break;
    case 'ticket':
      drawBanner('TICKET!', `-${CONFIG.TICKET_GALLONS} GALLONS - BACK TO THE PUMP`, blink(6) ? '#ff6b6b' : '#4dabf7');
      break;
    case 'outOfGas':
      drawBanner('OUT OF GAS!', game.lives > 1 ? 'YOU LOSE A LIFE' : 'LAST LIFE GONE...', '#ff6b6b');
      break;
    case 'waveClear': {
      const sub = game.stateTime < CONFIG.WAVE_CLEAR_FLASH_SEC
        ? 'ALL CANS COLLECTED!'
        : `LEFTOVER FUEL TO POINTS  +${game.tallyPoints}`;
      drawBanner(`WAVE ${game.wave} CLEAR!`, sub, '#69db7c');
      break;
    }
    case 'gameOver':
      drawBanner('GAME OVER', `FINAL SCORE ${game.score}`, '#ff6b6b');
      break;
  }
}

/* --- HUD -------------------------------------------------------------------- */
function drawHudTop() {
  drawText('SCORE', 8, 11, 9, '#adb5bd');
  drawText(String(game.score), 8, 28, 16, '#ffffff');
  drawText('HIGH SCORE', 196, 11, 9, '#adb5bd', 'center');
  drawText(String(Math.max(game.score, game.best)), 196, 28, 16, '#ffd43b', 'center');
}

function drawHudBottom() {
  const y0 = MAZE_Y + MAZE_H;

  // Lives: spare SUVs.
  for (let i = 0; i < game.lives; i++) {
    drawVehicle('suv', 16 + i * 20, y0 + 21, -Math.PI / 2, { scale: 0.75 });
  }

  // Fuel gauge: E ... F with a tick every 25 gallons.
  const gx = 86, gw = 250, gy = y0 + 18, gh = 12;
  const frac = game.fuel / CONFIG.TANK_CAPACITY;
  const low = frac <= CONFIG.LOW_FUEL_FRACTION;
  drawText('FUEL', gx, y0 + 9, 9, low && blink(3) ? '#ff6b6b' : '#adb5bd');
  drawText(`${Math.ceil(game.fuel)} / ${CONFIG.TANK_CAPACITY} GAL`, gx + gw, y0 + 9, 9, '#f1f3f5', 'right');
  drawText('E', gx - 8, gy + gh / 2, 9, '#ff6b6b', 'center');
  drawText('F', gx + gw + 8, gy + gh / 2, 9, '#69db7c', 'center');

  ctx.fillStyle = '#16181b';
  roundRectPath(ctx, gx, gy, gw, gh, 3);
  ctx.fill();
  ctx.fillStyle = frac > 0.5 ? '#51cf66' : low ? '#fa5252' : '#fcc419';
  if (frac > 0) {
    roundRectPath(ctx, gx + 1, gy + 1, Math.max(2, (gw - 2) * frac), gh - 2, 2);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  for (let g = 25; g < CONFIG.TANK_CAPACITY; g += 25) {
    const x = gx + (g / CONFIG.TANK_CAPACITY) * gw;
    ctx.fillRect(x - 0.5, gy + (g % 50 ? 7 : 2), 1, gh - (g % 50 ? 7 : 2));
  }
  ctx.strokeStyle = low && blink(3) ? '#ff6b6b' : '#495057';
  ctx.lineWidth = 1;
  roundRectPath(ctx, gx, gy, gw, gh, 3);
  ctx.stroke();

  // Wave number.
  drawText('WAVE', LW - 8, y0 + 10, 9, '#adb5bd', 'right');
  drawText(String(game.wave), LW - 8, y0 + 27, 15, '#ffffff', 'right');
}

/** Mute, pause and pad-toggle buttons (top right on every screen). */
function drawHudButtons() {
  for (const b of currentButtons()) {
    if (!['mute', 'pause', 'pad'].includes(b.id)) continue;
    const cx = b.x + b.w / 2, cy = b.y + b.h / 2;
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    roundRectPath(ctx, b.x, b.y, b.w, b.h, 5);
    ctx.fill();
    ctx.strokeStyle = '#495057';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#dee2e6';
    ctx.strokeStyle = '#dee2e6';
    if (b.id === 'mute') {
      ctx.beginPath();                          // speaker
      ctx.moveTo(cx - 7, cy - 3); ctx.lineTo(cx - 4, cy - 3); ctx.lineTo(cx, cy - 7);
      ctx.lineTo(cx, cy + 7); ctx.lineTo(cx - 4, cy + 3); ctx.lineTo(cx - 7, cy + 3);
      ctx.closePath(); ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      if (Sfx.muted) {
        ctx.strokeStyle = '#ff6b6b';
        ctx.moveTo(cx + 2, cy - 4); ctx.lineTo(cx + 8, cy + 4);
        ctx.moveTo(cx + 8, cy - 4); ctx.lineTo(cx + 2, cy + 4);
      } else {
        ctx.arc(cx + 1, cy, 4, -Math.PI / 3, Math.PI / 3);
        ctx.moveTo(cx + 3.5, cy - 6);
        ctx.arc(cx + 1, cy, 7, -Math.PI / 3, Math.PI / 3);
      }
      ctx.stroke();
    } else if (b.id === 'pause') {
      if (game.paused) {
        drawArrow(cx + 1, cy, 6, DIR.RIGHT, '#69db7c');
      } else {
        ctx.fillRect(cx - 5, cy - 6, 3.5, 12);
        ctx.fillRect(cx + 1.5, cy - 6, 3.5, 12);
      }
    } else if (b.id === 'pad') {
      const col = game.showPad ? '#ffd43b' : '#868e96';
      [DIR.UP, DIR.DOWN, DIR.LEFT, DIR.RIGHT].forEach(d => drawArrow(cx + d.x * 5.5, cy + d.y * 5.5, 3.2, d, col));
    }
  }
}

function drawPauseOverlay() {
  ctx.fillStyle = 'rgba(0,0,0,0.6)';
  ctx.fillRect(0, 0, LW, LH);
  drawText('PAUSED', LW / 2, LH / 2 - 14, 30, '#ffd43b', 'center', { stroke: '#000', strokeWidth: 5 });
  drawText('PRESS P OR TAP TO RESUME', LW / 2, LH / 2 + 20, 11, '#f1f3f5', 'center');
}

/* --- Title screen -------------------------------------------------------------
 * A night-time gas station under a yellow canopy, a road with a looping chase,
 * and alternating pages for the cast and the top-ten table.
 * -------------------------------------------------------------------------- */
function drawTitle() {
  // Night sky with twinkling stars.
  const sky = ctx.createLinearGradient(0, 0, 0, 230);
  sky.addColorStop(0, '#0b1026');
  sky.addColorStop(1, '#23284a');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, LW, 230);
  const rand = seededRandom(7);
  for (let i = 0; i < 40; i++) {
    const x = rand() * LW, y = rand() * 150, phase = rand() * 6;
    ctx.fillStyle = `rgba(255,255,255,${0.3 + 0.5 * Math.abs(Math.sin(game.t * 1.5 + phase))})`;
    ctx.fillRect(x, y, 1.5, 1.5);
  }

  drawText('GAS MAN', LW / 2, 56, 48, '#ffd43b', 'center', { stroke: '#c92a2a', strokeWidth: 8 });

  drawCanopy();
  drawTitleRoad();

  if (game.titlePage === 0) drawCast();
  else drawHighScoreTable(290);

  if (blink(1.6)) drawText('PRESS ENTER OR TAP TO START', LW / 2, 528, 13, '#ffffff', 'center');
  drawText('ARROWS / WASD / SWIPE / STICK: DRIVE   P: PAUSE   M: MUTE', LW / 2, 552, 9, '#868e96', 'center');
}

function drawCanopy() {
  // Forecourt.
  ctx.fillStyle = '#3d4148';
  ctx.fillRect(0, 205, LW, 17);
  // Light cones under the canopy.
  for (let i = 0; i < 4; i++) {
    const x = 120 + i * 70;
    const flicker = 0.12 + 0.03 * Math.sin(game.t * 13 + i * 3);
    ctx.fillStyle = `rgba(255, 245, 200, ${flicker})`;
    ctx.beginPath();
    ctx.moveTo(x - 6, 122); ctx.lineTo(x + 6, 122); ctx.lineTo(x + 26, 214); ctx.lineTo(x - 26, 214);
    ctx.closePath(); ctx.fill();
  }
  // Support posts.
  ctx.fillStyle = '#adb5bd';
  ctx.fillRect(98, 120, 8, 88);
  ctx.fillRect(LW - 106, 120, 8, 88);
  // Canopy slab (yellow) with a red stripe and lettering.
  ctx.fillStyle = '#b08900';
  ctx.fillRect(56, 117, LW - 112, 6);
  ctx.fillStyle = '#ffd000';
  ctx.fillRect(56, 88, LW - 112, 30);
  ctx.fillStyle = '#fff3bf';
  ctx.fillRect(56, 88, LW - 112, 3);
  ctx.fillStyle = '#e03131';
  ctx.fillRect(56, 110, LW - 112, 4);
  drawText('FUEL  *  COFFEE  *  OPEN 24 HRS', LW / 2, 101, 11, '#7a1f1f', 'center');
  for (let i = 0; i < 4; i++) {                // downlights
    ctx.fillStyle = blink(0.7, i * 0.3) || i !== 2 ? '#fffbe6' : '#868e96';
    ctx.fillRect(114 + i * 70, 122, 12, 2);
  }
  // Pump island and two pumps with running gallon counters.
  ctx.fillStyle = '#868e96';
  ctx.fillRect(150, 196, LW - 300, 10);
  [190, LW - 190].forEach((x, i) => {
    ctx.fillStyle = '#e03131';
    roundRectPath(ctx, x - 11, 158, 22, 38, 3);
    ctx.fill();
    ctx.fillStyle = '#f8f9fa';
    ctx.fillRect(x - 8, 162, 16, 9);
    const gallons = ((game.t * 9 + i * 37) % 99.9).toFixed(1);
    drawText(gallons, x, 167, 7, '#2b8a3e', 'center');
    ctx.fillStyle = '#212529';
    ctx.fillRect(x - 8, 175, 16, 3);
    ctx.strokeStyle = '#212529';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(x + 11, 180);
    ctx.quadraticCurveTo(x + 20, 190, x + 15, 199);
    ctx.stroke();
  });
}

/** The looping chase: chasers pursue the SUV one way, then it turns the tables after a coffee. */
function drawTitleRoad() {
  const top = 222, y = 242;
  ctx.fillStyle = '#202329';
  ctx.fillRect(0, top, LW, 40);
  ctx.fillStyle = '#cfd4da';
  ctx.fillRect(0, top, LW, 2);
  ctx.fillRect(0, top + 38, LW, 2);
  const offset = (game.t * 60) % 32;
  ctx.fillStyle = 'rgba(255,212,59,0.5)';
  for (let x = -32 + offset; x < LW; x += 32) ctx.fillRect(x, y - 0.75, 14, 1.5);

  const cycle = 12, half = cycle / 2, t = game.t % cycle, span = LW + 260;
  if (t < half) {
    // Right to left: the SUV is being chased.
    const lead = LW + 30 - (t / half) * span;
    drawVehicle('suv', lead, y, Math.PI);
    CHASER_DEFS.forEach((d, i) => drawVehicle('police', lead + 46 + i * 30, y, Math.PI, { phase: i * 0.5 }));
  } else {
    // Left to right: coffee burst, the chasers flee.
    const lead = -40 + ((t - half) / half) * span;
    drawVehicle('suv', lead - 150, y, 0, { burst: true });
    CHASER_DEFS.forEach((d, i) => drawVehicle('police', lead - i * 30, y, 0, { frightened: true, flash: blink(4) }));
  }
}

function drawCast() {
  drawText('THE CHASERS', LW / 2, 284, 12, '#ffd43b', 'center');
  CHASER_DEFS.forEach((d, i) => {
    const y = 306 + i * 30;
    drawVehicle('police', 70, y, 0, { scale: 1.3, phase: i * 0.5 });
    drawText(d.name, 104, y - 6, 12, d.color);
    drawText(d.blurb, 104, y + 8, 9, '#adb5bd');
  });

  const y = 452;
  drawText('ON THE ROAD', LW / 2, 430, 12, '#ffd43b', 'center');
  drawCan(52, y, 1.6);
  drawText(`GAS CAN  ${CONFIG.CAN_GALLONS} GAL`, 66, y, 9, '#f1f3f5');
  drawCoffee(196, y, 1.4);
  drawText(`COFFEE  ${CONFIG.COFFEE_BURST_SEC}s BURST`, 208, y, 9, '#f1f3f5');
  drawVehicle('tanker', 338, y, 0, { scale: 0.8 });
  drawText(`${CONFIG.TANKER_GALLONS} GAL`, 360, y, 9, '#f1f3f5');
  drawText(`CAUGHT = ${CONFIG.TICKET_GALLONS} GAL TICKET    EMPTY TANK = LOSE A LIFE`, LW / 2, 482, 9, '#ff8787', 'center');
  drawText(`TANK HOLDS ${CONFIG.TANK_CAPACITY} GAL - SPARE FUEL BECOMES POINTS`, LW / 2, 498, 9, '#8ce99a', 'center');
}

function drawHighScoreTable(top) {
  drawText('TOP TEN DRIVERS', LW / 2, top, 13, '#ffd43b', 'center');
  drawText('RANK  NAME     SCORE   WAVE', LW / 2, top + 20, 9, '#868e96', 'center');
  HighScores.list().forEach((e, i) => {
    const y = top + 38 + i * 19;
    const mine = i === game.lastEntryRank;
    const color = mine ? (blink(3) ? '#ffd43b' : '#ffffff') : i === 0 ? '#ffd43b' : '#f1f3f5';
    const line = `${String(i + 1).padStart(2)}.   ${e.name}   ${String(e.score).padStart(7)}   ${String(e.wave).padStart(3)}`;
    drawText(line, LW / 2, y, 12, color, 'center');
  });
}

/* --- Initials entry --------------------------------------------------------- */
function initialsLayout() {
  const cy = 300;
  return {
    cy,
    slots: [0, 1, 2].map(i => {
      const x = LW / 2 + (i - 1) * 70;
      return { x, up: { x: x - 26, y: cy - 78, w: 52, h: 36 }, down: { x: x - 26, y: cy + 42, w: 52, h: 36 } };
    }),
    ok: { x: LW / 2 - 60, y: cy + 104, w: 120, h: 40 },
  };
}

function drawInitials() {
  const lay = initialsLayout();
  const ini = game.initials;
  drawText('NEW HIGH SCORE!', LW / 2, 110, 26, '#ffd43b', 'center', { stroke: '#c92a2a', strokeWidth: 6 });
  drawText(String(game.score), LW / 2, 152, 22, '#ffffff', 'center');
  drawText(`REACHED WAVE ${game.wave}`, LW / 2, 178, 10, '#adb5bd', 'center');

  lay.slots.forEach((slot, i) => {
    const active = i === ini.pos;
    [[slot.up, DIR.UP], [slot.down, DIR.DOWN]].forEach(([b, d]) => {
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      roundRectPath(ctx, b.x, b.y, b.w, b.h, 6);
      ctx.fill();
      drawArrow(b.x + b.w / 2, b.y + b.h / 2, 8, d, active ? '#ffd43b' : '#868e96');
    });
    ctx.fillStyle = active ? '#3b2f00' : '#1c1f24';
    roundRectPath(ctx, slot.x - 26, lay.cy - 34, 52, 68, 8);
    ctx.fill();
    ctx.strokeStyle = active && blink(3) ? '#ffd43b' : '#495057';
    ctx.lineWidth = 2;
    ctx.stroke();
    drawText(ALPHABET[ini.letters[i]], slot.x, lay.cy + 2, 40, active ? '#ffd43b' : '#ffffff', 'center');
  });

  const ok = lay.ok;
  ctx.fillStyle = '#2b8a3e';
  roundRectPath(ctx, ok.x, ok.y, ok.w, ok.h, 8);
  ctx.fill();
  drawText('OK', LW / 2, ok.y + ok.h / 2 + 1, 18, '#ffffff', 'center');

  drawText('UP/DOWN: LETTER   LEFT/RIGHT: MOVE   ENTER: SAVE', LW / 2, 480, 9, '#868e96', 'center');
  drawText('OR TYPE YOUR INITIALS', LW / 2, 496, 9, '#868e96', 'center');
}

/* --- On-screen arrow pad (drawn in screen space) ---------------------------- */
function layoutPad() {
  const size = Math.max(110, Math.min(190, Math.min(view.cw, view.ch) * 0.3));
  const right = view.cw - (view.ox + LW * view.scale);
  const bottom = view.ch - (view.oy + LH * view.scale);
  pad.r = size / 2;
  if (right >= size + 20) {             // landscape: use the side margin
    pad.cx = view.cw - right / 2;
    pad.cy = view.ch - pad.r - 30;
    pad.alpha = 1;
  } else if (bottom >= size + 10) {     // portrait: use the bottom margin
    pad.cx = view.cw / 2;
    pad.cy = view.ch - bottom / 2;
    pad.alpha = 1;
  } else {                              // no room: overlay translucently
    pad.cx = view.cw - pad.r - 14;
    pad.cy = view.ch - pad.r - 14;
    pad.alpha = 0.45;
  }
}

function drawPad() {
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  ctx.globalAlpha = pad.alpha;
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(pad.cx, pad.cy, pad.r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  for (const d of [DIR.UP, DIR.DOWN, DIR.LEFT, DIR.RIGHT]) {
    const pressed = pad.dir === d;
    const x = pad.cx + d.x * pad.r * 0.58, y = pad.cy + d.y * pad.r * 0.58;
    ctx.fillStyle = pressed ? 'rgba(255,212,59,0.35)' : 'rgba(255,255,255,0.08)';
    ctx.beginPath();
    ctx.arc(x, y, pad.r * 0.3, 0, Math.PI * 2);
    ctx.fill();
    drawArrow(x, y, pad.r * 0.15, d, pressed ? '#ffd43b' : '#dee2e6');
  }
  ctx.globalAlpha = 1;
}

/* --- Frame render ------------------------------------------------------------ */
function render() {
  // Letterbox bars.
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#07080a';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Everything else is drawn in logical units.
  const k = view.scale * view.dpr;
  ctx.setTransform(k, 0, 0, k, view.ox * view.dpr, view.oy * view.dpr);
  ctx.fillStyle = '#0d0f13';
  ctx.fillRect(0, 0, LW, LH);

  if (game.state === 'title') drawTitle();
  else if (game.state === 'initials') drawInitials();
  else drawPlayfield();

  if (game.paused) drawPauseOverlay();
  drawHudButtons();

  if (padVisible()) drawPad();
}

/* ============================================================================
 * 9. MAIN LOOP
 * ========================================================================== */
function resize() {
  view.dpr = window.devicePixelRatio || 1;
  view.cw = window.innerWidth;
  view.ch = window.innerHeight;
  canvas.width = Math.round(view.cw * view.dpr);
  canvas.height = Math.round(view.ch * view.dpr);
  canvas.style.width = view.cw + 'px';
  canvas.style.height = view.ch + 'px';
  // Fit the logical playfield inside the window, preserving its aspect ratio.
  view.scale = Math.min(view.cw / LW, view.ch / LH);
  view.ox = (view.cw - LW * view.scale) / 2;
  view.oy = (view.ch - LH * view.scale) / 2;
  buildMazeCache();
  layoutPad();
}

window.addEventListener('resize', resize);
window.addEventListener('orientationchange', () => setTimeout(resize, 200));

let lastTime = performance.now();
function frame(now) {
  const dt = Math.min(0.1, (now - lastTime) / 1000);
  lastTime = now;
  pollGamepad(dt);
  // Fixed small sub-steps keep movement and collisions reliable on slow frames.
  const steps = Math.max(1, Math.ceil(dt * 120));
  for (let i = 0; i < steps; i++) update(dt / steps);
  render();
  requestAnimationFrame(frame);
}

resize();
game.best = HighScores.best();
canvas.focus();
requestAnimationFrame(frame);
