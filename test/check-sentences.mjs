// Re-verifies every sentence of an explanation with its own board code, so facts.js is not checked against itself.
// An unknown sentence is an error, which keeps this list complete.
import assert from 'node:assert';
import { Chess } from 'chess.js';
const WORTH = { pawn: 1, knight: 3, bishop: 3, rook: 5, queen: 9, king: 100 };
const LETTER = { pawn: 'p', knight: 'n', bishop: 'b', rook: 'r', queen: 'q', king: 'k' };
const P = 'pawn|knight|bishop|rook|queen|king';
const xy = (s) => [s.charCodeAt(0) - 97, +s[1] - 1];
const grid = (fen) => {
  const g = {};
  fen
    .split(' ')[0]
    .split('/')
    .forEach((row, i) => {
      let f = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) f += +ch;
        else
          g[String.fromCharCode(97 + f++) + (8 - i)] = { t: ch.toLowerCase(), c: ch === ch.toUpperCase() ? 'w' : 'b' };
      }
    });
  return g;
};
/** Independent attack test: does the piece on `a` attack `b`? */
export function attacks(g, a, b) {
  const p = g[a];
  if (!p || a === b) return false;
  const [x, y] = xy(a),
    [X, Y] = xy(b),
    dx = X - x,
    dy = Y - y,
    ax = Math.abs(dx),
    ay = Math.abs(dy);
  if (p.t === 'n') return ax * ay === 2;
  if (p.t === 'k') return Math.max(ax, ay) === 1;
  if (p.t === 'p') return ax === 1 && dy === (p.c === 'w' ? 1 : -1);
  const line = ax === 0 || ay === 0,
    diag = ax === ay;
  if (!((line && p.t !== 'b') || (diag && p.t !== 'r'))) return false;
  const n = Math.max(ax, ay);
  for (let i = 1; i < n; i++)
    if (g[String.fromCharCode(97 + x + Math.sign(dx) * i) + (y + 1 + Math.sign(dy) * i)]) return false;
  return true;
}
const by = (g, sq, c) => Object.keys(g).filter((a) => g[a].c === c && attacks(g, a, sq));
const words = { a: 1, two: 2, three: 3, four: 4 };
const parse = (t) =>
  t.split(/, | and /).reduce((o, x) => {
    const m = x.match(/^(a|two|three|four|\d+) (\w+?)s?$/);
    assert(m && WORTH[m[2]], 'list: ' + t);
    o[LETTER[m[2]]] = words[m[1]] || +m[1];
    return o;
  }, {});

