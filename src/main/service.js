// Application logic, independent of Electron so it can be tested on its own.
import fs from 'node:fs';
import path from 'node:path';
import { Chess } from 'chess.js';
import { Store, dayKey, addDays } from './store.js';
import { ChessCom, ApiError } from './chesscom.js';
import { Engine, winPct } from './engine.js';
import { analyseGame, terminal } from './analyzer.js';
import { Openings, recommend, myOpenings, nextDrill } from './openings.js';
import { Puzzles } from './puzzles.js';
import { Planner } from './plan.js';
import { toMove, reexplain, EXPLAIN_VERSION } from './facts.js';
import { AppFile } from './appfile.js';

export class Service {
  constructor({ dataDir, resDir, fetch, emit = () => {}, analyse = {} }) {
    this.dataDir = dataDir;
    this.app = new AppFile(dataDir);
    this.adoptOldFile();
    const player = this.app.get('player');
    this.store = new Store(player ? this.playerFile(player) : ':memory:');
    if (player && !this.store.get('username')) this.setPlayer({ username: player, shown: player, ratings: {} });
    this.fetch = fetch;
    this.emit = emit;
    this.opts = analyse;
    this.cc = new ChessCom(this.store, fetch);
    this.op = new Openings(resDir);
    this.pz = new Puzzles(path.join(resDir, 'puzzles.db'), this.store);
    this.planner = new Planner(this.store);
    const exe = path.join(resDir, 'engine', 'stockfish.exe');
    this.bg = new Engine(exe, { hash: 64, background: true });
    this.fg = new Engine(exe, { hash: 32, background: false });
    this.sync = { state: 'idle', last: this.store.get('lastSync'), error: null };
    this.gen = 0;
    this.analysing = false;
    this.engineError = false;
    this.opened();
  }
  playerFile(name) {
    const dir = path.join(this.dataDir, 'players');
    fs.mkdirSync(dir, { recursive: true });
    return path.join(dir, `player-${name.toLowerCase().replace(/[^a-z0-9_-]/g, '_')}.db`);
  }
  /** Version 1.0 kept everything in one file; move it to the player it belongs to. */
  adoptOldFile() {
    const old = path.join(this.dataDir, 'coach.db');
    if (this.app.get('player') || !fs.existsSync(old)) return;
    try {
      const s = new Store(old),
        name = s.get('username'),
        theme = s.get('theme');
      s.close();
      fs.rmSync(old + '.bak', { force: true });
      if (theme) this.app.set('theme', theme);
      if (!name) return ['', '-wal', '-shm'].forEach((x) => fs.rmSync(old + x, { force: true })); // never set up
      const to = this.playerFile(name);
      if (!fs.existsSync(to)) fs.renameSync(old, to);
      this.app.set('player', name);
    } catch (e) {
      console.error('old data', e.message);
    }
  }
  /** Housekeeping whenever a player's data is opened. */
  opened() {
    const s = this.store;
    if (!s.get('username')) return;
    s.run('UPDATE games SET status=0 WHERE status=2'); // give failed games another chance
    if (s.get('explained') === EXPLAIN_VERSION) return;
    s.tx(() => {
      for (const m of s.all('SELECT id, ply, data FROM mistakes')) {
        const d = JSON.parse(m.data),
          { tags, ...x } = reexplain(d, m.ply);
        s.run(
          'UPDATE mistakes SET tags=?, data=? WHERE id=?',
          JSON.stringify(tags),
          JSON.stringify({ ...d, ...x }),
          m.id,
        );
      }
      s.set('explained', EXPLAIN_VERSION);
    });
  }
  start() {
    if (this.store.get('username')) {
      this.check();
      this.analyseLoop();
    }
    this.timer = setInterval(() => this.store.get('username') && this.check(), 4 * 60e3);
  }
  stop() {
    this.gen++;
    this.closed = true;
    clearInterval(this.timer);
    clearTimeout(this.retry);
    this.bg.stop();
    this.fg.stop();
    this.store.close();
  }
  changed() {
    if (!this.closed) this.emit('changed');
  }

