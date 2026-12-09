'use strict';

// Electron-обёртка: отдаёт статическую игру через привилегированную схему app://
// и не требует ни локального сервера, ни доступа к Node из страницы.

const { app, BrowserWindow, protocol, shell } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

const APP_ROOT = path.resolve(__dirname, '..');
const APP_SCHEME = 'app';
const APP_HOST = 'ironatlas';
const START_URL = `${APP_SCHEME}://${APP_HOST}/index.html`;
const SMOKE_TEST = process.argv.includes('--smoke-test');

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
      spellcheck: false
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
  }, 30000);

  mainWindow.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((resolve) => setTimeout(resolve, 2500));
      const state = await mainWindow.webContents.executeJavaScript(`({
        title: document.title,
        stats: document.getElementById('map-stats')?.textContent ?? null,
        loadingHidden: document.getElementById('loading')?.hidden ?? null,
        hasDebugHook: Boolean(window.__IRON_ATLAS__)
      })`);

      const image = await mainWindow.webContents.capturePage();
      const outputDir = app.isPackaged ? app.getPath('temp') : path.join(APP_ROOT, 'dist');
      await fs.promises.mkdir(outputDir, { recursive: true });
      const screenshotPath = path.join(outputDir, 'iron-atlas-smoke.png');
      await fs.promises.writeFile(screenshotPath, image.toPNG());

      console.log(`SMOKE_RESULT ${JSON.stringify(state)}`);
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

app.whenReady().then(() => {
  protocol.handle(APP_SCHEME, serveFile);
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
