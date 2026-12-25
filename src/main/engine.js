// Minimal UCI wrapper around the bundled official Stockfish.
import { spawn } from 'node:child_process';
import os from 'node:os';

const SILENCE_MS = 180000; // at idle priority a busy PC can starve the engine for a long time; only total silence is an error
const IDLE_MS = 90000; // shut the process down when unused, to give the memory back

/** code: 'start' = the program itself will not run, 'slow' = no answer in time, 'died' = stopped while working */
export class EngineError extends Error {
  constructor(code) {
    super('Stockfish: ' + code);
    this.code = code;
  }
}

export class Engine {
  constructor(path, { hash = 64, background = true } = {}) {
    this.path = path;
    this.hash = hash;
    this.background = background;
    this.queue = Promise.resolve();
    this.pending = 0;
    this.proc = null;
    this.ready = false;
  }
  async start() {
    if (this.proc && this.ready) return;
    this.stop();
    const p = spawn(this.path, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.proc = p;
    let buf = '';
    const gone = () => {
      if (this.proc !== p) return;
      this.proc = null;
      this.fail?.(new EngineError(this.ready ? 'died' : 'start'));
      this.ready = false;
    };
    p.on('exit', gone);
    p.on('error', gone);
    p.stdin.on('error', () => {});
    try {
      const { PRIORITY_LOW, PRIORITY_BELOW_NORMAL } = os.constants.priority;
      os.setPriority(p.pid, this.background ? PRIORITY_LOW : PRIORITY_BELOW_NORMAL);
    } catch {}
    p.stdout.on('data', (d) => {
      if (this.proc !== p) return;
      buf += d;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim();
        buf = buf.slice(i + 1);
        this.onLine?.(line);
      }
    });
    await this.wait('uci', 'uciok');
    this.send('setoption name Threads value 1');
    this.send(`setoption name Hash value ${this.hash}`);
    await this.wait('isready', 'readyok');
    this.ready = true;
  }
  send(s) {
    this.proc?.stdin.write(s + '\n');
  }
  wait(cmd, token, each) {
    return new Promise((res, rej) => {
      let timer;
      const done = (fn, v) => {
        this.onLine = this.fail = null;
        clearTimeout(timer);
        fn(v);
      };
      const arm = () => {
        clearTimeout(timer);
        timer = setTimeout(() => {
          const e = new EngineError('slow');
          this.fail = null;
          this.stop();
          done(rej, e);
        }, SILENCE_MS);
      };
      arm();
      this.fail = (e) => done(rej, e);
      this.onLine = (l) => {
        arm();
        each?.(l);
        if (l.startsWith(token)) done(res, l);
      };
      if (this.proc) this.send(cmd);
      else done(rej, new EngineError('died'));
    });
  }
  /** Returns lines from the side-to-move's point of view: [{cp | mate, pv: [uci]}], best first. */
  analyse(fen, { nodes = 100000, multipv = 1 } = {}) {
    clearTimeout(this.idle);
    this.pending++;
    const job = this.queue.then(async () => {
      await this.start();
      const lines = [];
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send(`position fen ${fen}`);
      await this.wait(`go nodes ${nodes}`, 'bestmove', (l) => {
        const m = l.match(/^info .*?multipv (\d+) score (cp|mate) (-?\d+)( upperbound| lowerbound)?.*? pv (.+)$/);
        if (!m) return;
        const i = +m[1] - 1;
        if (m[4] && lines[i]) return; // keep the last exact score
        lines[i] = { [m[2]]: +m[3], pv: m[5].split(' ') };
      });
      if (!lines[0]) throw new EngineError('died');
      return lines.filter(Boolean);
    });
    this.queue = job
      .catch(() => {})
      .then(() => {
        if (--this.pending === 0) {
          this.idle = setTimeout(() => this.stop(), IDLE_MS);
          this.idle.unref?.();
        }
      });
    return job;
  }
  stop() {
    clearTimeout(this.idle);
    const p = this.proc,
      fail = this.fail;
    this.proc = null;
    this.ready = false;
    try {
      p?.kill();
    } catch {}
    fail?.(new EngineError('died'));
  }
}

/** Expected score 0..100 for the side the score belongs to (Lichess' published formula). */
export function winPct(s) {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
