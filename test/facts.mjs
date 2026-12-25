import assert from 'node:assert';
import { replay, material, motif, explain } from '../src/main/facts.js';
// Delayed recapture must be counted: queen for rook and pawn
let l = replay('2kr2r1/p1p1n2p/8/1p3p2/1q2P2p/2N4B/P7/2RQ1R1K w - - 0 24', [
  'e4f5',
  'd8d1',
  'f5f6',
  'c8b7',
  'f1d1',
  'b4f4',
  'h3g2',
  'g8g2',
]);
assert.equal(material(l, 'w').net, 0); // ends mid-exchange: no claim
l = replay(l[0].before, [...l.map((m) => m.uci), 'h1g2']);
assert.equal(material(l, 'w').net, 1 - 9 + 5 - 3 + 5);
// Fork: knight takes the queen after forking king and queen
l = replay('q3k3/8/8/1N6/8/8/8/4K3 w - - 0 1', ['b5c7', 'e8d7', 'c7a8']);
assert.equal(motif(l).kind, 'fork');
l = replay('4k3/8/8/8/8/2q5/8/R3K3 w - - 0 1', ['a1a8']);
assert.equal(motif(l), null);
// Pin: rook wins queen pinned to king
l = replay('4k3/8/4q3/8/8/8/7P/R5K1 w - - 0 1', ['a1e1', 'e8f7', 'e1e6']);
assert.equal(motif(l).kind, 'pin');
// Skewer
l = replay('4q3/8/8/4k3/8/8/8/R5K1 w - - 0 1', ['a1e1', 'e5d6', 'e1e8']);
assert.equal(motif(l).kind, 'skewer');
// Castling, en passant, promotion replay; en-passant square is the captured pawn's
l = replay('r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', ['e1g1', 'e8c8']);
assert.deepEqual(
  l.map((m) => m.san),
  ['O-O', 'O-O-O'],
);
l = replay('4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1', ['e5d6']);
assert.equal(l[0].capSq, 'd5');
l = replay('8/P6k/8/8/8/8/8/K7 w - - 0 1', ['a7a8q']);
assert.equal(material(l, 'w').net, 8);
// Mate wording
const x = explain({
  fen: '6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 30',
  ply: 60,
  playedUci: 'a1b1',
  before: [{ mate: 1, pv: ['a1a8'] }],
  after: [{ cp: -500, pv: ['g7g6'] }],
  winBefore: 100,
  winAfter: 86,
});
assert.deepEqual(x.better, ['Ra8# is checkmate.']);
assert(x.tags.includes('missed_mate'));
console.log('facts OK');
