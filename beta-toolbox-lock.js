'use strict';

function registerBetaToolboxLock(ipcMain) {
  ipcMain.on('launch-tool', event => {
    event.sender.send('tool-error', {
      name: 'Utilities',
      error: 'Utilities are disabled in the local beta until technician access is implemented.'
    });
  });
}

module.exports = { registerBetaToolboxLock };
