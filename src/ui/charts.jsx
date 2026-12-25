import { useState } from 'preact/hooks';
const W = 640,
  H = 200,
  P = { l: 44, r: 52, t: 12, b: 26 };
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const Table = ({ head, rows }) => (
  <details class="tbl">
    <summary>Show as table</summary>
    <table>
      <thead>
        <tr>
          {head.map((h) => (
            <th key={h}>{h}</th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i}>
            {r.map((c, j) => (
              <td key={j}>{c}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  </details>
);
export function RatingChart({ data }) {
  const [h, setH] = useState(null);
  if (data.length < 2) return <p class="dim">Your rating line appears after two rated games.</p>;
  const rs = data.map((d) => d.r),
    lo = Math.floor((Math.min(...rs) - 5) / 25) * 25,
    hi = Math.ceil((Math.max(...rs) + 5) / 25) * 25,
    x = (i) => P.l + (i / (data.length - 1)) * (W - P.l - P.r),
    y = (r) => P.t + ((hi - r) / (hi - lo)) * (H - P.t - P.b);
  const step = Math.max(25, Math.ceil((hi - lo) / 4 / 25) * 25),
    ticks = [];
  for (let v = lo; v <= hi; v += step) ticks.push(v);
  const move = (e) => {
    const b = e.currentTarget.getBoundingClientRect();
    setH(
      Math.max(
        0,
        Math.min(
          data.length - 1,
          Math.round(((((e.clientX - b.left) / b.width) * W - P.l) / (W - P.l - P.r)) * (data.length - 1)),
        ),
      ),
    );
  };
  return (
    <>
      <div class="chart">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`Rating over your last ${data.length} rated games, now ${rs.at(-1)}`}
          onPointerMove={move}
          onPointerLeave={() => setH(null)}
        >
          {ticks.map((v) => (
            <g key={v}>
              <line x1={P.l} x2={W - P.r} y1={y(v)} y2={y(v)} class="grid" />
              <text x={P.l - 8} y={y(v) + 4} text-anchor="end">
                {v}
              </text>
            </g>
          ))}
          <text x={P.l} y={H - 6}>
            {day(data[0].t)}
          </text>
          <text x={W - P.r} y={H - 6} text-anchor="end">
            {day(data.at(-1).t)}
          </text>
          <polyline points={data.map((d, i) => `${x(i)},${y(d.r)}`).join(' ')} class="ln" />
          {h !== null && <line x1={x(h)} x2={x(h)} y1={P.t} y2={H - P.b} class="cross" />}
          <circle cx={x(h ?? data.length - 1)} cy={y(rs[h ?? data.length - 1])} r="5" class="pt" />
          {h === null && (
            <text x={x(data.length - 1) + 10} y={y(rs.at(-1)) + 4} class="val">
              {rs.at(-1)}
            </text>
          )}
        </svg>
        {h !== null && (
          <div class="tip" style={{ left: (x(h) / W) * 100 + '%', top: 0 }}>
            <b>{data[h].r}</b> {day(data[h].t)}
          </div>
        )}
      </div>
      <Table
        head={['Date', 'Rating']}
        rows={data
          .slice(-30)
          .reverse()
          .map((d) => [day(d.t), d.r])}
      />
    </>
  );
}
export function HBars({ rows, unit }) {
  // horizontal bars, one series
  const [h, setH] = useState(null),
    max = Math.max(1, ...rows.map((r) => r.recent));
  return (
    <div class="hbars">
      {rows.map((r, i) => (
        <div key={r.label} class="hb" onPointerEnter={() => setH(i)} onPointerLeave={() => setH(null)}>
          <span>{r.label}</span>
          <div class="track">
            <div class="fill" style={{ width: (r.recent / max) * 100 + '%' }} />
            <b>{r.recent}</b>
            {r.older !== null && (
              <em>
                {r.recent < r.older
                  ? `down from ${r.older}`
                  : r.recent > r.older
                    ? `up from ${r.older}`
                    : 'same as before'}
              </em>
            )}
          </div>
          {h === i && (
            <div class="tip">
              {r.recent} {unit}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
export function WeekBars({ weeks }) {
  const [h, setH] = useState(null),
    bw = 24,
    x = (i) => P.l + ((i + 0.5) * (W - P.l - 12)) / weeks.length,
    y = (v) => P.t + ((100 - v) / 100) * (H - P.t - P.b);
  const lab = (w) => {
      const [a, b, c] = w.split('-').map(Number);
      return day(new Date(a, b - 1, c));
    },
    pct = (w) => Math.round((100 * w.ok) / w.tries);
  return (
    <>
      <div class="chart">
        <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Puzzle success by week">
          {[0, 50, 100].map((v) => (
            <g key={v}>
              <line x1={P.l} x2={W - 12} y1={y(v)} y2={y(v)} class="grid" />
              <text x={P.l - 8} y={y(v) + 4} text-anchor="end">
                {v}%
              </text>
            </g>
          ))}
          {weeks.map((w, i) => {
            const p = w.tries ? pct(w) : 0,
              top = y(p),
              bot = y(0),
              rr = Math.min(4, bot - top);
            return (
              <g key={w.week} onPointerEnter={() => setH(i)} onPointerLeave={() => setH(null)}>
                <rect x={x(i) - 40} y={P.t} width="80" height={H - P.t - P.b} fill="transparent" />
                {w.tries > 0 && (
                  <path
                    class="bar"
                    d={`M${x(i) - bw / 2},${bot}V${top + rr}q0,${-rr} ${rr},${-rr}h${bw - 2 * rr}q${rr},0 ${rr},${rr}V${bot}z`}
                  />
                )}
                <text x={x(i)} y={H - 6} text-anchor="middle">
                  {i === weeks.length - 1 ? 'This week' : lab(w.week)}
                </text>
              </g>
            );
          })}
        </svg>
        {h !== null && (
          <div class="tip" style={{ left: (x(h) / W) * 100 + '%', top: 0 }}>
            {weeks[h].tries ? (
              <>
                <b>{pct(weeks[h])}%</b> {weeks[h].ok} of {weeks[h].tries} solved
              </>
            ) : (
              'No puzzles'
            )}
          </div>
        )}
      </div>
      <Table
        head={['Week from', 'Tried', 'Solved', 'Success']}
        rows={weeks.map((w) => [lab(w.week), w.tries, w.ok, w.tries ? pct(w) + '%' : '–'])}
      />
    </>
  );
}
