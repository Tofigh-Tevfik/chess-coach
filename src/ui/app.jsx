import { Component, render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { call, TAGS, ago, mins, plural } from './lib.js';
import { Mistake, PuzzleRun, DrillRun, Spot, Msg } from './train.jsx';
import { Icon } from './icons.jsx';
import { RatingChart, HBars, WeekBars } from './charts.jsx';

const STEP = {
  review: { title: 'Review your mistakes', icon: 'review' },
  opening: { title: 'Practise your opening', icon: 'opening' },
  puzzles: { title: 'Solve puzzles', icon: 'puzzles' },
  games: { title: 'Play on chess.com', icon: 'play' },
};
const goal = (t) =>
  t.type === 'review'
    ? plural(t.target, 'mistake')
    : t.type === 'games'
      ? plural(t.target, 'game')
      : plural(t.target, 'minute');
const got = (t) =>
  t.type === 'review' || t.type === 'games'
    ? `${Math.min(t.done, t.target)} of ${t.target}`
    : t.done >= t.target
      ? 'Time reached'
      : `${mins(t.target - t.done)} left`;
const isDone = (t) => t.skipped || t.done >= t.target;

function useHome() {
  const [h, setH] = useState(null),
    [err, setErr] = useState(null);
  const load = () =>
    call('home').then(
      (x) => {
        setErr(null);
        setH(x);
      },
      (e) => setErr(e.message),
    );
  useEffect(() => {
    load();
    const off = window.coach.onEvent(load),
      t = setInterval(load, 60000),
      plan = (e) => setH((x) => x && !x.setup && { ...x, plan: e.detail }); // the timer sends only the plan
    addEventListener('plan', plan);
    return () => {
      off();
      clearInterval(t);
      removeEventListener('plan', plan);
    };
  }, []);
  return { h, setH, load, err };
}

function Setup({ onDone, initial = {}, onCancel }) {
  const [u, setU] = useState(initial.username || ''),
    [m, setM] = useState(initial.minutes || 30),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false),
    name = useRef();
  useEffect(() => name.current.focus(), []);
  const go = async (e) => {
    e.preventDefault();
    if (!u.trim()) return setErr('Please type your chess.com username.');
    setBusy(true);
    setErr('');
    try {
      onDone(await call('setup', { username: u, minutes: m }));
    } catch (x) {
      setErr(x.message);
      setBusy(false);
    }
  };
  return (
    <div class="setup">
      <form class="card" onSubmit={go}>
        <div class="logo">♞</div>
        <h1>{onCancel ? 'Change player' : 'Welcome to Chess Coach'}</h1>
        <p class="dim">
          {onCancel
            ? 'Every player has their own games and progress. Switch back at any time to continue where you left off.'
            : 'Two quick questions and you are ready.'}
        </p>
        <label for="u">Your chess.com username</label>
        <input
          id="u"
          ref={name}
          value={u}
          onInput={(e) => setU(e.target.value)}
          autocomplete="off"
          spellcheck={false}
          disabled={busy}
          aria-invalid={!!err}
        />
        <p class="fine">Only your public username. This app never asks for a password.</p>
        <label>Minutes a day</label>
        <div class="pills">
          {[15, 30, 45, 60, 90].map((x) => (
            <button type="button" key={x} aria-pressed={m === x} onClick={() => setM(x)}>
              {x}
            </button>
          ))}
          <input
            type="number"
            min="5"
            max="240"
            aria-label="Other number of minutes"
            value={m}
            onInput={(e) => setM(+e.target.value)}
          />
        </div>
        {err && <Msg kind="bad">{err}</Msg>}
        <div class="row">
          {onCancel && (
            <button type="button" onClick={onCancel}>
              Cancel
            </button>
          )}
          <button class="primary" disabled={busy}>
            {busy ? 'Looking you up…' : onCancel ? 'Save' : 'Get started'}
          </button>
        </div>
      </form>
    </div>
  );
}

