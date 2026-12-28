'use strict';

// Verifies the on-demand fix: TeamViewer / AnyDesk must NOT be auto-started in the
// background when the device is in on-demand or paused mode, only in Always Ready —
// while an explicit customer/tech launch must still work in every mode.

const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const apps = require('../remote-support-apps');
const { createRemoteSupportFlow } = require('../remote-support-flow');

function makeEnv(mode) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'rs-flow-test-'));
  const app = { getPath: () => tmp };
  const calls = { prepareHostApp: 0 };
  const original = apps.prepareHostApp;
  apps.prepareHostApp = async () => {
    calls.prepareHostApp++;
    return { id: '123456789', ready: true, source: 'cache', appPath: 'C:\\tv\\TeamViewerQS.exe' };
  };
  const logs = [];
  const flow = createRemoteSupportFlow({
    app,
    log: { info: (...a) => logs.push(a.join(' ')), warn: () => {} },
    getSupportMode: () => mode
  });
  return { flow, calls, tmp, restore: () => { apps.prepareHostApp = original; } };
}

async function testOnDemandDoesNotAutoLaunch() {
  const { flow, calls, restore } = makeEnv('on-demand');
  try {
    flow.onResponse('devicePoll', { remoteSupport: { provider: 'teamviewer' } });
    await flow.prepare(true);
    assert.strictEqual(calls.prepareHostApp, 0, 'on-demand must not launch TeamViewer in background');
    const fields = flow.heartbeatFields();
    assert.strictEqual(fields.remoteSupportProvider, 'teamviewer');
    assert.strictEqual(fields.remoteSupportReady, false, 'standby report must not claim ready');
  } finally { restore(); }
}

async function testPausedDoesNotAutoLaunch() {
  const { flow, calls, restore } = makeEnv('paused');
  try {
    flow.onResponse('devicePoll', { remoteSupport: { provider: 'teamviewer' } });
    await flow.prepare(true);
    assert.strictEqual(calls.prepareHostApp, 0, 'paused must not launch TeamViewer in background');
  } finally { restore(); }
}

async function testReadyAutoLaunches() {
  const { flow, calls, restore } = makeEnv('ready');
  try {
    flow.onResponse('devicePoll', { remoteSupport: { provider: 'teamviewer' } });
    await flow.prepare(true);
    assert.ok(calls.prepareHostApp > 0, 'Always Ready must keep TeamViewer running');
    const fields = flow.heartbeatFields();
    assert.strictEqual(fields.remoteSupportId, '123456789');
  } finally { restore(); }
}

async function testExplicitLaunchWorksOnDemand() {
  const { flow, calls, restore } = makeEnv('on-demand');
  try {
    flow.onResponse('devicePoll', { remoteSupport: { provider: 'teamviewer' } });
    await flow.prepare(true);
    assert.strictEqual(calls.prepareHostApp, 0);
    const r = await flow.launchChosen();
    assert.ok(calls.prepareHostApp > 0, 'customer pressing remote support must launch even in on-demand');
    assert.strictEqual(r.success, true);
    assert.strictEqual(r.remoteId, '123456789');
    // After the explicit launch the ID is cached, so standby heartbeats report it.
    const fields = flow.heartbeatFields();
    assert.strictEqual(fields.remoteSupportId, '123456789');
  } finally { restore(); }
}

(async () => {
  await testOnDemandDoesNotAutoLaunch();
  await testPausedDoesNotAutoLaunch();
  await testReadyAutoLaunches();
  await testExplicitLaunchWorksOnDemand();
  console.log('REMOTE_SUPPORT_FLOW_TESTS_PASSED');
})().catch(err => { console.error(err); process.exit(1); });
