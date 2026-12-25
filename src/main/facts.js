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

/**
 * Material change for `color` once the first run of captures in the line has settled.
 * `settled` is false when the line stops in the middle of an exchange, so nothing can be said about it.
 */
export function material(line, color) {
  const at = (end, net) => ({
    net,
    end,
    settled: true,
    won: caps(line, end, color),
    lost: caps(line, end, other(color)),
  });
  const quiet = (x) => !gainOf(x) && !x.check;
  let bal = 0,
    seen = false,
    first = null,
    final = null;
  for (let i = 0; i < line.length; i++) {
    const m = line[i],
      n = line[i + 1];
    bal += (m.color === color ? 1 : -1) * gainOf(m);
    if (gainOf(m)) seen = true;
    if (m.mate) return at(i + 1, bal);
    if (!n) {
      // The line stops here: only trust it if the last capture cannot simply be taken back.
      if (!gainOf(m) || !new Chess(m.fen).attackers(m.to, other(m.color)).length) final = [i + 1, bal];
    } else if (i >= 1 && quiet(m) && quiet(n)) {
      // Both sides have made a quiet move (no capture, no check), so no recapture is being delayed.
      final = [i + 1, bal];
      if (seen) first ||= final;
    }
  }
  if (!final) return { net: 0, end: 0, settled: false, won: [], lost: [] };
  // If the rest of the line changes the picture, describe the whole line instead of its first part.
  if (first && Math.abs(first[1] - final[1]) <= 1 && Math.sign(first[1]) === Math.sign(final[1])) return at(...first);
  return at(...final);
}
/** Pieces captured by one side. A promoted piece counts as the pawn it came from. */
function caps(line, end, by) {
  const born = new Set(),
    out = [];
  for (const m of line.slice(0, end)) {
    if (m.captured) {
      if (m.color === by) out.push(born.has(m.capSq) ? 'p' : m.captured);
      born.delete(m.capSq);
    }
    if (born.delete(m.from) || m.promotion) born.add(m.to);
  }
  return out;
}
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
    if (i >= 0) lost.splice(i, 1);
    else won.push(p);
  }
  return { lost, won };
};
const swapText = (got, given) => `${listPieces(got)}${given.length ? ` for ${listPieces(given)}` : ''}`;
const settledText = (x) => {
  const n = net(x);
  return n.lost.length ? `you lose ${swapText(n.lost, n.won)}` : '';
};
const promotionIn = (line, end, color) => line.slice(0, end).find((m) => m.promotion && m.color === color);

/** Squares strictly between two squares on a line or diagonal, else []. */
function between(a, b) {
  const df = b.charCodeAt(0) - a.charCodeAt(0),
    dr = b[1] - a[1];
  if (df && dr && Math.abs(df) !== Math.abs(dr)) return [];
  const n = Math.max(Math.abs(df), Math.abs(dr)),
    out = [];
  for (let i = 1; i < n; i++) out.push(String.fromCharCode(a.charCodeAt(0) + (df / n) * i) + (+a[1] + (dr / n) * i));
  return out;
}

