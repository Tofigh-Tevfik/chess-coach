// Builds openings.json (names by position) and drills.json from the CC0 lichess-org/chess-openings list.
// Every move the user is asked to learn is checked with Stockfish.
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { Engine, winPct } from '../src/main/engine.js';
const [, , tsv, outDir] = process.argv;
const epd = (f) => f.split(' ').slice(0, 4).join(' ');
const names = {},
  G = new Map();
for (const l of fs.readFileSync(tsv, 'utf8').trim().split('\n')) {
  const [eco, name, pgn] = l.trim().split('\t');
  const c = new Chess();
  const seen = [];
  for (const san of pgn
    .replace(/\d+\.+\s*/g, '')
    .trim()
    .split(/\s+/)) {
    const k = epd(c.fen());
    c.move(san);
    if (!G.has(k)) G.set(k, new Map());
    G.get(k).set(san, (G.get(k).get(san) || 0) + 1);
  }
  names[epd(c.fen())] = [eco, name];
}
fs.writeFileSync(outDir + '/openings.json', JSON.stringify(names));
const REPS = [
  {
    id: 'london',
    side: 'w',
    name: 'London System',
    family: ['London System'],
    pins: [
      'd4 d5 Nf3 Nf6 Bf4',
      'd4 Nf6 Nf3 g6 Bf4',
      'd4 Nf6 Nf3 e6 Bf4',
      'd4 d5 Nf3 e6 Bf4',
      'd4 g6 Nf3 Bg7 Bf4',
      'd4 d5 Nf3 c5 e3',
      'd4 Nf6 Nf3 d6 Bf4',
      'd4 e6 Nf3',
      'd4 d5 Nf3 Nc6 Bf4',
      'd4 f5 Nf3 Nf6 Bf4',
      'd4 Nf6 Nf3 b6 Bf4',
      'd4 Nf6 Nf3 c5 e3',
    ],
  },
  {
    id: 'italian',
    side: 'w',
    name: 'Italian Game',
    family: ['Italian Game'],
    pins: ['e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3', 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3'],
  },
  {
    id: 'queensgambit',
    side: 'w',
    name: "Queen's Gambit",
    family: ["Queen's Gambit"],
    pins: ['d4 d5 c4', 'd4 Nf6 c4'],
  },
  { id: 'ruylopez', side: 'w', name: 'Ruy Lopez', family: ['Ruy Lopez'], pins: ['e4 e5 Nf3 Nc6 Bb5'] },
  { id: 'caro', side: 'b', vs: 'e4', name: 'Caro-Kann Defense', family: ['Caro-Kann'], pins: ['e4 c6', 'e4 c6 d4 d5'] },
  {
    id: 'e5',
    side: 'b',
    vs: 'e4',
    name: '1...e5 (Open Game)',
    family: [
      "King's Pawn Game",
      'Italian Game',
      'Ruy Lopez',
      'Scotch Game',
      'Four Knights',
      'Vienna Game',
      "King's Gambit",
      "Bishop's Opening",
      'Petrov',
      'Russian Game',
      'Philidor',
      'Center Game',
      'Ponziani',
      "King's Knight Opening",
      'Three Knights',
    ],
    pins: ['e4 e5', 'e4 e5 Nf3 Nc6'],
  },
  {
    id: 'french',
    side: 'b',
    vs: 'e4',
    name: 'French Defense',
    family: ['French Defense'],
    pins: ['e4 e6', 'e4 e6 d4 d5'],
  },
  { id: 'sicilian', side: 'b', vs: 'e4', name: 'Sicilian Defense', family: ['Sicilian Defense'], pins: ['e4 c5'] },
  {
    id: 'qgd',
    side: 'b',
    vs: 'd4',
    name: "Queen's Gambit Declined",
    family: ["Queen's Gambit Declined"],
    pins: ['d4 d5', 'd4 d5 c4 e6'],
  },
  {
    id: 'slav',
    side: 'b',
    vs: 'd4',
    name: 'Slav Defense',
    family: ['Slav Defense', 'Semi-Slav'],
    pins: ['d4 d5', 'd4 d5 c4 c6'],
  },
  {
    id: 'kid',
    side: 'b',
    vs: 'd4',
    name: "King's Indian Defense",
    family: ["King's Indian"],
    pins: ['d4 Nf6', 'd4 Nf6 c4 g6', 'd4 Nf6 c4 g6 Nc3 Bg7', 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6'],
  },
];
async function build(R) {
  const eng = new Engine('resources/engine/stockfish.exe', { hash: 64, background: true });
  const cache = new Map();
  const ev = async (fen) => {
    const k = epd(fen);
    if (!cache.has(k)) {
      const c = new Chess(fen);
      cache.set(k, c.isCheckmate() ? { mate: 0 } : (await eng.analyse(fen, { nodes: 250000 }))[0]);
    }
    return cache.get(k);
  };
  const loss = async (fen, san) => {
    const c = new Chess(fen);
    const best = winPct(await ev(fen));
    c.move(san);
    return best - (100 - winPct(await ev(c.fen())));
  };
  const pin = new Map();
  for (const p of R.pins) {
    const c = new Chess();
    for (const m of p.split(' ')) {
      if (c.turn() === R.side) pin.set(epd(c.fen()), m);
      c.move(m);
    }
  }
  const lines = [],
    rejected = [];
  async function walk(c, path, w, worst) {
    const k = epd(c.fen()),
      kids = [...(G.get(k) || new Map())].sort((a, b) => b[1] - a[1]);
    if (path.length >= (R.side === 'w' ? 13 : 14)) return end(c, path, w, worst);
    if (c.turn() === R.side) {
      let pick = pin.get(k),
        l = pick ? await loss(c.fen(), pick) : 0;
      if (!pick)
        for (const [san] of kids.slice(0, 5)) {
          const x = await loss(c.fen(), san);
          if (x <= 4) {
            pick = san;
            l = x;
            break;
          }
          rejected.push(san + ' ' + x.toFixed(1));
        }
      if (!pick || l > 6) return end(c, path, w, worst);
      c.move(pick);
      await walk(c, [...path, pick], w, Math.max(worst, l));
      c.undo();
    } else {
      let cand = kids.filter(([, n]) => n >= 2);
      if (!path.length)
        cand = kids.filter(([s]) => s === R.vs); // Black repertoires answer one first move
      else cand = cand.slice(0, path.length < 2 ? 7 : path.length < 6 ? 5 : path.length < 8 ? 2 : 1);
      if (!cand.length) return end(c, path, w, worst);
      const tot = kids.reduce((s, x) => s + x[1], 0);
      for (const [san, n] of cand) {
        c.move(san);
        await walk(c, [...path, san], (w * n) / tot, worst);
        c.undo();
      }
    }
  }
  async function end(c, path, w, worst) {
    if (path.length && c.turn() === R.side) path = path.slice(0, -1); // finish on the user's own move
    const mine = Math.ceil((path.length - (R.side === 'b' ? 1 : 0)) / 2);
    if (mine < 3) return;
    const d = new Chess();
    let name = '',
      eco = '';
    for (const m of path) {
      d.move(m);
      const x = names[epd(d.fen())];
      if (x) [eco, name] = x;
    }
    const e = await ev(d.fen());
    const my = 100 - winPct(e);
    if (my < 38) {
      rejected.push('END ' + path.join(' ') + my.toFixed(0));
      return;
    }
    const fin = epd(d.fen());
    const twin = lines.find((l) => l.fin === fin);
    if (twin) {
      if (path.join(' ').startsWith(R.pins[0])) twin.moves = path;
      return;
    }
    const key = path.join(' ');
    if (lines.some((l) => l.moves.join(' ').startsWith(key))) return;
    lines.push({ fin, eco, name, moves: path, weight: w, worstLoss: +worst.toFixed(1), finalWin: +my.toFixed(0) });
  }
  await walk(new Chess(), [], 1, 0);
  lines.sort((a, b) => b.weight - a.weight);
  const p0 = R.pins[0].split(' ').join(' ');
  let main = lines.findIndex((l) => l.moves.join(' ').startsWith(p0) && R.family.some((f) => l.name.includes(f)));
  if (main < 0) main = lines.findIndex((l) => R.family.some((f) => l.name.startsWith(f) || l.name.includes(f)));
  if (main > 0) lines.unshift(...lines.splice(main, 1));
  const kept = lines.slice(0, 14);
  kept.forEach((l, i) => {
    l.id = R.id + '-' + l.moves.join('').replace(/\W/g, '');
    delete l.weight;
    delete l.fin;
  });
  eng.stop();
  result.set(R.id, { id: R.id, side: R.side, vs: R.vs, name: R.name, family: R.family, lines: kept });
  console.log(`\n${R.name}: kept ${kept.length}/${lines.length}, rejected moves ${rejected.length}`);
  kept
    .slice(0, 16)
    .forEach((l) => console.log(`  ${l.name} | ${l.moves.join(' ')} | loss ${l.worstLoss} win ${l.finalWin}`));
}
const result = new Map(),
  todo = [...REPS];
await Promise.all(
  Array.from({ length: 5 }, async () => {
    let R;
    while ((R = todo.shift())) await build(R);
  }),
); // 5 engines, leaves cores free
fs.writeFileSync(outDir + '/drills.json', JSON.stringify(REPS.map((R) => result.get(R.id))));
