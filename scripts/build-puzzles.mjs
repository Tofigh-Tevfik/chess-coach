// Picks a balanced subset (ratings x themes) of the CC0 Lichess puzzle database.
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
const [, , src, out] = process.argv;
const THEMES = [
  'hangingPiece',
  'fork',
  'pin',
  'skewer',
  'mateIn1',
  'mateIn2',
  'mateIn3',
  'backRankMate',
  'discoveredAttack',
  'trappedPiece',
  'deflection',
  'attraction',
  'sacrifice',
  'promotion',
  'advancedPawn',
  'defensiveMove',
  'opening',
  'middlegame',
  'endgame',
  'pawnEndgame',
  'rookEndgame',
  'knightEndgame',
  'bishopEndgame',
  'queenEndgame',
  'kingsideAttack',
  'exposedKing',
  'removingTheDefender',
  'capturingDefender',
  'quietMove',
  'intermezzo',
];
const QUOTA = 130;
const count = new Map();
const keep = [];
const rl = readline.createInterface({ input: fs.createReadStream(src).pipe(zlib.createZstdDecompress()) });
let n = 0,
  header;
for await (const line of rl) {
  if (!header) {
    header = line;
    console.log(header);
    continue;
  }
  n++;
  const c = line.split(',');
  const rating = +c[3];
  if (+c[4] > 95 || +c[5] < 88 || +c[6] < 300 || rating < 400 || rating > 2800) continue;
  const th = c[7].split(' ').filter((t) => THEMES.includes(t));
  const band = Math.floor(rating / 100);
  const need = th.filter((t) => (count.get(band + t) || 0) < QUOTA);
  if (!need.length) continue;
  th.forEach((t) => count.set(band + t, (count.get(band + t) || 0) + 1));
  keep.push([c[0], c[1], c[2], rating, ' ' + c[7] + ' ', c[8]]);
}
fs.rmSync(out, { force: true });
const db = new DatabaseSync(out);
db.exec(
  'CREATE TABLE puzzles(id TEXT PRIMARY KEY, fen TEXT, moves TEXT, rating INT, themes TEXT, url TEXT) WITHOUT ROWID; BEGIN',
);
const ins = db.prepare('INSERT INTO puzzles VALUES(?,?,?,?,?,?)');
keep.forEach((k) => ins.run(...k));
db.exec('COMMIT; CREATE INDEX r ON puzzles(rating); VACUUM');
db.close();
const bands = {};
keep.forEach((k) => {
  const b = Math.floor(k[3] / 200) * 200;
  bands[b] = (bands[b] || 0) + 1;
});
console.log({ scanned: n, kept: keep.length, bands });
