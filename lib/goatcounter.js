/**
 * @fileoverview The GoatCounter side: the API client (with GoatCounter's rate
 * limit in mind) and the login check.
 *
 * Everything here runs on the server; the API key never leaves this process.
 */
'use strict';
const http = require('http');
const https = require('https');

/**
 * Sends one HTTP GET to GoatCounter. Never follows redirects.
 * @param {string} base The base URL, e.g. 'http://127.0.0.1:8081'.
 * @param {string} path The path (and query) to request.
 * @param {!Object<string, string>} headers The request headers.
 * @param {number=} timeoutMs Time out [ms]; defaults to 15000.
 * @return {!Promise<{status: number, headers: !Object, body: string}>}
 */
function get(base, path, headers, timeoutMs) {
  return new Promise((resolve, reject) => {
    const u = new URL(path, base);
    const mod = u.protocol === 'https:' ? https : http;
    const req = mod.request(
        u, {method: 'GET', headers, timeout: timeoutMs || 15000}, (res) => {
          const parts = [];
          res.on('data', (c) => parts.push(c));
          res.on('end', () => resolve({
                          status: res.statusCode,
                          headers: res.headers,
                          body: Buffer.concat(parts).toString('utf8'),
                        }));
          res.on('error', reject);
        });
    req.on(
        'timeout',
        () => req.destroy(new Error('GoatCounter did not answer in time')));
    req.on('error', reject);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Makes the API client. GoatCounter allows a few API requests a second per
 * key, so requests go out one after the other with a small gap, and a 429
 * ("rate limited exceeded; try again in 612ms") waits as long as it says and
 * tries again.
 * @param {{url: string, gapMs: (number|undefined),
 *     retries: (number|undefined)}} opts GoatCounter's base URL, the gap
 *     between requests [ms] (default 280) and the retries after a 429
 *     (default 4).
 * @return {function(string, string, string): !Promise<*>} api(host, key,
 *     path): the parsed JSON of /api/v0/<path> for the site at Host `host`
 *     with API key `key`; rejects with an Error carrying `status` on any
 *     other answer than 200.
 */
function client(opts) {
  const {url, gapMs = 280, retries = 4} = opts;
  let chain = Promise.resolve();
  let last = 0;
  async function once(host, key, path) {
    for (let attempt = 0;; attempt++) {
      const wait = last + gapMs - Date.now();
      if (wait > 0) await sleep(wait);
      last = Date.now();
      const r = await get(url, '/api/v0/' + path, {
        Host: host,
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      });
      if (r.status === 429 && attempt < retries) {
        const m = /try again in ([\d.]+)(ms|s)/.exec(r.body);
        await sleep(
            m ? Math.ceil(parseFloat(m[1]) * (m[2] === 's' ? 1000 : 1)) + 50 :
                1000);
        continue;
      }
      if (r.status !== 200) {
        const e = new Error(
            'GoatCounter API ' + path.split('?')[0] + ': HTTP ' + r.status);
        e.status = r.status;
        throw e;
      }
      return JSON.parse(r.body);
    }
  }
  // Queued: one request at a time across the whole process.
  return function api(host, key, path) {
    const p = chain.then(() => once(host, key, path));
    chain = p.catch(() => {});
    return p;
  };
}

/**
 * Makes the check whether a browser is logged in to GoatCounter. Its session
 * cookie ("key", set by GoatCounter on the same host) is shown to a page that
 * needs a login: 200 = logged in, a redirect to /user/new = not. Answers are
 * remembered per cookie (a minute by default; a "no" for only 5 seconds).
 * @param {{url: string, path: (string|undefined),
 *     ttlMs: (number|undefined)}} opts GoatCounter's base URL, the page that
 *     needs a login (default '/settings/main') and how long a "yes" is
 *     remembered [ms] (default 60000).
 * @return {function(string, (string|undefined)): !Promise<boolean>}
 *     loggedIn(host, cookieHeader): whether the request's Cookie header
 *     carries a valid GoatCounter session for that host.
 */
function sessionCheck(opts) {
  const {url, path = '/settings/main', ttlMs = 60000} = opts;
  const seen = new Map();
  return async function loggedIn(host, cookieHeader) {
    const m = /(?:^|;\s*)key=([^;\s]+)/.exec(cookieHeader || '');
    if (!m) return false;
    const id = host + ' ' + m[1];
    const hit = seen.get(id);
    if (hit && hit.until > Date.now()) return hit.ok;
    const r = await get(url, path, {Host: host, Cookie: 'key=' + m[1]}, 8000);
    const ok = r.status === 200;
    if (seen.size > 500) seen.clear();
    seen.set(id, {ok, until: Date.now() + (ok ? ttlMs : 5000)});
    return ok;
  };
}

module.exports = {
  get,
  client,
  sessionCheck,
};