/** Says why the opponent's capture works. Each branch is a fact about the board before and after the move played. */
function captureReason(startFen, played, reply, me) {
  const before = new Chess(startFen),
    after = new Chess(reply.before),
    sq = reply.capSq,
    piece = NAME[reply.captured],
    foe = other(me);
  // Taking something of the same value first makes it a trade, not a loss.
  if (sq === played.to && played.captured && VAL[played.captured] >= VAL[reply.captured]) return null;
  const guards = after.attackers(sq, me).length,
    cheaper = VAL[reply.piece] < VAL[reply.captured];
  if (!guards && sq === played.to)
    return {
      text: `The ${played.promotion ? 'new ' + piece + ' on' : piece + ' you moved to'} ${sq} has no protection there, and ${reply.san} takes it.`,
      tag: 'hanging',
    };
  if (sq === played.to)
    return cheaper
      ? {
          text: `${reply.san} takes the ${played.promotion ? 'new ' + piece : piece + ' you just moved'}, with a ${NAME[reply.piece]} that is worth less.`,
          tag: 'hanging',
        }
      : null;
  // The piece must already have stood there: castling and promotion put pieces on new squares.
  const stood = before.get(sq)?.type === reply.captured && before.get(sq)?.color === me,
    was = stood && before.attackers(sq, foe).includes(reply.from),
    guardsBefore = stood ? before.attackers(sq, me) : [];
  if (!guards && guardsBefore.length === 1 && guardsBefore[0] === played.from)
    return {
      text: `Your ${NAME[played.piece]} on ${played.from} was the only piece protecting your ${piece} on ${sq}. Once it moves, ${reply.san} takes the ${piece}.`,
      tag: 'hanging',
    };
  if (!guards && was)
    return {
      text: `Your ${piece} on ${sq} was already under attack without protection. ${played.san} leaves it there, and ${reply.san} takes it.`,
      tag: 'hanging',
    };
  if (!guards) {
    const opened = between(reply.from, sq).includes(played.from);
    return {
      text: opened
        ? `Moving the ${NAME[played.piece]} from ${played.from} opens the line to your ${piece} on ${sq}, which has no protection. ${reply.san} takes it.`
        : `It leaves your ${piece} on ${sq} without protection, and ${reply.san} takes it.`,
      tag: 'hanging',
    };
  }
  if (cheaper)
    return {
      text: `${was ? `Your ${piece} on ${sq} was already under attack. ` : ''}${reply.san} takes ${was ? 'it' : `your ${piece} on ${sq}`} with a ${NAME[reply.piece]}, which is worth less.`,
      tag: 'hanging',
    };
  return null;
}
/** A quiet move whose own piece takes a target later in the line: name that target. */
function attackText(line, i, whose) {
  const m = line[i],
    hit = line.slice(i + 1, i + 7).find((x) => x.color === m.color && x.captured);
  if (!hit || hit.from !== m.to || VAL[hit.captured] < 3 || m.captured) return '';
  const c = new Chess(m.fen),
    t = c.get(hit.to);
  if (!t || t.color === m.color || t.type !== hit.captured || !c.attackers(hit.to, m.color).includes(m.to)) return '';
  return `${m.san} attacks ${whose} ${NAME[t.type]} on ${hit.to}`;
}
/** How the better move deals with the capture that punished the move played. */
function rescueText(best, reply, me) {
  if (!reply?.captured || VAL[reply.captured] < 3) return '';
  const c = new Chess(best.fen),
    sq = reply.capSq,
    piece = NAME[reply.captured];
  if (best.capSq === reply.from && new Chess(best.before).attackers(sq, other(me)).includes(reply.from))
    return `${best.san} takes the ${NAME[reply.piece]} that was attacking.`;
  if (best.from === sq && best.piece === reply.captured && !c.attackers(best.to, other(me)).length)
    return `${best.san} moves the ${piece} to a square where nothing attacks it.`;
  const guard = c.attackers(sq, me);
  if (c.get(sq)?.type === reply.captured && guard.includes(best.to) && !new Chess(best.before).attackers(sq, me).length)
    return `${best.san} protects the ${piece} on ${sq}.`;
  return '';
}
const balanceText = (n) =>
  n >= 1 ? 'you come out ahead in material' : n === 0 ? 'the material stays level' : 'it costs about a pawn at most';

/** Bump when wording or rules change: stored mistakes are then explained again from their saved lines. */
export const EXPLAIN_VERSION = 2;

