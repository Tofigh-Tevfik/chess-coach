const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const css = fs.readFileSync('node_modules/chessground/assets/chessground.cburnett.css', 'utf8');
const uri = css.match(/knight\.white[^{]*\{[^}]*url\(['"]?(data:[^'")]+)/)[1];
app.whenReady().then(async () => {
  const imgs = [];
  const w = new BrowserWindow({
    width: 256,
    height: 256,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  });
  await w.loadURL('data:text/html,' + encodeURIComponent('<canvas id=c></canvas>'));
  for (const s of [256, 128, 64, 48, 32, 16]) {
    const b = await w.webContents.executeJavaScript(
      `new Promise(r=>{const c=document.getElementById('c'),i=new Image();c.width=c.height=${s};i.onload=()=>{const x=c.getContext('2d');x.fillStyle='#2c7a4b';x.beginPath();x.roundRect(0,0,${s},${s},${s}*.2);x.fill();x.drawImage(i,${s}*.08,${s}*.06,${s}*.84,${s}*.84);r(c.toDataURL().split(',')[1])};i.src=${JSON.stringify(uri)}})`,
    );
    imgs.push([s, Buffer.from(b, 'base64')]);
  }
  const h = Buffer.alloc(6 + 16 * imgs.length);
  h.writeUInt16LE(1, 2);
  h.writeUInt16LE(imgs.length, 4);
  let o = h.length;
  imgs.forEach(([s, b], i) => {
    const p = 6 + 16 * i;
    h[p] = h[p + 1] = s % 256;
    h.writeUInt16LE(1, p + 4);
    h.writeUInt16LE(32, p + 6);
    h.writeUInt32LE(b.length, p + 8);
    h.writeUInt32LE(o, p + 12);
    o += b.length;
  });
  fs.writeFileSync('build/icon.ico', Buffer.concat([h, ...imgs.map((x) => x[1])]));
  fs.writeFileSync('build/icon.png', imgs[0][1]);
  app.quit();
});