  // ---- setup ----
  async setup({ username, minutes }) {
    const name = String(username || '')
      .trim()
      .replace(/^@/, '');
    if (!/^[A-Za-z0-9_-]{2,30}$/.test(name))
      throw new ApiError('invalid', 'A chess.com username only has letters, numbers, - and _. Please check it.');
    const p = await this.cc.player(name);
    if (this.store.get('username')?.toLowerCase() !== p.username.toLowerCase()) {
      this.gen++; // anything still running belongs to the previous player
      this.bg.stop();
      this.store.open(this.playerFile(p.username));
      this.app.set('player', p.username);
      this.sync = { state: 'idle', last: this.store.get('lastSync'), error: null };
    }
    this.store.set('minutes', clampMin(minutes));
    this.setPlayer(p);
    this.opened();
    this.planner.refresh();
    this.check();
    this.analyseLoop();
    return this.home();
  }
  setPlayer(p) {
    this.store.set('username', p.username);
    this.store.set('shown', p.shown);
    this.store.set('ratings', p.ratings);
    const row = this.store.one(
      'SELECT time_class t FROM (SELECT time_class FROM games ORDER BY end_time DESC LIMIT 50) GROUP BY t ORDER BY COUNT(*) DESC LIMIT 1',
    );
    const cls =
      row && p.ratings[row.t] ? row.t : ['rapid', 'blitz', 'daily', 'bullet'].find((k) => p.ratings[k]) || null;
    this.store.set('mainClass', cls);
    this.store.set('rating', cls ? p.ratings[cls] : 800);
    this.store.set('unrated', !cls);
  }
  settings(s) {
    if (s.minutes !== undefined) {
      this.store.set('minutes', clampMin(s.minutes));
      this.planner.refresh();
    }
    if (s.theme) this.app.set('theme', s.theme);
    if (s.opening) {
      this.store.set('chosen', { ...this.store.get('chosen', {}), ...s.opening });
    }
    this.changed();
    return this.home();
  }

  // ---- chess.com ----
  check() {
    if (this.checking) return this.checking;
    clearTimeout(this.retry);
    const gen = this.gen;
    this.checking = (async () => {
      this.sync = { ...this.sync, state: 'loading', error: null, count: 0 };
      this.changed();
      try {
        const u = this.store.get('username'),
          firstTime = !this.store.get('firstLoadDone');
        const today = this.planner.startOf(dayKey()),
          earlier = () => this.store.one('SELECT COUNT(*) n FROM games WHERE end_time<?', today).n,
          had = earlier();
        const added = await this.cc.sync(u, {
          alive: () => gen === this.gen && !this.closed,
          onProgress: (n) => {
            this.sync.count = n;
            this.changed();
          },
        });
        if (gen !== this.gen || this.closed) return;
        for (const g of this.store.all('SELECT id, start_fen, moves FROM games WHERE opening IS NULL')) {
          const o = this.op.identify(g.start_fen, g.moves);
          this.store.run('UPDATE games SET opening=?, eco=? WHERE id=?', o.name, o.eco, g.id);
        }
        if (added) this.planner.recount();
        // Today's plan looks at earlier results, so build it again if some of those only arrived now.
        if (firstTime || earlier() > had) this.planner.refresh();
        if (firstTime || added || !this.store.get('ratings')) {
          const p = await this.cc.player(u);
          if (gen !== this.gen || this.closed) return;
          this.setPlayer(p);
        }
        this.store.set('lastSync', Date.now());
        this.store.backup(); // does nothing if the last copy is less than a day old
        this.sync = { state: 'idle', last: Date.now(), error: null, added };
      } catch (e) {
        if (gen === this.gen && !this.closed)
          this.sync = {
            ...this.sync,
            state: 'idle',
            error: {
              code: e.code || 'server',
              message:
                e.code === 'notfound'
                  ? `chess.com can't find "${this.store.get('shown')}" any more. If you changed your username, update it in Settings.`
                  : e instanceof ApiError
                    ? e.message
                    : 'Something went wrong while loading games. It will try again soon.',
            },
          };
        if (!(e instanceof ApiError)) console.error(e);
      } finally {
        this.checking = null;
        if (this.sync.error?.code === 'rate' && !this.closed) this.retry = setTimeout(() => this.check(), 65e3);
        if (gen !== this.gen && !this.closed) this.check();
        else if (!this.closed) {
          this.changed();
          this.analyseLoop();
        }
      }
    })();
    return this.checking;
  }

