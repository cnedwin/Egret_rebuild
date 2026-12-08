// SPDX-License-Identifier: Apache-2.0
/**
 * Egret Wing Electron Cross-Platform Desktop Shell (`Windows .exe` & `macOS .dmg`)
 * Boots `createWingServer` directly inside Electron's embedded Node runtime (zero external Node required!),
 * registers global hotkeys, system tray, native dialogs, and crash auto-recovery.
 */
const path = require('node:path');
const { app, BrowserWindow, Tray, Menu, globalShortcut, shell, nativeImage, ipcMain, Notification } = require('electron');
const { pathToFileURL } = require('node:url');

let mainWindow = null;
let tray = null;
let wingApp = null;
let watchdogRestarts = 0;

async function bootEmbeddedServer() {
  process.env.EGRET_WING_DESKTOP_SHELL = '1';
  process.env.EGRET_WING_WATCHDOG_RESTARTS = String(watchdogRestarts);
  const serverEntry = pathToFileURL(path.resolve(__dirname, '../../server/index.mjs')).href;
  const { createWingServer } = await import(serverEntry);
  const { engineSourcesFromEnvironment } = await import(
    pathToFileURL(path.resolve(__dirname, '../../server/engine-versions.mjs')).href
  );
  wingApp = await createWingServer({
    host: '127.0.0.1',
    port: 0,
    protectTemplates: true,
    engineSources: engineSourcesFromEnvironment()
  });
  return wingApp.url;
}

async function createMainWindow(serverUrl) {
  const iconPath = path.resolve(__dirname, '../../public/brand/png/egret7-appicon-dark-256.png');
  mainWindow = new BrowserWindow({
    width: 1520,
    height: 940,
    minWidth: 1160,
    minHeight: 720,
    backgroundColor: '#0B141B',
    title: '白鹭引擎 7 · Egret Wing',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  await mainWindow.loadURL(`${serverUrl}/?desktop=1`);

  // Renderer crash auto-recovery
  mainWindow.webContents.on('render-process-gone', async () => {
    watchdogRestarts++;
    process.env.EGRET_WING_WATCHDOG_RESTARTS = String(watchdogRestarts);
    if (mainWindow && !mainWindow.isDestroyed()) {
      await mainWindow.reload();
    }
  });
}

// Windows shows an app's notifications under its application id, the installer's appId.
if (process.platform === 'win32') app.setAppUserModelId('com.egret.wing.studio');

// The workbench tells of a build that ended, failed or stopped making progress; a click brings the window back.
ipcMain.on('egret-wing:notify', (event, message) => {
  if (!mainWindow || event.sender !== mainWindow.webContents || !Notification.isSupported()) return;
  const notice = new Notification({
    title: String(message?.title ?? '').slice(0, 120),
    body: String(message?.body ?? '').slice(0, 400),
    icon: path.resolve(__dirname, '../../public/brand/png/egret7-appicon-dark-256.png')
  });
  notice.on('click', () => {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  });
  notice.show();
});

app.whenReady().then(async () => {
  const serverUrl = await bootEmbeddedServer();
  await createMainWindow(serverUrl);

  const iconImg = nativeImage.createFromPath(path.resolve(__dirname, '../../public/brand/png/egret7-favicon-32.png'));
  tray = new Tray(iconImg);
  tray.setToolTip('白鹭引擎 7 · Egret Wing');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '打开 Egret Wing 主窗口', click: () => { mainWindow?.show(); mainWindow?.focus(); } },
    { label: '在浏览器中打开本地端点', click: () => shell.openExternal(serverUrl) },
    { type: 'separator' },
    { label: '退出 Egret Wing', click: () => app.quit() }
  ]));

  globalShortcut.register('Alt+Shift+W', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
});

app.on('will-quit', async () => {
  globalShortcut.unregisterAll();
  if (wingApp) {
    try { await wingApp.close(); } catch {}
  }
});
