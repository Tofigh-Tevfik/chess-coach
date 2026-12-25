// Opens the real app offline with real (anonymized) games and checks every screen: nothing is cut off, nothing crashes.
// node test/screens.mjs small|large [exe]   (both can run at the same time)
import { _electron } from 'playwright-core';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert';
import { Service } from '../src/main/service.js';
const small = process.argv[2] === 'small',
  exe = process.argv[3],
  out = `${process.env.SHOTS || '.tools/shots'}/${small ? 'small' : 'large'}`;
fs.mkdirSync(out, { recursive: true });
const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ccs-')),
  noNet = async () => {
    throw new TypeError('offline');
  };

// ---- fill the data folder without the network ----
{
  const { games } = JSON.parse(fs.readFileSync('test/fixtures/games.json'))[small ? 3 : 2],
    s = new Service({ dataDir: data, resDir: 'resources', fetch: noNet, analyse: { quick: 3000, deep: 12000 } }),
    shift = Math.floor(Date.now() / 1000) - 86400 - Math.max(...games.map((g) => g.end_time));
  s.app.set('player', 'example');
  s.app.set('theme', small ? 'light' : 'dark');
  s.app.set('window', { x: 40, y: 40, width: small ? 900 : 1280, height: small ? 640 : 860 });
  s.store.open(s.playerFile('example'));
  for (const [k, v] of Object.entries({
    username: 'example',
    shown: 'Example',
    minutes: 60,
    ratings: { rapid: 900 },
    rating: 900,
    mainClass: games[0].time_class,
    firstLoadDone: true,
    explained: 2,
  }))
    s.store.set(k, v);
  s.cc.insert(games.map((g) => ({ ...g, end_time: g.end_time + shift })));
  for (const g of s.store.all('SELECT id, start_fen, moves FROM games')) {
    const o = s.op.identify(g.start_fen, g.moves);
    s.store.run('UPDATE games SET opening=?, eco=? WHERE id=?', o.name, o.eco, g.id);
  }
  await s.analyseLoop();
  s.store.backup();
  s.stop();
}
const errs = [];
const open = async () => {
  const flags = ['--host-resolver-rules=MAP * ~NOTFOUND'],
    app = await _electron.launch({
      executablePath: exe || 'node_modules/electron/dist/electron.exe',
      args: exe ? flags : ['.', ...flags],
      env: { ...process.env, CHESS_COACH_DATA: data },
    }),
    w = await app.firstWindow();
  w.on('pageerror', (e) => errs.push(e.message));
  w.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
  await w.waitForSelector('.plan');
  return { app, w };
};
let { app, w } = await open();
const api = (n, a) =>
  w.evaluate(
    ([n, a]) => window.coach.call(n, a).then((r) => (r.error ? Promise.reject(new Error(r.error.message)) : r.ok)),
    [n, a],
  );
/** Takes a picture and fails if something sticks out of the window sideways or a button's text is cut off. */
const look = async (name) => {
  await w.waitForTimeout(350);
  await w.screenshot({ path: `${out}/${name}.png` });
  const bad = await w.evaluate(() => {
    const W = innerWidth,
      r = [];
    for (const e of document.querySelectorAll('main, .body, .page, .split'))
      if (e.scrollWidth > e.clientWidth + 1) r.push('scrolls sideways: ' + e.className + e.tagName);
    for (const e of document.querySelectorAll('button, h1, h2, h3, p, td, input, select, .board')) {
      const b = e.getBoundingClientRect();
      if (b.width && (b.right > W + 1 || b.left < -1)) r.push('outside: ' + e.textContent.slice(0, 40));
      if (e.tagName === 'BUTTON' && e.scrollWidth > e.clientWidth + 1) r.push('cut off: ' + e.textContent.slice(0, 40));
    }
    return r;
  });
  assert.deepEqual(bad, [], name);
};
const move = async (uci, white) => {
  const b = await w.locator('.board').boundingBox(),
    c = (s) => {
      const f = s.charCodeAt(0) - 97,
        r = +s[1] - 1;
      return [b.x + (((white ? f : 7 - f) + 0.5) * b.width) / 8, b.y + (((white ? 7 - r : r) + 0.5) * b.height) / 8];
    };
  await w.mouse.move(...c(uci.slice(0, 2)));
  await w.mouse.down();
  await w.mouse.move(...c(uci.slice(2, 4)), { steps: 6 });
  await w.mouse.up();
  if (uci[4]) await w.click('.promo-box button >> nth=' + 'qrbn'.indexOf(uci[4]));
};
/** What stands on the board, read from the page itself. */
const pieces = () =>
  w.evaluate(() => {
    const b = document.querySelector('cg-board'),
      s = b.clientWidth / 8;
    return [...b.querySelectorAll('piece:not(.ghost):not(.fading)')]
      .map((p) => {
        const m = new DOMMatrix(getComputedStyle(p).transform);
        return `${p.className.replace(/ (anim|dragging)/g, '')}@${Math.round(m.e / s)},${Math.round(m.f / s)}`;
      })
      .sort()
      .join();
  });

// ---- home, offline ----
const size = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getSize());
// Windows rounds to whole pixels on scaled screens, and a small screen can limit the height
assert(Math.abs(size[0] - (small ? 900 : 1280)) <= 8 && size[1] <= 864, 'the window opens at its saved size: ' + size);
await w.waitForSelector('.msg.bad >> text=internet', { timeout: 20000 });
await look('home');

