'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { createBetaWidget } = require('../beta-widget-host');

const root = process.env.BETA_WIDGET_TEST_DIR;
const code = process.env.BETA_WIDGET_PAIRING_CODE;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-widget-test-') ||
    !fs.statSync(root).isDirectory() || !/^[A-Z0-9]{8}$/.test(code || '')) {
  throw new Error('Provide a dedicated temporary test directory and demo pairing code.');
}
const live = path.join(root, 'live');
fs.mkdirSync(live);
fs.writeFileSync(path.join(live, 'edudesk-device.json'), 'live profile marker');
app.setPath('appData', root);
app.setPath('userData', live);
app.setPath('sessionData', live);
const widget = createBetaWidget({ show: false });

async function main() {
  const win = await widget;
  const demo = app.getPath('userData');
  try {
    for (let i = 0; i < 100; i++) {
      if (await win.webContents.executeJavaScript("!!document.getElementById('agent-link-toggle')")) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await win.webContents.executeJavaScript("!!document.getElementById('agent-link-toggle')"), true);
    await win.webContents.executeJavaScript(`
      document.getElementById('agent-link-toggle').click();
      document.getElementById('agent-code-input').value = ${JSON.stringify(code)};
      document.getElementById('agent-enroll-btn').click();
    `);
    let status;
    for (let i = 0; i < 200; i++) {
      status = await win.webContents.executeJavaScript('window.demoAgent.getStatus()');
      if (status.lastSeen || status.lastError) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal(status.enrolled, true);
    assert.equal(status.lastError, null);
    assert.ok(status.lastSeen, 'Demo heartbeat did not complete');
    assert.equal(status.hostname, 'BETA-SERVER');
    if (process.env.BETA_WIDGET_HOLD_OPEN === '1') {
      console.log('Demo widget connected; waiting for test.');
      fs.writeFileSync(path.join(root, 'widget-ready'), 'ready');
      for (let i = 0; i < 400 && !fs.existsSync(path.join(root, 'widget-release')); i++) {
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      if (!fs.existsSync(path.join(root, 'widget-release'))) throw new Error('Widget test release timed out.');
    }
    for (let i = 0; i < 100; i++) {
      if (await win.webContents.executeJavaScript("!!document.getElementById('agent-unlink')")) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    assert.equal(await win.webContents.executeJavaScript("!!document.getElementById('agent-unlink')"), true);
    await win.webContents.executeJavaScript("document.getElementById('agent-unlink').click()");
    for (let i = 0; i < 100; i++) {
      if (!(await win.webContents.executeJavaScript('window.demoAgent.getStatus()')).enrolled) break;
      await new Promise(resolve => setTimeout(resolve, 100));
    }
    assert.equal((await win.webContents.executeJavaScript('window.demoAgent.getStatus()')).enrolled, false);
    assert.equal(fs.existsSync(path.join(demo, 'edudesk-device.json')), false);
    assert.equal(fs.readFileSync(path.join(live, 'edudesk-device.json'), 'utf8'), 'live profile marker');
    console.log('Sandboxed widget paired, sent a fictional heartbeat and unlinked using local emulators');
  } finally {
    if (!win.isDestroyed()) {
      if (fs.existsSync(path.join(demo, 'edudesk-device.json'))) {
        await win.webContents.executeJavaScript('window.demoAgent.unlink()');
      }
      win.destroy();
    }
  }
}

main().then(() => app.quit()).catch(error => {
  console.error(error);
  app.exit(1);
});
