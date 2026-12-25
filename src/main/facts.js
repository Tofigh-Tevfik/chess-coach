// Turns Stockfish lines into plain-English statements. Every sentence is produced only when code has verified it on the board.
import { Chess } from 'chess.js';
export const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const other = (c) => (c === 'w' ? 'b' : 'w');
export const toMove = (u) => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });

export function replay(fen, uci, max = 12) {
  const c = new Chess(fen),
    out = [];
  for (const u of uci.slice(0, max)) {
    let m;
    try {
      m = c.move(toMove(u));
    } catch {
      break;
    }
    out.push({
      uci: u,
      san: m.san,
      color: m.color,
      piece: m.piece,
      from: m.from,
      to: m.to,
      captured: m.captured || null,
      capSq: m.captured ? (m.isEnPassant?.() ? m.to[0] + m.from[1] : m.to) : null,
      promotion: m.promotion || null,
      before: m.before,
      fen: m.after,
      check: c.inCheck(),
      mate: c.isCheckmate(),
      stale: c.isStalemate(),
    });
  }
  return out;
}
const gainOf = (m) => (m.captured ? VAL[m.captured] : 0) + (m.promotion ? VAL[m.promotion] - 1 : 0);

/** Material change for `color` once the first run of captures in the line has settled. */
export function material(line, color) {
  let bal = 0,
    last = { net: 0, end: 0 },
    seen = false;
  const quiet = (x) => !gainOf(x) && !x.check;
  for (let i = 0; i < line.length; i++) {
    const m = line[i];
    bal += (m.color === color ? 1 : -1) * gainOf(m);
    if (gainOf(m)) seen = true;
    const n = line[i + 1];
    if (m.mate) return { net: bal, end: i + 1, won: caps(line, i + 1, color), lost: caps(line, i + 1, other(color)) };
    if (!n) {
      // The line stops here: only trust it if the last capture cannot simply be taken back.
      if (!gainOf(m) || !new Chess(m.fen).attackers(m.to, other(m.color)).length) last = { net: bal, end: i + 1 };
      break;
    }
    // Settled = both sides have made a quiet move (no capture, no check), so no recapture is being delayed.
    if (i >= 1 && quiet(m) && quiet(n)) {
      last = { net: bal, end: i + 1 };
      if (seen) break;
    }
  }
  return { ...last, won: caps(line, last.end, color), lost: caps(line, last.end, other(color)) };
}
const caps = (line, end, by) =>
  line
    .slice(0, end)
    .filter((m) => m.color === by && m.captured)
    .map((m) => m.captured);
export function listPieces(a) {
  const cnt = {};
  [...a].sort((x, y) => VAL[y] - VAL[x]).forEach((p) => (cnt[p] = (cnt[p] || 0) + 1));
  const w = Object.entries(cnt).map(
    ([p, n]) => (n === 1 ? 'a ' : ['', '', 'two ', 'three ', 'four '][n] || n + ' ') + NAME[p] + (n > 1 ? 's' : ''),
  );
  return w.length < 2 ? w.join('') : w.slice(0, -1).join(', ') + ' and ' + w.at(-1);
}

