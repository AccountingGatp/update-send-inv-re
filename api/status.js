'use strict';

const http = require('../lib/http');
const google = require('../lib/google');

module.exports = async function status(req, res) {
  if (req.method !== 'GET') return http.send(res, 405, { error: 'Method not allowed.' });
  const ready = http.configured();
  const locked = !!(process.env.ACCESS_PASSWORD || '') && !http.sessionOk(req);
  if (locked) {
    return http.send(res, 200, {
      configured: ready,
      locked: true,
      connected: false,
      sender: '',
      openai: !!(process.env.OPENAI_API_KEY || '').trim()
    });
  }
  return http.send(res, 200, {
    configured: ready,
    locked: false,
    connected: ready && !!google.refreshToken(req),
    sender: ready ? http.client().sender : '',
    openai: !!(process.env.OPENAI_API_KEY || '').trim()
  });
};
