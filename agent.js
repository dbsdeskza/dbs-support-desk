// Beta agent: fictional device data only; remote software never runs.

const { app, ipcMain, Notification } = require('electron');
const { postJson } = require('./beta-agent-transport');
const { createSupportLinks } = require('./support-links');
const { createSupportBranding } = require('./support-branding');
const { assertDemoProfile } = require('./beta-profile');
const demoDevice = require('./beta-device-fixture');
const fs = require('fs');
const path = require('path');
const log = console;
const { version: APP_VERSION } = require('./package.json');
const PerformanceWindow = require('./performance-window');

const HEARTBEAT_MS = 30 * 60 * 1000;
const POLL_MS = 60 * 1000;        // fast channel for staff commands (wake QS etc.)
const READY_POLL_MS = 15 * POLL_MS;
const SAMPLE_MS = 30000;
const FIRST_BEAT_DELAY_MS = 15 * 1000;

let onReadiness = () => {};
let heartbeatTimer = null;
let pollTimer = null;
let sampleTimer, monitoring, inventorySent, lastPoll, lastStatus;
let polling = false, sampling = false, beating = false, beatAgain = false;
let enrollmentOperation = null;
let shuttingDown = false;
let mode = 'on-demand';
const state = { lastSeen: null, lastError: null };
// Service watchlist pushed down via devicePoll config (techs set it per
// device in EduDesk's check manager). Persisted on the enrolment record so
// a freshly restarted agent still reports before its first poll lands.
let watchedServices = [];
let latestIncidents = [];
const notifiedIncidents = new Set();
let focusWidget = null;          // injected by init — bring the widget window forward
let onIncidents = () => {};      // injected: (list) => void — push feed updates to the widget
let notificationBrand = '';
let notificationBrandTried = false;

function ensureNotificationBrand() {
  if (notificationBrandTried) return;
  notificationBrandTried = true;
  supportBranding.get()
    .then(b => { notificationBrand = b && typeof b.displayName === 'string' ? b.displayName.slice(0, 80) : ''; })
    .catch(() => { notificationBrandTried = false; });
}

function notifyCriticalIncidents(list) {
  ensureNotificationBrand();
  const active = new Set(list.map(i => i && i.id));
  for (const id of notifiedIncidents) if (!active.has(id)) notifiedIncidents.delete(id);
  for (const i of list) {
    if (!i || i.severity !== 'critical' || i.state !== 'active' || notifiedIncidents.has(i.id)) continue;
    notifiedIncidents.add(i.id);
    try {
      if (Notification.isSupported()) {
        const source = String(i.author || notificationBrand || '').trim();
        const title = String(i.title || 'Service incident');
        const n = new Notification({
          title: source ? `${source} — ${title}` : title,
          body: String(i.body || '').slice(0, 240)
        });
        n.on('click', () => { if (focusWidget) focusWidget(); });
        n.show();
      }
    } catch (e) { log.warn(`[demo-agent] incident notification failed: ${e.message}`); }
  }
}
let ticketIdentity, retryAt = 0, failures = 0;

const deviceFile = () => path.join(app.getPath('userData'), 'edudesk-device.json');
const summaryFile = () => path.join(app.getPath('userData'), 'edudesk-performance.json');
const loadDevice = () => {
  try { return JSON.parse(fs.readFileSync(deviceFile(), 'utf8')); } catch { return null; }
};
const saveDevice = (d) => fs.writeFileSync(deviceFile(), JSON.stringify(d, null, 2));
const clearDevice = () => { try { fs.unlinkSync(deviceFile()); } catch {} };
const supportLinks = createSupportLinks({
  loadDevice, postJson,
  openExternal: async () => { throw new Error('Opening support links is disabled in the local beta.'); }
});
const supportBranding = createSupportBranding({ loadDevice, postJson });

async function collectSnapshot() {
  return demoDevice.snapshot(APP_VERSION);
}

async function collectInstalledSoftware() { return ['Example Office Suite']; }
async function collectSecurityPosture() { return {}; }
async function collectDiskEncryption() { return null; }