const DIR = {
  b: [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ],
  r: [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ],
};
DIR.q = [...DIR.b, ...DIR.r];
function ray(c, from, dx, dy) {
  const hit = [];
  let f = from.charCodeAt(0) - 97 + dx,
    r = +from[1] - 1 + dy;
  while (f >= 0 && f < 8 && r >= 0 && r < 8 && hit.length < 2) {
    const sq = String.fromCharCode(97 + f) + (r + 1),
      p = c.get(sq);
    if (p) hit.push({ ...p, sq });
    f += dx;
    r += dy;
  }
  return hit;
}
/** Finds a fork, pin or skewer made by line[i], and confirms that the line actually wins one of the targets. */
export function motif(line, i = 0) {
  const m = line[i];
  if (!m) return null;
  const c = new Chess(m.fen),
    me = m.color,
    foe = other(me),
    type = m.promotion || m.piece,
    later = line.slice(i + 1, i + 7).filter((x) => x.color === me && x.captured);
  const targets = [];
  for (const row of c.board())
    for (const p of row)
      if (p && p.color === foe && c.attackers(p.square, me).includes(m.to)) {
        const defended = c.attackers(p.square, foe).length > 0;
        if (p.type === 'k' || VAL[p.type] > VAL[type] || (!defended && VAL[p.type] >= 3))
          targets.push({ type: p.type, sq: p.square });
      }
  if (targets.length >= 2) {
    const won = later.find((x) => x.from === m.to && targets.some((t) => t.sq === x.to && t.type === x.captured));
    if (won && later[0] === won) return { kind: 'fork', by: type, sq: m.to, targets };
  }
  for (const [dx, dy] of DIR[type] || []) {
    const [a, b] = ray(c, m.to, dx, dy);
    if (!a || !b || a.color !== foe || b.color !== foe) continue;
    if (VAL[b.type] > VAL[a.type] && VAL[a.type] >= 3 && later[0]?.to === a.sq && later[0].captured === a.type)
      return { kind: 'pin', by: type, sq: m.to, front: a, back: b };
    if (
      VAL[a.type] > VAL[b.type] &&
      VAL[b.type] >= 3 &&
      later[0]?.to === b.sq &&
      later[0].from === m.to &&
      later[0].captured === b.type
    )
      return { kind: 'skewer', by: type, sq: m.to, front: a, back: b };
  }
  return null;
}
const T = (t) => `${NAME[t.type]} on ${t.sq}`;
export function motifText(f, your) {
  // your: whose pieces are the targets ("your" or "the")
  if (f.kind === 'fork') {
    const a = f.targets.map((t) => `${your} ${T(t)}`);
    return `the ${NAME[f.by]} attacks ${a.slice(0, -1).join(', ')} and ${a.at(-1)} at the same time (a fork)`;
  }
  if (f.kind === 'pin') return `the ${NAME[f.by]} pins ${your} ${T(f.front)} to ${your} ${T(f.back)}`;
  return `the ${NAME[f.by]} attacks ${your} ${T(f.front)}, and ${your} ${T(f.back)} stands behind it (a skewer)`;
}
export const verdict = (w) =>
  w >= 97
    ? 'completely winning'
    : w >= 80
      ? 'winning'
      : w >= 62
        ? 'better for you'
        : w > 38
          ? 'about equal'
          : w > 20
            ? 'worse for you'
            : w > 3
              ? 'losing'
              : 'completely lost';
export function phaseOf(fen, ply) {
  const n = (fen.split(' ')[0].match(/[nbrq]/gi) || []).length;
  return n <= 6 ? 'endgame' : ply < 20 && n >= 10 ? 'opening' : 'middlegame';
}
/** Cancels equal trades, so "queen and bishop for queen" reads as "a bishop". */
const net = (x) => {
  const lost = [...x.lost],
    won = [];
  for (const p of x.won) {
    const i = lost.indexOf(p);
    i >= 0 ? lost.splice(i, 1) : won.push(p);
  }
  return { lost, won };
};
const settledText = (x) => {
  const n = net(x);
  return n.lost.length ? `you lose ${listPieces(n.lost)}${n.won.length ? ` and get ${listPieces(n.won)}` : ''}` : '';
};

/**
 * a: {fen, ply, playedUci, before:[lines], after:[lines] (opponent's view), winBefore, winAfter, clock}
 * Returns {tags, why[], better[], bestLine, playedLine}
 */
