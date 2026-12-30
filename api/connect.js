'use strict';

const crypto = require('node:crypto');
const http = require('../lib/http');
const google = require('../lib/google');

module.exports = async function connect(req, res) {
  if (req.method !== 'POST') return http.send(res, 405, { error: 'Method not allowed.' });
  if (!http.guard(req, res)) return;
  if (!http.configured()) return http.send(res, 400, { error: 'Add the Gmail client id, secret, and mailbox to the environment, then redeploy.' });
  const origin = http.originOf(req);
  const state = crypto.randomBytes(32).toString('hex');
  const verifier = crypto.randomBytes(48).toString('base64url');
  const secure = origin.startsWith('https:');
  const pending = http.sign({ state, verifier, exp: Date.now() + 10 * 60 * 1000 });
  return http.send(res, 200, { url: google.authUrl(origin, state, verifier) }, {
    'Set-Cookie': http.cookie('gatp_oauth', pending, 600, secure)
  });
};