async function heartbeat() {
  const dev = loadDevice();
  if (!dev) return;
  if (!watchedServices.length && Array.isArray(dev.watchedServices) && dev.watchedServices.length) {
    watchedServices = dev.watchedServices;
  }
  if (beating) { beatAgain = true; return; }
  beating = true;
  try {
    const snap = await collectSnapshot();
    if (loadDevice()?.deviceId !== dev.deviceId) return;
    ticketIdentity = { system: { serial: snap.serialNumber }, platform: snap.osVersion };
    const installedSoftware = await collectInstalledSoftware();
    const diskEncrypted = await collectDiskEncryption();
    const health = await collectSecurityPosture();
    if (loadDevice()?.deviceId !== dev.deviceId) return;
    const inventory = installedSoftware ? JSON.stringify(installedSoftware) : null;
    const includeInventory = inventory && (inventory !== inventorySent?.value || Date.now() - inventorySent.at >= 86400000);
    const performanceDays = monitoring.snapshot();
    if (monitoring.pressure !== undefined) snap.metrics.sustainedMemory = monitoring.pressure;
    const res = await postJson('deviceHeartbeat', {
      deviceId: dev.deviceId, deviceKey: dev.deviceKey,
      serialNumber: snap.serialNumber, biosSerial: snap.biosSerial, chassisSerial: snap.chassisSerial, firmwareAssetTag: snap.firmwareAssetTag,
      hostname: snap.hostname, localIp: snap.localIp,
      currentUser: snap.currentUser, appVersion: snap.appVersion,
      rustdeskId: snap.rustdeskId, rustdeskUp: snap.rustdeskUp,
      metrics: snap.metrics,
      osVersion: snap.osVersion || undefined,
      diskEncrypted: diskEncrypted || undefined,
      installedSoftware: includeInventory ? installedSoftware : undefined,
      performanceDays,
      health: (health && Object.keys(health).length) ? health : undefined,
      disks: (snap.disks && snap.disks.length) ? snap.disks : undefined
    });
    if (loadDevice()?.deviceId !== dev.deviceId) return;
    if (Object.prototype.hasOwnProperty.call(res, 'assetId')) {
      const current = loadDevice();
      if (current?.deviceId === dev.deviceId && current.assetId !== (res.assetId || null)) {
        saveDevice({ ...current, assetId: res.assetId || null });
      }
    }
    if (includeInventory) inventorySent = { value: inventory, at: Date.now() };
    state.lastSeen = res.serverTime || new Date().toISOString();
    state.lastError = null;
    log.info(`[agent] heartbeat ok (${dev.deviceId})`);
  } catch (err) {
    state.lastError = err.message;
    log.warn(`[agent] heartbeat failed: ${err.message}`);
    // 401/403/404 => key bad, revoked, or device deleted -> drop local enrolment
    if (loadDevice()?.deviceId === dev.deviceId && /invalid device key|device revoked|unknown device/i.test(err.message)) {
      log.warn('[agent] enrolment invalidated server-side — unlinking locally');
      stopLoop();
      clearDevice();
    }
  } finally {
    beating = false;
    if (beatAgain) { beatAgain = false; if (loadDevice()) heartbeat(); }
  }
}

async function sample() {
  if (sampling || !monitoring) return;
  sampling = true;
  const performance = monitoring;
  try {
    const metrics = demoDevice.snapshot(APP_VERSION).metrics;
    if (performance !== monitoring) return;
    const changed = performance.sample(100 * metrics.memUsed / metrics.memTotal, metrics.cpuLoad);
    if (changed) heartbeat();
    const performanceDays = performance.snapshot();
    if (changed || performanceDays.at(-1)?.samples % 10 === 0) {
      const dev = loadDevice();
      if (dev) fs.writeFileSync(summaryFile(), JSON.stringify({ deviceId: dev.deviceId, performanceDays }));
    }
  } catch (e) { log.warn('[agent] sample:', e.message); }
  finally { sampling = false; }
}

function setMode(value) {
  const dev = loadDevice();
  if (!dev || !['on-demand', 'paused'].includes(value)) return false;
  saveDevice({ ...dev, supportMode: value });
  mode = value;
  onReadiness(mode, lastStatus);
  lastPoll = 0;
  return true;
}

