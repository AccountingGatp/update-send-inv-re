'use strict';

const http = require('../lib/http');
const google = require('../lib/google');

const SYSTEM = [
  'You are an accounting assistant for GATP. Decide whether each email means the business should create a new invoice.',
  'Set needsNewInvoice to true only when the email says a charge, rate, fee, rent, price, retainer, salary, or other billed amount will increase, decrease, or otherwise change, or that a new charge will begin, from a stated date or period.',
  'Matching wording includes phrases such as "there will be an increase in rent from January 8" and similar notices of a new amount effective on a date.',
  'Do not flag newsletters, general discussion, requests for an invoice that already exists, payment receipts, or messages that only say an invoice was paid.',
  'Return JSON with this shape: {"summary":"one or two sentences","decisions":[{"id":"email id","needsNewInvoice":false,"confidence":"high","effectiveDate":"","change":"","reason":"","excerpt":""}]}.',
  'confidence must be high, medium, or low. effectiveDate must be YYYY-MM-DD or an empty string. Include every supplied email id exactly once. Base the decision only on the supplied text.'
].join(' ');

function clip(value, max) {
  const text = String(value || '').replace(/\s+/g, ' ').trim();
  return text.length > max ? text.slice(0, max - 1) + '…' : text;
}

module.exports = async function analyze(req, res) {
  if (req.method !== 'POST') return http.send(res, 405, { error: 'Method not allowed.' });
  try {
    if (!http.guard(req, res)) return;
    if (!http.configured()) throw http.fail(400, 'Gmail is not configured.');
    const key = (process.env.OPENAI_API_KEY || '').trim();
    if (!key) throw http.fail(400, 'Add OPENAI_API_KEY to the environment, then redeploy.');
    const body = await http.readJson(req);
    const ids = Array.isArray(body.ids) ? [...new Set(body.ids.map(String))] : [];
    if (!ids.length || ids.length > 25 || ids.some(id => !google.MESSAGE_ID.test(id))) {
      throw http.fail(400, 'Load mail first. Up to 25 messages can be reviewed at a time.');
    }
    const token = await google.accessToken(req);
    const emails = new Array(ids.length);
    let cursor = 0;
    async function readNext() {
      while (cursor < ids.length) {
        const index = cursor;
        cursor += 1;
        const message = await google.readMessage(token, ids[index]);
        emails[index] = {
          id: message.id,
          from: clip(message.from, 200),
          subject: clip(message.subject, 240),
          date: clip(message.date, 80),
          body: (message.body || message.snippet || '').slice(0, 6000)
        };
      }
    }
    await Promise.all(Array.from({ length: Math.min(4, ids.length) }, readNext));
    const result = await http.requestJson('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: (process.env.OPENAI_MODEL || 'gpt-4o-mini').trim(),
        temperature: 0.1,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: JSON.stringify({ emails }) }
        ]
      })
    }, 50000);
    if (result.response.status === 401) throw http.fail(401, 'OpenAI rejected the API key.');
    if (!result.response.ok) throw http.fail(502, 'OpenAI request failed (HTTP ' + result.response.status + ').');
    const content = result.data.choices && result.data.choices[0] && result.data.choices[0].message && result.data.choices[0].message.content;
    let parsed;
    try { parsed = JSON.parse(content || ''); }
    catch { throw http.fail(502, 'OpenAI did not return a readable decision.'); }
    const byId = new Map((Array.isArray(parsed.decisions) ? parsed.decisions : []).map(item => [String(item.id), item]));
    const decisions = emails.map(email => {
      const item = byId.get(email.id) || {};
      const confidence = ['high', 'medium', 'low'].includes(item.confidence) ? item.confidence : 'low';
      const effectiveDate = /^\d{4}-\d{2}-\d{2}$/.test(item.effectiveDate || '') ? item.effectiveDate : '';
      return {
        id: email.id,
        from: email.from,
        subject: email.subject,
        date: email.date,
        needsNewInvoice: item.needsNewInvoice === true,
        confidence,
        effectiveDate,
        change: clip(item.change, 180),
        reason: clip(item.reason, 500),
        excerpt: clip(item.excerpt, 280)
      };
    });
    const needed = decisions.filter(item => item.needsNewInvoice).length;
    return http.send(res, 200, {
      summary: clip(parsed.summary, 500) || (needed ? needed + ' email' + (needed === 1 ? '' : 's') + ' look like they need a new invoice.' : 'No new invoice is indicated in this set.'),
      reviewed: decisions.length,
      needed,
      decisions
    });
  } catch (error) {
    return http.send(res, error.status || 500, { error: error.status ? error.message : 'Invoice review failed.' });
  }
};