  // ---- background analysis, newest first ----
  async analyseLoop() {
    if (this.analysing || this.closed) return;
    this.analysing = true;
    let fails = 0;
    try {
      while (!this.closed) {
        const g = this.store.one('SELECT * FROM games WHERE status=0 ORDER BY end_time DESC LIMIT 1');
        if (!g) break;
        const gen = this.gen;
        let r;
        try {
          r = await analyseGame(this.bg, g, { ...this.opts, shouldStop: () => this.closed || gen !== this.gen });
          fails = 0;
          this.engineError = false;
        } catch (e) {
          if (this.closed || gen !== this.gen) continue;
          console.error('analysis', e.message);
          if (e.code === 'start') {
            this.engineError = true; // tried again at the next check
            this.changed();
            break;
          }
          if (e.code === 'slow') continue; // the PC is busy, which is not the game's fault
          if (++fails >= 2) {
            this.store.run('UPDATE games SET status=2 WHERE id=?', g.id);
            fails = 0;
          }
          await new Promise((s) => setTimeout(s, 1500));
          continue;
        }
        if (!r || this.closed || gen !== this.gen) continue;
        this.store.tx(() => {
          for (const m of r.mistakes)
            this.store.run(
              'INSERT OR REPLACE INTO mistakes(id,game,ply,loss,tags,data) VALUES(?,?,?,?,?,?)',
              g.id + ':' + m.ply,
              g.id,
              m.ply,
              m.loss,
              JSON.stringify(m.tags),
              JSON.stringify(m.data),
            );
          for (const o of r.oerr)
            this.store.run(
              'INSERT OR REPLACE INTO oerr VALUES(?,?,?,?,?,?)',
              g.id,
              o.ply,
              o.epd,
              o.san,
              o.best,
              o.loss,
            );
          this.store.run('UPDATE games SET status=1, stats=? WHERE id=?', JSON.stringify(r.stats), g.id);
        });
        this.changed();
      }
    } finally {
      this.analysing = false;
    }
  }

