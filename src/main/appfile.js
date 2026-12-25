// Small settings that belong to the app and not to a player: who is active, the look, the window position.
import fs from 'node:fs';
import path from 'node:path';

export class AppFile {
  constructor(dir) {
    this.file = path.join(dir, 'app.json');
    this.data = {};
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {};
    } catch {}
  }
  get(k, d = null) {
    return this.data[k] ?? d;
  }
  set(k, v) {
    this.data[k] = v;
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data));
    fs.renameSync(this.file + '.tmp', this.file); // never leaves a half-written file
  }
}
