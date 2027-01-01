'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');

const ASSETS = [
  'index.html', 'widget.css', 'beta-local.css', 'renderer.js',
  'support-branding-ui.js', 'support-links-ui.js', 'support-incidents-ui.js', 'toolbox-ui.js'
];

function installRendererPolicy(session, contents, assetsDirectory) {
  const root = fs.realpathSync(assetsDirectory);
  const allowed = new Set(ASSETS.map(name => path.join(root, name)));
  const normalize = value => process.platform === 'win32' ? value.toLowerCase() : value;
  const expected = new Set([...allowed].map(normalize));

  session.webRequest.onBeforeRequest((details, callback) => {
    let permitted = false;
    try {
      const url = new URL(details.url);
      if (details.method === 'GET' && url.protocol === 'file:' && !url.search && !url.hash) {
        const file = fs.realpathSync(fileURLToPath(url));
        permitted = expected.has(normalize(file));
      }
    } catch (error) {
      if (!(error instanceof TypeError) && error.code !== 'ENOENT' && error.code !== 'ENOTDIR') {
        console.error('[demo-renderer] Cannot validate resource:', error.message);
      }
    }
    callback({ cancel: !permitted });
  });
  session.webRequest.onHeadersReceived((details, callback) => {
    callback({ responseHeaders: {
      ...details.responseHeaders,
      'Content-Security-Policy': [
        "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; " +
        "connect-src 'none'; font-src 'self'; form-action 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'"
      ]
    } });
  });
  session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  session.setPermissionCheckHandler(() => false);
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', event => event.preventDefault());
}

module.exports = { installRendererPolicy };