function syncText({ sync: s, games: a, firstLoadDone, engineError }) {
  if (s.state === 'loading')
    return firstLoadDone
      ? 'Checking for new games…'
      : `Loading your last 50 games…${s.count ? ` ${s.count} so far` : ''}`;
  const at = s.last ? new Date(s.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null,
    news = s.added === undefined ? '' : s.added ? `, ${plural(s.added, 'new game')} found` : ', no new games',
    checked = at && !s.error ? ` · Checked at ${at}${news}` : '';
  if (!a.total) return firstLoadDone ? `No finished games found yet${checked}` : '';
  if (a.pending)
    return `${engineError ? 'Waiting to analyze' : 'Analyzing your games in the background'}: ${a.analysed} of ${a.total} done`;
  const failed = a.total - a.analysed;
  return (
    (failed
      ? `${a.analysed} of ${a.total} games analyzed, ${failed} could not be read`
      : `All ${plural(a.total, 'game')} analyzed`) + checked
  );
}
function SyncBar({ h }) {
  const s = h.sync,
    a = h.games;
  return (
    <div class="sync">
      {s.error && s.state !== 'loading' && (
        <Msg kind="bad">
          {s.error.message}
          {a.total > 0 && s.error.code === 'offline' ? ' You can still train with what is already here.' : ''}
        </Msg>
      )}
      {h.engineError && (
        <Msg kind="bad">
          Stockfish, the chess engine, could not start, so new games are not analyzed. Your antivirus may have blocked
          it. Installing Chess Coach again puts it back, and your progress is kept.
        </Msg>
      )}
      <div class="syncrow">
        <span role="status">{syncText(h)}</span>
        <button onClick={() => call('check')} disabled={s.state === 'loading'}>
          Check now
        </button>
      </div>
      {a.pending > 0 && s.state !== 'loading' && (
        <div class="pbar">
          <div style={{ width: (a.analysed / a.total) * 100 + '%' }} />
        </div>
      )}
    </div>
  );
}
const RECOVERED = {
  backup: 'Your saved data was damaged, so the latest daily copy was put back. Anything after that copy is missing.',
  fresh: 'Your saved data was damaged and could not be read. Chess Coach started again and is loading your games.',
};
/** "Today: 3 mistakes reviewed, 12 puzzles (9 solved), 1 game played" */
const todayText = (d) =>
  [
    d.reviewed && `${plural(d.reviewed, 'mistake')} reviewed`,
    d.lines && `${plural(d.lines, 'opening line')} practised`,
    d.puzzles && `${plural(d.puzzles, 'puzzle')} tried, ${d.solved} solved first time`,
    d.games && `${plural(d.games, 'game')} played`,
  ]
    .filter(Boolean)
    .join(' · ');

function Home({ h, start }) {
  const p = h.plan,
    left = p.tasks.filter((t) => !isDone(t)),
    est = Math.round(left.reduce((s, t) => s + t.est * Math.max(0, 1 - t.done / t.target), 0)),
    begun = p.tasks.some((t) => t.done > 0);
  return (
    <div class="page narrow">
      <header class="top">
        <div>
          <h1>{p.complete ? 'All done for today' : "Today's plan"}</h1>
          <p class="dim">
            {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
          </p>
        </div>
        <div class="stats">
          <div>
            <b>{h.rating ?? '–'}</b>
            <span>{h.rating ? `${h.ratingClass} rating` : 'No rating yet'}</span>
          </div>
          <div>
            <b>{h.streak}</b>
            <span>day streak</span>
          </div>
        </div>
      </header>
      {h.recovered && <Msg kind="bad">{RECOVERED[h.recovered]}</Msg>}
      {p.notes?.map((n) => (
        <Msg key={n}>{n}</Msg>
      ))}
      <div class="card plan">
        {p.tasks.map((t) => (
          <button class={'task' + (isDone(t) ? ' done' : '')} key={t.type} onClick={() => start(t.type)}>
            <span class="tick" aria-hidden="true">
              <Icon n={isDone(t) ? 'check' : STEP[t.type].icon} />
            </span>
            <span class="tt">
              <b>{STEP[t.type].title}</b>
              <span class="dim">
                {goal(t)}
                {t.type !== 'opening' && t.type !== 'puzzles' ? ` · about ${t.est} min` : ''}
              </span>
            </span>
            <span class="dim">
              {t.skipped && t.done < t.target ? 'Skipped' : t.done > 0 || isDone(t) ? got(t) : ''}
            </span>
          </button>
        ))}
      </div>
      {p.complete ? (
        <Msg kind="good">
          Great work. Come back tomorrow for the next plan. You can still practise anything from the menu.
        </Msg>
      ) : (
        <button class="primary big" onClick={() => start()}>
          {begun ? 'Continue' : 'Start'}
          <small>about {Math.max(1, est)} min left</small>
        </button>
      )}
      {todayText(h.didToday) && <p class="dim today">Today: {todayText(h.didToday)}</p>}
      {h.firstLoadDone && h.games.total === 0 && !h.sync.error && (
        <Msg>
          No finished games on this chess.com account yet. Play one and it will show up here. Puzzles and openings
          already work.
        </Msg>
      )}
      <SyncBar h={h} />
    </div>
  );
}

/** Counts training time only while the window is visible and the user is active. */
function useTicker(type, on) {
  useEffect(() => {
    if (!on) return;
    let last = Date.now(),
      prev = Date.now();
    const act = () => {
      last = Date.now();
    };
    const ev = ['pointermove', 'pointerdown', 'keydown'];
    ev.forEach((e) => addEventListener(e, act));
    const t = setInterval(() => {
      const n = Date.now(),
        s = (n - prev) / 1000;
      prev = n;
      if (!document.hidden && n - last < 90000)
        call('tick', { type, seconds: s })
          .then((p) => dispatchEvent(new CustomEvent('plan', { detail: p })))
          .catch(() => {});
    }, 2000);
    return () => {
      clearInterval(t);
      ev.forEach((e) => removeEventListener(e, act));
    };
  }, [type, on]);
}
function ReviewStep({ h, then }) {
  const [m, setM] = useState(undefined),
    seen = useRef([]);
  const load = async () => {
    const [x] = await call('mistakes', { limit: 1, skip: seen.current });
    if (x) seen.current.push(x.id);
    setM(x || null);
  };
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (m === null) load();
  }, [h.games.analysed]);
  if (m === undefined) return <p class="center dim">Loading…</p>;
  if (!m)
    return (
      <div class="center">
        {h.engineError ? (
          <>
            <h2>Your games can't be analyzed right now</h2>
            <p class="dim">
              Stockfish, the chess engine, could not start. Your antivirus may have blocked it. Install Chess Coach
              again to put it back; your progress is kept. You can skip this step for now.
            </p>
          </>
        ) : h.games.pending || h.sync.state === 'loading' ? (
          <>
            <div class="spin" />
            <h2>Stockfish is looking at your newest game</h2>
            <p class="dim">
              Your first mistake to review appears here in about half a minute. You can also skip to the next step and
              come back.
            </p>
          </>
        ) : (
          <>
            <h2>Nothing left to review</h2>
            <p class="dim">
              {h.games.analysed
                ? 'You have seen every mistake from your analyzed games. Play a new game to get more.'
                : 'Play a game on chess.com and your mistakes will show up here.'}
            </p>
            {then && (
              <button class="primary" onClick={then.go}>
                {then.label}
              </button>
            )}
          </>
        )}
      </div>
    );
  return <Mistake key={m.id} m={m} onNext={load} nextLabel="Next mistake" then={then} />;
}
function GamesStep({ h, t }) {
  const s = h.sync;
  useEffect(() => {
    const i = setInterval(() => call('check'), 120000);
    return () => clearInterval(i);
  }, []);
  return (
    <div class="center">
      <span class="bigicon">
        <Icon n={t.done >= t.target ? 'check' : 'play'} size={44} />
      </span>
      <h2>{t.done >= t.target ? 'Games played. Nice!' : `Play ${plural(t.target, 'game')} on chess.com`}</h2>
      <p class="dim">
        Each game is ticked off by itself once it is finished. chess.com can take a few minutes to publish it. Chess
        Coach never looks at a game while you are playing.
      </p>
      <p class="count">
        {Math.min(t.done, t.target)} of {t.target} played today
      </p>
      <div class="row mid">
        <button class="primary" onClick={() => call('openChess')}>
          Open chess.com
        </button>
        <button onClick={() => call('check')} disabled={s.state === 'loading'}>
          Check now
        </button>
      </div>
      {s.error && s.state !== 'loading' ? (
        <Msg kind="bad">{s.error.message}</Msg>
      ) : (
        <p class="dim" role="status">
          {syncText(h)}
        </p>
      )}
    </div>
  );
}
function Session({ h, first, exit, reload }) {
  const [type, setType] = useState(first),
    plan = h.plan,
    t = plan.tasks.find((x) => x.type === type), // missing once a new day brings another plan
    next = plan.tasks.find((x) => x.type !== type && !isDone(x));
  useTicker(type, type === 'opening' || type === 'puzzles');
  const go = () => (next ? setType(next.type) : exit());
  const skip = async () => {
    await call('skipTask', { type });
    await reload();
    go();
  };
  const then = t && isDone(t) ? { label: next ? `Next: ${STEP[next.type].title}` : 'Finish', go } : null;
  return (
    <div class="session">
      <header class="sbar">
        <button onClick={exit}>← Home</button>
        <ol class="steps">
          {plan.tasks.map((x) => (
            <li key={x.type} class={(x.type === type ? 'cur' : '') + (isDone(x) ? ' ok' : '')}>
              <button onClick={() => setType(x.type)} aria-current={x.type === type ? 'step' : undefined}>
                {isDone(x) && <Icon n="check" size={15} />}
                {STEP[x.type].title}
              </button>
            </li>
          ))}
        </ol>
        {t && (
          <span class="timer" role="timer">
            {got(t)}
          </span>
        )}
        {t && !isDone(t) && <button onClick={skip}>Skip step</button>}
      </header>
      {!t && (
        <div class="donebar" role="status">
          <span>There is a new plan for today. You can finish this one first.</span>
          <button class="primary" onClick={exit}>
            See today's plan
          </button>
        </div>
      )}
      {then && type !== 'review' && (
        <div class="donebar" role="status">
          <span>
            {t.skipped && t.done < t.target ? 'Step skipped.' : 'Step complete.'}{' '}
            {type !== 'games' && 'You can keep going, or move on.'}
          </span>
          <button class="primary" onClick={go}>
            {then.label}
          </button>
        </div>
      )}
      <div class="body" key={type}>
        {type === 'review' ? (
          <ReviewStep h={h} then={then} />
        ) : type === 'opening' ? (
          <DrillRun />
        ) : type === 'puzzles' ? (
          <PuzzleRun />
        ) : (
          t && <GamesStep h={h} t={t} />
        )}
      </div>
    </div>
  );
}
/** Free practice from the menu. It counts towards today's plan too. */
function PuzzleTab({ h }) {
  useTicker('puzzles', true);
  const t = h.plan.tasks.find((x) => x.type === 'puzzles');
  return (
    <div class="session">
      <header class="sbar">
        <b>Puzzle practice</b>
        <span class="dim">Your level: {h.puzzleLevel}</span>
        <span class="sp" />
        {t && <span class="dim">{t.done >= t.target ? "Today's puzzle time is done" : `Today's plan: ${got(t)}`}</span>}
      </header>
      <div class="body">
        <PuzzleRun />
      </div>
    </div>
  );
}

