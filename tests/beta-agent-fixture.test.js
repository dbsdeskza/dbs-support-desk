'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');
const { configureDemoProfile } = require('../beta-profile');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-agent-fixture-test-'));
  const live = path.join(root, 'live');
  fs.mkdirSync(live);
  fs.writeFileSync(path.join(live, 'edudesk-device.json'), 'live device marker');
  const paths = { appData: root, userData: live, sessionData: live };
  const app = {
    getPath: name => paths[name],
    setPath: (name, value) => { paths[name] = value; }
  };
  const demo = configureDemoProfile(app);
  const handlers = new Map();
  const calls = [];
  const warnings = [];
  const originalWarn = console.warn;
  console.warn = (...args) => { warnings.push(args.join(' ')); };
  let online = false;
  let holdEnrollment = false;
  let releaseEnrollment;
  const ipcMain = { handle: (name, handler) => handlers.set(name, handler) };
  const postJson = async (endpoint, body) => {
    calls.push({ endpoint, body });
    if (!online) throw new Error('Demo emulator unavailable');
    if (endpoint === 'enrollDevice') {
      const result = { deviceId: 'demo-device', deviceKey: 'demo-key', tenantId: 'beta-partner-client', assetId: 'beta-server' };
      if (holdEnrollment) return new Promise(resolve => { releaseEnrollment = () => resolve(result); });
      return result;
    }
    if (endpoint === 'deviceHeartbeat') return { assetId: 'beta-server', serverTime: '2026-01-01T00:00:00Z' };
    if (endpoint === 'devicePoll') return { commands: [{ type: 'launchRemote' }] };
    if (endpoint === 'unlinkDeviceAgent') return { ok: true };
    throw new Error(`Unexpected endpoint: ${endpoint}`);
  };
  const load = Module._load;
  Module._load = function (request, parent, isMain) {
    if (request === 'electron') return { app, ipcMain };
    if (request === './beta-agent-transport') return { postJson };
    if (['systeminformation', 'child_process', 'node:child_process', 'os', 'node:os'].includes(request)) {
      throw new Error(`Real system probe requested: ${request}`);
    }
    return load.call(this, request, parent, isMain);
  };
  let agent;
  try {
    agent = require('../agent');
  } finally {
    Module._load = load;
  }
  const forbidden = () => { throw new Error('Real remote operation invoked'); };
  agent.init({ getRemoteId: forbidden, isRemoteRunning: forbidden, launchRemote: forbidden,
    confirmReady: forbidden, onReadiness() {} });
  const invoke = (name, ...args) => handlers.get(name)(null, ...args);
  try {
    const offline = await invoke('agent-enroll', 'ABC123');
    assert.equal(offline.success, false);
    assert.match(offline.error, /emulator unavailable/);
    assert.equal(fs.existsSync(path.join(demo, 'edudesk-device.json')), false);
    online = true;
    const enrolled = await invoke('agent-enroll', 'ABC123');
    assert.equal(enrolled.success, true);
    for (let i = 0; i < 50 && !calls.some(call => call.endpoint === 'deviceHeartbeat'); i++) {
      await new Promise(resolve => setTimeout(resolve, 10));
    }
    const enrollment = calls.find(call => call.endpoint === 'enrollDevice' && call.body.code === 'ABC123');
    assert.equal(enrollment.body.serialNumber, 'BETA-SERIAL-002');
    assert.equal(enrollment.body.hostname, 'BETA-SERVER');
    assert.equal(enrollment.body.currentUser, 'Demo User');
    const heartbeat = calls.find(call => call.endpoint === 'deviceHeartbeat');
    assert.ok(heartbeat, 'Demo heartbeat was not sent');
    assert.equal(heartbeat.body.hostname, 'BETA-SERVER');
    assert.equal(heartbeat.body.currentUser, 'Demo User');
    assert.deepEqual(heartbeat.body.installedSoftware, ['Example Office Suite']);
    assert.equal(heartbeat.body.rustdeskId, '');
    assert.equal(heartbeat.body.rustdeskUp, false);
    assert.equal(await invoke('agent-support-mode', 'ready'), false);
    assert.equal((await invoke('agent-get-status')).supportMode, 'on-demand');
    assert.ok(warnings.some(message => message.includes('Remote launch request ignored')));
    const context = await invoke('ticket-device-context');
    assert.equal(context.hostname, 'BETA-SERVER');
    assert.equal(context.username, 'Demo User');
    assert.equal((await invoke('agent-unlink')).success, true);
    assert.equal(fs.existsSync(path.join(demo, 'edudesk-device.json')), false);
    assert.equal(fs.readFileSync(path.join(live, 'edudesk-device.json'), 'utf8'), 'live device marker');
    holdEnrollment = true;
    const pending = invoke('agent-enroll', 'ABC123');
    for (let i = 0; i < 50 && !releaseEnrollment; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.ok(releaseEnrollment, 'Demo enrollment did not start');
    const stopping = agent.shutdown();
    assert.match((await invoke('agent-enroll', 'OTHER')).error, /closing/);
    releaseEnrollment();
    assert.equal((await pending).success, true);
    assert.equal((await stopping).success, true);
    assert.equal(fs.existsSync(path.join(demo, 'edudesk-device.json')), false);
    console.log('Demo agent fixture and remote-launch isolation tests passed');
  } finally {
    if (fs.existsSync(path.join(demo, 'edudesk-device.json'))) await invoke('agent-unlink');
    console.warn = originalWarn;
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
