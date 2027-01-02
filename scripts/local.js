'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

function loadEnv(file) {
  let text;
  try { text = fs.readFileSync(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return; throw error; }
  for (const line of text.split(/\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const index = trimmed.indexOf('=');
    if (index < 1) continue;
    const key = trimmed.slice(0, index).trim();
    let value = trimmed.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!String(process.env[key] || '').trim()) process.env[key] = value;
  }
}

loadEnv(path.join(__dirname, '../.env'));

const root = path.join(__dirname, '../public');
const port = Number(process.env.PORT) || 3000;
const types = { '.mjs': 'text/javascript', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
const routes = {
  '/api/compare': require('../api/compare'),
  '/api/status': require('../api/status'),
  '/api/login': require('../api/login'),
  '/api/connect': require('../api/connect'),
  '/api/oauth/callback': require('../api/oauth/callback'),
  '/api/disconnect': require('../api/disconnect'),
  '/api/messages': require('../api/messages'),
  '/api/message': require('../api/message'),
  '/api/drafts': require('../api/drafts'),
  '/api/analyze': require('../api/analyze')
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost:' + port);
  const handler = routes[url.pathname];
  if (handler) {
    try { await handler(req, res); }
    catch (error) {
      if (!res.headersSent) {
        res.writeHead(error.status || 500, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify({ error: error.status ? error.message : 'Local server error.' }));
      }
    }
    return;
  }
  const file = path.normalize(path.join(root, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(root) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found.');
    return;
  }
  res.writeHead(200, {
    'Content-Type': types[path.extname(file)] || 'application/octet-stream',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
  });
  fs.createReadStream(file).pipe(res);
});

server.listen(port, () => {
  console.log('GATP invoice mail: http://localhost:' + port);
  console.log('Google redirect URI: http://localhost:' + port + '/api/oauth/callback');
});
