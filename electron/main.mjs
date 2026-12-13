// Processo principal do aplicativo desktop Sonar Caju.
// Sobe o motor local SQLite + coletor silencioso em segundo plano + verificador de
// atualizações via GitHub Releases + bandeja do sistema.
import { app, BrowserWindow, Tray, Menu, ipcMain, shell, dialog, nativeImage, Notification } from 'electron';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startLocalEngine } from './engine.mjs';
import { createCollectorManager } from './collectorManager.mjs';
import { loadDesktopConfig, saveDesktopConfig } from './desktopConfig.mjs';
import { createUpdateManager } from './updater.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const APP_ROOT = resolve(__dirname, '..');
const START_HIDDEN = process.argv.includes('--hidden');
const DEV_SERVER_URL = process.env.SONAR_DEV_URL || '';

// Identificador para notificações nativas do Windows 10/11.
if (process.platform === 'win32') {
  app.setAppUserModelId('com.sonarcaju.desktop');
}

// Garante apenas uma instância rodando; reabrir traz a janela existente para frente.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let engine = null;
let collector = null;
let updater = null;
let desktopConfig = null;
let isQuitting = false;
let configFilePath = null;
let latestCollectorStatus = null;
let latestUpdateState = null;

function resolveDataFile(relativePath) {
  if (app.isPackaged) {
    const inResources = join(process.resourcesPath, relativePath);
    if (existsSync(inResources)) return inResources;
  }
  return join(APP_ROOT, relativePath);
}

function resolveIconPath(filename) {
  if (app.isPackaged) {
    const inResources = join(process.resourcesPath, 'build', filename);
    if (existsSync(inResources)) return inResources;
  }
  return join(APP_ROOT, 'build', filename);
}

function applyAutoStartSetting(enabled) {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: Boolean(enabled),
      args: ['--hidden']
    });
  } catch {
    // Alguns ambientes não suportam login item.
  }
}

function safeOpenExternal(url) {
  try {
    const parsed = new URL(url);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      shell.openExternal(parsed.toString());
    }
  } catch {
    // URL inválida ignorada.
  }
}

function createWindow() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.show();
    mainWindow.focus();
    return mainWindow;
  }

  const iconPath = resolveIconPath('icon.png');
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 960,
    minHeight: 640,
    show: false,
    backgroundColor: '#f6f4ef',
    title: 'Sonar Caju',
    icon: existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    safeOpenExternal(url);
    return { action: 'deny' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    const isLocalFile = url.startsWith('file://');
    const isDevUrl = DEV_SERVER_URL && url.startsWith(DEV_SERVER_URL);
    if (!isLocalFile && !isDevUrl) {
      event.preventDefault();
      safeOpenExternal(url);
    }
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && desktopConfig?.closeToTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.once('ready-to-show', () => {
    if (!START_HIDDEN || mainWindow._showRequested) {
      mainWindow.show();
    }
  });

  if (DEV_SERVER_URL) {
    mainWindow.loadURL(DEV_SERVER_URL);
  } else {
    mainWindow.loadFile(join(APP_ROOT, 'dist', 'index.html'));
  }

  return mainWindow;
}

function showMainWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    const win = createWindow();
    win._showRequested = true;
    return;
  }
  mainWindow._showRequested = true;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function showUpdateNotification(upd) {
  if (!Notification.isSupported()) return;
  try {
    const iconPath = resolveIconPath('icon.png');
    const n = new Notification({
      title: `Atualização disponível · Sonar Caju v${upd.latestVersion}`,
      body: 'Uma nova versão está pronta para instalar. Clique para atualizar mantendo seu histórico.',
      icon: existsSync(iconPath) ? iconPath : undefined
    });
    n.on('click', () => showMainWindow());
    n.show();
  } catch {
    // Falha de notificação do SO não interrompe o aplicativo.
  }
}

function updateTray() {
  if (!tray) return;
  const status = latestCollectorStatus;
  const upd = latestUpdateState;
  const pending = (status?.queue?.pending ?? 0) + (status?.queue?.running ?? 0);
  const paused = Boolean(status?.paused);
  const hasUpdate = upd?.status === 'available';

  const tooltip = hasUpdate
    ? `Sonar Caju · Nova versão v${upd.latestVersion} disponível`
    : status?.status === 'collecting'
      ? `Sonar Caju · Coletando em segundo plano (${pending} na fila)`
      : paused
        ? 'Sonar Caju · Coleta pausada'
        : 'Sonar Caju · Em segundo plano';
  tray.setToolTip(tooltip);

  const template = [{ label: 'Abrir Sonar Caju', click: () => showMainWindow() }];

  if (hasUpdate) {
    template.push({
      label: `Baixar atualização (v${upd.latestVersion})`,
      click: () => {
        showMainWindow();
        updater?.downloadAndInstall().catch(() => {});
      }
    });
  }

  template.push(
    { type: 'separator' },
    {
      label:
        status?.status === 'collecting'
          ? `Coletando (${pending} na fila)`
          : paused
            ? 'Status: pausado'
            : `Status: ocioso (${status?.today?.used ?? 0}/${status?.today?.limit ?? 200} hoje)`,
      enabled: false
    },
    {
      label: 'Atualizar próximos fins de semana agora',
      click: () => collector?.triggerBackgroundSweep().catch(() => {})
    },
    {
      label: paused ? 'Retomar coleta em segundo plano' : 'Pausar coleta em segundo plano',
      click: () => (paused ? collector?.resume() : collector?.pause())
    },
    {
      label: 'Verificar atualizações do aplicativo',
      click: () => {
        showMainWindow();
        updater?.checkNow({ manual: true }).catch(() => {});
      }
    },
    { type: 'separator' },
    {
      label: 'Sair do Sonar Caju',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  );

  tray.setContextMenu(Menu.buildFromTemplate(template));
}

function setupTray() {
  const trayPath = resolveIconPath('tray-icon.png');
  const icon = existsSync(trayPath) ? nativeImage.createFromPath(trayPath) : nativeImage.createEmpty();
  tray = new Tray(icon);
  tray.on('double-click', () => showMainWindow());
  updateTray();
}

function broadcastStatus(status) {
  latestCollectorStatus = status;
  updateTray();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('sonar:collector-status-update', status);
  }
}

