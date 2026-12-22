/*
 * engine.js - chess rules + computer player. No DOM, no drawing, no input.
 *
 * Everything lives inside ChessEngineFactory() so the same source can be:
 *   - loaded with a <script> tag (game.js calls ChessEngineFactory()),
 *   - turned into a Web Worker with Function.prototype.toString() + a Blob
 *     (works from file://, Synology Web Station and GitHub Pages alike),
 *   - required from Node for the perft tests (engine.test.js).
 *
 * Board: 0x88 layout. Square = rank * 16 + file, a1 = 0, h8 = 0x77.
 * Pieces: color * 8 + type, white = 0, black = 1, types 1..6 = P N B R Q K.
 */
function ChessEngineFactory() {
  'use strict';

  var WHITE = 0, BLACK = 1;
  var PAWN = 1, KNIGHT = 2, BISHOP = 3, ROOK = 4, QUEEN = 5, KING = 6;
  var F_CAPTURE = 1, F_DOUBLE = 2, F_EP = 4, F_CASTLE = 8, F_PROMO = 16;
  var START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

  var KNIGHT_D = [33, 31, 18, 14, -33, -31, -18, -14];
  var KING_D = [1, -1, 16, -16, 15, 17, -15, -17];
  var BISHOP_D = [15, 17, -15, -17];
  var ROOK_D = [1, -1, 16, -16];
  var TYPE_CH = ' pnbrqk';
  var SAN_LETTER = ['', '', 'N', 'B', 'R', 'Q', 'K'];

  // ---- move encoding: from | to<<7 | promo<<14 | flags<<17 ----
  function mkMove(from, to, flags, promo) { return from | (to << 7) | (promo << 14) | (flags << 17); }
  function mFrom(m) { return m & 127; }
  function mTo(m) { return (m >> 7) & 127; }
  function mPromo(m) { return (m >> 14) & 7; }
  function mFlags(m) { return (m >> 17) & 31; }

  function sqName(sq) { return 'abcdefgh'.charAt(sq & 7) + ((sq >> 4) + 1); }
  function parseSq(s) {
    if (typeof s !== 'string' || s.length !== 2) return -1;
    var f = s.charCodeAt(0) - 97, r = s.charCodeAt(1) - 49;
    if (f < 0 || f > 7 || r < 0 || r > 7) return -1;
    return r * 16 + f;
  }
  function moveToUci(m) {
    var p = mPromo(m);
    return sqName(mFrom(m)) + sqName(mTo(m)) + (p ? TYPE_CH.charAt(p) : '');
  }

  // ---- Zobrist hashing (two 32-bit halves, deterministic seed) ----
  var seed = 0x2545F491;
  function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return seed | 0; }
  var Z1 = new Int32Array(16 * 128), Z2 = new Int32Array(16 * 128);
  var ZC1 = new Int32Array(16), ZC2 = new Int32Array(16);
  var ZE1 = new Int32Array(8), ZE2 = new Int32Array(8);
  var i;
  for (i = 0; i < Z1.length; i++) { Z1[i] = rnd(); Z2[i] = rnd(); }
  for (i = 0; i < 16; i++) { ZC1[i] = rnd(); ZC2[i] = rnd(); }
  for (i = 0; i < 8; i++) { ZE1[i] = rnd(); ZE2[i] = rnd(); }
  var ZS1 = rnd(), ZS2 = rnd();

  // Castling rights: 1 = white O-O, 2 = white O-O-O, 4 = black O-O, 8 = black O-O-O.
  // Moving from or to one of these squares clears the matching rights.
  var CASTLE_MASK = new Int8Array(128);
  for (i = 0; i < 128; i++) CASTLE_MASK[i] = 15;
  CASTLE_MASK[0] = 13; CASTLE_MASK[7] = 14; CASTLE_MASK[4] = 12;
  CASTLE_MASK[112] = 7; CASTLE_MASK[119] = 11; CASTLE_MASK[116] = 3;

  // =====================================================================
  // Position
  // =====================================================================
  function Position() {
    this.board = new Int8Array(128);
    this.side = WHITE;
    this.castle = 0;
    this.ep = -1;        // en-passant target square, or -1
    this.epRel = false;  // true when a pawn can actually capture there (affects the hash)
    this.half = 0;       // half-move clock for the 50-move rule
    this.full = 1;
    this.kings = [-1, -1];
    this.h1 = 0; this.h2 = 0;
    this.stack = [];     // undo info, 8 numbers per move
    this.hist1 = []; this.hist2 = []; // hash after every ply, for repetition
  }

  Position.fromFen = function (fen) {
    var p = new Position();
    var parts = String(fen).trim().split(/\s+/);
    if (parts.length < 4) throw new Error('Bad FEN: ' + fen);
    var rows = parts[0].split('/');
    if (rows.length !== 8) throw new Error('Bad FEN board: ' + fen);
    for (var r = 0; r < 8; r++) {
      var rank = 7 - r, file = 0, row = rows[r];
      for (var k = 0; k < row.length; k++) {
        var ch = row.charAt(k);
        if (ch >= '1' && ch <= '8') { file += +ch; continue; }
        var t = TYPE_CH.indexOf(ch.toLowerCase());
        if (t < 1 || file > 7) throw new Error('Bad FEN piece: ' + fen);
        var color = ch === ch.toLowerCase() ? BLACK : WHITE;
        var sq = rank * 16 + file;
        p.board[sq] = color * 8 + t;
        if (t === KING) p.kings[color] = sq;
        file++;
      }
    }
    p.side = parts[1] === 'b' ? BLACK : WHITE;
    var c = parts[2];
    p.castle = (c.indexOf('K') >= 0 ? 1 : 0) | (c.indexOf('Q') >= 0 ? 2 : 0) |
               (c.indexOf('k') >= 0 ? 4 : 0) | (c.indexOf('q') >= 0 ? 8 : 0);
    p.ep = parts[3] === '-' ? -1 : parseSq(parts[3]);
    p.epRel = p.ep >= 0 && p.epRelevant(p.ep, p.side);
    p.half = parts[4] ? parseInt(parts[4], 10) || 0 : 0;
    p.full = parts[5] ? parseInt(parts[5], 10) || 1 : 1;
    p.computeHash();
    p.hist1.push(p.h1); p.hist2.push(p.h2);
    return p;
  };

  Position.prototype.computeHash = function () {
    var h1 = 0, h2 = 0, b = this.board;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var pc = b[sq];
      if (pc) { h1 ^= Z1[pc * 128 + sq]; h2 ^= Z2[pc * 128 + sq]; }
    }
    if (this.side) { h1 ^= ZS1; h2 ^= ZS2; }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (this.ep >= 0 && this.epRel) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    this.h1 = h1; this.h2 = h2;
  };

  // Can a pawn of `mover` capture onto `ep`? (Only then does ep change the position for repetition.)
  Position.prototype.epRelevant = function (ep, mover) {
    var pp = mover * 8 + PAWN;
    var behind = mover === WHITE ? ep - 16 : ep + 16;
    var a = behind - 1, c = behind + 1;
    return (!(a & 0x88) && this.board[a] === pp) || (!(c & 0x88) && this.board[c] === pp);
  };

  Position.prototype.fen = function () {
    var s = '', b = this.board;
    for (var r = 7; r >= 0; r--) {
      var empty = 0;
      for (var f = 0; f < 8; f++) {
        var pc = b[r * 16 + f];
        if (!pc) { empty++; continue; }
        if (empty) { s += empty; empty = 0; }
        var ch = TYPE_CH.charAt(pc & 7);
        s += (pc >> 3) ? ch : ch.toUpperCase();
      }
      if (empty) s += empty;
      if (r) s += '/';
    }
    var c = (this.castle & 1 ? 'K' : '') + (this.castle & 2 ? 'Q' : '') +
            (this.castle & 4 ? 'k' : '') + (this.castle & 8 ? 'q' : '');
    return s + ' ' + (this.side ? 'b' : 'w') + ' ' + (c || '-') + ' ' +
      (this.ep >= 0 ? sqName(this.ep) : '-') + ' ' + this.half + ' ' + this.full;
  };

  // Is `sq` attacked by any piece of color `by`?
  Position.prototype.attacked = function (sq, by) {
    var b = this.board, t, k, d, s;
    var pp = by * 8 + PAWN;
    if (by === WHITE) {
      t = sq - 15; if (!(t & 0x88) && b[t] === pp) return true;
      t = sq - 17; if (!(t & 0x88) && b[t] === pp) return true;
    } else {
      t = sq + 15; if (!(t & 0x88) && b[t] === pp) return true;
      t = sq + 17; if (!(t & 0x88) && b[t] === pp) return true;
    }
    var kn = by * 8 + KNIGHT;
    for (k = 0; k < 8; k++) { t = sq + KNIGHT_D[k]; if (!(t & 0x88) && b[t] === kn) return true; }
    var kg = by * 8 + KING;
    for (k = 0; k < 8; k++) { t = sq + KING_D[k]; if (!(t & 0x88) && b[t] === kg) return true; }
    var bi = by * 8 + BISHOP, qu = by * 8 + QUEEN, ro = by * 8 + ROOK;
    for (k = 0; k < 4; k++) {
      d = BISHOP_D[k]; t = sq + d;
      while (!(t & 0x88)) { s = b[t]; if (s) { if (s === bi || s === qu) return true; break; } t += d; }
    }
    for (k = 0; k < 4; k++) {
      d = ROOK_D[k]; t = sq + d;
      while (!(t & 0x88)) { s = b[t]; if (s) { if (s === ro || s === qu) return true; break; } t += d; }
    }
    return false;
  };

  Position.prototype.inCheck = function () {
    return this.attacked(this.kings[this.side], this.side ^ 1);
  };

  function addPromos(out, from, to, flags, queenOnly) {
    flags |= F_PROMO;
    out.push(mkMove(from, to, flags, QUEEN));
    if (queenOnly) return;
    out.push(mkMove(from, to, flags, ROOK));
    out.push(mkMove(from, to, flags, BISHOP));
    out.push(mkMove(from, to, flags, KNIGHT));
  }

  // Pseudo-legal moves (may leave own king in check; callers filter).
  // capsOnly: captures and promotions only (quiescence). queenOnly: skip under-promotions (search).
  Position.prototype.genMoves = function (out, capsOnly, queenOnly) {
    var b = this.board, us = this.side, them = us ^ 1;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var pc = b[sq];
      if (!pc || (pc >> 3) !== us) continue;
      var type = pc & 7, k, t, d, c;
      if (type === PAWN) {
        var fwd = us === WHITE ? 16 : -16;
        var startRank = us === WHITE ? 1 : 6, lastRank = us === WHITE ? 7 : 0;
        t = sq + fwd;
        if (!(t & 0x88) && !b[t]) {
          if ((t >> 4) === lastRank) addPromos(out, sq, t, 0, queenOnly);
          else if (!capsOnly) {
            out.push(mkMove(sq, t, 0, 0));
            if ((sq >> 4) === startRank && !b[t + fwd]) out.push(mkMove(sq, t + fwd, F_DOUBLE, 0));
          }
        }
        for (k = -1; k <= 1; k += 2) {
          t = sq + fwd + k;
          if (t & 0x88) continue;
          c = b[t];
          if (c && (c >> 3) === them) {
            if ((t >> 4) === lastRank) addPromos(out, sq, t, F_CAPTURE, queenOnly);
            else out.push(mkMove(sq, t, F_CAPTURE, 0));
          } else if (t === this.ep) {
            out.push(mkMove(sq, t, F_CAPTURE | F_EP, 0));
          }
        }
      } else if (type === KNIGHT || type === KING) {
        var steps = type === KNIGHT ? KNIGHT_D : KING_D;
        for (k = 0; k < 8; k++) {
          t = sq + steps[k];
          if (t & 0x88) continue;
          c = b[t];
          if (!c) { if (!capsOnly) out.push(mkMove(sq, t, 0, 0)); }
          else if ((c >> 3) === them) out.push(mkMove(sq, t, F_CAPTURE, 0));
        }
        if (type === KING && !capsOnly) this.genCastles(out, sq);
      } else {
        var dirs = type === BISHOP ? BISHOP_D : type === ROOK ? ROOK_D : KING_D;
        for (k = 0; k < dirs.length; k++) {
          d = dirs[k]; t = sq + d;
          while (!(t & 0x88)) {
            c = b[t];
            if (!c) { if (!capsOnly) out.push(mkMove(sq, t, 0, 0)); }
            else { if ((c >> 3) === them) out.push(mkMove(sq, t, F_CAPTURE, 0)); break; }
            t += d;
          }
        }
      }
    }
  };

  // Castling with every FIDE condition: rights intact (king and rook unmoved), rook present,
  // squares between empty, king not in check, king does not pass through or land on an attacked square.
  Position.prototype.genCastles = function (out, sq) {
    var b = this.board, us = this.side, them = us ^ 1;
    var home = us === WHITE ? 4 : 116;
    if (sq !== home) return;
    var kRight = us === WHITE ? 1 : 4, qRight = us === WHITE ? 2 : 8;
    var rook = us * 8 + ROOK;
    if ((this.castle & (kRight | qRight)) === 0) return;
    if (this.attacked(home, them)) return;
    if ((this.castle & kRight) && !b[home + 1] && !b[home + 2] && b[home + 3] === rook &&
        !this.attacked(home + 1, them) && !this.attacked(home + 2, them)) {
      out.push(mkMove(home, home + 2, F_CASTLE, 0));
    }
    if ((this.castle & qRight) && !b[home - 1] && !b[home - 2] && !b[home - 3] && b[home - 4] === rook &&
        !this.attacked(home - 1, them) && !this.attacked(home - 2, them)) {
      out.push(mkMove(home, home - 2, F_CASTLE, 0));
    }
  };

  Position.prototype.make = function (m) {
    var b = this.board, from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = (m >> 17) & 31;
    var us = this.side, them = us ^ 1, piece = b[from];
    var h1 = this.h1, h2 = this.h2, k;
    var capSq = (fl & F_EP) ? (us === WHITE ? to - 16 : to + 16) : to;
    var cap = b[capSq];
    this.stack.push(m, cap, this.castle, this.ep, this.epRel ? 1 : 0, this.half, this.h1, this.h2);

    if (this.ep >= 0 && this.epRel) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (cap) { k = cap * 128 + capSq; h1 ^= Z1[k]; h2 ^= Z2[k]; b[capSq] = 0; }
    k = piece * 128 + from; h1 ^= Z1[k]; h2 ^= Z2[k]; b[from] = 0;
    var placed = promo ? us * 8 + promo : piece;
    b[to] = placed; k = placed * 128 + to; h1 ^= Z1[k]; h2 ^= Z2[k];
    if (fl & F_CASTLE) {
      var rf = to > from ? from + 3 : from - 4, rt = to > from ? from + 1 : from - 1;
      var r = b[rf]; b[rf] = 0; b[rt] = r;
      h1 ^= Z1[r * 128 + rf] ^ Z1[r * 128 + rt]; h2 ^= Z2[r * 128 + rf] ^ Z2[r * 128 + rt];
    }
    if ((piece & 7) === KING) this.kings[us] = to;
    this.castle &= CASTLE_MASK[from] & CASTLE_MASK[to];
    h1 ^= ZC1[this.castle]; h2 ^= ZC2[this.castle];
    if (fl & F_DOUBLE) {
      this.ep = (from + to) >> 1;
      this.epRel = this.epRelevant(this.ep, them);
      if (this.epRel) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    } else { this.ep = -1; this.epRel = false; }
    this.half = ((piece & 7) === PAWN || cap) ? 0 : this.half + 1;
    if (us === BLACK) this.full++;
    this.side = them; h1 ^= ZS1; h2 ^= ZS2;
    this.h1 = h1; this.h2 = h2;
    this.hist1.push(h1); this.hist2.push(h2);
  };

  Position.prototype.unmake = function () {
    var s = this.stack, n = s.length - 8;
    var m = s[n], cap = s[n + 1];
    this.castle = s[n + 2]; this.ep = s[n + 3]; this.epRel = s[n + 4] === 1;
    this.half = s[n + 5]; this.h1 = s[n + 6]; this.h2 = s[n + 7];
    s.length = n;
    this.hist1.pop(); this.hist2.pop();
    var from = m & 127, to = (m >> 7) & 127, promo = (m >> 14) & 7, fl = (m >> 17) & 31;
    var us = this.side ^ 1;
    this.side = us;
    if (us === BLACK) this.full--;
    var b = this.board, piece = promo ? us * 8 + PAWN : b[to];
    b[from] = piece;
    if (fl & F_EP) { b[to] = 0; b[us === WHITE ? to - 16 : to + 16] = cap; }
    else b[to] = cap;
    if (fl & F_CASTLE) {
      if (to > from) { b[from + 3] = b[from + 1]; b[from + 1] = 0; }
      else { b[from - 4] = b[from - 1]; b[from - 1] = 0; }
    }
    if ((piece & 7) === KING) this.kings[us] = from;
  };

  Position.prototype.makeNull = function () {
    this.stack.push(0, 0, this.castle, this.ep, this.epRel ? 1 : 0, this.half, this.h1, this.h2);
    var h1 = this.h1, h2 = this.h2;
    if (this.ep >= 0 && this.epRel) { h1 ^= ZE1[this.ep & 7]; h2 ^= ZE2[this.ep & 7]; }
    this.ep = -1; this.epRel = false;
    this.side ^= 1; h1 ^= ZS1; h2 ^= ZS2;
    this.half = 0; // stops repetition look-back at the null move
    this.h1 = h1; this.h2 = h2;
    this.hist1.push(h1); this.hist2.push(h2);
  };

  Position.prototype.unmakeNull = function () {
    var s = this.stack, n = s.length - 8;
    this.castle = s[n + 2]; this.ep = s[n + 3]; this.epRel = s[n + 4] === 1;
    this.half = s[n + 5]; this.h1 = s[n + 6]; this.h2 = s[n + 7];
    s.length = n;
    this.hist1.pop(); this.hist2.pop();
    this.side ^= 1;
  };

  Position.prototype.legalMoves = function (queenOnly) {
    var pseudo = [], out = [], us = this.side;
    this.genMoves(pseudo, false, !!queenOnly);
    for (var k = 0; k < pseudo.length; k++) {
      this.make(pseudo[k]);
      if (!this.attacked(this.kings[us], this.side)) out.push(pseudo[k]);
      this.unmake();
    }
    return out;
  };

  Position.prototype.hasLegalMove = function () {
    var pseudo = [], us = this.side;
    this.genMoves(pseudo, false, true);
    for (var k = 0; k < pseudo.length; k++) {
      this.make(pseudo[k]);
      var ok = !this.attacked(this.kings[us], this.side);
      this.unmake();
      if (ok) return true;
    }
    return false;
  };

  Position.prototype.perft = function (depth) {
    if (depth === 0) return 1;
    var list = [], n = 0, us = this.side;
    this.genMoves(list, false, false);
    for (var k = 0; k < list.length; k++) {
      this.make(list[k]);
      if (!this.attacked(this.kings[us], this.side)) n += depth === 1 ? 1 : this.perft(depth - 1);
      this.unmake();
    }
    return n;
  };

  // K v K, K+minor v K, and any number of bishops all on one square color (incl. KB v KB same color).
  Position.prototype.insufficientMaterial = function () {
    var b = this.board, knights = 0, bishopColor = [0, 0];
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var t = b[sq] & 7;
      if (!t || t === KING) continue;
      if (t === PAWN || t === ROOK || t === QUEEN) return false;
      if (t === KNIGHT) knights++;
      else bishopColor[((sq >> 4) + (sq & 7)) & 1]++;
    }
    var bishops = bishopColor[0] + bishopColor[1];
    if (knights + bishops <= 1) return true;
    return knights === 0 && (bishopColor[0] === 0 || bishopColor[1] === 0);
  };

  // How many times the current position has occurred (same side, castling, en passant).
  Position.prototype.repetitionCount = function () {
    var n = this.hist1.length - 1, h1 = this.hist1[n], h2 = this.hist2[n], count = 1;
    for (var k = n - 2; k >= 0 && k >= n - this.half; k -= 2) {
      if (this.hist1[k] === h1 && this.hist2[k] === h2) count++;
    }
    return count;
  };

  Position.prototype.isRepeat = function () { // at least once before (used inside search)
    var n = this.hist1.length - 1, h1 = this.hist1[n], h2 = this.hist2[n];
    for (var k = n - 4; k >= 0 && k >= n - this.half; k -= 2) {
      if (this.hist1[k] === h1 && this.hist2[k] === h2) return true;
    }
    return false;
  };

  // Standard algebraic notation for legal move m (legal = all legal moves of the position).
  Position.prototype.san = function (m, legal) {
    var b = this.board, from = mFrom(m), to = mTo(m), fl = mFlags(m), promo = mPromo(m);
    var piece = b[from], type = piece & 7, s;
    if (fl & F_CASTLE) s = to > from ? 'O-O' : 'O-O-O';
    else if (type === PAWN) {
      s = (fl & F_CAPTURE) ? sqName(from).charAt(0) + 'x' + sqName(to) : sqName(to);
      if (promo) s += '=' + SAN_LETTER[promo];
    } else {
      var amb = false, sameFile = false, sameRank = false;
      for (var k = 0; k < legal.length; k++) {
        var o = legal[k], of = mFrom(o);
        if (of !== from && mTo(o) === to && b[of] === piece) {
          amb = true;
          if ((of & 7) === (from & 7)) sameFile = true;
          if ((of >> 4) === (from >> 4)) sameRank = true;
        }
      }
      var dis = '';
      if (amb) {
        var nm = sqName(from);
        dis = !sameFile ? nm.charAt(0) : !sameRank ? nm.charAt(1) : nm;
      }
      s = SAN_LETTER[type] + dis + ((fl & F_CAPTURE) ? 'x' : '') + sqName(to);
    }
    this.make(m);
    if (this.inCheck()) s += this.hasLegalMove() ? '+' : '#';
    this.unmake();
    return s;
  };

  // =====================================================================
  // Game: the friendly wrapper the UI talks to (algebraic square names).
  // =====================================================================
  function pieceInfo(pc) {
    return pc ? { color: (pc >> 3) ? 'b' : 'w', type: TYPE_CH.charAt(pc & 7) } : null;
  }

  function Game(fen) {
    this.startFen = fen || START_FEN;
    this.pos = Position.fromFen(this.startFen);
    this.history = [];
    this.forced = null; // resignation / agreed draw
  }

  Game.prototype.turn = function () { return this.pos.side === WHITE ? 'w' : 'b'; };
  Game.prototype.fen = function () { return this.pos.fen(); };
  Game.prototype.get = function (name) {
    var sq = parseSq(name);
    return sq < 0 ? null : pieceInfo(this.pos.board[sq]);
  };
  Game.prototype.pieces = function () {
    var out = [], b = this.pos.board;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      if (b[sq]) { var p = pieceInfo(b[sq]); p.square = sqName(sq); out.push(p); }
    }
    return out;
  };
  Game.prototype.kingSquare = function (color) { return sqName(this.pos.kings[color === 'b' ? 1 : 0]); };
  Game.prototype.inCheck = function () { return this.pos.inCheck(); };

  // Legal moves, optionally only those from one square.
  Game.prototype.moves = function (from) {
    if (this.forced) return [];
    var legal = this.pos.legalMoves(false), out = [], fromSq = from ? parseSq(from) : -1;
    for (var k = 0; k < legal.length; k++) {
      var m = legal[k];
      if (fromSq >= 0 && mFrom(m) !== fromSq) continue;
      out.push({
        from: sqName(mFrom(m)), to: sqName(mTo(m)), uci: moveToUci(m),
        promotion: mPromo(m) ? TYPE_CH.charAt(mPromo(m)) : '',
        capture: !!(mFlags(m) & F_CAPTURE)
      });
    }
    return out;
  };

  // Play a move given as UCI ("e2e4", "e7e8q"). Returns a record, or null if illegal.
  Game.prototype.move = function (uci) {
    if (this.forced) return null;
    var legal = this.pos.legalMoves(false), m = 0;
    uci = String(uci).toLowerCase();
    for (var k = 0; k < legal.length; k++) if (moveToUci(legal[k]) === uci) { m = legal[k]; break; }
    if (!m) return null;
    var b = this.pos.board, from = mFrom(m), to = mTo(m), fl = mFlags(m), promo = mPromo(m);
    var piece = b[from], us = piece >> 3;
    var capSq = (fl & F_EP) ? (us === WHITE ? to - 16 : to + 16) : to;
    var cap = b[capSq];
    var rec = {
      uci: uci, san: this.pos.san(m, legal),
      from: sqName(from), to: sqName(to),
      color: us ? 'b' : 'w', piece: TYPE_CH.charAt(piece & 7),
      captured: cap ? TYPE_CH.charAt(cap & 7) : null,
      capturedSquare: cap ? sqName(capSq) : null,
      promotion: promo ? TYPE_CH.charAt(promo) : null,
      enPassant: !!(fl & F_EP),
      castle: (fl & F_CASTLE) ? {
        rookFrom: sqName(to > from ? from + 3 : from - 4),
        rookTo: sqName(to > from ? from + 1 : from - 1)
      } : null
    };
    this.pos.make(m);
    this.history.push(rec);
    return rec;
  };

  Game.prototype.undo = function () {
    if (this.forced) { this.forced = null; }
    if (!this.history.length) return null;
    this.pos.unmake();
    return this.history.pop();
  };

  // End the game by resignation (winner = 'w'/'b') or agreement (winner = null).
  Game.prototype.end = function (reason, winner) {
    this.forced = {
      reason: reason, winner: winner || null,
      result: winner === 'w' ? '1-0' : winner === 'b' ? '0-1' : '1/2-1/2'
    };
  };

  Game.prototype.status = function () {
    var p = this.pos, check = p.inCheck();
    if (this.forced) {
      return { over: true, reason: this.forced.reason, winner: this.forced.winner, result: this.forced.result, check: check };
    }
    if (!p.hasLegalMove()) {
      if (check) {
        var w = p.side === WHITE ? 'b' : 'w';
        return { over: true, reason: 'checkmate', winner: w, result: w === 'w' ? '1-0' : '0-1', check: true };
      }
      return { over: true, reason: 'stalemate', winner: null, result: '1/2-1/2', check: false };
    }
    var draw = p.insufficientMaterial() ? 'insufficient'
      : p.half >= 100 ? 'fifty'
      : p.repetitionCount() >= 3 ? 'repetition' : null;
    if (draw) return { over: true, reason: draw, winner: null, result: '1/2-1/2', check: check };
    return { over: false, reason: null, winner: null, result: '*', check: check };
  };

  Game.prototype.toJSON = function () {
    return { startFen: this.startFen, moves: this.history.map(function (h) { return h.uci; }), forced: this.forced };
  };

  Game.fromJSON = function (data) {
    var g = new Game(data && data.startFen);
    var moves = (data && data.moves) || [];
    for (var k = 0; k < moves.length; k++) if (!g.move(moves[k])) break;
    if (data && data.forced) g.forced = data.forced;
    return g;
  };

  // =====================================================================
  // Computer player: alpha-beta + transposition table + quiescence.
  // =====================================================================
  var VALUE = [0, 100, 320, 330, 500, 900, 0];
  var PHASE = [0, 0, 1, 1, 2, 4, 0];

  // Piece-square tables, written from White's view with rank 8 on the first row.
  var PST = [null,
    [ 0,  0,  0,  0,  0,  0,  0,  0,
     50, 50, 50, 50, 50, 50, 50, 50,
     10, 10, 20, 30, 30, 20, 10, 10,
      5,  5, 10, 25, 25, 10,  5,  5,
      0,  0,  0, 20, 20,  0,  0,  0,
      5, -5,-10,  0,  0,-10, -5,  5,
      5, 10, 10,-20,-20, 10, 10,  5,
      0,  0,  0,  0,  0,  0,  0,  0],
    [-50,-40,-30,-30,-30,-30,-40,-50,
     -40,-20,  0,  0,  0,  0,-20,-40,
     -30,  0, 10, 15, 15, 10,  0,-30,
     -30,  5, 15, 20, 20, 15,  5,-30,
     -30,  0, 15, 20, 20, 15,  0,-30,
     -30,  5, 10, 15, 15, 10,  5,-30,
     -40,-20,  0,  5,  5,  0,-20,-40,
     -50,-40,-30,-30,-30,-30,-40,-50],
    [-20,-10,-10,-10,-10,-10,-10,-20,
     -10,  0,  0,  0,  0,  0,  0,-10,
     -10,  0,  5, 10, 10,  5,  0,-10,
     -10,  5,  5, 10, 10,  5,  5,-10,
     -10,  0, 10, 10, 10, 10,  0,-10,
     -10, 10, 10, 10, 10, 10, 10,-10,
     -10,  5,  0,  0,  0,  0,  5,-10,
     -20,-10,-10,-10,-10,-10,-10,-20],
    [ 0,  0,  0,  0,  0,  0,  0,  0,
      5, 10, 10, 10, 10, 10, 10,  5,
     -5,  0,  0,  0,  0,  0,  0, -5,
     -5,  0,  0,  0,  0,  0,  0, -5,
     -5,  0,  0,  0,  0,  0,  0, -5,
     -5,  0,  0,  0,  0,  0,  0, -5,
     -5,  0,  0,  0,  0,  0,  0, -5,
      0,  0,  0,  5,  5,  0,  0,  0],
    [-20,-10,-10, -5, -5,-10,-10,-20,
     -10,  0,  0,  0,  0,  0,  0,-10,
     -10,  0,  5,  5,  5,  5,  0,-10,
      -5,  0,  5,  5,  5,  5,  0, -5,
       0,  0,  5,  5,  5,  5,  0, -5,
     -10,  5,  5,  5,  5,  5,  0,-10,
     -10,  0,  5,  0,  0,  0,  0,-10,
     -20,-10,-10, -5, -5,-10,-10,-20]
  ];
  var KING_MG = [
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -30,-40,-40,-50,-50,-40,-40,-30,
    -20,-30,-30,-40,-40,-30,-30,-20,
    -10,-20,-20,-20,-20,-20,-20,-10,
     20, 20,  0,  0,  0,  0, 20, 20,
     20, 30, 10,  0,  0, 10, 30, 20];
  var KING_EG = [
    -50,-40,-30,-20,-20,-30,-40,-50,
    -30,-20,-10,  0,  0,-10,-20,-30,
    -30,-10, 20, 30, 30, 20,-10,-30,
    -30,-10, 30, 40, 40, 30,-10,-30,
    -30,-10, 30, 40, 40, 30,-10,-30,
    -30,-10, 20, 30, 30, 20,-10,-30,
    -30,-30,  0,  0,  0,  0,-30,-30,
    -50,-30,-30,-30,-30,-30,-30,-50];

  // Static evaluation in centipawns from the side to move's point of view.
  function evaluate(pos) {
    var b = pos.board, mg = 0, eg = 0, phase = 0, mat = 0, bishops0 = 0, bishops1 = 0;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var pc = b[sq];
      if (!pc) continue;
      var t = pc & 7, c = pc >> 3;
      var idx = c === WHITE ? (7 - (sq >> 4)) * 8 + (sq & 7) : (sq >> 4) * 8 + (sq & 7);
      var sgn = c === WHITE ? 1 : -1;
      if (t === KING) { mg += sgn * KING_MG[idx]; eg += sgn * KING_EG[idx]; continue; }
      var v = VALUE[t] + PST[t][idx];
      mg += sgn * v; eg += sgn * v;
      mat += sgn * VALUE[t];
      phase += PHASE[t];
      if (t === BISHOP) { if (c) bishops1++; else bishops0++; }
    }
    if (bishops0 >= 2) { mg += 30; eg += 40; }
    if (bishops1 >= 2) { mg -= 30; eg -= 40; }
    // Mop-up: when clearly winning an endgame, drive the enemy king to the edge.
    if (phase <= 8 && (mat >= 400 || mat <= -400)) {
      var strong = mat > 0 ? WHITE : BLACK;
      var wk = pos.kings[strong ^ 1], sk = pos.kings[strong];
      var wf = wk & 7, wr = wk >> 4;
      var center = Math.max(3 - wf, wf - 4) + Math.max(3 - wr, wr - 4);
      var dist = Math.abs(wf - (sk & 7)) + Math.abs(wr - (sk >> 4));
      var bonus = 12 * center + 4 * (14 - dist);
      eg += strong === WHITE ? bonus : -bonus;
    }
    if (phase > 24) phase = 24;
    var score = ((mg * phase + eg * (24 - phase)) / 24) | 0;
    return pos.side === WHITE ? score : -score;
  }

  var MATE = 30000, INF = 32000, MAXPLY = 64;
  var TT_SIZE = 1 << 19, TT_MASK = TT_SIZE - 1;
  var ttKey = null, ttMove, ttScore, ttDepth, ttFlag;
  var killers = new Int32Array(MAXPLY * 2);
  var historyTab = new Int32Array(16 * 128);
  var S = { nodes: 0, deadline: 0, stop: false, checkTime: true };

  function ttInit() {
    if (ttKey) return;
    ttKey = new Int32Array(TT_SIZE); ttMove = new Int32Array(TT_SIZE);
    ttScore = new Int16Array(TT_SIZE); ttDepth = new Int8Array(TT_SIZE); ttFlag = new Int8Array(TT_SIZE);
  }
  function toTT(score, ply) { return score > MATE - 200 ? score + ply : score < -MATE + 200 ? score - ply : score; }
  function fromTT(score, ply) { return score > MATE - 200 ? score - ply : score < -MATE + 200 ? score + ply : score; }

  function hasPieces(pos, color) {
    var b = pos.board;
    for (var sq = 0; sq < 128; sq++) {
      if (sq & 0x88) { sq += 7; continue; }
      var pc = b[sq];
      if (pc && (pc >> 3) === color) { var t = pc & 7; if (t !== PAWN && t !== KING) return true; }
    }
    return false;
  }

  function scoreMoves(pos, moves, scores, ttMv, ply) {
    var b = pos.board;
    for (var k = 0; k < moves.length; k++) {
      var m = moves[k], fl = mFlags(m), s;
      if (m === ttMv) s = 3000000;
      else if (fl & F_CAPTURE) {
        var victim = (fl & F_EP) ? PAWN : b[mTo(m)] & 7;
        s = 2000000 + victim * 100 - (b[mFrom(m)] & 7) + (mPromo(m) === QUEEN ? 800 : 0);
      } else if (mPromo(m)) s = 1900000 + mPromo(m);
      else if (m === killers[ply * 2]) s = 1800000;
      else if (m === killers[ply * 2 + 1]) s = 1700000;
      else s = historyTab[b[mFrom(m)] * 128 + mTo(m)];
      scores[k] = s;
    }
  }

  function pickNext(moves, scores, start) {
    var best = start;
    for (var k = start + 1; k < moves.length; k++) if (scores[k] > scores[best]) best = k;
    if (best !== start) {
      var tm = moves[start]; moves[start] = moves[best]; moves[best] = tm;
      var ts = scores[start]; scores[start] = scores[best]; scores[best] = ts;
    }
  }

  function timeUp() {
    if (S.checkTime && (S.nodes & 1023) === 0 && Date.now() > S.deadline) S.stop = true;
    return S.stop;
  }

  function quiesce(pos, alpha, beta, ply) {
    S.nodes++;
    if (timeUp()) return 0;
    var stand = evaluate(pos);
    if (ply >= MAXPLY - 1) return stand;
    if (stand >= beta) return stand;
    if (stand > alpha) alpha = stand;
    var moves = [], scores = [], us = pos.side;
    pos.genMoves(moves, true, true);
    scoreMoves(pos, moves, scores, 0, ply);
    for (var k = 0; k < moves.length; k++) {
      pickNext(moves, scores, k);
      var m = moves[k];
      // Delta pruning: even winning this piece can't lift us to alpha.
      if (!mPromo(m)) {
        var victim = (mFlags(m) & F_EP) ? PAWN : pos.board[mTo(m)] & 7;
        if (stand + VALUE[victim] + 200 < alpha) continue;
      }
      pos.make(m);
      if (pos.attacked(pos.kings[us], pos.side)) { pos.unmake(); continue; }
      var sc = -quiesce(pos, -beta, -alpha, ply + 1);
      pos.unmake();
      if (S.stop) return 0;
      if (sc > alpha) { alpha = sc; if (sc >= beta) return sc; }
    }
    return alpha;
  }

  function search(pos, depth, alpha, beta, ply, canNull) {
    S.nodes++;
    if (timeUp()) return 0;
    if (ply > 0) {
      if (pos.half >= 100 || pos.isRepeat()) return 0;
      var ma = -MATE + ply; if (alpha < ma) alpha = ma;
      var mb = MATE - ply - 1; if (beta > mb) beta = mb;
      if (alpha >= beta) return alpha;
    }
    var us = pos.side, inCheck = pos.attacked(pos.kings[us], us ^ 1);
    if (inCheck) depth++;
    if (depth <= 0) return quiesce(pos, alpha, beta, ply);
    if (ply >= MAXPLY - 1) return evaluate(pos);

    var idx = pos.h1 & TT_MASK, ttMv = 0;
    if (ttFlag[idx] && ttKey[idx] === pos.h2) {
      ttMv = ttMove[idx];
      if (ply > 0 && ttDepth[idx] >= depth) {
        var ts = fromTT(ttScore[idx], ply), tf = ttFlag[idx];
        if (tf === 1 || (tf === 2 && ts >= beta) || (tf === 3 && ts <= alpha)) return ts;
      }
    }

    // Null-move pruning (skipped in check and in pawn-only endings to avoid zugzwang errors).
    if (canNull && !inCheck && ply > 0 && depth >= 3 && beta < MATE - 200 && hasPieces(pos, us) && evaluate(pos) >= beta) {
      pos.makeNull();
      var ns = -search(pos, depth - 1 - (depth > 6 ? 3 : 2), -beta, -beta + 1, ply + 1, false);
      pos.unmakeNull();
      if (S.stop) return 0;
      if (ns >= beta) return beta;
    }

    var moves = [], scores = [];
    pos.genMoves(moves, false, true);
    scoreMoves(pos, moves, scores, ttMv, ply);
    var best = -INF, bestMove = 0, legal = 0, alpha0 = alpha;
    for (var k = 0; k < moves.length; k++) {
      pickNext(moves, scores, k);
      var m = moves[k], fl = mFlags(m);
      pos.make(m);
      if (pos.attacked(pos.kings[us], pos.side)) { pos.unmake(); continue; }
      legal++;
      var sc;
      if (legal === 1) sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      else {
        var r = 0;
        if (depth >= 3 && legal > 4 && !inCheck && !(fl & (F_CAPTURE | F_PROMO)) &&
            !pos.attacked(pos.kings[pos.side], us)) r = 1;
        sc = -search(pos, depth - 1 - r, -alpha - 1, -alpha, ply + 1, true);
        if (sc > alpha && !S.stop) sc = -search(pos, depth - 1, -beta, -alpha, ply + 1, true);
      }
      pos.unmake();
      if (S.stop) return 0;
      if (sc > best) {
        best = sc; bestMove = m;
        if (sc > alpha) {
          alpha = sc;
          if (sc >= beta) {
            if (!(fl & F_CAPTURE)) {
              if (killers[ply * 2] !== m) { killers[ply * 2 + 1] = killers[ply * 2]; killers[ply * 2] = m; }
              var hi = pos.board[mFrom(m)] * 128 + mTo(m);
              historyTab[hi] += depth * depth;
              if (historyTab[hi] > 1000000) for (var q = 0; q < historyTab.length; q++) historyTab[q] >>= 1;
            }
            break;
          }
        }
      }
    }
    if (!legal) return inCheck ? -MATE + ply : 0;
    ttKey[idx] = pos.h2; ttMove[idx] = bestMove; ttScore[idx] = toTT(best, ply);
    ttDepth[idx] = depth; ttFlag[idx] = best >= beta ? 2 : best > alpha0 ? 1 : 3;
    return best;
  }

  var LEVELS = {
    easy:   { maxDepth: 2, time: 4000, margin: 30 },
    medium: { maxDepth: 4, time: 3000, margin: 0 },
    hard:   { maxDepth: 40, time: 2000, margin: 0 }
  };

  function beginnerMove(pos) {
    var legal = pos.legalMoves(true), b = pos.board, best = [], bestVal = 0;
    for (var k = 0; k < legal.length; k++) {
      var m = legal[k];
      if (!(mFlags(m) & F_CAPTURE)) continue;
      var val = (mFlags(m) & F_EP) ? VALUE[PAWN] : VALUE[b[mTo(m)] & 7];
      pos.make(m);
      var defended = pos.attacked(mTo(m), pos.side);
      pos.unmake();
      if (defended) continue; // only take pieces that are free
      if (val > bestVal) { bestVal = val; best = [m]; }
      else if (val === bestVal) best.push(m);
    }
    var pool = best.length ? best : legal;
    return { move: pool[Math.floor(Math.random() * pool.length)], score: 0, depth: 0 };
  }

  // Pick a move for the side to move. level: beginner | easy | medium | hard.
  function chooseMove(pos, level) {
    var legal = pos.legalMoves(true); // the computer always promotes to a queen
    if (!legal.length) return null;
    if (level === 'beginner') return beginnerMove(pos);
    var cfg = LEVELS[level] || LEVELS.medium;
    if (legal.length === 1) return { move: legal[0], score: 0, depth: 0 };
    ttInit();
    killers.fill(0);
    for (var q = 0; q < historyTab.length; q++) historyTab[q] >>= 3;
    S.nodes = 0; S.stop = false; S.deadline = Date.now() + cfg.time;

    var root = legal.map(function (m) { return { m: m, score: -INF }; });
    var orderScores = [];
    scoreMoves(pos, legal, orderScores, 0, 0);
    root.forEach(function (r, k) { r.order = orderScores[k]; });
    root.sort(function (a, b) { return b.order - a.order; });

    var bestMove = root[0].m, bestScore = 0, doneDepth = 0, us = pos.side;
    var fullWindow = cfg.margin > 0;
    for (var depth = 1; depth <= cfg.maxDepth; depth++) {
      S.checkTime = depth > 1; // depth 1 always completes
      var alpha = -INF, iterBest = null;
      for (var k = 0; k < root.length; k++) {
        var rm = root[k], sc;
        pos.make(rm.m);
        if (k === 0 || fullWindow) sc = -search(pos, depth - 1, -INF, fullWindow ? INF : -alpha, 1, true);
        else {
          sc = -search(pos, depth - 1, -alpha - 1, -alpha, 1, true);
          if (sc > alpha && !S.stop) sc = -search(pos, depth - 1, -INF, -alpha, 1, true);
        }
        pos.unmake();
        if (S.stop) break;
        rm.score = sc;
        if (sc > alpha) { alpha = sc; iterBest = rm; }
        else if (!fullWindow) rm.score = -INF + 1; // only an upper bound; keep order sane
      }
      if (iterBest) { bestMove = iterBest.m; bestScore = iterBest.score; }
      if (S.stop) break;
      doneDepth = depth;
      // Re-order: best first, then by score.
      root.sort(function (a, b) { return b.score - a.score; });
      if (bestScore > MATE - 200) break; // found a forced mate
    }
    S.checkTime = true;

    if (fullWindow && doneDepth > 0) {
      // Easy: choose randomly among moves that are nearly as good, for variety.
      var top = root[0].score;
      var pool = root.filter(function (r) { return r.score >= top - cfg.margin; });
      var pick = pool[Math.floor(Math.random() * pool.length)];
      bestMove = pick.m; bestScore = pick.score;
    }
    return { move: bestMove, score: bestScore, depth: doneDepth, nodes: S.nodes, side: us };
  }

  // Worker entry: { id, startFen, moves: [uci...], level } -> { id, move: uci, ... }
  function handleWorkerMessage(d) {
    var g = new Game(d.startFen);
    for (var k = 0; k < (d.moves || []).length; k++) {
      if (!g.move(d.moves[k])) break;
    }
    var r = chooseMove(g.pos, d.level);
    return { id: d.id, move: r ? moveToUci(r.move) : null, score: r ? r.score : 0, depth: r ? r.depth : 0, nodes: r ? r.nodes : 0 };
  }

  return {
    START_FEN: START_FEN,
    Position: Position,
    Game: Game,
    chooseMove: chooseMove,
    evaluate: evaluate,
    moveToUci: moveToUci,
    handleWorkerMessage: handleWorkerMessage
  };
}

// Start the computer player in a Web Worker built from this file's own source.
// A Blob worker needs no extra file or path, so it works the same on Synology
// Web Station, GitHub Pages and (for the 2D game) when opened straight from disk.
// Messages in: { id, startFen, moves: [uci...], level }  out: { id, move: uci, ... }
ChessEngineFactory.createWorker = function () {
  var src = ChessEngineFactory.toString() +
    '\nvar E = ChessEngineFactory();\nself.onmessage = function (e) { self.postMessage(E.handleWorkerMessage(e.data)); };';
  var url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
  return new Worker(url);
};

if (typeof module !== 'undefined' && module.exports) module.exports = ChessEngineFactory;
