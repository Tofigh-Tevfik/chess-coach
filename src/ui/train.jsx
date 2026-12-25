import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Board, play, turnOf } from './board.jsx';
import { call, themeName, TAGS, ago, inWords } from './lib.js';
import { Icon } from './icons.jsx';
const arrow = (u, brush) => ({ from: u.slice(0, 2), to: u.slice(2, 4), brush });
export const Split = ({ board, children, strip }) => (
  <div class="split">
    <div class="left">
      {strip}
      {board}
    </div>
    <div class="right">{children}</div>
  </div>
);
const sideName = (c) => (c === 'w' ? 'White' : 'Black');
export const Msg = ({ kind, children }) => (
  <div class={'msg ' + (kind || '')} role="status">
    {children}
  </div>
);

/** The main button of a finished exercise: takes the focus, so Enter moves on. */
export function Go(props) {
  const el = useRef();
  useEffect(() => el.current.focus({ preventScroll: true }), []);
  return <button ref={el} class="primary" {...props} />;
}

/** Steps through a line with buttons, arrow keys or by clicking a move. Another line always starts at its first move. */
function useLine(line, active) {
  const [at, setAt] = useState({ line, i: 0 }),
    [auto, setAuto] = useState(false),
    i = at.line === line ? at.i : 0;
  const go = (n, l = line) => {
    setAuto(false);
    setAt({ line: l, i: n });
  };
  // Works from the newest position, so fast key presses are never lost.
  const step = (d) => {
    setAuto(false);
    setAt((p) => ({ line, i: Math.max(0, Math.min(line.length, (p.line === line ? p.i : 0) + d)) }));
  };
  useEffect(() => setAuto(false), [line]);
  useEffect(() => {
    if (!auto) return;
    if (i >= line.length) return setAuto(false);
    const t = setTimeout(() => setAt({ line, i: i + 1 }), i ? 1100 : 400);
    return () => clearTimeout(t);
  }, [auto, i, line]);
  // A layout effect, so the keys always act on the line that is on screen.
  useLayoutEffect(() => {
    if (!active) return;
    const h = (e) => {
      if (e.key === 'ArrowRight') step(1);
      if (e.key === 'ArrowLeft') step(-1);
    };
    addEventListener('keydown', h);
    return () => removeEventListener('keydown', h);
  }, [line, active]);
  const play = () => {
    if (!auto && i >= line.length) setAt({ line, i: 0 });
    setAuto(!auto);
  };
  return { i, go, step, auto, play };
}

