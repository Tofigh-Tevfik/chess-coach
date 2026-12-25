// Integration test on real public chess.com games: import, legality, sides, castling, promotion, mates, then analysis + explanations.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { Chess } from 'chess.js';
import { Store } from '../src/main/store.js';
import { ChessCom } from '../src/main/chesscom.js';
import { Engine, winPct } from '../src/main/engine.js';
import { analyseGame } from '../src/main/analyzer.js';
import { Openings } from '../src/main/openings.js';
import { toMove } from '../src/main/facts.js';
const users = process.argv[2]?.split(',') || ['erik', 'hikaru'],
  N = +(process.argv[3] || 6),
  verbose = process.argv.includes('-v');
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-'));
const raw = new Map();
const op = new Openings('resources');
const spy = async (u, o) => {
  const r = await fetch(u, o);
  if (/\/games\/\d/.test(u) && r.status === 200)
    (await r.clone().json()).games.forEach((g) => raw.set(g.uuid || g.url, g));
  return r;
};
const seen = { castle: 0, promo: 0, mate: 0, ep: 0, stale: 0, games: 0, white: 0, black: 0 },
  picked = [];
for (const u of users) {
  const st = new Store(path.join(dir, u + '.db')),
    cc = new ChessCom(st, spy, 150);
  const pl = await cc.player(u);
  const added = await cc.sync(u);
  const again = await cc.sync(u);
  assert.equal(cc.maxActive, 1, 'one request at a time');
  assert(added > 0 && added <= 50);
  assert(again <= 3, 're-sync adds nothing old');
  const gs = st.all('SELECT * FROM games ORDER BY end_time DESC');
  for (const g of gs) {
    const r = raw.get(g.id),
      c = new Chess(g.start_fen);
    let last;
    for (const m of g.moves.split(' ')) {
      last = c.move(m);
      if (/^O-O/.test(last.san)) seen.castle++;
      if (last.promotion) seen.promo++;
      if (last.isEnPassant()) seen.ep++;
    }
    assert.equal(
      c.fen().split(' ').slice(0, 2).join(' '),
      r.fen.split(' ').slice(0, 2).join(' '),
      'final position matches chess.com ' + g.url,
    );
    assert.equal(r[g.color === 'w' ? 'white' : 'black'].username.toLowerCase(), u.toLowerCase());
    const mateRes = [r.white.result, r.black.result].includes('checkmated');
    assert.equal(c.isCheckmate(), mateRes, 'mate flag ' + g.url);
    if (mateRes) {
      seen.mate++;
      assert.equal(g.result === 'loss', c.turn() === g.color);
    }
    if (c.isStalemate()) seen.stale++;
    seen.games++;
    seen[g.color === 'w' ? 'white' : 'black']++;
    if (g.time_class !== 'daily' && JSON.parse(g.clocks).length)
      assert.equal(JSON.parse(g.clocks).length, g.moves.split(' ').length);
  }
  console.log(
    pl.shown,
    pl.ratings,
    'games',
    gs.length,
    'openings e.g.',
    op.identify(gs[0].start_fen, gs[0].moves).name,
  );
  const mates = gs.filter((g) => g.reason === 'checkmated'),
    rest = gs.filter((g) => g.reason !== 'checkmated');
  picked.push(...[...mates.slice(0, N / 2), ...rest].slice(0, N));
  st.close();
}
console.log(seen);
let k = 0,
  count = 0,
  clear = 0;
const tags = {},
  t0 = Date.now(),
  queue = [...picked];
await Promise.all(
  [1, 2, 3, 4].map(async () => {
    const e = new Engine('resources/engine/stockfish.exe');
    let g;
    while ((g = queue.shift())) {
      const r = await analyseGame(e, g);
      k++;
      assert(r.mistakes.length <= 3);
      for (const m of r.mistakes) {
        const d = m.data,
          c = new Chess(d.fen);
        count++;
        if (d.clear) clear++;
        m.tags.forEach((t) => (tags[t] = (tags[t] || 0) + 1));
        assert.equal(c.turn(), g.color, 'mistake is mine');
        assert(c.move(toMove(d.played)));
        c.undo();
        assert(c.move(toMove(d.best)));
        c.undo();
        assert.notEqual(d.best, d.played);
        for (const l of [d.bestLine, d.playedLine]) {
          const x = new Chess(d.fen);
          for (const s of l) {
            x.move(s.san);
            assert.equal(x.fen(), s.fen);
            if (/checkmate\.$/.test(d.why.join()) && s.mate) assert(x.isCheckmate());
          }
        }
        if (verbose)
          console.log(
            `\n${g.url} ${g.color} move ${d.moveNo} ${d.playedSan} (best ${d.bestSan}) loss ${m.loss.toFixed(0)} [${m.tags}] ${d.only ? 'PUZZLE' : ''}\n  ${d.fen}\n  ${d.verdict}\n  WHY ${d.why.join(' ')}\n  BETTER ${d.better.join(' ')}\n  played: ${d.playedLine.map((x) => x.san).join(' ')}\n  best: ${d.bestLine.map((x) => x.san).join(' ')}`,
          );
      }
    }
    e.stop();
  }),
);
console.log({
  analysed: k,
  mistakes: count,
  explained: clear,
  tags,
  secPerGamePerEngine: +(((Date.now() - t0) / 1000 / k) * 4).toFixed(1),
});
const e = new Engine('resources/engine/stockfish.exe'); // mate scores have the right sign
assert.equal((await e.analyse('6k1/5ppp/8/8/8/8/8/R5K1 w - - 0 1', { nodes: 20000 }))[0].mate, 1);
assert.equal((await e.analyse('k7/8/1K6/8/8/8/8/7R b - - 0 1', { nodes: 20000 }))[0].mate, -1);
assert.equal(winPct({ mate: 0 }), 0);
e.stop();
fs.rmSync(dir, { recursive: true, force: true });
console.log('ALL OK');
