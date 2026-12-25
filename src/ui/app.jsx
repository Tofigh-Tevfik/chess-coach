import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.brown.css';
import 'chessground/assets/chessground.cburnett.css';
import './style.css';
import { call, TAGS, ago, mins, plural } from './lib.js';
import { Mistake, PuzzleRun, DrillRun, Msg } from './train.jsx';
import { RatingChart, HBars, WeekBars } from './charts.jsx';

const STEP = {
  review: { title: 'Review your mistakes', icon: '♞' },
  opening: { title: 'Practise your opening', icon: '♗' },
  puzzles: { title: 'Solve puzzles', icon: '♛' },
  games: { title: 'Play on chess.com', icon: '♟' },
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
  const [h, setH] = useState(null);
  const load = () =>
    call('home')
      .then(setH)
      .catch(() => {});
  useEffect(() => {
    load();
    const off = window.coach.onEvent(load);
    const t = setInterval(load, 60000);
    return () => {
      off();
      clearInterval(t);
    };
  }, []);
  return [h, setH, load];
}

function Setup({ onDone, initial = {}, onCancel }) {
  const [u, setU] = useState(initial.username || ''),
    [m, setM] = useState(initial.minutes || 30),
    [err, setErr] = useState(''),
    [busy, setBusy] = useState(false);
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
            ? 'This replaces the games and progress saved for the current player.'
            : 'Two quick questions and you are ready.'}
        </p>
        <label for="u">Your chess.com username</label>
        <input
          id="u"
          value={u}
          onInput={(e) => setU(e.target.value)}
          autofocus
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
            {busy ? 'Looking you up…' : 'Get started'}
          </button>
        </div>
      </form>
    </div>
  );
}