export function Mistake({ m, onNext, nextLabel = 'Next', then, onReviewed, startRevealed }) {
  const [phase, setPhase] = useState(startRevealed ? 'show' : 'try'),
    [msg, setMsg] = useState(null),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState('played'),
    [nonce, setNonce] = useState(0),
    [hint, setHint] = useState(false),
    clean = useRef(true);
  const [off, setOff] = useState(''), // note shown when a move leaves the line
    [tmp, setTmp] = useState(null); // position shown while a try is being checked
  const line = tab === 'played' ? m.playedLine : m.bestLine,
    L = useLine(line, phase === 'show');
  const reveal = (solved) => {
    setTmp(null);
    setPhase('show');
    setTab(solved ? 'best' : 'played');
    if (!startRevealed)
      call('reviewed', { id: m.id, solved: solved && clean.current }).then(
        () => onReviewed?.(m.id),
        () => {},
      );
  };
  const tryIt = async (uci) => {
    setBusy(true);
    setTmp({ fen: play(m.fen, uci).fen, last: uci });
    setMsg(null);
    try {
      const r = await call('tryMove', { id: m.id, uci });
      if (r.ok) {
        setMsg({
          kind: 'good',
          t: r.best
            ? `Yes! ${r.san} is the best move.`
            : `Good! ${r.san} is about as strong as the best move, ${m.bestSan}.`,
        });
        reveal(true);
      } else {
        clean.current = false;
        setTmp(null);
        setNonce((n) => n + 1);
        setMsg({
          kind: 'bad',
          t: r.same
            ? `${r.san} is the move you played in the game. Look for something better.`
            : r.better
              ? `${r.san} is better than what you played, but there is an even stronger move.`
              : `${r.san} isn't it. Try again.`,
        });
      }
    } catch (e) {
      setTmp(null);
      setNonce((n) => n + 1);
      setMsg({ kind: 'bad', t: e.message });
    } finally {
      setBusy(false);
    }
  };
  /** In the explanation, the line itself can be played on the board. */
  const follow = (uci) => {
    const other = tab === 'played' ? 'best' : 'played';
    if (uci === line[L.i].uci) L.go(L.i + 1);
    else if (!L.i && uci === m[other]) {
      setTab(other);
      L.go(1, other === 'best' ? m.bestLine : m.playedLine);
    } else {
      setNonce((n) => n + 1);
      setOff(`Stockfish's line continues with ${line[L.i].san} (${inWords(line[L.i])}).`);
    }
  };
  useEffect(() => setOff(''), [L.i, tab]);
  let fen = m.fen,
    last = m.prev,
    shapes = [];
  if (phase === 'try') {
    if (tmp) {
      fen = tmp.fen;
      last = tmp.last;
    } else {
      shapes = [arrow(m.played, 'red')];
      if (hint) shapes.push({ from: m.best.slice(0, 2), brush: 'green' });
    }
  } else if (L.i > 0) {
    fen = line[L.i - 1].fen;
    last = line[L.i - 1].uci;
  } else shapes = [arrow(m.played, 'red'), arrow(m.best, 'green')];
  const n0 = m.moveNo,
    w0 = turnOf(m.fen) === 'w';
  const num = (k) => {
    const p = (w0 ? 0 : 1) + k;
    return p % 2 === 0 ? `${n0 + p / 2}.` : k === 0 ? `${n0}...` : '';
  };
  return (
    <Split
      board={
        <Board
          fen={fen}
          side={turnOf(m.fen)}
          last={last}
          shapes={shapes}
          nonce={nonce}
          onMove={phase === 'try' ? (busy || tmp ? null : tryIt) : L.i < line.length && !L.auto ? follow : null}
        />
      }
      strip={
        <div class="strip">
          <b>vs {m.game.opp}</b> · {ago(m.game.end_time * 1000)} · move {m.moveNo} · you are {sideName(turnOf(m.fen))}
          {m.clock && (
            <span class={m.clock.low ? 'chip warn' : 'chip'}>
              {fmt(m.clock.left)} left, you used {fmt(m.clock.used)}
            </span>
          )}
        </div>
      }
    >
      {phase === 'try' ? (
        <>
          <h2>Can you find a better move?</h2>
          <p>
            In the game you played <b>{m.playedSan}</b>, {inWords(m.playedLine[0])} (red arrow). {m.verdict}
          </p>
          {msg && <Msg kind={msg.kind}>{msg.t}</Msg>}
          {busy && <Msg>Checking your move…</Msg>}
          <div class="row">
            <button
              onClick={() => {
                setHint(true);
                clean.current = false;
              }}
              disabled={hint}
            >
              Hint
            </button>
            <button onClick={() => reveal(false)} disabled={busy}>
              Show me
            </button>
          </div>
          {hint && <p class="dim">The circled piece is the one to move.</p>}
        </>
      ) : (
        <>
          {msg?.kind === 'good' && <Msg kind="good">{msg.t}</Msg>}
          <div class="moves2">
            <div>
              <span class="lab">
                <i class="dot red" />
                You played
              </span>
              <b>{m.playedSan}</b>
              <span class="dim">{inWords(m.playedLine[0])}</span>
            </div>
            <div>
              <span class="lab">
                <i class="dot green" />
                Better
              </span>
              <b>{m.bestSan}</b>
              <span class="dim">{inWords(m.bestLine[0])}</span>
            </div>
          </div>
          <p>{m.verdict}</p>
          {m.why.map((t) => (
            <p key={t}>{t}</p>
          ))}
          {m.better.map((t) => (
            <p key={t}>{t}</p>
          ))}
          <div class="tabs" role="tablist">
            <button role="tab" aria-selected={tab === 'played'} onClick={() => setTab('played')}>
              After your move
            </button>
            <button role="tab" aria-selected={tab === 'best'} onClick={() => setTab('best')}>
              After the better move
            </button>
          </div>
          <div class="line">
            {line.map((x, k) => (
              <button key={k} class={L.i === k + 1 ? 'on' : ''} onClick={() => L.go(k + 1)}>
                {num(k) && <span class="dim">{num(k)} </span>}
                {x.san}
              </button>
            ))}
          </div>
          <div class="row">
            <button class="ic" aria-label="Back to start" title="Back to start" onClick={() => L.go(0)} disabled={!L.i}>
              <Icon n="first" />
            </button>
            <button
              class="ic"
              aria-label="Previous move"
              title="Previous move"
              onClick={() => L.step(-1)}
              disabled={!L.i}
            >
              <Icon n="prev" />
            </button>
            <button class="playb" onClick={L.play}>
              {L.auto ? 'Pause' : 'Play the line'}
            </button>
            <button
              class="ic"
              aria-label="Next move"
              title="Next move"
              onClick={() => L.step(1)}
              disabled={L.i >= line.length}
            >
              <Icon n="next" />
            </button>
          </div>
          <p class="fine" role="status">
            {off || 'Drag the pieces, or use the buttons or arrow keys, to play the line.'}
          </p>
          <div class="tags">
            {m.tags
              .filter((t) => TAGS[t])
              .map((t) => (
                <span class="chip" key={t}>
                  {TAGS[t]}
                </span>
              ))}
            <span class="chip dimchip">Lines by Stockfish</span>
          </div>
          <div class="row">
            {then ? (
              <>
                <Go onClick={then.go}>{then.label}</Go>
                {onNext && <button onClick={onNext}>One more mistake</button>}
              </>
            ) : (
              onNext && <Go onClick={onNext}>{nextLabel}</Go>
            )}
          </div>
        </>
      )}
    </Split>
  );
}
const fmt = (s) =>
  s >= 3600
    ? `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`
    : s >= 60
      ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
      : `${s}s`;

