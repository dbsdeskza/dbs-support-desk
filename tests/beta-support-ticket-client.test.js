'use strict';

const assert = require('node:assert/strict');
const { createBetaSupportTicketClient } = require('../beta-support-ticket-client');

async function main() {
  let current = { deviceId: 'demo', deviceKey: 'key' };
  let clock = 1000;
  let failSubmit = true;
  let deferred;
  const calls = [];
  const client = createBetaSupportTicketClient({
    loadDevice: () => current,
    now: () => clock,
    newRequestId: () => '11111111-1111-4111-8111-111111111111',
    postJson: async (name, body) => {
      calls.push({ name, body });
      if (deferred) return deferred.promise;
      if (name === 'betaSupportVerificationStart') return { ok: true, requestToken: 'a'.repeat(64), mockCode: '123456' };
      if (name === 'betaSupportVerificationVerify') return { ok: true, receiptToken: 'b'.repeat(64), expiresAtMs: clock + 1000 };
      if (failSubmit) { failSubmit = false; throw new Error('Connection lost'); }
      return { ok: true, accepted: true, destination: 'queued', duplicate: true };
    }
  });
  assert.deepEqual(await client.start(' TAYLOR@example.test '), { mockCode: '123456' });
  assert.deepEqual(await client.verify('123456'), { verified: true });
  const draft = { subject: 'Demo issue', description: 'Please help' };
  const beforeInvalid = calls.length;
  await assert.rejects(client.submit({ ...draft, subject: 'x'.repeat(501) }), /valid subject/);
  await assert.rejects(client.submit({ ...draft, description: 'x'.repeat(20001) }), /valid subject/);
  await assert.rejects(client.submit({ ...draft, subject: 'Bad\nsubject' }), /valid subject/);
  assert.equal(calls.length, beforeInvalid);
  await assert.rejects(client.submit(draft), /not confirmed.*Retry unchanged/);
  const first = calls.at(-1).body;
  await assert.rejects(client.submit({ ...draft, description: 'Changed' }), /previous submission may have succeeded/);
  await assert.rejects(client.start('other@example.test'), /previous submission/);
  current = { deviceId: 'other', deviceKey: 'other-key' };
  await assert.rejects(client.start('taylor@example.test'), /previous submission/);
  current = { deviceId: 'demo', deviceKey: 'key' };
  clock = 2000;
  await assert.rejects(client.submit(draft), /Verify your email/);
  await client.start('taylor@example.test');
  await client.verify('123456');
  assert.deepEqual(await client.submit(draft), { accepted: true, destination: 'queued', duplicate: true });
  assert.equal(calls.at(-1).body.requestId, first.requestId);
  assert.equal(calls.at(-1).body.receiptToken, 'b'.repeat(64));
  clock = 3000;
  await assert.rejects(client.submit(draft), /Verify your email/);

  clock = 1000;
  deferred = {};
  deferred.promise = new Promise(resolve => { deferred.resolve = resolve; });
  const starting = client.start('taylor@example.test');
  await assert.rejects(client.start('taylor@example.test'), /operation is in progress/);
  client.clear();
  current = { deviceId: 'other', deviceKey: 'other-key' };
  const firstDeferred = deferred;
  deferred = {};
  deferred.promise = new Promise(resolve => { deferred.resolve = resolve; });
  const secondStarting = client.start('taylor@example.test');
  firstDeferred.resolve({ ok: true, requestToken: 'a'.repeat(64), mockCode: '123456' });
  await assert.rejects(starting, /Device link changed/);
  await assert.rejects(client.start('taylor@example.test'), /operation is in progress/);
  deferred.resolve({ ok: true, requestToken: 'c'.repeat(64), mockCode: '654321' });
  assert.deepEqual(await secondStarting, { mockCode: '654321' });
  deferred = {};
  deferred.promise = new Promise(resolve => { deferred.resolve = resolve; });
  const verifying = client.verify('654321');
  await assert.rejects(client.verify('654321'), /operation is in progress/);
  current = null;
  deferred.resolve({ ok: true, receiptToken: 'b'.repeat(64), expiresAtMs: 2000 });
  await assert.rejects(verifying, /Device link changed/);
  await assert.rejects(client.start('taylor@example.test'), /Link this device/);
  console.log('Simulated support ticket client tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
