// Minimal UCI wrapper around the bundled official Stockfish.
import { spawn } from 'node:child_process';
import os from 'node:os';

export class Engine {
  constructor(path, { hash = 64, background = true } = {}) {
    this.path = path;
    this.hash = hash;
    this.background = background;
    this.queue = Promise.resolve();
    this.proc = null;
    this.buf = '';
    this.onLine = null;
  }
  async start() {
    if (this.proc) return;
    const p = spawn(this.path, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
    this.proc = p;
    this.buf = '';
    const died = () => {
      if (this.proc === p) this.proc = null;
      this.fail?.(new Error('engine stopped'));
    };
    p.on('exit', died);
    p.on('error', died);
    p.stdin.on('error', () => {});
    try {
      os.setPriority(
        p.pid,
        this.background ? os.constants.priority.PRIORITY_LOW : os.constants.priority.PRIORITY_BELOW_NORMAL,
      );
    } catch {}
    p.stdout.on('data', (d) => {
      this.buf += d;
      let i;
      while ((i = this.buf.indexOf('\n')) >= 0) {
        const line = this.buf.slice(0, i).trim();
        this.buf = this.buf.slice(i + 1);
        this.onLine?.(line);
      }
    });
    await this.wait('uci', 'uciok');
    this.send('setoption name Threads value 1');
    this.send(`setoption name Hash value ${this.hash}`);
    await this.wait('isready', 'readyok');
  }
  send(s) {
    this.proc?.stdin.write(s + '\n');
  }
  wait(cmd, token, each) {
    return new Promise((res, rej) => {
      const done = (fn, v) => {
        this.onLine = null;
        this.fail = null;
        clearTimeout(t);
        fn(v);
      };
      const t = setTimeout(() => {
        this.stop();
        done(rej, new Error('engine timeout'));
      }, 120000);
      this.fail = (e) => done(rej, e);
      this.onLine = (l) => {
        each?.(l);
        if (l.startsWith(token)) done(res, l);
      };
      this.send(cmd);
    });
  }
  /** Returns lines from the side-to-move's point of view: [{cp, mate, pv:[uci]}] */
  analyse(fen, { nodes = 100000, multipv = 1 } = {}) {
    const job = this.queue.then(async () => {
      await this.start();
      const lines = [];
      this.send(`setoption name MultiPV value ${multipv}`);
      this.send(`position fen ${fen}`);
      await this.wait(`go nodes ${nodes}`, 'bestmove', (l) => {
        const m = l.match(/^info .*?multipv (\d+) score (cp|mate) (-?\d+)( upperbound| lowerbound)?.*? pv (.+)$/);
        if (!m) return;
        const i = +m[1] - 1;
        if (m[4] && lines[i]) return;
        lines[i] = { [m[2]]: +m[3], pv: m[5].split(' ') };
      });
      return lines.filter(Boolean);
    });
    this.queue = job.catch(() => {});
    return job;
  }
  stop() {
    const p = this.proc;
    this.proc = null;
    try {
      p?.kill();
    } catch {}
  }
}

/** Expected score 0..100 for the side the score belongs to (Lichess' published formula). */
export function winPct(s) {
  if (s.mate !== undefined) return s.mate > 0 ? 100 : 0;
  const cp = Math.max(-1500, Math.min(1500, s.cp));
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}