export function PuzzleRun() {
  const [p, setP] = useState(undefined),
    [st, setSt] = useState(null),
    [msg, setMsg] = useState(null),
    [done, setDone] = useState(false),
    [nonce, setNonce] = useState(0),
    [hint, setHint] = useState(false),
    failed = useRef(false),
    skip = useRef([]),
    tm = useRef(),
    sent = useRef(false);
  const load = async () => {
    clearTimeout(tm.current);
    setMsg(null);
    setDone(false);
    setHint(false);
    failed.current = false;
    sent.current = false;
    const x = await call('nextPuzzle', { skip: skip.current });
    if (!x) return setP(null);
    skip.current = [...skip.current, x.id].slice(-60);
    setP(x);
    if (x.kind === 'mine') setSt({ fen: x.fen, last: x.prev, k: 0, side: turnOf(x.fen), ready: true });
    else {
      setSt({ fen: x.fen, last: null, k: 0, side: turnOf(x.fen) === 'w' ? 'b' : 'w', ready: false });
      tm.current = setTimeout(
        () => setSt((s) => ({ ...s, fen: play(x.fen, x.moves[0]).fen, last: x.moves[0], k: 1, ready: true })),
        700,
      );
    }
  };
  useEffect(() => {
    load();
    return () => clearTimeout(tm.current);
  }, []);
  if (p === undefined || (p && !st)) return <p class="center dim">Loading…</p>;
  if (p === null) return <p class="center">No more puzzles near your level right now.</p>;
  const report = (ok) => {
    if (sent.current) return;
    sent.current = true;
    call('puzzleAnswer', { kind: p.kind, id: p.id, ok }).catch(() => {});
  };
  const finish = (ok) => {
    report(ok);
    setDone(true);
    setMsg(ok ? { kind: 'good', t: 'Solved!' } : { kind: '', t: 'Finished. This one will come back on another day.' });
  };
  const onMove = (uci) => {
    const r = play(st.fen, uci),
      want = p.moves[st.k],
      right = uci === want || r.mate || p.okMoves?.includes(uci);
    if (!right) {
      failed.current = true;
      report(false);
      setNonce((n) => n + 1);
      setMsg({ kind: 'bad', t: `${r.san} is not the move. Try again, or look at the solution.` });
      return;
    }
    setMsg(null);
    setHint(false);
    const k = st.k + 1;
    if (k >= p.moves.length || r.mate) {
      setSt({ ...st, fen: r.fen, last: uci, k, ready: false });
      finish(!failed.current);
      return;
    }
    setMsg({ kind: 'good', t: 'Correct. Keep going…' });
    setSt({ ...st, fen: r.fen, last: uci, k, ready: false });
    tm.current = setTimeout(
      () => setSt((s) => ({ ...s, fen: play(r.fen, p.moves[k]).fen, last: p.moves[k], k: k + 1, ready: true })),
      550,
    );
  };
  const solution = () => {
    failed.current = true;
    report(false);
    let { fen, k } = st;
    const step = () => {
      if (k >= p.moves.length) {
        finish(false);
        return;
      }
      const u = p.moves[k];
      fen = play(fen, u).fen;
      k++;
      setSt((s) => ({ ...s, fen, last: u, k, ready: false }));
      tm.current = setTimeout(step, 900);
    };
    setMsg({ t: 'Showing the solution…' });
    step();
  };
  return (
    <Split
      board={
        <Board
          fen={st.fen}
          side={st.side}
          last={st.last}
          nonce={nonce}
          onMove={st.ready && !done ? onMove : null}
          shapes={hint && st.ready ? [{ from: p.moves[st.k].slice(0, 2), brush: 'green' }] : []}
        />
      }
      strip={
        <div class="strip">
          <b>{sideName(st.side)} to move</b>
          {p.rating && <> · rated {p.rating}</>}
          {p.repeat && <span class="chip">Repeat</span>}
          {p.title && <> · {p.title}</>}
        </div>
      }
    >
      <h2>Find the best move</h2>
      {!done && (
        <p class="dim">
          {p.repeat
            ? 'You missed this one before. Here it is again.'
            : TAGS[p.reason]
              ? `Picked for you because of your recent games: ${TAGS[p.reason].toLowerCase()}.`
              : 'Mixed practice near your level.'}
        </p>
      )}
      {msg && <Msg kind={msg.kind}>{msg.t}</Msg>}
      {!done ? (
        <div class="row">
          <button
            disabled={!st.ready || hint}
            onClick={() => {
              failed.current = true;
              setHint(true);
            }}
          >
            Hint
          </button>
          <button disabled={!st.ready} onClick={solution}>
            Show solution
          </button>
        </div>
      ) : (
        <>
          <div class="tags">
            {p.themes
              .filter(themeName)
              .slice(0, 5)
              .map((t) => (
                <span class="chip" key={t}>
                  {themeName(t)}
                </span>
              ))}
          </div>
          <Go onClick={load}>Next puzzle</Go>
          {p.url && (
            <p>
              <button class="link" onClick={() => call('openPuzzle', { url: p.url })}>
                See the original game on Lichess
              </button>
            </p>
          )}
        </>
      )}
    </Split>
  );
}