function SyncBar({ h }) {
  const s = h.sync,
    a = h.games;
  let text;
  if (s.state === 'loading')
    text = h.firstLoadDone
      ? 'Checking for new games…'
      : `Loading your last 50 games…${s.count ? ` ${s.count} so far` : ''}`;
  else if (a.pending) text = `Analyzing your games in the background: ${a.analysed} of ${a.total} done`;
  else if (h.firstLoadDone && !a.total) text = 'No finished games found yet.';
  else
    text = `All ${a.total} games analyzed${s.last ? ` · checked ${new Date(s.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}`;
  return (
    <div class="sync">
      {s.error && s.state !== 'loading' && (
        <Msg kind="bad">
          {s.error.message}
          {a.total > 0 && s.error.code === 'offline' ? ' You can still train with what is already here.' : ''}
        </Msg>
      )}
      <div class="syncrow">
        <span>{text}</span>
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
      {p.notes?.map((n) => (
        <Msg key={n}>{n}</Msg>
      ))}
      <div class="card plan">
        {p.tasks.map((t) => (
          <button class={'task' + (isDone(t) ? ' done' : '')} key={t.type} onClick={() => start(t.type)}>
            <span class="tick" aria-hidden="true">
              {isDone(t) ? '✓' : STEP[t.type].icon}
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
function ReviewStep({ h }) {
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
        {h.games.pending || h.sync.state === 'loading' ? (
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
              {h.games.total
                ? 'You have seen every mistake from your analyzed games. Play a new game to get more.'
                : 'Play a game on chess.com and your mistakes will show up here.'}
            </p>
          </>
        )}
      </div>
    );
  return <Mistake key={m.id} m={m} onNext={load} nextLabel="Next mistake" />;
}
function GamesStep({ t }) {
  const [note, setNote] = useState('');
  useEffect(() => {
    const i = setInterval(() => call('check'), 120000);
    return () => clearInterval(i);
  }, []);
  return (
    <div class="center">
      <div class="logo">♟</div>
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
        <button
          onClick={async () => {
            setNote('Checking…');
            await call('check');
            setNote('Checked. If your game is missing, it may appear in a few minutes.');
          }}
        >
          Check now
        </button>
      </div>
      {note && <p class="dim">{note}</p>}
    </div>
  );
}
function Session({ h, first, exit, reload }) {
  const [type, setType] = useState(first),
    [plan, setPlan] = useState(h.plan);
  useEffect(() => setPlan(h.plan), [h]);
  useEffect(() => {
    const f = (e) => setPlan(e.detail);
    addEventListener('plan', f);
    return () => removeEventListener('plan', f);
  }, []);
  const t = plan.tasks.find((x) => x.type === type),
    wasDone = useRef(isDone(t)),
    next = plan.tasks.find((x) => x.type !== type && !isDone(x));
  useTicker(type, type === 'opening' || type === 'puzzles');
  const go = () => {
    if (!next) return exit();
    wasDone.current = false;
    setType(next.type);
  };
  const skip = async () => {
    await call('skipTask', { type });
    reload();
    go();
  };
  return (
    <div class="session">
      <header class="sbar">
        <button onClick={exit}>← Home</button>
        <ol class="steps">
          {plan.tasks.map((x) => (
            <li key={x.type} class={(x.type === type ? 'cur' : '') + (isDone(x) ? ' ok' : '')}>
              <button onClick={() => setType(x.type)} aria-current={x.type === type ? 'step' : undefined}>
                {isDone(x) ? '✓ ' : ''}
                {STEP[x.type].title}
              </button>
            </li>
          ))}
        </ol>
        <span class="timer" role="timer">
          {got(t)}
        </span>
        {isDone(t) ? null : <button onClick={skip}>Skip step</button>}
      </header>
      {isDone(t) && (
        <div class="donebar" role="status">
          <span>
            {t.skipped && t.done < t.target ? 'Step skipped.' : 'Step complete.'}{' '}
            {type !== 'games' && 'You can keep going, or move on.'}
          </span>
          <button class="primary" onClick={go}>
            {next ? `Next: ${STEP[next.type].title}` : 'Finish'}
          </button>
        </div>
      )}
      <div class="body" key={type}>
        {type === 'review' ? (
          <ReviewStep h={h} />
        ) : type === 'opening' ? (
          <DrillRun />
        ) : type === 'puzzles' ? (
          <PuzzleRun />
        ) : (
          <GamesStep t={t} />
        )}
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
          <span class="dim">{sel.opening}</span>
          <span class="sp" />
          {ms.map((m, k) => (
            <button key={m.id} aria-pressed={k === i} onClick={() => setI(k)}>
              Mistake {k + 1}
            </button>
          ))}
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
function Openings() {
  const [o, setO] = useState(null),
    [drill, setDrill] = useState(null),
    [note, setNote] = useState({});
  const load = () => call('openings').then(setO);
  useEffect(() => {
    load();
  }, []);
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
                      <b>{m.worst.best}</b>.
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
  ['home', 'Today', '☀'],
  ['games', 'My games', '♜'],
  ['puzzles', 'Puzzles', '♛'],
  ['openings', 'Openings', '♗'],
  ['progress', 'Progress', '↗'],
  ['settings', 'Settings', '⚙'],
];
function App() {
  const [h, setH, reload] = useHome(),
    [tab, setTab] = useState('home'),
    [ses, setSes] = useState(null);
  useEffect(() => {
    if (h) document.documentElement.dataset.theme = h.theme;
  }, [h?.theme]);
  if (!h) return null;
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
            <span aria-hidden="true">{i}</span>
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
          <div class="session">
            <header class="sbar">
              <b>Puzzle practice</b>
              <span class="dim">Your level: {h.puzzleLevel}</span>
            </header>
            <div class="body">
              <PuzzleRun />
            </div>
          </div>
        ) : tab === 'openings' ? (
          <Openings />
        ) : tab === 'progress' ? (
          <Progress h={h} />
        ) : (
          <Settings h={h} setH={setH} />
        )}
      </main>
    </div>
  );
}
render(<App />, document.getElementById('app'));
