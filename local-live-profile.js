'use strict';

const fs = require('node:fs');
const path = require('node:path');

function configureLocalLiveProfile(app) {
  const appData = fs.realpathSync(app.getPath('appData'));
  const profile = path.join(appData, 'dbs-support-desk');
  const entry = fs.lstatSync(profile);
  if (!entry.isDirectory() || entry.isSymbolicLink() ||
      path.resolve(fs.realpathSync(profile)).toLowerCase() !== path.resolve(profile).toLowerCase()) {
    throw new Error('The existing Support Desk profile is not a regular application-data directory.');
  }
  const linkFile = path.join(profile, 'edudesk-device.json');
  const linkEntry = fs.lstatSync(linkFile);
  if (!linkEntry.isFile() || linkEntry.isSymbolicLink()) {
    throw new Error('The existing device link is not a regular file.');
  }
  let link;
  try {
    link = JSON.parse(fs.readFileSync(linkFile, 'utf8'));
  } catch (error) {
    throw new Error('The existing device link could not be read; it was not changed.', { cause: error });
  }
  if (!link || typeof link.deviceId !== 'string' || !link.deviceId ||
      typeof link.deviceKey !== 'string' || !link.deviceKey ||
      typeof link.tenantId !== 'string' || !link.tenantId) {
    throw new Error('The existing device link is incomplete; it was not changed.');
  }
  app.setPath('userData', profile);
  app.setPath('sessionData', profile);
  return profile;
}

module.exports = { configureLocalLiveProfile };
