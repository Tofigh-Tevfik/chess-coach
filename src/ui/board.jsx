import { useEffect, useRef, useState } from 'preact/hooks';
import { Chessground } from 'chessground';
import { Chess } from 'chess.js';
const dests = (c) => {
  const m = new Map();
  for (const v of c.moves({ verbose: true })) {
    if (!m.has(v.from)) m.set(v.from, []);
    m.get(v.from).push(v.to);
  }
  return m;
};
const color = (c) => (c === 'w' ? 'white' : 'black');

/** Drag-and-drop or click-to-move board. onMove(uci) fires for legal moves only. */
export function Board({ fen, side = 'w', last, onMove, shapes = [], nonce = 0 }) {
  const el = useRef(),
    cg = useRef(),
    cb = useRef(),
    [promo, setPromo] = useState(null);
  cb.current = onMove;
  useEffect(() => {
    cg.current = Chessground(el.current, {
      animation: { duration: 220 },
      drawable: { enabled: false },
      highlight: { lastMove: true, check: true },
      premovable: { enabled: false },
    });
    return () => cg.current.destroy();
  }, []);
  useEffect(() => {
    const c = new Chess(fen),
      can = !!onMove;
    setPromo(null);
    cg.current.set({
      fen,
      orientation: color(side),
      turnColor: color(c.turn()),
      check: c.inCheck() ? color(c.turn()) : false,
      lastMove: last ? [last.slice(0, 2), last.slice(2, 4)] : undefined,
      movable: {
        free: false,
        color: can ? color(c.turn()) : undefined,
        dests: can ? dests(c) : new Map(),
        showDests: true,
        events: {
          after: (from, to) => {
            const mv = c.moves({ verbose: true }).filter((m) => m.from === from && m.to === to);
            if (mv.some((m) => m.promotion)) setPromo({ from, to, turn: c.turn() });
            else cb.current?.(from + to);
          },
        },
      },
    });
    if (!can) cg.current.cancelMove();
  }, [fen, side, last, !!onMove, nonce]);
  useEffect(() => {
    cg.current.setAutoShapes(shapes.map((s) => ({ orig: s.from, dest: s.to, brush: s.brush || 'green' })));
  }, [JSON.stringify(shapes), fen]);
  const pick = (p) => {
    const { from, to } = promo;
    setPromo(null);
    cb.current?.(from + to + p);
  };
  const cancel = () => {
    setPromo(null);
    cg.current.set({ fen, turnColor: color(new Chess(fen).turn()), movable: { dests: dests(new Chess(fen)) } });
  };
  return (
    <div class="board-wrap">
      <div class="board" ref={el} />
      {promo && (
        <div class="promo" onClick={cancel}>
          <div class="promo-box" onClick={(e) => e.stopPropagation()}>
            {[
              ['q', 'Queen'],
              ['r', 'Rook'],
              ['b', 'Bishop'],
              ['n', 'Knight'],
            ].map(([p, n]) => (
              <button key={p} aria-label={n} title={n} onClick={() => pick(p)}>
                <span class="cg-wrap">
                  <piece class={`${n.toLowerCase()} ${color(promo.turn)}`} />
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
export const play = (fen, uci) => {
  const c = new Chess(fen);
  const m = c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
  return { fen: c.fen(), san: m.san, mate: c.isCheckmate(), turn: c.turn() };
};
export const turnOf = (fen) => fen.split(' ')[1];
