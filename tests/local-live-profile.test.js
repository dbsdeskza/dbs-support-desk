'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { configureLocalLiveProfile } = require('../local-live-profile');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-live-profile-test-'));
const profile = path.join(root, 'dbs-support-desk');
const file = path.join(profile, 'edudesk-device.json');
const paths = { appData: root, userData: 'original-user-data', sessionData: 'original-session-data' };
const app = {
  getPath: name => paths[name],
  setPath: (name, value) => { paths[name] = value; }
};

try {
  fs.mkdirSync(profile);
  fs.writeFileSync(file, '{invalid');
  assert.throws(() => configureLocalLiveProfile(app), /could not be read/);
  assert.equal(fs.readFileSync(file, 'utf8'), '{invalid');
  assert.equal(paths.userData, 'original-user-data');
  assert.equal(paths.sessionData, 'original-session-data');

  fs.writeFileSync(file, JSON.stringify({ deviceId: 'fixture' }));
  assert.throws(() => configureLocalLiveProfile(app), /incomplete/);
  assert.equal(paths.userData, 'original-user-data');

  const record = JSON.stringify({ deviceId: 'fixture', deviceKey: 'fixture-key', tenantId: 'fixture-tenant' });
  fs.writeFileSync(file, record);
  assert.equal(configureLocalLiveProfile(app), profile);
  assert.equal(paths.userData, profile);
  assert.equal(paths.sessionData, profile);
  assert.equal(fs.readFileSync(file, 'utf8'), record);
  console.log('Local live profile compatibility tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
