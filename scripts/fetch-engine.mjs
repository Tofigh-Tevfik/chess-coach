// Downloads the official Stockfish release and checks its published SHA-256 before using it.
// The program is over GitHub's 100 MB file limit, so it is not stored in this repository.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
const TAG = 'sf_19',
  FILE = 'stockfish-windows-x86-64-universal',
  SHA256 = '3c8bf1f9ea66a09350a40df4f632288285ac206d99f33ab5842c408fc30b48a7';
const out = path.resolve('resources/engine'),
  exe = path.join(out, 'stockfish.exe'),
  tmp = path.resolve('.tools/engine-download');
if (fs.existsSync(exe) && !process.argv.includes('--force')) {
  console.log('Stockfish is already in place.');
  process.exit(0);
}
fs.rmSync(tmp, { recursive: true, force: true });
fs.mkdirSync(tmp, { recursive: true });
fs.mkdirSync(out, { recursive: true });
console.log(`Downloading Stockfish (${TAG})...`);
const r = await fetch(`https://github.com/official-stockfish/Stockfish/releases/download/${TAG}/${FILE}.zip`);
if (!r.ok) throw new Error('Download failed: HTTP ' + r.status);
const zip = Buffer.from(await r.arrayBuffer()),
  got = createHash('sha256').update(zip).digest('hex');
if (got !== SHA256) throw new Error(`Checksum mismatch, file not used.\nexpected ${SHA256}\ngot      ${got}`);
fs.writeFileSync(path.join(tmp, 'sf.zip'), zip);
execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', 'sf.zip'], {
  cwd: tmp,
}); // Windows' own tar reads zip files
fs.copyFileSync(path.join(tmp, 'stockfish', FILE + '.exe'), exe);
fs.copyFileSync(path.join(tmp, 'stockfish', 'Copying.txt'), path.join(out, 'STOCKFISH-LICENSE.txt'));
fs.copyFileSync(path.join(tmp, 'stockfish', 'AUTHORS'), path.join(out, 'STOCKFISH-AUTHORS.txt'));
fs.rmSync(tmp, { recursive: true, force: true });
console.log('Stockfish is ready.');
