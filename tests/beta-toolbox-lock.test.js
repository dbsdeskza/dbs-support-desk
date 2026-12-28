'use strict';

const assert = require('node:assert/strict');
const { registerBetaToolboxLock } = require('../beta-toolbox-lock');

const handlers = new Map();
registerBetaToolboxLock({ on: (channel, handler) => handlers.set(channel, handler) });

for (const payload of [undefined, { path: 'example.exe', name: 'Example' }, { path: {}, name: null }]) {
  const replies = [];
  handlers.get('launch-tool')({ sender: { send: (...args) => replies.push(args) } }, payload);
  assert.equal(replies.length, 1);
  assert.equal(replies[0][0], 'tool-error');
  assert.match(replies[0][1].error, /disabled.*technician access/i);
}

console.log('Beta toolbox launch lock tests passed');
