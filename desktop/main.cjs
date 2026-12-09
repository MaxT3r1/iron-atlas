'use strict';

// Electron-обёртка: отдаёт статическую игру через привилегированную схему app://
// и не требует ни локального сервера, ни доступа к Node из страницы.

const { app, BrowserWindow, ipcMain, protocol, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const APP_SCHEME = 'app';
const APP_HOST = 'ironatlas';
const START_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;
const SMOKE_TEST = process.argv.includes('--smoke-test');

if (SMOKE_TEST) {
  const smokeData = path.join(os.tmpdir(), 'iron-atlas-smoke-user-data');
  try {
    fs.rmSync(smokeData, { recursive: true, force: true });
  } catch {
    // Каталог мог не существовать или быть занят — не критично для теста.
  }
  app.setPath('userData', smokeData);
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.geojson': 'application/geo+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8'
};

protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
      stream: true
    }
  }
]);

let mainWindow = null;

function resolveFilePath(requestUrl) {
  const parsed = new URL(requestUrl);
  let pathname = decodeURIComponent(parsed.pathname);
  if (pathname === '/' || pathname === '') pathname = '/index.html';

  const relative = path.normalize(pathname).replace(/^[/\\]+/, '');
  const filePath = path.join(APP_ROOT, relative);

  if (filePath !== APP_ROOT && !filePath.startsWith(APP_ROOT + path.sep)) return null;
  return filePath;
}

async function serveFile(request) {
  const filePath = resolveFilePath(request.url);
  if (!filePath) return new Response('Forbidden', { status: 403 });

  try {
    const data = await fs.promises.readFile(filePath);
    const extension = path.extname(filePath).toLowerCase();
    return new Response(data, {
      status: 200,
      headers: {
        'Content-Type': MIME_TYPES[extension] || 'application/octet-stream',
        'Cache-Control': 'no-store'
      }
    });
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') {
      return new Response('Not Found', { status: 404 });
    }
    console.error('Failed to serve', request.url, error);
    return new Response('Internal Error', { status: 500 });
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 960,
    minHeight: 600,
    backgroundColor: '#060d16',
    autoHideMenuBar: true,
    title: 'IRON ATLAS',
    icon: path.join(APP_ROOT, 'assets', 'icon.ico'),
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      preload: path.join(__dirname, 'preload.cjs')
    }
  });

  mainWindow.setMenuBarVisibility(false);
  mainWindow.loadURL(START_URL);

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`${APP_SCHEME}://${APP_HOST}/`)) {
      event.preventDefault();
      shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_event, code, description) => {
    console.error(`Failed to load ${START_URL}: ${code} ${description}`);
    if (SMOKE_TEST) app.exit(1);
  });

  if (SMOKE_TEST) runSmokeTest();

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function runSmokeTest() {
  const timeout = setTimeout(() => {
    console.error('SMOKE_TIMEOUT');
    app.exit(1);
  }, 45000);

  mainWindow.webContents.once('did-finish-load', async () => {
    try {
      const initial = await waitFor(async () => {
        const state = await mainWindow.webContents.executeJavaScript(`({
          title: document.title,
          stats: document.getElementById('map-stats')?.textContent ?? null,
          startVisible: document.getElementById('start-screen')?.hidden === false,
          countryRows: document.querySelectorAll('#start-list .country-row').length,
          startButtonVisible: (() => {
            const button = document.getElementById('start-campaign');
            if (!button) return false;
            const rect = button.getBoundingClientRect();
            return rect.top >= 0 && rect.bottom <= window.innerHeight;
          })(),
          listScroll: (() => {
            const list = document.querySelector('.country-list');
            return list ? { client: list.clientHeight, scroll: list.scrollHeight } : null;
          })(),
          loadingHidden: document.getElementById('loading')?.hidden ?? null,
          hasDebugHook: Boolean(window.__IRON_ATLAS__),
          hasUpdater: Boolean(window.ironAtlasUpdater)
        })`);
        return state.hasDebugHook && state.startVisible && state.loadingHidden ? state : null;
      });

      if (!initial?.hasDebugHook || !initial.startVisible) {
        throw new Error(`Стартовый экран не открылся: ${JSON.stringify(initial)}`);
      }
      if (initial.countryRows < 100) {
        throw new Error(`Слишком короткий список стран: ${initial.countryRows}`);
      }
      if (!initial.hasUpdater) {
        throw new Error('Preload автообновления не загрузился');
      }

      await mainWindow.webContents.executeJavaScript(`window.__IRON_ATLAS__.startGame('de')`);
      const started = await waitFor(async () => {
        const state = await mainWindow.webContents.executeJavaScript(`({
          country: document.getElementById('hud-country')?.textContent ?? null,
          turn: document.getElementById('hud-turn')?.textContent ?? null,
          status: window.__IRON_ATLAS__?.game?.status ?? null,
          startHidden: document.getElementById('start-screen')?.hidden ?? null,
          panel: document.getElementById('province-name')?.textContent ?? null,
          equipment: document.getElementById('hud-equipment')?.textContent ?? null,
          speed: window.__IRON_ATLAS__?.game?.speed ?? null,
          time: window.__IRON_ATLAS__?.game?.time ?? null,
          templates: document.querySelectorAll('#division-template option').length,
          buildings: document.querySelectorAll('.building-row').length
        })`);
        return state.startHidden === true && state.status === 'playing' ? state : null;
      });

      if (!started.country?.includes('Германия')) {
        throw new Error(`Кампания не началась: ${JSON.stringify(started)}`);
      }

      // Ставим на паузу и ждём, пока исчезнет стартовый тост, чтобы
      // скриншот показывал чистую карту.
      await mainWindow.webContents.executeJavaScript(`window.__IRON_ATLAS__.setSpeed(0); true`);
      await new Promise((resolve) => setTimeout(resolve, 5200));
      const image = await mainWindow.webContents.capturePage();
      const outputDir = app.isPackaged ? app.getPath('temp') : path.join(APP_ROOT, 'dist');
      await fs.promises.mkdir(outputDir, { recursive: true });
      const screenshotPath = path.join(outputDir, 'iron-atlas-smoke.png');
      await fs.promises.writeFile(screenshotPath, image.toPNG());

      await mainWindow.webContents.executeJavaScript(`window.__IRON_ATLAS__.advance(2); true`);
      const afterAdvance = await waitFor(async () => {
        const state = await mainWindow.webContents.executeJavaScript(`({
          time: window.__IRON_ATLAS__?.game?.time ?? null,
          turn: document.getElementById('hud-turn')?.textContent ?? null,
          status: window.__IRON_ATLAS__?.game?.status ?? null,
          treasury: document.getElementById('hud-treasury')?.textContent ?? null,
          equipment: document.getElementById('hud-equipment')?.textContent ?? null,
          divisions: window.__IRON_ATLAS__?.game?.stats?.playerDivisions ?? null
        })`);
        return state.time >= started.time + 2 ? state : null;
      });

      const result = {
        ...initial,
        gameCountry: started.country,
        gameTime: started.turn,
        gamePanel: started.panel,
        gameEquipment: started.equipment,
        gameTemplates: started.templates,
        gameBuildings: started.buildings,
        gameSpeed: started.speed,
        timeAfterAdvance: afterAdvance.time,
        turnAfterAdvance: afterAdvance.turn,
        gameStatus: afterAdvance.status,
        treasuryAfterAdvance: afterAdvance.treasury,
        equipmentAfterAdvance: afterAdvance.equipment,
        divisionsAfterAdvance: afterAdvance.divisions
      };

      console.log(`SMOKE_RESULT ${JSON.stringify(result)}`);
      console.log(`SMOKE_SCREENSHOT ${screenshotPath}`);
      clearTimeout(timeout);
      app.quit();
    } catch (error) {
      clearTimeout(timeout);
      console.error('SMOKE_ERROR', error);
      app.exit(1);
    }
  });
}

