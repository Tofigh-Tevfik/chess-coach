import assert from 'node:assert';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { Chess } from 'chess.js';
import { Service } from '../src/main/service.js';
import { Store, dayKey, addDays } from '../src/main/store.js';
import { buildTasks, Planner } from '../src/main/plan.js';
import { lowClock } from '../src/main/analyzer.js';
import { Openings } from '../src/main/openings.js';
import { explain } from '../src/main/facts.js';
import { ChessCom } from '../src/main/chesscom.js';
const T = {};
let mode = 'ok',
  months = {},
  urls = [],
  etags = true,
  live = 0;
const res = (o, s = 200, etag) =>
  new Response(s === 304 ? null : JSON.stringify(o), { status: s, headers: etag ? { etag } : {} });
const fake = async (u, o) => {
  urls.push(u);
  assert.match(o.headers['User-Agent'], /ChessCoach/);
  assert.equal(++live, 1);
  await new Promise((r) => setTimeout(r, 2));
  live--;
  if (mode === 'offline') throw new TypeError('net');
  if (mode === '429') return res({}, 429);
  if (/nobody/.test(u)) return res({}, 404);
  if (/stats$/.test(u)) return res(mode === 'unrated' ? {} : { chess_rapid: { last: { rating: 900 } } });
  if (/archives$/.test(u)) return res({ archives: Object.keys(months) });
  if (months[u]) {
    const tag = 'W/' + months[u].length;
    if (o.headers['If-None-Match'] === tag) return res(null, 304);
    return res({ games: months[u] }, 200, tag);
  }
  const who = u.split('/').pop();
  return res({ username: who, url: 'https://www.chess.com/member/' + (who === 'tester' ? 'Tester' : who) });
};
const now = Math.floor(Date.now() / 1000),
  M = (y, m) => `https://api.chess.com/pub/player/tester/games/${y}/${String(m).padStart(2, '0')}`;
