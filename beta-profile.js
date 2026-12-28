'use strict';

const fs = require('node:fs');
const path = require('node:path');

const PROFILE_NAME = 'DBS360-Support-Demo-Only';

function samePath(a, b) {
  const normalize = value => {
    const resolved = path.resolve(value);
    return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
  };
  return normalize(a) === normalize(b);
}

function profilePath(app) {
  const appData = fs.realpathSync(app.getPath('appData'));
  const profile = path.join(appData, PROFILE_NAME);
  const entry = fs.lstatSync(profile);
  if (!entry.isDirectory() || entry.isSymbolicLink() ||
      !samePath(fs.realpathSync(profile), profile)) {
    throw new Error('Demo profile must be a real directory inside the application data directory.');
  }
  return profile;
}

function configureDemoProfile(app) {
  const appData = fs.realpathSync(app.getPath('appData'));
  const profile = path.join(appData, PROFILE_NAME);
  for (const name of ['userData', 'sessionData']) {
    const liveProfile = app.getPath(name);
    if (samePath(liveProfile, profile) ||
        (fs.existsSync(liveProfile) && samePath(fs.realpathSync(liveProfile), profile))) {
      throw new Error(`The live ${name} profile conflicts with the demo profile.`);
    }
  }
  fs.mkdirSync(profile, { recursive: true, mode: 0o700 });
  const checked = profilePath(app);
  app.setPath('userData', checked);
  app.setPath('sessionData', checked);
  assertDemoProfile(app);
  return checked;
}

function assertDemoProfile(app) {
  const profile = profilePath(app);
  for (const name of ['userData', 'sessionData']) {
    if (!samePath(app.getPath(name), profile) ||
        !samePath(fs.realpathSync(app.getPath(name)), profile)) {
      throw new Error(`Demo ${name} is not using the isolated demo profile.`);
    }
  }
}

module.exports = { configureDemoProfile, assertDemoProfile };
