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
// A trade is not a hanging piece: knight takes knight, queen takes back, then the rook falls
const ex = (fen, played, before, after, extra = {}) =>
  explain({
    fen,
    ply: 30,
    playedUci: played,
    before: [{ cp: 0, pv: before }],
    after: [{ cp: 500, pv: after }],
    winBefore: 50,
    winAfter: 14,
    ...extra,
  });
let y = ex(
  'r2qk2r/ppp2ppp/2nbpnb1/3pN3/3P4/PP1BP3/1BP2PPP/RN1QK2R b KQkq - 4 8',
  'c6e5',
  ['e8g8', 'e1g1', 'a7a6'],
  ['d4e5', 'e8g8', 'e5d6', 'c7d6', 'e1g1', 'a7a6'],
);
assert(!/you moved to e5/.test(y.why.join()), y.why.join());
assert.match(y.why[0], /It allows dxe5: the pawn attacks your .* \(a fork\)/);
// A promoted piece that is taken back counts as a pawn
l = replay('5r2/2P2k2/8/8/8/8/6K1/2R5 w - - 0 40', ['c7c8q', 'f8c8', 'c1c8']);
let w = material(l, 'w');
assert.deepEqual([w.net, w.won, w.lost], [4, ['r'], ['p']]);
// The claim follows the whole line when later moves give the material back
l = replay('4k3/8/8/3p4/8/2N5/3r4/4K3 b - - 0 1', ['d2c2', 'c3d5', 'c2h2', 'd5b4', 'h2h4', 'b4d3']);
assert.equal(material(l, 'w').net, 1);
// A line that stops in the middle of an exchange says nothing
l = replay('3r2k1/8/8/3p4/8/8/3R4/3R2K1 w - - 0 1', ['d2d5']);
assert.equal(material(l, 'w').settled, false);
// Forced mate is answered by "prevents", and equal percentages are not called a drop
y = ex('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 30', 'a1b1', ['a1a8'], ['g7g6'], { winBefore: 100, winAfter: 99.8 });
assert(!/drop/.test(y.verdict), y.verdict);
console.log('facts OK');
