import { app, BrowserWindow, dialog, ipcMain, net, screen, shell, Menu, nativeTheme } from 'electron';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Service } from './service.js';
import { ApiError } from './chesscom.js';
const here = path.dirname(fileURLToPath(import.meta.url));
app.setName('Chess Coach');
app.setAppUserModelId('local.chesscoach.app');
if (process.env.CHESS_COACH_DATA) app.setPath('userData', process.env.CHESS_COACH_DATA);
let win, svc;

/** The last window position, if it is still on a connected screen. */
function windowPlace() {
  const area = screen.getPrimaryDisplay().workAreaSize,
    size = { width: Math.min(1200, area.width), height: Math.min(840, area.height) },
    b = svc.app.get('window');
  if (![b?.x, b?.y, b?.width, b?.height].every(Number.isFinite)) return size;
  const { workArea: a } = screen.getDisplayMatching(b),
    onScreen = b.x < a.x + a.width - 100 && b.x + b.width > a.x + 100 && b.y >= a.y - 10 && b.y < a.y + a.height - 100;
  return onScreen ? b : size;
}

function createWindow() {
  const theme = svc.app.get('theme', 'dark');
  nativeTheme.themeSource = theme;
  win = new BrowserWindow({
    ...windowPlace(),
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
  if (svc.app.get('maximized')) win.maximize();
  win.once('ready-to-show', () => win.show());
  win.on('close', () => {
    try {
      svc.app.set('maximized', win.isMaximized());
      svc.app.set('window', win.getNormalBounds());
    } catch {}
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.url !== win.webContents.getURL() && e.preventDefault());
  let crashes = 0;
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit' && ++crashes <= 3) win.reload();
  });
  win.loadFile(path.join(here, '../../dist/index.html'));
}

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
/** Calls that open the browser. Only known sites can be opened. */
const OPEN = {
  async openLesson(arg) {
    const r = await svc.lessonUrl(arg);
    if (r.url) await shell.openExternal(r.url);
    return r;
  },
  async openChess(arg) {
    const known = /^https:\/\/www\.chess\.com\/(game|analysis)\//.test(arg?.url || '');
    await shell.openExternal(known ? arg.url : 'https://www.chess.com/play/online');
  },
  async openPuzzle(arg) {
    if (/^https:\/\/lichess\.org\//.test(arg?.url || '')) await shell.openExternal(arg.url);
  },
};
async function handle(_e, name, arg) {
  try {
    if (Object.hasOwn(OPEN, name)) return { ok: (await OPEN[name](arg)) ?? true };
    if (!API.has(name)) throw new Error('unknown call');
    const r = await svc[name](arg);
    if (name === 'settings' && arg.theme) nativeTheme.themeSource = arg.theme;
    return { ok: r ?? null };
  } catch (e) {
    const known = e instanceof ApiError; // only these messages are written for the user
    if (!known) console.error(name, e);
    return {
      error: {
        code: known ? e.code : 'internal',
        message: known ? e.message : 'Something went wrong. Please try again.',
      },
    };
  }
}

function start() {
  Menu.setApplicationMenu(null);
  svc = new Service({
    dataDir: app.getPath('userData'),
    resDir: app.isPackaged ? path.join(process.resourcesPath, 'data') : path.join(here, '../../resources'),
    fetch: (u, o) => net.fetch(u, o),
    emit: (e) => win && !win.isDestroyed() && win.webContents.send('event', e),
  });
  ipcMain.handle('api', handle);
  createWindow();
  svc.start();
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app
    .whenReady()
    .then(start)
    .catch((e) => {
      // Never fail silently: without this, a double-click on the icon would seem to do nothing.
      console.error(e);
      dialog.showErrorBox(
        'Chess Coach could not start',
        `Restart your PC and try again. If that does not help, install Chess Coach again; your progress is kept.\n\nDetails: ${e.message}`,
      );
      app.exit(1);
    });
  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => svc?.stop());
}