let n = 0;
const game = (end, x = {}) => ({
  uuid: 'g' + ++n,
  url: 'https://www.chess.com/game/live/' + n,
  pgn: `[Event "x"]\n[UTCDate "2026.01.01"]\n[UTCTime "10:00:00"]\n[Result "1-0"]\n\n1. e4 {[%clk 0:09:58]} 1... e5 {[%clk 0:09:50]} 2. Qh5 {[%clk 0:09:00]} 2... Nc6 {[%clk 0:09:00]} 3. Bc4 {[%clk 0:08:00]} 3... Nf6 {[%clk 0:00:20]} 4. Qxf7# {[%clk 0:07:00]} 1-0`,
  time_control: '600',
  end_time: end,
  rated: true,
  rules: 'chess',
  time_class: 'rapid',
  white: { username: 'Other', rating: 950, result: 'win' },
  black: { username: 'Tester', rating: 900, result: 'checkmated' },
  ...x,
});
const mk = () => {
  const s = new Service({ dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'ccl-')), resDir: 'resources', fetch: fake });
  s.cc.gap = 1;
  s.analyseLoop = async () => {};
  return s;
};
const wait = async (s) => {
  while (s.checking) await s.checking;
};
{
  // setup errors, no games, offline, rate limit
  const s = mk();
  assert(s.home().setup);
  await assert.rejects(s.setup({ username: 'x y' }), /letters/);
  await assert.rejects(s.setup({ username: 'nobody1' }), /no player/);
  mode = 'offline';
  await assert.rejects(s.setup({ username: 'tester' }), /internet/);
  mode = '429';
  await assert.rejects(s.setup({ username: 'tester' }), /busy/);
  s.cc.pauseUntil = 0;
  mode = 'unrated';
  await s.setup({ username: ' Tester ', minutes: 30 });
  await wait(s);
  const h = s.home();
  assert.equal(h.rating, null);
  assert.equal(h.games.total, 0);
  assert(h.firstLoadDone);
  assert(!h.sync.error);
  assert(s.nextPuzzle());
  assert(s.nextDrill());
  s.progress();
  s.openings();
  mode = 'ok';
  mode = 'offline';
  await s.check();
  assert.equal(s.home().sync.error.code, 'offline');
  assert(s.home().plan.tasks.length);
  mode = 'ok';
  await s.check();
  assert(!s.home().sync.error);
  s.stop();
}
{
  // first 50, then only new ones; variants, unfinished games and other months handled
  const s = mk();
  months = {
    [M(2026, 10)]: Array.from({ length: 40 }, (_, i) => game(now - 80 * 86400 + i)),
    [M(2026, 12)]: [
      ...Array.from({ length: 30 }, (_, i) => game(now - 9 * 86400 + i)),
      game(now - 5, { rules: 'chess960' }),
      game(now - 5, { pgn: game(1).pgn.replace('"1-0"', '"*"').replace(/1-0$/, '*') }),
      game(now - 5, { end_time: undefined }),
    ],
  };
  await s.setup({ username: 'tester', minutes: 60 });
  await wait(s);
  assert.equal(s.home().games.total, 50);
  assert.equal(s.home().rating, 900);
  assert(!urls.some((u) => /\/games$|to-move/.test(u)), 'never asks for games in progress');
  await s.check();
  assert.equal(s.home().games.total, 50);
  months[M(2026, 12)] = [...months[M(2026, 12)], game(now - 8 * 86400), game(Math.floor(Date.now() / 1000))];
  await s.check();
  assert.equal(s.home().games.total, 52, 'late and new games are added');
  assert.equal(s.home().plan.tasks.find((t) => t.type === 'games').done, 1, 'game ticked off');
  assert.equal(s.home().streak, 1, 'finishing the planned game counts');
  const g = s.games()[0];
  assert.equal(g.result, 'loss');
  assert.equal(g.reason, 'checkmated');
  assert.match(g.opening, /Bishop|King|Scholar|Wayward/);
  const row = s.store.one('SELECT * FROM games LIMIT 1');
  assert.deepEqual(lowClock(row, 5), { left: 540, used: 520, low: false });
  assert.equal(lowClock({ ...row, clocks: JSON.stringify([500, 25, 400, 10]) }, 3).low, true);
  assert.equal(lowClock({ ...row, time_class: 'daily' }, 5), null);
  // Typing the same name again keeps everything; another player gets a separate file and switching back restores the first.
  s.settings({ minutes: 45 });
  await s.setup({ username: 'TESTER', minutes: 20 });
  await wait(s);
  assert.equal(s.home().games.total, 52);
  assert.equal(s.home().minutes, 20);
  const held = months;
  months = {};
  await s.setup({ username: 'someoneelse', minutes: 30 });
  await wait(s);
  assert.equal(s.home().username, 'someoneelse');
  assert.equal(s.home().games.total, 0);
  months = held;
  // Switching while a download is running must not mix the two players' games.
  const busy = s.check();
  await s.setup({ username: 'tester', minutes: 20 });
  await busy;
  await wait(s);
  assert.equal(s.home().games.total, 52);
  const dir = s.dataDir;
  s.stop();
  const again = new Service({ dataDir: dir, resDir: 'resources', fetch: fake });
  assert.equal(again.home().games.total, 52, 'restart opens the last player');
  again.stop();
}
{
  // planner: example from the brief, small budgets, easing after a break, no pile-up, streak
  const t = buildTasks({ minutes: 60, gameMin: 15 }).tasks.map((x) => [x.type, x.target]);
  assert.deepEqual(t, [
    ['review', 3],
    ['opening', 10],
    ['puzzles', 15],
    ['games', 2],
  ]);
  for (let m = 5; m <= 240; m += 5)
    for (const gm of [3, 10, 15, 40])
      for (const e of [0.5, 0.8, 1]) {
        const p = buildTasks({ minutes: m, gameMin: gm, ease: e }).tasks,
          tot = p.reduce((a, x) => a + x.est, 0);
        assert(tot <= Math.max(5, m * e) + 5, `${m} ${gm} ${e} -> ${tot}`);
        assert(tot >= m * e * 0.75 - 3, `${m} ${gm} ${e} -> ${tot}`);
        assert(p.every((x) => x.target > 0));
      }
  const st = new Store(':memory:'),
    P = new Planner(st),
    D = (d) => new Date(2026, 5, d, 12).getTime();
  st.set('minutes', 60);
  const size = (p) => p.tasks.reduce((a, x) => a + x.est, 0);
  const a = P.today(D(1));
  P.progress('review', 3, D(1));
  assert.equal(P.streak(D(1)), 1);
  const b = P.today(D(2));
  assert.equal(size(b), size(a));
  assert.equal(P.streak(D(2)), 1, "today doesn't break it");
  P.progress('puzzles', 99, D(2));
  assert.equal(P.streak(D(2)), 2);
  const c = P.today(D(6));
  assert(size(c) < size(a) * 0.7, 'easier after a break');
  assert.equal(P.streak(D(6)), 0);
  assert(c.notes.some((n) => /Welcome back/.test(n)));
  st.set('minutes', 60);
  P.refresh(D(6));
  P.refresh(D(6));
  assert.equal(size(P.today(D(6))), size(c), 'refresh keeps the easing');
  P.progress('review', 9, D(6));
  assert(size(P.today(D(7))) > size(c), 'builds back up');
  const l = buildTasks({ minutes: 60, recent: 5, losses: 5 });
  assert.equal(l.tasks.find((x) => x.type === 'games').target, 1);
}
{
  // spaced repetition and puzzles
  const s = mk();
  months = {};
  await s.setup({ username: 'tester', minutes: 30 });
  await wait(s);
  const t = dayKey(),
    p = s.nextPuzzle(),
    L = s.pz.level();
  await s.puzzleAnswer({ kind: 'puzzle', id: p.id, ok: false });
  assert(s.pz.level() < L);
  assert.equal(s.store.one('SELECT due FROM srs WHERE ref=?', p.id).due, addDays(t, 1));
  assert.notEqual(s.nextPuzzle().id, p.id);
  assert.equal(s.pz.next(addDays(t, 1)).id, p.id, 'failed puzzle returns next day');
  s.pz.answer('puzzle', p.id, true, addDays(t, 1));
  assert.equal(s.store.one('SELECT due FROM srs WHERE ref=?', p.id).due, addDays(t, 4));
  const lv = s.pz.level();
  let near = 0;
  for (let i = 0; i < 40; i++) near += Math.abs(s.pz.next(t, []).rating - lv) < 260;
  assert(near >= 38, 'near level');
  const d1 = s.nextDrill();
  s.drillAnswer({ id: d1.id, ok: true });
  const d2 = s.nextDrill({ skip: [d1.id] });
  assert.notEqual(d1.id, d2.id);
  assert.equal(d2.mode, 'learn');
  assert.notEqual(d1.rep, d2.rep, 'rotates openings');
  s.stop();
}
{
  // bundled data is legal and complete
  const db = new DatabaseSync('resources/puzzles.db', { readOnly: true });
  let k = 0;
  for (const p of db.prepare('SELECT * FROM puzzles ORDER BY substr(id,3) LIMIT 2500').all()) {
    const c = new Chess(p.fen);
    for (const u of p.moves.split(' ')) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    if (/ mateIn\d /.test(p.themes)) assert(c.isCheckmate());
    k++;
  }
  assert.equal(k, 2500);
  const op = new Openings('resources');
  const ids = new Set();
  for (const r of op.reps) {
    assert(r.lines.length >= 4);
    assert(op.lessonsFor(r.id).length >= 2);
    const chosen = new Map();
    for (const l of r.lines) {
      assert(!ids.has(l.id));
      ids.add(l.id);
      const c = new Chess();
      for (const m of l.moves) {
        if (c.turn() === r.side) {
          const e = c.fen().split(' ').slice(0, 4).join(' ');
          assert((chosen.get(e) ?? m) === m, 'one move per position ' + l.id);
          chosen.set(e, m);
        }
        c.move(m);
      }
      assert(c.turn() !== r.side);
      assert(l.worstLoss <= 6);
    }
  }
}
{
  // damaged data: yesterday's copy comes back; without a copy the app still starts
  const s = mk();
  months = { [M(2026, 12)]: Array.from({ length: 12 }, (_, i) => game(now - 9 * 86400 + i)) };
  await s.setup({ username: 'tester', minutes: 25 });
  await wait(s);
  const f = s.playerFile('tester'),
    dir = s.dataDir,
    open = () => new Service({ dataDir: dir, resDir: 'resources', fetch: fake });
  s.stop();
  fs.rmSync(f + '.bak', { force: true });
  open().stop(); // makes today's copy
  assert(fs.existsSync(f + '.bak'));
  const smash = () => fs.writeFileSync(f, Buffer.alloc(40000, 7));
  smash();
  let r = open();
  assert.equal(r.store.recovered, 'backup');
  assert.equal(r.home().games.total, 12);
  assert.equal(r.home().minutes, 25);
  r.stop();
  smash();
  fs.writeFileSync(f + '.bak', 'junk');
  r = open();
  assert.equal(r.store.recovered, 'fresh');
  assert.equal(r.home().username, 'tester');
  assert(r.home().plan.tasks.length);
  await r.check();
  assert.equal(r.home().games.total, 12, 'games load again');
  r.stop();
  assert(
    fs.readdirSync(path.dirname(f)).some((x) => x.includes('.damaged-')),
    'the damaged file is kept',
  );
}
{
  // the 1.0 data file is adopted, and stored mistakes are explained again with the current wording
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccl-')),
    old = new Store(path.join(dir, 'coach.db'));
  for (const [k, v] of Object.entries({
    username: 'erik',
    shown: 'erik',
    minutes: 45,
    theme: 'light',
    rating: 900,
    ratings: {},
    firstLoadDone: true,
  }))
    old.set(k, v);
  const line = (fen, ...san) => {
    const c = new Chess(fen);
    return san.map((x) => {
      const m = c.move(x);
      return { uci: m.from + m.to, san: m.san };
    });
  };
  const fen = '4k3/8/8/8/4q3/8/8/R2K3N w - - 0 1';
  old.run("INSERT INTO games(id,end_time,status,opp,color) VALUES('g',1,1,'x','w')");
  old.run(
    "INSERT INTO mistakes(id,game,ply,loss,tags,data) VALUES('g:4','g',40,30,'[]',?)",
    JSON.stringify({
      fen,
      played: 'a1a2',
      winBefore: 30,
      winAfter: 5,
      evalBefore: { cp: -300 },
      evalAfter: { cp: 900 },
      bestLine: line(fen, 'Nf2', 'Qd4+'),
      playedLine: line(fen, 'Ra2', 'Qxh1+', 'Kc2', 'Kd7'),
      why: ['old text'],
      better: [],
    }),
  );
  old.close();
  const s = new Service({ dataDir: dir, resDir: 'resources', fetch: fake });
  assert.equal(s.home().username, 'erik');
  assert.equal(s.home().theme, 'light');
  assert.equal(s.home().minutes, 45);
  assert.match(s.mistakes({ game: 'g' })[0].why[0], /knight on h1 was already under attack without protection/);
  assert(!fs.existsSync(path.join(dir, 'coach.db')));
  s.stop();
}
{
  // a blocked engine is reported once, blames no game, and recovers
  const s = mk();
  delete s.analyseLoop;
  months = { [M(2026, 12)]: [game(now - 90000)] };
  const good = s.bg.path;
  s.bg.path = 'C:/nope/stockfish.exe';
  await s.setup({ username: 'tester', minutes: 25 });
  await wait(s);
  while (s.analysing) await new Promise((r) => setTimeout(r, 20));
  assert(s.home().engineError);
  assert.equal(s.home().games.pending, 1);
  s.bg.path = good;
  s.opts = { quick: 2000, deep: 5000 };
  await s.analyseLoop();
  assert(!s.home().engineError);
  assert.equal(s.home().games.analysed, 1);
  s.stop();
}
{
  // review shrinks to what is left instead of blocking the day; games found the next day still count for their day
  const st = new Store(),
    P = new Planner(st),
    D = (d, h = 12) => new Date(2026, 5, d, h).getTime();
  st.set('minutes', 60);
  st.set('firstLoadDone', true);
  assert(!P.today(D(1)).tasks.some((t) => t.type === 'review'), 'nothing to review, no such task');
  st.run("INSERT INTO mistakes(id,game,ply,loss,tags,data) VALUES('a','g',1,9,'[]','{}'),('b','g',3,9,'[]','{}')");
  assert.equal(P.today(D(1)).tasks.find((t) => t.type === 'review').target, 2);
  st.run("UPDATE mistakes SET seen=1 WHERE id='a'");
  P.progress('review', 1, D(1));
  assert.equal(P.today(D(1)).tasks.find((t) => t.type === 'review').target, 2);
  assert.equal(P.streak(D(1)), 0);
  st.run('UPDATE mistakes SET seen=1');
  P.progress('review', 1, D(1));
  assert.equal(P.today(D(1)).tasks.find((t) => t.type === 'review').done, 2);
  assert.equal(P.streak(D(1)), 1);
  P.today(D(2));
  assert.equal(P.streak(D(3)), 0);
  for (const h of [20, 21])
    st.run('INSERT INTO games(id,end_time,status,color,result) VALUES(?,?,1,?,?)', 'n' + h, D(2, h) / 1000, 'w', 'win');
  P.recount(D(3));
  assert.equal(P.streak(D(3)), 2, 'yesterday counts once its games arrive');
}
{
  // drilling the same line again on the same day does not stretch its interval
  const st = new Store();
  for (let i = 0; i < 5; i++) st.srsAnswer('drill', 'x', true, '2026-01-01');
  assert.equal(st.one("SELECT box FROM srs WHERE ref='x'").box, 0);
  st.srsAnswer('drill', 'x', true, '2026-01-02');
  assert.deepEqual({ ...st.one("SELECT box, due FROM srs WHERE ref='x'") }, { box: 1, due: '2026-01-05' });
}
{
  // draw by repetition while winning is found and described
  const c = new Chess();
  for (const m of ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']) c.move(m);
  assert(c.isThreefoldRepetition());
  const x = explain({
    fen: 'k7/8/8/8/8/8/8/KQ6 w - - 9 60',
    ply: 118,
    playedUci: 'b1b2',
    before: [{ cp: 900, pv: ['b1b6'] }],
    after: [{ cp: 0, pv: [] }],
    winBefore: 97,
    winAfter: 50,
    drawn: 'repetition',
  });
  assert.match(x.why[0], /third time/);
}
{
  // a skipped step stays skipped when the minutes change
  const st = new Store(),
    P = new Planner(st);
  st.set('minutes', 60);
  P.today();
  P.skip('opening');
  P.refresh();
  assert(P.today().tasks.find((t) => t.type === 'opening').skipped);
}
{
  // a month that chess.com lists but cannot find must not be reported as a wrong username
  const st = new Store(),
    ok = (b) => new Response(JSON.stringify(b), { status: 200 }),
    base = 'https://api.chess.com/pub/player/x/games/';
  const cc = new ChessCom(
    st,
    async (u) =>
      u.endsWith('/archives')
        ? ok({ archives: [base + '2026/01', base + '2026/02'] })
        : new Response('', { status: 404 }),
    0,
  );
  assert.equal(await cc.sync('x'), 0);
  assert(st.get('firstLoadDone'));
  assert.equal(await cc.sync('x'), 0);
}
console.log('LOGIC OK');
