'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { app, dialog } = require('electron');
const stagingShared = require(path.resolve(__dirname, '..', 'staging-local', 'staging-connection.js'));

try {
  const loaded = stagingShared.loadStagingConfig();
  if (loaded.projectId !== 'dbs360-stage-dc9e0edc') {
    throw new Error('Staging preview refused: unexpected projectId ' + loaded.projectId);
  }
  const isolatedUserData = path.join(app.getPath('appData'), 'dbs360-support-staging-preview');
  fs.mkdirSync(isolatedUserData, { recursive: true });
  const stagingDeviceFile = path.join(isolatedUserData, 'edudesk-device.json');
  const existingDeviceFile = path.join(app.getPath('appData'), 'dbs-support-desk', 'edudesk-device.json');
  if (!fs.existsSync(stagingDeviceFile) && fs.existsSync(existingDeviceFile)) {
    try {
      const stat = fs.lstatSync(existingDeviceFile);
      if (stat.isFile() && !stat.isSymbolicLink()) {
        const parsed = JSON.parse(fs.readFileSync(existingDeviceFile, 'utf8'));
        if (parsed && typeof parsed.deviceId === 'string' && parsed.deviceId && typeof parsed.deviceKey === 'string' && parsed.deviceKey) {
          fs.copyFileSync(existingDeviceFile, stagingDeviceFile);
          console.log('[staging-preview] Seeded staging device link from existing profile (read-only copy; traffic stays on dbs360-stage-dc9e0edc).');
        }
      }
    } catch (seedErr) {
      console.warn('[staging-preview] Could not seed edudesk-device.json:', seedErr && seedErr.message ? seedErr.message : seedErr);
    }
  }
  app.setPath('userData', isolatedUserData);
  if (!app.requestSingleInstanceLock()) {
    throw new Error('DBS360 Support Staging Preview is already running.');
  }
  app.commandLine.appendSwitch('disable-component-update');

  process.env.DBS360_STAGING_PREVIEW = '1';
  process.env.DBS360_DISABLE_OUTBOUND_MAIL = '1';
  process.env.GCLOUD_PROJECT = 'dbs360-stage-dc9e0edc';
  process.env.GOOGLE_CLOUD_PROJECT = 'dbs360-stage-dc9e0edc';

  console.log('[staging-preview] Starting DBS360 Support Widget against dbs360-stage-dc9e0edc (isolated profile:', isolatedUserData, ')');
  global.__dbs360StagingPreview = true;
  require('./main');
} catch (error) {
  console.error('[staging-preview] Startup failed:', error && error.message ? error.message : error);
  try { dialog.showErrorBox('DBS360 Support Staging Preview could not start', error && error.message ? error.message : String(error)); } catch {}
  app.exit(1);
}
