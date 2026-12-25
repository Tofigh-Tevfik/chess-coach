import { DatabaseSync } from 'node:sqlite';

export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
export const addDays = (key, n) => {
  const [y, m, d] = key.split('-').map(Number);
  return dayKey(new Date(y, m - 1, d + n, 12));
};
export const dayDiff = (a, b) => {
  const p = (k) => {
    const [y, m, d] = k.split('-').map(Number);
    return Date.UTC(y, m - 1, d);
  };
  return Math.round((p(b) - p(a)) / 864e5);
};

export class Store {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.cache = new Map();
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;
      CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT);
      CREATE TABLE IF NOT EXISTS http(url TEXT PRIMARY KEY, etag TEXT, body TEXT, ts INT);
      CREATE TABLE IF NOT EXISTS games(id TEXT PRIMARY KEY, url TEXT, end_time INT, color TEXT, result TEXT, reason TEXT, my_rating INT, opp TEXT, opp_rating INT,
        time_class TEXT, tc TEXT, rated INT, start_fen TEXT, moves TEXT, clocks TEXT, eco TEXT, opening TEXT, duration INT, status INT DEFAULT 0, stats TEXT);
      CREATE INDEX IF NOT EXISTS g_end ON games(end_time);
      CREATE TABLE IF NOT EXISTS mistakes(id TEXT PRIMARY KEY, game TEXT, ply INT, loss REAL, tags TEXT, data TEXT, seen INT DEFAULT 0, solved INT, seen_day TEXT);
      CREATE INDEX IF NOT EXISTS m_game ON mistakes(game);
      CREATE TABLE IF NOT EXISTS oerr(game TEXT, ply INT, epd TEXT, san TEXT, best TEXT, loss REAL, PRIMARY KEY(game, ply));
      CREATE TABLE IF NOT EXISTS attempts(n INTEGER PRIMARY KEY, kind TEXT, ref TEXT, ok INT, day TEXT, ts INT, themes TEXT);
      CREATE INDEX IF NOT EXISTS a_ref ON attempts(kind, ref);
      CREATE TABLE IF NOT EXISTS srs(kind TEXT, ref TEXT, box INT, due TEXT, PRIMARY KEY(kind, ref));
      CREATE TABLE IF NOT EXISTS days(day TEXT PRIMARY KEY, plan TEXT);`);
  }
  q(sql) {
    let s = this.cache.get(sql);
    if (!s) this.cache.set(sql, (s = this.db.prepare(sql)));
    return s;
  }
  all(sql, ...a) {
    return this.q(sql).all(...a);
  }
  one(sql, ...a) {
    return this.q(sql).get(...a);
  }
  run(sql, ...a) {
    return this.q(sql).run(...a);
  }
  get(k, d = null) {
    const r = this.one('SELECT v FROM kv WHERE k=?', k);
    return r ? JSON.parse(r.v) : d;
  }
  set(k, v) {
    this.run('INSERT OR REPLACE INTO kv VALUES(?,?)', k, JSON.stringify(v));
  }
  tx(fn) {
    this.db.exec('BEGIN');
    try {
      const r = fn();
      this.db.exec('COMMIT');
      return r;
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }
  clearPlayer() {
    for (const t of ['http', 'games', 'mistakes', 'oerr', 'attempts', 'srs', 'days', 'kv'])
      this.db.exec('DELETE FROM ' + t);
  }
  close() {
    this.cache.clear();
    this.db.close();
  }

  // Spaced repetition: a correct answer moves the item to a longer gap, a miss brings it back tomorrow.
  static GAPS = [1, 3, 7, 16, 35, 70];
  srsAnswer(kind, ref, ok, today, startBox = 0) {
    const r = this.one('SELECT * FROM srs WHERE kind=? AND ref=?', kind, ref);
    const box = !ok ? 0 : r ? r.box + 1 : startBox;
    if (kind !== 'drill' && box >= 5) return this.run('DELETE FROM srs WHERE kind=? AND ref=?', kind, ref);
    this.run(
      'INSERT OR REPLACE INTO srs VALUES(?,?,?,?)',
      kind,
      ref,
      box,
      addDays(today, Store.GAPS[Math.min(box, 5)]),
    );
  }
}
