// main.js - Chess 3D: game flow, on-screen buttons, touch/keyboard input, computer
// player and saving. Rules come from the shared ../chess/engine.js; drawing from scene3d.js.
import { Board3D } from './scene3d.js';
import { Sound } from './sound.js';

const Engine = window.ChessEngineFactory();
const LEVELS = ['beginner', 'easy', 'medium', 'hard'];
const LEVEL_NAME = { beginner: 'Beginner', easy: 'Easy', medium: 'Medium', hard: 'Hard' };
const VIEWS = ['player', 'top', 'side'];
const VIEW_NAME = { player: 'Player view', top: 'Top-down', side: 'Side view' };
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const $ = id => document.getElementById(id);

// ------------------------------------------------------------------ storage
const Store = {
  get(key, fallback) {
    try { const v = localStorage.getItem('chess3d.' + key); return v === null ? fallback : JSON.parse(v); }
    catch (e) { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem('chess3d.' + key, JSON.stringify(value)); } catch (e) { /* ignore */ }
  }
};

const settings = {
  theme: Store.get('theme', 'classic') === 'lake' ? 'lake' : 'classic',
  muted: !!Store.get('muted', false),
  reduced: !!Store.get('reduced', false),
  view: VIEWS.includes(Store.get('view', 'player')) ? Store.get('view', 'player') : 'player'
};
let record = Store.get('record', null);
if (!record || typeof record !== 'object') record = {};
for (const l of LEVELS) { const r = record[l] || {}; record[l] = { w: r.w | 0, l: r.l | 0, d: r.d | 0 }; }
let setup = Store.get('setup', null) || {};
setup = {
  mode: setup.mode === '2p' ? '2p' : 'cpu',
  level: LEVELS.includes(setup.level) ? setup.level : 'easy',
  side: ['w', 'b', 'r'].includes(setup.side) ? setup.side : 'w',
  swing: setup.swing !== false
};
Sound.muted = settings.muted;
Sound.theme = settings.theme;

// ------------------------------------------------------------------ state
const S = {
  game: null, status: null, mode: 'cpu', level: 'easy', human: 'w', swing: true, camSide: 'w',
  selected: null, cursor: 'e2', showCursor: false, hint: null,
  thinking: false, hinting: false, animating: false, recorded: false, token: 0, placeholder: false
};

let board;
try {
  board = new Board3D($('stage'));
} catch (e) {
  $('nogl').classList.remove('hidden');
  throw e;
}
board.onFps = fps => { $('fps').textContent = fps + ' fps'; };
// The speedboat queen models arrive after start-up: redraw the piece pictures that show them.
board.onModelsReady = () => {
  if (!S.game) return;
  renderUI();
  if (!isHidden('setup')) renderSetup();
  if (promoState) drawPromo();
};
board.setReduced(settings.reduced);

const other = c => (c === 'w' ? 'b' : 'w');
const isOver = () => !!(S.status && S.status.over);
const show = id => $(id).classList.remove('hidden');
const hide = id => $(id).classList.add('hidden');
const isHidden = id => $(id).classList.contains('hidden');
function modalOpen() { return !isHidden('promo') || !isHidden('confirm') || !isHidden('setup'); }
function humanTurn() {
  return S.game && !isOver() && !S.thinking && !S.animating && !S.placeholder && (S.mode === '2p' || S.game.turn() === S.human);
}
function sideName(c) {
  if (settings.theme === 'lake') return c === 'w' ? 'White Fleet' : 'Navy Fleet';
  return c === 'w' ? 'White' : 'Black';
}
function cameraSide() {
  if (S.mode === 'cpu') return S.human;
  return S.swing ? S.game.turn() : S.camSide;
}