export function explain(a) {
  const me = a.fen.split(' ')[1],
    foe = other(me),
    B = a.before[0],
    A = a.after?.[0];
  const bestLine = replay(a.fen, B.pv),
    playedLine = replay(a.fen, [a.playedUci, ...(A?.pv || [])]);
  const played = playedLine[0],
    best = bestLine[0],
    reply = playedLine[1];
  const tags = new Set(),
    why = [],
    better = [];
  const lost = material(playedLine, me),
    won = material(bestLine, me),
    swing = won.net - lost.net;

  // What went wrong with the move played
  const mated = A?.mate > 0,
    mateBefore = B.mate > 0 ? B.mate : 0,
    stillMating = A?.mate < 0 || played.mate;
  if (played.stale) {
    why.push(`${played.san} is stalemate: the opponent has no legal move, so the game is a draw.`);
    tags.add('stalemate');
  } else if (mated && !(B.mate < 0)) {
    why.push(
      A.mate === 1 && reply?.mate
        ? `It allows ${reply.san}, which is checkmate.`
        : `It allows a forced checkmate in ${A.mate}, starting with ${reply.san}.`,
    );
    tags.add('allowed_mate');
  } else if (reply && lost.net <= -2) {
    const mo = motif(playedLine, 1);
    if (reply.captured && VAL[reply.captured] >= 2) {
      const c = new Chess(reply.before),
        sq = reply.capSq,
        undefended = !c.attackers(sq, me).length,
        moved = sq === played.to;
      const what = `${moved ? `the ${NAME[reply.captured]} you just moved to ${sq}` : `your ${NAME[reply.captured]} on ${sq}`}`;
      why.push(
        undefended
          ? `It leaves ${what} undefended, and ${reply.san} takes it.`
          : `The opponent can play ${reply.san}, taking ${what}.`,
      );
      if (undefended || VAL[reply.piece] < VAL[reply.captured]) tags.add('hanging');
      else tags.add('material');
    } else if (mo) {
      why.push(`It allows ${reply.san}: ${motifText(mo, 'your')}.`);
      tags.add(mo.kind === 'fork' ? 'allowed_fork' : 'allowed_pin');
    } else {
      why.push(`The opponent answers ${reply.san}.`);
      tags.add('material');
    }
    const s = settledText(lost);
    if (s) why.push(`In Stockfish's line, ${s}.`);
  } else if (reply && lost.net === -1 && swing >= 1 && settledText(lost)) {
    why.push(`The opponent's best answer is ${reply.san}. In Stockfish's line, ${settledText(lost)}.`);
    tags.add('pawn');
  }
  // What the better move does
  if (mateBefore && !stillMating) {
    better.push(best.mate ? `${best.san} is checkmate.` : `${best.san} starts a forced checkmate in ${mateBefore}.`);
    tags.add('missed_mate');
  } else if (best.mate) better.push(`${best.san} is checkmate.`);
  else if (won.net >= 2 && swing >= 2) {
    const mo = motif(bestLine, 0);
    if (best.captured && VAL[best.captured] >= 2) {
      const free = !new Chess(best.before).attackers(best.capSq, foe).length;
      better.push(
        `${best.san} takes the ${NAME[best.captured]} on ${best.capSq}${free ? ', which is undefended' : ''}.`,
      );
      tags.add('missed_capture');
    } else if (mo) {
      better.push(`With ${best.san}, ${motifText(mo, 'the')}.`);
      tags.add(mo.kind === 'fork' ? 'missed_fork' : 'missed_pin');
    } else {
      better.push(`${best.san} wins material in Stockfish's line.`);
      tags.add('missed_material');
    }
    const g = net(won);
    if (g.won.length)
      better.push(`In that line you win ${listPieces(g.won)}${g.lost.length ? ` for ${listPieces(g.lost)}` : ''}.`);
  } else if (lost.net <= -2 && won.net >= -1)
    better.push(`${best.san} avoids that: in Stockfish's line you don't lose a piece.`);
  else if (mated && !(B.mate < 0)) better.push(`${best.san} prevents the forced checkmate.`);
  else if (won.net === 1 && swing >= 1 && net(won).won.length) {
    better.push(
      `After ${best.san}, Stockfish's line wins ${listPieces(net(won).won)}${net(won).lost.length ? ` for ${listPieces(net(won).lost)}` : ''}.`,
    );
    tags.add('pawn');
  }
  const promo = playedLine.slice(1, 8).find((m) => m.color === foe && m.promotion);
  if (!why.length && promo) {
    why.push(`In Stockfish's line the opponent's pawn reaches ${promo.to} and promotes.`);
    tags.add('promotion');
  }

  const clear = why.length > 0 || better.length > 0;
  if (!clear)
    why.push(
      `There is no single simple reason. ${reply ? `The opponent's best answer is ${reply.san}. ` : ''}Play through the line to see how the game goes on.`,
    );
  const phase = phaseOf(a.fen, a.ply);
  if (phase !== 'middlegame') tags.add(phase);
  if (!clear) tags.add('unclear');
  if (a.clock?.low) tags.add('time');
  const vb = verdict(a.winBefore),
    va = verdict(a.winAfter);
  return {
    tags: [...tags],
    why,
    better,
    clear,
    phase,
    verdict:
      vb === va
        ? `The position was ${vb} and stays ${va}, but your winning chances drop from ${Math.round(a.winBefore)}% to ${Math.round(a.winAfter)}%.`
        : `The position was ${vb}. After ${played.san} it is ${va}.`,
    bestLine,
    playedLine,
  };
}
