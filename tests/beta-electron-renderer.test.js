'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const { app, BrowserWindow, ipcMain, session } = require('electron');
const { configureDemoProfile } = require('../beta-profile');
const { installRendererPolicy } = require('../beta-renderer-policy');

const root = process.env.BETA_RENDERER_TEST_DIR;
if (!root || !path.isAbsolute(root) || path.dirname(root) !== os.tmpdir() ||
    !path.basename(root).startsWith('dbs360-renderer-test-') ||
    !fs.statSync(root).isDirectory()) {
  throw new Error('Provide an existing dedicated temporary test directory.');
}
const live = path.join(root, 'live');
fs.mkdirSync(live);
app.setPath('appData', root);
app.setPath('userData', live);
app.setPath('sessionData', live);
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('disable-component-update');
configureDemoProfile(app);
fs.writeFileSync(path.join(root, 'index.html'), '<!doctype html><title>Renderer isolation test</title>');

let requests = 0;
const server = http.createServer((_req, res) => {
  requests += 1;
  res.writeHead(200, { 'Access-Control-Allow-Origin': '*' });
  res.end('unexpected');
});

async function main() {
  await app.whenReady();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  let modeCalls = 0;
  ipcMain.handle('agent-get-status', () => ({ enrolled: false }));
  ipcMain.handle('agent-support-mode', () => { modeCalls += 1; return true; });
  const isolated = session.fromPartition('dbs360-demo-renderer-test', { cache: false });
  const win = new BrowserWindow({
    show: false,
    webPreferences: {
      session: isolated,
      preload: path.join(__dirname, '..', 'beta-preload.js'),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false
    }
  });
  try {
    installRendererPolicy(isolated, win.webContents, root);
    await win.loadFile(path.join(root, 'index.html'));
    const port = server.address().port;
    const result = await win.webContents.executeJavaScript(`(async () => {
      let blocked = false;
      let invalidMode = false;
      let evalBlocked = false;
      try { await fetch('http://127.0.0.1:${port}/'); } catch { blocked = true; }
      try { await window.demoAgent.setSupportMode('ready'); } catch { invalidMode = true; }
      try { eval('1'); } catch { evalBlocked = true; }
      return {
        nodeRequire: typeof require,
        nodeProcess: typeof process,
        genericIpc: typeof window.demoAgent.invoke,
        enrolled: (await window.demoAgent.getStatus()).enrolled,
        blocked, invalidMode, evalBlocked
      };
    })()`);
    assert.deepEqual(result, {
      nodeRequire: 'undefined', nodeProcess: 'undefined', genericIpc: 'undefined',
      enrolled: false, blocked: true, invalidMode: true, evalBlocked: true
    });
    assert.equal(requests, 0);
    assert.equal(modeCalls, 0);
    console.log('Electron sandboxed renderer isolation test passed');
  } finally {
    if (!win.isDestroyed()) win.destroy();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

main().then(() => app.quit()).catch(error => {
  console.error(error);
  app.exit(1);
});