// ------------------------------------------------------------------ computer player (Web Worker)
const AI = {
  worker: null, failed: false, nextId: 0, pending: null,
  ensure() {
    if (this.worker || this.failed) return this.worker;
    try {
      const w = window.ChessEngineFactory.createWorker();
      w.onmessage = e => this.receive(e.data);
      w.onerror = () => {
        this.failed = true; this.worker = null;
        if (this.pending) this.runInline(this.pending.payload);
      };
      this.worker = w;
    } catch (e) { this.failed = true; this.worker = null; }
    return this.worker;
  },
  ask(level, cb) {
    const payload = { id: ++this.nextId, startFen: S.game.startFen, level, moves: S.game.history.map(h => h.uci) };
    this.pending = { id: payload.id, cb, payload };
    const w = this.ensure();
    if (w) w.postMessage(payload); else this.runInline(payload);
  },
  runInline(payload) { // fallback: think on the page
    setTimeout(() => {
      if (this.pending && this.pending.id === payload.id) this.receive(Engine.handleWorkerMessage(payload));
    }, 60);
  },
  receive(r) {
    if (!this.pending || !r || r.id !== this.pending.id) return;
    const cb = this.pending.cb;
    this.pending = null;
    cb(r);
  },
  cancel() {
    if (!this.pending) return;
    this.pending = null;
    if (this.worker) { this.worker.terminate(); this.worker = null; }
  }
};

// ------------------------------------------------------------------ drawing the HUD
function refreshHighlights() {
  const g = S.game, st = S.status, last = g.history[g.history.length - 1];
  const targets = S.selected ? g.moves(S.selected).map(m => ({ sq: m.to, capture: m.capture })) : [];
  const seen = new Set();
  const uniq = targets.filter(t => (seen.has(t.sq) ? false : seen.add(t.sq)));
  let check = null;
  if (st.check && (!st.over || st.reason === 'checkmate')) check = g.kingSquare(g.turn());
  board.setHighlights({
    selected: S.selected, targets: uniq, last: last ? { from: last.from, to: last.to } : null,
    check, cursor: S.showCursor ? S.cursor : null, hint: S.hint
  });
}

function capturedBy(color) {
  const order = 'qrbnp';
  return S.game.history.filter(h => h.color === color && h.captured).map(h => h.captured)
    .sort((a, b) => order.indexOf(a) - order.indexOf(b));
}
function material(color) {
  return S.game.pieces().reduce((s, p) => s + (p.color === color ? VALUE[p.type] : 0), 0);
}

function renderUI() {
  const g = S.game, st = S.status, turn = g.turn(), lake = settings.theme === 'lake';
  let t;
  if (S.placeholder) t = 'Pick a game to start';
  else if (st.over) t = resultText(st).title;
  else if (S.thinking) t = (lake ? 'Computer is charting a course' : 'Computer is thinking') + '…';
  else if (S.hinting) t = 'Looking for a hint…';
  else {
    t = S.mode === 'cpu' ? (turn === S.human ? 'Your move' : 'Computer to move') + ' (' + sideName(turn) + ')' : sideName(turn) + ' to move';
    if (st.check) t = (lake ? '⚠ Wake warning! ' : 'Check! ') + t;
  }
  $('status').textContent = t;
  $('status').classList.toggle('thinking', S.thinking);
  $('turnChip').className = 'chip ' + (turn === 'w' ? 'w' : 'b');

  const diff = material('w') - material('b');
  for (const color of ['w', 'b']) {
    const el = $(color === 'w' ? 'capW' : 'capB');
    const imgs = capturedBy(color).map(tp => `<img alt="${tp}" src="${board.previewImage(settings.theme, other(color), tp)}">`).join('');
    const adv = color === 'w' ? diff : -diff;
    const who = S.mode === 'cpu' ? (color === S.human ? 'You' : 'Computer') : sideName(color);
    el.innerHTML = `<b>${who}</b>${imgs}${adv > 0 ? `<span class="adv">+${adv}</span>` : ''}`;
    el.classList.toggle('active', !st.over && turn === color);
  }

  const h = g.history, ml = $('moves');
  if (!h.length) ml.innerHTML = '<li class="empty">No moves yet</li>';
  else {
    let html = '';
    for (let k = 0; k < h.length; k += 2) {
      html += `<li><span class="num">${k / 2 + 1}.</span><span${k === h.length - 1 ? ' class="cur"' : ''}>${h[k].san}</span>` +
        `<span${k + 1 === h.length - 1 ? ' class="cur"' : ''}>${h[k + 1] ? h[k + 1].san : ''}</span></li>`;
    }
    ml.innerHTML = html;
    ml.scrollTop = ml.scrollHeight;
  }

  $('bUndo').disabled = S.placeholder || !h.length || (S.mode === 'cpu' && !h.some(x => x.color === S.human));
  $('bHint').disabled = !humanTurn() || S.hinting;
  $('bResign').disabled = isOver() || S.placeholder;
  $('bDraw').disabled = isOver() || S.placeholder;
  $('bDraw').classList.toggle('hidden', S.mode !== '2p');
  $('bMute').textContent = settings.muted ? 'Muted' : 'Sound';
  $('bMute').setAttribute('aria-pressed', String(settings.muted));
  $('bCam').title = 'Camera: ' + VIEW_NAME[settings.view] + ' (C)';
  $('camName').textContent = VIEW_NAME[settings.view];
}

