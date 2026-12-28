'use strict';

const SESSION_MS = 30000;

function createSupportLinks({ loadDevice, postJson, openExternal, now = Date.now }) {
  let generation = 0;
  let session = null;
  let expiryTimer = null;

  function clear() {
    generation += 1;
    session = null;
    if (expiryTimer) clearTimeout(expiryTimer);
    expiryTimer = null;
  }

  function currentDevice() {
    const device = loadDevice();
    if (!device || typeof device.deviceId !== 'string' || !device.deviceId ||
        typeof device.deviceKey !== 'string' || !device.deviceKey) {
      throw new Error('Link this device before viewing support options.');
    }
    return { deviceId: device.deviceId, deviceKey: device.deviceKey };
  }

  function sameDevice(device) {
    const current = loadDevice();
    return current && current.deviceId === device.deviceId && current.deviceKey === device.deviceKey;
  }

  async function fetchLinks(device) {
    const result = await postJson('deviceSupportLinks', device);
    if (!result || result.ok !== true || typeof result.tenantId !== 'string' || !result.tenantId ||
        typeof result.providerId !== 'string' || !result.providerId ||
        !['dbs', 'partner', 'tenant'].includes(result.providerKind) ||
        !Array.isArray(result.links) || result.links.length > 30) {
      throw new Error('Invalid support options response.');
    }
    const names = new Set();
    const links = result.links.map(link => {
      if (!link || typeof link.name !== 'string' || !link.name.trim() ||
          link.name.length > 80 || typeof link.url !== 'string' || link.url.length > 2048) {
        throw new Error('Invalid support option.');
      }
      const key = link.name.trim().toLowerCase();
      if (names.has(key)) throw new Error('Duplicate support option.');
      names.add(key);
      let url;
      try { url = new URL(link.url); } catch { throw new Error('Invalid support option URL.'); }
      if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
        throw new Error('Invalid support option URL.');
      }
      return { name: link.name, url: url.href };
    });
    return { tenantId: result.tenantId, providerId: result.providerId, providerKind: result.providerKind, links };
  }

  async function list() {
    clear();
    const operation = generation;
    const device = currentDevice();
    const result = await fetchLinks(device);
    if (generation !== operation || !sameDevice(device)) throw new Error('Device link changed; try again.');
    const expiresAt = now() + SESSION_MS;
    session = { device, result, expiresAt, generation: operation };
    expiryTimer = setTimeout(clear, SESSION_MS);
    if (expiryTimer.unref) expiryTimer.unref();
    return { sessionId: operation, expiresAt, options: result.links.map(({ name }, index) => ({ index, name })) };
  }

  async function open(sessionId, index) {
    const saved = session;
    if (!saved || saved.generation !== sessionId || !Number.isSafeInteger(index) ||
        index < 0 || index >= saved.result.links.length || now() >= saved.expiresAt) {
      clear();
      throw new Error('Support options have expired; refresh and try again.');
    }
    const selected = saved.result.links[index];
    clear();
    const operation = generation;
    if (!sameDevice(saved.device)) throw new Error('Device link changed; refresh and try again.');
    const latest = await fetchLinks(saved.device);
    if (generation !== operation || !sameDevice(saved.device) || now() >= saved.expiresAt ||
        latest.tenantId !== saved.result.tenantId || latest.providerId !== saved.result.providerId ||
        latest.providerKind !== saved.result.providerKind ||
        !latest.links.some(link => link.name === selected.name && link.url === selected.url)) {
      throw new Error('Support options changed; refresh and try again.');
    }
    await openExternal(selected.url);
  }

  return { list, open, clear };
}

module.exports = { createSupportLinks };
