'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { app, BrowserWindow } = require('electron');
const { createBetaWidget } = require('../beta-widget-host');

const root = process.env.BETA_HOST_TEST_DIR;
const mode = process.env.BETA_HOST_TEST_MODE;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-host-test-') ||
    !fs.statSync(root).isDirectory() || !['bad-project', 'offline'].includes(mode)) {
  throw new Error('Provide a dedicated temporary test directory and test mode.');
}
const live = path.join(root, 'live');
fs.mkdirSync(live);
fs.writeFileSync(path.join(live, 'edudesk-device.json'), 'live profile marker');
app.setPath('appData', root);
app.setPath('userData', live);
app.setPath('sessionData', live);
Object.assign(process.env, {
  DBS360_BETA_INTERACTIVE: '1',
  GCLOUD_PROJECT: mode === 'bad-project' ? 'not-demo' : 'demo-dbs360-beta',
  GOOGLE_CLOUD_PROJECT: 'demo-dbs360-beta',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:18885',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:19099',
  FUNCTIONS_EMULATOR_HOST: '127.0.0.1:15001',
  BETA_WIDGET_PAIRING_CODE: 'DEMO1234'
});
if (mode === 'offline') {
  http.get = options => {
    assert.equal(options.hostname, '127.0.0.1');
    const req = new EventEmitter();
    req.destroy = error => req.emit('error', error);
    process.nextTick(() => req.emit('error', new Error('Demo emulator unavailable')));
    return req;
  };
}
const operation = createBetaWidget({ show: false });

async function main() {
  await assert.rejects(operation, mode === 'bad-project' ? /dedicated local emulators/ : /emulator unavailable/);
  assert.equal(BrowserWindow.getAllWindows().length, 0);
  assert.equal(fs.readFileSync(path.join(live, 'edudesk-device.json'), 'utf8'), 'live profile marker');
  if (mode === 'bad-project') assert.equal(app.getPath('userData'), live);
  console.log(`Electron demo host ${mode} guard passed`);
}

main().then(() => app.exit(0)).catch(error => {
  console.error(error);
  app.exit(1);
});
