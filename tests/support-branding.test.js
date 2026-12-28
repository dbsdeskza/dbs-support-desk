'use strict';

const assert = require('node:assert/strict');
const { createSupportBranding } = require('../support-branding');
const { createSupportBrandingUi } = require('../support-branding-ui');

async function main() {
  let device = { deviceId: 'demo', deviceKey: 'key' };
  let result = { ok: true, branding: { displayName: 'Example Support', tagline: 'Here to help' } };
  let pending;
  const service = createSupportBranding({
    loadDevice: () => device,
    postJson: async (name, body) => {
      assert.equal(name, 'deviceSupportBranding');
      assert.deepEqual(body, { deviceId: 'demo', deviceKey: 'key' });
      return pending ? pending.promise : result;
    }
  });
  assert.deepEqual(await service.get(), result.branding);
  pending = {};
  pending.promise = new Promise(resolve => { pending.resolve = resolve; });
  const stale = service.get();
  device = { deviceId: 'new', deviceKey: 'other' };
  pending.resolve(result);
  await assert.rejects(stale, /changed/);
  device = { deviceId: 'demo', deviceKey: 'key' };
  pending = null;
  result = { ok: true, branding: { displayName: 'Example\nSupport', tagline: '' } };
  await assert.rejects(service.get(), /Invalid/);
  result = { ok: true, branding: { displayName: 'Support', tagline: '', accent: 'unknown' } };
  await assert.rejects(service.get(), /Invalid/);
  result = { ok: true, branding: { displayName: 'Support', tagline: '', accent: 'teal' } };
  assert.deepEqual(await service.get(), result.branding);

  const elements = Object.fromEntries(['support-brand-name', 'support-brand-tagline', 'support-brand-status']
    .map(id => [id, { textContent: '' }]));
  const doc = {
    hidden: false, title: '', events: {},
    documentElement: {
      attributes: {},
      setAttribute(name, value) { this.attributes[name] = value; },
      removeAttribute(name) { delete this.attributes[name]; }
    },
    getElementById: id => elements[id],
    addEventListener(name, callback) { this.events[name] = callback; }
  };
  let response = { success: true, branding: { displayName: '<Example Support>', tagline: 'Safe text', accent: 'violet' } };
  let pendingInvoke = null;
  const calls = [];
  const origSetTimeout = globalThis.setTimeout;
  const origClearTimeout = globalThis.clearTimeout;
  let scheduledRefresh = null;
  globalThis.setTimeout = (fn, ms) => {
    if (ms === 30000) {
      scheduledRefresh = fn;
      return { fakeTimer: true };
    }
    return origSetTimeout(fn, ms);
  };
  globalThis.clearTimeout = id => {
    if (id && id.fakeTimer) {
      scheduledRefresh = null;
      return;
    }
    return origClearTimeout(id);
  };

  try {
    const ui = createSupportBrandingUi({
      document: doc,
      invoke: async channel => {
        calls.push(channel);
        if (channel === 'agent-support-branding-get') {
          return pendingInvoke ? pendingInvoke.promise : response;
        }
      }
    });
    ui.setEnrolled(true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements['support-brand-name'].textContent, '<Example Support>');
    assert.equal(doc.title, '<Example Support>');
    assert.equal(doc.documentElement.attributes['data-brand-accent'], 'violet');

    // Periodic refresh must keep current branding and accent while in flight (no colour flash)
    assert.equal(typeof scheduledRefresh, 'function');
    pendingInvoke = {};
    pendingInvoke.promise = new Promise(resolve => { pendingInvoke.resolve = resolve; });
    const periodic = scheduledRefresh();
    assert.equal(doc.documentElement.attributes['data-brand-accent'], 'violet');
    assert.equal(elements['support-brand-name'].textContent, '<Example Support>');
    assert.equal(elements['support-brand-tagline'].textContent, 'Safe text');
    assert.equal(elements['support-brand-status'].textContent, '');
    pendingInvoke.resolve({ success: true, branding: { displayName: '<Example Support>', tagline: 'Safe text', accent: 'emerald' } });
    pendingInvoke = null;
    await periodic;
    assert.equal(doc.documentElement.attributes['data-brand-accent'], 'emerald');

    // Periodic refresh with no accent clears data-brand-accent cleanly
    assert.equal(typeof scheduledRefresh, 'function');
    response = { success: true, branding: { displayName: '<Example Support>', tagline: 'Default accent' } };
    await scheduledRefresh();
    assert.equal(doc.documentElement.attributes['data-brand-accent'], undefined);
    assert.equal(elements['support-brand-tagline'].textContent, 'Default accent');

    doc.hidden = true;
    doc.events.visibilitychange();
    assert.equal(elements['support-brand-name'].textContent, 'Support');
    assert.equal(elements['support-brand-tagline'].textContent, '');
    assert.equal(doc.documentElement.attributes['data-brand-accent'], undefined);
    assert.equal(calls.at(-1), 'agent-support-branding-clear');
    response = { success: false, error: 'Device is not authorised.' };
    doc.hidden = false;
    doc.events.visibilitychange();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(elements['support-brand-name'].textContent, 'Support');
    assert.match(elements['support-brand-status'].textContent, /not authorised/);
    assert.equal(doc.documentElement.attributes['data-brand-accent'], undefined);
    ui.setEnrolled(false);
    assert.equal(elements['support-brand-status'].textContent, '');
  } finally {
    globalThis.setTimeout = origSetTimeout;
    globalThis.clearTimeout = origClearTimeout;
  }
  console.log('Support branding widget tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
