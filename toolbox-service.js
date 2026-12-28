'use strict';

const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const { publicTools } = require('./toolbox-catalog');
const { verifyPassword, resolvePolicy, publicPolicy } = require('./toolbox-policy');
const { executeTool } = require('./toolbox-runner');

const UNLOCK_MS = 10 * 60 * 1000;
const MAX_FAILURES = 5;

function postJson(url, body) {
  return new Promise((resolve, reject) => {
    const req = https.request(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      timeout: 15000
    }, res => {
      let data = '';
      res.on('data', chunk => { data += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(data); } catch { parsed = null; }
        resolve({ status: res.statusCode, body: parsed });
      });
    });
    req.on('timeout', () => req.destroy(new Error('Request timed out')));
    req.on('error', reject);
    req.end(JSON.stringify(body));
  });
}

function readDevice(userData) {
  try {
    const device = JSON.parse(fs.readFileSync(path.join(userData, 'edudesk-device.json'), 'utf8'));
    if (!device || typeof device.deviceId !== 'string' || typeof device.deviceKey !== 'string') return null;
    return device;
  } catch {
    return null;
  }
}

function readLocalPolicy(file) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const chain = Array.isArray(data.chain) ? data.chain : [];
  return resolvePolicy(chain);
}

function createToolboxService(options) {
  const {
    ipcMain, app, shell, clipboard, platform = process.platform,
    localLiveTest = false, apiBase = 'https://europe-west1-inscape-rollout.cloudfunctions.net',
    localPolicyFile, appRoot
  } = options;

  let unlockedUntil = 0;
  let failures = 0;
  let lockedUntil = 0;
  let cached = null;

  function unlocked() {
    return Date.now() < unlockedUntil;
  }

  async function loadPolicy() {
    const device = readDevice(app.getPath('userData'));
    if (device) {
      try {
        const response = await postJson(apiBase + '/deviceSupportToolbox', {
          deviceId: device.deviceId,
          deviceKey: device.deviceKey
        });
        if (response.status === 200 && response.body && response.body.ok === true && response.body.policy) {
          cached = { source: 'server', policy: response.body.policy, device };
          return cached;
        }
        if (!(localLiveTest && (response.status === 404))) {
          if (!localLiveTest) {
            cached = { source: 'server', policy: resolvePolicy([]), unavailable: true };
            return cached;
          }
        }
      } catch (error) {
        if (!localLiveTest) {
          cached = { source: 'none', policy: resolvePolicy([]), unavailable: true, error: error.message };
          return cached;
        }
      }
    }
    if (localLiveTest && localPolicyFile && fs.existsSync(localPolicyFile)) {
      cached = { source: 'local-test', policy: readLocalPolicy(localPolicyFile), device };
      return cached;
    }
    cached = { source: 'none', policy: resolvePolicy([]), unavailable: true };
    return cached;
  }

  function statusPayload(loaded) {
    const policy = loaded.policy;
    const enabled = policy.enabled !== false && loaded.unavailable !== true;
    return {
      ok: true,
      platform,
      platformLabel: platform === 'darwin' ? 'macOS' : platform === 'win32' ? 'Windows' : platform,
      source: loaded.source,
      enabled,
      disabledBy: policy.disabledBy || null,
      unavailable: loaded.unavailable === true,
      passwordRequired: true,
      passwordConfigured: policy.passwordConfigured === true || !!(policy.password && policy.password.hash),
      unlocked: enabled && unlocked(),
      tools: enabled && unlocked() ? publicTools(platform) : []
    };
  }

  async function verify(password) {
    const loaded = cached || await loadPolicy();
    if (loaded.source === 'server' && loaded.device) {
      const response = await postJson(apiBase + '/deviceSupportToolboxUnlock', {
        deviceId: loaded.device.deviceId,
        deviceKey: loaded.device.deviceKey,
        password
      });
      if (response.status === 200 && response.body && response.body.ok === true && response.body.unlocked === true) return true;
      if (response.status === 404 && localLiveTest && localPolicyFile && fs.existsSync(localPolicyFile)) {
        return verifyPassword(password, readLocalPolicy(localPolicyFile).password);
      }
      return false;
    }
    return verifyPassword(password, loaded.policy && loaded.policy.password);
  }

  function register() {
    ipcMain.handle('toolbox-status', async () => {
      const loaded = await loadPolicy();
      return statusPayload(loaded);
    });

    ipcMain.handle('toolbox-unlock', async (_event, payload = {}) => {
      const loaded = await loadPolicy();
      const status = statusPayload(loaded);
      if (!status.enabled) return { ...status, ok: false, error: status.disabledBy ? 'The toolbox is disabled by ' + status.disabledBy + '.' : 'The toolbox is unavailable.' };
      if (Date.now() < lockedUntil) return { ...status, ok: false, error: 'Too many incorrect passwords. Try again in a minute.' };
      if (!status.passwordConfigured) return { ...status, ok: false, error: 'No toolbox password has been set for this organisation.' };
      const password = typeof payload.password === 'string' ? payload.password : '';
      let good = false;
      try { good = await verify(password); } catch { good = false; }
      if (!good) {
        failures += 1;
        if (failures >= MAX_FAILURES) {
          lockedUntil = Date.now() + 60 * 1000;
          failures = 0;
        }
        unlockedUntil = 0;
        return { ...statusPayload(loaded), ok: false, error: 'Incorrect toolbox password.' };
      }
      failures = 0;
      unlockedUntil = Date.now() + UNLOCK_MS;
      return statusPayload(loaded);
    });

    ipcMain.handle('toolbox-lock', async () => {
      unlockedUntil = 0;
      return { ok: true };
    });

    ipcMain.handle('toolbox-run', async (_event, payload = {}) => {
      const loaded = await loadPolicy();
      const status = statusPayload(loaded);
      if (!status.enabled) return { ok: false, error: 'The toolbox is disabled.' };
      if (!unlocked()) return { ok: false, error: 'Unlock the toolbox first.', locked: true };
      return executeTool({
        platform,
        id: payload.id,
        confirmed: payload.confirmed === true,
        serviceName: typeof payload.serviceName === 'string' ? payload.serviceName : '',
        appRoot,
        resourcesPath: process.resourcesPath,
        packaged: app.isPackaged === true,
        shell,
        clipboard
      });
    });

    // Legacy channel from older screens: never accept a path from the renderer.
    ipcMain.on('launch-tool', event => {
      event.sender.send('tool-error', { name: 'Utilities', error: 'Use the DBS Toolbox to launch a tool.' });
    });
  }

  return { register, loadPolicy };
}

module.exports = { createToolboxService };