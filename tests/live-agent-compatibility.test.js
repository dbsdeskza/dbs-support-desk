'use strict';

const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const Module = require('node:module');

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-live-agent-test-'));
  const file = path.join(root, 'edudesk-device.json');
  const record = {
    deviceId: 'fixture-device',
    deviceKey: 'fixture-key',
    tenantId: 'fixture-tenant',
    supportMode: 'on-demand'
  };
  const original = JSON.stringify(record);
  fs.writeFileSync(file, original);
  const calls = [];
  const opened = [];
  const handlers = new Map();
  const electron = {
    app: { getPath: name => {
      assert.equal(name, 'userData');
      return root;
    } },
    ipcMain: { handle: (name, handler) => handlers.set(name, handler) },
    shell: { openExternal: async url => { opened.push(url); } }
  };
  const https = {
    request(url, options, callback) {
      assert.match(url, /^https:\/\/europe-west1-inscape-rollout\.cloudfunctions\.net\/deviceSupport(Branding|Links)$/);
      assert.equal(options.method, 'POST');
      const request = new EventEmitter();
      request.end = body => {
        calls.push({ endpoint: url.split('/').pop(), body: JSON.parse(body) });
        const response = new EventEmitter();
        response.statusCode = 200;
        callback(response);
        const result = url.endsWith('deviceSupportBranding')
          ? { ok: true, branding: { displayName: 'Example Support', tagline: '' } }
          : { ok: true, tenantId: 'fixture-tenant', providerId: 'fixture-provider',
              providerKind: 'partner', links: [{ name: 'Help', url: 'https://help.example.test/' }] };
        process.nextTick(() => {
          response.emit('data', JSON.stringify(result));
          response.emit('end');
        });
      };
      return request;
    }
  };
  const originalLoad = Module._load;
  const originalSetTimeout = global.setTimeout;
  function boot() {
    try {
      Module._load = function (request, parent, isMain) {
        if (request === 'electron') return electron;
        if (request === 'https') return https;
        if (request === 'systeminformation') return {};
        if (request === 'electron-log') return { info() {}, warn() {} };
        return originalLoad.call(this, request, parent, isMain);
      };
      delete require.cache[require.resolve('../live-agent')];
      const agent = require('../live-agent');
      assert.throws(() => agent.init({}), /explicit local-test authorization/);
      global.setTimeout = (callback, delay) => {
        assert.equal(typeof callback, 'function');
        assert.equal(delay, 15000);
        return {};
      };
      agent.init({ allowLiveAgent: true, onReadiness() {} });
      return agent;
    } finally {
      Module._load = originalLoad;
      global.setTimeout = originalSetTimeout;
    }
  }
  const agent = boot();
  try {
    const invoke = (name, ...args) => handlers.get(name)(null, ...args);
    assert.equal((await invoke('agent-get-status')).enrolled, true);
    assert.equal(agent.hasSupportPreference(), true);
    assert.match((await invoke('agent-enroll', 'NEWCODE')).error, /already linked/);
    assert.equal(calls.length, 0);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    assert.deepEqual(await invoke('agent-support-branding-get'), {
      success: true, branding: { displayName: 'Example Support', tagline: '' }
    });
    const options = await invoke('agent-support-links-list');
    assert.deepEqual(options.options, [{ index: 0, name: 'Help' }]);
    assert.deepEqual(await invoke('agent-support-links-open', options.sessionId, 0), { success: true });
    assert.deepEqual(opened, ['https://help.example.test/']);
    assert.equal(calls.length, 3);
    assert.ok(calls.every(call => call.body.deviceId === record.deviceId && call.body.deviceKey === record.deviceKey));
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    assert.ok(!calls.some(call => call.endpoint === 'unlinkDeviceAgent'));
    const restarted = boot();
    assert.equal((await invoke('agent-get-status')).enrolled, true);
    assert.equal(restarted.hasSupportPreference(), true);
    assert.equal(fs.readFileSync(file, 'utf8'), original);
    assert.equal(calls.length, 3);
    fs.writeFileSync(file, 'unreadable link');
    assert.match((await invoke('agent-enroll', 'NEWCODE')).error, /could not be read/);
    assert.equal(fs.readFileSync(file, 'utf8'), 'unreadable link');
    assert.equal(calls.length, 3);
    console.log('Live agent existing-link compatibility tests passed');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
