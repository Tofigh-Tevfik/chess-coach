import { addDays, dayDiff, dayKey } from './store.js';
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
/** Pure: builds the task list. */
export function buildTasks({
  minutes,
  ease = 1,
  gameMin = 15,
  losses = 0,
  recent = 0,
  mix = {},
  playedYesterday = false,
  dayIndex = 0,
}) {
  const eff = Math.max(5, Math.round(minutes * ease)),
    notes = [];
  let review = clamp(Math.round((eff * 0.1) / 2), 1, 5),
    opening = Math.round(eff * 0.17),
    puzzles = Math.round(eff * 0.25);
  if (eff < 12) {
    opening = dayIndex % 2 ? Math.round(eff * 0.35) : 0;
    puzzles = eff - review * 2 - opening;
  }
  let rest = eff - review * 2 - opening - puzzles,
    games = eff < 12 ? 0 : Math.min(eff > 90 ? 5 : 3, Math.floor((rest + 3) / gameMin));
  if (!games && eff >= 15 && !playedYesterday && gameMin <= eff * 0.7) {
    games = 1;
    const left = eff - review * 2 - gameMin;
    opening = Math.max(0, Math.round(left * 0.35));
    if (opening < 3) opening = 0;
    puzzles = Math.max(3, left - opening);
    rest = gameMin;
  }
  if (games > 1 && recent >= 5 && losses >= 4) {
    games--;
    review = clamp(review + 1, 1, 5);
    puzzles += Math.round(gameMin / 2);
    notes.push(`You lost ${losses} of your last ${recent} games, so today has fewer games and more practice.`);
  }
  let spare = eff - review * 2 - opening - puzzles - games * gameMin;
  if (spare > 0) puzzles += spare;
  if (mix.opening >= 0.4 && opening) {
    const x = Math.min(Math.round(opening * 0.5), Math.max(0, puzzles - 4));
    if (x > 0) {
      opening += x;
      puzzles -= x;
      notes.push('Many of your recent mistakes happen in the opening, so there is more opening practice.');
    }
  }
  if (ease < 1) notes.push('Welcome back! Today is shorter to get you going again. Nothing has piled up.');
  const t = [{ type: 'review', target: review, est: review * 2 }];
  if (opening >= 2) t.push({ type: 'opening', target: opening, est: opening });
  t.push({ type: 'puzzles', target: Math.max(3, puzzles), est: Math.max(3, puzzles) });
  if (games) t.push({ type: 'games', target: games, est: games * gameMin });
  return { tasks: t.map((x) => ({ ...x, done: 0 })), notes };
}
const typical = (store) => {
  const d = store
    .all(
      "SELECT duration FROM games WHERE time_class!='daily' AND duration IS NOT NULL ORDER BY end_time DESC LIMIT 20",
    )
    .map((r) => r.duration / 60)
    .sort((a, b) => a - b);
  return d.length ? clamp(Math.ceil(d[Math.floor(d.length / 2)]), 3, 40) : 15;
};
const isDone = (t) => t.skipped || t.done >= t.target;

export class Planner {
  constructor(store) {
    this.store = store;
  }
  load(day) {
    const r = this.store.one('SELECT plan FROM days WHERE day=?', day);
    return r ? JSON.parse(r.plan) : null;
  }
  save(day, p) {
    this.store.run('INSERT OR REPLACE INTO days VALUES(?,?)', day, JSON.stringify(p));
  }
  active(p) {
    return p?.tasks.some((t) => t.done >= t.target);
  }
  today(now = Date.now()) {
    const day = dayKey(now),
      s = this.store;
    let p = this.load(day);
    if (!p) p = this.create(day);
    const g = p.tasks.find((t) => t.type === 'games');
    if (g) {
      const [y, m, d] = day.split('-').map(Number);
      g.done = s.one(
        'SELECT COUNT(*) n FROM games WHERE end_time>=? AND end_time<?',
        new Date(y, m - 1, d) / 1000,
        new Date(y, m - 1, d + 1) / 1000,
      ).n;
      this.save(day, p);
    }
    return { day, ...p, complete: p.tasks.every(isDone) };
  }
  create(day) {
    const s = this.store,
      last = s.one('SELECT day FROM days WHERE day<? ORDER BY day DESC LIMIT 1', day)?.day;
    let ease = (last && this.load(last).ease) || 1;
    if (last) {
      // Count days since something was last completed; ease off after breaks, build back up afterwards.
      const lastActive = s
        .all('SELECT day, plan FROM days WHERE day<? ORDER BY day DESC LIMIT 60', day)
        .find((r) => this.active(JSON.parse(r.plan)))?.day;
      const missed = lastActive ? dayDiff(lastActive, day) - 1 : dayDiff(last, day);
      ease = missed >= 7 ? 0.5 : missed >= 2 ? 0.6 : missed === 1 ? 0.8 : Math.min(1, ease + 0.2);
    }
    ease = Math.round(ease * 10) / 10;
    const rec = s.all('SELECT result FROM games ORDER BY end_time DESC LIMIT 5'),
      ms = s.all('SELECT m.tags FROM mistakes m JOIN games g ON g.id=m.game ORDER BY g.end_time DESC LIMIT 45');
    const yst = addDays(day, -1),
      pg = s
        .all('SELECT end_time FROM games ORDER BY end_time DESC LIMIT 20')
        .some((g) => dayKey(g.end_time * 1000) === yst);
    const p = buildTasks({
      minutes: s.get('minutes', 30),
      ease,
      gameMin: typical(s),
      recent: rec.length,
      losses: rec.filter((r) => r.result === 'loss').length,
      playedYesterday: pg,
      dayIndex: dayDiff('2026-01-01', day),
      mix: { opening: ms.length >= 9 ? ms.filter((m) => m.tags.includes('"opening"')).length / ms.length : 0 },
    });
    p.ease = ease;
    this.save(day, p);
    return p;
  }
  /** Only replaces today's plan if nothing has been done yet. */
  refresh(now = Date.now()) {
    const day = dayKey(now),
      p = this.load(day);
    if (p && !p.tasks.some((t) => t.type !== 'games' && t.done > 0)) {
      this.save(day, this.create(day));
    }
  }
  progress(type, amount, now = Date.now()) {
    const p = this.today(now),
      t = p.tasks.find((t) => t.type === type);
    if (t && amount > 0) {
      t.done = Math.round((t.done + amount) * 100) / 100;
      this.save(p.day, { tasks: p.tasks, notes: p.notes, ease: p.ease });
    }
  }
  skip(type, now = Date.now()) {
    const p = this.today(now),
      t = p.tasks.find((t) => t.type === type);
    if (t) {
      t.skipped = true;
      this.save(p.day, { tasks: p.tasks, notes: p.notes, ease: p.ease });
    }
  }
  streak(now = Date.now()) {
    let d = dayKey(now),
      n = 0;
    if (this.active(this.load(d))) n++;
    for (d = addDays(d, -1); this.active(this.load(d)); d = addDays(d, -1)) n++;
    return n;
  }
}
