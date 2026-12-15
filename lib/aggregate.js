/**
 * @fileoverview Turns GoatCounter's API answers into the dashboard's numbers.
 *
 * Pure functions (no I/O), so the tests can feed them made-up answers.
 * GoatCounter hands out visitors per hour in the time zone of the account the
 * API key belongs to (its settings, "DE.Europe/Berlin"; ".UTC" or none: UTC).
 * Here they are moved into the dashboard's time zone (by default the same
 * one), so "today" starts at local midnight and the days of the chart are
 * local days.
 */
'use strict';

const DAY = 86400e3;

/**
 * Makes a function that gives the local calendar parts of an instant in a
 * time zone.
 * @param {string} tz IANA time zone name.
 * @return {function(?number, ?{day: string, h: number}=):
 *     {day: string, hour: number, wd: number}} Takes an instant [ms], or
 *     null plus `same` (a day and hour already in the zone, used as is).
 *     Returns the day ('YYYY-MM-DD'), hour 0..23 and weekday (1 Monday ..
 *     7 Sunday).
 */
function zoner(tz) {
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
    weekday: 'short',
  });
  const WD = {Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7};
  return (ms, same) => {
    if (same) {
      return {
        day: same.day,
        hour: same.h,
        wd: (new Date(same.day + 'T12:00:00Z').getUTCDay() + 6) % 7 + 1,
      };
    }
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) {
      p[x.type] = x.value;
    }
    return {
      day: p.year + '-' + p.month + '-' + p.day,
      hour: +p.hour % 24,
      wd: WD[p.weekday],
    };
  };
}
/**
 * Turns GoatCounter's account time zone setting into an IANA zone name.
 * @param {*} setting The setting, e.g. "DE.Europe/Berlin", ".UTC" or "".
 * @return {string} The zone name; 'UTC' when empty or unknown.
 */
function gcZone(setting) {
  const z = String(setting || '').replace(/^[A-Z]{0,2}\./, '');
  if (!z) return 'UTC';
  try {
    new Intl.DateTimeFormat('en', {timeZone: z});
    return z;
  } catch (e) {
    return 'UTC';
  }
}
/**
 * Finds the instant of a wall-clock hour in a time zone. The hour that does
 * not exist in spring (clocks forward) maps to the one after.
 * @param {string} day The local day, 'YYYY-MM-DD'.
 * @param {number} hour The local hour, 0..23.
 * @param {string} tz IANA time zone name.
 * @return {number} The instant [ms since the epoch].
 */
function instant(day, hour, tz) {
  const guess = Date.parse(day + 'T00:00:00Z') + hour * 3600e3;
  if (tz === 'UTC') return guess;
  const f = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const off = (ms) => {
    const p = {};
    for (const x of f.formatToParts(new Date(ms))) {
      p[x.type] = x.value;
    }
    return Date.UTC(+p.year, p.month - 1, +p.day, +p.hour % 24, +p.minute) - ms;
  };
  let t = guess - off(guess);
  t = guess - off(t);
  return t;
}
/**
 * Adds days to a calendar day (calendar arithmetic, no time zone involved).
 * @param {string} day The day, 'YYYY-MM-DD'.
 * @param {number} n Days to add; negative goes back.
 * @return {string} The new day, 'YYYY-MM-DD'.
 */
