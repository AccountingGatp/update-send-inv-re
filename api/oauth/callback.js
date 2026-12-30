'use strict';

const http = require('../../lib/http');
const google = require('../../lib/google');

module.exports = async function callback(req, res) {
  if (req.method !== 'GET') return http.send(res, 405, { error: 'Method not allowed.' });
  const origin = http.originOf(req);
  const secure = origin.startsWith('https:');
  const url = new URL(req.url, origin);
  const pending = http.unsign(http.cookies(req).gatp_oauth);
  const clear = http.clearCookie('gatp_oauth', secure);
  const go = (code) => http.redirect(res, '/?auth=' + code, { 'Set-Cookie': clear });
  if (!pending || Number(pending.exp) < Date.now() || url.searchParams.get('state') !== pending.state) return go('invalid');
  if (url.searchParams.has('error') || !url.searchParams.get('code')) return go('denied');
  try {
    const data = await google.exchange({
      code: url.searchParams.get('code'),
      grant_type: 'authorization_code',
      redirect_uri: origin + '/api/oauth/callback',
      code_verifier: pending.verifier
    });
    await google.account(data.access_token);
    if (!data.refresh_token) return go('no_token');
    const saved = http.sign({ refreshToken: data.refresh_token, sender: http.client().sender });
    res.writeHead(303, {
      Location: '/?auth=success',
      'Cache-Control': 'no-store',
      'Set-Cookie': [clear, http.cookie('gatp_gmail', saved, 180 * 24 * 60 * 60, secure)]
    });
    res.end();
  } catch (error) {
    return go(error.status === 403 ? 'wrong_account' : 'failed');
  }
};