function refresh() { refreshHighlights(); renderUI(); }

// ------------------------------------------------------------------ moves
function legal(from) { return S.game.moves(from); }

function handleSquare(sq) {
  if (!humanTurn()) return;
  const g = S.game, p = g.get(sq);
  if (S.selected && S.selected !== sq && legal(S.selected).some(m => m.to === sq)) { tryMove(S.selected, sq); return; }
  if (p && p.color === g.turn()) S.selected = S.selected === sq ? null : sq;
  else S.selected = null;
  S.cursor = sq;
  refresh();
}

function tryMove(from, to) {
  const opts = legal(from).filter(m => m.to === to);
  if (!opts.length) return;
  if (opts[0].promotion) showPromo(S.game.turn(), choice => { if (choice) commitMove(from + to + choice); else refresh(); });
  else commitMove(opts[0].uci);
}

async function commitMove(uci) {
  if (S.hinting) { AI.cancel(); S.hinting = false; }
  board.finishAll();
  const rec = S.game.move(uci);
  if (!rec) { refresh(); return; }
  const token = S.token;
  S.selected = null; S.hint = null;
  S.status = S.game.status();
  S.animating = true;
  const st = S.status;
  // Show the move list straight away; the board catches up with the animation.
  board.setHighlights({ last: { from: rec.from, to: rec.to } });
  renderUI();
  await board.animateMove(rec, {
    onLand: () => {
      if (st.check && st.reason !== 'checkmate') Sound.play('check');
      else if (rec.captured) Sound.play('capture');
      else Sound.play('move');
    }
  });
  if (token !== S.token) return; // undone or a new game started meanwhile
  S.animating = false;
  board.syncPieces(S.game);
  refresh();
  saveGame();
  if (st.over) { gameOver(); return; }
  if (S.mode === '2p' && S.swing) board.setView(settings.view, S.game.turn());
  computerTurn();
}

function computerTurn() {
  if (S.mode !== 'cpu' || isOver() || S.placeholder || S.game.turn() === S.human || S.thinking) return;
  S.thinking = true;
  renderUI();
  const token = ++S.token, t0 = performance.now();
  AI.ask(S.level, r => {
    const wait = Math.max(0, 450 - (performance.now() - t0));
    setTimeout(async () => {
      if (token !== S.token || !r.move) { if (token === S.token) { S.thinking = false; renderUI(); } return; }
      await board.flashSquare(r.move.slice(0, 2)); // show which piece is about to move
      if (token !== S.token) return;
      S.thinking = false;
      commitMove(r.move);
    }, wait);
  });
}

function stopThinking() {
  S.token++;
  AI.cancel();
  board.finishAll();
  S.thinking = false; S.hinting = false; S.animating = false;
}

// ------------------------------------------------------------------ game lifecycle
function startGame() {
  stopThinking();
  S.game = new Engine.Game();
  S.mode = setup.mode; S.level = setup.level; S.swing = setup.swing;
  S.human = setup.mode === 'cpu' ? (setup.side === 'r' ? (Math.random() < 0.5 ? 'w' : 'b') : setup.side) : 'w';
  S.camSide = S.mode === 'cpu' ? S.human : 'w';
  S.selected = null; S.hint = null; S.recorded = false; S.placeholder = false;
  S.cursor = S.human === 'b' ? 'e7' : 'e2';
  S.status = S.game.status();
  hide('setup'); hide('banner');
  board.syncPieces(S.game);
  board.setView(settings.view, cameraSide());
  refresh();
  saveGame();
  computerTurn();
}