async function waitFor(check, { attempts = 80, delay = 200 } = {}) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const result = await check();
    if (result) return result;
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw new Error('SMOKE_WAIT_TIMEOUT');
}

function sendUpdateStatus(status) {
  try {
    const logFile = path.join(app.getPath('userData'), 'updater.log');
    fs.appendFileSync(logFile, `${new Date().toISOString()} ${JSON.stringify(status)}\n`);
  } catch {
    // Лог автообновления не критичен для игры.
  }
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('update-status', status);
  }
}

function setupAutoUpdater() {
  ipcMain.on('update-install', () => {
    autoUpdater.quitAndInstall();
  });
  ipcMain.on('update-check', () => {
    if (!app.isPackaged) return;
    autoUpdater.checkForUpdates().catch((error) => {
      console.error('Update check failed:', error);
    });
  });

  if (SMOKE_TEST || !app.isPackaged) return;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowPrerelease = false;
  autoUpdater.logger = console;

  autoUpdater.on('checking-for-update', () => {
    sendUpdateStatus({ state: 'checking' });
  });
  autoUpdater.on('update-available', (info) => {
    sendUpdateStatus({ state: 'available', version: info.version });
  });
  autoUpdater.on('update-not-available', () => {
    sendUpdateStatus({ state: 'none' });
  });
  autoUpdater.on('download-progress', (progress) => {
    sendUpdateStatus({
      state: 'downloading',
      percent: Math.round(progress.percent || 0)
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    sendUpdateStatus({ state: 'downloaded', version: info.version });
  });
  autoUpdater.on('error', (error) => {
    console.error('Auto-update error:', error);
    sendUpdateStatus({ state: 'error', message: String(error?.message ?? error) });
  });

  const check = () => {
    autoUpdater.checkForUpdates().catch((error) => {
      console.error('Update check failed:', error);
    });
  };
  setTimeout(check, 10000);
  setInterval(check, 6 * 60 * 60 * 1000);
}

app.whenReady().then(() => {
  protocol.handle(APP_SCHEME, serveFile);
  createWindow();
  setupAutoUpdater();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
