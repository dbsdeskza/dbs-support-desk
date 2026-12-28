'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { installRendererPolicy } = require('../beta-renderer-policy');
const { createToolboxService } = require('../toolbox-service');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-toolbox-ui-'));
app.setPath('userData', root);
app.setPath('sessionData', root);
app.commandLine.appendSwitch('disable-background-networking');

async function main() {
  await app.whenReady();
  ipcMain.handle('get-app-version', () => 'local test');
  ipcMain.handle('widget-metrics', () => ({ disks: [], memory: { total: 1, used: 0 }, cpu: { currentLoad: 0 } }));
  ipcMain.handle('agent-get-status', () => ({ enrolled: false }));
  ipcMain.handle('agent-support-branding-get', () => ({ success: true, branding: { displayName: 'Example Support', tagline: '' } }));
  ipcMain.handle('agent-support-branding-clear', () => {});
  ipcMain.handle('agent-support-links-clear', () => {});
  ipcMain.handle('agent-support-links-list', () => ({ success: true, links: [] }));
  createToolboxService({
    ipcMain, app,
    shell: { openPath: async () => '', openExternal: async () => {} },
    clipboard: { writeText() {} },
    localLiveTest: true,
    localPolicyFile: path.join(__dirname, '..', 'toolbox-local-policy.json'),
    appRoot: path.join(__dirname, '..')
  }).register();
  const isolated = session.fromPartition('dbs360-toolbox-ui-test', { cache: false });
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      preload: path.join(__dirname, '..', 'local-live-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  });
  installRendererPolicy(isolated, win.webContents, path.join(__dirname, '..'));
  await win.loadFile(path.join(__dirname, '..', 'index.html'));
  await new Promise(resolve => setTimeout(resolve, 400));
  const gear = await win.webContents.executeJavaScript(`({
    display: getComputedStyle(document.getElementById('toolbox-toggle')).display,
    disabled: document.getElementById('toolbox-toggle').disabled
  })`);
  assert.notEqual(gear.display, 'none');
  assert.equal(gear.disabled, false);
  await win.webContents.executeJavaScript("document.getElementById('toolbox-toggle').click()");
  await new Promise(resolve => setTimeout(resolve, 800));
  const locked = await win.webContents.executeJavaScript("document.getElementById('toolbox-popup').innerText");
  assert.match(locked, /password/i);
  await win.webContents.executeJavaScript(`(() => {
    const input = document.getElementById('toolbox-password');
    input.value = 'wrong-password';
    input.form.requestSubmit();
  })()`);
  await new Promise(resolve => setTimeout(resolve, 500));
  const wrong = await win.webContents.executeJavaScript("document.getElementById('toolbox-popup').innerText");
  assert.match(wrong, /Incorrect toolbox password/);
  await win.webContents.executeJavaScript(`(() => {
    const input = document.getElementById('toolbox-password');
    input.value = 'DBS-Toolbox-Test';
    input.form.requestSubmit();
  })()`);
  await new Promise(resolve => setTimeout(resolve, 800));
  const tools = await win.webContents.executeJavaScript(`Array.from(document.querySelectorAll('#toolbox-popup .toolbox-item')).map(b => b.dataset.tool)`);
  assert.ok(tools.includes('disk-cleanup'));
  assert.ok(tools.includes('network-details'));
  assert.ok(tools.every(id => !String(id).startsWith('mac-')));
  console.log('Toolbox UI unlock test passed with ' + tools.length + ' Windows tools');
  win.destroy();
}
main().then(() => app.exit(0)).catch(error => { console.error(error); app.exit(1); });