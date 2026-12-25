// chess.com's official public API. Only the monthly archives are read: they contain finished games only.
// The endpoint for games in progress (/games) is deliberately never used.
import { Chess } from 'chess.js';
const BASE = 'https://api.chess.com/pub/player/';
export const USER_AGENT = 'ChessCoachDesktop/1.1 (personal training app; one request at a time)';
export class ApiError extends Error {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}
const BUSY = 'chess.com is busy right now. Please wait a minute, then try again.';
const DRAWS = new Set(['agreed', 'repetition', 'stalemate', 'insufficient', '50move', 'timevsinsufficient']);

export class ChessCom {
  constructor(store, fetchFn, gap = 400) {
    this.store = store;
    this.fetch = fetchFn;
    this.gap = gap;
    this.q = Promise.resolve();
    this.active = 0;
    this.maxActive = 0;
    this.pauseUntil = 0;
  }
  /** Serial queue: one request at a time. Returns null when the server says nothing changed and notModifiedNull is set. */
  get(url, { notModifiedNull = false } = {}) {
    const job = this.q.then(async () => {
      if (Date.now() < this.pauseUntil) throw new ApiError('rate', BUSY);
      const c = this.store.one('SELECT * FROM http WHERE url=?', url);
      const headers = { 'User-Agent': USER_AGENT, Accept: 'application/json' };
      if (c?.etag) headers['If-None-Match'] = c.etag;
      let r, body;
      this.maxActive = Math.max(this.maxActive, ++this.active);
      try {
        r = await this.fetch(url, { headers, cache: 'no-store', signal: AbortSignal.timeout(25000) });
        if (r.status === 200) body = await r.text();
      } catch {
        throw new ApiError('offline', "Can't reach chess.com. Check your internet connection.");
      } finally {
        this.active--;
        await new Promise((s) => setTimeout(s, this.gap));
      }
      if (r.status === 304 && c) return notModifiedNull ? null : JSON.parse(c.body);
      if (r.status === 404 || r.status === 410)
        throw new ApiError('notfound', 'chess.com has no player with that username. Check the spelling.');
      if (r.status === 429) {
        this.pauseUntil = Date.now() + 60000;
        throw new ApiError('rate', BUSY);
      }
      if (r.status !== 200)
        throw new ApiError(
          'server',
          `chess.com is having trouble right now (code ${r.status}). Your saved games still work.`,
        );
      let j;
      try {
        j = JSON.parse(body);
      } catch {
        throw new ApiError('server', 'chess.com sent an unreadable answer. Please try again later.');
      }
      j.__etag = r.headers.get('etag');
      if (!notModifiedNull)
        this.store.run('INSERT OR REPLACE INTO http VALUES(?,?,?,?)', url, j.__etag, body, Date.now());
      return j;
    });
    this.q = job.catch(() => {});
    return job;
  }
  /** One month of finished games. A month that chess.com lists but cannot find is skipped, not treated as a wrong name. */
  async month(url) {
    try {
      return await this.get(url, { notModifiedNull: true });
    } catch (e) {
      if (e.code === 'notfound') return null;
      throw e;
    }
  }
  async player(name) {
    const u = BASE + encodeURIComponent(name.trim().toLowerCase());
    const p = await this.get(u),
      s = await this.get(u + '/stats');
    const ratings = {};
    for (const k of ['rapid', 'blitz', 'bullet', 'daily'])
      if (s['chess_' + k]?.last) ratings[k] = s['chess_' + k].last.rating;
    return { username: p.username, shown: p.url?.split('/').pop() || p.username, ratings };
  }
  /** Fetches new finished games. First time: the last `want` games. Returns how many were added. */
  async sync(username, { want = 50, onProgress, alive = () => true } = {}) {
    const base = BASE + encodeURIComponent(username.toLowerCase());
    const { archives = [] } = await this.get(base + '/games/archives');
    if (!alive()) return 0;
    const newest = this.store.one('SELECT MAX(end_time) t FROM games')?.t,
      first = !this.store.get('firstLoadDone');
    let added = 0;
    if (first) {
      const picked = [];
      for (const url of [...archives].reverse()) {
        const m = await this.month(url);
        if (!alive()) return 0;
        for (const g of (m?.games || []).reverse()) {
          const row = this.toRow(g, username);
          if (row) picked.push(row);
          if (picked.length >= want) break;
        }
        onProgress?.(Math.min(want, picked.length));
        if (picked.length >= want) break;
      }
      added = this.insert(picked);
      this.store.set('cutoff', picked.length ? Math.min(...picked.map((p) => p.end_time)) : 0);
      this.store.set('loadedAt', Math.floor(Date.now() / 1000));
      this.store.set('firstLoadDone', true);
    } else {
      // Start two days before the newest known game, so late arrivals and time zones are covered.
      const seenUpTo = Math.max(newest || 0, this.store.get('loadedAt', 0)),
        from = new Date(Math.max(0, seenUpTo - 2 * 86400) * 1000),
        key = from.getUTCFullYear() * 12 + from.getUTCMonth();
      const cutoff = this.store.get('cutoff', 0);
      for (const url of archives) {
        const [y, mo] = url.split('/').slice(-2).map(Number);
        if (y * 12 + mo - 1 < key) continue;
        const m = await this.month(url);
        if (!alive()) return added;
        if (!m) continue;
        const known = new Set(this.store.all('SELECT id FROM games WHERE end_time>=?', cutoff).map((r) => r.id));
        const rows = [];
        for (const g of m.games) {
          if (g.end_time < cutoff || known.has(g.uuid || g.url)) continue; // parsing is slow, so only new games
          const row = this.toRow(g, username);
          if (row) rows.push(row);
          if (rows.length % 20 === 19) await new Promise(setImmediate); // keep the window responsive
        }
        if (!alive()) return added;
        added += this.insert(rows);
        if (m.__etag) this.store.run('INSERT OR REPLACE INTO http VALUES(?,?,?,?)', url, m.__etag, '', Date.now());
      }
    }
    return added;
  }
  insert(rows) {
    let n = 0;
    this.store.tx(() => {
      for (const r of rows)
        n += Number(
          this.store.run(
            'INSERT OR IGNORE INTO games(id,url,end_time,color,result,reason,my_rating,opp,opp_rating,time_class,tc,rated,start_fen,moves,clocks,duration) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            r.id,
            r.url,
            r.end_time,
            r.color,
            r.result,
            r.reason,
            r.my_rating,
            r.opp,
            r.opp_rating,
            r.time_class,
            r.tc,
            r.rated,
            r.start_fen,
            r.moves,
            r.clocks,
            r.duration,
          ).changes,
        );
    });
    return n;
  }
  toRow(g, username) {
    // Finished standard games only.
    if (g.rules !== 'chess' || !g.pgn || !g.end_time || !g.white?.result || !g.black?.result) return null;
    if (/\[Result "\*"\]/.test(g.pgn)) return null;
    const me = username.toLowerCase(),
      color = g.white.username.toLowerCase() === me ? 'w' : g.black.username.toLowerCase() === me ? 'b' : null;
    if (!color) return null;
    const mine = color === 'w' ? g.white : g.black,
      opp = color === 'w' ? g.black : g.white;
    const c = new Chess();
    try {
      c.loadPgn(g.pgn);
    } catch {
      return null;
    }
    const hist = c.history({ verbose: true });
    if (!hist.length) return null;
    const clocks = [...g.pgn.matchAll(/\[%clk (\d+):(\d+):([\d.]+)\]/g)].map((m) => +m[1] * 3600 + +m[2] * 60 + +m[3]);
    const h = (k) => g.pgn.match(new RegExp(`\\[${k} "([^"]*)"\\]`))?.[1];
    let duration = null;
    if (g.time_class !== 'daily') {
      const a = Date.parse(`${h('UTCDate')?.replace(/\./g, '-')}T${h('UTCTime')}Z`);
      if (a) duration = Math.max(0, Math.round(g.end_time - a / 1000));
    }
    return {
      id: g.uuid || g.url,
      url: g.url,
      end_time: g.end_time,
      color,
      result: mine.result === 'win' ? 'win' : DRAWS.has(mine.result) ? 'draw' : 'loss',
      reason: mine.result === 'win' ? opp.result : mine.result,
      my_rating: mine.rating,
      opp: opp.username,
      opp_rating: opp.rating,
      time_class: g.time_class,
      tc: g.time_control || '',
      rated: g.rated ? 1 : 0,
      start_fen: hist[0].before,
      moves: hist.map((m) => m.san).join(' '),
      clocks: JSON.stringify(clocks.length === hist.length ? clocks : []),
      duration,
    };
  }
}
