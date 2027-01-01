'use strict';

const path = require('node:path');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { configureDemoProfile } = require('./beta-profile');
const { installRendererPolicy } = require('./beta-renderer-policy');
const { assertDemoEnvironment, verifyDemoEmulators } = require('./beta-widget-environment');
const demoDevice = require('./beta-device-fixture');

let started = false;

async function createBetaWidget({ show = false } = {}) {
  if (started || app.isReady()) throw new Error('The demo widget must be initialized once before Electron is ready.');
  assertDemoEnvironment(process.env);
  const pairingCode = process.env.BETA_WIDGET_PAIRING_CODE;
  if (!/^[A-Z0-9]{8}$/.test(pairingCode || '')) throw new Error('A fictional demo pairing code is required.');
  started = true;
  configureDemoProfile(app);
  if (!app.requestSingleInstanceLock()) throw new Error('The Support demo is already running.');
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('disable-component-update');
  await verifyDemoEmulators(process.env);
  await app.whenReady();

  const { version } = require('./package.json');
  ipcMain.handle('demo-version', () => `demo ${version}`);
  ipcMain.handle('demo-pairing-code', () => pairingCode);
  ipcMain.handle('demo-widget-metrics', () => {
    const { metrics } = demoDevice.snapshot(version);
    const gb = 1024 ** 3;
    return {
      disks: [{ total: metrics.diskTotal * gb, used: (metrics.diskTotal - metrics.diskFree) * gb,
        usagePercent: (metrics.diskTotal - metrics.diskFree) * 100 / metrics.diskTotal }],
      memory: { total: metrics.memTotal * gb, used: metrics.memUsed * gb },
      cpu: { currentLoad: metrics.cpuLoad }
    };
  });
  let win = null;
  require('./agent').init({
    onReadiness() {},
    focusWidget: () => {
      if (!win || win.isDestroyed()) return;
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    },
    onIncidents: () => { if (win && !win.isDestroyed()) win.webContents.send('agent-incidents-changed'); }
  });
  const isolated = session.fromPartition('dbs360-beta-widget', { cache: false });
  win = new BrowserWindow({
    width: 400, height: 800, minWidth: 380, minHeight: 600, show,
    title: 'DBS360 Support - Limited Demo',
    webPreferences: {
      session: isolated,
      preload: path.join(__dirname, 'beta-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false
    }
  });
  installRendererPolicy(isolated, win.webContents, __dirname);
  await win.loadFile(path.join(__dirname, 'index.html'));
  return win;
}

module.exports = { createBetaWidget };
