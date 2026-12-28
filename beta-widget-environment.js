'use strict';

const http = require('node:http');

function assertDemoEnvironment(env) {
  if (env.DBS360_BETA_INTERACTIVE !== '1' ||
      env.GCLOUD_PROJECT !== 'demo-dbs360-beta' ||
      env.GOOGLE_CLOUD_PROJECT !== 'demo-dbs360-beta' ||
      env.FIRESTORE_EMULATOR_HOST !== '127.0.0.1:18885' ||
      env.FIREBASE_AUTH_EMULATOR_HOST !== '127.0.0.1:19099' ||
      env.FUNCTIONS_EMULATOR_HOST !== '127.0.0.1:15001') {
    throw new Error('The widget requires explicit demo mode and the dedicated local emulators.');
  }
}

function probe(port, path, status, validate) {
  return new Promise((resolve, reject) => {
    const req = http.get({ hostname: '127.0.0.1', port, path, timeout: 10000 }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        body += chunk;
        if (body.length > 20000) req.destroy(new Error('Unexpected emulator health response.'));
      });
      res.on('end', () => {
        try {
          if (res.statusCode !== status || !validate(body)) {
            throw new Error(`Unexpected demo emulator response on port ${port}.`);
          }
          resolve();
        } catch (error) { reject(error); }
      });
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error(`Demo emulator on port ${port} timed out.`)));
    req.on('error', reject);
  });
}

async function verifyDemoEmulators(env) {
  assertDemoEnvironment(env);
  await Promise.all([
    probe(19099, '/', 200, body => JSON.parse(body).authEmulator?.ready === true),
    probe(18885, '/', 200, body => body.trim() === 'Ok'),
    probe(15001, '/demo-dbs360-beta/europe-west1/enrollDevice', 405,
      body => JSON.parse(body).error === 'POST required')
  ]);
}

module.exports = { assertDemoEnvironment, verifyDemoEmulators };
