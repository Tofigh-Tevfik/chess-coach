import { app, BrowserWindow, ipcMain, net, shell, Menu, nativeTheme } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Service } from './service.js';
const here = path.dirname(fileURLToPath(import.meta.url));
app.setName('Chess Coach');
app.setAppUserModelId('local.chesscoach.app');
if (process.env.CHESS_COACH_DATA) app.setPath('userData', process.env.CHESS_COACH_DATA);
let win, svc;
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const resDir = app.isPackaged ? path.join(process.resourcesPath, 'data') : path.join(here, '../../resources');
    svc = new Service({
      dataDir: app.getPath('userData'),
      resDir,
      fetch: (u, o) => net.fetch(u, o),
      emit: (e) => win && !win.isDestroyed() && win.webContents.send('event', e),
    });
    const theme = svc.store.get('theme', 'dark');
    nativeTheme.themeSource = theme;
    win = new BrowserWindow({
      width: 1200,
      height: 820,
      minWidth: 900,
      minHeight: 640,
      show: false,
      backgroundColor: theme === 'dark' ? '#16181d' : '#f6f7f9',
      title: 'Chess Coach',
      icon: path.join(here, '../../build/icon.ico'),
      webPreferences: {
        preload: path.join(here, 'preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });
    win.once('ready-to-show', () => win.show());
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.loadFile(path.join(here, '../../dist/index.html'));
    const API = new Set([
      'setup',
      'settings',
      'check',
      'home',
      'games',
      'mistakes',
      'tryMove',
      'reviewed',
      'nextPuzzle',
      'puzzleAnswer',
      'openings',
      'nextDrill',
      'drillAnswer',
      'tick',
      'skipTask',
      'progress',
    ]);
    ipcMain.handle('api', async (_e, name, arg) => {
      try {
        if (name === 'openLesson') {
          const r = await svc.lessonUrl(arg);
          if (r.url) await shell.openExternal(r.url);
          return { ok: r };
        }
        if (name === 'openChess') {
          const u =
            arg?.url && /^https:\/\/www\.chess\.com\/(game|analysis)\//.test(arg.url)
              ? arg.url
              : 'https://www.chess.com/play/online';
          await shell.openExternal(u);
          return { ok: true };
        }
        if (name === 'openPuzzle') {
          if (/^https:\/\/lichess\.org\//.test(arg.url)) await shell.openExternal(arg.url);
          return { ok: true };
        }
        if (!API.has(name)) throw new Error('unknown call');
        const r = await svc[name](arg);
        if (name === 'settings' && arg.theme) nativeTheme.themeSource = arg.theme;
        return { ok: r ?? null };
      } catch (e) {
        if (!e.code) console.error(name, e);
        return {
          error: {
            code: e.code || 'internal',
            message: e.code ? e.message : 'Something went wrong. Please try again.',
          },
        };
      }
    });
    svc.start();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => svc?.stop());
}
