# GoatCounter Dashboard

A bright, read-only tile dashboard for [GoatCounter](https://www.goatcounter.com) sites. It sits next to your GoatCounter, reads
its API on the server and shows the numbers as large tiles with smooth charts: visitors today, this week and all time, visitors
per day (7 / 30 / 90 days), sources, countries, pages, time of day, weekdays, browsers, systems, screens and languages.

<p>
  <img src="docs/desktop.png" alt="The dashboard on a laptop (demo data)" width="640">
  <img src="docs/phone.png" alt="The dashboard on a phone (demo data)" width="195">
</p>

- **No dependencies.** One Node.js process (Node 18 or newer), plain HTML, CSS and JavaScript. No build step, no npm install.
- **Private.** Your API key stays on the server; the browser only gets the finished numbers. By default only people logged in to
  your GoatCounter can see the dashboard (it checks GoatCounter's own session).
- **No third-party requests.** No CDNs, no web fonts, no trackers. A strict Content-Security-Policy (`default-src 'none'`).
- **Light, responsive.** Laptop, tablet and phone. English and German.
- **Kind to GoatCounter.** About 12 API requests per refresh, one at a time within GoatCounter's rate limit; the answers are
  kept for two minutes and served at once while fresh ones are fetched.

GoatCounter Dashboard is not affiliated with GoatCounter. The look is inspired by the Home Assistant panels of
[homeassistant_espscreen](https://github.com/MaxGramser/homeassistant_espscreen); no code was taken from it.

## Try it

```bash
DASHBOARD_DEMO=1 node server.js
```

Then open http://127.0.0.1:8080/. Demo mode makes up its numbers, so you can try it without a GoatCounter.

## Set it up

### 1. An API key

In GoatCounter: **Settings → API → New API key**, tick **Read statistics** (and **Read sites** for the "since" date and the
retention), create it and copy the key.

Self-hosted, you can make it on the command line as well. `db create apitoken` knows only some of the permissions, so the
statistics right (64) is added afterwards:

```bash
goatcounter db create apitoken -name dashboard -user 1 -perm site_read
goatcounter db query "update api_tokens set permissions=72 where name='dashboard'"
goatcounter db query -format csv "select token from api_tokens where name='dashboard'"
```

### 2. Run the dashboard

With Docker, next to a GoatCounter container (see [`examples/docker-compose.yml`](examples/docker-compose.yml)):

```yaml
  dashboard:
    build: ./goatcounter-dashboard
    restart: unless-stopped
    environment:
      GOATCOUNTER_URL: http://goatcounter:8080
      GOATCOUNTER_API_KEY_FILE: /run/secrets/goatcounter-api-key
      DASHBOARD_BASE: /dashboard
    secrets: [goatcounter-api-key]
    ports: ["127.0.0.1:8081:8080"]
```

Or plain Node: `GOATCOUNTER_URL=http://127.0.0.1:8080 GOATCOUNTER_API_KEY=... node server.js`.

### 3. Put it on GoatCounter's host

The login check needs GoatCounter's session cookie, which the browser sends only to GoatCounter's own host. So serve the
dashboard under a path of that host, for example `https://stats.example.com/dashboard/`. With nginx (the whole file in
[`examples/nginx.conf`](examples/nginx.conf)):

```nginx
location = /dashboard { return 301 /dashboard/; }
location /dashboard/ {
    proxy_pass http://127.0.0.1:8081;
    proxy_set_header Host $host;
}
location / {
    proxy_pass http://127.0.0.1:8080;      # GoatCounter itself, as before
    proxy_set_header Host $host;
}
```

GoatCounter's own pages stay where they were. Log in there, then open `/dashboard/`.

## Who can see it

| `DASHBOARD_AUTH` | |
|---|---|
| `goatcounter` (default) | Only someone logged in to GoatCounter on this host. The dashboard shows GoatCounter's session cookie (`key`) to GoatCounter's `/settings/main`: 200 is logged in, a redirect is not. The answer is kept for a minute. Without a login the page shows a "log in" tile and fetches nothing. |
| `none` | Everyone who reaches it. Use this only behind your own protection (nginx `auth_basic`, a VPN, a private network). |

The API key is never sent to the browser, and the session cookie is never sent to the API. GoatCounter's own "public" setting
does not open the dashboard: it always checks the login.

## Settings

All from the environment.

| Variable | Default | |
|---|---|---|
| `GOATCOUNTER_URL` | `http://127.0.0.1:8081` | Where the dashboard reaches GoatCounter (inside a Docker network: `http://goatcounter:8080`). |
| `GOATCOUNTER_API_KEY` | | The API key. |
| `GOATCOUNTER_API_KEY_FILE` | | Or a file holding it. Read on each refresh, so a key added later works without a restart. |
| `GOATCOUNTER_HOST` | the request's `Host` | GoatCounter's site name (`stats.example.com`), if it differs from the host the dashboard is reached on. |
| `DASHBOARD_AUTH` | `goatcounter` | `goatcounter` or `none`, see above. |
| `DASHBOARD_BASE` | | The path the dashboard is served under, such as `/dashboard`. The page works under any path; this only lets the server answer with and without it. |
| `DASHBOARD_TITLE` | the site's name | The title in the top bar. |
| `DASHBOARD_OWN_HOSTS` | | Your site's own hosts, comma-separated (`example.com,www.example.com`; a name covers its subdomains). A referrer from one of them is a click from one of your pages to another and counts as "Direct", not as a source. |
| `DASHBOARD_TZ` | the GoatCounter account's | The time zone for "today", the days and the hours (`Europe/Berlin`). GoatCounter's API reports hours in the time zone set for the key's account; the dashboard reads it and moves the hours if you set another one. |
| `DASHBOARD_LANG` | `auto` | `en`, `de`, or `auto` (the browser's language). |
| `DASHBOARD_CACHE_SECONDS` | `120` | How long an answer is kept before it is fetched again (in the background). |
| `DASHBOARD_LOGIN_URL` | `/user/new` | The "log in" button. |
| `DASHBOARD_GOATCOUNTER_LINK` | `/` | The "Open GoatCounter" link at the bottom. |
| `DASHBOARD_HOST`, `DASHBOARD_PORT` | `127.0.0.1`, `8080` | Where it listens (the Docker image: `0.0.0.0`). |
| `DASHBOARD_DEMO` | | `1`: made-up numbers, no GoatCounter needed. |

## What the numbers are

GoatCounter counts **visitors** (a browser counts once per page per session). The tiles add up GoatCounter's own numbers:

- **Today, this week, the range:** visitors per hour from `/api/v0/stats/total`, moved into local days. The week starts on Monday;
  it is compared with the same days of the week before. The range (7, 30 or 90 days) is compared with the days before it.
- **All time:** `/api/v0/stats/total` since the site's first visit.
- **Sources:** `/api/v0/stats/toprefs`, grouped by host (`old.reddit.com` and `www.reddit.com` are `reddit.com`); "Direct /
  unknown" is a visit without a referrer, or from one of `DASHBOARD_OWN_HOSTS`.
- **Countries, browsers, systems, screens, languages, campaigns, pages, events:** the matching `/api/v0/stats/...` lists over the
  range. Percentages are of the visitors in the range (one visitor may see several pages).
- **Time of day, weekday:** the average over the range, in the dashboard's time zone.

## Development

```bash
npm test                                         # node test/test.js: the server against a made-up GoatCounter
DASHBOARD_DEMO=1 node server.js                  # the demo on http://127.0.0.1:8080/
node tools/shot.mjs http://127.0.0.1:8080/ out.png 1280 900     # a screenshot in headless Chrome (390 wide: a phone)
```

`tools/shot.mjs` also fails on console errors and on anything wider than the window.

The files: `server.js` (HTTP, login check, cache), `lib/goatcounter.js` (API client with the rate limit, session check),
`lib/aggregate.js` (API answers to numbers; no I/O), `lib/demo.js` (demo numbers), `public/` (the page: `index.html`, `app.css`,
`app.js`, no libraries; charts are hand-drawn SVG).

## License

MIT, see [LICENSE](LICENSE).
