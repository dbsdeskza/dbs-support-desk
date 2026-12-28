'use strict';

const fs = require('node:fs');
const path = require('node:path');

const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const INITIALIZED_HERE = new Set();
const CHECK_VALUE = 'DBS360 support retry storage v1';

function valid(record) {
  return record && typeof record === 'object' && !Array.isArray(record) &&
    Object.keys(record).sort().join(',') === 'description,deviceId,email,requestId,subject' &&
    typeof record.deviceId === 'string' && record.deviceId.length > 0 && record.deviceId.length <= 256 &&
    !record.deviceId.includes('/') &&
    typeof record.email === 'string' && record.email.length > 0 && record.email.length <= 254 &&
    typeof record.requestId === 'string' && REQUEST_ID.test(record.requestId) &&
    typeof record.subject === 'string' && record.subject.trim().length > 0 &&
    record.subject.trim().length <= 500 && !/[\r\n\u0000-\u001f\u007f]/.test(record.subject) &&
    typeof record.description === 'string' && record.description.trim().length > 0 &&
    record.description.trim().length <= 20000 && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(record.description);
}

function createBetaPendingTicketStore({ file, safeStorage }) {
  if (typeof file !== 'string' || !path.isAbsolute(file)) throw new Error('An absolute retry journal path is required.');
  file = path.resolve(file);
  const marker = `${file}.ready`;

  function requireStorage() {
    if (!safeStorage || !safeStorage.isEncryptionAvailable()) {
      throw new Error('OS-protected storage is unavailable; support requests cannot be submitted safely.');
    }
    if (process.platform === 'linux' &&
        (typeof safeStorage.getSelectedStorageBackend !== 'function' ||
         ['basic_text', 'unknown'].includes(safeStorage.getSelectedStorageBackend()))) {
      throw new Error('OS-protected storage is unavailable; support requests cannot be submitted safely.');
    }
    if (INITIALIZED_HERE.has(marker)) {
      throw new Error('Protected storage was initialized. Restart the application before submitting a request.');
    }
    let check;
    try {
      check = fs.readFileSync(marker);
    } catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Unable to read the protected storage readiness record.', { cause: error });
      try {
        fs.lstatSync(file);
        throw new Error('Protected storage readiness is missing; contact support.');
      } catch (journalError) {
        if (journalError.code !== 'ENOENT') throw journalError;
      }
      const encrypted = safeStorage.encryptString(CHECK_VALUE);
      if (!Buffer.isBuffer(encrypted) || !encrypted.length || encrypted.length > 128 * 1024) {
        throw new Error('Unable to initialize protected storage.');
      }
      let descriptor;
      try {
        descriptor = fs.openSync(marker, 'wx', 0o600);
        fs.writeFileSync(descriptor, encrypted);
        fs.fsyncSync(descriptor);
      } catch (writeError) {
        throw new Error('Unable to initialize protected storage; no request was sent.', { cause: writeError });
      } finally {
        if (descriptor !== undefined) fs.closeSync(descriptor);
      }
      INITIALIZED_HERE.add(marker);
      throw new Error('Protected storage was initialized. Restart the application before submitting a request.');
    }
    if (!check.length || check.length > 128 * 1024) throw new Error('Protected storage readiness is invalid; contact support.');
    try {
      if (safeStorage.decryptString(check) !== CHECK_VALUE) throw new Error('Invalid readiness record');
    } catch (error) {
      throw new Error('Protected storage is not ready or has changed; contact support.', { cause: error });
    }
  }

  function load() {
    requireStorage();
    let encrypted;
    try {
      encrypted = fs.readFileSync(file);
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error('Unable to read the support request retry journal.', { cause: error });
    }
    if (!encrypted.length || encrypted.length > 128 * 1024) {
      throw new Error('The support request retry journal is invalid; contact support.');
    }
    let record;
    try {
      record = JSON.parse(safeStorage.decryptString(encrypted));
    } catch (error) {
      throw new Error('Unable to open the support request retry journal; contact support.', { cause: error });
    }
    if (!valid(record)) throw new Error('The support request retry journal is invalid; contact support.');
    return record;
  }

  function save(record) {
    requireStorage();
    if (!valid(record)) throw new Error('Invalid support request retry data.');
    const encrypted = safeStorage.encryptString(JSON.stringify(record));
    if (!Buffer.isBuffer(encrypted) || !encrypted.length || encrypted.length > 128 * 1024) {
      throw new Error('Could not protect the support request retry journal.');
    }
    let descriptor;
    try {
      descriptor = fs.openSync(file, 'wx', 0o600);
      fs.writeFileSync(descriptor, encrypted);
      fs.fsyncSync(descriptor);
    } catch (error) {
      throw new Error('Unable to save the support request retry journal; request was not sent.', { cause: error });
    } finally {
      if (descriptor !== undefined) fs.closeSync(descriptor);
    }
  }

  function clear() {
    requireStorage();
    try {
      fs.unlinkSync(file);
    } catch (error) {
      throw new Error('Unable to clear the support request retry journal.', { cause: error });
    }
  }

  return { load, save, clear };
}

module.exports = { createBetaPendingTicketStore };
