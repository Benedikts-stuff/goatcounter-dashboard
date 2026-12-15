#!/usr/bin/env node
/**
 * @fileoverview goatcounter-dashboard: a bright, read-only tile dashboard for
 * a GoatCounter site. No dependencies (Node 18+).
 *
 *     node server.js    (settings from the environment, see README.md)
 *
 * The page and its script are static; their numbers come from /api/data,
 * which this server builds from GoatCounter's API with the API key. The key
 * stays here: the browser sees only the finished numbers. Who may see them:
 * whoever is logged in to GoatCounter on the same host (its session cookie is
 * checked with GoatCounter), or anyone the proxy in front lets through
 * (DASHBOARD_AUTH=none).
 */
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const gc = require('./lib/goatcounter.js');
const {build, window} = require('./lib/aggregate.js');
const demo = require('./lib/demo.js');

const env = process.env;
const CFG = {
  port: +(env.DASHBOARD_PORT || 8080),
  host: env.DASHBOARD_HOST || '127.0.0.1',
  url: env.GOATCOUNTER_URL || 'http://127.0.0.1:8081',
  // Empty: the Host the request came with (the dashboard shares
  // GoatCounter's host).
  vhost: env.GOATCOUNTER_HOST || '',
  key: env.GOATCOUNTER_API_KEY || '',
  keyFile: env.GOATCOUNTER_API_KEY_FILE || '',
  auth: (env.DASHBOARD_AUTH || 'goatcounter').toLowerCase(),
  base: (env.DASHBOARD_BASE || '').replace(/\/+$/, ''),
  title: env.DASHBOARD_TITLE || '',
  // Referrers from these count as direct.
  ownHosts: (env.DASHBOARD_OWN_HOSTS || '')
                .split(',')
                .map((h) => h.trim())
                .filter(Boolean),
  // Empty: the time zone of the GoatCounter account the key belongs to.
  tz: env.DASHBOARD_TZ || '',
  lang: (env.DASHBOARD_LANG || 'auto').toLowerCase(),
  cacheMs: 1000 * +(env.DASHBOARD_CACHE_SECONDS || 120),
  login: env.DASHBOARD_LOGIN_URL || '/user/new',
  gcLink: env.DASHBOARD_GOATCOUNTER_LINK || '/',
  demo: env.DASHBOARD_DEMO === '1' || env.DASHBOARD_DEMO === 'true',
};
if (!['goatcounter', 'none'].includes(CFG.auth)) {
  console.error('DASHBOARD_AUTH must be "goatcounter" or "none"');
  process.exit(2);
}
try {
  if (CFG.tz) new Intl.DateTimeFormat('en', {timeZone: CFG.tz});
} catch (e) {
  console.error('DASHBOARD_TZ is not a time zone: ' + CFG.tz);
  process.exit(2);
}
const RANGES = [7, 30, 90];

const api = gc.client({url: CFG.url});
const loggedIn = gc.sessionCheck({url: CFG.url});

// The API key: from the environment, or read from its file on each refresh
// (a key added later works without a restart).
function apiKey() {
  if (CFG.key) return CFG.key.trim();
  if (!CFG.keyFile) return '';
  try {
    return fs.readFileSync(CFG.keyFile, 'utf8').trim();
  } catch (e) {
    return '';
  }
}

// ---- The numbers, kept for a while per site and range; an old answer is
// served at once while a fresh one is fetched.
const cache = new Map();
// Per site: the site's settings, its time zone and the all-time total, kept
// for 10 minutes.
const shared = new Map();
const stamp = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');

// GoatCounter's answers for one site and range (demo data with
// DASHBOARD_DEMO), in the shape lib/aggregate.js build() takes.
async function fetchRaw(host, range, now) {
  if (CFG.demo) return demo.raw(now, range);
  const key = apiKey();
  if (!key) {
    const e = new Error('no API key');
    e.code = 'no_key';
    throw e;
  }
  const call = (p) => api(host, key, p);
  let s = shared.get(host);
  if (!s || s.until < now) {
    const sites = await call('sites').catch((e) => {
      if (e.status === 401 || e.status === 403) return null;
      throw e;
    });
    const list = (sites && sites.sites) || [];
    const site = list.find((x) => x.cname === host) || list[0] || null;
    const since =
        Date.parse((site && (site.first_hit_at || site.created_at)) || '') ||
        now - 3 * 365 * 86400e3;
    // The account's time zone: the API's hours are in it.
    const me = await call('me').catch(() => null);
    const zone =
        me && me.user && me.user.settings ? me.user.settings.timezone : '';
    const allTotal = await call(
        'stats/total?start=' +
        stamp(Math.min(since, now - 86400e3)).slice(0, 10) +
        'T00:00:00Z&end=' + stamp(now));
    s = {
      site,
      zone,
      allTotal: {total: allTotal.total || 0},
      until: now + 10 * 60e3,
    };
    shared.set(host, s);
  }
  const w = window(now, range);
  const r0 = stamp(now - range * 86400e3);
  const q = (p, extra) => p + '?start=' + r0 + '&end=' + w.end + (extra || '');
  const raw = {site: s.site, zone: s.zone, allTotal: s.allTotal};
  raw.total = await call('stats/total?start=' + w.start + '&end=' + w.end);
  raw.hits = await call(q('stats/hits', '&limit=20'));
  raw.toprefs = await call(q('stats/toprefs', '&limit=100'));
  for (const k
           of ['locations', 'browsers', 'systems', 'sizes', 'languages',
               'campaigns']) {
    raw[k] = await call(q('stats/' + k, '&limit=20'));
  }
  return raw;
}

