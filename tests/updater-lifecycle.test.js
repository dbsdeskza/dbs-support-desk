const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const source = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');

function section(start, end) {
    const first = source.indexOf(start);
    const last = source.indexOf(end, first);
    assert(first >= 0 && last > first);
    return source.slice(first, last);
}

const handlers = {};
const sent = [];
const calls = [];
const mainWindow = {
    on: (name, handler) => { handlers[`window:${name}`] = handler; },
    isDestroyed: () => false,
    hide: () => calls.push('hide'),
    webContents: { send: (...args) => sent.push(args) }
};
const context = {
    mainWindow,
    tray: { isDestroyed: () => false },
    isAppQuitting: false,
    LOCAL_LIVE_TEST: false,
    ipcMain: { on: (name, handler) => { handlers[name] = handler; } },
    app: { on: (name, handler) => { handlers[name] = handler; } },
    autoUpdater: { quitAndInstall: (...args) => calls.push(args) },
    log: { info: () => {}, warn: () => {}, error: () => {} },
    console
};

vm.runInNewContext(section("  mainWindow.on('close'", '  // Handle minimize event'), context);
vm.runInNewContext(section("ipcMain.on('restart-app'", '// IPC handler to get the app version'), context);
vm.runInNewContext(section("app.on('before-quit'", '// Auto-update error handler'), context);

let prevented = false;
handlers['window:close']({ preventDefault: () => { prevented = true; } });
assert(prevented);
assert(calls.includes('hide'));

handlers['restart-app']();
assert.deepStrictEqual(calls.at(-1), [false, true]);
handlers['before-quit']({ preventDefault: () => { throw new Error('Quit was prevented'); } });
prevented = false;
handlers['window:close']({ preventDefault: () => { prevented = true; } });
assert(!prevented);

context.autoUpdater.quitAndInstall = () => { throw new Error('Installation failed'); };
handlers['restart-app']();
assert.deepStrictEqual(sent.at(-1), ['update-error', 'Installation failed']);
console.log('Support Desk updater lifecycle tests passed');