function saveGame() {
  if (!S.game || S.placeholder) return;
  Store.set('game', { game: S.game.toJSON(), mode: S.mode, level: S.level, human: S.human, swing: S.swing, camSide: S.camSide, recorded: S.recorded });
}

function loadGame() {
  const d = Store.get('game', null);
  if (!d || !d.game) return false;
  try {
    S.game = Engine.Game.fromJSON(d.game);
    S.mode = d.mode === '2p' ? '2p' : 'cpu';
    S.level = LEVELS.includes(d.level) ? d.level : 'easy';
    S.human = d.human === 'b' ? 'b' : 'w';
    S.swing = d.swing !== false; S.camSide = d.camSide === 'b' ? 'b' : 'w'; S.recorded = !!d.recorded;
    S.status = S.game.status();
    S.cursor = S.human === 'b' ? 'e7' : 'e2';
    return true;
  } catch (e) { return false; }
}

function gameOver() {
  const st = S.status;
  const won = S.mode === 'cpu' && st.winner === S.human;
  const lost = S.mode === 'cpu' && st.winner && st.winner !== S.human;
  if (S.mode === 'cpu' && !S.recorded) {
    const r = record[S.level];
    if (won) r.w++; else if (lost) r.l++; else r.d++;
    S.recorded = true;
    Store.set('record', record);
    saveGame();
  }
  setTimeout(() => {
    if (!isOver()) return;
    Sound.play(lost ? 'lose' : st.winner ? 'win' : 'draw');
    showBanner();
  }, 700);
}

function resultText(st) {
  const lake = settings.theme === 'lake', w = st.winner, l = w ? other(w) : null;
  let title, sub = '';
  switch (st.reason) {
    case 'checkmate':
      title = lake ? 'Checkmate — Dead in the water!' : `Checkmate — ${sideName(w)} wins`;
      if (lake) sub = `${sideName(w)} wins.`;
      break;
    case 'stalemate':
      title = lake ? 'Stalemate — Becalmed.' : 'Draw by stalemate';
      sub = `${sideName(S.game.turn())} has no legal move but is not in check.`;
      break;
    case 'repetition':
      title = lake ? 'Draw — Going in circles' : 'Draw by threefold repetition';
      if (lake) sub = 'The same position came up three times.';
      break;
    case 'fifty':
      title = lake ? 'Draw — Drifting nowhere' : 'Draw by the 50-move rule';
      sub = '50 moves each with no capture or pawn move.';
      break;
    case 'insufficient':
      title = lake ? 'Draw — Not enough fleet left' : 'Draw by insufficient material';
      sub = 'Neither side has enough pieces left to checkmate.';
      break;
    case 'agreed': title = 'Draw agreed'; break;
    case 'resign': title = `${sideName(l)} resigns — ${sideName(w)} wins`; break;
    default: title = 'Game over';
  }
  if (S.mode === 'cpu') sub = (sub ? sub + ' ' : '') + (w === S.human ? 'You win!' : w ? 'The computer wins.' : "It's a draw.");
  return { title, sub };
}

function showBanner() {
  const t = resultText(S.status);
  $('bannerTitle').textContent = t.title;
  $('bannerSub').textContent = t.sub;
  show('banner');
  $('bAgain').focus();
}

function undo() {
  const g = S.game;
  if (!g || S.placeholder || !g.history.length) return;
  if (S.mode === 'cpu') {
    if (!g.history.some(h => h.color === S.human)) return;
    stopThinking();
    do { g.undo(); } while (g.history.length && g.turn() !== S.human); // their move plus the computer's reply
  } else {
    stopThinking();
    g.undo();
  }
  S.selected = null; S.hint = null;
  S.status = g.status();
  hide('banner');
  board.syncPieces(g);
  if (S.mode === '2p' && S.swing) board.setView(settings.view, g.turn());
  refresh();
  saveGame();
  computerTurn();
}

