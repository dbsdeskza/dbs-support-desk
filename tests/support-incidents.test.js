'use strict';

const assert = require('node:assert/strict');
const { createSupportIncidentsUi, validIncident } = require('../support-incidents-ui');

// Minimal DOM/storage doubles — the module only needs createElement +
// appendChild on #support-incidents and a localStorage-shaped map.
function fakeDoc() {
  const container = {
    children: [],
    _text: '',
    set textContent(v) { this._text = v; this.children = []; },
    get textContent() { return this._text; },
    appendChild(el) { this.children.push(el); }
  };
  return {
    hidden: false,
    getElementById: id => (id === 'support-incidents' ? container : null),
    addEventListener: () => {},
    createElement: () => ({
      children: [],
      appendChild(el) { this.children.push(el); },
      addEventListener() {},
      setAttribute() {},
      remove() { container.children = container.children.filter(c => c !== this); },
      textContent: '', className: '', type: ''
    }),
    container
  };
}
function fakeStore() {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}

async function main() {
  // payload validation
  const ok = validIncident({ id: 'i1', state: 'active', kind: 'maintenance', severity: 'critical', title: 'M365 degraded', body: 'partial outage' });
  assert.equal(ok.title, 'M365 degraded');
  assert.equal(ok.severity, 'critical');
  assert.equal(validIncident({ id: '', state: 'active', title: 'x' }), null);
  assert.equal(validIncident({ id: 'x', state: 'bogus', title: 'x' }), null);
  assert.equal(validIncident({ id: 'x', state: 'active', title: 'x', severity: 'extreme' }).severity, 'info');
  const resolved = validIncident({ id: 'r1', state: 'resolved', title: 'Fixed', body: 'all good' });
  assert.equal(resolved.severity, 'resolved');

  // render + dismiss + resurface-on-update
  const doc = fakeDoc();
  const store = fakeStore();
  let incidents = [{ id: 'i1', state: 'active', kind: 'incident', severity: 'warning', title: 'Slow portal', updatedAt: 'v1' }];
  const ui = createSupportIncidentsUi({
    document: doc,
    invoke: async () => ({ success: true, incidents }),
    storage: store
  });
  ui.setEnrolled(true);
  await new Promise(r => setImmediate(r));
  assert.equal(doc.container.children.length, 1);

  // dismiss marks it seen for this updatedAt
  ui.clear();
  incidents = [{ id: 'i1', state: 'active', kind: 'incident', severity: 'warning', title: 'Slow portal', updatedAt: 'v1' }];
  // simulate dismiss via the internal path: call refresh after marking dismissed
  store.setItem('dbsIncidents.dismissed', JSON.stringify({ i1: 'v1' }));
  await ui.refresh();
  assert.equal(doc.container.children.length, 0);

  // a new update note (updatedAt changed) resurfaces the notice
  incidents = [{ id: 'i1', state: 'active', kind: 'incident', severity: 'warning', title: 'Slow portal', updatedAt: 'v2', latestUpdate: { note: 'fix rolling out' } }];
  await ui.refresh();
  assert.equal(doc.container.children.length, 1);

  // resolved shows once, then is suppressed
  incidents = [{ id: 'r2', state: 'resolved', title: 'Fixed', body: 'restored' }];
  await ui.refresh();
  assert.equal(doc.container.children.length, 1);
  await ui.refresh();
  assert.equal(doc.container.children.length, 0);

  console.log('Support incidents UI tests passed');
}

main().catch(e => { console.error(e); process.exit(1); });
