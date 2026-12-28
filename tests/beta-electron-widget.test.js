'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { configureDemoProfile } = require('../beta-profile');
const { installRendererPolicy } = require('../beta-renderer-policy');

const root = process.env.BETA_WIDGET_TEST_DIR;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-widget-test-') ||
    !fs.statSync(root).isDirectory()) {
  throw new Error('Provide an existing dedicated temporary test directory.');
}
const live = path.join(root, 'live');
fs.mkdirSync(live);
app.setPath('appData', root);
app.setPath('userData', live);
app.setPath('sessionData', live);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
configureDemoProfile(app);

async function main() {
  await app.whenReady();
  let enrolled = false;
  let hostname = 'BETA-SERVER';
  const attempts = [];
  ipcMain.handle('demo-version', () => 'demo');
  ipcMain.handle('demo-pairing-code', () => 'DEMO1234');
  ipcMain.handle('demo-widget-metrics', () => ({
    disks: [{ total: 500, used: 290, usagePercent: 58 }],
    memory: { total: 16, used: 7 }, cpu: { currentLoad: 18 }
  }));
  ipcMain.handle('agent-get-status', () => ({
    enrolled, hostname, supportMode: 'on-demand', ready: false, lastError: null
  }));
  ipcMain.handle('agent-enroll', (_event, code) => {
    attempts.push(code);
    enrolled = true;
    return { success: true };
  });
  ipcMain.handle('agent-support-branding-get', () => ({
    success: true, branding: { displayName: 'Example Support', tagline: 'Demo only', accent: 'blue' }
  }));
  ipcMain.handle('agent-support-branding-clear', () => {});
  ipcMain.handle('agent-support-links-clear', () => {});
  const isolated = session.fromPartition('dbs360-demo-widget-test', { cache: false });
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      preload: path.join(__dirname, '..', 'beta-preload.js'),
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
      if (await win.webContents.executeJavaScript("!!document.getElementById('agent-link-toggle')")) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const initial = await win.webContents.executeJavaScript(`({
      hasLink: !!document.getElementById('agent-link-toggle'),
      ticketDisabled: document.querySelector('#ticket-form button[type=submit]').disabled,
      readyDisabled: document.querySelector('#support-mode option[value=ready]').disabled,
      demoNotice: document.querySelector('.preview-notice').textContent.includes('fictional data only'),
      localStyles: [...document.styleSheets].some(sheet => sheet.href && sheet.href.endsWith('/beta-local.css')),
      nodeRequire: typeof require,
      nodeProcess: typeof process,
      genericIpc: typeof window.demoAgent.invoke
    })`);
    assert.deepEqual(initial, {
      hasLink: true, ticketDisabled: true, readyDisabled: true, demoNotice: true, localStyles: true,
      nodeRequire: 'undefined', nodeProcess: 'undefined', genericIpc: 'undefined'
    });
    const formBlocked = await win.webContents.executeJavaScript(`(() => {
      document.getElementById('ticket-form').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
      return document.getElementById('ticket-status').textContent;
    })()`);
    assert.match(formBlocked, /not available in this demo/);
    await win.webContents.executeJavaScript("document.getElementById('remote-support-btn').click()");
    for (let i = 0; i < 50; i++) {
      if (await win.webContents.executeJavaScript("document.body.textContent.includes('Remote software is disabled in this demo.')")) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await win.webContents.executeJavaScript("document.body.textContent.includes('Remote software is disabled in this demo.')"), true);
    await win.webContents.executeJavaScript(`
      document.getElementById('agent-link-toggle').click();
      document.getElementById('agent-code-input').value = 'DEMO1234';
      document.getElementById('agent-enroll-btn').click();
    `);
    for (let i = 0; i < 100; i++) {
      if (await win.webContents.executeJavaScript("!!document.getElementById('agent-unlink')")) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.deepEqual(attempts, ['DEMO1234']);
    assert.equal(await win.webContents.executeJavaScript("!!document.getElementById('agent-unlink')"), true);
    hostname = '<img src=x onerror=alert(1)>';
    await win.webContents.executeJavaScript('refreshAgentLink()');
    assert.equal(await win.webContents.executeJavaScript("!!document.querySelector('#agent-link-area img')"), false);
    assert.equal(await win.webContents.executeJavaScript("document.getElementById('agent-link-area').textContent.includes('<img')"), true);
    console.log('Sandboxed beta widget rendered and simulated pairing UI passed');
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

main().then(() => app.quit()).catch(error => {
  console.error(error);
  app.exit(1);
});
