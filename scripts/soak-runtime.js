'use strict';
// Soak test: opens many real tabs against a local fixture server, cycles
// navigation/reload/close for a configurable duration and samples memory and
// main-process responsiveness. It fails on renderer crashes, stalls or runaway
// growth. Default 120s; run longer on the acceptance machine:
//   $env:KINAN_SOAK_SECONDS=28800; electron scripts/soak-runtime.js
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const assert = require('node:assert/strict');

const seconds = Math.max(30, Number(process.env.KINAN_SOAK_SECONDS) || 120);
const tabs = Math.max(5, Math.min(60, Number(process.env.KINAN_SOAK_TABS) || 20));
const sampleMs = 5000;
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-soak-'));
app.setPath('userData', profile);
app.commandLine.appendSwitch('disable-gpu');
global.fetch = async () => new Response('{}', { status: 503 });

let win, server, done = false;
const failures = [];
const samples = [];
const started = Date.now();
let lastMainReply = Date.now();
let mainTimer = null;

function finish(error) {
  if (done) return;
  done = true;
  clearTimeout(deadline);
  clearInterval(mainTimer);
  if (server) server.close();
  if (error) {
    console.error('SOAK FAILED:', error.stack || error);
    console.error('Samples:', JSON.stringify(samples.slice(-8)));
  } else {
    const baseline = samples[Math.min(3, samples.length - 1)]?.mb || 0;
    const last = samples.at(-1)?.mb || 0;
    console.log('SOAK SUMMARY', JSON.stringify({
      seconds: Math.round((Date.now() - started) / 1000),
      tabs,
      samples: samples.length,
      baselineMB: baseline,
      lastMB: last,
      growthMB: Math.round(last - baseline),
      peakMB: Math.max(...samples.map((sample) => sample.mb)),
      failures
    }));
    console.log('PASS soak: ' + tabs + ' tabs for ' + Math.round((Date.now() - started) / 1000) + 's without crashes, main-process stalls or runaway memory growth.');
  }
  // Keep failed fixture profiles for diagnosis; nothing in them is user data.
  if (!error) { try { fs.rmSync(profile, { recursive: true, force: true }); } catch {} }
  app.exit(error ? 1 : 0);
}
const deadline = setTimeout(() => finish(Error('Soak test timed out')), (seconds + 120) * 1000);
process.on('uncaughtException', finish);
process.on('unhandledRejection', finish);

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const js = async (code) => {
  const result = await win.webContents.executeJavaScript(
    `Promise.resolve().then(()=>(${code})).then(value=>({ok:true,value}),error=>({ok:false,error:String(error.stack||error)}))`,
    true
  );
  if (!result.ok) throw Error(result.error);
  return result.value;
};
async function until(label, code, tries = 200) {
  for (let i = 0; i < tries; i++) {
    try { if (await js(code)) return; } catch {}
    await wait(50);
  }
  throw Error('Timed out: ' + label);
}
const memoryMB = () => {
  const metrics = app.getAppMetrics();
  return Math.round(metrics.reduce((sum, metric) => sum + (metric.memory?.workingSetSize || 0), 0) / 1024);
};
function sample() {
  const mb = memoryMB();
  samples.push({ at: Math.round((Date.now() - started) / 1000), mb });
  if (Date.now() - lastMainReply > 5000) failures.push('main process did not answer for ' + Math.round((Date.now() - lastMainReply) / 1000) + 's');
  const baseline = samples[Math.min(3, samples.length - 1)]?.mb || mb;
  if (mb - baseline > Math.max(220, baseline * 0.55)) failures.push('memory grew from ' + baseline + 'MB to ' + mb + 'MB');
  if (failures.length >= 3) finish(Error(failures.join('; ')));
}

app.on('browser-window-created', (_event, created) => {
  if (win) return;
  win = created;
  win.webContents.on('render-process-gone', (_event, details) => failures.push('shell renderer gone: ' + JSON.stringify(details)));
});
app.on('render-process-gone', (_event, contents, details) => failures.push('renderer gone: ' + JSON.stringify(details)));
app.on('child-process-gone', (_event, details) => {
  if (details?.reason && details.reason !== 'clean-exit') failures.push('child gone: ' + details.type + '/' + details.reason);
});
require('../electron/service-fetch.js').createServiceFetch = () => global.fetch;
require('../electron/main.js');

