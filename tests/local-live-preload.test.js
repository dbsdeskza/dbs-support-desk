'use strict';

const assert = require('node:assert/strict');
const Module = require('node:module');

async function main() {
  let exposed;
  const invocations = [];
  const sent = [];
  const listeners = new Map();
  const electron = {
    contextBridge: { exposeInMainWorld(name, value) {
      assert.equal(name, 'localLiveWidget');
      exposed = value;
    } },
    ipcRenderer: {
      invoke: async (...args) => { invocations.push(args); return true; },
      send: (...args) => sent.push(args),
      on: (name, callback) => listeners.set(name, callback)
    }
  };
  const load = Module._load;
  try {
    Module._load = function (request, parent, isMain) {
      return request === 'electron' ? electron : load.call(this, request, parent, isMain);
    };
    require('../local-live-preload');
  } finally {
    Module._load = load;
  }
  assert.equal(await exposed.invoke('agent-get-status'), true);
  assert.equal(await exposed.invoke('launch-remote-support'), true);
  await assert.rejects(exposed.invoke('send-ticket', {}), /unavailable/);
  await assert.rejects(exposed.invoke('download-and-install-update'), /unavailable/);
  assert.throws(() => exposed.send('check-for-updates'), /unavailable/);
  exposed.send('minimize-window');
  assert.deepEqual(sent, [['minimize-window']]);
  let received;
  exposed.on('show-support-settings', (event, data) => { received = { event, data }; });
  listeners.get('show-support-settings')({ sender: 'private' }, 'shown');
  assert.deepEqual(received, { event: {}, data: 'shown' });
  assert.throws(() => exposed.on('unapproved-event', () => {}), /unavailable/);
  assert.deepEqual(invocations.map(call => call[0]), ['agent-get-status', 'launch-remote-support']);
  console.log('Local live preload allowlist tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
