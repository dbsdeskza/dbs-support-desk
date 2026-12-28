'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { configureDemoProfile, assertDemoProfile } = require('../beta-profile');

function fakeApp(appData, liveProfile) {
  const paths = { appData, userData: liveProfile, sessionData: liveProfile };
  return {
    paths,
    getPath: name => paths[name],
    setPath: (name, value) => { paths[name] = value; }
  };
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-demo-profile-test-'));
try {
  const appData = path.join(root, 'appData');
  const live = path.join(appData, 'live');
  fs.mkdirSync(live, { recursive: true });
  fs.writeFileSync(path.join(live, 'device.json'), 'live device marker');
  const app = fakeApp(appData, live);
  const demo = configureDemoProfile(app);
  assert.notEqual(demo, live);
  assert.equal(app.getPath('userData'), demo);
  assert.equal(app.getPath('sessionData'), demo);
  assert.equal(fs.readFileSync(path.join(live, 'device.json'), 'utf8'), 'live device marker');
  assertDemoProfile(app);
  fs.writeFileSync(path.join(demo, 'device.json'), 'demo device marker');
  const restarted = fakeApp(appData, live);
  assert.equal(configureDemoProfile(restarted), demo);
  assert.equal(fs.readFileSync(path.join(demo, 'device.json'), 'utf8'), 'demo device marker');

  app.setPath('sessionData', live);
  assert.throws(() => assertDemoProfile(app), /sessionData/);
  app.setPath('sessionData', demo);
  app.setPath('userData', live);
  assert.throws(() => assertDemoProfile(app), /userData/);

  const conflict = fakeApp(appData, demo);
  assert.throws(() => configureDemoProfile(conflict), /conflicts/);
  const sessionConflict = fakeApp(appData, live);
  sessionConflict.setPath('sessionData', demo);
  assert.throws(() => configureDemoProfile(sessionConflict), /sessionData.*conflicts/);
  const liveAlias = path.join(root, 'live-alias');
  fs.symlinkSync(demo, liveAlias, process.platform === 'win32' ? 'junction' : 'dir');
  assert.throws(() => configureDemoProfile(fakeApp(appData, liveAlias)), /conflicts/);

  const otherAppData = path.join(root, 'other');
  fs.mkdirSync(otherAppData);
  const redirected = path.join(otherAppData, 'DBS360-Support-Demo-Only');
  fs.symlinkSync(live, redirected, process.platform === 'win32' ? 'junction' : 'dir');
  const redirectedApp = fakeApp(otherAppData, live);
  assert.throws(() => configureDemoProfile(redirectedApp));
  assert.equal(redirectedApp.getPath('userData'), live);
  console.log('Demo profile isolation tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
