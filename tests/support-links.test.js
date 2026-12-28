'use strict';

const assert = require('node:assert/strict');
const { createSupportLinks } = require('../support-links');

async function main() {
  let device = { deviceId: 'device', deviceKey: 'key' };
  let response = {
    ok: true, tenantId: 'customer', providerId: 'partner', providerKind: 'partner',
    links: [{ name: 'Example Assist', url: 'https://assist.example.test/' }]
  };
  let time = 1000;
  const opened = [];
  let deferred;
  const controller = createSupportLinks({
    loadDevice: () => device,
    postJson: async (name, body) => {
      assert.equal(name, 'deviceSupportLinks');
      assert.equal(body.deviceKey, 'key');
      return deferred ? deferred.promise : structuredClone(response);
    },
    openExternal: async url => { opened.push(url); },
    now: () => time
  });
  let snapshot = await controller.list();
  assert.deepEqual(snapshot.options, [{ index: 0, name: 'Example Assist' }]);
  assert.equal(JSON.stringify(snapshot).includes('https:'), false);
  await controller.open(snapshot.sessionId, 0);
  assert.deepEqual(opened, ['https://assist.example.test/']);
  await assert.rejects(controller.open(snapshot.sessionId, 0), /expired/);

  snapshot = await controller.list();
  response.providerId = 'different-partner';
  await assert.rejects(controller.open(snapshot.sessionId, 0), /changed/);
  assert.equal(opened.length, 1);
  response.providerId = 'partner';
  snapshot = await controller.list();
  response.tenantId = 'different-customer';
  await assert.rejects(controller.open(snapshot.sessionId, 0), /changed/);
  response.tenantId = 'customer';
  snapshot = await controller.list();
  response.links[0].url = 'https://changed.example.test/';
  await assert.rejects(controller.open(snapshot.sessionId, 0), /changed/);
  response.links[0].url = 'https://assist.example.test/';
  snapshot = await controller.list();
  time += 30000;
  await assert.rejects(controller.open(snapshot.sessionId, 0), /expired/);
  snapshot = await controller.list();
  device = { deviceId: 'device', deviceKey: 'new-key' };
  await assert.rejects(controller.open(snapshot.sessionId, 0), /changed/);
  device = { deviceId: 'device', deviceKey: 'key' };

  deferred = {};
  deferred.promise = new Promise(resolve => { deferred.resolve = resolve; });
  const pending = controller.list();
  controller.clear();
  deferred.resolve(response);
  await assert.rejects(pending, /changed/);
  deferred = null;
  snapshot = await controller.list();
  deferred = {};
  deferred.promise = new Promise(resolve => { deferred.resolve = resolve; });
  const opening = controller.open(snapshot.sessionId, 0);
  controller.clear();
  deferred.resolve(response);
  await assert.rejects(opening, /changed/);
  assert.equal(opened.length, 1);
  deferred = null;

  for (const url of ['http://example.test/', 'https://user:pass@example.test/',
    'https://example.test/?token=secret', 'https://example.test/#secret', 'javascript:alert(1)']) {
    response.links[0].url = url;
    await assert.rejects(controller.list(), /URL/);
  }
  response.links = [{ name: 'One', url: 'https://example.test/' }, { name: 'one', url: 'https://example.test/' }];
  await assert.rejects(controller.list(), /Duplicate/);
  device = null;
  await assert.rejects(controller.list(), /Link this device/);
  controller.clear();
  console.log('Support link selection tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
