'use strict';

const { app, dialog } = require('electron');
const { configureLocalLiveProfile } = require('./local-live-profile');

try {
  if (process.platform !== 'win32') throw new Error('The local live test is available on Windows only.');
  configureLocalLiveProfile(app);
  if (!app.requestSingleInstanceLock()) {
    throw new Error('Support Desk is already running. Quit it completely before starting the local test.');
  }
  app.commandLine.appendSwitch('disable-component-update');
  app.whenReady().then(async () => {
    const choice = await dialog.showMessageBox({
      type: 'warning',
      title: 'DBS360 Support - Local Live Test',
      message: 'This test uses your existing live device link.',
      detail: 'Quit the installed Support Desk first. Device monitoring and remote support can affect production. Ticket submission and updates are disabled. The link can be revoked if you choose Unlink.',
      buttons: ['Start local test', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    });
    if (choice.response !== 0) {
      app.quit();
      return;
    }
    global.__dbs360LocalLiveTest = true;
    require('./main');
  }).catch(error => {
    console.error('[local-live-test] Startup failed:', error.message);
    dialog.showErrorBox('Local live test could not start', error.message);
    app.exit(1);
  });
} catch (error) {
  console.error('[local-live-test] Startup failed:', error.message);
  dialog.showErrorBox('Local live test could not start', error.message);
  app.exit(1);
}
