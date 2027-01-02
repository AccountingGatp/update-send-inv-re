'use strict';

const crypto = require('node:crypto');
const http = require('./http');

const SCOPES = 'openid email https://www.googleapis.com/auth/gmail.readonly';
const MESSAGE_ID = /^[a-zA-Z0-9_-]{8,64}$/;

function refreshToken(req) {
  const saved = http.unsign(http.cookies(req).gatp_gmail);
  if (saved && saved.refreshToken && saved.sender === http.client().sender) return saved.refreshToken;
  const fromEnv = (process.env.GMAIL_REFRESH_TOKEN || '').trim();
  return fromEnv || '';
}

async function exchange(params) {
  const c = http.client();
  const result = await http.requestJson('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...params, client_id: c.id, client_secret: c.secret })
  });
  if (!result.response.ok || !result.data.access_token) {
    throw http.fail(401, 'Google authorization failed or expired. Connect Gmail again.');
  }
  return result.data;
}

async function account(access) {
  const result = await http.requestJson('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: 'Bearer ' + access }
  });
  if (!result.response.ok || !result.data.email || result.data.email_verified !== true) {
    throw http.fail(401, 'Unable to verify the Gmail account. Connect Gmail again.');
  }
  const email = result.data.email.toLowerCase();
  if (email !== http.client().sender) {
    throw http.fail(403, 'Connect ' + http.client().sender + '. A different Google account was selected.');
  }
  return email;
}

async function accessToken(req) {
  const refresh = refreshToken(req);
  if (!refresh) throw http.fail(401, 'Connect Gmail first.');
  const data = await exchange({ grant_type: 'refresh_token', refresh_token: refresh });
  await account(data.access_token);
  return data.access_token;
}

function authUrl(origin, state, verifier) {
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: http.client().id,
    redirect_uri: origin + '/api/oauth/callback',
    response_type: 'code',
    scope: SCOPES,
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    login_hint: http.client().sender,
    state,
    code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    code_challenge_method: 'S256'
  });
  return url.href;
}

function header(payload, name) {
  const found = (payload.headers || []).find(item => item.name.toLowerCase() === name.toLowerCase());
  return found ? found.value : '';
}

function decodeBase64(data) {
  if (!data) return '';
  return Buffer.from(data.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
}

function htmlToText(html) {
  return html
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|tr|h\d|li)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function collectParts(part, out) {
  if (!part) return;
  const mime = String(part.mimeType || '').toLowerCase();
  if (part.body && part.body.data && (mime.startsWith('text/plain') || mime.startsWith('text/html'))) {
    out.push({ mime, text: decodeBase64(part.body.data) });
  }
  (part.parts || []).forEach(child => collectParts(child, out));
}

function bodyText(payload) {
  const parts = [];
  collectParts(payload, parts);
  const plain = parts.find(part => part.mime === 'text/plain' && part.text.trim());
  if (plain) return plain.text.trim();
  const html = parts.find(part => part.mime === 'text/html' && part.text.trim());
  return html ? htmlToText(html.text) : '';
}

function summarize(message) {
  const payload = message.payload || {};
  return {
    id: message.id,
    threadId: message.threadId,
    from: header(payload, 'From'),
    subject: header(payload, 'Subject') || '(no subject)',
    date: header(payload, 'Date'),
    internalDate: Number(message.internalDate) || 0,
    snippet: message.snippet || '',
    unread: Array.isArray(message.labelIds) && message.labelIds.includes('UNREAD')
  };
}

async function gmail(token, path, search) {
  const url = new URL('https://gmail.googleapis.com/gmail/v1/users/me' + path);
  if (search) url.search = search.toString();
  const result = await http.requestJson(url, { headers: { Authorization: 'Bearer ' + token } });
  if (result.response.status === 401) throw http.fail(401, 'Gmail authorization expired. Connect Gmail again.');
  if (result.response.status === 403) {
    throw http.fail(403, 'Gmail refused read access. Reconnect and allow permission to view email. The older send-only token cannot read the mailbox.');
  }
  if (!result.response.ok) throw http.fail(502, 'Gmail request failed (HTTP ' + result.response.status + ').');
  return result.data;
}

async function mapPool(items, limit, worker) {
  const output = new Array(items.length);
  let cursor = 0;
  async function run() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      output[index] = await worker(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return output;
}

async function listMessages(token, query, pageToken) {
  const params = new URLSearchParams({ q: query + ' {RE1 "RE-1" "RE 1" "Real Estate 1" "Real Estate One" RealEstate1}', maxResults: '25' });
  if (pageToken) {
    if (!/^[\w\-]+$/.test(pageToken) || pageToken.length > 200) throw http.fail(400, 'Invalid page token.');
    params.set('pageToken', pageToken);
  }
  const listed = await gmail(token, '/messages', params);
  const ids = (listed.messages || []).map(item => item.id).filter(id => MESSAGE_ID.test(id));
  const views = await mapPool(ids, 6, id => fetchView(token, id));
  const messages = views.filter(isRE1).map(({body, ...summary}) => summary);
  messages.sort((a, b) => b.internalDate - a.internalDate);
  return { messages, nextPageToken: listed.nextPageToken || '' };
}

function isRE1({ subject, body }) {
  const current = body.split(/^(?:>+|On .+ wrote:|---+\s*Original Message|From:\s)/im)[0];
  const text = subject + '\n' + current;
  return /\b(?:RE[ -]?1|Real\s*Estate[ -]?(?:1|One))\b/i.test(text)
    && !/\b(?:RE|Real\s*Estate)[ -]?(?:0|[2-9]|\d{2,}|Two|Three|Four|Five|Six|Seven|Eight|Nine|Ten)\b/i.test(subject + '\n' + body);
}

async function readMessage(token, id) {
  const view = await fetchView(token, id);
  if (!isRE1(view)) throw http.fail(404, 'RE1 message unavailable.');
  return view;
}

async function fetchView(token, id) {
  if (!MESSAGE_ID.test(id || '')) throw http.fail(400, 'Invalid message.');
  const message = await gmail(token, '/messages/' + id, new URLSearchParams({ format: 'full' }));
  const view = summarize(message);
  view.body = bodyText(message.payload).slice(0, 50000);
  return view;
}

function fromJohn({ from }) {
  return /^(?:[^<>]*<john\.sonmez@gmail\.com>|john\.sonmez@gmail\.com)$/i.test(from.trim());
}

module.exports = {
  fromJohn,
  MESSAGE_ID, SCOPES, refreshToken, exchange, account, accessToken, authUrl,
  isRE1, bodyText, summarize, listMessages, readMessage
};
