// Fast, shallow analysis of many real games; every sentence is re-verified independently.
// node test/sentences.mjs <player 0-3> [games]   (run the four players in parallel)
import fs from 'node:fs';
import { Engine } from '../src/main/engine.js';
import { analyseGame } from '../src/main/analyzer.js';
import { checkSentences } from './check-sentences.mjs';
const P = JSON.parse(fs.readFileSync('test/fixtures/games.json'))[+process.argv[2]],
  e = new Engine('resources/engine/stockfish.exe'),
  seen = {},
  ex = {};
let n = 0,
  unclear = 0,
  bad = 0;
for (const g of P.games.slice(0, +(process.argv[3] || 25)))
  for (const m of (await analyseGame(e, g, { quick: 8000, deep: 50000 })).mistakes) {
    n++;
    if (!m.data.clear) unclear++;
    try {
      checkSentences(m.data, g.color).forEach((k, i) => {
        seen[k] = (seen[k] || 0) + 1;
        ex[k] ??= [...m.data.why, ...m.data.better][i];
      });
    } catch (x) {
      bad++;
      console.log(x.message);
    }
  }
e.stop();
if (process.argv.includes('-v')) for (const k in ex) console.log(`${seen[k]}x ${ex[k]}`);
console.log(
  `${bad ? 'FAILED' : 'OK'} rating ${P.rating}: ${n} mistakes, ${unclear} without a clear reason, ${Object.keys(seen).length} kinds of sentence, ${bad} false`,
);
process.exit(bad ? 1 : 0);
