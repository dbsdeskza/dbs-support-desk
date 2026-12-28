'use strict';

const assert = require('node:assert/strict');
const { createSupportLinksUi } = require('../support-links-ui');

class Element {
  constructor() { this.children = []; this.events = {}; this.textContent = ''; this.disabled = false; }
  addEventListener(name, callback) { this.events[name] = callback; }
  replaceChildren() { this.children = []; }
  appendChild(child) { this.children.push(child); }
  async click() { return this.events.click(); }
}

async function main() {
  const ids = ['agent-support-links', 'support-links-load', 'support-links-status', 'support-links-list'];
  const elements = Object.fromEntries(ids.map(id => [id, new Element()]));
  const document = {
    hidden: false, events: {},
    getElementById: id => elements[id],
    createElement: () => new Element(),
    addEventListener(name, callback) { this.events[name] = callback; }
  };
  let pending;
  const calls = [];
  const invoke = async (channel, ...args) => {
    calls.push([channel, ...args]);
    if (channel === 'agent-support-links-list') {
      return pending ? pending.promise : {
        success: true, sessionId: 7, expiresAt: Date.now() + 30000,
        options: [{ index: 0, name: '<img src=x onerror=alert(1)>' }]
      };
    }
    if (channel === 'agent-support-links-open') {
      return { success: false, error: 'Opening support links is disabled in the local beta.' };
    }
    return undefined;
  };
  const ui = createSupportLinksUi({ document, invoke });
  ui.setEnrolled(true);
  assert.equal(elements['agent-support-links'].hidden, false);
  await elements['support-links-load'].click();
  assert.equal(elements['support-links-list'].children[0].textContent, '<img src=x onerror=alert(1)>');
  await elements['support-links-list'].children[0].click();
  assert.deepEqual(calls.at(-1), ['agent-support-links-open', 7, 0]);
  assert.match(elements['support-links-status'].textContent, /disabled in the local beta/);
  assert.equal(elements['support-links-list'].children.length, 0);

  pending = {};
  pending.promise = new Promise(resolve => { pending.resolve = resolve; });
  const loading = elements['support-links-load'].click();
  document.hidden = true;
  document.events.visibilitychange();
  pending.resolve({ success: true, sessionId: 8, expiresAt: Date.now() + 30000,
    options: [{ index: 0, name: 'Previous organisation' }] });
  await loading;
  assert.equal(elements['support-links-list'].children.length, 0);
  assert.deepEqual(calls.at(-1), ['agent-support-links-clear']);
  ui.setEnrolled(false);
  assert.equal(elements['agent-support-links'].hidden, true);
  console.log('Support link UI tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