async function poll() {
  const dev = loadDevice();
  if (!dev || !dev.supportMode || polling) return;
  polling = true;
  try {
    const remoteUp = false;
    if (loadDevice()?.deviceId !== dev.deviceId) return;
    onReadiness(mode, remoteUp);
    if (Date.now() < retryAt) return;
    const interval = remoteUp || mode === 'paused' ? READY_POLL_MS : POLL_MS;
    if (lastStatus === remoteUp && Date.now() - lastPoll < interval - 1000) return;
    const requestedMode = mode;
    const started = Date.now();
    const res = await postJson('devicePoll', {
      deviceId: dev.deviceId, deviceKey: dev.deviceKey,
      rustdeskUp: remoteUp, wakePaused: mode === 'paused'
    });
    if (loadDevice()?.deviceId !== dev.deviceId || requestedMode !== mode) return;
    // Per-device config pushed on the poll channel — currently the service
    // watchlist techs edit in EduDesk's check manager. Persisted with the
    // enrolment so a restarted agent reports it from the first heartbeat.
    if (res.config && Array.isArray(res.config.watchedServices)) {
      const w = res.config.watchedServices.slice(0, 20).map(String);
      if (JSON.stringify(w) !== JSON.stringify(watchedServices)) {
        watchedServices = w;
        const cur = loadDevice();
        if (cur) saveDevice({ ...cur, watchedServices: w });
      }
    }
    if (Array.isArray(res.incidents)) {
      latestIncidents = res.incidents.slice(0, 20);
      notifyCriticalIncidents(latestIncidents);
      try { onIncidents(latestIncidents); } catch (_) {}
    }
    retryAt = failures = 0;
    lastPoll = started;
    lastStatus = remoteUp;
    const commands = Array.isArray(res.commands) ? res.commands : [];
    if (commands.some(cmd => cmd.type === 'launchRemote')) {
      log.warn('[demo-agent] Remote launch request ignored: remote software is disabled in the demo.');
    }
  } catch (err) {
    if (loadDevice()?.deviceId === dev.deviceId && /invalid device key|device revoked|unknown device/i.test(err.message)) {
      log.warn('[agent] enrolment invalidated server-side — unlinking locally');
      stopLoop();
      clearDevice();
    }
    retryAt = Date.now() + Math.min(READY_POLL_MS, POLL_MS * 2 ** Math.min(failures++, 4));
  } finally { polling = false; }
}

function startLoop() {
  stopLoop();
  const dev = loadDevice();
  if (!dev) return;
  monitoring = new PerformanceWindow();
  try {
    const saved = JSON.parse(fs.readFileSync(summaryFile(), 'utf8'));
    if (saved.deviceId === dev.deviceId) monitoring = new PerformanceWindow(saved.performanceDays);
  } catch { /* missing or incomplete local sample cache */ }
  mode = dev.supportMode === 'paused' ? 'paused' : 'on-demand';
  if (dev.supportMode !== mode) saveDevice({ ...dev, supportMode: mode });
  lastPoll = 0;
  lastStatus = null;
  onReadiness(mode, null);
  inventorySent = null;
  retryAt = failures = 0;
  sampleTimer = setInterval(sample, SAMPLE_MS);
  sample();
  heartbeatTimer = setInterval(heartbeat, HEARTBEAT_MS);
  pollTimer = setInterval(poll, SAMPLE_MS);
  heartbeat();   // beat now, not in 30min
  poll();
}

function stopLoop() {
  supportLinks.clear();
  supportBranding.clear();
  latestIncidents = [];
  notifiedIncidents.clear();
  notificationBrand = '';
  notificationBrandTried = false;
  try { onIncidents([]); } catch (_) {}
  onReadiness(null, null);
  clearInterval(sampleTimer);
  monitoring = null;
  ticketIdentity = null;
  state.lastSeen = state.lastError = null;
  if (heartbeatTimer) { clearInterval(heartbeatTimer); heartbeatTimer = null; }
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
}

async function enroll(code) {
  code = String(code || '').trim().toUpperCase();
  if (!code) return { success: false, error: 'Enter the pairing code from DBS360' };
  try {
    const snap = await collectSnapshot();
    const res = await postJson('enrollDevice', {
      code, serialNumber: snap.serialNumber, biosSerial: snap.biosSerial, chassisSerial: snap.chassisSerial, firmwareAssetTag: snap.firmwareAssetTag, hostname: snap.hostname,
      platform: snap.platform, osVersion: snap.osVersion,
      rustdeskId: snap.rustdeskId, appVersion: snap.appVersion,
      currentUser: snap.currentUser
    });
    saveDevice({
      deviceId: res.deviceId, deviceKey: res.deviceKey,
      tenantId: res.tenantId, assetId: res.assetId || null,
      enrolledAt: new Date().toISOString()
    });
    startLoop();
    log.info(`[agent] enrolled as ${res.deviceId} (tenant ${res.tenantId}, asset ${res.assetId || 'unmatched'})`);
    return { success: true, tenantId: res.tenantId, linkedToAsset: !!res.assetId };
  } catch (err) {
    return { success: false, error: err.message };
  }
}