export function checkSentences(d, me) {
  const foe = me === 'w' ? 'b' : 'w',
    g0 = grid(d.fen),
    PL = d.playedLine,
    BL = d.bestLine,
    g1 = grid(PL[0].fen),
    gb = grid(BL[0].fen),
    used = [];
  const is = (g, sq, name, c) => assert(g[sq]?.t === LETTER[name] && g[sq].c === c, `${name} on ${sq}`);
  const reply = (san) => {
    assert.equal(PL[1].san, san);
    const c = new Chess(PL[0].fen),
      m = c.move(san);
    return m;
  };
  const takes = (san, sq) => assert.equal(reply(san).to, sq);
  // Net exchange up to some quiet point of the line must match the sentence exactly.
  const swap = (line, got, given, mine) => {
    const want = parse(got),
      back = given ? parse(given) : {};
    const diff = {},
      young = new Set(); // squares of promoted pieces, which are worth the pawn they came from
    let hit = false;
    for (const m of line) {
      if (m.captured) {
        const p = young.has(m.to) ? 'p' : m.captured;
        diff[p] = (diff[p] || 0) + (m.color === mine ? 1 : -1);
        young.delete(m.to);
      }
      if (young.delete(m.from) || m.promotion) young.add(m.to);
      const now = Object.entries(diff).filter(([, n]) => n);
      if (
        now.length === Object.keys(want).length + Object.keys(back).length &&
        now.every(([p, n]) => (n > 0 ? want[p] : back[p]) === Math.abs(n))
      )
        hit = true;
    }
    assert(hit, `exchange ${got} / ${given}`);
    const end = outcome(line, mine);
    if (end !== null) assert(end >= 1, `the whole line gives ${end}`);
  };
  /** What the whole line changes, counted from the pieces on the board. Null if it stops in the middle of an exchange. */
  const outcome = (line, mine) => {
    const z = line.at(-1),
      g = grid(z.fen),
      count = (b) =>
        Object.values(b).reduce(
          (s, p) => s + (p.t === 'k' ? 0 : (p.c === mine ? 1 : -1) * { p: 1, n: 3, b: 3, r: 5, q: 9 }[p.t]),
          0,
        );
    if (!z.mate && (z.captured || z.promotion) && by(g, z.to, z.color === 'w' ? 'b' : 'w').length) return null;
    return count(g) - count(g0);
  };
  const S = [
    [
      /^(\S+) is stalemate: /,
      (s) => {
        const c = new Chess(d.fen);
        assert(c.move(s) && c.isStalemate());
      },
    ],
    [
      /^After (\S+) the same position is on the board for the third time/,
      (s) => {
        assert.equal(s, PL[0].san);
        assert.equal(d.drawn, 'repetition');
      },
    ],
    [/^(\S+) is the 50th move in a row/, () => assert.equal(+PL[0].fen.split(' ')[4], 100)],
    [
      /^It allows (\S+), which is checkmate\.$/,
      (s) => {
        const c = new Chess(PL[0].fen);
        c.move(s);
        assert(c.isCheckmate());
      },
    ],
    [
      /^It allows a forced checkmate in (\d+), starting with (\S+)\.$/,
      (n, s) => {
        assert.equal(d.evalAfter.mate, +n);
        reply(s);
        const e = PL.at(-1);
        if (PL.length === 2 * n) assert(e.mate && e.color === foe);
      },
    ],
    [
      new RegExp(`^The (?:new )?(${P}) (?:you moved to|on) (\\w\\d) has no protection there, and (\\S+) takes it\\.$`),
      (p, sq, s) => {
        is(g1, sq, p, me);
        assert.equal(PL[0].to, sq);
        assert.equal(by(g1, sq, me).length, 0);
        takes(s, sq);
      },
    ],
    [
      new RegExp(`^(\\S+) takes the (?:new )?(${P})(?: you just moved)?, with a (${P}) that is worth less\\.$`),
      (s, p, q) => {
        is(g1, PL[0].to, p, me);
        takes(s, PL[0].to);
        assert.equal(PL[1].piece, LETTER[q]);
        assert(WORTH[q] < WORTH[p]);
      },
    ],
    [
      new RegExp(
        `^Your (${P}) on (\\w\\d) was the only piece protecting your (${P}) on (\\w\\d)\\. Once it moves, (\\S+) takes the (${P})\\.$`,
      ),
      (p, a, q, b, s) => {
        is(g0, a, p, me);
        is(g0, b, q, me);
        assert.deepEqual(by(g0, b, me), [a]);
        assert.equal(PL[0].from, a);
        assert.equal(by(g1, b, me).length, 0);
        takes(s, b);
      },
    ],
    [
      new RegExp(
        `^Your (${P}) on (\\w\\d) was already under attack without protection\\. (\\S+) leaves it there, and (\\S+) takes it\\.$`,
      ),
      (p, sq, s, r) => {
        is(g0, sq, p, me);
        is(g1, sq, p, me);
        assert(by(g0, sq, foe).length);
        assert.equal(by(g0, sq, me).length, 0);
        assert.equal(PL[0].san, s);
        takes(r, sq);
      },
    ],
    [
      new RegExp(
        `^Moving the (${P}) from (\\w\\d) opens the line to your (${P}) on (\\w\\d), which has no protection\\. (\\S+) takes it\\.$`,
      ),
      (p, a, q, b, s) => {
        is(g0, a, p, me);
        is(g1, b, q, me);
        assert(!attacks(g0, PL[1].from, b));
        assert(attacks(g1, PL[1].from, b));
        assert.equal(by(g1, b, me).length, 0);
        takes(s, b);
      },
    ],
    [
      new RegExp(`^It leaves your (${P}) on (\\w\\d) without protection, and (\\S+) takes it\\.$`),
      (p, sq, s) => {
        is(g1, sq, p, me);
        assert.equal(by(g1, sq, me).length, 0);
        takes(s, sq);
      },
    ],
    [
      new RegExp(
        `^Your (${P}) on (\\w\\d) was already under attack\\. (\\S+) takes it with a (${P}), which is worth less\\.$`,
      ),
      (p, sq, s, q) => {
        is(g0, sq, p, me);
        assert(attacks(g0, PL[1].from, sq));
        takes(s, sq);
        assert.equal(PL[1].piece, LETTER[q]);
        assert(WORTH[q] < WORTH[p]);
      },
    ],
    [
      new RegExp(`^(\\S+) takes your (${P}) on (\\w\\d) with a (${P}), which is worth less\\.$`),
      (s, p, sq, q) => {
        is(g1, sq, p, me);
        takes(s, sq);
        assert(WORTH[q] < WORTH[p]);
        assert.equal(PL[1].piece, LETTER[q]);
      },
    ],
    [
      /^(?:It allows|With) (\S+?)[:,] the (\w+) attacks (.+) at the same time \(a fork\)\.$/,
      (s, p, list) => {
        const L = PL[1]?.san === s ? PL[1] : BL[0];
        assert.equal(L.san, s);
        const g = grid(L.fen);
        const t = [...list.matchAll(new RegExp(`(${P}) on (\\w\\d)`, 'g'))];
        assert(t.length >= 2);
        t.forEach(([, q, sq]) => {
          is(g, sq, q, L.color === 'w' ? 'b' : 'w');
          assert(attacks(g, L.to, sq));
        });
        assert.equal(g[L.to].t, LETTER[p]);
      },
    ],
    [
      new RegExp(
        `^(?:It allows|With) (\\S+?)[:,] the (\\w+) (pins|attacks) (?:your|the) (${P}) on (\\w\\d)(?: to|, and) (?:your|the) (${P}) on (\\w\\d)(?: stands behind it \\(a skewer\\))?\\.$`,
      ),
      (s, p, kind, q1, a, q2, b) => {
        const L = PL[1]?.san === s ? PL[1] : BL[0];
        assert.equal(L.san, s);
        const g = grid(L.fen),
          own = L.color === 'w' ? 'b' : 'w';
        is(g, a, q1, own);
        is(g, b, q2, own);
        assert(attacks(g, L.to, a));
        assert(!attacks(g, L.to, b));
        const h = { ...g };
        delete h[a];
        assert(attacks(h, L.to, b), 'behind');
        assert(kind === 'pins' ? WORTH[q2] > WORTH[q1] : WORTH[q1] > WORTH[q2]);
      },
    ],
    [
      new RegExp(`^(\\S+) attacks (your|the) (${P}) on (\\w\\d)\\.$`),
      (s, w, q, sq) => {
        const L = w === 'your' ? PL[1] : BL[0];
        assert.equal(L.san, s);
        const g = grid(L.fen);
        is(g, sq, q, w === 'your' ? me : foe);
        assert(attacks(g, L.to, sq));
      },
    ],
    [/^The opponent's best answer is (\S+)\.$/, (s) => reply(s)],
    [
      /^The opponent's best answer is (\S+)\. In Stockfish's line, you lose (.+?)(?: for (.+))?\.$/,
      (s, a, b) => {
        reply(s);
        swap(PL, a, b, foe);
      },
    ],
    [/^In Stockfish's line, you lose (.+?)(?: for (.+))?\.$/, (a, b) => swap(PL, a, b, foe)],
    [
      /^The opponent's pawn (?:also )?reaches (\w\d) and becomes a (\w+)\.$/,
      (sq, p) => assert(PL.some((m) => m.color === foe && m.to === sq && m.promotion === LETTER[p])),
    ],
    [
      /^In Stockfish's line the opponent's pawn reaches (\w\d) and becomes a (\w+)\.$/,
      (sq, p) => assert(PL.some((m) => m.color === foe && m.to === sq && m.promotion === LETTER[p])),
    ],
    [
      /^No simple reason could be confirmed here\. (?:Stockfish's answer is (\S+)\. )?Step through/,
      (s) => s && reply(s),
    ],
    // better
    [
      /^(\S+) is checkmate\.$/,
      (s) => {
        const c = new Chess(d.fen);
        c.move(s);
        assert(c.isCheckmate());
      },
    ],
    [
      /^(\S+) starts a forced checkmate in (\d+)\.$/,
      (s, n) => {
        assert.equal(BL[0].san, s);
        assert.equal(d.evalBefore.mate, +n);
        if (BL.length === 2 * n - 1) assert(BL.at(-1).mate);
      },
    ],
    [
      new RegExp(`^(\\S+) takes the (${P}) on (\\w\\d)(, which has no protection)?\\.$`),
      (s, p, sq, free) => {
        assert.equal(BL[0].san, s);
        is(g0, sq, p, foe);
        assert(!gb[sq] || gb[sq].c === me);
        if (free) assert.equal(by(g0, sq, foe).length, 0);
      },
    ],
    [/^(\S+) wins material in Stockfish's line\.$/, (s) => assert.equal(BL[0].san, s)],
    [/^In that line you win (.+?)(?: for (.+))?\.$/, (a, b) => swap(BL, a, b, me)],
    [
      /^After (\S+), you win (.+?)(?: for (.+))? in Stockfish's line\.$/,
      (s, a, b) => {
        assert.equal(BL[0].san, s);
        swap(BL, a, b, me);
      },
    ],
    [
      /^Your pawn reaches (\w\d) and becomes a (\w+)\.$/,
      (sq, p) => assert(BL.some((m) => m.color === me && m.to === sq && m.promotion === LETTER[p])),
    ],
    [
      new RegExp(`^(\\S+) takes the (${P}) that was attacking\\.$`),
      (s, p) => {
        assert.equal(BL[0].san, s);
        assert.equal(g0[PL[1].from].t, LETTER[p]);
        assert(attacks(g0, PL[1].from, PL[1].to));
        assert(!gb[PL[1].from] || gb[PL[1].from].c === me);
      },
    ],
    [
      new RegExp(`^(\\S+) moves the (${P}) to a square where nothing attacks it\\.$`),
      (s, p) => {
        assert.equal(BL[0].san, s);
        is(gb, BL[0].to, p, me);
        assert.equal(by(gb, BL[0].to, foe).length, 0);
      },
    ],
    [
      new RegExp(`^(\\S+) protects the (${P}) on (\\w\\d)\\.$`),
      (s, p, sq) => {
        assert.equal(BL[0].san, s);
        is(gb, sq, p, me);
        assert(attacks(gb, BL[0].to, sq));
        assert.equal(by(g0, sq, me).length, 0);
      },
    ],
    [
      /^In Stockfish's line after (\S+), (you come out ahead in material|the material stays level|it costs about a pawn at most)\.$/,
      (s, t) => {
        assert.equal(BL[0].san, s);
        const end = outcome(BL, me);
        if (end !== null)
          assert(
            t.includes('ahead') ? end >= 1 : t.includes('level') ? end === 0 : end === -1 || end === -2,
            `the line gives ${end}`,
          );
      },
    ],
    [
      /^(\S+) prevents the forced checkmate\.$/,
      (s) => {
        assert.equal(BL[0].san, s);
        assert(!(d.evalBefore.mate < 0));
        assert(d.evalAfter.mate > 0);
      },
    ],
  ];
  for (const t of [...d.why, ...d.better]) {
    const k = S.findIndex(([re]) => re.test(t));
    assert(k >= 0, 'unknown sentence: ' + t);
    try {
      S[k][1](...t.match(S[k][0]).slice(1));
    } catch (e) {
      throw new Error(
        `FALSE: "${t}" ${e.message}\n  ${d.fen} played ${PL.map((m) => m.san).join(' ')} | best ${BL.map((m) => m.san).join(' ')}`,
      );
    }
    used.push(k);
  }
  return used;
}
