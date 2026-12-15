/**
 * @fileoverview goatcounter-dashboard tests: the server against a made-up
 * GoatCounter, end to end over HTTP, plus the number crunching.
 *
 *     node test/test.js        exits with 1 if a test fails
 *
 * Checked: no login -> 401 and no API call; GoatCounter's session cookie ->
 * the numbers; the key never reaches the browser and the cookie never reaches
 * the API; a 429 is waited out; answers are cached; the account's time zone
 * moves hours into the right day; referrers grouped by host; the base path;
 * the static files with their security headers; nothing else is served; no
 * key -> 503; DASHBOARD_AUTH=none; the demo mode.
 */
'use strict';
const assert = require('node:assert');
const http = require('http');
const path = require('path');
const {spawn} = require('child_process');
const agg = require('../lib/aggregate.js');

const KEY = 'test-key-' +
    'x'.repeat(30);
const GOOD = 'good-session';
// Every request the fake GoatCounter saw.
const calls = [];
// rateOnce: answer the first stats/browsers with a 429. zone: the account's
// time zone as GoatCounter writes it.
let rateOnce = true;
let zone = 'DE.Europe/Berlin';

// A GoatCounter that knows one site (stats.test), one session and one key.
const gc = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  calls.push({
    path: u.pathname,
    auth: req.headers.authorization || '',
    cookie: req.headers.cookie || '',
    host: req.headers.host,
  });
  const json = (s, o) => {
    res.writeHead(s, {'Content-Type': 'application/json'});
    res.end(JSON.stringify(o));
  };
  if (u.pathname === '/settings/main') {
    if ((req.headers.cookie || '') === 'key=' + GOOD &&
        req.headers.host === 'stats.test') {
      res.writeHead(200);
      return res.end('<html>settings</html>');
    }
    res.writeHead(303, {Location: '/user/new'});
    return res.end();
  }
  if (!u.pathname.startsWith('/api/v0/')) {
    res.writeHead(404);
    return res.end();
  }
  if (req.headers.authorization !== 'Bearer ' + KEY) {
    return json(401, {error: 'no'});
  }
  const p = u.pathname.slice(8);
  if (p === 'stats/browsers' && rateOnce) {
    rateOnce = false;
    res.writeHead(429);
    return res.end('rate limited exceeded; try again in 120ms');
  }
  if (p === 'sites') {
    return json(200, {
      sites: [{
        id: 1,
        cname: 'stats.test',
        first_hit_at: '2026-09-01T00:00:00Z',
        setttings: {data_retention: 0},
      }],
    });
  }
  if (p === 'me') return json(200, {user: {id: 1, settings: {timezone: zone}}});
  if (p === 'stats/total') {
    if (u.searchParams.get('start').startsWith('2026-09-01')) {
      return json(200, {total: 12345, stats: []});
    }
    // Yesterday 23:00 in the account's zone (Europe/Berlin): 5 visitors;
    // today 00:00 and 01:00: 2 and 3.
    const now = Date.now();
    const d = (ms) =>
        new Date(ms).toLocaleDateString('en-CA', {timeZone: 'Europe/Berlin'});
    const today = d(now);
    const yest = d(now - 86400e3);
    const h1 = new Array(24).fill(0);
    h1[23] = 5;
    const h2 = new Array(24).fill(0);
    h2[0] = 2;
    h2[1] = 3;
    return json(200, {
      total: 10,
      stats: [
        {day: yest, hourly: h1, daily: 5},
        {day: today, hourly: h2, daily: 5},
      ],
    });
  }
  if (p === 'stats/hits') {
    return json(200, {
      hits: [
        {path_id: 1, path: '/', title: 'Home', count: 9},
        {path_id: 2, path: 'click', event: true, count: 2},
      ],
      more: false,
    });
  }
  if (p === 'stats/toprefs') {
    return json(200, {
      stats: [
        {name: '', count: 4},
        {name: 'https://www.reddit.com/r/a', count: 3},
        {name: 'https://old.reddit.com/r/b', count: 2},
        {name: 'https://news.ycombinator.com/', count: 1},
        {name: '<img src=x onerror=alert(1)>', count: 1},
      ],
    });
  }
  if (p === 'stats/locations') {
    return json(200, {
      stats: [
        {id: 'DE', name: 'Germany', count: 7},
        {id: 'US', name: 'United States', count: 3},
      ],
    });
  }
  if (p === 'stats/sizes') {
    return json(200, {
      stats: [
        {id: 'phone', name: '', count: 4},
        {id: 'desktop', name: '', count: 6},
        {id: 'unknown', name: '', count: 0},
      ],
    });
  }
  if (p === 'stats/languages') {
    return json(
        200, {stats: [{id: '(unknown)', name: '(unknown)', count: 10}]});
  }
  if (p.startsWith('stats/')) {
    return json(200, {
      stats: [{id: 'A', name: 'A', count: 6}, {id: 'B', name: 'B', count: 4}],
    });
  }
  return json(404, {});
});