async function beginEnrollment(code) {
  if (shuttingDown) return { success: false, error: 'The demo is closing.' };
  if (enrollmentOperation) return { success: false, error: 'A device link is already in progress.' };
  enrollmentOperation = enroll(code);
  try { return await enrollmentOperation; }
  finally { enrollmentOperation = null; }
}

async function unlink() {
  const dev = loadDevice();
  if (!dev) return { success: true };
  try {
    await postJson('unlinkDeviceAgent', { deviceId: dev.deviceId, deviceKey: dev.deviceKey });
  } catch (error) {
    if (!/unknown device|device revoked/i.test(error.message)) {
      return { success: false, error: error.message };
    }
  }
  const current = loadDevice();
  if (!current) return { success: true };
  if (current.deviceId !== dev.deviceId) return { success: false, error: 'Device link changed; try again.' };
  stopLoop();
  clearDevice();
  if (loadDevice()) return { success: false, error: 'Could not remove the local device link.' };
  return { success: true };
}

async function shutdown() {
  shuttingDown = true;
  if (enrollmentOperation) await enrollmentOperation;
  return unlink();
}

function init(opts) {
  assertDemoProfile(app);
  onReadiness = opts.onReadiness || onReadiness;
  focusWidget = opts && opts.focusWidget;
  onIncidents = (opts && opts.onIncidents) || onIncidents;

  ipcMain.handle('ticket-device-context', () => {
    if (!loadDevice()) return null;
    return {
      ...ticketIdentity, hostname: demoDevice.HOSTNAME, username: demoDevice.USERNAME,
      monitored: true, lastHeartbeat: state.lastSeen
    };
  });
  ipcMain.handle('agent-get-status', () => {
    const dev = loadDevice();
    return {
      enrolled: !!dev, hostname: demoDevice.HOSTNAME,
      supportMode: dev?.supportMode || 'on-demand', ready: lastStatus === true,
      tenantId: dev ? dev.tenantId : null,
      linkedToAsset: !!(dev && dev.assetId),
      lastSeen: state.lastSeen, lastError: state.lastError
    };
  });
  ipcMain.handle('agent-support-mode', async (_event, value) => {
    if (value === 'ready') {
      log.warn('[demo-agent] Always Ready is unavailable: remote software is disabled in the demo.');
      return false;
    }
    if (!setMode(value)) return false;
    retryAt = 0;
    await poll();
    return true;
  });
  ipcMain.handle('agent-enroll', (_e, code) => beginEnrollment(code));
  ipcMain.handle('agent-support-branding-get', async () => {
    try { return { success: true, branding: await supportBranding.get() }; }
    catch (error) { return { success: false, error: error.message }; }
  });
  ipcMain.handle('agent-support-branding-clear', () => { supportBranding.clear(); });
  ipcMain.handle('agent-support-links-list', async () => {
    try { return { success: true, ...(await supportLinks.list()) }; }
    catch (error) { return { success: false, error: error.message }; }
  });
  ipcMain.handle('agent-support-links-open', async (_event, sessionId, index) => {
    try { await supportLinks.open(sessionId, index); return { success: true }; }
    catch (error) { return { success: false, error: error.message }; }
  });
  ipcMain.handle('agent-support-links-clear', () => { supportLinks.clear(); });
  ipcMain.handle('agent-incidents-get', () => ({ success: true, incidents: latestIncidents }));
  ipcMain.handle('agent-incidents-open-url', async () => {
    throw new Error('Opening notice links is disabled in the local beta.');
  });
  ipcMain.handle('agent-unlink', () => unlink());

  // Resume an existing enrolment (device.json persisted across restarts)
  if (loadDevice()) {
    setTimeout(() => { if (!heartbeatTimer && loadDevice()) startLoop(); }, FIRST_BEAT_DELAY_MS);
    log.info('[agent] existing enrolment found — heartbeat scheduled');
  }
}

function hasSupportPreference() {
  return ['ready', 'paused', 'on-demand'].includes(loadDevice()?.supportMode);
}

module.exports = { init, hasSupportPreference, shutdown };
