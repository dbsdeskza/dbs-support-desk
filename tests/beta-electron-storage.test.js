'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { app, safeStorage } = require('electron');
const { createBetaPendingTicketStore } = require('../beta-pending-ticket-store');

const root = process.env.BETA_SAFE_TEST_DIR;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-safe-test-') || !fs.statSync(root).isDirectory()) {
  throw new Error('Provide an existing dedicated temporary test directory.');
}
const userData = path.join(root, 'userData');
fs.mkdirSync(userData, { recursive: true });
app.setPath('userData', userData);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
const file = path.join(root, 'pending.bin');
const record = {
  deviceId: 'fictional-device',
  email: 'fictional@example.test',
  requestId: '11111111-1111-4111-8111-111111111111',
  subject: 'Fictional request',
  description: 'Example information only.'
};

app.whenReady().then(() => {
  const store = createBetaPendingTicketStore({ file, safeStorage });
  if (process.argv[2] === 'setup') {
    assert.throws(() => store.load(), /Restart the application/);
    assert.throws(() => store.load(), /Restart the application/);
  } else if (process.argv[2] === 'write' || process.argv[2] === 'write-abrupt') {
    assert.equal(store.load(), null);
    store.save(record);
    assert.deepEqual(store.load(), record);
    assert.equal(fs.readFileSync(file).includes(Buffer.from(record.description)), false);
  } else if (process.argv[2] === 'read') {
    assert.deepEqual(store.load(), record);
    store.clear();
    assert.equal(store.load(), null);
  } else {
    throw new Error('Use setup, write, write-abrupt or read.');
  }
  console.log(`Electron protected storage ${process.argv[2]} passed`);
  if (process.argv[2] === 'write-abrupt') app.exit(0);
  else app.quit();
}).catch(error => {
  console.error(error);
  app.exit(1);
});
