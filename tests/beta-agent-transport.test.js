'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { postJson, resolveTransport } = require('../beta-agent-transport');

async function main() {
  const valid = { FUNCTIONS_EMULATOR_HOST: '127.0.0.1:15001', GCLOUD_PROJECT: 'demo-dbs360-beta' };

  // Partial or unexpected demo/emulator settings are refused and never sent anywhere.
  for (const env of [
    { ...valid, FUNCTIONS_EMULATOR_HOST: 'localhost:15001' },
    { ...valid, FUNCTIONS_EMULATOR_HOST: '127.0.0.1:5001' },
    { ...valid, GCLOUD_PROJECT: 'inscape-rollout' },
    { ...valid, GOOGLE_CLOUD_PROJECT: 'inscape-rollout' },
    { FUNCTIONS_EMULATOR_HOST: '127.0.0.1:15001' },
    { DBS360_BETA_INTERACTIVE: '1' },
    { FIRESTORE_EMULATOR_HOST: '127.0.0.1:18885' }
  ]) {
    assert.throws(() => resolveTransport('deviceHeartbeat', env), /requires the local beta/);
    await assert.rejects(postJson('deviceHeartbeat', {}, env), /requires the local beta/);
  }
  await assert.rejects(postJson('unexpected', {}, valid), /Unsupported/);

  // Demo requests stay on the local emulator.
  assert.deepEqual(resolveTransport('deviceSupportTicket', valid), {
    kind: 'demo', protocol: 'http', hostname: '127.0.0.1', port: 15001,
    path: '/demo-dbs360-beta/europe-west1/deviceSupportTicket'
  });

  // A normal start (no demo or emulator settings) targets the real backend over HTTPS.
  // Only the destination is checked here; nothing is sent.
  for (const env of [{}, { GCLOUD_PROJECT: 'inscape-rollout' }]) {
    assert.deepEqual(resolveTransport('deviceSupportTicket', env), {
      kind: 'backend', protocol: 'https', hostname: 'europe-west1-inscape-rollout.cloudfunctions.net', port: 443,
      path: '/deviceSupportTicket'
    });
  }
  assert.throws(() => resolveTransport('deviceSupportTicket', { GCLOUD_PROJECT: 'dbs360-stage-dc9e0edc' }), /not configured for this project/);
  assert.throws(() => resolveTransport('betaSupportTicketSubmit', {}), /only available in the local demo/);

  const received = [];
  const server = http.createServer((req, res) => {
    let data = '';
    req.on('data', chunk => { data += chunk; });
    req.on('end', () => {
      received.push({ url: req.url, body: JSON.parse(data) });
      if (req.url.endsWith('/devicePoll')) {
        res.writeHead(503, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Mock failure' }));
        return;
      }
      if (req.url.endsWith('/unlinkDeviceAgent')) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end('null');
        return;
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(15001, '127.0.0.1', resolve);
  });
  try {
    assert.deepEqual(await postJson('deviceHeartbeat', { deviceId: 'demo' }, valid), { ok: true });
    assert.deepEqual(received[0], {
      url: '/demo-dbs360-beta/europe-west1/deviceHeartbeat',
      body: { deviceId: 'demo' }
    });
    await assert.rejects(postJson('devicePoll', {}, valid), /Mock failure/);
    await assert.rejects(postJson('unlinkDeviceAgent', {}, valid), /Bad server response/);
    assert.deepEqual(await postJson('deviceSupportLinks', { deviceId: 'demo' }, valid), { ok: true });
    assert.equal(received[3].url, '/demo-dbs360-beta/europe-west1/deviceSupportLinks');
    assert.deepEqual(await postJson('betaSupportVerificationStart', { email: 'taylor@example.test' }, valid), { ok: true });
    assert.equal(received[4].url, '/demo-dbs360-beta/europe-west1/betaSupportVerificationStart');
    assert.equal(received.length, 5);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  await assert.rejects(postJson('enrollDevice', {}, valid), error =>
    error.code === 'ECONNREFUSED' || error.code === 'ECONNRESET');
  console.log('Beta agent transport tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
