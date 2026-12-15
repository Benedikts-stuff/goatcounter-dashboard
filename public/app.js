/**
 * @fileoverview The goatcounter-dashboard page.
 *
 * Fetches api/data (relative, so the dashboard works under any path), draws
 * the tiles and charts as plain DOM and SVG, refreshes every minute. Every
 * text from the data goes in as text, never as HTML.
 */
'use strict';
(function() {
const $ = (id) => document.getElementById(id);
const NS = 'http://www.w3.org/2000/svg';

// Words in English and German; DASHBOARD_LANG or the browser decides.
const WORDS = {
  en: {
    stats: 'Statistics',
    today: 'Today',
    yesterday: 'yesterday',
    thisWeek: 'This week',
    lastWeekSame: 'last week by now',
    lastDays: 'Last {n} days',
    vsBefore: 'vs. the {n} days before',
    allTime: 'All time',
    since: 'since {d}',
    visitors: 'visitors',
    perDay: 'Visitors per day',
    perDaySub: '{n} visitors in {d} days',
    bestDay: 'Best day',
    avg: 'Average per day',
    topRef: 'Top source',
    refs: 'Sources',
    refsSub: 'where visitors came from',
    direct: 'Direct / unknown',
    countries: 'Countries',
    pages: 'Pages',
    byHour: 'Time of day',
    byHourSub: 'visitors per hour, on average',
    byWd: 'Weekday',
    byWdSub: 'visitors per day, on average',
    browsers: 'Browsers',
    systems: 'Systems',
    sizes: 'Screens',
    languages: 'Languages',
    campaigns: 'Campaigns',
    events: 'Events',
    phone: 'Phone',
    tablet: 'Tablet',
    desktop: 'Desktop',
    desktophd: 'Large desktop',
    none: 'Nothing yet',
    others: 'others',
    updated: 'updated {t}',
    liveNow: 'today',
    source: 'Data from GoatCounter · no cookies',
    open: 'Open GoatCounter',
    retention: 'kept for {n} days',
    loginTitle: 'Please log in',
    loginText:
        'These statistics are private. Log in to GoatCounter on this site, then come back to this page.',
    login: 'Log in to GoatCounter',
    noKeyTitle: 'No API key yet',
    noKeyText:
        'The dashboard reads GoatCounter through its API. Create an API key with "Read statistics" in GoatCounter (Settings → API) and give it to the dashboard (GOATCOUNTER_API_KEY or GOATCOUNTER_API_KEY_FILE).',
    badKeyTitle: 'The API key is not accepted',
    badKeyText:
        'GoatCounter turned the key away. It needs the permission "Read statistics" for this site.',
    upTitle: 'GoatCounter does not answer',
    upText:
        'The numbers could not be fetched just now. The page tries again every minute.',
    demo: 'Demo data',
    fresh: 'new',
    wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
    days: 'days',
    hour: '{h}:00',
  },
  de: {
    stats: 'Statistik',
    today: 'Heute',
    yesterday: 'gestern',
    thisWeek: 'Diese Woche',
    lastWeekSame: 'letzte Woche bis jetzt',
    lastDays: 'Letzte {n} Tage',
    vsBefore: 'zu den {n} Tagen davor',
    allTime: 'Insgesamt',
    since: 'seit {d}',
    visitors: 'Besucher',
    perDay: 'Besucher pro Tag',
    perDaySub: '{n} Besucher in {d} Tagen',
    bestDay: 'Bester Tag',
    avg: 'Schnitt pro Tag',
    topRef: 'Top-Herkunft',
    refs: 'Herkunft',
    refsSub: 'woher die Besucher kamen',
    direct: 'Direkt / unbekannt',
    countries: 'Länder',
    pages: 'Seiten',
    byHour: 'Tageszeit',
    byHourSub: 'Besucher pro Stunde, im Schnitt',
    byWd: 'Wochentag',
    byWdSub: 'Besucher pro Tag, im Schnitt',
    browsers: 'Browser',
    systems: 'Systeme',
    sizes: 'Bildschirme',
    languages: 'Sprachen',
    campaigns: 'Kampagnen',
    events: 'Ereignisse',
    phone: 'Handy',
    tablet: 'Tablet',
    desktop: 'Desktop',
    desktophd: 'Großer Bildschirm',
    none: 'Noch nichts',
    others: 'andere',
    updated: 'Stand {t}',
    liveNow: 'heute',
    source: 'Daten von GoatCounter · ohne Cookies',
    open: 'GoatCounter öffnen',
    retention: 'aufbewahrt {n} Tage',
    loginTitle: 'Bitte anmelden',
    loginText:
        'Diese Statistik ist privat. Melde dich auf dieser Seite bei GoatCounter an und komm dann hierher zurück.',
    login: 'Bei GoatCounter anmelden',
    noKeyTitle: 'Noch kein API-Schlüssel',
    noKeyText:
        'Das Dashboard liest GoatCounter über die API. Leg in GoatCounter einen API-Schlüssel mit „Read statistics“ an (Settings → API) und gib ihn dem Dashboard (GOATCOUNTER_API_KEY oder GOATCOUNTER_API_KEY_FILE).',
    badKeyTitle: 'Der API-Schlüssel wird nicht angenommen',
    badKeyText:
        'GoatCounter lehnt den Schlüssel ab. Er braucht das Recht „Read statistics“ für diese Seite.',
    upTitle: 'GoatCounter antwortet nicht',
    upText:
        'Die Zahlen ließen sich gerade nicht holen. Die Seite versucht es jede Minute wieder.',
    demo: 'Beispieldaten',
    fresh: 'neu',
    wd: ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'],
    days: 'Tage',
    hour: '{h} Uhr',
  },
};
let lang = (navigator.language || 'en').slice(0, 2).toLowerCase() === 'de' ?
    'de' :
    'en';
let T = WORDS[lang];
// Fills the {name} placeholders of s from o; missing ones become ''.
const fill = (s, o) =>
    s.replace(/\{(\w+)\}/g, (_, k) => (o[k] != null ? o[k] : ''));
let nf = new Intl.NumberFormat(lang);
const num = (n) => nf.format(Math.round(n || 0));
// One decimal below 10 (for the averages: per day, hour, weekday).
const num1 = (n) => (
    n >= 10 ?
        num(n) :
        new Intl.NumberFormat(lang, {maximumFractionDigits: 1}).format(n || 0));
const pct = (x) =>
    new Intl
        .NumberFormat(
            lang, {style: 'percent', maximumFractionDigits: x < 0.1 ? 1 : 0})
        .format(x || 0);
// A 'YYYY-MM-DD' day as text; noon UTC so no zone can shift the date.
const dayDate = (d, o) =>
    new Intl.DateTimeFormat(lang, Object.assign({timeZone: 'UTC'}, o))
        .format(new Date(d + 'T12:00:00Z'));

// Icons: simple line drawings (SVG path data) on a 24 grid.
const ICONS = {
  user:
      'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M4.5 20c.6-3.4 3.7-5.6 7.5-5.6s6.9 2.2 7.5 5.6',
  calendar: 'M4.5 6h15v14h-15z M4.5 10.5h15 M8.5 3.5v4 M15.5 3.5v4',
  trend: 'M3.5 17l5.5-5.5 4 4 7.5-7.5 M14.5 8h6v6',
  layers:
      'M12 3.5l8.5 4.5-8.5 4.5-8.5-4.5z M3.5 12.5l8.5 4.5 8.5-4.5 M3.5 16.5l8.5 4.5 8.5-4.5',
  trophy:
      'M8 4h8v5.5a4 4 0 0 1-8 0z M8 6H5.2a3 3 0 0 0 3.1 4.4 M16 6h2.8a3 3 0 0 1-3.1 4.4 M12 13.5v4 M8.5 20.5h7',
  link:
      'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1 M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  globe:
      'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M3.5 12h17 M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5 M12 3.5C9.7 5.9 8.6 8.7 8.6 12s1.1 6.1 3.4 8.5',
  page: 'M6.5 3.5h7.5l4 4v13h-11.5z M13.5 3.5v4.5h4.5 M9.5 13h5 M9.5 16.5h5',
  browser: 'M3.5 5h17v14h-17z M3.5 9h17 M6.5 7h.01 M9 7h.01',
  system: 'M3.5 4.5h17v11.5h-17z M8.5 20h7 M12 16v4',
  sizes: 'M3 6h12v9H3z M6.5 18.5h5 M17 9h4v11.5h-4z M18.6 18h.8',
  lang:
      'M4 5.5h9 M8.5 3.5v2 M5.5 11.5c2.4-1.4 4.3-3.6 5.2-6 M6.8 7.6c1.2 2 3 3.6 5 4.6 M12.5 20.5l4-9 4 9 M14 17h5',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z M12 7.5V12l3 2',
  bars: 'M5.5 20v-7 M10 20V5 M14.5 20v-9 M19 20v-5',
  flag: 'M5.5 21V4 M5.5 4.5h11l-2 4 2 4h-11',
  bolt: 'M13 3L5 13.5h6L10 21l8-10.5h-6z',
  avg: 'M3.5 19.5h17 M5 15l4-5 4 3 6-7',
  lock: 'M6 11h12v9.5H6z M8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  key:
      'M14.5 4a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11z M10.6 13.4L3.5 20.5 M6 18l2.5 2.5 M8.5 15.5L11 18',
  cloud:
      'M7 18.5a4.5 4.5 0 0 1-.4-9 6 6 0 0 1 11.4 1.6 3.7 3.7 0 0 1-.5 7.4z M12 11v3.5 M12 17h.01',
  out: 'M14 4h6v6 M20 4l-8.5 8.5 M18 14.5V20H4V6h5.5',
};
function icon(name) {
  const s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(NS, 'path');
  p.setAttribute('d', ICONS[name] || ICONS.bars);
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '1.9');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  s.appendChild(p);
  return s;
}
// A DOM element; text is set as text, never as HTML.
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function svg(tag, attrs, parent) {
  const e = document.createElementNS(NS, tag);
  for (const k in attrs) {
    e.setAttribute(k, attrs[k]);
  }
  if (parent) parent.appendChild(e);
  return e;
}
// Each color: [strong (lines, bars), soft (fills, tracks)].
const COLORS = {
  orange: ['#f57c22', '#fde0cc'],
  purple: ['#8e63ce', '#e6dcf3'],
  blue: ['#1e88e5', '#d4e7f9'],
  green: ['#3c9a4a', '#dcefdc'],
  yellow: ['#ffbe0b', '#fff1c7'],
};

// A tile: icon in a soft circle, a bold name, a grey line under it.
// o: icon, color, title, sub (text or a Node), span (grid columns, default
// 3), tone, cls, extra (a Node at the right of the head).
function tile(o) {
  const t =
      el('section',
         'tile s' + (o.span || 3) + (o.tone ? ' tone-' + o.tone : '') +
             (o.cls ? ' ' + o.cls : ''));
  const head = el('div', 'head');
  const ico = el('div', 'ico c-' + (o.color || 'orange'));
  ico.appendChild(icon(o.icon));
  head.appendChild(ico);
  const names = el('div', 'names');
  names.appendChild(el('div', 'name', o.title));
  if (o.sub != null) {
    const s = el('div', 'sub');
    if (o.sub instanceof Node) {
      s.appendChild(o.sub);
    } else {
      s.textContent = o.sub;
    }
    names.appendChild(s);
  }
  head.appendChild(names);
  if (o.extra) head.appendChild(o.extra);
  t.appendChild(head);
  t.setAttribute('aria-label', o.title);
  return t;
}
// The change against before as a badge (▲/▼ and a percentage), 'new' when
// there was nothing before, null when both are zero.
function delta(now, before) {
  if (!before && !now) return null;
  const d = before ? (now - before) / before : 1;
  const e =
      el('span',
         'delta' +
             (d > 0.005      ? ' up' :
                  d < -0.005 ? ' down' :
                               ''));
  e.textContent = (d > 0.005      ? '▲ ' :
                       d < -0.005 ? '▼ ' :
                                    '') +
      (before ? pct(Math.abs(d)) : T.fresh);
  return e;
}

// Smooth area charts: a monotone curve (no overshoot below zero), filled
// soft, line strong.
// monotone: SVG path data through pts ([x, y] pairs) as a monotone cubic;
// flat tangents at turning points.
function monotone(pts) {
  const n = pts.length;
  if (n < 2) return pts.length ? 'M' + pts[0][0] + ',' + pts[0][1] : '';
  const dx = [];
  const m = [];
  const t = [];
  for (let i = 0; i < n - 1; i++) {
    dx[i] = pts[i + 1][0] - pts[i][0];
    m[i] = (pts[i + 1][1] - pts[i][1]) / (dx[i] || 1);
  }
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    t[i] = m[i - 1] * m[i] <= 0 ? 0 :
                                  (3 * (dx[i - 1] + dx[i])) /
            ((2 * dx[i] + dx[i - 1]) / m[i - 1] +
             (dx[i] + 2 * dx[i - 1]) / m[i]);
  }
  let d = 'M' + pts[0][0].toFixed(1) + ',' + pts[0][1].toFixed(1);
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += 'C' + (pts[i][0] + h).toFixed(1) + ',' +
        (pts[i][1] + h * t[i]).toFixed(1) + ' ' +
        (pts[i + 1][0] - h).toFixed(1) + ',' +
        (pts[i + 1][1] - h * t[i + 1]).toFixed(1) + ' ' +
        pts[i + 1][0].toFixed(1) + ',' + pts[i + 1][1].toFixed(1);
  }
  return d;
}
// A top for the axis that splits into 4 round steps.
function niceMax(v) {
  const raw = Math.max(4, v) / 4;
  const p = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / p;
  return 4 * (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}

// area(box, values, color, o) draws into box and redraws on resize.
// values may end in nulls (the hours still to come).
// o.axis: labels and grid. o.labels(i): x label or null. o.ghost: a second
// series as a dashed line. o.tip(i): [bold, grey] for the hover note.
// o.dot: false hides the dot on the last point. o.title: the SVG title.
function area(box, values, color, o) {
  o = o || {};
  const draw = () => {
    box.textContent = '';
    const W = box.clientWidth || 300;
    const H = box.clientHeight || 120;
    const s =
        svg('svg', {
          viewBox: '0 0 ' + W + ' ' + H,
          preserveAspectRatio: 'none',
          role: 'img',
        },
            box);
    if (o.title) svg('title', {}, s).textContent = o.title;
    const padL = o.axis ? 36 : 0;
    const padB = o.axis ? 22 : 0;
    const padT = o.axis ? 10 : 6;
    const padR = o.axis ? 8 : 0;
    const n = values.length;
    const all = values.concat(o.ghost || []).filter((v) => v != null);
    const max =
        o.axis ? niceMax(Math.max(1, ...all)) : Math.max(1, ...all) * 1.08;
    const x = (i) => padL + (n <= 1 ? 0 : (i * (W - padL - padR)) / (n - 1));
    const y = (v) => padT + (H - padT - padB) * (1 - v / max);
    if (o.axis) {
      for (let k = 0; k <= 4; k++) {
        const v = (max * k) / 4;
        const yy = y(v);
        svg('line', {x1: padL, x2: W - padR, y1: yy, y2: yy, class: 'gridline'},
            s);
        svg('text',
            {x: padL - 8, y: yy + 4, 'text-anchor': 'end', class: 'axis'}, s)
            .textContent = num(v);
      }
      if (o.labels) {
        for (let i = 0; i < n; i++) {
          const l = o.labels(i);
          if (l) {
            svg('text', {
              x: x(i),
              y: H - 5,
              'text-anchor': i === 0 ? 'start' :
                  i === n - 1        ? 'end' :
                                       'middle',
              class: 'axis',
            },
                s)
                .textContent = l;
          }
        }
      }
    }
    const gid = 'g' + Math.random().toString(36).slice(2);
    const grad =
        svg('linearGradient', {id: gid, x1: 0, x2: 0, y1: 0, y2: 1},
            svg('defs', {}, s));
    svg('stop',
        {offset: '0', 'stop-color': COLORS[color][1], 'stop-opacity': '1'},
        grad);
    svg('stop',
        {offset: '1', 'stop-color': COLORS[color][1], 'stop-opacity': '.55'},
        grad);
    if (o.ghost) {
      const gp = o.ghost.map((v, i) => [x(i), y(v || 0)]);
      svg('path', {
        d: monotone(gp),
        fill: 'none',
        stroke: '#c3c5ca',
        'stroke-width': 1.6,
        'stroke-dasharray': '4 4',
      },
          s);
    }
    const pts = [];
    values.forEach((v, i) => {
      if (v != null) pts.push([x(i), y(v)]);
    });
    if (pts.length) {
      const line = monotone(pts);
      svg('path', {
        d: line + 'L' + pts[pts.length - 1][0] + ',' + y(0) + 'L' + pts[0][0] +
            ',' + y(0) + 'Z',
        fill: 'url(#' + gid + ')',
      },
          s);
      svg('path', {
        d: line,
        fill: 'none',
        stroke: COLORS[color][0],
        'stroke-width': o.axis ? 2.6 : 2.2,
        'stroke-linejoin': 'round',
        'stroke-linecap': 'round',
      },
          s);
      if (o.dot !== false) {
        const last = pts[pts.length - 1];
        svg('circle', {
          cx: last[0],
          cy: last[1],
          r: 3.6,
          fill: COLORS[color][0],
          stroke: '#fff',
          'stroke-width': 2,
        },
            s);
      }
    }
    if (o.tip) {
      hover(
          s, n, x, (i) => (values[i] == null ? null : y(values[i])), color,
          o.tip, H, padT, padB);
    }
  };
  draw();
  resizers.push(draw);
}
// The hover (and touch) note: the nearest point, a dashed line, the number.
// y(i) is null for points without a value; those are skipped.
function hover(s, n, x, y, color, tipText, H, padT, padB) {
  const tip = $('tip');
  const cur =
      svg('line',
          {y1: padT, y2: H - padB, class: 'cursor', visibility: 'hidden'}, s);
  const dot =
      svg('circle', {
        r: 5,
        fill: '#fff',
        stroke: COLORS[color][0],
        'stroke-width': 2.5,
        visibility: 'hidden',
      },
          s);
  const off = () => {
    tip.hidden = true;
    cur.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
  };
  const on = (ev) => {
    const r = s.getBoundingClientRect();
    const vbW = s.viewBox.baseVal.width || r.width;
    const px = ((ev.clientX - r.left) / r.width) * vbW;
    let best = 0;
    let bd = Infinity;
    for (let i = 0; i < n; i++) {
      const d = Math.abs(x(i) - px);
      if (d < bd && y(i) != null) {
        bd = d;
        best = i;
      }
    }
    const yy = y(best);
    if (yy == null) return off();
    cur.setAttribute('x1', x(best));
    cur.setAttribute('x2', x(best));
    cur.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', x(best));
    dot.setAttribute('cy', yy);
    dot.setAttribute('visibility', 'visible');
    const [b, g] = tipText(best);
    tip.textContent = '';
    tip.appendChild(el('b', null, b));
    tip.appendChild(document.createTextNode(' '));
    tip.appendChild(el('span', null, g));
    tip.hidden = false;
    const sx = r.left + (x(best) / vbW) * r.width;
    const tw = tip.offsetWidth;
    tip.style.left =
        Math.max(8, Math.min(window.innerWidth - tw - 8, sx - tw / 2)) + 'px';
    tip.style.top =
        Math.max(
            8,
            r.top + (yy / (s.viewBox.baseVal.height || r.height)) * r.height -
                52) +
        'px';
  };
  s.addEventListener('pointermove', on);
  s.addEventListener('pointerdown', on);
  s.addEventListener('pointerleave', off);
}
// Rounded columns (the weekdays, this week). items: {v, ghost, hi, label};
// v null is a day still to come (paler track), hi is drawn full strength.
// o.labels (true): show the item labels. o.tip(i) as in area.
function columns(box, items, color, o) {
  o = o || {};
  const draw = () => {
    box.textContent = '';
    const W = box.clientWidth || 300;
    const H = box.clientHeight || 120;
    const s = svg('svg', {viewBox: '0 0 ' + W + ' ' + H, role: 'img'}, box);
    const padB = o.labels ? 22 : 0;
    const padT = o.labels ? 10 : 8;
    const max =
        Math.max(1, ...items.map((it) => Math.max(it.v || 0, it.ghost || 0)));
    const n = items.length;
    const slot = W / n;
    const bw = Math.min(46, slot * (o.labels ? 0.56 : 0.5));
    items.forEach((it, i) => {
      const cx = slot * (i + 0.5);
      const h0 = H - padT - padB;
      svg('rect', {
        x: cx - bw / 2,
        y: padT,
        width: bw,
        height: h0,
        rx: Math.min(10, bw / 2),
        fill: COLORS[color][1],
        opacity: it.v == null ? 0.45 : 0.6,
      },
          s);
      if (it.v) {
        const h = Math.max(bw > 12 ? 6 : 3, (h0 * it.v) / max);
        svg('rect', {
          x: cx - bw / 2,
          y: padT + h0 - h,
          width: bw,
          height: h,
          rx: Math.min(10, bw / 2),
          fill: it.hi ? COLORS[color][0] : COLORS[color][0],
          opacity: it.hi ? 1 : 0.82,
        },
            s);
      }
      if (o.labels) {
        svg('text', {x: cx, y: H - 5, 'text-anchor': 'middle', class: 'axis'},
            s)
            .textContent = it.label;
      }
      if (o.tip) {
        const hit = svg(
            'rect',
            {x: slot * i, y: 0, width: slot, height: H, fill: 'transparent'},
            s);
        const show = (ev) => {
          const [b, g] = o.tip(i);
          const tip = $('tip');
          tip.textContent = '';
          tip.appendChild(el('b', null, b));
          tip.appendChild(document.createTextNode(' '));
          tip.appendChild(el('span', null, g));
          tip.hidden = false;
          const r = s.getBoundingClientRect();
          const tw = tip.offsetWidth;
          tip.style.left = Math.max(
                               8,
                               Math.min(
                                   window.innerWidth - tw - 8,
                                   r.left + (cx / W) * r.width - tw / 2)) +
              'px';
          tip.style.top = Math.max(8, r.top - 8) + 'px';
        };
        hit.addEventListener('pointermove', show);
        hit.addEventListener('pointerdown', show);
        hit.addEventListener('pointerleave', () => ($('tip').hidden = true));
      }
    });
  };
  draw();
  resizers.push(draw);
}

// Lists with bars.
// flag: a two-letter country code as its flag emoji (regional indicator
// letters), '' for anything else.
const flag = (code) =>
    (/^[A-Z]{2}$/.test(code) ? String.fromCodePoint(...[...code].map(
                                   (c) => 0x1f1a5 + c.charCodeAt(0))) :
                               '');
// rows: the top data.rows of a tile as name, number, share and bar.
// label(row) gives the name (text or a Node). opts.max: rows shown (default
// 7). opts.extra {label, n, share}: one more muted row (e.g. direct
// visitors), sorted in with the others.
function rows(t, data, color, label, opts) {
  opts = opts || {};
  const items = (data && data.rows) || [];
  if (!items.length && !(opts.extra && opts.extra.n)) {
    t.appendChild(el('div', 'empty', T.none));
    return;
  }
  const ul = el('ul', 'rows c-' + color);
  const max =
      Math.max(1, ...items.map((r) => r.n), opts.extra ? opts.extra.n : 0);
  const add = (lab, n, share, muted) => {
    const li = el('li', 'row' + (muted ? ' muted' : ''));
    const l = el('div', 'lab');
    if (lab instanceof Node) {
      l.appendChild(lab);
    } else {
      l.textContent = lab;
    }
    l.title = l.textContent;
    li.appendChild(l);
    const v = el('div', 'num', num(n));
    if (share != null) v.appendChild(el('span', null, pct(share)));
    li.appendChild(v);
    const tr = el('div', 'track');
    const fi = el('div', 'fill');
    fi.style.width = Math.max(1.5, (100 * n) / max) + '%';
    tr.appendChild(fi);
    li.appendChild(tr);
    ul.appendChild(li);
  };
  const all = items.map((r) => ({r, n: r.n}));
  if (opts.extra && opts.extra.n) all.push({extra: true, n: opts.extra.n});
  all.sort((a, b) => b.n - a.n);
  for (const it of all.slice(0, opts.max || 7)) {
    if (it.extra) {
      add(opts.extra.label, it.n, opts.extra.share, true);
    } else {
      add(label(it.r), it.r.n, it.r.share);
    }
  }
  t.appendChild(ul);
}

// The page.
// Chart redraws for a window resize; render() starts a new list.
let resizers = [];
// The chosen range in days (7, 30 or 90), kept in localStorage.
let range = +(localStorage.getItem('dash.range') || 30);
if (![7, 30, 90].includes(range)) range = 30;
let last = null;
let timer = null;

// The facts in the head: today's visitors and the clock in the data's zone.
function facts(d) {
  const f = $('facts');
  f.textContent = '';
  if (!d) return;
  const live = el('span', 'fact live opt' + (d.stale ? ' stale' : ''));
  live.appendChild(icon('user'));
  live.appendChild(document.createTextNode(num(d.kpi.today) + ' ' + T.liveNow));
  f.appendChild(live);
  const c =
      el('span', 'fact',
         new Intl
             .DateTimeFormat(
                 lang, {hour: '2-digit', minute: '2-digit', timeZone: d.tz})
             .format(new Date()));
  f.appendChild(c);
}

// A single tile in place of the numbers: login, no_key, bad_key or
// upstream (anything else); the login one links to GoatCounter's login.
function note(kind, cfg) {
  const g = $('grid');
  g.textContent = '';
  const map = {
    login: ['lock', T.loginTitle, T.loginText],
    no_key: ['key', T.noKeyTitle, T.noKeyText],
    bad_key: ['key', T.badKeyTitle, T.badKeyText],
    upstream: ['cloud', T.upTitle, T.upText],
  };
  const [ic, h, p] = map[kind] || map.upstream;
  const t = el('section', 'tile note');
  const i = el('div', 'ico c-' + (kind === 'login' ? 'blue' : 'orange'));
  i.appendChild(icon(ic));
  t.appendChild(i);
  t.appendChild(el('h2', null, h));
  t.appendChild(el('p', null, p));
  if (kind === 'login' && cfg && cfg.login) {
    const a = el('a', 'btn', T.login);
    a.href = cfg.login;
    t.appendChild(a);
  }
  g.appendChild(t);
  $('foot').textContent = '';
  facts(null);
}

function render(d) {
  resizers = [];
  const g = $('grid');
  g.textContent = '';
  const k = d.kpi;

  // Row 1: today, this week, the range, all time.
  let t = tile({
    icon: 'user',
    color: 'blue',
    title: T.today,
    sub: T.yesterday + ' ' + num(k.yesterday),
  });
  const big1 = el('div', 'big', num(k.today));
  t.appendChild(big1);
  const sp1 = el('div', 'spark');
  t.appendChild(sp1);
  g.appendChild(t);
  area(sp1, d.hours.today, 'blue', {
    ghost: d.hours.yesterday,
    title: T.today,
    tip: (i) => [num(d.hours.today[i]), fill(T.hour, {h: i})],
  });

  t = tile({
    icon: 'calendar',
    color: 'orange',
    title: T.thisWeek,
    sub: T.lastWeekSame + ' ' + num(k.lastWeek),
  });
  const big2 = el('div', 'big', num(k.week));
  const dl2 = delta(k.week, k.lastWeek);
  if (dl2) {
    const sm = el('small');
    sm.appendChild(dl2);
    big2.appendChild(sm);
  }
  t.appendChild(big2);
  const sp2 = el('div', 'spark');
  t.appendChild(sp2);
  g.appendChild(t);
  columns(
      sp2,
      d.weekDays.map(
          (w, i) =>
              ({v: w.n, ghost: w.last, hi: w.day === d.today, label: T.wd[i]})),
      'orange', {
        tip: (i) =>
            [d.weekDays[i].n == null ? '–' : num(d.weekDays[i].n),
             dayDate(
                 d.weekDays[i].day,
                 {weekday: 'long', day: 'numeric', month: 'short'})],
      });

  t = tile({
    icon: 'trend',
    color: 'purple',
    title: fill(T.lastDays, {n: d.range}),
    sub: fill(T.vsBefore, {n: d.range}),
  });
  const big3 = el('div', 'big', num(k.range));
  const dl3 = delta(k.range, k.prevRange);
  if (dl3) {
    const sm = el('small');
    sm.appendChild(dl3);
    big3.appendChild(sm);
  }
  t.appendChild(big3);
  const sp3 = el('div', 'spark');
  t.appendChild(sp3);
  g.appendChild(t);
  area(sp3, d.series.map((s) => s.n), 'purple', {
    title: fill(T.lastDays, {n: d.range}),
    tip: (i) => [num(d.series[i].n), dayDate(d.series[i].day, {
                   weekday: 'short',
                   day: 'numeric',
                   month: 'short',
                 })],
  });

  const since = d.site && d.site.since ? fill(T.since, {
    d: dayDate(
        d.site.since.slice(0, 10),
        {day: 'numeric', month: 'long', year: 'numeric'}),
  }) :
                                         T.visitors;
  t = tile({
    icon: 'layers',
    color: 'orange',
    tone: 'orange',
    title: T.allTime,
    sub: since,
  });
  t.appendChild(el('div', 'big', k.total == null ? '–' : num(k.total)));
  const tv =
      el('div', 'sub',
         d.site && d.site.retention ? fill(T.retention, {n: d.site.retention}) :
                                      '');
  t.appendChild(tv);
  g.appendChild(t);

  // Row 2: the big chart and three accent tiles.
  const seg = el('div', 'seg');
  seg.setAttribute('role', 'group');
  for (const r of [7, 30, 90]) {
    const b = el('button', null, r + (lang === 'de' ? ' T' : ' d'));
    b.type = 'button';
    b.setAttribute('aria-pressed', String(r === d.range));
    b.setAttribute('aria-label', fill(T.lastDays, {n: r}));
    b.addEventListener('click', () => {
      if (r !== range) {
        range = r;
        localStorage.setItem('dash.range', r);
        load();
      }
    });
    seg.appendChild(b);
  }
  t = tile({
    icon: 'bars',
    color: 'orange',
    span: 8,
    cls: 'chartTile',
    title: T.perDay,
    sub: fill(T.perDaySub, {n: num(k.range), d: d.range}),
    extra: seg,
  });
  const ch = el('div', 'chart');
  t.appendChild(ch);
  g.appendChild(t);
  // A date label every `every` days, counted back from today.
  const n = d.series.length;
  const every = n <= 7 ? 1 : n <= 31 ? 7 : 15;
  area(ch, d.series.map((s) => s.n), 'orange', {
    axis: true,
    title: T.perDay,
    labels: (i) =>
        ((n - 1 - i) % every === 0 ?
             (n <= 7 ?
                  T.wd[d.series[i].wd - 1] :
                  dayDate(d.series[i].day, {day: 'numeric', month: 'short'})) :
             null),
    tip: (i) => [num(d.series[i].n), dayDate(d.series[i].day, {
                   weekday: 'long',
                   day: 'numeric',
                   month: 'long',
                 })],
  });

  const stack = el('div', 'stack');
  const mini = (o, val) => {
    const m = tile(Object.assign({cls: 'mini'}, o));
    const nm = m.querySelector('.names');
    nm.appendChild(el('div', 'val', val));
    return m;
  };
  stack.appendChild(mini(
      {
        icon: 'trophy',
        color: 'blue',
        tone: 'blue',
        title: T.bestDay,
        sub: k.best.day ?
            dayDate(
                k.best.day, {weekday: 'long', day: 'numeric', month: 'long'}) :
            '–',
      },
      num(k.best.n)));
  stack.appendChild(mini(
      {
        icon: 'avg',
        color: 'green',
        tone: 'green',
        title: T.avg,
        sub: fill(T.lastDays, {n: d.range}),
      },
      num1(k.perDay)));
  const top = (d.refs.rows || [])[0];
  stack.appendChild(mini(
      {
        icon: 'link',
        color: 'purple',
        tone: 'purple',
        title: T.topRef,
        sub: top ? num(top.n) + ' ' + T.visitors + ' · ' + pct(top.share) : '–',
      },
      top ? top.name : T.none));
  g.appendChild(stack);

  // Row 3: sources, countries, pages.
  t = tile(
      {icon: 'link', color: 'purple', span: 4, title: T.refs, sub: T.refsSub});
  rows(
      t, d.refs, 'purple', (r) => r.name,
      {extra: {label: T.direct, n: d.refs.direct, share: d.refs.directShare}});
  g.appendChild(t);
  t = tile({
    icon: 'globe',
    color: 'blue',
    span: 4,
    title: T.countries,
    sub: fill(T.lastDays, {n: d.range}),
  });
  rows(t, d.countries, 'blue', (r) => {
    const f = document.createDocumentFragment();
    const fl = flag(r.id);
    if (fl) f.appendChild(el('span', 'flag', fl));
    f.appendChild(document.createTextNode(r.name || r.id));
    return f;
  });
  g.appendChild(t);
  t = tile({
    icon: 'page',
    color: 'orange',
    span: 4,
    title: T.pages,
    sub: fill(T.lastDays, {n: d.range}),
  });
  rows(
      t, d.pages, 'orange',
      (r) => r.name + (r.title && r.title !== r.name ? '  ·  ' + r.title : ''));
  g.appendChild(t);

  // Row 4: time of day, weekday.
  t = tile({
    icon: 'clock',
    color: 'blue',
    span: 6,
    title: T.byHour,
    sub: T.byHourSub,
  });
  const c4 = el('div', 'chart short');
  t.appendChild(c4);
  g.appendChild(t);
  area(c4, d.byHour, 'blue', {
    axis: true,
    dot: false,
    title: T.byHour,
    labels: (i) => (i % 6 === 0 || i === 23 ? fill(T.hour, {h: i}) : null),
    tip: (i) => [num1(d.byHour[i]), fill(T.hour, {h: i})],
  });
  t = tile({
    icon: 'calendar',
    color: 'purple',
    span: 6,
    title: T.byWd,
    sub: T.byWdSub,
  });
  const c5 = el('div', 'chart short');
  t.appendChild(c5);
  g.appendChild(t);
  const topWd = d.byWeekday.reduce((b, w) => (w.n > b.n ? w : b), {n: -1});
  columns(
      c5,
      d.byWeekday.map(
          (w) => ({v: w.n, hi: w === topWd, label: T.wd[w.wd - 1]})),
      'purple', {labels: true, tip: (i) => [num1(d.byWeekday[i].n), T.wd[i]]});

  // Row 5: browsers, systems, screens, languages.
  t = tile({
    icon: 'browser',
    color: 'orange',
    span: 3,
    cls: 'half',
    title: T.browsers,
  });
  rows(t, d.browsers, 'orange', (r) => r.name || r.id, {max: 5});
  g.appendChild(t);
  t = tile(
      {icon: 'system', color: 'green', span: 3, cls: 'half', title: T.systems});
  rows(t, d.systems, 'green', (r) => r.name || r.id, {max: 5});
  g.appendChild(t);
  t = tile(
      {icon: 'sizes', color: 'blue', span: 3, cls: 'half', title: T.sizes});
  sizes(t, d.sizes);
  g.appendChild(t);
  t = tile({
    icon: 'lang',
    color: 'purple',
    span: 3,
    cls: 'half',
    title: T.languages,
  });
  rows(t, d.languages, 'purple', (r) => r.name || r.id, {max: 5});
  g.appendChild(t);

  if ((d.campaigns.rows || []).length) {
    t = tile({icon: 'flag', color: 'yellow', span: 6, title: T.campaigns});
    rows(t, d.campaigns, 'yellow', (r) => r.name || r.id);
    g.appendChild(t);
  }
  if ((d.events.rows || []).length) {
    t = tile({icon: 'bolt', color: 'yellow', span: 6, title: T.events});
    rows(t, d.events, 'yellow', (r) => r.name);
    g.appendChild(t);
  }

  // The line at the bottom.
  const f = $('foot');
  f.textContent = '';
  if (d.config.demo) f.appendChild(el('span', null, T.demo));
  f.appendChild(el('span', null, T.source));
  f.appendChild(el(
      'span', null,
      fill(T.updated, {
        t: new Intl
               .DateTimeFormat(
                   lang, {hour: '2-digit', minute: '2-digit', timeZone: d.tz})
               .format(new Date(Date.now() - d.age * 1000)),
      }) + ' · ' +
          d.tz));
  if (d.config.goatcounter) {
    const a = el('a', null, T.open);
    a.href = d.config.goatcounter;
    f.appendChild(a);
  }
  facts(d);
}

// Screens: one stacked bar plus a legend with numbers and shares.
function sizes(t, data) {
  const items = (data && data.rows) || [];
  if (!items.length) {
    t.appendChild(el('div', 'empty', T.none));
    return;
  }
  const pal =
      {phone: 'blue', tablet: 'purple', desktop: 'orange', desktophd: 'yellow'};
  const sum = items.reduce((s, r) => s + r.n, 0) || 1;
  const bar = el('div', 'stackbar');
  const lg = el('ul', 'legend');
  for (const r of items) {
    const c = COLORS[pal[r.id] || 'green'][0];
    const part = el('div');
    part.style.width = (100 * r.n) / sum + '%';
    part.style.background = c;
    part.title = T[r.id] || r.id;
    bar.appendChild(part);
    const li = el('li');
    const i = el('i');
    i.style.background = c;
    li.appendChild(i);
    const lb = el('span', 'lab', T[r.id] || r.name || r.id);
    lb.title = lb.textContent;
    li.appendChild(lb);
    const v = el('span', 'num', num(r.n));
    v.appendChild(el('span', null, pct(r.n / sum)));
    li.appendChild(v);
    lg.appendChild(li);
  }
  t.appendChild(bar);
  t.appendChild(lg);
}

// Grey placeholder tiles while the first answer is on its way.
function skeleton() {
  const g = $('grid');
  if (g.children.length) return;
  for (const s of [3, 3, 3, 3, 8, 4, 4, 4, 4]) {
    g.appendChild(el('section', 'tile skeleton s' + s));
  }
}

// Fetches api/data and renders it; tries again every minute. A failed
// fetch keeps the numbers already shown (a note only if there are none);
// an error answer replaces them with a note. No retry after a login error.
async function load() {
  clearTimeout(timer);
  skeleton();
  let r;
  let d;
  try {
    r = await fetch(
        'api/data?range=' + range,
        {credentials: 'same-origin', cache: 'no-store'});
    d = await r.json();
  } catch (e) {
    if (!last) note('upstream');
    timer = setTimeout(load, 60000);
    return;
  }
  const cfg = d.config || {};
  // The server's DASHBOARD_LANG wins over the browser language.
  if (cfg.lang === 'de' || cfg.lang === 'en') {
    lang = cfg.lang;
    T = WORDS[lang];
    nf = new Intl.NumberFormat(lang);
  }
  document.documentElement.lang = lang;
  const title = (cfg.title || '') + (cfg.title ? ' · ' : '') + T.stats;
  $('title').textContent = title;
  document.title = title;
  if (!r.ok) {
    note(d.error, cfg);
    last = null;
    if (d.error !== 'login') timer = setTimeout(load, 60000);
    return;
  }
  last = d;
  render(d);
  timer = setTimeout(load, 60000);
}

// Redraw the charts once resizing settles; reload on return to a tab whose
// numbers are older than a minute; hide the hover note on scroll.
let rt = null;
window.addEventListener('resize', () => {
  clearTimeout(rt);
  rt = setTimeout(() => resizers.forEach((f) => f()), 120);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && last &&
      Date.now() - Date.parse(last.generated) > 60000) {
    load();
  }
});
window.addEventListener(
    'scroll', () => ($('tip').hidden = true), {passive: true});
load();
})();
