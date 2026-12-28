'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { installRendererPolicy } = require('../beta-renderer-policy');

const root = process.env.LOCAL_LIVE_RENDERER_TEST_DIR;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-live-renderer-test-') ||
    !fs.statSync(root).isDirectory()) {
  throw new Error('Provide an existing dedicated temporary test directory.');
}
app.setPath('userData', root);
app.setPath('sessionData', root);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');

async function main() {
  await app.whenReady();
  let enrolled = true;
  let unlinkCalls = 0;
  let remoteCalls = 0;
  ipcMain.handle('get-app-version', () => 'local test');
  ipcMain.handle('widget-metrics', () => ({
    disks: [{ total: 500, used: 290, usagePercent: 58 }],
    memory: { total: 16, used: 7 }, cpu: { currentLoad: 18 }
  }));
  ipcMain.handle('agent-get-status', () => ({
    enrolled, hostname: 'TEST-HOST', supportMode: 'on-demand', ready: false
  }));
  ipcMain.handle('agent-support-branding-get', () => ({
    success: true, branding: { displayName: 'Example Support', tagline: '' }
  }));
  ipcMain.handle('agent-support-branding-clear', () => {});
  ipcMain.handle('agent-support-links-clear', () => {});
  ipcMain.handle('agent-unlink', () => {
    unlinkCalls += 1;
    enrolled = false;
    return { success: true };
  });
  ipcMain.handle('launch-remote-support', () => {
    remoteCalls += 1;
    return { success: true };
  });
  const isolated = session.fromPartition('dbs360-live-renderer-test', { cache: false });
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      preload: path.join(__dirname, '..', 'local-live-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false
    }
  });
  try {
    const widgetRoot = path.resolve(__dirname, '..');
    installRendererPolicy(isolated, win.webContents, widgetRoot);
    await win.loadFile(path.join(widgetRoot, 'index.html'));
    for (let i = 0; i < 100; i++) {
      if (await win.webContents.executeJavaScript("!!document.getElementById('agent-unlink')")) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const initial = await win.webContents.executeJavaScript(`({
      hasLink: !!document.getElementById('agent-unlink'),
      ticketDisabled: document.querySelector('#ticket-form button[type=submit]').disabled,
      readyDisabled: document.querySelector('#support-mode option[value=ready]').disabled,
      liveNotice: document.querySelector('.preview-notice').textContent.includes('Local live test'),
      nodeRequire: typeof require,
      nodeProcess: typeof process
    })`);
    assert.deepEqual(initial, {
      hasLink: true, ticketDisabled: true, readyDisabled: false, liveNotice: true,
      nodeRequire: 'undefined', nodeProcess: 'undefined'
    });
    const blocked = await win.webContents.executeJavaScript(`(async () => {
      try { await window.localLiveWidget.invoke('send-ticket', {}); return false; }
      catch { return true; }
    })()`);
    assert.equal(blocked, true);
    await win.webContents.executeJavaScript("document.getElementById('remote-support-btn').click()");
    for (let i = 0; i < 50 && !remoteCalls; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(remoteCalls, 1);
    await win.webContents.executeJavaScript("document.getElementById('agent-unlink').click()");
    assert.equal(unlinkCalls, 0);
    assert.match(await win.webContents.executeJavaScript("document.getElementById('agent-unlink').textContent"), /Confirm unlink/);
    await win.webContents.executeJavaScript("document.getElementById('agent-unlink').click()");
    for (let i = 0; i < 50 && !unlinkCalls; i++) await new Promise(resolve => setTimeout(resolve, 20));
    assert.equal(unlinkCalls, 1);
    console.log('Sandboxed local live renderer tests passed');
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

main().then(() => app.quit()).catch(error => {
  console.error(error);
  app.exit(1);
});
