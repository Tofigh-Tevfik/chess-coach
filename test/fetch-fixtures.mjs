// Downloads real public games once (one request at a time) so the analysis tests can run offline.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { Store } from '../src/main/store.js';
import { ChessCom } from '../src/main/chesscom.js';
const st = new Store(':memory:'),
  raw = {},
  cc = new ChessCom(
    st,
    async (u, o) => {
      const r = await fetch(u, o);
      if (/\/games\/\d/.test(u) && r.status === 200)
        (await r.clone().json()).games.forEach((g) => (raw[g.uuid || g.url] = g));
      return r;
    },
    100,
  );
const { players } = await cc.get('https://api.chess.com/pub/country/CA/players');
const want = [
    [300, 700],
    [700, 1000],
    [1000, 1300],
    [1300, 1700],
  ],
  out = [];
for (let i = 40; i < 260 && want.length; i += 1) {
  try {
    const p = await cc.player(players[i]),
      r = p.ratings.rapid ?? p.ratings.blitz;
    const w = want.findIndex(([a, b]) => r >= a && r < b);
    if (w < 0) continue;
    st.clearPlayer();
    await cc.sync(p.username, { want: 25 });
    const gs = st.all('SELECT * FROM games ORDER BY end_time DESC');
    if (gs.length < 20) continue;
    want.splice(w, 1);
    out.push({
      player: 'player' + r,
      rating: r,
      games: gs,
      raw: gs.map((g) => ({ fen: raw[g.id].fen, w: raw[g.id].white.result, b: raw[g.id].black.result })),
    });
    console.log(r, gs.length, gs[0].time_class);
  } catch (e) {
    if (e.code !== 'notfound') console.log(e.message);
  }
}
// The files are published, so names, links and ids are removed before saving.
let k = 0;
for (const p of out)
  p.games = p.games.map(({ status, stats, eco, opening, ...g }) => ({
    ...g,
    id: 'fixture-' + ++k,
    url: 'https://www.chess.com/game/live/' + k,
    opp: 'opponent' + k,
  }));
fs.mkdirSync('test/fixtures', { recursive: true });
fs.writeFileSync('test/fixtures/games.json', JSON.stringify(out));
