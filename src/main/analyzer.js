import { Chess } from 'chess.js';
import { winPct } from './engine.js';
import { explain, phaseOf } from './facts.js';
export const epd = (f) => f.split(' ').slice(0, 4).join(' ');

export function lowClock(game, ply) {
  if (game.time_class === 'daily') return null; // daily clocks count hours per move
  const ck = JSON.parse(game.clocks || '[]');
  if (!ck.length) return null;
  const [base, inc = 0] = game.tc.split('+').map(Number);
  if (!base) return null;
  const left = ply >= 2 ? ck[ply - 2] : base,
    used = Math.max(0, Math.round(left + inc - ck[ply]));
  return { left: Math.round(left), used, low: left <= Math.max(base * 0.1, Math.min(30, base * 0.15)) };
}
export const terminal = (fen) => {
  const c = new Chess(fen);
  return c.isCheckmate()
    ? { mate: 0, pv: [] }
    : c.isStalemate() || c.isInsufficientMaterial()
      ? { cp: 0, pv: [] }
      : null;
};

/** Fast pass over every position, then a deeper check of the biggest candidates. Keeps the 3 worst confirmed mistakes. */
export async function analyseGame(engine, game, { quick = 70000, deep = 450000, shouldStop } = {}) {
  const c = new Chess(game.start_fen),
    pos = [{ fen: c.fen() }];
  for (const san of game.moves.split(' ')) {
    const m = c.move(san);
    pos.at(-1).uci = m.from + m.to + (m.promotion || '');
    pos.at(-1).san = m.san;
    pos.push({ fen: c.fen() });
  }
  // Repetition and the 50-move rule depend on the whole game, which a single position cannot show.
  const drawn = c.isThreefoldRepetition() ? 'repetition' : c.isDrawByFiftyMoves() ? 'fifty' : null;
  if (drawn && game.result === 'draw') pos.at(-1).drawn = drawn;
  const over = (p) => terminal(p.fen) || (p.drawn ? { cp: 0, pv: [] } : null);
  for (const p of pos) {
    if (shouldStop?.()) return null;
    p.ev = over(p) || (await engine.analyse(p.fen, { nodes: quick }))[0];
  }
  const cand = [],
    oerr = [];
  let sum = 0,
    n = 0;
  for (let i = 0; i < pos.length - 1; i++) {
    const p = pos[i];
    if (p.fen.split(' ')[1] !== game.color) continue;
    if (new Chess(p.fen).moves().length < 2) continue;
    const loss = Math.max(0, winPct(p.ev) - (100 - winPct(pos[i + 1].ev)));
    sum += loss;
    n++;
    const missedMate = p.ev.mate > 0 && p.ev.mate <= 2 && !(pos[i + 1].ev.mate <= 0);
    if (loss >= 6 && i < 20 && p.ev.pv[0] !== p.uci) {
      const b = new Chess(p.fen).move({
        from: p.ev.pv[0].slice(0, 2),
        to: p.ev.pv[0].slice(2, 4),
        promotion: p.ev.pv[0][4],
      }).san;
      oerr.push({ ply: i, epd: epd(p.fen), san: p.san, best: b, loss });
    }
    if (loss >= 7 || missedMate) cand.push({ i, score: Math.max(loss, missedMate ? 12 : 0) });
  }
  cand.sort((a, b) => b.score - a.score);
  const out = [];
  for (const { i } of cand.slice(0, 5)) {
    if (shouldStop?.()) return null;
    const p = pos[i],
      q = pos[i + 1];
    const before = await engine.analyse(p.fen, { nodes: deep, multipv: 3 });
    const t = over(q),
      after = t ? [t] : await engine.analyse(q.fen, { nodes: deep });
    const wb = winPct(before[0]),
      wa = 100 - winPct(after[0]);
    const missedMate = before[0].mate > 0 && before[0].mate <= 2 && !(after[0].mate <= 0);
    const loss = Math.max(wb - wa, missedMate ? 12 : 0);
    if (loss < 7 || before[0].pv[0] === p.uci) continue;
    const clock = lowClock(game, i);
    const x = explain({
      fen: p.fen,
      ply: i,
      playedUci: p.uci,
      before,
      after,
      winBefore: wb,
      winAfter: wa,
      clock,
      drawn: q.drawn,
    });
    const second = before[1] ? winPct(before[1]) : 0;
    const okMoves = before
      .filter((l) => wb - winPct(l) <= 4 && !(before[0].mate > 0 && !(l.mate > 0)))
      .map((l) => l.pv[0]);
    out.push({
      ply: i,
      loss,
      tags: x.tags,
      data: {
        fen: p.fen,
        prev: i ? pos[i - 1].uci : null,
        played: p.uci,
        playedSan: p.san,
        best: before[0].pv[0],
        bestSan: x.bestLine[0].san,
        okMoves: okMoves.filter((m) => m !== p.uci),
        winBefore: wb,
        winAfter: wa,
        evalBefore: { cp: before[0].cp, mate: before[0].mate },
        evalAfter: { cp: after[0].cp, mate: after[0].mate },
        only: wb - second >= 12 && okMoves.length === 1,
        clock,
        drawn: q.drawn,
        moveNo: Math.floor(i / 2) + 1,
        ...x,
        tags: undefined,
      },
    });
  }
  out.sort((a, b) => b.loss - a.loss);
  return {
    mistakes: out.slice(0, 3),
    oerr,
    stats: { avgLoss: n ? sum / n : 0, moves: n, endPhase: phaseOf(pos.at(-1).fen, pos.length) },
  };
}
