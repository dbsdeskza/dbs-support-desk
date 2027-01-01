'use strict';

const { contextBridge, ipcRenderer } = require('electron');

const invokes = new Set([
  'agent-get-status', 'agent-enroll', 'agent-unlink', 'agent-support-mode',
  'agent-support-branding-get', 'agent-support-branding-clear',
  'agent-support-links-list', 'agent-support-links-open', 'agent-support-links-clear',
  'ticket-device-context', 'get-app-version', 'widget-metrics', 'launch-remote-support',
  'agent-incidents-get', 'agent-incidents-open-url',
  'toolbox-status', 'toolbox-unlock', 'toolbox-lock', 'toolbox-run', 'send-ticket', 'get-system-info', 'download-and-install-update'
]);
const sends = new Set(['close-app', 'minimize-window', 'check-for-updates']);
const events = new Set([
  'set-theme', 'get-theme', 'system-theme-changed', 'show-support-settings',
  'tool-launched', 'tool-error', 'update-available', 'download-progress',
  'update-downloaded', 'update-error', 'update-not-available', 'agent-incidents-changed'
]);

contextBridge.exposeInMainWorld('localLiveWidget', {
  invoke(channel, ...args) {
    if (!invokes.has(channel)) return Promise.reject(new Error('This operation is unavailable in the local live test.'));
    return ipcRenderer.invoke(channel, ...args);
  },
  send(channel, ...args) {
    if (!sends.has(channel)) throw new Error('This operation is unavailable in the local live test.');
    ipcRenderer.send(channel, ...args);
  },
  on(channel, callback) {
    if (!events.has(channel) || typeof callback !== 'function') {
      throw new Error('This event is unavailable in the local live test.');
    }
    ipcRenderer.on(channel, (_event, ...args) => callback({}, ...args));
  }
});

contextBridge.exposeInMainWorld('dbs360StagingPreview', process.env.DBS360_STAGING_PREVIEW === '1' && process.env.GCLOUD_PROJECT === 'dbs360-stage-dc9e0edc');
