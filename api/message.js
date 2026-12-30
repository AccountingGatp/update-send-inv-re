'use strict';

const http = require('../lib/http');
const google = require('../lib/google');

module.exports = async function message(req, res) {
  if (req.method !== 'GET') return http.send(res, 405, { error: 'Method not allowed.' });
  try {
    if (!http.guard(req, res)) return;
    if (!http.configured()) throw http.fail(400, 'Gmail is not configured.');
    const url = new URL(req.url, http.originOf(req));
    const token = await google.accessToken(req);
    return http.send(res, 200, await google.readMessage(token, url.searchParams.get('id') || ''));
  } catch (error) {
    return http.send(res, error.status || 500, { error: error.status ? error.message : 'Could not open that email.' });
  }
};
