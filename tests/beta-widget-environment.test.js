'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { EventEmitter } = require('node:events');
const { PassThrough } = require('node:stream');
const { assertDemoEnvironment, verifyDemoEmulators } = require('../beta-widget-environment');

const valid = {
  DBS360_BETA_INTERACTIVE: '1',
  GCLOUD_PROJECT: 'demo-dbs360-beta',
  GOOGLE_CLOUD_PROJECT: 'demo-dbs360-beta',
  FIRESTORE_EMULATOR_HOST: '127.0.0.1:18885',
  FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:19099',
  FUNCTIONS_EMULATOR_HOST: '127.0.0.1:15001'
};
assert.doesNotThrow(() => assertDemoEnvironment(valid));
for (const changed of [
  { DBS360_BETA_INTERACTIVE: '' },
  { GCLOUD_PROJECT: 'inscape-rollout' },
  { GOOGLE_CLOUD_PROJECT: 'inscape-rollout' },
  { FIRESTORE_EMULATOR_HOST: 'localhost:18885' },
  { FIREBASE_AUTH_EMULATOR_HOST: '127.0.0.1:9099' },
  { FUNCTIONS_EMULATOR_HOST: '127.0.0.1:5001' }
]) {
  assert.throws(() => assertDemoEnvironment({ ...valid, ...changed }), /dedicated local emulators/);
}
async function main() {
  const originalGet = http.get;
  const calls = [];
  let unavailable = false;
  http.get = (options, callback) => {
    calls.push(options);
    const req = new EventEmitter();
    req.destroy = error => req.emit('error', error);
    process.nextTick(() => {
      if (unavailable && options.port === 15001) {
        req.emit('error', new Error('Demo Functions emulator unavailable'));
        return;
      }
      const responses = {
        19099: [200, JSON.stringify({ authEmulator: { ready: true } })],
        18885: [200, 'Ok\n'],
        15001: [405, JSON.stringify({ error: 'POST required' })]
      };
      const res = new PassThrough();
      res.statusCode = responses[options.port][0];
      callback(res);
      res.end(responses[options.port][1]);
    });
    return req;
  };
  try {
    await verifyDemoEmulators(valid);
    assert.deepEqual(calls.map(call => call.hostname), ['127.0.0.1', '127.0.0.1', '127.0.0.1']);
    assert.deepEqual(calls.map(call => call.port), [19099, 18885, 15001]);
    unavailable = true;
    await assert.rejects(verifyDemoEmulators(valid), /emulator unavailable/);
    assert.throws(() => assertDemoEnvironment({ ...valid, GCLOUD_PROJECT: 'other' }), /dedicated local emulators/);
  } finally {
    http.get = originalGet;
  }
  console.log('Demo widget environment guard tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
