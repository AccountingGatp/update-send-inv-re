'use strict';

const http = require('../lib/http');

module.exports = async function login(req, res) {
  if (req.method !== 'POST') return http.send(res, 405, { error: 'Method not allowed.' });
  try {
  const expected = process.env.ACCESS_PASSWORD || '';
  if (!expected) return http.send(res, 200, { ok: true });
  const body = await http.readJson(req, 4000);
  if (!http.passwordEqual(body.password || '', expected)) {
    return http.send(res, 401, { error: 'That passphrase is not correct.', locked: true });
  }
  const secure = http.originOf(req).startsWith('https:');
  const token = http.sign({ ok: true, exp: Date.now() + 12 * 60 * 60 * 1000 });
  return http.send(res, 200, { ok: true }, { 'Set-Cookie': http.cookie('gatp_session', token, 12 * 60 * 60, secure) });
  } catch (error) {
    return http.send(res, error.status || 500, { error: error.status ? error.message : 'Could not sign in.' });
  }
};
