export const call = async (name, arg) => {
  const r = await window.coach.call(name, arg);
  if (r.error) {
    const e = new Error(r.error.message);
    e.code = r.error.code;
    throw e;
  }
  return r.ok;
};
export const TAGS = {
  hanging: 'Hanging piece',
  material: 'Lost material',
  missed_capture: 'Missed a free capture',
  missed_material: 'Missed winning material',
  missed_fork: 'Missed fork',
  allowed_fork: 'Allowed a fork',
  missed_pin: 'Missed pin or skewer',
  allowed_pin: 'Allowed a pin or skewer',
  missed_mate: 'Missed checkmate',
  allowed_mate: 'Allowed checkmate',
  opening: 'Opening',
  endgame: 'Endgame',
  time: 'Time trouble',
  promotion: 'Pawn promotion',
  stalemate: 'Stalemate',
  draw: 'Drawn game',
};
const T = {
  mateIn1: 'Mate in 1',
  mateIn2: 'Mate in 2',
  mateIn3: 'Mate in 3',
  fork: 'Fork',
  pin: 'Pin',
  skewer: 'Skewer',
  hangingPiece: 'Hanging piece',
  backRankMate: 'Back-rank mate',
  discoveredAttack: 'Discovered attack',
  trappedPiece: 'Trapped piece',
  deflection: 'Deflection',
  attraction: 'Attraction',
  sacrifice: 'Sacrifice',
  promotion: 'Promotion',
  advancedPawn: 'Advanced pawn',
  defensiveMove: 'Defensive move',
  opening: 'Opening',
  middlegame: 'Middlegame',
  endgame: 'Endgame',
  pawnEndgame: 'Pawn endgame',
  rookEndgame: 'Rook endgame',
  knightEndgame: 'Knight endgame',
  bishopEndgame: 'Bishop endgame',
  queenEndgame: 'Queen endgame',
  kingsideAttack: 'Kingside attack',
  exposedKing: 'Exposed king',
  capturingDefender: 'Capture the defender',
  quietMove: 'Quiet move',
  intermezzo: 'In-between move',
};
export const themeName = (t) => T[t];
export const ago = (t) => {
  const a = new Date(t),
    b = new Date(),
    d = Math.round(
      (new Date(b.getFullYear(), b.getMonth(), b.getDate()) - new Date(a.getFullYear(), a.getMonth(), a.getDate())) /
        864e5,
    );
  return d <= 0
    ? 'today'
    : d === 1
      ? 'yesterday'
      : d < 14
        ? `${d} days ago`
        : a.toLocaleDateString('en-GB', {
            day: 'numeric',
            month: 'short',
            year: a.getFullYear() === b.getFullYear() ? undefined : 'numeric',
          });
};
export const mins = (m) => {
  const s = Math.max(0, Math.round(m * 60));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
export const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
/** A move in words for people who don't read notation: "knight takes bishop on h3, check". */
export const inWords = (m) => {
  const end = m.san.endsWith('#') ? ', checkmate' : m.san.endsWith('+') ? ', check' : '';
  if (m.san.startsWith('O-O')) return (m.san.startsWith('O-O-O') ? 'castle queenside' : 'castle kingside') + end;
  const what = m.captured ? `${NAME[m.piece]} takes ${NAME[m.captured]} on ${m.to}` : `${NAME[m.piece]} to ${m.to}`;
  return what + (m.promotion ? `, becomes a ${NAME[m.promotion]}` : '') + end;
};
