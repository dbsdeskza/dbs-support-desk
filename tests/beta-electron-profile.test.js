'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app } = require('electron');
const { configureDemoProfile, assertDemoProfile } = require('../beta-profile');

const root = process.env.BETA_PROFILE_TEST_DIR;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-profile-test-') ||
    !fs.statSync(root).isDirectory()) {
  throw new Error('Provide an existing dedicated temporary test directory.');
}
const live = path.join(root, 'live');
fs.mkdirSync(live);
fs.writeFileSync(path.join(live, 'device.json'), 'live device marker');
app.setPath('appData', root);
app.setPath('userData', live);
app.setPath('sessionData', live);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
const demo = configureDemoProfile(app);

app.whenReady().then(() => {
  assertDemoProfile(app);
  assert.equal(app.getPath('userData'), demo);
  assert.equal(app.getPath('sessionData'), demo);
  assert.equal(fs.readFileSync(path.join(live, 'device.json'), 'utf8'), 'live device marker');
  console.log('Electron demo profile isolation test passed');
  app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
