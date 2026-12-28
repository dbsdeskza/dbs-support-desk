'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { createBetaPendingTicketStore } = require('../beta-pending-ticket-store');
const { createBetaSupportTicketClient } = require('../beta-support-ticket-client');

async function main() {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-beta-journal-'));
  const file = path.join(directory, 'pending.bin');
  let available = true;
  const safeStorage = {
    isEncryptionAvailable: () => available,
    getSelectedStorageBackend: () => 'gnome_libsecret',
    encryptString: value => Buffer.from(value, 'utf8').reverse(),
    decryptString: value => Buffer.from(value).reverse().toString('utf8')
  };
  const store = createBetaPendingTicketStore({ file, safeStorage });
  const firstFile = path.join(directory, 'first-run.bin');
  const orphanFile = path.join(directory, 'orphan.bin');
  const device = { deviceId: 'demo-device', deviceKey: 'secret-device-key' };
  let shouldLoseResponse = true;
  const submissions = [];
  const postJson = async (name, body) => {
    if (name === 'betaSupportVerificationStart') return { ok: true, requestToken: 'a'.repeat(64), mockCode: '123456' };
    if (name === 'betaSupportVerificationVerify') return { ok: true, receiptToken: 'b'.repeat(64), expiresAtMs: 2000 };
    submissions.push(body);
    if (shouldLoseResponse) {
      shouldLoseResponse = false;
      throw new Error('Simulated lost response');
    }
    return { ok: true, accepted: true, destination: 'queued', duplicate: true };
  };
  const makeClient = () => createBetaSupportTicketClient({
    loadDevice: () => device, postJson, now: () => 1000, pendingStore: store,
    newRequestId: () => '11111111-1111-4111-8111-111111111111'
  });
  const draft = { subject: 'Demo issue', description: 'Example request.' };
  try {
    const firstRun = createBetaPendingTicketStore({ file: firstFile, safeStorage });
    assert.throws(() => firstRun.load(), /Restart the application/);
    assert.throws(() => firstRun.load(), /Restart the application/);
    assert.throws(() => createBetaPendingTicketStore({ file: firstFile, safeStorage }).load(), /Restart the application/);
    fs.writeFileSync(orphanFile, 'existing journal');
    assert.throws(() => createBetaPendingTicketStore({ file: orphanFile, safeStorage }).load(), /readiness is missing/);
    assert.equal(fs.existsSync(`${orphanFile}.ready`), false);
    const bootstrapScript = `
      const { createBetaPendingTicketStore } = require(${JSON.stringify(require.resolve('../beta-pending-ticket-store'))});
      const store = createBetaPendingTicketStore({
        file: process.argv[1],
        safeStorage: {
          isEncryptionAvailable: () => true,
          getSelectedStorageBackend: () => 'gnome_libsecret',
          encryptString: value => Buffer.from(value, 'utf8').reverse()
        }
      });
      try { store.load(); process.exitCode = 1; }
      catch (error) { if (!/Restart the application/.test(error.message)) throw error; }
    `;
    const bootstrap = spawnSync(process.execPath, ['-e', bootstrapScript, file], { encoding: 'utf8' });
    assert.equal(bootstrap.status, 0, bootstrap.stderr);
    assert.equal(store.load(), null);
    available = false;
    await assert.rejects(makeClient().start('taylor@example.test'), /OS-protected storage is unavailable/);
    available = true;
    const first = makeClient();
    await first.start('taylor@example.test');
    await first.verify('123456');
    await assert.rejects(first.submit(draft), /not confirmed/);
    const record = store.load();
    assert.equal(record.requestId, submissions[0].requestId);
    assert.equal(record.deviceId, device.deviceId);
    assert.equal(record.deviceKey, undefined);
    assert.equal(record.receiptToken, undefined);
    assert.throws(() => store.save(record), /retry journal/);
    first.clear();
    assert.deepEqual(store.load(), record);
    const childScript = `
      const { createBetaPendingTicketStore } = require(${JSON.stringify(require.resolve('../beta-pending-ticket-store'))});
      const safeStorage = {
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
        decryptString: value => Buffer.from(value).reverse().toString('utf8')
      };
      console.log(createBetaPendingTicketStore({ file: process.argv[1], safeStorage }).load().requestId);
    `;
    const child = spawnSync(process.execPath, ['-e', childScript, file], { encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout.trim(), record.requestId);

    const restarted = makeClient();
    await assert.rejects(restarted.start('other@example.test'), /previous submission/);
    await restarted.start('taylor@example.test');
    await restarted.verify('123456');
    await assert.rejects(restarted.submit({ ...draft, subject: 'Changed' }), /previous submission/);
    assert.deepEqual(await restarted.submit(draft), { accepted: true, destination: 'queued', duplicate: true });
    assert.equal(submissions[1].requestId, submissions[0].requestId);
    assert.equal(store.load(), null);

    const readiness = fs.readFileSync(`${file}.ready`);
    fs.writeFileSync(`${file}.ready`, 'damaged');
    assert.throws(() => store.load(), /Protected storage is not ready/);
    fs.writeFileSync(`${file}.ready`, readiness);
    fs.writeFileSync(file, 'damaged');
    assert.throws(() => store.load(), /retry journal/);
    await assert.rejects(makeClient().start('taylor@example.test'), /retry journal/);
    fs.unlinkSync(file);
    assert.throws(() => store.save({ ...record, deviceKey: 'must-not-be-saved' }), /Invalid support request retry data/);
    const callsBeforeFailure = submissions.length;
    const failingStore = { load: () => null, save: () => { throw new Error('disk full'); } };
    const blocked = createBetaSupportTicketClient({
      loadDevice: () => device, postJson, now: () => 1000, pendingStore: failingStore
    });
    await blocked.start('taylor@example.test');
    await blocked.verify('123456');
    await assert.rejects(blocked.submit(draft), /disk full/);
    assert.equal(submissions.length, callsBeforeFailure);

    const cleanupStore = { load: () => null, save: () => {}, clear: () => { throw new Error('disk failure'); } };
    const accepted = createBetaSupportTicketClient({
      loadDevice: () => device, postJson, now: () => 1000, pendingStore: cleanupStore
    });
    await accepted.start('taylor@example.test');
    await accepted.verify('123456');
    await assert.rejects(accepted.submit(draft), /Submission was accepted.*could not be cleared/);
    await assert.rejects(accepted.submit({ ...draft, subject: 'Changed' }), /previous submission/);
    console.log('Beta pending ticket journal tests passed');
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    if (fs.existsSync(`${file}.ready`)) fs.unlinkSync(`${file}.ready`);
    if (fs.existsSync(`${firstFile}.ready`)) fs.unlinkSync(`${firstFile}.ready`);
    if (fs.existsSync(orphanFile)) fs.unlinkSync(orphanFile);
    fs.rmdirSync(directory);
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