// Every server started; all are killed at the end.
const procs = [];
// Starts server.js on a random port with env; resolves once it listens.
function start(env) {
  return new Promise((resolve, reject) => {
    const port = 18900 + Math.floor(Math.random() * 900);
    const p =
        spawn(process.execPath, [path.join(__dirname, '..', 'server.js')], {
          env: Object.assign(
              {PATH: process.env.PATH, DASHBOARD_PORT: String(port)}, env),
          stdio: ['ignore', 'pipe', 'pipe'],
        });
    procs.push(p);
    let out = '';
    p.stdout.on('data', (c) => {
      out += c;
      if (out.includes('[dashboard] http')) {
        resolve({base: 'http://127.0.0.1:' + port, out: () => out});
      }
    });
    p.stderr.on('data', (c) => {
      out += c;
    });
    p.on('exit', (c) => reject(new Error('exited ' + c + ': ' + out)));
  });
}
// A GET with Host stats.test unless headers say otherwise.
function get(base, p, headers) {
  return new Promise((resolve, reject) => {
    http.get(
            base + p, {headers: Object.assign({Host: 'stats.test'}, headers)},
            (res) => {
              let b = '';
              res.on('data', (c) => (b += c));
              res.on(
                  'end',
                  () => resolve(
                      {status: res.statusCode, h: res.headers, text: b}));
            })
        .on('error', reject);
  });
}

