'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { installRendererPolicy } = require('../beta-renderer-policy');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dbs360-renderer-policy-'));
try {
  fs.writeFileSync(path.join(root, 'index.html'), 'demo');
  fs.writeFileSync(path.join(root, 'private.txt'), 'not a demo asset');
  const session = {
    webRequest: {
      onBeforeRequest: callback => { session.beforeRequest = callback; },
      onHeadersReceived: callback => { session.headersReceived = callback; }
    },
    setPermissionRequestHandler: callback => { session.permissionRequest = callback; },
    setPermissionCheckHandler: callback => { session.permissionCheck = callback; }
  };
  const contents = {
    setWindowOpenHandler: callback => { contents.windowOpen = callback; },
    on: (name, callback) => { contents[name] = callback; }
  };
  installRendererPolicy(session, contents, root);
  const permitted = (url, method = 'GET') => {
    let result;
    session.beforeRequest({ url, method }, response => { result = !response.cancel; });
    return result;
  };
  const index = pathToFileURL(path.join(root, 'index.html')).href;
  assert.equal(permitted(index), true);
  assert.equal(permitted(index, 'POST'), false);
  assert.equal(permitted(`${index}?x=1`), false);
  assert.equal(permitted(pathToFileURL(path.join(root, 'private.txt')).href), false);
  assert.equal(permitted('http://127.0.0.1:15001/'), false);
  assert.equal(permitted('https://example.test/'), false);
  assert.equal(permitted('data:text/html,test'), false);
  let headers;
  session.headersReceived({ responseHeaders: {} }, response => { headers = response.responseHeaders; });
  assert.match(headers['Content-Security-Policy'][0], /connect-src 'none'/);
  assert.equal(session.permissionCheck(), false);
  let permission;
  session.permissionRequest(null, 'camera', value => { permission = value; });
  assert.equal(permission, false);
  assert.deepEqual(contents.windowOpen(), { action: 'deny' });
  let cancelled = false;
  contents['will-navigate']({ preventDefault() { cancelled = true; } });
  assert.equal(cancelled, true);
  console.log('Demo renderer request and permission policy tests passed');
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
