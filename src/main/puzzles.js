import { DatabaseSync } from 'node:sqlite';
// Which Lichess themes train which weakness
export const WEAK = {
  hanging: ['hangingPiece', 'capturingDefender', 'defensiveMove'],
  missed_capture: ['hangingPiece'],
  material: ['hangingPiece', 'defensiveMove'],
  missed_material: ['deflection', 'attraction', 'discoveredAttack', 'removingTheDefender'],
  missed_fork: ['fork'],
  allowed_fork: ['fork', 'defensiveMove'],
  missed_pin: ['pin', 'skewer'],
  allowed_pin: ['pin', 'skewer'],
  missed_mate: ['mateIn1', 'mateIn2', 'mateIn3', 'backRankMate'],
  allowed_mate: ['backRankMate', 'mateIn2', 'mateIn1'],
  opening: ['opening'],
  endgame: ['pawnEndgame', 'rookEndgame', 'endgame'],
  promotion: ['promotion', 'advancedPawn'],
  stalemate: ['queenEndgame', 'endgame'],
};
export function weaknesses(store) {
  const w = {};
  for (const m of store.all(
    'SELECT m.tags, m.loss FROM mistakes m JOIN games g ON g.id=m.game ORDER BY g.end_time DESC LIMIT 90',
  ))
    for (const t of JSON.parse(m.tags)) if (WEAK[t]) w[t] = (w[t] || 0) + 1;
  return Object.entries(w).sort((a, b) => b[1] - a[1]);
}
export class Puzzles {
  constructor(file, store, rnd = Math.random) {
    this.db = new DatabaseSync(file, { readOnly: true });
    this.store = store;
    this.rnd = rnd;
    this.pick = this.db.prepare('SELECT * FROM puzzles WHERE rating BETWEEN ? AND ? AND themes LIKE ? ORDER BY id');
    this.byId = this.db.prepare('SELECT * FROM puzzles WHERE id=?');
  }
  level() {
    return this.store.get('puzzleRating') ?? Math.max(500, Math.min(2500, this.store.get('rating', 800) + 100));
  }
  full(p, extra) {
    return {
      id: p.id,
      kind: 'puzzle',
      fen: p.fen,
      moves: p.moves.split(' '),
      rating: p.rating,
      themes: p.themes.trim().split(' '),
      url: p.url,
      ...extra,
    };
  }
  next(today, skip = []) {
    const s = this.store,
      done = s.all("SELECT kind, ref FROM attempts WHERE day=? AND kind IN ('puzzle','mine')", today).length;
    const due = s
      .all("SELECT kind, ref FROM srs WHERE kind IN ('puzzle','mine') AND due<=? ORDER BY due", today)
      .filter((r) => !skip.includes(r.ref));
    if (due.length && done % 3 !== 2) {
      // mostly repeats first, with fresh ones mixed in
      const r = due[0];
      if (r.kind === 'puzzle') {
        const p = this.byId.get(r.ref);
        if (p) return this.full(p, { repeat: true });
        s.run("DELETE FROM srs WHERE kind='puzzle' AND ref=?", r.ref);
      } else {
        const m = s.one(
          'SELECT m.*, g.opp, g.end_time FROM mistakes m JOIN games g ON g.id=m.game WHERE m.id=?',
          r.ref,
        );
        if (m) {
          const d = JSON.parse(m.data);
          return {
            id: m.id,
            kind: 'mine',
            fen: d.fen,
            prev: d.prev,
            moves: [d.best],
            okMoves: d.okMoves,
            bestLine: d.bestLine,
            repeat: true,
            themes: [],
            title: `From your game against ${m.opp}`,
          };
        }
        s.run("DELETE FROM srs WHERE kind='mine' AND ref=?", r.ref);
      }
    }
    const L = this.level(),
      weak = weaknesses(s).slice(0, 5);
    let theme = '',
      reason = 'Mixed practice';
    if (weak.length && this.rnd() < 0.7) {
      let x = this.rnd() * weak.reduce((a, b) => a + b[1], 0);
      const w = weak.find((q) => (x -= q[1]) <= 0) || weak[0];
      const th = WEAK[w[0]];
      theme = th[Math.floor(this.rnd() * th.length)];
      reason = w[0];
    }
    const seen = new Set(s.all("SELECT DISTINCT ref FROM attempts WHERE kind='puzzle'").map((r) => r.ref));
    for (const [w, th] of [
      [75, theme],
      [200, theme],
      [150, ''],
      [500, ''],
      [3000, ''],
    ]) {
      const c = this.pick
        .all(L - 40 - w, L - 40 + w, th ? `% ${th} %` : '%')
        .filter((p) => !seen.has(p.id) && !skip.includes(p.id));
      if (c.length) return this.full(c[Math.floor(this.rnd() * c.length)], { reason: th ? reason : 'Mixed practice' });
    }
    return null;
  }
  answer(kind, id, ok, today) {
    const s = this.store,
      had = s.one('SELECT 1 x FROM srs WHERE kind=? AND ref=?', kind, id),
      p = kind === 'puzzle' ? this.byId.get(id) : null;
    if (kind === 'puzzle' && !p) return { level: this.level() };
    s.run(
      'INSERT INTO attempts(kind,ref,ok,day,ts,themes) VALUES(?,?,?,?,?,?)',
      kind,
      id,
      ok ? 1 : 0,
      today,
      Date.now(),
      p?.themes || '',
    );
    if (!ok || had) s.srsAnswer(kind, id, ok, today);
    if (p && !had) {
      const L = this.level(),
        n = s.one("SELECT COUNT(*) n FROM attempts WHERE kind='puzzle'").n,
        k = n < 20 ? 48 : 20;
      s.set(
        'puzzleRating',
        Math.round(Math.max(400, Math.min(2800, L + k * ((ok ? 1 : 0) - 1 / (1 + 10 ** ((p.rating - L) / 400)))))),
      );
    }
    return { level: this.level() };
  }
}
