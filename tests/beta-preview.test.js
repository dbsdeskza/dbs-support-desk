'use strict';

const assert = require('node:assert/strict');
const http = require('node:http');
const { createPreviewServer } = require('../scripts/beta-preview');

function request(port, path, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({
      host: '127.0.0.1', port, path, method: options.method || 'GET',
      headers: { Host: options.host || `127.0.0.1:${port}` }
    }, res => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', chunk => { body += chunk; });
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body }));
    });
    req.on('error', reject);
    req.end();
  });
}

async function main() {
  const server = createPreviewServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  try {
    const port = server.address().port;
    const page = await request(port, '/');
    assert.equal(page.status, 200);
    assert.match(page.headers['content-security-policy'], /connect-src 'none'/);
    assert.match(page.headers['content-security-policy'], /form-action 'none'/);
    assert.match(page.body, /Visual preview only/);
    assert.match(page.body, /widget\.css/);
    assert.doesNotMatch(page.body, /renderer\.js|cdn\.jsdelivr\.net|<script\s*>/);
    for (const resource of ['/preview.css', '/widget.css', '/preview.js', '/branding-ui.js', '/links-ui.js']) {
      assert.equal((await request(port, resource)).status, 200);
    }
    for (const resource of ['/main.js', '/agent.js', '/package.json', '/../../main.js', '/?file=main.js']) {
      assert.equal((await request(port, resource)).status, 404);
    }
    assert.equal((await request(port, '/', { method: 'POST' })).status, 405);
    assert.equal((await request(port, '/', { host: `example.test:${port}` })).status, 403);
  } finally {
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
  console.log('Isolated beta preview tests passed');
}

main().catch(error => { console.error(error); process.exitCode = 1; });
