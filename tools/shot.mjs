/* Screenshots of a running dashboard in headless Chrome (for the README and for
   checking a layout change): node tools/shot.mjs <url> <out.png> [width]
   [height] [cookie] width under 600 is shot as a phone (touch, mobile
   viewport). The whole page is captured. Prints the console errors and whether
   anything is wider than the window (a layout that spills sideways); exits with
   1 if so. Needs Chrome (CHROME=<path>) and Node 22+ (its WebSocket). */
import {spawn} from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const [url, out, w = '1280', h = '900', cookie = ''] = process.argv.slice(2);
if (!url || !out) {
  console.error(
      'usage: node tools/shot.mjs <url> <out.png> [width] [height] [cookie]');
  process.exit(2);
}
const CHROME = process.env.CHROME || [
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => fs.existsSync(p));
if (!CHROME) {
  console.error('no Chrome: set CHROME=<path>');
  process.exit(2);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const W = +w;
const H = +h;
const phone = W < 600;

const port = 9400 + Math.floor(Math.random() * 500);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'dash-shot-'));
const ch = spawn(
    CHROME,
    [
      '--headless=new',
      '--remote-debugging-port=' + port,
      '--user-data-dir=' + prof,
      '--no-first-run',
      '--hide-scrollbars',
      '--window-size=' + W + ',' + H,
      'about:blank',
    ],
    {stdio: 'ignore'});
let code = 0;
try {
  let tgt;
  for (let k = 0; k < 60 && !tgt; k++) {
    await sleep(250);
    try {
      tgt = (await (await fetch('http://127.0.0.1:' + port + '/json')).json())
                .find((t) => t.type === 'page');
    } catch (e) { /* starting */
    }
  }
  if (!tgt) throw new Error('Chrome did not start');
  const ws = new WebSocket(tgt.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0;
  const pend = new Map();
  const errors = [];
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    if (d.id && pend.has(d.id)) {
      pend.get(d.id)(d);
      pend.delete(d.id);
    } else if (d.method === 'Runtime.exceptionThrown') {
      errors.push(
          d.params.exceptionDetails.exception?.description ||
          d.params.exceptionDetails.text);
    } else if (
        d.method === 'Runtime.consoleAPICalled' && d.params.type === 'error') {
      errors.push(d.params.args.map((a) => a.value ?? a.description).join(' '));
    } else if (
        d.method === 'Log.entryAdded' && d.params.entry.level === 'error' &&
        !/status of 401/.test(d.params.entry.text)) {
      errors.push(d.params.entry.text + ' ' + (d.params.entry.url || ''));
    }
  };
  const send = (method, params = {}) => new Promise((r) => {
    const i = ++id;
    pend.set(i, r);
    ws.send(JSON.stringify({id: i, method, params}));
  });
  const ev = async (expr) => (await send('Runtime.evaluate', {
                               expression: expr,
                               awaitPromise: true,
                               returnByValue: true,
                             })).result.result.value;
  await send('Runtime.enable');
  await send('Page.enable');
  await send('Log.enable');
  await send('Network.enable');
  await send(
      'Emulation.setDeviceMetricsOverride',
      {width: W, height: H, deviceScaleFactor: 2, mobile: phone});
  if (phone) {
    await send(
        'Emulation.setTouchEmulationEnabled',
        {enabled: true, maxTouchPoints: 5});
  }
  if (cookie) {
    const u = new URL(url);
    const [name, ...v] = cookie.split('=');
    await send(
        'Network.setCookie',
        {name, value: v.join('='), domain: u.hostname, path: '/'});
  }
  await send('Page.navigate', {url});
  for (let k = 0; k < 40; k++) {
    await sleep(250);
    if (await ev(
            'document.readyState === \'complete\' && !document.querySelector(\'.skeleton\') && !!document.querySelector(\'#grid .tile\')')) {
      break;
    }
  }
  await sleep(600);
  const spill = await ev(
      '(() => { const vw = document.documentElement.clientWidth; return [...document.querySelectorAll("body *")].filter((e) => e.getBoundingClientRect().right > vw + 1 && getComputedStyle(e).position !== "fixed").slice(0, 5).map((e) => e.tagName.toLowerCase() + "." + e.className + " " + Math.round(e.getBoundingClientRect().right)); })()');
  const full = await ev('Math.ceil(document.documentElement.scrollHeight)');
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: {x: 0, y: 0, width: W, height: Math.max(H, full), scale: 1},
  });
  fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'));
  console.log(out + ': ' + W + 'x' + Math.max(H, full));
  // SHOT_PARTS=<css px>: the page also in slices of that height (out-1.png,
  // out-2.png, ...), for a long phone page
  const part = +(process.env.SHOT_PARTS || 0);
  for (let y = 0, i = 1; part && y < full; y += part, i++) {
    const s = await send('Page.captureScreenshot', {
      format: 'png',
      captureBeyondViewport: true,
      clip: {x: 0, y, width: W, height: Math.min(part, full - y), scale: 1},
    });
    fs.writeFileSync(
        out.replace(/\.png$/, '-' + i + '.png'),
        Buffer.from(s.result.data, 'base64'));
  }
  if (errors.length) {
    console.log('console errors:\n  ' + errors.join('\n  '));
    code = 1;
  }
  if (spill.length) {
    console.log('wider than the window:\n  ' + spill.join('\n  '));
    code = 1;
  }
  ws.close();
} catch (e) {
  console.error(e.message);
  code = 1;
} finally {
  ch.kill('SIGKILL');
  try {
    fs.rmSync(prof, {recursive: true, force: true});
  } catch (e) { /* in use */
  }
}
process.exit(code);