// The tests by name. Each gets the main server (base path /dashboard);
// the last ones start their own.
const T = {
  'the numbers: hours moved into local days, weeks from Monday, refs by host':
      () => {
        const st = [{
          day: '2026-12-10',
          hourly: Object.assign(new Array(24).fill(0), {23: 5, 0: 2}),
        }];
        assert.deepStrictEqual(
            [...agg.bucket(st, 'Europe/Berlin', 'UTC').days],
            [['2026-12-10', 2], ['2026-12-11', 5]]);
        assert.deepStrictEqual(
            [...agg.bucket(st, 'Europe/Berlin', 'Europe/Berlin').days],
            [['2026-12-10', 7]]);
        assert.deepStrictEqual(
            [...agg.bucket(st, 'UTC', 'Europe/Berlin').days],
            [['2026-12-09', 2], ['2026-12-10', 5]]);
        assert.strictEqual(agg.gcZone('DE.Europe/Berlin'), 'Europe/Berlin');
        assert.strictEqual(agg.gcZone('.UTC'), 'UTC');
        assert.strictEqual(agg.gcZone('XX.Not/AZone'), 'UTC');
        assert.strictEqual(
            agg.refHost('https://old.reddit.com/r/x'), 'reddit.com');
        assert.strictEqual(agg.refHost('https://www.google.de/'), 'google');
        assert.strictEqual(agg.refHost('Hacker News'), 'Hacker News');
        assert(
            agg.ownRef('https://apex.example.com/x', ['example.com']) &&
            agg.ownRef('apex.example.com', ['apex.example.com']));
        assert(
            !agg.ownRef('https://notexample.com/', ['example.com']) &&
            !agg.ownRef('https://reddit.com/', []));
        const own = agg.build(
            {
              total: {stats: []},
              toprefs: {
                stats: [
                  {name: '', count: 1},
                  {name: 'https://game.example.com/impressum.html', count: 2},
                  {name: 'https://www.reddit.com/r/a', count: 3},
                ],
              },
            },
            {
              range: 7,
              now: Date.now(),
              tz: 'UTC',
              ownHosts: ['game.example.com'],
            });
        assert.strictEqual(own.refs.direct, 3, 'own host counted as direct');
        assert.deepStrictEqual(
            own.refs.rows.map((x) => x.name), ['reddit.com']);
        // Wednesday 2026-12-16, 10:00 in Berlin: the week began on Monday the
        // 14th.
        const now = Date.parse('2026-12-16T09:00:00Z');
        const days = [
          '2026-12-07',
          '2026-12-08',
          '2026-12-14',
          '2026-12-15',
        ].map((day) => ({
                day,
                hourly: Object.assign(new Array(24).fill(0), {12: 10}),
              }));
        const d = agg.build(
            {
              total: {stats: days},
              allTotal: {total: 99},
              zone: 'DE.Europe/Berlin',
            },
            {range: 7, now});
        assert.strictEqual(d.tz, 'Europe/Berlin');
        assert.strictEqual(d.kpi.week, 20, 'Mon + Tue');
        assert.strictEqual(
            d.kpi.lastWeek, 20,
            'Mon + Tue + Wed of the week before (Wed had none)');
        assert.strictEqual(d.kpi.today, 0);
        assert.strictEqual(d.series.length, 7);
        assert.strictEqual(d.series[6].day, '2026-12-16');
        assert.strictEqual(d.kpi.total, 99);
      },
  'no login: 401, and GoatCounter API not asked': async (s) => {
    const n = calls.length;
    for (const c of [undefined, 'key=nonsense', 'other=1']) {
      const r = await get(s.base, '/dashboard/api/data', c ? {Cookie: c} : {});
      assert.strictEqual(r.status, 401, String(c));
      assert.strictEqual(JSON.parse(r.text).error, 'login');
      assert.strictEqual(JSON.parse(r.text).config.login, '/user/new');
    }
    assert(
        !calls.slice(n).some((c) => c.path.startsWith('/api/')),
        'the API was asked without a login');
  },
  'logged in: the numbers; the key stays on the server, the cookie stays off the API; a 429 is waited out':
      async (s) => {
        const r = await get(
            s.base, '/dashboard/api/data?range=7',
            {Cookie: 'theme=x; key=' + GOOD});
        assert.strictEqual(r.status, 200, r.text);
        assert(!r.text.includes(KEY), 'the key reached the browser');
        assert.strictEqual(r.h['cache-control'], 'no-store');
        const d = JSON.parse(r.text);
        assert.strictEqual(d.tz, 'Europe/Berlin');
        assert.strictEqual(d.kpi.today, 5, 'hours 0 and 1 of today');
        assert.strictEqual(d.kpi.yesterday, 5);
        assert.strictEqual(d.kpi.total, 12345);
        assert.deepStrictEqual(
            d.refs.rows.map((x) => [x.name, x.n]).slice(0, 2),
            [['reddit.com', 5], ['news.ycombinator.com', 1]]);
        assert.strictEqual(d.refs.direct, 4);
        assert(
            d.refs.rows.some((x) => x.name === '<img src=x onerror=alert(1)>'),
            'odd names are passed on as text (the page sets them as text)');
        assert.deepStrictEqual(
            d.sizes.rows.map((x) => x.id), ['desktop', 'phone']);
        assert.strictEqual(d.languages.rows.length, 0, '(unknown) left out');
        assert.strictEqual(d.pages.rows.length, 1);
        assert.strictEqual(d.events.rows.length, 1);
        assert.strictEqual(d.site.since, '2026-09-01T00:00:00Z');
        const api = calls.filter((c) => c.path.startsWith('/api/'));
        assert(api.length >= 10);
        assert(api.every(
            (c) => c.auth === 'Bearer ' + KEY && !c.cookie &&
                c.host === 'stats.test'));
        assert(
            api.filter((c) => c.path === '/api/v0/stats/browsers').length === 2,
            'the 429 was tried again');
        assert(
            calls.filter((c) => c.path === '/settings/main')
                .every(
                    (c) => c.cookie === 'key=' + GOOD ||
                        c.cookie.startsWith('key=')),
            'only the session cookie goes to GoatCounter');
      },
  'answers are kept: a second look asks GoatCounter nothing': async (s) => {
    const n = calls.length;
    const r = await get(
        s.base, '/dashboard/api/data?range=7', {Cookie: 'key=' + GOOD});
    assert.strictEqual(r.status, 200);
    assert.strictEqual(
        calls.slice(n).filter((c) => c.path.startsWith('/api/')).length, 0);
  },
  'the page and its files, with and without the base path, with strict headers; nothing else':
      async (s) => {
        for (const p
                 of ['/dashboard/', '/dashboard/app.js', '/dashboard/app.css',
                     '/dashboard/favicon.svg', '/', '/app.js']) {
          const r = await get(s.base, p);
          assert.strictEqual(r.status, 200, p);
          assert.match(
              r.h['content-security-policy'],
              /default-src 'none'; script-src 'self'/, p);
          assert.strictEqual(r.h['x-frame-options'], 'DENY');
          assert(
              !/https?:\/\/(?!www\.w3\.org)/.test(r.text),
              p + ' loads something from elsewhere');
        }
        const a = await get(s.base, '/dashboard/app.js');
        assert.strictEqual(
            (await get(s.base, '/dashboard/app.js', {
              'If-None-Match': a.h.etag,
            })).status,
            304);
        for (const p
                 of ['/dashboard/server.js', '/lib/goatcounter.js',
                     '/dashboard/../server.js', '/%2e%2e/server.js',
                     '/package.json', '/dashboard/test/test.js']) {
          assert.strictEqual((await get(s.base, p)).status, 404, p);
        }
        assert.strictEqual((await get(s.base, '/healthz')).text, 'ok');
      },
  'no key: 503 no_key (after the login)': async () => {
    const s = await start({
      GOATCOUNTER_URL: 'http://127.0.0.1:' + gc.address().port,
      GOATCOUNTER_API_KEY_FILE: '/nonexistent/key',
    });
    assert.strictEqual((await get(s.base, '/api/data')).status, 401);
    const r = await get(s.base, '/api/data', {Cookie: 'key=' + GOOD});
    assert.strictEqual(r.status, 503);
    assert.strictEqual(JSON.parse(r.text).error, 'no_key');
  },
  'a wrong key: 503 bad_key': async () => {
    const s = await start({
      GOATCOUNTER_URL: 'http://127.0.0.1:' + gc.address().port,
      GOATCOUNTER_API_KEY: 'wrong',
    });
    const r = await get(s.base, '/api/data', {Cookie: 'key=' + GOOD});
    assert.strictEqual(r.status, 503);
    assert.strictEqual(JSON.parse(r.text).error, 'bad_key');
  },
  'DASHBOARD_AUTH=none: no login asked; DASHBOARD_TZ wins over the account':
      async () => {
        zone = '.UTC';
        const s = await start({
          GOATCOUNTER_URL: 'http://127.0.0.1:' + gc.address().port,
          GOATCOUNTER_HOST: 'stats.test',
          GOATCOUNTER_API_KEY: KEY,
          DASHBOARD_AUTH: 'none',
          DASHBOARD_TZ: 'America/New_York',
        });
        const r = await get(
            s.base, '/api/data?range=90', {Host: 'elsewhere.example'});
        assert.strictEqual(r.status, 200, r.text);
        const d = JSON.parse(r.text);
        assert.strictEqual(d.tz, 'America/New_York');
        assert.strictEqual(d.range, 90);
        assert.strictEqual(d.series.length, 90);
      },
  'demo mode: numbers without a GoatCounter': async () => {
    const s = await start({
      DASHBOARD_DEMO: '1',
      DASHBOARD_TZ: 'Europe/Berlin',
      DASHBOARD_LANG: 'de',
      DASHBOARD_TITLE: 'Demo',
    });
    const d = JSON.parse((await get(s.base, '/api/data?range=30')).text);
    assert.strictEqual(d.config.demo, true);
    assert.strictEqual(d.config.lang, 'de');
    assert.strictEqual(d.config.title, 'Demo');
    assert(
        d.kpi.range > 0 && d.series.length === 30 &&
        d.refs.rows[0].name === 'reddit.com');
  },
};

(async () => {
  await new Promise((r) => gc.listen(0, '127.0.0.1', r));
  const main = await start({
    GOATCOUNTER_URL: 'http://127.0.0.1:' + gc.address().port,
    GOATCOUNTER_API_KEY: KEY,
    DASHBOARD_BASE: '/dashboard',
  });
  let failed = 0;
  for (const [name, fn] of Object.entries(T)) {
    try {
      await fn(main);
      console.log('ok   ' + name);
    } catch (e) {
      failed++;
      console.log(
          'FAIL ' + name + '\n     ' +
          (e.stack || e).split('\n').slice(0, 3).join('\n     '));
    }
  }
  for (const p of procs) {
    p.kill();
  }
  gc.close();
  console.log(
      failed ? failed + ' failed' : 'all ' + Object.keys(T).length + ' passed');
  process.exit(failed ? 1 : 0);
})();
