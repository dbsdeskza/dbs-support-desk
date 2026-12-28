'use strict';

const { app, dialog } = require('electron');
const { createBetaWidget } = require('./beta-widget-host');

createBetaWidget({ show: false }).then(win => {
  const agent = require('./agent');
  let stopping = false;
  app.on('before-quit', event => {
    event.preventDefault();
    if (stopping) return;
    stopping = true;
    agent.shutdown().then(result => {
      if (!result.success) throw new Error(result.error || 'Could not unlink the demo device.');
      app.exit(0);
    }).catch(error => {
      console.error('[demo] Shutdown failed:', error.message);
      dialog.showErrorBox('Demo cleanup failed', error.message);
      app.exit(1);
    });
  });
  win.on('closed', () => app.quit());
  win.show();
}).catch(error => {
  console.error('[demo] Startup failed:', error.message);
  dialog.showErrorBox('Demo unavailable', error.message);
  app.exit(1);
});
