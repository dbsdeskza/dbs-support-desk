'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');

const root = process.env.BETA_WIDGET_TEST_DIR;
const code = process.env.BETA_WIDGET_PAIRING_CODE;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-entry-test-') ||
    !fs.statSync(root).isDirectory() || !/^[A-Z0-9]{8}$/.test(code || '')) {
  throw new Error('Provide a dedicated temporary test directory and demo pairing code.');
}
const live = path.join(root, 'live');
fs.mkdirSync(live);
fs.writeFileSync(path.join(live, 'edudesk-device.json'), 'live profile marker');
app.setPath('appData', root);
app.setPath('userData', live);
app.setPath('sessionData', live);

const timeout = setTimeout(() => {
  console.error('Desktop entrypoint test timed out.');
  app.exit(1);
}, 45000);
app.on('browser-window-created', (_event, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      for (let i = 0; i < 100; i++) {
        if (await win.webContents.executeJavaScript("!!document.getElementById('agent-link-toggle')")) break;
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      await win.webContents.executeJavaScript(`
        document.getElementById('agent-link-toggle').click();
        document.getElementById('agent-code-input').value = ${JSON.stringify(code)};
        document.getElementById('agent-enroll-btn').click();
      `);
      if (process.env.BETA_WIDGET_CLOSE_EARLY !== '1') {
        let status;
        for (let i = 0; i < 200; i++) {
          status = await win.webContents.executeJavaScript('window.demoAgent.getStatus()');
          if (status.lastSeen || status.lastError) break;
          await new Promise(resolve => setTimeout(resolve, 100));
        }
        assert.equal(status.enrolled, true);
        assert.equal(status.lastError, null);
        assert.ok(status.lastSeen);
      }
      clearTimeout(timeout);
      console.log('Desktop widget closing after demo enrollment request');
      win.close();
    } catch (error) {
      clearTimeout(timeout);
      console.error(error);
      app.exit(1);
    }
  });
});
require('../beta-widget-entry');