function addDays(day, n) {
  const d = new Date(day + 'T12:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Works out how far back the totals must reach for a range of days, its
 * previous period and the week before.
 * @param {number} now The current instant [ms].
 * @param {number} range The range [days].
 * @return {{start: string, end: string}} ISO times without milliseconds;
 *     start is at UTC midnight.
 */
function window(now, range) {
  const start = new Date(now - (2 * range + 9) * DAY);
  start.setUTCHours(0, 0, 0, 0);
  return {
    start: start.toISOString().replace('.000Z', 'Z'),
    end: new Date(now).toISOString().replace(/\.\d+Z$/, 'Z'),
  };
}

/**
 * Sums the visitors per local day and per local hour.
 * @param {?Array<!Object>} stats GoatCounter's [{day, hourly[24]}] in the
 *     account's zone; a row with no hourly but a daily count goes to its day.
 * @param {string} tz The dashboard's time zone.
 * @param {string=} src The account's time zone; defaults to 'UTC'.
 * @return {{days: !Map<string, number>, hours: !Map<string, number>}}
 *     Visitors by 'YYYY-MM-DD' and by 'YYYY-MM-DD H'.
 */
function bucket(stats, tz, src) {
  const at = zoner(tz);
  src = src || 'UTC';
  const days = new Map();
  const hours = new Map();
  for (const s of stats || []) {
    const hourly = Array.isArray(s.hourly) ? s.hourly : [];
    if (!hourly.length && s.daily) {
      const l = at(instant(s.day, 12, src));
      days.set(l.day, (days.get(l.day) || 0) + s.daily);
      continue;
    }
    hourly.forEach((n, h) => {
      if (!n) return;
      const l =
          at(src === tz ? null : instant(s.day, h, src),
             src === tz ? {day: s.day, h} : null);
      days.set(l.day, (days.get(l.day) || 0) + n);
      const k = l.day + ' ' + l.hour;
      hours.set(k, (hours.get(k) || 0) + n);
    });
  }
  return {days, hours};
}

/**
 * Reduces a referrer to its host: "https://www.reddit.com/r/x/" ->
 * "reddit.com". Names that are not addresses (GoatCounter's own groups) stay
 * as they are.
 * @param {*} name The referrer.
 * @return {string} The host, or the name unchanged.
 */
function refHost(name) {
  if (!name) return '';
  let s = String(name).trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) {
    if (!/^[\w-]+(\.[\w-]+)+(\/|$)/.test(s)) return s;
    s = 'https://' + s;
  }
  try {
    let h = new URL(s).hostname.toLowerCase();
    h = h.replace(/^(www\d?|m|mobile|old|new|np|amp|l|lm)\./, '');
    if (/(^|\.)reddit\.com$/.test(h)) h = 'reddit.com';
    if (/(^|\.)google\.[a-z.]+$/.test(h)) h = 'google';
    if (/(^|\.)bing\.com$/.test(h)) h = 'bing.com';
    if (/(^|\.)facebook\.com$/.test(h)) h = 'facebook.com';
    return h;
  } catch (e) {
    return String(name);
  }
}

// The top `max` rows by count with their share of `total`, plus the sum of
// the rest; `fix` adds fields per row.
function list(rows, total, max, fix) {
  const out = (rows || [])
                  .filter((r) => r && r.count > 0)
                  .map(
                      (r) => Object.assign(
                          {
                            id: r.id == null ? '' : String(r.id),
                            name: r.name == null ? '' : String(r.name),
                            n: r.count,
                          },
                          fix ? fix(r) : {}));
  out.sort((a, b) => b.n - a.n);
  const top = out.slice(0, max);
  const rest = out.slice(max).reduce((s, r) => s + r.n, 0);
  for (const r of top) {
    r.share = total ? r.n / total : 0;
  }
  return {rows: top, rest, more: out.length > max};
}

/**
 * Tells whether a referrer is one of the site's own hosts (a click from one
 * page of the site to another). "example.com" covers its subdomains.
 * @param {string} name The referrer.
 * @param {?Array<string>} own The site's own hosts, lower case.
 * @return {boolean}
 */
function ownRef(name, own) {
  if (!own || !own.length || !name) return false;
  let h;
  try {
    h = new URL(
            /^[a-z][a-z0-9+.-]*:\/\//i.test(name) ? name : 'https://' + name)
            .hostname.toLowerCase();
  } catch (e) {
    return false;
  }
  return own.some((o) => h === o || h.endsWith('.' + o));
}

// Referrers by host; none, or one of the site's own hosts, counts as
// "direct".
function groupRefs(rows, total, max, own) {
  let direct = 0;
  const by = new Map();
  for (const r of rows || []) {
    if (!r || !(r.count > 0)) continue;
    if (!r.name || ownRef(r.name, own)) {
      direct += r.count;
      continue;
    }
    const h = refHost(r.name);
    const g = by.get(h) || {id: h, name: h, n: 0, scheme: r.ref_scheme || ''};
    g.n += r.count;
    by.set(h, g);
  }
  const out = [...by.values()].sort((a, b) => b.n - a.n);
  const top = out.slice(0, max);
  for (const r of top) {
    r.share = total ? r.n / total : 0;
  }
  return {
    rows: top,
    rest: out.slice(max).reduce((s, r) => s + r.n, 0),
    direct,
    directShare: total ? direct / total : 0,
  };
}

const SIZE_ORDER = ['phone', 'tablet', 'desktop', 'desktophd', 'unknown'];

/**
 * Builds the dashboard's numbers from GoatCounter's answers.
 * @param {!Object} raw GoatCounter's answers: total (stats/total over
 *     window()), allTotal (stats/total since the start), site (sites[0] or
 *     null), zone (the account's time zone setting), hits, toprefs, browsers,
 *     systems, locations, sizes, languages, campaigns ({stats: [...]} each;
 *     hits: {hits: [...]}).
 * @param {{range: number, now: number, tz: (string|undefined),
 *     ownHosts: (!Array<string>|undefined)}} o Range [days], the current
 *     instant [ms], the dashboard's time zone (default: the account's) and
 *     the site's own hosts (their referrers count as direct).
 * @return {!Object} KPIs, series, hours, per-weekday and per-hour averages
 *     and the top lists.
 */
function build(raw, o) {
  const {range, now} = o;
  const src = gcZone(raw.zone);
  const tz = o.tz || src;
  const at = zoner(tz);
  const today = at(now).day;
  const {days, hours} = bucket(raw.total && raw.total.stats, tz, src);
  const val = (d) => days.get(d) || 0;

  const series = [];
  for (let i = range - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    series.push({day: d, n: val(d), wd: at(Date.parse(d + 'T12:00:00Z')).wd});
  }
  const prev = [];
  for (let i = 2 * range - 1; i >= range; i--) {
    prev.push(val(addDays(today, -i)));
  }
  const sum = (a) =>
      a.reduce((s, x) => s + (typeof x === 'number' ? x : x.n), 0);

  const wd = at(now).wd;
  const monday = addDays(today, -(wd - 1));
  let week = 0;
  let lastWeek = 0;
  for (let i = 0; i < wd; i++) {
    week += val(addDays(monday, i));
    lastWeek += val(addDays(monday, i - 7));
  }
  const weekDays = [];
  for (let i = 0; i < 7; i++) {
    const d = addDays(monday, i);
    weekDays.push(
        {day: d, n: i < wd ? val(d) : null, last: val(addDays(d, -7))});
  }

  const hourOf = (d) =>
      Array.from({length: 24}, (_, h) => hours.get(d + ' ' + h) || 0);
  const nowHour = at(now).hour;
  const todayHours = hourOf(today).map((n, h) => (h <= nowHour ? n : null));
  const yesterday = addDays(today, -1);

  // The shape of a day and of a week over the range: visitors per hour of the
  // day and per weekday, on average. Today is left out of the weekday
  // averages.
  const byHour = new Array(24).fill(0);
  const byWd = new Array(8).fill(0);
  const wdCount = new Array(8).fill(0);
  for (const s of series) {
    const hs = hourOf(s.day);
    hs.forEach((n, h) => (byHour[h] += n));
    if (s.day !== today) {
      byWd[s.wd] += s.n;
      wdCount[s.wd]++;
    }
  }
  const fullDays = Math.max(1, series.length - 1 + (nowHour + 1) / 24);
  const rangeTotal = sum(series);
  const best = series.reduce((b, s) => (s.n > b.n ? s : b), {day: null, n: 0});

  const pages = ((raw.hits && raw.hits.hits) || [])
                    .filter((h) => !h.event)
                    .map((h) => ({
                           id: String(h.path_id || h.path),
                           name: String(h.path || ''),
                           title: String(h.title || ''),
                           n: h.count || 0,
                         }));
  const events = ((raw.hits && raw.hits.hits) || [])
                     .filter((h) => h.event)
                     .map((h) => ({
                            id: String(h.path_id || h.path),
                            name: String(h.path || ''),
                            title: String(h.title || ''),
                            n: h.count || 0,
                          }));
  const rowsOf = (x) => (x && x.stats) || [];
  const settings =
      (raw.site && (raw.site.settings || raw.site.setttings)) || {};

  return {
    range,
    tz,
    today,
    generated: new Date(now).toISOString(),
    site: raw.site ? {
      host: String(raw.site.cname || ''),
      since: raw.site.first_hit_at || raw.site.created_at || null,
      retention: settings.data_retention || 0,
    } :
                     null,
    kpi: {
      today: val(today),
      yesterday: val(yesterday),
      week,
      lastWeek,
      range: rangeTotal,
      prevRange: sum(prev),
      perDay: rangeTotal / fullDays,
      total: raw.allTotal ? raw.allTotal.total || 0 : null,
      best,
    },
    series,
    prevSeries: prev,
    weekDays,
    hours: {today: todayHours, yesterday: hourOf(yesterday), nowHour},
    byHour: byHour.map((n) => n / fullDays),
    byWeekday: [1, 2, 3, 4, 5, 6, 7].map(
        (d) => ({wd: d, n: wdCount[d] ? byWd[d] / wdCount[d] : 0})),
    pages: list(
        pages.map(
            (p) => ({id: p.id, name: p.name, count: p.n, title: p.title})),
        rangeTotal, 8, (r) => ({title: r.title || ''})),
    events: list(
        events.map((p) => ({id: p.id, name: p.name, count: p.n})), rangeTotal,
        8),
    refs: groupRefs(
        rowsOf(raw.toprefs), rangeTotal, 8,
        (o.ownHosts || [])
            .map((h) => String(h).trim().toLowerCase().replace(/^www\./, ''))
            .filter(Boolean)),
    countries: list(rowsOf(raw.locations), rangeTotal, 8),
    browsers: list(rowsOf(raw.browsers), rangeTotal, 6),
    systems: list(rowsOf(raw.systems), rangeTotal, 6),
    sizes: list(
        rowsOf(raw.sizes)
            .filter((r) => r.id !== 'unknown')
            .sort(
                (a, b) => SIZE_ORDER.indexOf(a.id) - SIZE_ORDER.indexOf(b.id)),
        rangeTotal, 5),
    languages: list(
        rowsOf(raw.languages)
            .filter((r) => r.id !== '(unknown)' && r.name !== '(unknown)'),
        rangeTotal, 6),
    campaigns: list(rowsOf(raw.campaigns), rangeTotal, 6),
  };
}

module.exports = {
  build,
  bucket,
  window,
  refHost,
  ownRef,
  zoner,
  addDays,
  gcZone,
  instant,
};