const RES = { win: 'Won', loss: 'Lost', draw: 'Draw' };
function Games({ h }) {
  const [gs, setGs] = useState(null),
    [sel, setSel] = useState(null),
    [ms, setMs] = useState([]),
    [i, setI] = useState(0);
  useEffect(() => {
    call('games').then(setGs);
  }, [h.games.analysed, h.games.total]);
  const open = async (g) => {
    setMs(await call('mistakes', { game: g.id }));
    setI(0);
    setSel(g);
  };
  if (sel)
    return (
      <div class="session">
        <header class="sbar">
          <button
            onClick={() => {
              setSel(null);
              call('games').then(setGs);
            }}
          >
            ← My games
          </button>
          <b>vs {sel.opp}</b>
          <span class="dim name">{sel.opening}</span>
          <span class="sp" />
          <div class="pick">
            {ms.map((m, k) => (
              <button key={m.id} aria-pressed={k === i} onClick={() => setI(k)}>
                Mistake {k + 1}
              </button>
            ))}
          </div>
          <button onClick={() => call('openChess', { url: sel.url })}>Open on chess.com</button>
        </header>
        <div class="body">
          {ms.length ? (
            <Mistake
              key={ms[i].id + i}
              m={ms[i]}
              startRevealed={!!ms[i].seen}
              onNext={i + 1 < ms.length ? () => setI(i + 1) : null}
            />
          ) : (
            <p class="center">No big mistakes found in this game. Well played!</p>
          )}
        </div>
      </div>
    );
  return (
    <div class="page">
      <h1>My games</h1>
      <SyncBar h={h} />
      {!gs ? null : !gs.length ? (
        <p class="dim">No finished games yet.</p>
      ) : (
        <table class="games">
          <thead>
            <tr>
              <th>Result</th>
              <th>Opponent</th>
              <th>Opening</th>
              <th>Type</th>
              <th>When</th>
              <th>Mistakes</th>
            </tr>
          </thead>
          <tbody>
            {gs.map((g) => (
              <tr key={g.id}>
                <td>
                  <span class={'res ' + g.result}>{RES[g.result]}</span>
                </td>
                <td>
                  {g.opp} <span class="dim">({g.opp_rating})</span>
                </td>
                <td>{g.opening}</td>
                <td>{g.time_class}</td>
                <td>{ago(g.end_time * 1000)}</td>
                <td>
                  {g.status === 0 ? (
                    <span class="dim">Waiting</span>
                  ) : g.status === 2 ? (
                    <span class="dim">Could not analyze</span>
                  ) : g.mistakes ? (
                    <button onClick={() => open(g)}>
                      {g.seen >= g.mistakes ? 'Look again' : `Review ${g.mistakes}`}
                    </button>
                  ) : (
                    <span class="dim">None big</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
const SLOT = { w: 'When you play White', e4: 'As Black against 1.e4', d4: 'As Black against 1.d4' };
function Openings({ h }) {
  const [o, setO] = useState(null),
    [drill, setDrill] = useState(null),
    [spot, setSpot] = useState(null),
    [note, setNote] = useState({});
  const load = () => call('openings').then(setO);
  useEffect(() => {
    load();
  }, [h.games.total, h.games.analysed]);
  useTicker('opening', !!drill);
  if (spot)
    return (
      <div class="session">
        <header class="sbar">
          <button onClick={() => setSpot(null)}>← Openings</button>
          <b>Where it goes wrong most often</b>
        </header>
        <div class="body">
          <Spot o={spot} />
        </div>
      </div>
    );
  if (drill)
    return (
      <div class="session">
        <header class="sbar">
          <button
            onClick={() => {
              setDrill(null);
              load();
            }}
          >
            ← Openings
          </button>
          <b>Opening practice</b>
        </header>
        <div class="body">
          <DrillRun rep={drill.rep} first={drill.id} />
        </div>
      </div>
    );
  if (!o) return null;
  const lesson = async (r, i) => {
    setNote({ [r.slot]: 'Checking the link…' });
    try {
      const x = await call('openLesson', { rep: r.id, index: i });
      setNote({
        [r.slot]:
          x.error ||
          (x.replaced ? `That link did not answer, so "${x.title}" was opened instead.` : 'Opened in your browser.'),
      });
    } catch (e) {
      setNote({ [r.slot]: e.message });
    }
  };
  return (
    <div class="page">
      <h1>Openings</h1>
      <p class="dim">One opening for each situation is enough. Watch one lesson, then drill the moves.</p>
      <div class="cards">
        {o.recs.map((r) => {
          const known = r.lines.filter((l) => l.box >= 2).length;
          return (
            <section class="card" key={r.slot}>
              <span class="over">{SLOT[r.slot]}</span>
              <h2>{r.name}</h2>
              <p>{r.reason}</p>
              <p class="dim">
                {known} of {r.lines.length} lines learned
              </p>
              <div class="pbar">
                <div style={{ width: (known / r.lines.length) * 100 + '%' }} />
              </div>
              <button class="primary" onClick={() => setDrill({ rep: r.id })}>
                Practise
              </button>
              <h3>Free lessons</h3>
              <ul class="lessons">
                {r.lessons.map((l, i) => (
                  <li key={l.url}>
                    <button class="link" onClick={() => lesson(r, i)}>
                      {l.title}
                    </button>
                    <span class="dim">
                      {l.kind === 'video' ? 'Video' : 'Reading'} · {l.by}
                    </span>
                  </li>
                ))}
              </ul>
              {note[r.slot] && (
                <p class="fine" role="status">
                  {note[r.slot]}
                </p>
              )}
              <details>
                <summary>See all lines</summary>
                <ul class="lessons">
                  {r.lines.map((l) => (
                    <li key={l.id}>
                      <button class="link" onClick={() => setDrill({ rep: r.id, id: l.id })}>
                        {l.name}
                      </button>
                      <span class="dim">{l.moves.map((m, i) => (i % 2 ? m : `${i / 2 + 1}.${m}`)).join(' ')}</span>
                    </li>
                  ))}
                </ul>
              </details>
              <label class="sel">
                Prefer another?{' '}
                <select
                  value={r.id}
                  onChange={async (e) => {
                    await call('settings', { opening: { [r.slot]: e.target.value } });
                    load();
                  }}
                >
                  {r.options.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </select>
              </label>
            </section>
          );
        })}
      </div>
      <h2>What you play now</h2>
      {!o.mine.length ? (
        <p class="dim">Your openings show up here once your games are loaded.</p>
      ) : (
        <table class="games">
          <thead>
            <tr>
              <th>Opening</th>
              <th>Side</th>
              <th>Games</th>
              <th>Score</th>
              <th>Where it goes wrong most often</th>
            </tr>
          </thead>
          <tbody>
            {o.mine.slice(0, 15).map((m) => (
              <tr key={m.side + m.name}>
                <td>{m.name}</td>
                <td>{m.side === 'w' ? 'White' : 'Black'}</td>
                <td>{m.games}</td>
                <td>{m.score}%</td>
                <td>
                  {m.worst ? (
                    <>
                      {m.worst.n > 1 ? `${m.worst.n} times` : 'Once'} you played <b>{m.worst.san}</b>. Stockfish prefers{' '}
                      <b>{m.worst.best}</b>.{' '}
                      <button class="link" onClick={() => setSpot(m)}>
                        Show me
                      </button>
                    </>
                  ) : (
                    <span class="dim">{m.analysed ? 'No clear opening mistake found' : 'Not analyzed yet'}</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
function Progress({ h }) {
  const [p, setP] = useState(null);
  useEffect(() => {
    call('progress').then(setP);
  }, [h]);
  if (!p) return null;
  const w = p.weeks.at(-1),
    rows = [...p.patterns].sort((a, b) => b.recent - a.recent),
    first = p.rating[0]?.r,
    last = p.rating.at(-1)?.r;
  return (
    <div class="page">
      <h1>Progress</h1>
      <div class="tiles">
        <div class="card">
          <span>Rating{p.cls ? ` (${p.cls})` : ''}</span>
          <b>{h.rating ?? '–'}</b>
          {first && p.rating.length > 1 && (
            <em>
              {last >= first ? '+' : ''}
              {last - first} over {p.rating.length} rated games
            </em>
          )}
        </div>
        <div class="card">
          <span>Streak</span>
          <b>{plural(p.streak, 'day')}</b>
          <em>A day counts once you finish one task</em>
        </div>
        <div class="card">
          <span>Puzzles this week</span>
          <b>{w.tries ? Math.round((100 * w.ok) / w.tries) + '%' : '–'}</b>
          <em>{w.tries ? `${w.ok} of ${w.tries} solved first try` : 'None tried yet'}</em>
        </div>
        <div class="card">
          <span>Games this week</span>
          <b>{w.games}</b>
          <em>{w.games ? `${w.wins} won` : 'None yet'}</em>
        </div>
      </div>
      <section class="card">
        <h2>Rating</h2>
        <RatingChart data={p.rating} />
      </section>
      <section class="card">
        <h2>Your most common mistakes</h2>
        <p class="dim">
          Counted in the biggest mistakes of your last {plural(p.recentGames, 'analyzed game')}
          {rows[0]?.older !== null && p.recentGames ? ', compared with the 20 before that' : ''}. One mistake can count
          in two rows.
        </p>
        {p.recentGames ? (
          <HBars rows={rows} unit="mistakes" />
        ) : (
          <p class="dim">Appears after your first analyzed game.</p>
        )}
      </section>
      <section class="card">
        <h2>Puzzle success by week</h2>
        <WeekBars weeks={p.weeks} />
        <p class="dim">
          Your puzzle level is {p.puzzleLevel}. {plural(p.repeats, 'position')} waiting to be repeated.
        </p>
      </section>
      <section class="card">
        <h2>Last four weeks</h2>
        <div class="cal">
          {p.days.map((d) => (
            <span
              key={d.day}
              class={d.state}
              title={`${d.day}: ${{ none: 'no training', some: 'some tasks done', full: 'plan completed' }[d.state]}`}
            />
          ))}
        </div>
        <p class="fine">
          <i class="key full" /> Plan completed <i class="key some" /> Some tasks done <i class="key none" /> No
          training
        </p>
      </section>
    </div>
  );
}
function Settings({ h, setH }) {
  const [m, setM] = useState(h.minutes),
    [ch, setCh] = useState(false),
    [saved, setSaved] = useState(false);
  if (ch)
    return (
      <Setup
        initial={{ username: h.username, minutes: h.minutes }}
        onDone={(x) => {
          setH(x);
          setCh(false);
        }}
        onCancel={() => setCh(false)}
      />
    );
  return (
    <div class="page narrow">
      <h1>Settings</h1>
      <section class="card form">
        <label for="min">Minutes a day</label>
        <div class="row">
          <input
            id="min"
            type="number"
            min="5"
            max="240"
            value={m}
            onInput={(e) => {
              setM(+e.target.value);
              setSaved(false);
            }}
          />
          <button
            onClick={async () => {
              const x = await call('settings', { minutes: m });
              setH(x);
              setM(x.minutes);
              setSaved(true);
            }}
          >
            Save
          </button>
          {saved && <span class="dim">Saved. If you already started today, it counts from tomorrow.</span>}
        </div>
        <label>Look</label>
        <div class="pills">
          {[
            ['dark', 'Dark'],
            ['light', 'Light'],
          ].map(([k, n]) => (
            <button
              key={k}
              aria-pressed={h.theme === k}
              onClick={async () => setH(await call('settings', { theme: k }))}
            >
              {n}
            </button>
          ))}
        </div>
        <label>Player</label>
        <div class="row">
          <span>{h.username}</span>
          <button onClick={() => setCh(true)}>Change</button>
        </div>
      </section>
      <section class="card">
        <h2>About</h2>
        <p class="dim">
          All your data stays on this PC. The app only reads your public, finished games from chess.com.
        </p>
        <p class="fine">
          Analysis: Stockfish (GPLv3). Puzzles and opening names: Lichess (CC0). Board: chessground (GPLv3). This app is
          not made or endorsed by chess.com or Lichess.
        </p>
      </section>
    </div>
  );
}
const NAV = [
  ['home', 'Today', 'today'],
  ['games', 'My games', 'games'],
  ['puzzles', 'Puzzles', 'puzzles'],
  ['openings', 'Openings', 'openings'],
  ['progress', 'Progress', 'progress'],
  ['settings', 'Settings', 'settings'],
];
/** Shown instead of an empty window if a screen ever fails. */
class Safe extends Component {
  componentDidCatch(e) {
    console.error(e);
    this.setState({ broken: true });
  }
  render({ children }, { broken }) {
    return broken ? <Oops /> : children;
  }
}
const Oops = ({ text = 'Something went wrong on this screen. Your progress is saved.' }) => (
  <div class="center" role="alert">
    <h2>Sorry about that</h2>
    <p>{text}</p>
    <button class="primary" onClick={() => location.reload()}>
      Reload
    </button>
  </div>
);
function App() {
  const { h, setH, load: reload, err } = useHome(),
    [tab, setTab] = useState('home'),
    [ses, setSes] = useState(null);
  useEffect(() => {
    if (h) document.documentElement.dataset.theme = h.theme;
  }, [h?.theme]);
  if (!h) return err ? <Oops text={err} /> : null;
  if (h.setup)
    return (
      <Setup
        onDone={(x) => {
          setH(x);
          setTab('home');
        }}
      />
    );
  const start = (type) => setSes(type || h.plan.tasks.find((t) => !isDone(t))?.type || h.plan.tasks[0].type);
  if (ses)
    return (
      <main class="full">
        <Session
          h={h}
          first={ses}
          reload={reload}
          exit={() => {
            setSes(null);
            setTab('home');
            reload();
          }}
        />
      </main>
    );
  return (
    <div class="shell">
      <nav>
        <div class="brand">
          <span>♞</span> Chess Coach
        </div>
        {NAV.map(([k, n, i]) => (
          <button key={k} aria-current={tab === k ? 'page' : undefined} onClick={() => setTab(k)}>
            <Icon n={i} />
            {n}
          </button>
        ))}
        <div class="who">{h.username}</div>
      </nav>
      <main key={tab}>
        {tab === 'home' ? (
          <Home h={h} start={start} />
        ) : tab === 'games' ? (
          <Games h={h} />
        ) : tab === 'puzzles' ? (
          <PuzzleTab h={h} />
        ) : tab === 'openings' ? (
          <Openings h={h} />
        ) : tab === 'progress' ? (
          <Progress h={h} />
        ) : (
          <Settings h={h} setH={setH} />
        )}
      </main>
    </div>
  );
}
render(
  <Safe>
    <App />
  </Safe>,
  document.getElementById('app'),
);
