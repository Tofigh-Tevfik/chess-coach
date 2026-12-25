// Offline: node test/analysis.mjs <player 0-3> [games] [-v]. Run the four players in parallel.
import fs from 'node:fs';
import assert from 'node:assert';
import { Chess } from 'chess.js';
import { Engine } from '../src/main/engine.js';
import { analyseGame } from '../src/main/analyzer.js';
import { toMove, material } from '../src/main/facts.js';
const P = JSON.parse(fs.readFileSync('test/fixtures/games.json'))[+process.argv[2]],
  N = +(process.argv[3] || 4),
  v = process.argv.includes('-v'),
  e = new Engine('resources/engine/stockfish.exe');
P.games.forEach((g, i) => {
  const c = new Chess(g.start_fen);
  g.moves.split(' ').forEach((m) => c.move(m));
  assert.equal(c.fen().split(' ')[0], P.raw[i].fen.split(' ')[0]);
  assert.equal(c.isCheckmate(), [P.raw[i].w, P.raw[i].b].includes('checkmated'));
});
let n = 0,
  clear = 0,
  puz = 0;
const tags = {},
  t0 = Date.now(),
  gs = P.games.filter((g) => g.moves.split(' ').length > 16).slice(0, N);
for (const g of gs)
  for (const m of (await analyseGame(e, g)).mistakes) {
    const d = m.data,
      c = new Chess(d.fen);
    n++;
    clear += d.clear;
    puz += d.only;
    m.tags.forEach((t) => (tags[t] = (tags[t] || 0) + 1));
    assert.equal(c.turn(), g.color);
    assert(c.move(toMove(d.played)));
    c.undo();
    assert(c.move(toMove(d.best)));
    for (const l of [d.bestLine, d.playedLine]) {
      const x = new Chess(d.fen);
      for (const s of l) {
        x.move(s.san);
        assert.equal(x.fen(), s.fen);
      }
    }
    for (const t of [...d.why, ...d.better]) {
      const q = t.match(/^(\S+) is checkmate\.$/);
      if (q) {
        const x = new Chess(d.fen);
        x.move(q[1]);
        assert(x.isCheckmate(), t);
      }
      if (/you lose /.test(t)) assert(material(d.playedLine, g.color).net <= -1, t);
    }
    if (v)
      console.log(
        `${g.color} ${d.moveNo} ${d.playedSan} (best ${d.bestSan}) -${m.loss.toFixed(0)} [${m.tags}] ${d.only ? 'PUZZLE' : ''} ${d.fen}\n  WHY ${d.why.join(' ')}\n  BETTER ${d.better.join(' ')}\n  p: ${d.playedLine
          .slice(0, 8)
          .map((x) => x.san)
          .join(' ')} | b: ${d.bestLine
          .slice(0, 8)
          .map((x) => x.san)
          .join(' ')}`,
      );
  }
e.stop();
console.log(
  `OK rating ${P.rating}: ${gs.length} games, ${n} mistakes, ${clear} explained, ${puz} puzzles, ${((Date.now() - t0) / 1000 / gs.length).toFixed(1)}s/game`,
  JSON.stringify(tags),
);