function broadcastUpdate(upd) {
  latestUpdateState = upd;
  updateTray();
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('sonar:update-state-change', upd);
  }
}

function registerIpc() {
  ipcMain.handle('sonar:engine-info', () => ({
    apiUrl: engine.apiUrl,
    apiToken: engine.apiToken,
    version: app.getVersion()
  }));

  ipcMain.handle('sonar:collector-status', () => collector.getStatus());
  ipcMain.handle('sonar:collector-pause', () => collector.pause());
  ipcMain.handle('sonar:collector-resume', () => collector.resume());
  ipcMain.handle('sonar:collector-sweep', () => collector.triggerBackgroundSweep());

  ipcMain.handle('sonar:update-state', () => updater.getState());
  ipcMain.handle('sonar:update-check', () => updater.checkNow({ manual: true }));
  ipcMain.handle('sonar:update-download', () => updater.downloadAndInstall());
  ipcMain.handle('sonar:update-dismiss', () => updater.dismiss());

  ipcMain.handle('sonar:config-get', () => desktopConfig);
  ipcMain.handle('sonar:config-save', (_event, patch) => {
    desktopConfig = saveDesktopConfig(configFilePath, patch);
    applyAutoStartSetting(desktopConfig.autoStart);
    collector.applyConfig();
    return desktopConfig;
  });

  ipcMain.handle('sonar:export-observations', async () => {
    const observations = engine.exportAllObservations();
    const defaultName = `sonar-observations-${new Date().toISOString().slice(0, 10)}.json`;
    const result = await dialog.showSaveDialog(mainWindow || undefined, {
      title: 'Exportar observações do Sonar Caju',
      defaultPath: join(app.getPath('documents'), defaultName),
      filters: [{ name: 'JSON', extensions: ['json'] }]
    });
    if (result.canceled || !result.filePath) {
      return { canceled: true, count: observations.length };
    }
    writeFileSync(result.filePath, JSON.stringify(observations, null, 2), 'utf-8');
    return { canceled: false, path: result.filePath, count: observations.length };
  });
}

app.on('second-instance', () => {
  showMainWindow();
});

app.on('window-all-closed', () => {
  if (!desktopConfig?.closeToTray) app.quit();
});

app.on('before-quit', async (event) => {
  if (isQuitting && !engine && !collector && !updater) return;
  event.preventDefault();
  isQuitting = true;
  const u = updater;
  const c = collector;
  const e = engine;
  updater = null;
  collector = null;
  engine = null;
  try {
    if (u) u.stop();
    if (c) await c.stop();
    if (e) await e.close();
  } finally {
    app.exit(0);
  }
});

app.whenReady().then(async () => {
  const userData = app.getPath('userData');
  configFilePath = join(userData, 'desktop-config.json');
  desktopConfig = loadDesktopConfig(configFilePath);
  applyAutoStartSetting(desktopConfig.autoStart);

  engine = await startLocalEngine({
    dbPath: join(userData, 'sonar.db'),
    listingsPath: resolveDataFile('data/listings.json'),
    seedPath: resolveDataFile('data/observations.json'),
    dailyLimit: desktopConfig.dailyLimit
  });

  collector = createCollectorManager({
    engine,
    getConfig: () => desktopConfig,
    onStatus: broadcastStatus
  });

  updater = createUpdateManager({
    currentVersion: app.getVersion(),
    apiBaseUrl: process.env.SONAR_UPDATE_API_URL || 'https://api.github.com',
    downloadsDir: join(app.getPath('downloads'), 'Sonar Caju Atualizacoes'),
    onStateChange: broadcastUpdate,
    onNotifyAvailable: showUpdateNotification,
    openExternal: safeOpenExternal,
    openInstaller: async (filePath) => {
      if (process.env.SONAR_UPDATE_NO_EXEC === '1') return;
      await shell.openPath(filePath);
    },
    quitApp: () => {
      if (process.env.SONAR_UPDATE_NO_EXEC === '1') return;
      isQuitting = true;
      app.quit();
    }
  });

  latestCollectorStatus = collector.getStatus();
  latestUpdateState = updater.getState();

  registerIpc();
  setupTray();
  collector.start();
  updater.start();

  if (!START_HIDDEN) {
    createWindow();
  }
});