/**
 * a: {fen, ply, playedUci, before:[lines], after:[lines] (opponent's view), winBefore, winAfter, clock, drawn}
 * drawn: 'repetition' | 'fifty' when the move played ended the game that way.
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
    newlyMated = mated && !(B.mate < 0),
    mateBefore = B.mate > 0 ? B.mate : 0,
    stillMating = A?.mate < 0 || played.mate;
  if (played.stale) {
    why.push(`${played.san} is stalemate: the opponent has no legal move, so the game is a draw.`);
    tags.add('stalemate');
  } else if (a.drawn === 'repetition') {
    why.push(`After ${played.san} the same position is on the board for the third time, so the game is a draw.`);
    tags.add('draw');
  } else if (a.drawn === 'fifty') {
    why.push(`${played.san} is the 50th move in a row without a capture or pawn move, so the game is a draw.`);
    tags.add('draw');
  } else if (newlyMated) {
    why.push(
      A.mate === 1 && reply?.mate
        ? `It allows ${reply.san}, which is checkmate.`
        : `It allows a forced checkmate in ${A.mate}, starting with ${reply.san}.`,
    );
    tags.add('allowed_mate');
  } else if (reply && lost.net <= -2 && swing >= 1) {
    const reason = reply.captured && VAL[reply.captured] >= 3 ? captureReason(a.fen, played, reply, me) : null,
      mo = !reason && motif(playedLine, 1),
      attack = !reason && !mo && attackText(playedLine, 1, 'your');
    if (reason) {
      why.push(reason.text);
      tags.add(reason.tag);
    } else if (mo) {
      why.push(`It allows ${reply.san}: ${motifText(mo, 'your')}.`);
      tags.add(mo.kind === 'fork' ? 'allowed_fork' : 'allowed_pin');
    } else {
      why.push(attack ? `${attack}.` : `The opponent's best answer is ${reply.san}.`);
      tags.add('material');
    }
    const s = settledText(lost),
      queen = promotionIn(playedLine, lost.end, foe);
    if (s) why.push(`In Stockfish's line, ${s}.`);
    if (queen) {
      why.push(
        `The opponent's pawn also reaches ${queen.to} and becomes a ${NAME[queen.promotion]}.`.replace(
          s ? '' : ' also',
          '',
        ),
      );
      tags.add('promotion');
    }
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
    const mo = motif(bestLine, 0),
      queen = promotionIn(bestLine, won.end, me),
      attack = attackText(bestLine, 0, 'the');
    if (best.captured && VAL[best.captured] >= 3) {
      const free = !new Chess(best.before).attackers(best.capSq, foe).length;
      better.push(
        `${best.san} takes the ${NAME[best.captured]} on ${best.capSq}${free ? ', which has no protection' : ''}.`,
      );
      tags.add('missed_capture');
    } else if (mo) {
      better.push(`With ${best.san}, ${motifText(mo, 'the')}.`);
      tags.add(mo.kind === 'fork' ? 'missed_fork' : 'missed_pin');
    } else {
      better.push(attack ? `${attack}.` : `${best.san} wins material in Stockfish's line.`);
      tags.add('missed_material');
    }
    const g = net(won);
    if (g.won.length) better.push(`In that line you win ${swapText(g.won, g.lost)}.`);
    if (queen) {
      better.push(`Your pawn reaches ${queen.to} and becomes a ${NAME[queen.promotion]}.`);
      tags.add('promotion');
    }
  } else if (newlyMated) better.push(`${best.san} prevents the forced checkmate.`);
  else if (lost.net <= -2 && swing >= 2 && won.settled && won.net >= -1) {
    const how = rescueText(best, reply, me);
    if (how) better.push(how);
    better.push(`In Stockfish's line after ${best.san}, ${balanceText(won.net)}.`);
  } else if (won.net === 1 && swing >= 1 && net(won).won.length) {
    better.push(`After ${best.san}, you win ${swapText(net(won).won, net(won).lost)} in Stockfish's line.`);
    tags.add('pawn');
  }
  const promo = playedLine.slice(1, 8).find((m) => m.color === foe && m.promotion);
  if (!why.length && promo && !promotionIn(bestLine, 8, foe)) {
    why.push(`In Stockfish's line the opponent's pawn reaches ${promo.to} and becomes a ${NAME[promo.promotion]}.`);
    tags.add('promotion');
  }

  const clear = why.length > 0 || better.length > 0;
  if (!clear)
    why.push(
      `No simple reason could be confirmed here. ${reply ? `Stockfish's answer is ${reply.san}. ` : ''}Step through both lines to compare them.`,
    );
  const phase = phaseOf(a.fen, a.ply);
  if (phase !== 'middlegame') tags.add(phase);
  if (!clear) tags.add('unclear');
  if (a.clock?.low) tags.add('time');
  const vb = verdict(a.winBefore),
    va = verdict(a.winAfter),
    pb = Math.round(a.winBefore),
    pa = Math.round(a.winAfter);
  return {
    tags: [...tags],
    why,
    better,
    clear,
    phase,
    verdict:
      vb === va
        ? `The position was ${vb} and stays ${va}${pb > pa ? `, but your winning chances drop from ${pb}% to ${pa}%` : ''}.`
        : `The position was ${vb}. After ${played.san} it is ${va}.`,
    bestLine,
    playedLine,
  };
}

/** Explains a stored mistake again from its saved lines, without needing the engine. */
export function reexplain(d, ply) {
  const uci = (l) => l.map((m) => m.uci);
  return explain({
    fen: d.fen,
    ply,
    playedUci: d.played,
    before: [{ ...d.evalBefore, pv: uci(d.bestLine) }],
    after: [{ ...d.evalAfter, pv: uci(d.playedLine).slice(1) }],
    winBefore: d.winBefore,
    winAfter: d.winAfter,
    clock: d.clock,
    drawn: d.drawn,
  });
}
