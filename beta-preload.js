'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('demoAgent', {
  getVersion: () => ipcRenderer.invoke('demo-version'),
  getWidgetMetrics: () => ipcRenderer.invoke('demo-widget-metrics'),
  getDemoCode: () => ipcRenderer.invoke('demo-pairing-code'),
  getStatus: () => ipcRenderer.invoke('agent-get-status'),
  enroll: code => ipcRenderer.invoke('agent-enroll', code),
  unlink: () => ipcRenderer.invoke('agent-unlink'),
  getTicketContext: () => ipcRenderer.invoke('ticket-device-context'),
  setSupportMode: mode => {
    if (mode !== 'on-demand' && mode !== 'paused') {
      return Promise.reject(new Error('This support mode is unavailable in the demo.'));
    }
    return ipcRenderer.invoke('agent-support-mode', mode);
  },
  getBranding: () => ipcRenderer.invoke('agent-support-branding-get'),
  clearBranding: () => ipcRenderer.invoke('agent-support-branding-clear'),
  listSupportLinks: () => ipcRenderer.invoke('agent-support-links-list'),
  openSupportLink: (sessionId, index) => ipcRenderer.invoke('agent-support-links-open', sessionId, index),
  clearSupportLinks: () => ipcRenderer.invoke('agent-support-links-clear')
});