function hint() {
  if (!humanTurn() || S.hinting) return;
  S.hinting = true; S.hint = null;
  renderUI();
  const token = S.token;
  AI.ask('medium', r => {
    if (token !== S.token) return;
    S.hinting = false;
    if (r.move) S.hint = { from: r.move.slice(0, 2), to: r.move.slice(2, 4) };
    refresh();
  });
}

function resign() {
  if (isOver() || S.placeholder) return;
  const loser = S.mode === 'cpu' ? S.human : S.game.turn();
  ask('Resign?', `${sideName(loser)} gives up this game.`, 'Resign', () => {
    stopThinking();
    S.game.end('resign', other(loser));
    S.status = S.game.status();
    board.syncPieces(S.game);
    refresh(); saveGame(); gameOver();
  });
}

function offerDraw() {
  if (isOver() || S.mode !== '2p') return;
  const off = S.game.turn();
  ask('Draw offer', `${sideName(off)} offers a draw. ${sideName(other(off))}, do you accept?`, 'Accept', () => {
    S.game.end('agreed', null);
    S.status = S.game.status();
    refresh(); saveGame(); gameOver();
  }, 'Decline');
}

function setTheme(theme) {
  settings.theme = theme === 'lake' ? 'lake' : 'classic';
  Sound.theme = settings.theme;
  Store.set('theme', settings.theme);
  document.body.className = 'theme-' + settings.theme;
  board.setTheme(settings.theme, S.game); // instant, keeps the game
  refresh();
  if (!isHidden('banner')) showBanner();
  if (promoState) drawPromo();
  renderSetup();
}

function toggleMute() {
  settings.muted = !settings.muted;
  Sound.muted = settings.muted;
  Store.set('muted', settings.muted);
  renderUI();
  if (!settings.muted) Sound.play('move');
}

function cycleCamera() {
  settings.view = VIEWS[(VIEWS.indexOf(settings.view) + 1) % VIEWS.length];
  Store.set('view', settings.view);
  board.setView(settings.view, cameraSide());
  renderUI();
  const n = $('camName');
  n.classList.remove('flash'); void n.offsetWidth; n.classList.add('flash');
}

function setReduced(on) {
  settings.reduced = !!on;
  Store.set('reduced', settings.reduced);
  board.setReduced(settings.reduced);
}

function toggleFps() { $('fps').classList.toggle('hidden'); }

// ------------------------------------------------------------------ dialogs
let confirmCb = null;
function ask(title, text, yes, cb, no) {
  $('confirmTitle').textContent = title;
  $('confirmText').textContent = text;
  $('confirmYes').textContent = yes || 'Yes';
  $('confirmNo').textContent = no || 'Cancel';
  confirmCb = cb;
  show('confirm');
  $('confirmNo').focus();
}
$('confirmYes').addEventListener('click', () => { const cb = confirmCb; confirmCb = null; hide('confirm'); if (cb) cb(); });
$('confirmNo').addEventListener('click', () => { confirmCb = null; hide('confirm'); });

let promoState = null;
const PROMO_NAMES = {
  classic: { q: 'Queen', r: 'Rook', b: 'Bishop', n: 'Knight' },
  lake: { q: 'Speedboat', r: 'Lighthouse', b: 'Sailboat', n: 'Jet ski' }
};
function showPromo(color, cb) {
  promoState = { color, cb };
  drawPromo();
  show('promo');
  const first = $('promoChoices').querySelector('button');
  if (first) first.focus();
}
function drawPromo() {
  const lake = settings.theme === 'lake';
  $('promoTitle').textContent = lake ? 'Pick your new ride!' : 'Promote pawn';
  $('promoChoices').innerHTML = ['q', 'r', 'b', 'n'].map(t =>
    `<button data-p="${t}"><img alt="" src="${board.previewImage(settings.theme, promoState.color, t)}"><span>${PROMO_NAMES[settings.theme][t]}</span></button>`).join('');
}
function closePromo(choice) {
  if (!promoState) return;
  const cb = promoState.cb;
  promoState = null;
  hide('promo');
  cb(choice);
}
$('promoChoices').addEventListener('click', e => { const b = e.target.closest('button'); if (b) closePromo(b.dataset.p); });
$('promoCancel').addEventListener('click', () => closePromo(null));

