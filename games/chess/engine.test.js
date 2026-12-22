/*
 * Rules-engine tests. Run with:  node engine.test.js
 * Perft counts catch castling, en passant and promotion bugs; the rest checks game-end rules.
 */
'use strict';
var E = require('./engine.js')();

var failures = 0, passes = 0;
function check(name, actual, expected) {
  if (actual === expected) { passes++; console.log('  ok   ' + name + ' = ' + actual); }
  else { failures++; console.log('  FAIL ' + name + ': got ' + actual + ', expected ' + expected); }
}
function play(moves, fen) {
  var g = new E.Game(fen);
  moves.forEach(function (u) { if (!g.move(u)) throw new Error('illegal move in test: ' + u + ' at ' + g.fen()); });
  return g;
}

console.log('Perft');
var PERFT = [
  ['start', E.START_FEN, [20, 400, 8902, 197281]],
  ['kiwipete', 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', [48, 2039, 97862]],
  // Extra standard positions for good measure.
  ['pos3', '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1', [14, 191, 2812, 43238]],
  ['pos4', 'r3k2r/Pppp1ppp/1b3nbN/nP6/BBP1P3/q4N2/Pp1P2PP/R2Q1RK1 w kq - 0 1', [6, 264, 9467]],
  ['pos5', 'rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ - 1 8', [44, 1486, 62379]]
];
PERFT.forEach(function (c) {
  var pos = E.Position.fromFen(c[1]);
  c[2].forEach(function (want, k) {
    var t0 = Date.now();
    var n = pos.perft(k + 1);
    check(c[0] + ' depth ' + (k + 1) + ' (' + (Date.now() - t0) + 'ms)', n, want);
  });
  check(c[0] + ' position restored after perft', pos.fen(), E.Position.fromFen(c[1]).fen());
});

console.log('Game rules');
var g = play(['e2e4', 'e7e5', 'f1c4', 'b8c6', 'd1h5', 'g8f6', 'h5f7']);
var st = g.status();
check("Scholar's Mate is checkmate", st.reason, 'checkmate');
check("Scholar's Mate winner", st.winner, 'w');
check("Scholar's Mate SAN", g.history[6].san, 'Qxf7#');

st = new E.Game('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1').status();
check('Known stalemate detected', st.reason, 'stalemate');
check('Stalemate is not check', st.check, false);

g = play(['g1f3', 'g8f6', 'f3g1', 'f6g8']);
check('Twofold repetition is not yet a draw', g.status().over, false);
g = play(['g1f3', 'g8f6', 'f3g1', 'f6g8', 'g1f3', 'g8f6', 'f3g1', 'f6g8']);
check('Threefold repetition is a draw', g.status().reason, 'repetition');

g = play(['h7h6'], '4k2r/7p/8/8/8/8/8/R3K3 b - - 99 80');
check('Pawn move resets 50-move clock', g.status().over, false);
g = play(['a1a2'], '4k2r/7p/8/8/8/8/8/R3K3 w - - 99 80');
check('50-move rule draw', g.status().reason, 'fifty');

check('K v K insufficient', new E.Game('8/8/4k3/8/8/3K4/8/8 w - - 0 1').status().reason, 'insufficient');
check('K+B v K insufficient', new E.Game('8/8/4k3/8/8/3KB3/8/8 w - - 0 1').status().reason, 'insufficient');
check('K+N v K insufficient', new E.Game('8/8/4k3/8/8/3KN3/8/8 w - - 0 1').status().reason, 'insufficient');
check('K+B v K+B same color insufficient', new E.Game('8/8/3bk3/8/8/3KB3/8/8 w - - 0 1').status().reason, 'insufficient');
check('K+B v K+B opposite colors is playable', new E.Game('8/8/2b1k3/8/8/3KB3/8/8 w - - 0 1').status().over, false);
check('K+N v K+N is playable', new E.Game('8/8/3nk3/8/8/3KN3/8/8 w - - 0 1').status().over, false);

// En passant: only on the very next move.
g = play(['e2e4', 'a7a6', 'e4e5', 'd7d5']);
check('En passant available right away', g.moves('e5').some(function (m) { return m.to === 'd6'; }), true);
g = play(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'h2h3', 'h7h6']);
check('En passant gone a move later', g.moves('e5').some(function (m) { return m.to === 'd6'; }), false);
g = play(['e2e4', 'a7a6', 'e4e5', 'd7d5', 'e5d6']);
check('En passant SAN', g.history[4].san, 'exd6');
check('En passant removes the pawn', g.get('d5'), null);