export function DrillRun({ rep, first }) {
  const [d, setD] = useState(undefined),
    [st, setSt] = useState(null),
    [msg, setMsg] = useState(null),
    [nonce, setNonce] = useState(0),
    skip = useRef([]),
    tm = useRef(),
    errs = useRef(0),
    id0 = useRef(first);
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const begin = (x, guided) => {
    clearTimeout(tm.current);
    errs.current = 0;
    setMsg(null);
    setSt({ fen: START, last: null, k: 0, guided, help: false, done: false });
  };
  const load = async () => {
    const x = await call('nextDrill', { skip: skip.current, rep, id: id0.current });
    id0.current = null;
    if (!x) return setD(null);
    skip.current = [...skip.current, x.id].slice(-10);
    setD(x);
    begin(x, x.mode === 'learn');
  };
  useEffect(() => {
    load();
    return () => clearTimeout(tm.current);
  }, []);
  const mine = st && d && turnOf(st.fen) === d.side;
  useEffect(() => {
    // opponent replies automatically
    if (!d || !st || st.done || mine || st.k >= d.moves.length) return;
    tm.current = setTimeout(
      () =>
        setSt((s) => {
          const r = sanPlay(s.fen, d.moves[s.k]);
          return { ...s, fen: r.fen, last: r.uci, k: s.k + 1, help: false };
        }),
      500,
    );
    return () => clearTimeout(tm.current);
  }, [st, d]);
  if (d === undefined) return <p class="center dim">Loading…</p>;
  if (!d) return <p class="center">No opening lines to practise yet.</p>;
  const want = mine && !st.done && st.k < d.moves.length ? sanPlay(st.fen, d.moves[st.k]) : null;
  const onMove = (uci) => {
    if (uci !== want.uci) {
      errs.current++;
      setNonce((n) => n + 1);
      setSt({ ...st, help: true });
      setMsg({ kind: 'bad', t: `In this line the move is ${d.moves[st.k]} (green arrow).` });
      return;
    }
    setMsg(null);
    const k = st.k + 1,
      end = k >= d.moves.length;
    setSt({ ...st, fen: want.fen, last: uci, k, help: false, done: end });
    if (end) {
      if (st.guided) setMsg({ kind: 'good', t: 'Now play it again from memory.' });
      else {
        const ok = errs.current === 0;
        call('drillAnswer', { id: d.id, ok });
        setMsg(
          ok
            ? { kind: 'good', t: 'Perfect. You will see this line again after a longer break.' }
            : { t: 'Line finished. It comes back tomorrow so it sticks.' },
        );
      }
    }
  };
  return (
    <Split
      board={
        <Board
          fen={st.fen}
          side={d.side}
          last={st.last}
          nonce={nonce}
          onMove={want ? onMove : null}
          shapes={want && (st.guided || st.help) ? [arrow(want.uci, 'green')] : []}
        />
      }
      strip={
        <div class="strip">
          <b>{d.repName}</b> · you are {sideName(d.side)}
          <span class="chip">
            {d.mode === 'learn' ? 'New line' : d.mode === 'review' ? 'Review' : 'Extra practice'}
          </span>
        </div>
      }
    >
      <h2>{d.name}</h2>
      <p class="dim">
        {st.guided
          ? 'Follow the green arrows to see the line.'
          : 'Play your moves from memory. The other side answers by itself.'}
      </p>
      <div class="line static">
        {d.moves.slice(0, st.k).map((s, i) => (
          <span key={i}>
            {i % 2 === 0 && <span class="dim">{i / 2 + 1}. </span>}
            {s}
          </span>
        ))}
      </div>
      {msg && <Msg kind={msg.kind}>{msg.t}</Msg>}
      {st.done ? (
        <Go key={String(st.guided)} onClick={() => (st.guided ? begin(d, false) : load())}>
          {st.guided ? 'Play from memory' : 'Next line'}
        </Go>
      ) : (
        !st.guided && (
          <div class="row">
            <button
              onClick={() => {
                errs.current++;
                setSt({ ...st, help: true });
              }}
              disabled={!want || st.help}
            >
              Show the move
            </button>
          </div>
        )
      )}
      <p class="fine">Moves come from the public-domain Lichess openings list and were checked with Stockfish.</p>
    </Split>
  );
}
import { Chess } from 'chess.js';
const sanPlay = (fen, san) => {
  const c = new Chess(fen),
    m = c.move(san);
  return { fen: c.fen(), uci: m.from + m.to + (m.promotion || ''), move: m };
};

/** The opening position where the user goes wrong most often. */
export function Spot({ o }) {
  const w = o.worst,
    side = turnOf(w.fen),
    [bad, good] = [w.san, w.best].map((s) => sanPlay(w.fen, s));
  return (
    <Split board={<Board fen={w.fen} side={side} shapes={[arrow(bad.uci, 'red'), arrow(good.uci, 'green')]} />}>
      <h2>{o.name}</h2>
      <p class="dim">
        You are {sideName(side)}.{' '}
        {w.n > 1 ? `You played the same move here in ${w.n} games.` : 'This happened in one of your games.'}
      </p>
      <div class="moves2">
        <div>
          <span class="lab">
            <i class="dot red" />
            You played
          </span>
          <b>{w.san}</b>
          <span class="dim">{inWords(bad.move)}</span>
        </div>
        <div>
          <span class="lab">
            <i class="dot green" />
            Stockfish prefers
          </span>
          <b>{w.best}</b>
          <span class="dim">{inWords(good.move)}</span>
        </div>
      </div>
      <p>
        {w.n > 1 ? 'On average it' : 'It'} lowered your winning chances by {w.loss} percentage points, by Stockfish's
        count.
      </p>
    </Split>
  );
}
