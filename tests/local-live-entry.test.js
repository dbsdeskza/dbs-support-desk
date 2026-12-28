'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createRequire } = require('node:module');
const { app, dialog, ipcMain } = require('electron');

const appRoot = process.env.LOCAL_LIVE_APP_ROOT || path.resolve(__dirname, '..');
if (process.env.LOCAL_LIVE_APP_ROOT &&
    appRoot !== path.resolve(__dirname, '..', 'dist', 'local-live', 'win-unpacked', 'resources', 'app.asar')) {
  throw new Error('The packaged test must use the dedicated local-live app archive.');
}
const { autoUpdater } = createRequire(path.join(appRoot, 'main.js'))('electron-updater');
const root = process.env.LOCAL_LIVE_ENTRY_TEST_DIR;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-live-entry-test-') ||
    !fs.statSync(root).isDirectory()) {
  throw new Error('Provide an existing dedicated temporary test directory.');
}
const profile = path.join(root, 'dbs-support-desk');
fs.mkdirSync(profile);
const file = path.join(profile, 'edudesk-device.json');
const record = JSON.stringify({ deviceId: 'fixture', deviceKey: 'fixture-key', tenantId: 'fixture-tenant', supportMode: 'on-demand' });
fs.writeFileSync(file, record);
app.setPath('appData', root);
app.setPath('userData', path.join(root, 'unused-profile'));
app.setPath('sessionData', path.join(root, 'unused-profile'));
app.commandLine.appendSwitch('disable-background-networking');
let updateCalls = 0;
autoUpdater.setFeedURL = () => { updateCalls += 1; throw new Error('Unexpected updater use'); };
autoUpdater.checkForUpdates = () => { updateCalls += 1; throw new Error('Unexpected updater use'); };
app.setLoginItemSettings = () => { throw new Error('Unexpected startup registration'); };
dialog.showMessageBox = async () => ({ response: 0 });

let agentStarted = false;
const agentPath = require.resolve(path.join(appRoot, 'live-agent.js'));
require.cache[agentPath] = {
  id: agentPath, filename: agentPath, loaded: true,
  exports: {
    hasSupportPreference: () => true,
    init(options) {
      assert.equal(options.allowLiveAgent, true);
      assert.equal(app.getPath('userData'), profile);
      assert.equal(app.getPath('sessionData'), profile);
      agentStarted = true;
      ipcMain.handle('agent-get-status', () => ({
        enrolled: true, hostname: 'TEST-HOST', supportMode: 'on-demand', ready: false
      }));
      ipcMain.handle('agent-support-branding-get', () => ({
        success: true, branding: { displayName: 'Example Support', tagline: '' }
      }));
      ipcMain.handle('agent-support-branding-clear', () => {});
      ipcMain.handle('agent-support-links-clear', () => {});
    }
  }
};
const timeout = setTimeout(() => {
  console.error('Local live desktop entry test timed out');
  app.exit(1);
}, 45000);
app.on('browser-window-created', (_event, win) => {
  win.hide();
  win.webContents.once('did-finish-load', async () => {
    try {
      for (let i = 0; i < 100; i++) {
        if (agentStarted && await win.webContents.executeJavaScript("!!document.getElementById('agent-unlink')")) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.equal(agentStarted, true);
      assert.equal(fs.readFileSync(file, 'utf8'), record);
      assert.equal(await win.webContents.executeJavaScript("document.querySelector('#ticket-form button[type=submit]').disabled"), true);
      assert.equal(await win.webContents.executeJavaScript("typeof require"), 'undefined');
      await new Promise(resolve => setTimeout(resolve, 3500));
      assert.equal(updateCalls, 0);
      assert.equal(fs.readFileSync(file, 'utf8'), record);
      clearTimeout(timeout);
      console.log('Local live desktop entry test passed with mock agent');
      app.exit(0);
    } catch (error) {
      clearTimeout(timeout);
      console.error(error);
      app.exit(1);
    }
  });
});
require(path.join(appRoot, 'local-live-main.js'));