// Castling conditions.
var castles = function (fen) { return new E.Game(fen).moves('e1').filter(function (m) { return m.uci === 'e1g1' || m.uci === 'e1c1'; }).map(function (m) { return m.uci; }).sort().join(','); };
check('Both castles available', castles('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1'), 'e1c1,e1g1');
check('No castling out of check', castles('r3k2r/8/8/8/8/8/4r3/R3K2R w KQkq - 0 1'), '');
check('No castling through attacked f1', castles('r3k2r/8/8/8/8/8/5r2/R3K2R w KQkq - 0 1'), 'e1c1');
check('No castling onto attacked c1', castles('r3k2r/8/8/8/8/8/2r5/R3K2R w KQkq - 0 1'), 'e1g1');
check('Queenside allowed when only b1 attacked', castles('r3k2r/8/8/8/8/8/1r6/R3K2R w KQkq - 0 1'), 'e1c1,e1g1');
check('No castling through a piece', castles('r3k2r/8/8/8/8/8/8/RN2K1NR w KQkq - 0 1'), '');
g = play(['h1h2', 'a8a7', 'h2h1', 'a7a8'], 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1');
check('Rook that moved and returned cannot castle', castles(g.fen()), 'e1c1');
check('Castling SAN', play(['e1g1'], 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').history[0].san, 'O-O');
check('Long castling SAN', play(['e1c1'], 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1').history[0].san, 'O-O-O');

// Promotion and SAN.
g = new E.Game('8/4P3/8/8/8/8/k7/4K3 w - - 0 1');
check('Four promotion choices', g.moves('e7').length, 4);
check('Promotion SAN with check', play(['e7e8q'], '3k4/4P3/8/8/8/8/8/4K3 w - - 0 1').history[0].san, 'e8=Q+');
check('Promotion SAN e8=Q+', play(['e7e8q'], '7k/4P3/8/8/8/8/8/4K3 w - - 0 1').history[0].san, 'e8=Q+');
check('Under-promotion e8=N', play(['e7e8n'], '7k/4P3/8/8/8/8/8/4K3 w - - 0 1').history[0].san, 'e8=N');
check('Opening SAN', play(['e2e4', 'd7d5', 'e4d5', 'g8f6', 'g1f3']).history.map(function (h) { return h.san; }).join(' '), 'e4 d5 exd5 Nf6 Nf3');
check('File disambiguation Nbd2', play(['b1d2'], '4k3/8/8/8/8/8/8/1N2KN2 w - - 0 1').history[0].san, 'Nbd2');
check('File disambiguation Rad1', play(['a1d1'], '4k3/8/8/8/8/8/8/R4RK1 w - - 0 1').history[0].san, 'Rad1');
check('Rank disambiguation R1a3', play(['a1a3'], '4k3/8/8/R7/8/8/8/R3K3 w - - 0 1').history[0].san, 'R1a3');
check('Capture with check Qxh7+', play(['d3h7'], '6k1/5ppp/8/8/8/3Q4/8/4K1R1 w - - 0 1').history[0].san, 'Qxh7+');

// Moves that leave the king in check are illegal.
check('Pinned knight cannot move', new E.Game('4k3/4r3/8/8/8/8/4N3/4K3 w - - 0 1').moves('e2').length, 0);

// Undo restores everything.
g = play(['e2e4', 'e7e5', 'g1f3']);
g.undo(); g.undo(); g.undo();
check('Undo restores start', g.fen(), E.START_FEN);

// Resign / agreed draw.
g = new E.Game(); g.end('resign', 'b');
check('Resignation ends game', g.status().result, '0-1');
g.undo();
check('Undo clears resignation', g.status().over, false);

// Save / load.
g = play(['e2e4', 'c7c5', 'g1f3']);
var g2 = E.Game.fromJSON(JSON.parse(JSON.stringify(g.toJSON())));
check('Save/load round trip', g2.fen(), g.fen());

console.log('Computer player');
['beginner', 'easy', 'medium', 'hard'].forEach(function (lvl) {
  var t0 = Date.now();
  var r = E.handleWorkerMessage({ id: 1, startFen: E.START_FEN, moves: ['e2e4'], level: lvl });
  var ok = !!r.move && new E.Game().move('e2e4') && play(['e2e4']).move(r.move) !== null;
  check(lvl + ' returns a legal move (' + r.move + ', depth ' + r.depth + ', ' + (Date.now() - t0) + 'ms)', ok, true);
});
var mate = E.handleWorkerMessage({ id: 2, startFen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', moves: [], level: 'medium' });
check('Medium finds back-rank mate', mate.move, 'd1d8');
var free = E.handleWorkerMessage({ id: 3, startFen: '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1', moves: [], level: 'beginner' });
check('Beginner takes a free queen', free.move, 'd1d5');
var promo = E.handleWorkerMessage({ id: 4, startFen: '1r6/P6k/8/8/8/8/8/4K3 w - - 0 1', moves: [], level: 'hard' });
check('Computer promotes to a queen', promo.move, 'a7b8q');
check('Computer only considers queen promotions', E.Position.fromFen('8/P6k/8/8/8/8/8/4K3 w - - 0 1').legalMoves(true).map(E.moveToUci).filter(function (u) { return u.length === 5; }).join(), 'a7a8q');
var t0 = Date.now();
E.handleWorkerMessage({ id: 5, startFen: 'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1', moves: [], level: 'hard' });
var took = Date.now() - t0;
check('Hard stays near its 2 second budget (' + took + 'ms)', took < 3500, true);

console.log('\n' + passes + ' passed, ' + failures + ' failed');
process.exit(failures ? 1 : 0);
