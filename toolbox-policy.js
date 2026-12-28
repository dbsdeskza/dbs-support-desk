'use strict';

const crypto = require('node:crypto');

const SCRYPT = { N: 16384, r: 8, p: 1, keylen: 32 };

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  if (typeof password !== 'string' || password.length < 6 || password.length > 64) {
    throw new Error('Toolbox password must be 6 to 64 characters.');
  }
  const hash = crypto.scryptSync(password, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }).toString('hex');
  return { algorithm: 'scrypt', salt, hash };
}

function verifyPassword(password, record) {
  if (typeof password !== 'string' || !password || password.length > 64 || !record ||
      typeof record.salt !== 'string' || typeof record.hash !== 'string' || !/^[0-9a-f]+$/.test(record.hash)) {
    return false;
  }
  const actual = crypto.scryptSync(password, record.salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p });
  const expected = Buffer.from(record.hash, 'hex');
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

// chain: nearest organisation first, DBS last. Each entry:
// { id, name, enabled: true|false|null, password: {salt, hash}|null }
// A disable anywhere on the chain wins; a child cannot turn the toolbox back on.
// The password is the nearest organisation that has set one.
function resolvePolicy(chain) {
  const entries = Array.isArray(chain) ? chain : [];
  const disabled = entries.find(entry => entry && entry.enabled === false) || null;
  const withPassword = entries.find(entry => entry && entry.password && entry.password.hash) || null;
  return {
    enabled: !disabled,
    disabledBy: disabled ? (disabled.name || disabled.id || 'a parent organisation') : null,
    passwordRequired: true,
    passwordConfigured: !!withPassword,
    passwordFrom: withPassword ? (withPassword.name || withPassword.id || null) : null,
    password: withPassword ? withPassword.password : null
  };
}

function publicPolicy(policy, extra = {}) {
  return {
    enabled: policy.enabled,
    disabledBy: policy.disabledBy,
    passwordRequired: policy.passwordRequired,
    passwordConfigured: policy.passwordConfigured,
    passwordFrom: policy.passwordFrom,
    ...extra
  };
}

module.exports = { hashPassword, verifyPassword, resolvePolicy, publicPolicy };