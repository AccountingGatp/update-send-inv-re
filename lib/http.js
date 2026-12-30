'use strict';

const crypto = require('node:crypto');

const EMAIL = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

function send(res, status, body, extraHeaders) {
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  };
  res.writeHead(status, headers);
  res.end(JSON.stringify(body));
}

function redirect(res, location, extraHeaders) {
  res.writeHead(303, { Location: location, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer', ...extraHeaders });
  res.end();
}

function fail(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function originOf(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) throw fail(400, 'Missing host.');
  return proto + '://' + host;
}

function cookies(req) {
  const out = {};
  String(req.headers.cookie || '').split(';').forEach(part => {
    const index = part.indexOf('=');
    if (index > 0) out[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1).trim());
  });
  return out;
}

function secret() {
  const value = (process.env.COOKIE_SECRET || process.env.GMAIL_CLIENT_SECRET || '').trim();
  if (!value) throw fail(500, 'Set GMAIL_CLIENT_SECRET or COOKIE_SECRET before connecting Gmail.');
  return value;
}

function sign(payload) {
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const mac = crypto.createHmac('sha256', secret()).update(body).digest('base64url');
  return body + '.' + mac;
}

function unsign(value) {
  if (!value || !value.includes('.')) return null;
  const split = value.split('.');
  if (split.length !== 2) return null;
  const expected = crypto.createHmac('sha256', secret()).update(split[0]).digest('base64url');
  const left = Buffer.from(split[1]);
  const right = Buffer.from(expected);
  if (left.length !== right.length || !crypto.timingSafeEqual(left, right)) return null;
  try { return JSON.parse(Buffer.from(split[0], 'base64url').toString('utf8')); }
  catch { return null; }
}

function cookie(name, value, maxAge, secure) {
  const parts = [
    name + '=' + encodeURIComponent(value),
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=' + maxAge
  ];
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function clearCookie(name, secure) {
  return cookie(name, '', 0, secure);
}

async function readJson(req, limit = 200000) {
  // Vercel can parse JSON before invoking the handler. Local requests are streams.
  if (req.body != null) {
    const raw = typeof req.body === "string" || Buffer.isBuffer(req.body)
      ? req.body : JSON.stringify(req.body);
    if (Buffer.byteLength(raw) > limit) throw fail(413, "Request too large.");
    try { return JSON.parse(raw); }
    catch { throw fail(400, "Invalid JSON request."); }
  }
  const chunks = [];
  let length = 0;
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) throw fail(413, 'Request too large.');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw fail(400, 'Invalid JSON request.'); }
}

function client() {
  return {
    id: (process.env.GMAIL_CLIENT_ID || '').trim(),
    secret: (process.env.GMAIL_CLIENT_SECRET || '').trim(),
    sender: (process.env.GMAIL_SENDER_EMAIL || '').trim().toLowerCase()
  };
}

function configured() {
  const c = client();
  return !!(c.id && c.secret && EMAIL.test(c.sender));
}

function passwordEqual(input, expected) {
  const left = crypto.createHash('sha256').update(String(input)).digest();
  const right = crypto.createHash('sha256').update(String(expected)).digest();
  return crypto.timingSafeEqual(left, right);
}

function sessionOk(req) {
  const expected = process.env.ACCESS_PASSWORD || '';
  if (!expected) return true;
  const session = unsign(cookies(req).gatp_session);
  return !!(session && session.ok === true && Number(session.exp) > Date.now());
}

function guard(req, res) {
  if (sessionOk(req)) return true;
  send(res, 401, { error: 'Sign in required.', locked: true });
  return false;
}

function validDay(value) {
  if (!DAY.test(value || '')) return false;
  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function addDays(iso, days) {
  const [year, month, day] = iso.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function rangeQuery(from, to, scope, fromAddress) {
  if (!validDay(from) || !validDay(to) || from > to) throw fail(400, 'Choose a valid date range.');
  const span = (Date.parse(to + 'T00:00:00Z') - Date.parse(from + 'T00:00:00Z')) / 86400000;
  if (span > 92) throw fail(400, 'Choose a range of 92 days or fewer.');
  const parts = ['after:' + addDays(from, -1).replace(/-/g, '/'), 'before:' + addDays(to, 1).replace(/-/g, '/')];
  if (scope !== 'all') parts.push('in:inbox');
  if (fromAddress) {
    const address = String(fromAddress).trim().toLowerCase();
    if (!EMAIL.test(address)) throw fail(400, 'Enter a valid From address or leave it blank.');
    parts.push('from:' + address);
  }
  return parts.join(' ');
}

async function requestJson(url, options, timeout = 20000) {
  let response;
  try { response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) }); }
  catch { throw fail(502, 'The upstream service did not respond. Try again.'); }
  let data = {};
  try { data = await response.json(); } catch { data = {}; }
  return { response, data };
}

module.exports = {
  EMAIL, send, redirect, fail, originOf, cookies, sign, unsign, cookie, clearCookie,
  readJson, client, configured, passwordEqual, sessionOk, guard, validDay, addDays,
  rangeQuery, requestJson
};
