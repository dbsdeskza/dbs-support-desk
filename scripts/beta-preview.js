'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const host = '127.0.0.1';
const port = 18790;
const csp = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
  "img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'";

const css = fs.readFileSync(path.join(root, 'beta-local.css'), 'utf8');

function documentHtml() {
  const file = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  if (!file.includes('<div class="container-fluid widget-container">') || !file.includes('</body>') ||
      !file.includes('<link rel="stylesheet" href="widget.css">')) {
    throw new Error('Widget markup changed; update the preview before starting it.');
  }
  const banner = `<div class="preview-notice" role="note">
    <strong>Visual preview only · fictional data</strong>
    No tickets, device links, external services or remote software are used.
    <label for="preview-profile" class="d-block mt-1">Example organisation</label>
    <select id="preview-profile" class="form-select form-select-sm">
      <option value="dbs">DBS example</option>
      <option value="partner">Example partner</option>
      <option value="customer">Example customer override</option>
    </select>
  </div>`;
  return file
    .replace(/<link\b[^>]*href="https?:[^"]*"[^>]*>/gi, '')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, '')
    .replace('<link rel="stylesheet" href="widget.css">',
      '<link rel="stylesheet" href="/preview.css"><link rel="stylesheet" href="/widget.css">')
    .replace('<div class="container-fluid widget-container">',
      `<div class="container-fluid widget-container">${banner}`)
    .replace('</body>', '<script src="/branding-ui.js"></script><script src="/links-ui.js"></script><script src="/preview.js"></script></body>');
}

function wrappedModule(file, name) {
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  return `(function(){const module={exports:{}};\n${source}\nwindow.${name}=module.exports;})();`;
}

function createPreviewServer() {
  const server = http.createServer((req, res) => {
    const address = server.address();
    const expectedHost = `${host}:${address.port}`;
    if (req.headers.host !== expectedHost) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Invalid preview host.');
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8', Allow: 'GET, HEAD' });
      return res.end('Method not allowed.');
    }
    try {
      let body;
      let type;
      switch (req.url) {
        case '/': body = documentHtml(); type = 'text/html'; break;
        case '/preview.css': body = css; type = 'text/css'; break;
        case '/widget.css':
          body = fs.readFileSync(path.join(root, 'widget.css'), 'utf8');
          type = 'text/css'; break;
        case '/preview.js':
          body = fs.readFileSync(path.join(__dirname, 'beta-preview-client.js'), 'utf8');
          type = 'text/javascript'; break;
        case '/branding-ui.js':
          body = wrappedModule('support-branding-ui.js', 'previewBranding');
          type = 'text/javascript'; break;
        case '/links-ui.js':
          body = wrappedModule('support-links-ui.js', 'previewLinks');
          type = 'text/javascript'; break;
        default:
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          return res.end('Not found.');
      }
      res.writeHead(200, {
        'Content-Type': `${type}; charset=utf-8`,
        'Content-Security-Policy': csp,
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        'Cache-Control': 'no-store'
      });
      return res.end(req.method === 'HEAD' ? undefined : body);
    } catch (error) {
      console.error('[beta-preview]', error.message);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Preview unavailable. See the server log.');
    }
  });
  return server;
}

if (require.main === module) {
  const server = createPreviewServer();
  server.on('error', error => { console.error(`[beta-preview] ${error.message}`); process.exitCode = 1; });
  server.listen(port, host, () => console.log(`Visual preview: http://${host}:${port}/`));
}

module.exports = { createPreviewServer, documentHtml, css, wrappedModule };
