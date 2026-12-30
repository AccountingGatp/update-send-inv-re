'use strict';

const http = require('../lib/http');

module.exports = async function disconnect(req, res) {
  if (req.method !== 'POST') return http.send(res, 405, { error: 'Method not allowed.' });
  if (!http.guard(req, res)) return;
  const secure = http.originOf(req).startsWith('https:');
  return http.send(res, 200, { ok: true }, { 'Set-Cookie': http.clearCookie('gatp_gmail', secure) });
};
