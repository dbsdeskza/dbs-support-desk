'use strict';

const { randomUUID } = require('node:crypto');

function createBetaSupportTicketClient({ loadDevice, postJson, now = Date.now, newRequestId = randomUUID, pendingStore = null }) {
  let generation = 0;
  let challenge = null;
  let verified = null;
  let pending = null;
  let pendingLoaded = !pendingStore;
  let busy = null;

  function device() {
    const current = loadDevice();
    if (!current || typeof current.deviceId !== 'string' || !current.deviceId ||
        typeof current.deviceKey !== 'string' || !current.deviceKey) {
      throw new Error('Link this device before submitting a request.');
    }
    return { deviceId: current.deviceId, deviceKey: current.deviceKey };
  }

  function sameDevice(a, b) {
    return !!a && !!b && a.deviceId === b.deviceId && a.deviceKey === b.deviceKey;
  }

  function checkCurrent(operation, expectedDevice) {
    if (generation !== operation || !sameDevice(expectedDevice, loadDevice())) {
      throw new Error('Device link changed; check the previous submission before retrying.');
    }
  }

  function clear() {
    generation += 1;
    challenge = null;
    verified = null;
    busy = null;
  }

  function loadPending() {
    if (!pendingLoaded) {
      pending = pendingStore.load();
      pendingLoaded = true;
    }
  }

  function begin() {
    if (busy) throw new Error('Another support request operation is in progress.');
    busy = {};
    return busy;
  }

  function finish(operation) {
    if (busy === operation) busy = null;
  }

  async function start(emailInput) {
    const current = device();
    const email = typeof emailInput === 'string' ? emailInput.trim().toLowerCase() : '';
    if (!email || email.length > 254) throw new Error('Enter a valid email address.');
    if (busy) throw new Error('Another support request operation is in progress.');
    loadPending();
    if (pending && (pending.email !== email || pending.deviceId !== current.deviceId)) {
      throw new Error('Check the previous submission before using another account or device.');
    }
    const active = begin();
    const operation = ++generation;
    challenge = null;
    verified = null;
    try {
      const result = await postJson('betaSupportVerificationStart', { email });
      checkCurrent(operation, current);
      if (!result || result.ok !== true || !/^[0-9a-f]{64}$/.test(result.requestToken || '') ||
          !/^\d{6}$/.test(result.mockCode || '')) {
        throw new Error('Invalid simulated verification response.');
      }
      challenge = { email, device: current, requestToken: result.requestToken };
      return { mockCode: result.mockCode };
    } finally {
      finish(active);
    }
  }

  async function verify(code) {
    const saved = challenge;
    if (!saved) throw new Error('Start email verification first.');
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new Error('Enter the six-digit verification code.');
    const active = begin();
    const operation = ++generation;
    try {
      const result = await postJson('betaSupportVerificationVerify', { requestToken: saved.requestToken, code });
      checkCurrent(operation, saved.device);
      if (!result || result.ok !== true || !/^[0-9a-f]{64}$/.test(result.receiptToken || '') ||
          !Number.isFinite(result.expiresAtMs) || result.expiresAtMs <= now()) {
        throw new Error('Invalid simulated verification response.');
      }
      challenge = null;
      verified = { email: saved.email, device: saved.device, receiptToken: result.receiptToken, expiresAtMs: result.expiresAtMs };
      return { verified: true };
    } finally {
      finish(active);
    }
  }

  async function submit(input) {
    const auth = verified;
    if (!auth || auth.expiresAtMs <= now()) throw new Error('Verify your email before submitting.');
    if (!sameDevice(auth.device, device())) throw new Error('Device link changed; verify your email again.');
    if (!input || typeof input.subject !== 'string' || typeof input.description !== 'string' ||
        !input.subject.trim() || input.subject.trim().length > 500 || /[\r\n\u0000-\u001f\u007f]/.test(input.subject) ||
        !input.description.trim() || input.description.trim().length > 20000 ||
        /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(input.description)) {
      throw new Error('Enter a valid subject and description.');
    }
    if (busy) throw new Error('Another support request operation is in progress.');
    loadPending();
    const subject = input.subject.trim();
    const description = input.description.trim();
    if (pending && (pending.email !== auth.email || pending.deviceId !== auth.device.deviceId ||
        pending.subject !== subject || pending.description !== description)) {
      throw new Error('The previous submission may have succeeded. Retry it unchanged or check with support.');
    }
    if (!pending) {
      const next = { email: auth.email, deviceId: auth.device.deviceId, subject, description, requestId: newRequestId() };
      if (pendingStore) pendingStore.save(next);
      pending = next;
    }
    const operation = generation;
    const active = begin();
    try {
      let result;
      try {
        result = await postJson('betaSupportTicketSubmit', {
          ...auth.device, email: pending.email, receiptToken: auth.receiptToken,
          requestId: pending.requestId, subject, description
        });
        checkCurrent(operation, auth.device);
        if (!result || result.ok !== true || result.accepted !== true ||
            !['queued', 'embedded'].includes(result.destination) || typeof result.duplicate !== 'boolean') {
          throw new Error('Invalid simulated ticket response; check with support before retrying.');
        }
      } catch (error) {
        throw new Error(`Submission was not confirmed: ${error.message}. Retry unchanged or check with support.`);
      }
      if (pendingStore) {
        try {
          pendingStore.clear();
        } catch (error) {
          throw new Error('Submission was accepted, but the retry journal could not be cleared. Contact support before creating another request.', { cause: error });
        }
      }
      pending = null;
      return { accepted: true, destination: result.destination, duplicate: result.duplicate };
    } finally {
      finish(active);
    }
  }

  return { start, verify, submit, clear };
}

module.exports = { createBetaSupportTicketClient };
