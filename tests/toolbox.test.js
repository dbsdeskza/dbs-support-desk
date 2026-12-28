'use strict';
const assert = require('node:assert/strict');
const { publicTools, findTool } = require('../toolbox-catalog');
const { hashPassword, verifyPassword, resolvePolicy } = require('../toolbox-policy');

const win = publicTools('win32');
const mac = publicTools('darwin');
assert.ok(win.some(tool => tool.id === 'disk-cleanup'));
assert.ok(win.every(tool => !tool.id.startsWith('mac-')));
assert.ok(mac.some(tool => tool.id === 'mac-storage'));
assert.ok(mac.every(tool => tool.group !== 'Glary Utilities'));
assert.equal(findTool('darwin', 'disk-cleanup'), null);
assert.equal(findTool('win32', 'mac-storage'), null);
assert.ok(win.some(tool => tool.id === 'network-details'));
assert.ok(mac.some(tool => tool.id === 'system-summary'));

const record = hashPassword('DBS-Toolbox-Test');
assert.equal(record.hash.includes('DBS-Toolbox-Test'), false);
assert.equal(verifyPassword('DBS-Toolbox-Test', record), true);
assert.equal(verifyPassword('wrong-password', record), false);

const parentOff = resolvePolicy([
  { id: 'child', name: 'Child', enabled: true, password: record },
  { id: 'partner', name: 'Partner', enabled: false, password: null }
]);
assert.equal(parentOff.enabled, false);
assert.equal(parentOff.disabledBy, 'Partner');

const inherited = resolvePolicy([
  { id: 'child', name: 'Child', enabled: null, password: null },
  { id: 'partner', name: 'Partner', enabled: true, password: record }
]);
assert.equal(inherited.enabled, true);
assert.equal(inherited.passwordConfigured, true);
assert.equal(inherited.passwordFrom, 'Partner');

const own = resolvePolicy([
  { id: 'child', name: 'Child', enabled: true, password: hashPassword('child-pass') },
  { id: 'dbs', name: 'DBS', enabled: null, password: record }
]);
assert.equal(own.passwordFrom, 'Child');
console.log('Toolbox catalog and policy tests passed');