  // ---- screens ----
  home() {
    const s = this.store;
    if (!s.get('username')) return { setup: true, theme: this.app.get('theme', 'dark') };
    const c = s.one('SELECT COUNT(*) n, SUM(status=1) a, SUM(status=0) p FROM games');
    return {
      theme: this.app.get('theme', 'dark'),
      username: s.get('shown'),
      minutes: s.get('minutes', 30),
      rating: s.get('unrated') ? null : s.get('rating'),
      ratingClass: s.get('mainClass'),
      sync: this.sync,
      firstLoadDone: !!s.get('firstLoadDone'),
      games: { total: c.n, analysed: c.a || 0, pending: c.p || 0 },
      plan: this.planner.today(),
      streak: this.planner.streak(),
      toReview: s.one('SELECT COUNT(*) n FROM mistakes WHERE seen=0').n,
      puzzleLevel: this.pz.level(),
      engineError: this.engineError,
      recovered: s.recovered,
      didToday: this.didToday(),
    };
  }
  didToday() {
    const day = dayKey(),
      s = this.store,
      a = s.one("SELECT COUNT(*) n, SUM(ok) ok FROM attempts WHERE day=? AND kind IN ('puzzle','mine')", day);
    return {
      reviewed: s.one('SELECT COUNT(*) n FROM mistakes WHERE seen_day=?', day).n,
      puzzles: a.n,
      solved: a.ok || 0,
      lines: s.one("SELECT COUNT(DISTINCT ref) n FROM attempts WHERE day=? AND kind='drill'", day).n,
      games: this.planner.gamesOn(day),
    };
  }
  games() {
    return this.store.all(
      'SELECT g.id, g.url, g.end_time, g.color, g.result, g.reason, g.my_rating, g.opp, g.opp_rating, g.time_class, g.opening, g.status, (SELECT COUNT(*) FROM mistakes m WHERE m.game=g.id) mistakes, (SELECT COUNT(*) FROM mistakes m WHERE m.game=g.id AND seen=1) seen FROM games g ORDER BY g.end_time DESC LIMIT 300',
    );
  }
  mistakeRow(m) {
    return {
      id: m.id,
      loss: m.loss,
      ...JSON.parse(m.data),
      tags: JSON.parse(m.tags),
      seen: m.seen,
      solved: m.solved,
      game: {
        id: m.game,
        url: m.url,
        opp: m.opp,
        end_time: m.end_time,
        color: m.color,
        result: m.result,
        opening: m.opening,
      },
    };
  }
  mistakes({ game, limit = 1, skip = [] } = {}) {
    const base =
      'SELECT m.*, g.url, g.opp, g.end_time, g.color, g.result, g.opening FROM mistakes m JOIN games g ON g.id=m.game ';
    const rows = game
      ? this.store.all(base + 'WHERE m.game=? ORDER BY m.ply', game)
      : this.store
          .all(base + 'WHERE m.seen=0 ORDER BY g.end_time DESC, m.loss DESC')
          .filter((r) => !skip.includes(r.id))
          .slice(0, limit);
    return rows.map((r) => this.mistakeRow(r));
  }
  /** Judges a try. Only works on positions stored from the user's own finished games. */
  async tryMove({ id, uci }) {
    const m = this.store.one('SELECT data FROM mistakes WHERE id=?', id);
    if (!m) throw new Error('unknown position');
    const d = JSON.parse(m.data),
      c = new Chess(d.fen);
    let mv;
    try {
      mv = c.move(toMove(uci));
    } catch {
      return { ok: false, legal: false };
    }
    if (uci === d.best || d.okMoves.includes(uci)) return { ok: true, best: uci === d.best, san: mv.san };
    if (uci === d.played) return { ok: false, same: true, san: mv.san };
    let ev = terminal(c.fen());
    try {
      ev ||= (await this.fg.analyse(c.fen(), { nodes: 300000 }))[0];
    } catch {
      throw new ApiError('engine', 'Stockfish could not check this move. Try it once more, or press "Show me".');
    }
    const w = 100 - winPct(ev);
    const mateNeeded = d.evalBefore.mate > 0 && d.evalBefore.mate <= 2;
    return { ok: d.winBefore - w <= 4 && (!mateNeeded || ev.mate <= 0), san: mv.san, better: w > d.winAfter + 4 };
  }
  reviewed({ id, solved }) {
    const m = this.store.one('SELECT * FROM mistakes WHERE id=?', id);
    if (!m) return;
    const today = dayKey();
    if (!m.seen) {
      this.store.run('UPDATE mistakes SET seen=1, solved=?, seen_day=? WHERE id=?', solved ? 1 : 0, today, id);
      this.planner.progress('review', 1);
      if (JSON.parse(m.data).only)
        this.store.run(
          'INSERT OR REPLACE INTO srs VALUES(?,?,?,?)',
          'mine',
          id,
          solved ? 2 : 0,
          addDays(today, solved ? 7 : 1),
        );
    }
    this.changed();
  }
  nextPuzzle({ skip = [] } = {}) {
    return this.pz.next(dayKey(), skip);
  }
  async puzzleAnswer({ kind, id, ok }) {
    const r = this.pz.answer(kind, id, ok, dayKey());
    this.changed();
    return r;
  }
  openings() {
    const chosen = this.store.get('chosen', {}),
      recs = recommend(this.store, this.op, this.store.get('rating', 800), chosen),
      srs = new Map(this.store.all("SELECT ref, box, due FROM srs WHERE kind='drill'").map((r) => [r.ref, r]));
    return {
      recs: recs.map((r) => ({
        ...r,
        lines: r.lines.map((l) => ({ ...l, box: srs.get(l.id)?.box ?? null, due: srs.get(l.id)?.due })),
      })),
      mine: myOpenings(this.store),
    };
  }
  nextDrill({ skip = [], rep, id } = {}) {
    if (id) {
      const known = this.store.one("SELECT 1 x FROM srs WHERE kind='drill' AND ref=?", id);
      return { ...this.op.line(id), mode: known ? 'extra' : 'learn' };
    }
    let recs = recommend(this.store, this.op, this.store.get('rating', 800), this.store.get('chosen', {}));
    if (rep) recs = recs.filter((r) => r.id === rep);
    return nextDrill(this.store, this.op, recs, dayKey(), skip);
  }
  drillAnswer({ id, ok }) {
    if (!this.op.line(id)) return;
    this.store.srsAnswer('drill', id, ok, dayKey());
    this.store.run(
      'INSERT INTO attempts(kind,ref,ok,day,ts,themes) VALUES(?,?,?,?,?,?)',
      'drill',
      id,
      ok ? 1 : 0,
      dayKey(),
      Date.now(),
      '',
    );
  }
  tick({ type, seconds }) {
    if (['opening', 'puzzles'].includes(type)) this.planner.progress(type, Math.min(30, seconds) / 60);
    return this.planner.today();
  }
  skipTask({ type }) {
    this.planner.skip(type);
    this.changed();
    return this.home();
  }
  /** Returns the first lesson link that answers. `check` avoids opening dead links. */
  async lessonUrl({ rep, index }) {
    const ls = this.op.lessonsFor(rep);
    const order = [ls[index], ...ls.filter((_, i) => i !== index)].filter(Boolean);
    let offline = true;
    for (const l of order) {
      try {
        const r = await this.fetch(l.check, { signal: AbortSignal.timeout(8000) });
        offline = false;
        if (r.ok) return { url: l.url, replaced: l !== ls[index], title: l.title };
      } catch {}
    }
    return {
      error: offline
        ? "You're offline, so the lesson can't open right now."
        : 'Sorry, these lesson links are not working at the moment.',
    };
  }
  progress() {
    const s = this.store,
      today = dayKey(),
      cls = s.get('mainClass'),
      weekOf = (k) => {
        const [y, m, d] = k.split('-').map(Number);
        const wd = (new Date(y, m - 1, d).getDay() + 6) % 7;
        return addDays(k, -wd);
      };
    const rating = s
      .all('SELECT end_time t, my_rating r FROM games WHERE time_class=? AND rated=1 ORDER BY end_time', cls || '')
      .map((x) => ({ t: x.t * 1000, r: x.r }));
    const weeks = Array.from({ length: 6 }, (_, i) => addDays(weekOf(today), -7 * (5 - i))),
      wk = weeks.map((w) => ({ week: w, tries: 0, ok: 0, games: 0, wins: 0 }));
    for (const a of s.all("SELECT day, ok FROM attempts WHERE kind IN ('puzzle','mine') AND day>=?", weeks[0])) {
      const w = wk.find((x) => x.week === weekOf(a.day));
      if (w) {
        w.tries++;
        w.ok += a.ok;
      }
    }
    for (const g of s.all('SELECT end_time, result FROM games')) {
      const w = wk.find((x) => x.week === weekOf(dayKey(g.end_time * 1000)));
      if (w) {
        w.games++;
        if (g.result === 'win') w.wins++;
      }
    }
    const GROUPS = [
      ['Hanging pieces', ['hanging']],
      ['Other lost material', ['material']],
      ['Missed free captures', ['missed_capture', 'missed_material']],
      ['Forks', ['missed_fork', 'allowed_fork']],
      ['Pins and skewers', ['missed_pin', 'allowed_pin']],
      ['Checkmates', ['missed_mate', 'allowed_mate']],
      ['Opening mistakes', ['opening']],
      ['Endgame mistakes', ['endgame']],
      ['Time trouble', ['time']],
    ];
    const recentIds = new Set(
        s.all('SELECT id FROM games WHERE status=1 ORDER BY end_time DESC LIMIT 20').map((r) => r.id),
      ),
      older = new Set(
        s.all('SELECT id FROM games WHERE status=1 ORDER BY end_time DESC LIMIT 20 OFFSET 20').map((r) => r.id),
      );
    const full = s.all('SELECT game, tags FROM mistakes');
    const cnt = (set, keys) =>
      full.filter((m) => set.has(m.game) && JSON.parse(m.tags).some((t) => keys.includes(t))).length;
    const patterns = GROUPS.map(([label, keys]) => ({
      label,
      recent: cnt(recentIds, keys),
      older: older.size === 20 ? cnt(older, keys) : null,
    }));
    const days = Array.from({ length: 28 }, (_, i) => {
      const d = addDays(today, i - 27);
      return { day: d, state: this.planner.state(d) };
    });
    return {
      rating,
      cls,
      weeks: wk,
      patterns,
      recentGames: recentIds.size,
      streak: this.planner.streak(),
      puzzleLevel: this.pz.level(),
      days,
      repeats: s.one("SELECT COUNT(*) n FROM srs WHERE kind IN ('puzzle','mine')").n,
    };
  }
}
const clampMin = (m) => Math.max(5, Math.min(240, Math.round(+m) || 30));