// ------------------------------------------------------------------ setup screen
function renderSetup() {
  const lake = settings.theme === 'lake';
  $('setupTitle').textContent = lake ? 'Lake Day Chess 3D' : 'Chess 3D';
  $('setupSub').textContent = lake ? 'White Fleet vs Navy Fleet' : 'Pick your game';
  $('sideW').textContent = lake ? 'White Fleet' : 'White';
  $('sideB').textContent = lake ? 'Navy Fleet' : 'Black';
  $('preview').innerHTML = ['k', 'q', 'r', 'b', 'n', 'p'].map((t, k) =>
    `<img alt="" src="${board.previewImage(settings.theme, k % 2 ? 'b' : 'w', t)}">`).join('');
  const vals = { theme: settings.theme, mode: setup.mode, level: setup.level, side: setup.side };
  document.querySelectorAll('#setup .seg').forEach(seg => {
    seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.val === vals[seg.dataset.group])));
  });
  $('rowLevel').classList.toggle('hidden', setup.mode !== 'cpu');
  $('rowSide').classList.toggle('hidden', setup.mode !== 'cpu');
  $('rowSwing').classList.toggle('hidden', setup.mode !== '2p');
  $('optSwing').checked = setup.swing;
  $('optReduce').checked = settings.reduced;
  const r = record[setup.level];
  $('record').textContent = `Your record vs ${LEVEL_NAME[setup.level]}: ${r.w} won · ${r.l} lost · ${r.d} drawn`;
  $('bResume').classList.toggle('hidden', !(S.game && !isOver() && !S.placeholder));
}
function openSetup() { renderSetup(); show('setup'); $('bStart').focus(); }

$('setup').addEventListener('click', e => {
  const b = e.target.closest('.seg button');
  if (!b) return;
  const group = b.parentNode.dataset.group, val = b.dataset.val;
  if (group === 'theme') setTheme(val);
  else { setup[group] = val; Store.set('setup', setup); renderSetup(); }
});
$('optSwing').addEventListener('change', e => {
  setup.swing = e.target.checked; Store.set('setup', setup);
  if (S.mode === '2p' && !S.placeholder) { S.swing = setup.swing; S.camSide = S.game.turn(); saveGame(); }
});
$('optReduce').addEventListener('change', e => setReduced(e.target.checked));
$('bStart').addEventListener('click', () => { Sound.unlock(); startGame(); });
$('bResume').addEventListener('click', () => { hide('setup'); refresh(); });

// ------------------------------------------------------------------ buttons
$('bUndo').addEventListener('click', undo);
$('bNew').addEventListener('click', openSetup);
$('bHint').addEventListener('click', hint);
$('bTheme').addEventListener('click', () => setTheme(settings.theme === 'lake' ? 'classic' : 'lake'));
$('bCam').addEventListener('click', cycleCamera);
$('bMute').addEventListener('click', toggleMute);
$('bResign').addEventListener('click', resign);
$('bDraw').addEventListener('click', offerDraw);
$('bAgain').addEventListener('click', () => { hide('banner'); openSetup(); });
$('bView').addEventListener('click', () => hide('banner'));
$('panelToggle').addEventListener('click', () => {
  const p = $('panel'), open = p.classList.toggle('open');
  $('panelToggle').setAttribute('aria-expanded', String(open));
});
$('fps').addEventListener('click', toggleFps);

// ------------------------------------------------------------------ touch / mouse on the board
// One-finger drag orbits (OrbitControls); a tap (little movement) selects or moves.
const canvas = board.renderer.domElement;
const pointers = new Map();
let tap = null, maxPointers = 0;
canvas.addEventListener('pointerdown', e => {
  Sound.unlock();
  pointers.set(e.pointerId, true);
  maxPointers = Math.max(maxPointers, pointers.size);
  tap = pointers.size === 1 ? { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 } : null;
});
canvas.addEventListener('pointermove', e => {
  if (tap && e.pointerId === tap.id) tap.moved = Math.max(tap.moved, Math.hypot(e.clientX - tap.x, e.clientY - tap.y));
});
function pointerEnd(e) {
  pointers.delete(e.pointerId);
  const t = tap && e.pointerId === tap.id ? tap : null;
  if (t) tap = null;
  if (pointers.size === 0) {
    const three = maxPointers >= 3;
    maxPointers = 0;
    if (three) { toggleFps(); return; }
  }
  if (t && e.type === 'pointerup' && t.moved < 14 && performance.now() - t.t < 800) onTap(e.clientX, e.clientY);
}
canvas.addEventListener('pointerup', pointerEnd);
canvas.addEventListener('pointercancel', pointerEnd);
canvas.addEventListener('contextmenu', e => e.preventDefault());
// Safari can deliver a three-finger tap as touches without pointer events.
canvas.addEventListener('touchstart', e => { if (e.touches.length >= 3) maxPointers = 3; }, { passive: true });

