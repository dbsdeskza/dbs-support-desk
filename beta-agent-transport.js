'use strict';

const http = require('node:http');
const https = require('node:https');

const ENDPOINTS = new Set([
  'enrollDevice', 'deviceHeartbeat', 'devicePoll', 'deviceSupportLinks', 'deviceSupportBranding', 'deviceIncidents', 'unlinkDeviceAgent',
  'betaSupportVerificationStart', 'betaSupportVerificationVerify', 'betaSupportTicketSubmit', 'deviceSupportTicket'
]);

// Simulated verification and ticket endpoints exist only in the local demo emulator.
const DEMO_ONLY_ENDPOINTS = new Set([
  'betaSupportVerificationStart', 'betaSupportVerificationVerify', 'betaSupportTicketSubmit'
]);

const DEMO_PROJECT = 'demo-dbs360-beta';
const PRODUCTION_HOST = 'europe-west1-inscape-rollout.cloudfunctions.net';
const STAGING_PROJECT = 'dbs360-stage-dc9e0edc';
const STAGING_HOST = 'europe-west1-dbs360-stage-dc9e0edc.cloudfunctions.net';

const EMULATOR_KEYS = [
  'FUNCTIONS_EMULATOR_HOST', 'FIRESTORE_EMULATOR_HOST', 'FIREBASE_AUTH_EMULATOR_HOST',
  'FIREBASE_DATABASE_EMULATOR_HOST', 'FIREBASE_STORAGE_EMULATOR_HOST'
];

function set(value) {
  return value !== undefined && value !== null && String(value).trim() !== '';
}

// Chooses where a widget request goes, without sending anything.
//  - Local demo: only the dedicated emulator on 127.0.0.1:15001 for demo-dbs360-beta.
//  - Any partial or unexpected emulator/demo setting is refused, never redirected.
//  - Otherwise (a normal widget start): the real DBS360 backend over HTTPS.
function resolveTransport(fnName, env = process.env) {
  if (!ENDPOINTS.has(fnName)) {
    throw new Error('Unsupported device agent endpoint.');
  }
  const demoRequested = env.DBS360_BETA_INTERACTIVE === '1' ||
    env.GCLOUD_PROJECT === DEMO_PROJECT || env.GOOGLE_CLOUD_PROJECT === DEMO_PROJECT ||
    EMULATOR_KEYS.some(key => set(env[key]));
  if (demoRequested) {
    if (env.FUNCTIONS_EMULATOR_HOST !== '127.0.0.1:15001' ||
        env.GCLOUD_PROJECT !== DEMO_PROJECT ||
        (env.GOOGLE_CLOUD_PROJECT && env.GOOGLE_CLOUD_PROJECT !== DEMO_PROJECT)) {
      throw new Error('Device agent requires the local beta Functions emulator.');
    }
    return { kind: 'demo', protocol: 'http', hostname: '127.0.0.1', port: 15001, path: '/' + DEMO_PROJECT + '/europe-west1/' + fnName };
  }
  if (env.DBS360_STAGING_PREVIEW === '1') {
    if (env.GCLOUD_PROJECT !== STAGING_PROJECT ||
        (env.GOOGLE_CLOUD_PROJECT && env.GOOGLE_CLOUD_PROJECT !== STAGING_PROJECT)) {
      throw new Error('Staging preview requires project ' + STAGING_PROJECT + '.');
    }
    if (DEMO_ONLY_ENDPOINTS.has(fnName)) {
      throw new Error('This simulated endpoint is only available in the local demo.');
    }
    return { kind: 'staging', protocol: 'https', hostname: STAGING_HOST, port: 443, path: '/' + fnName };
  }
  if ((env.GCLOUD_PROJECT && env.GCLOUD_PROJECT !== 'inscape-rollout') ||
      (env.GOOGLE_CLOUD_PROJECT && env.GOOGLE_CLOUD_PROJECT !== 'inscape-rollout')) {
    throw new Error('Device agent is not configured for this project.');
  }
  if (DEMO_ONLY_ENDPOINTS.has(fnName)) {
    throw new Error('This simulated endpoint is only available in the local demo.');
  }
  return { kind: 'backend', protocol: 'https', hostname: PRODUCTION_HOST, port: 443, path: '/' + fnName };
}

function postJson(fnName, body, env = process.env) {
  let target;
  try {
    target = resolveTransport(fnName, env);
  } catch (error) {
    return Promise.reject(error);
  }
  const client = target.protocol === 'https' ? https : http;
  return new Promise((resolve, reject) => {
    const req = client.request({
      hostname: target.hostname,
      port: target.port,
      path: target.path,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 20000
    }, res => {
      let data = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let parsed;
        try { parsed = JSON.parse(data); } catch {
          reject(new Error('Bad server response'));
          return;
        }
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          reject(new Error('Bad server response'));
          return;
        }
        if (res.statusCode >= 200 && res.statusCode < 300 && parsed.ok !== false) resolve(parsed);
        else reject(new Error(parsed.error || ('HTTP ' + res.statusCode)));
      });
    });
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

module.exports = { postJson, resolveTransport };
