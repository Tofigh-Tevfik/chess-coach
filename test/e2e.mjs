// Drives the real app window. node test/e2e.mjs <username> [exe]
import { _electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
const user = process.argv[2] || 'erik',
  exe = process.argv[3],
  out = process.env.SHOTS || '.tools/shots';
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'cce-'));
const open = () =>
  _electron.launch({
    executablePath: exe || 'node_modules/electron/dist/electron.exe',
    args: exe ? [] : ['.'],
    env: { ...process.env, CHESS_COACH_DATA: data },
  });
let app = await open(),
  w = await app.firstWindow();
const errs = [];
w.on('pageerror', (e) => errs.push(e.message));
w.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
app.process().stderr.on('data', (d) => /Error|error/.test(d) && errs.push(String(d).slice(0, 300)));
const shot = (n) => w.screenshot({ path: `${out}/${n}.png` }),
  t0 = Date.now(),
  log = (s) => console.log(((Date.now() - t0) / 1000).toFixed(0) + 's', s);
await w.waitForSelector('#u');
await shot('01-setup');
await w.fill('#u', 'bad name!');
await w.click('text=Get started');
await w.waitForSelector('.msg.bad');
log(await w.textContent('.msg.bad'));
await w.fill('#u', 'zzqqnotauser99887');
await w.click('text=Get started');
await w.waitForFunction(() => /no player/.test(document.querySelector('.msg.bad')?.textContent));
log(await w.textContent('.msg.bad'));
await shot('02-wrong-user');
await w.fill('#u', user);
await w.click('.pills >> text=60');
await w.click('text=Get started');
await w.waitForSelector('.plan', { timeout: 20000 });
log('home shown');
await shot('03-home-loading');
await w.click('.big');
await w.waitForSelector('text=Can you find a better move?', { timeout: 90000 });
log('first mistake ready');
await shot('04-mistake');
// drag the wrong-then-right way using real mouse input
const move = async (uci, white) => {
  const b = await w.locator('.board').boundingBox(),
    c = (s) => {
      const f = s.charCodeAt(0) - 97,
        r = +s[1] - 1;
      return [b.x + (((white ? f : 7 - f) + 0.5) * b.width) / 8, b.y + (((white ? 7 - r : r) + 0.5) * b.height) / 8];
    };
  const [x, y] = c(uci.slice(0, 2)),
    [X, Y] = c(uci.slice(2, 4));
  await w.mouse.move(x, y);
  await w.mouse.down();
  await w.mouse.move((x + X) / 2, (y + Y) / 2, { steps: 4 });
  await w.mouse.move(X, Y, { steps: 4 });
  await w.mouse.up();
  if (uci[4])
    await w.click(
      { q: '[aria-label=Queen]', r: '[aria-label=Rook]', b: '[aria-label=Bishop]', n: '[aria-label=Knight]' }[uci[4]],
    );
};
const api = (n, a) =>
  w.evaluate(
    ([n, a]) =>
      window.coach.call(n, a).then((r) => {
        if (r.error) throw new Error(r.error.message);
        return r.ok;
      }),
    [n, a],
  );
let [m] = await api('mistakes', { limit: 1 });
const wh = m.fen.split(' ')[1] === 'w';
await move(m.played, wh);
await w.waitForSelector('.msg.bad');
log('same move: ' + (await w.textContent('.msg.bad')));
await shot('05-wrong-try');
await move(m.best, wh);
await w.waitForSelector('.moves2');
log('best: ' + (await w.textContent('.msg.good')));
await w.keyboard.press('ArrowRight');
await w.keyboard.press('ArrowRight');
await w.waitForTimeout(350);
await shot('06-reveal');
assert.equal((await api('home')).plan.tasks.find((t) => t.type === 'review').done, 1);
log('review ticked');
await w.click('text=Practise your opening');
await w.waitForSelector('.split');
await w.waitForTimeout(700);
await shot('07-drill');
let d = await api('nextDrill'); // same first line: play it guided, then from memory
const { Chess } = await import('chess.js');
for (let round = 0; round < 2; round++) {
  const c = new Chess();
  for (const s of d.moves) {
    const mv = c.move(s),
      u = mv.from + mv.to;
    if (mv.color === d.side) {
      await w.waitForTimeout(150);
      await move(u, d.side === 'w');
    } else await w.waitForTimeout(800);
  }
  await w.waitForSelector('.msg.good', { timeout: 4000 });
  log('drill: ' + (await w.textContent('.msg.good')));
  if (!round) {
    await w.click('text=Play from memory');
    await w.waitForTimeout(400);
  }
}
await shot('08-drill-done');
await w.click('text=Solve puzzles');
await w.waitForSelector('.split');
await w.waitForTimeout(1200);
await shot('09-puzzle');
await w.click('text=Show solution');
await w.waitForSelector('text=Next puzzle', { timeout: 20000 });
await shot('10-puzzle-done');
await w.click('text=Next puzzle');
await w.waitForTimeout(1200);
const tick = (await api('home')).plan.tasks;
assert(tick.find((t) => t.type === 'opening').done > 0);
assert(tick.find((t) => t.type === 'puzzles').done > 0);
log('timers run ' + JSON.stringify(tick.map((t) => [t.type, t.done, t.target])));
if (tick.some((t) => t.type === 'games')) {
  await w.click('text=Play on chess.com');
  await w.waitForTimeout(200);
  await shot('11-games-step');
}
await w.click('text=← Home');
for (const [n, l] of [
  ['12-games', 'My games'],
  ['13-openings', 'Openings'],
  ['14-progress', 'Progress'],
  ['15-settings', 'Settings'],
]) {
  await w.click(`nav >> text=${l}`);
  await w.waitForTimeout(500);
  await w.locator('main').screenshot({ path: `${out}/${n}.png` });
  if (n > '13' && n < '15') {
    await w.evaluate(() => document.querySelector('main').scrollTo(0, 700));
    await w.waitForTimeout(150);
    await shot(n + 'b');
  }
}
await w.click('text=Light');
await w.waitForTimeout(300);
await w.click('nav >> text=Today');
await w.waitForTimeout(300);
await shot('16-light');
const h = await api('home');
log(`games ${h.games.total}, analyzed ${h.games.analysed}, rating ${h.rating}`);
assert(h.games.total > 0 && h.games.total <= 50);
await app.close();
app = await open();
w = await app.firstWindow();
await w.waitForSelector('.plan');
assert.equal((await w.evaluate(() => window.coach.call('home'))).ok.plan.tasks[0].done, 1);
log('restart keeps progress');
await app.close();
assert.deepEqual(errs, []);
console.log('E2E OK');
try {
  fs.rmSync(data, { recursive: true, force: true });
} catch {}
