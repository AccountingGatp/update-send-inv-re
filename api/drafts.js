'use strict';

const http = require('../lib/http');
const google = require('../lib/google');
const { extract, prompt, schema } = require('../lib/drafts');

module.exports = async (req, res) => {
  if (req.method !== 'POST') return http.send(res, 405, { error: 'Use POST.' });
  try {
    if (!http.guard(req, res)) return;
    const { id } = req.body ?? await http.readJson(req);
    if (typeof id !== 'string' || !google.MESSAGE_ID.test(id)) throw http.fail(400, 'Select an email.');
    const key = process.env.OPENAI_API_KEY;
    if (!key) throw http.fail(400, 'OpenAI is not configured.');
    const message = await google.readMessage(await google.accessToken(req), id);
    if (!message.body) throw http.fail(400, 'No readable email body.');
    const { response, data } = await http.requestJson('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.OPENAI_MODEL || 'gpt-4o-mini',
        temperature: 0,
        response_format: { type: 'json_schema', json_schema: { name: 'invoice_drafts', strict: true, schema } },
        messages: [{ role: 'system', content: prompt }, { role: 'user', content: message.body }]
      })
    }, 50000);
    if (!response.ok) throw http.fail(502, 'OpenAI extraction failed (HTTP ' + response.status + ').');
    const drafts = extract(message.body, JSON.parse(data.choices[0].message.content));
    if (!drafts.length) throw http.fail(422, 'No supported invoice details found.');
    http.send(res, 200, { drafts });
  } catch (error) {
    http.send(res, error.status || 502, { error: error.status ? error.message : 'Could not extract invoice details.' });
  }
};