// ---- every mistake: both lines, all the way, by keyboard ----
const games = (await api('games')).filter((g) => g.mistakes);
let short = 0,
  total = 0;
await w.click('nav >> text=My games');
await look('games');
for (const [k, g] of games.slice(0, 12).entries()) {
  const ms = await api('mistakes', { game: g.id });
  await w.click(`table.games tbody tr:has(button) >> nth=${k} >> button`);
  for (let i = 0; i < ms.length; i++) {
    const m = ms[i];
    total++;
    if (ms.length > 1) await w.click(`.sbar >> text=Mistake ${i + 1}`);
    if (await w.locator('text=Show me').count()) await w.click('text=Show me');
    await w.waitForSelector('.moves2');
    if (!k && !i) await look('mistake');
    for (let j = 0; j < m.playedLine.length; j++) await w.keyboard.press('ArrowRight');
    if (m.bestLine.length < m.playedLine.length) short++;
    await w.click('text=After the better move');
    assert.equal(await w.locator('.line .on').count(), 0, 'the other line starts at its beginning');
    for (let j = 0; j < m.bestLine.length; j++) await w.keyboard.press('ArrowRight');
    await w.waitForSelector('.line button:last-child.on', { timeout: 3000 });
    await w.waitForTimeout(20);
  }
  if (!k) {
    // the line can be played on the board, and only the line
    const m = ms.at(-1),
      white = m.fen.split(' ')[1] === 'w';
    await w.click('[aria-label="Back to start"]');
    await w.waitForTimeout(300);
    await move(m.best, white);
    await w.waitForTimeout(300);
    assert.equal(
      await w
        .locator('.line .on')
        .textContent()
        .then((t) => t.includes(m.bestSan)),
      true,
    );
    await w.click('[aria-label="Back to start"]');
    await w.waitForTimeout(300);
    const start = await pieces();
    await move(m.played, white); // jumps to the other line
    await w.waitForTimeout(300);
    assert.equal(await w.locator('[aria-selected=true]').textContent(), 'After your move');
    await w.click('[aria-label="Back to start"]');
    await w.waitForTimeout(350);
    assert.equal(await pieces(), start, 'the board returns to the start');
  }
  await w.click('text=← My games');
  await w.waitForSelector('table.games');
}
console.log(`${total} mistakes stepped through, ${short} with a shorter better line`);

// ---- other screens ----
await w.click('nav >> text=Openings');
await w.waitForSelector('.cards');
await look('openings');
const spot = w.locator('td >> text=Show me').first();
if (await spot.count()) {
  await spot.click();
  await w.waitForSelector('.board');
  await look('opening-spot');
  await w.click('text=← Openings');
}
const before = (await api('home')).plan.tasks.find((t) => t.type === 'opening').done;
await w.click('.cards .primary >> nth=0');
await w.waitForSelector('.board');
await w.mouse.move(300, 300);
await w.waitForTimeout(4500);
await look('drill');
assert((await api('home')).plan.tasks.find((t) => t.type === 'opening').done > before, 'practice from the menu counts');
await w.click('nav >> text=Puzzles').catch(() => {});
await w.click('text=← Openings').catch(() => {});
await w.click('nav >> text=Puzzles');
await w.waitForSelector('.board');
await w.waitForTimeout(4500);
await look('puzzles');
assert((await api('home')).plan.tasks.find((t) => t.type === 'puzzles').done > 0, 'puzzles from the menu count');
await w.click('nav >> text=Progress');
await w.waitForSelector('.tiles');
await look('progress');
await w.evaluate(() => document.querySelector('main').scrollTo(0, 99999));
await look('progress-end');
await w.click('nav >> text=Settings');
await look('settings');
await w.click('text=Change');
await look('change-player');
await w.click('text=Cancel');

// ---- a new day changes the plan while an exercise is open ----
await w.click('nav >> text=Today');
await w.click('.task >> text=Solve puzzles');
await w.waitForSelector('.board');
await look('session');
const { plan } = await api('home');
await w.evaluate((p) => dispatchEvent(new CustomEvent('plan', { detail: p })), {
  ...plan,
  tasks: plan.tasks.filter((t) => t.type !== 'puzzles'),
});
await w.waitForSelector("text=See today's plan");
assert.equal(await w.locator('.board').count(), 1, 'the exercise stays open');
await w.click("text=See today's plan");
await w.waitForSelector('.plan');
if (plan.tasks.some((t) => t.type === 'games')) {
  await w.click('.task >> text=Play on chess.com');
  await w.click('text=Check now');
  await w.waitForSelector('.center .msg.bad >> text=internet');
  await look('games-step-offline');
  await w.click('text=← Home');
}
await app.close();

// ---- damaged data: the app still opens and says what happened ----
const file = path.join(data, 'players/player-example.db');
assert(fs.existsSync(file + '.bak'), 'daily copy exists');
for (const x of ['-wal', '-shm']) fs.rmSync(file + x, { force: true });
fs.writeFileSync(file, 'x'.repeat(50000));
({ app, w } = await open());
await w.waitForSelector('text=latest daily copy');
await look('recovered');
assert((await api('home')).games.total > 0);
await app.close();
assert.deepEqual(
  errs.filter((e) => !/ERR_NAME_NOT_RESOLVED/.test(e)),
  [],
);
console.log(`SCREENS OK (${small ? 'small, light' : 'large, dark'})`);
fs.rmSync(data, { recursive: true, force: true });
