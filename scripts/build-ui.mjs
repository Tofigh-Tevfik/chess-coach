import { build } from 'esbuild';
import fs from 'node:fs';
fs.mkdirSync('dist', { recursive: true });
fs.copyFileSync('src/ui/index.html', 'dist/index.html');
await build({
  entryPoints: { app: 'src/ui/app.jsx' },
  bundle: true,
  outdir: 'dist',
  minify: true,
  jsx: 'automatic',
  jsxImportSource: 'preact',
  loader: { '.svg': 'dataurl', '.png': 'dataurl' },
  target: 'chrome140',
  logLevel: 'info',
});