function onTap(x, y) {
  if (!humanTurn() || modalOpen()) return;
  const targets = S.selected ? new Set(legal(S.selected).map(m => m.to)) : null;
  const sq = board.pick(x, y, targets);
  S.showCursor = false;
  if (!sq) { S.selected = null; refresh(); return; }
  handleSquare(sq);
}

// ------------------------------------------------------------------ keyboard
document.addEventListener('keydown', e => {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  Sound.unlock();
  const key = e.key, lower = key.length === 1 ? key.toLowerCase() : key;
  if (key === '?') { toggleFps(); return; }
  if (promoState) {
    if (key === 'Escape') { closePromo(null); e.preventDefault(); }
    else if ('qrbn'.includes(lower) && lower.length === 1) { closePromo(lower); e.preventDefault(); }
    return;
  }
  if (!isHidden('confirm')) { if (key === 'Escape') $('confirmNo').click(); return; }
  if (lower === 't') { setTheme(settings.theme === 'lake' ? 'classic' : 'lake'); return; }
  if (lower === 'm') { toggleMute(); return; }
  if (!isHidden('setup')) { if (key === 'Escape' && !$('bResume').classList.contains('hidden')) $('bResume').click(); return; }
  if (!isHidden('banner')) {
    if (key === 'Escape') hide('banner');
    else if (lower === 'n') { hide('banner'); openSetup(); }
    else if (lower === 'u') undo();
    return;
  }
  const onButton = document.activeElement && document.activeElement.tagName === 'BUTTON';
  const step = board.arrowStep(key);
  if (step) {
    e.preventDefault();
    if (S.showCursor) {
      const f = Math.min(7, Math.max(0, 'abcdefgh'.indexOf(S.cursor[0]) + step.df));
      const r = Math.min(8, Math.max(1, +S.cursor[1] + step.dr));
      S.cursor = 'abcdefgh'[f] + r;
    }
    S.showCursor = true;
    refreshHighlights();
    return;
  }
  if (key === 'Enter' || key === ' ') {
    if (onButton && !S.showCursor) return;
    if (onButton) document.activeElement.blur();
    e.preventDefault();
    if (!S.showCursor) { S.showCursor = true; refreshHighlights(); return; }
    handleSquare(S.cursor);
    return;
  }
  if (key === 'Escape') { S.selected = null; S.showCursor = false; refresh(); return; }
  if (lower === 'u') undo();
  else if (lower === 'n') openSetup();
  else if (lower === 'c') cycleCamera();
  else if (lower === 'h') hint();
});

// ------------------------------------------------------------------ resize / rotation
let resizeTimer = 0;
function onResize() {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => board.resize(), 60);
}
window.addEventListener('resize', onResize);
window.addEventListener('orientationchange', () => setTimeout(() => board.resize(), 250));

// ------------------------------------------------------------------ start up
document.body.className = 'theme-' + settings.theme;
// The move list starts collapsed so the whole board is visible.
if (loadGame() && !isOver()) {
  // A game was in progress: carry on where we left off.
  hide('setup');
  board.setTheme(settings.theme, S.game);
  board.setView(settings.view, cameraSide(), false);
  refresh();
  computerTurn();
} else {
  if (!S.game) { S.game = new Engine.Game(); S.status = S.game.status(); S.placeholder = true; }
  board.setTheme(settings.theme, S.game);
  board.setView(settings.view, cameraSide(), false);
  refresh();
  openSetup();
}
window.__chess3d = { S, board, settings }; // handy for debugging from the console
