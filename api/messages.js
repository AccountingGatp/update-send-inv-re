'use strict';

const http = require('../lib/http');
const google = require('../lib/google');

module.exports = async function messages(req, res) {
  if (req.method !== 'GET') return http.send(res, 405, { error: 'Method not allowed.' });
  try {
    if (!http.guard(req, res)) return;
    if (!http.configured()) throw http.fail(400, 'Gmail is not configured.');
    const url = new URL(req.url, http.originOf(req));
    let query = http.rangeQuery(
      url.searchParams.get('from'),
      url.searchParams.get('to'),
      url.searchParams.get('scope') === 'all' ? 'all' : 'inbox',
      url.searchParams.get('fromAddress') || ''
    );
    const monthStart = Number(url.searchParams.get('start'));
    const monthEnd = Number(url.searchParams.get('end'));
    if (monthStart || monthEnd) {
      if (!Number.isSafeInteger(monthStart) || !Number.isSafeInteger(monthEnd) ||
          monthStart <= 0 || monthEnd <= monthStart || monthEnd - monthStart > 32 * 86400000) {
        throw http.fail(400, 'Invalid month.');
      }
      query = 'after:' + (Math.floor(monthStart / 1000) - 1) + ' before:' + Math.ceil(monthEnd / 1000)
        + ' from:john.sonmez@gmail.com';
    }
    const token = await google.accessToken(req);
    const page = await google.listMessages(token, query, url.searchParams.get('pageToken') || '');
    if (monthStart) page.messages = page.messages.filter(m => google.fromJohn(m)
      && m.internalDate >= monthStart && m.internalDate < monthEnd);
    return http.send(res, 200, page);
  } catch (error) {
    return http.send(res, error.status || 500, { error: error.status ? error.message : 'Could not load mail.' });
  }
};