// The cache entry for a site and range ({data, at, error}). Starts a refresh
// when the data is older than DASHBOARD_CACHE_SECONDS; waits only when there
// is no data yet.
function numbers(host, range) {
  const id = host + ' ' + range;
  let c = cache.get(id);
  const now = Date.now();
  const refresh = () => {
    c.pending =
        fetchRaw(host, range, Date.now())
            .then((raw) => {
              c.data = build(
                  raw,
                  {tz: CFG.tz, range, now: Date.now(), ownHosts: CFG.ownHosts});
              c.at = Date.now();
              c.error = null;
            })
            .catch((e) => {
              c.error = e;
              if (e.code !== 'no_key') {
                console.error('[dashboard] ' + (e.message || e));
              }
            })
            .finally(() => {
              c.pending = null;
            });
    return c.pending;
  };
  if (!c) {
    c = {data: null, at: 0, pending: null, error: null};
    cache.set(id, c);
  }
  if (!c.pending && (!c.data || now - c.at > CFG.cacheMs)) refresh();
  if (c.data) return Promise.resolve(c);
  return c.pending.then(() => c);
}

// ---- HTTP
const PUBLIC = path.join(__dirname, 'public');
const FILES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/app.js': 'app.js',
  '/app.css': 'app.css',
  '/favicon.svg': 'favicon.svg',
};
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
};
const files = {};
for (const [, f] of Object.entries(FILES)) {
  const body = fs.readFileSync(path.join(PUBLIC, f));
  files[f] = {
    body,
    type: TYPES[path.extname(f)],
    etag: '"' +
        crypto.createHash('sha1')
            .update(body)
            .digest('base64url')
            .slice(0, 16) +
        '"',
  };
}
const SECURITY = {
  'Content-Security-Policy':
      'default-src \'none\'; script-src \'self\'; style-src \'self\'; img-src \'self\' data:; connect-src \'self\'; base-uri \'none\'; form-action \'none\'; frame-ancestors \'none\'',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Resource-Policy': 'same-origin',
};

function send(res, status, headers, body) {
  res.writeHead(status, Object.assign({}, SECURITY, headers));
  res.end(body);
}
function sendJson(res, status, obj) {
  send(
      res, status, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
      JSON.stringify(obj));
}
const hostOf = (req) =>
    (CFG.vhost || String(req.headers.host || '').replace(/:\d+$/, ''))
        .toLowerCase();

function config(host, data) {
  return {
    title: CFG.title || (data && data.site && data.site.host) || host,
    lang: CFG.lang,
    login: CFG.login,
    goatcounter: CFG.gcLink,
    auth: CFG.auth,
    demo: CFG.demo,
  };
}

async function handle(req, res) {
  let p;
  try {
    p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch (e) {
    return send(res, 400, {'Content-Type': 'text/plain'}, 'bad request');
  }
  if (CFG.base && (p === CFG.base || p.startsWith(CFG.base + '/'))) {
    p = p.slice(CFG.base.length) || '/';
  }
  if (p === '/healthz') {
    return send(
        res, 200, {'Content-Type': 'text/plain', 'Cache-Control': 'no-store'},
        'ok');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return send(
        res, 405, {Allow: 'GET, HEAD', 'Content-Type': 'text/plain'},
        'method not allowed');
  }

  if (FILES[p]) {
    const f = files[FILES[p]];
    const h = {
      'Content-Type': f.type,
      'Cache-Control': 'no-cache',
      ETag: f.etag,
    };
    if (req.headers['if-none-match'] === f.etag) return send(res, 304, h);
    return send(res, 200, h, req.method === 'HEAD' ? undefined : f.body);
  }

  if (p === '/api/data') {
    const host = hostOf(req);
    if (CFG.auth === 'goatcounter' && !CFG.demo) {
      let ok = false;
      try {
        ok = await loggedIn(host, req.headers.cookie);
      } catch (e) {
        console.error('[dashboard] login check: ' + e.message);
        return sendJson(res, 502, {error: 'upstream', config: config(host)});
      }
      if (!ok) {
        return sendJson(res, 401, {error: 'login', config: config(host)});
      }
    }
    const q = new URL(req.url, 'http://x').searchParams;
    const range = RANGES.includes(+q.get('range')) ? +q.get('range') : 30;
    const c = await numbers(host, range);
    if (!c.data) {
      const e = c.error || {};
      if (e.code === 'no_key') {
        return sendJson(res, 503, {error: 'no_key', config: config(host)});
      }
      if (e.status === 401 || e.status === 403) {
        return sendJson(res, 503, {error: 'bad_key', config: config(host)});
      }
      return sendJson(res, 502, {error: 'upstream', config: config(host)});
    }
    return sendJson(
        res, 200,
        Object.assign(
            {
              config: config(host, c.data),
              age: Math.round((Date.now() - c.at) / 1000),
              stale: !!c.error,
            },
            c.data));
  }
  return send(res, 404, {'Content-Type': 'text/plain'}, 'not found');
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((e) => {
    console.error('[dashboard] ' + (e && e.stack || e));
    if (!res.headersSent) sendJson(res, 500, {error: 'internal'});
  });
});
server.listen(CFG.port, CFG.host, () => {
  console.log(
      '[dashboard] http://' + CFG.host + ':' + CFG.port + (CFG.base || '') +
      '/  auth=' + CFG.auth + ' tz=' + (CFG.tz || 'from GoatCounter') +
      (CFG.demo ? ' DEMO' : ' goatcounter=' + CFG.url));
});
const stop = () => server.close(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