(() => {
  app.whenReady().then(async () => {
    try {
      for (let i = 0; i < 200; i++) {
        win = win || BrowserWindow.getAllWindows()[0];
        if (win?.webContents.getURL().endsWith('/ui/index.html')) break;
        await wait(50);
      }
      if (!win) throw Error('shell window did not open');
      win.setBounds({ x: 0, y: 0, width: 1440, height: 1000 });
      await until('shell boot', 'typeof kex!=="undefined" && !document.getElementById("homeView").hidden');

      const row = (n) => '<div class="row"><span>الصف ' + n + ' — KINAN soak fixture</span><a href="/next?n=' + n + '">next</a></div>';
      server = http.createServer((request, response) => {
        const n = Number(new URL(request.url, 'http://local').searchParams.get('n')) || 1;
        response.setHeader('Content-Type', 'text/html; charset=utf-8');
        response.end('<!doctype html><html lang="ar" dir="rtl"><title>KINAN soak ' + n + '</title><style>body{font:14px system-ui;margin:20px}.row{padding:3px 0;border-bottom:1px solid #ddd}</style><h1>KINAN soak page ' + n + '</h1>' + Array.from({ length: 300 }, (_, i) => row(i)).join('') + '</body>');
      });
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
      const base = 'http://127.0.0.1:' + server.address().port;
      const ids = [];
      for (let i = 0; i < tabs; i++) ids.push(await js('kinan.newTab(' + JSON.stringify(base + '/?n=' + i) + ')'));
      await until('tabs loaded', `kinan.state().then(s=>s.tabs.filter(t=>t.url.startsWith(${JSON.stringify(base)})&&!t.loading).length>=${tabs})`, 400);

      mainTimer = setInterval(() => {
        js('1').then(() => { lastMainReply = Date.now(); }).catch(() => failures.push('shell evaluate failed'));
      }, 1000);

      let iteration = 0;
      while (Date.now() - started < seconds * 1000) {
        iteration++;
        const id = ids[iteration % ids.length];
        await js('kinan.activate(' + JSON.stringify(id) + ')');
        await js('kinan.navigate(' + JSON.stringify(id) + ',' + JSON.stringify(base + '/?n=' + (1000 + iteration)) + ')');
        await wait(120);
        await js('kinan.reload(' + JSON.stringify(id) + ')');
        await wait(120);
        if (iteration % 7 === 0) {
          const extra = await js('kinan.newTab(' + JSON.stringify(base + '/?n=' + (2000 + iteration)) + ')');
          ids.push(extra);
          if (ids.length > tabs + 5) {
            const old = ids.shift();
            await js('kinan.closeTab(' + JSON.stringify(old) + ')');
          }
        }
        if (iteration % 3 === 0) await js('kinan.home()');
        if (iteration % 5 === 0) {
          // Verify the shell is still painting and answering, not just the page.
          const alive = await js('({title:document.title,tabs:document.querySelectorAll(".tab").length,ready:document.readyState})');
          assert.equal(alive.ready, 'complete', 'shell document should stay complete during the soak');
          assert.ok(alive.tabs >= 1, 'shell tab strip should stay alive during the soak');
        }
        sample();
        await wait(Math.max(250, sampleMs / 5));
      }
      for (const id of ids.slice(0, tabs)) { try { await js('kinan.closeTab(' + JSON.stringify(id) + ')'); } catch {} }
      await wait(500);
      sample();
      const baseline = samples[Math.min(3, samples.length - 1)]?.mb || 0;
      const last = samples.at(-1)?.mb || 0;
      if (last - baseline > Math.max(220, baseline * 0.55)) failures.push('final memory growth ' + (last - baseline) + 'MB');
      if (failures.length) throw Error(failures.join('; '));
      finish();
    } catch (error) {
      finish(error);
    }
  });
})();
