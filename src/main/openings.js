import fs from 'node:fs';
import { Chess } from 'chess.js';
import { epd } from './analyzer.js';
export class Openings {
  constructor(dir) {
    const rd = (f) => JSON.parse(fs.readFileSync(`${dir}/${f}`, 'utf8'));
    this.names = rd('openings.json');
    this.reps = rd('drills.json');
    this.lessons = rd('lessons.json');
  }
  identify(startFen, moves) {
    const c = new Chess(startFen);
    let hit = null;
    for (const m of moves.split(' ').slice(0, 24)) {
      c.move(m);
      hit = this.names[epd(c.fen())] || hit;
    }
    return hit ? { eco: hit[0], name: hit[1] } : { eco: '', name: 'Unusual opening' };
  }
  lessonsFor(id) {
    return (this.lessons[id] || []).map(([kind, ref, title, by]) => ({
      kind,
      title,
      by,
      url:
        kind === 'video'
          ? `https://www.youtube.com/watch?v=${ref}`
          : `https://en.wikibooks.org/wiki/Chess_Opening_Theory/${ref}`,
      check:
        kind === 'video'
          ? `https://www.youtube.com/oembed?format=json&url=https://www.youtube.com/watch?v=${ref}`
          : `https://en.wikibooks.org/wiki/Chess_Opening_Theory/${ref}`,
    }));
  }
  line(id) {
    for (const r of this.reps) {
      const l = r.lines.find((l) => l.id === id);
      if (l) return { ...l, rep: r.id, repName: r.name, side: r.side };
    }
    return null;
  }
}
const DEFAULTS = [
  [1000, { w: 'italian', e4: 'e5', d4: 'qgd' }],
  [1700, { w: 'london', e4: 'caro', d4: 'qgd' }],
  [9999, { w: 'queensgambit', e4: 'sicilian', d4: 'slav' }],
];
const score = (gs) =>
  gs.length
    ? Math.round(
        (100 * gs.reduce((s, g) => s + (g.result === 'win' ? 1 : g.result === 'draw' ? 0.5 : 0), 0)) / gs.length,
      )
    : null;
const slotOf = (g) => {
  const f = g.moves.split(' ')[0];
  return g.color === 'w' ? 'w' : f === 'e4' || f === 'd4' ? f : null;
};

export function recommend(store, op, rating, chosen = {}) {
  const games = store.all('SELECT color, result, moves, opening FROM games'),
    def = DEFAULTS.find((d) => rating < d[0])[1];
  return ['w', 'e4', 'd4'].map((slot) => {
    const pool = games.filter((g) => slotOf(g) === slot),
      opts = op.reps.filter((r) => (slot === 'w' ? r.side === 'w' : r.vs === slot));
    const own = opts
      .map((r) => {
        const gs = pool.filter((g) => r.family.some((f) => (g.opening || '').includes(f)));
        return { r, n: gs.length, s: score(gs) };
      })
      .filter((x) => x.n >= 5 && x.s >= 45)
      .sort((a, b) => b.n - a.n)[0];
    const auto = own?.r.id || def[slot],
      id = chosen[slot] && opts.some((o) => o.id === chosen[slot]) ? chosen[slot] : auto,
      rep = opts.find((o) => o.id === id);
    const reason =
      id !== auto
        ? 'You picked this one yourself.'
        : own
          ? `You already play it: ${own.n} of your loaded games, scoring ${own.s}%. Building on it means less to learn.`
          : `Our starting pick for ratings around ${rating}. It has ${rep.lines.length} short lines to practise.`;
    return {
      slot,
      id,
      name: rep.name,
      reason,
      lines: rep.lines,
      lessons: op.lessonsFor(id),
      options: opts.map((o) => ({ id: o.id, name: o.name })),
    };
  });
}
export function myOpenings(store) {
  const by = new Map();
  for (const g of store.all('SELECT id, color, result, opening, status FROM games WHERE opening IS NOT NULL')) {
    const k = g.color + '|' + g.opening.split(':')[0].split(',')[0];
    if (!by.has(k)) by.set(k, []);
    by.get(k).push(g);
  }
  return [...by]
    .map(([k, gs]) => {
      const errs = store.all(
        `SELECT epd, san, best, loss FROM oerr WHERE game IN (${gs.map(() => '?').join()})`,
        ...gs.map((g) => g.id),
      );
      const m = new Map();
      for (const e of errs) {
        const x = e.epd + '|' + e.san;
        const o = m.get(x) || { fen: e.epd + ' 0 1', san: e.san, best: e.best, n: 0, loss: 0 };
        o.n++;
        o.loss += e.loss;
        m.set(x, o);
      }
      const worst = [...m.values()].sort((a, b) => b.n - a.n || b.loss - a.loss)[0];
      return {
        side: k[0],
        name: k.slice(2),
        games: gs.length,
        score: score(gs),
        errors: errs.length,
        analysed: gs.filter((g) => g.status === 1).length,
        worst: worst ? { ...worst, loss: Math.round(worst.loss / worst.n) } : null,
      };
    })
    .sort((a, b) => b.games - a.games);
}
/** Next line to drill: due reviews first, then a new line, preferring ones that match the user's own games. */
export function nextDrill(store, op, recs, today, skip = []) {
  const all = recs.flatMap((r) => r.lines),
    ids = new Set(all.map((l) => l.id));
  const due = store
    .all("SELECT ref FROM srs WHERE kind='drill' AND due<=? ORDER BY due", today)
    .filter((r) => ids.has(r.ref) && !skip.includes(r.ref))[0];
  if (due) return { ...op.line(due.ref), mode: 'review' };
  const known = new Set(store.all("SELECT ref FROM srs WHERE kind='drill'").map((r) => r.ref)),
    mine = store.all('SELECT moves FROM games').map((g) => g.moves);
  const fresh = recs
    .map((r) =>
      r.lines
        .filter((l) => !known.has(l.id) && !skip.includes(l.id))
        .map((l, i) => ({
          l,
          s: i === 0 ? 1e6 : mine.filter((m) => m.startsWith(l.moves.slice(0, 5).join(' '))).length * 10 - i,
        }))
        .sort((a, b) => b.s - a.s),
    )
    .filter((x) => x.length);
  if (fresh.length) {
    const done = (r) => r.lines.filter((l) => known.has(l.id)).length;
    fresh.sort(
      (a, b) => done(recs.find((r) => r.lines.includes(a[0].l))) - done(recs.find((r) => r.lines.includes(b[0].l))),
    );
    return { ...op.line(fresh[0][0].l.id), mode: 'learn' };
  }
  const extra = store
    .all("SELECT ref FROM srs WHERE kind='drill' ORDER BY due")
    .filter((r) => ids.has(r.ref) && !skip.includes(r.ref))[0];
  return extra ? { ...op.line(extra.ref), mode: 'extra' } : skip.length ? nextDrill(store, op, recs, today, []) : null;
}
