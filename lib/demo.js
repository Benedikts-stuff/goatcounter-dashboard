/**
 * @fileoverview Demo mode (DASHBOARD_DEMO=1): made-up GoatCounter answers in
 * the same shapes the API gives, so the dashboard can be tried and
 * screenshotted without a GoatCounter. A fixed seed: the same numbers every
 * time for the same day.
 */
'use strict';
const {window} = require('./aggregate.js');

// A small seeded random generator (linear congruential), 0..1.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

/**
 * Makes up GoatCounter's answers for a range, in the shape server.js
 * fetchRaw() returns and lib/aggregate.js build() takes.
 * @param {number} now The current instant [ms].
 * @param {number} range The range [days].
 * @return {!Object} The made-up answers (total, allTotal, site, hits,
 *     toprefs, browsers, systems, locations, sizes, languages, campaigns).
 */
function raw(now, range) {
  const r = rng(Math.floor(now / 86400e3));
  const w = window(now, range);
  const stats = [];
  const t0 = Date.parse(w.start);
  let total = 0;
  for (let t = t0; t <= now; t += 86400e3) {
    const age = (now - t) / 86400e3;
    // Slow growth, with two spikes 21 and 6 days ago.
    const level = 18 + Math.max(0, 200 - age) * 0.35 +
        (Math.abs(age - 21) < 1 ? 260 : 0) + (Math.abs(age - 6) < 1 ? 90 : 0);
    const day = new Date(t).toISOString().slice(0, 10);
    const hourly = Array.from({length: 24}, (_, h) => {
      if (t + h * 3600e3 > now) return 0;
      // Visitors over the day: a peak in the evening, a small one at noon.
      const shape = Math.exp(-Math.pow((h - 18) / 4.2, 2)) +
          0.25 * Math.exp(-Math.pow((h - 12) / 2.5, 2)) + 0.03;
      return Math.round(level * shape * 0.32 * (0.75 + r() * 0.5));
    });
    const daily = hourly.reduce((s, n) => s + n, 0);
    total += daily;
    stats.push({day, hourly, daily});
  }
  const n = Math.round(total * 0.48);
  const part = (rows) =>
      rows.map(([id, name, f]) => ({id, name, count: Math.round(n * f)}));
  return {
    total: {total, stats},
    allTotal: {total: Math.round(total * 1.9)},
    site: {
      cname: 'stats.example.com',
      first_hit_at: new Date(now - 250 * 86400e3).toISOString(),
      settings: {data_retention: 0},
    },
    hits: {
      hits: [
        {path_id: 1, path: '/', title: 'Home', count: Math.round(n * 0.78)},
        {path_id: 2, path: '/play', title: 'Play', count: Math.round(n * 0.31)},
        {
          path_id: 3,
          path: '/leaderboard',
          title: 'Leaderboard',
          count: Math.round(n * 0.12),
        },
        {
          path_id: 4,
          path: '/about',
          title: 'About',
          count: Math.round(n * 0.05),
        },
        {
          path_id: 5,
          path: '/privacy',
          title: 'Privacy',
          count: Math.round(n * 0.02),
        },
      ],
    },
    toprefs: {
      stats: [
        {name: '', count: Math.round(n * 0.41)},
        {
          id: 'a',
          name: 'https://www.reddit.com/r/WebGames/comments/abc',
          count: Math.round(n * 0.17),
          ref_scheme: 'h',
        },
        {
          id: 'b',
          name: 'https://old.reddit.com/r/motorcycles/',
          count: Math.round(n * 0.06),
          ref_scheme: 'h',
        },
        {
          id: 'c',
          name: 'https://www.google.com/',
          count: Math.round(n * 0.12),
          ref_scheme: 'h',
        },
        {
          id: 'd',
          name: 'https://news.ycombinator.com/item?id=1',
          count: Math.round(n * 0.07),
          ref_scheme: 'h',
        },
        {
          id: 'e',
          name: 'https://forum.example.org/t/42',
          count: Math.round(n * 0.05),
          ref_scheme: 'h',
        },
        {
          id: 'f',
          name: 'https://discord.com/',
          count: Math.round(n * 0.04),
          ref_scheme: 'h',
        },
        {
          id: 'g',
          name: 'https://duckduckgo.com/',
          count: Math.round(n * 0.03),
          ref_scheme: 'h',
        },
        {
          id: 'h',
          name: 'https://itch.io/',
          count: Math.round(n * 0.02),
          ref_scheme: 'h',
        },
      ],
    },
    browsers: {
      stats: part([
        ['Chrome', 'Chrome', 0.52],
        ['Safari', 'Safari', 0.22],
        ['Firefox', 'Firefox', 0.12],
        ['Edge', 'Edge', 0.08],
        ['Samsung Internet', 'Samsung Internet', 0.03],
        ['Opera', 'Opera', 0.02],
      ]),
    },
    systems: {
      stats: part([
        ['Windows', 'Windows', 0.46],
        ['macOS', 'macOS', 0.18],
        ['iOS', 'iOS', 0.16],
        ['Android', 'Android', 0.13],
        ['Linux', 'Linux', 0.06],
      ]),
    },
    locations: {
      stats: part([
        ['DE', 'Germany', 0.38],
        ['US', 'United States', 0.17],
        ['AT', 'Austria', 0.07],
        ['GB', 'United Kingdom', 0.07],
        ['CH', 'Switzerland', 0.06],
        ['NL', 'Netherlands', 0.04],
        ['FR', 'France', 0.04],
        ['PL', 'Poland', 0.03],
        ['IT', 'Italy', 0.03],
        ['CA', 'Canada', 0.02],
      ]),
    },
    sizes: {
      stats: part([
        ['phone', '', 0.27],
        ['tablet', '', 0.05],
        ['desktop', '', 0.5],
        ['desktophd', '', 0.18],
        ['unknown', '', 0],
      ]),
    },
    languages: {
      stats: part([
        ['de', 'German', 0.44],
        ['en', 'English', 0.39],
        ['fr', 'French', 0.04],
        ['nl', 'Dutch', 0.03],
        ['pl', 'Polish', 0.03],
        ['it', 'Italian', 0.02],
      ]),
    },
    campaigns: {stats: []},
  };
}

module.exports = {raw};
