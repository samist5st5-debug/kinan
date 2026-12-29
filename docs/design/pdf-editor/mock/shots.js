'use strict';
// PDF editor mock screenshots (design only; not part of npm run check). Starts the real KINAN shell with a throwaway
// profile and no network, injects the mock (pdf-editor.css, pdf-editor-strings.js, pdf-editor-mock.js) into it, and
// saves 1440×900 captures at scale 1 to ../shots/. Run from the repo root on Linux:
//   ELECTRON_DISABLE_SANDBOX=1 xvfb-run -a node_modules/.bin/electron docs/design/pdf-editor/mock/shots.js
const path = require('node:path'), fs = require('node:fs'), os = require('node:os');
const MOCK = __dirname, ROOT = path.join(MOCK, '..', '..', '..', '..'), OUT = path.join(MOCK, '..', 'shots');
const { app, BrowserWindow, } = require('electron');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-pdf-mock-'));
app.setPath('userData', profile); app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
app.commandLine.appendSwitch('force-device-scale-factor', '1');
fs.writeFileSync(path.join(profile, 'kinan-data.json'), JSON.stringify({ startupMode: 'home', newTabMode: 'kinan', language: 'ar' }));
require(path.join(ROOT, 'electron/service-fetch.js')).createServiceFetch = () => async () => new Response('{}', { status: 503 });
require(path.join(ROOT, 'electron/main.js'));
const pause = ms => new Promise(r => setTimeout(r, ms));
let win; const js = c => win.webContents.executeJavaScript(c, true);
async function until(fn, ms = 25000) { const e = Date.now() + ms; while (Date.now() < e) { try { const v = await fn(); if (v) return v } catch {} await pause(80) } throw Error('timeout') }
const only = (process.env.ONLY || '').split(',').filter(Boolean);
const want = n => !only.length || only.includes(n);
// MEASURE=<file>: also record where the text samples sit, for contrast.py.
const SAMPLES = ['.kpdf-status>span:first-child', '.kpdf-unsaved', '.kpdf-private', '.kpdf-panel-head .kpdf-muted', '.kpdf-frow:not(.is-current) .kpdf-frow-val',
  '.kpdf-frow.is-current .kpdf-frow-name', '.kpdf-frow .kx-card-chip', '.kpdf-seg button:not(.selected)', '.kpdf-seg button.selected', '.kpdf-zoom output', '.kpdf-save-main span',
  '.kpdf-note span', '.kpdf-text p:nth-child(2)', '.kpdf-sel-count', '.kpdf-del span', '.kpdf-thumb-n', '.kpdf-start p.kpdf-muted', '.kpdf-recent-text .kpdf-muted', '.kpdf-primary span',
  '.kpdf-settings-card .kx-head-sub', '.kpdf-settings-card .kx-card-chip', '.kpdf-settings-note span', '.kpdf-short-status span', '.kpdf-tile-tip', '.kpdf-row-btns .kpdf-btn span'];
const measured = {};
async function shot(name) {
  if (process.env.MEASURE) measured[name] = await js('(' + JSON.stringify(SAMPLES) + ').map(q=>{const e=document.querySelector(q);if(!e||!e.getClientRects().length)return null;const r=e.getBoundingClientRect();return [q,Math.round(r.left),Math.round(r.top),Math.round(r.right),Math.round(r.bottom)]}).filter(Boolean)');
  await js("document.getElementById('notice')&&(document.getElementById('notice').hidden=true);document.querySelectorAll('.capture-toast,.kx-toast').forEach(n=>n.hidden=true);1");
  await pause(250);
  const img = await win.webContents.capturePage();
  const s = img.getSize(); if (s.width !== 1440 || s.height !== 900) console.warn('size', s);
  fs.writeFileSync(path.join(OUT, name + '.png'), img.toPNG()); console.log('saved', name);
  return img;
}
async function setup(lang, theme) {
  await js(`setLanguage('${lang}');setTheme('${theme}');1`); await pause(1200);
}
async function inject() {
  await js("document.getElementById('kpdfView')?.remove();document.querySelectorAll('.kpdf-tile-tip').forEach(n=>n.remove());1");
  await win.webContents.insertCSS(fs.readFileSync(path.join(MOCK, 'pdf-editor.css'), 'utf8'));
  await js('window.__kpdfAppT=t;1');
  for (const f of ['pdf-editor-strings.js', 'pdf-editor-mock.js']) await js(fs.readFileSync(path.join(MOCK, f), 'utf8') + ';1');
}
app.whenReady().then(async () => {
  try {
    fs.mkdirSync(OUT, { recursive: true });
    win = await until(() => BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith('/ui/index.html')));
    win.setBounds({ x: 0, y: 0, width: 1440, height: 900 }); win.setContentSize(1440, 900);
    await until(() => js("typeof browser!=='undefined'&&!!browser.activeId"));
    await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());1");
    await win.webContents.insertCSS(fs.readFileSync(path.join(MOCK, 'pdf-editor.css'), 'utf8'));
    // One internal tab for the PDF editor (the mock draws over the Settings tab's page area).
    await setup('ar', 'soft'); await js("kex.openSettings('extensions');1"); await pause(1500); await inject();
    win.webContents.sendInputEvent({ type: 'mouseMove', x: 1000, y: 880 });
    const tabs = {};
    if (want('light')) { await js("KPDF_MOCK.editor({panel:'fields'});1"); tabs.light = await shot('pdf-editor-ar-light'); }
    if (want('pages')) { await js("KPDF_MOCK.editor({panel:'pages',drag:true});1"); await shot('pdf-editor-ar-light-pages'); }
    if (want('start')) { await js("KPDF_MOCK.start();1"); await shot('pdf-editor-ar-light-start'); }
    if (want('settings')) { await js("KPDF_MOCK.hide();kex.openSettings('extensions');1"); await pause(1200); await inject(); await js("KPDF_MOCK.settingsCard()"); await shot('settings-addons-ar-light'); }
    if (want('shortcut')) { await js("kex.openSettings('shortcuts');1"); await pause(1200); await inject(); console.log(await js("KPDF_MOCK.shortcutRow()")); await pause(300); await shot('shortcut-ar-light'); }
    if (want('customize')) { await js("kex.openSettings('extensions');1"); await pause(600); await js("kex.openCustomize('sidebar');1"); await pause(1500); await inject(); console.log(await js("KPDF_MOCK.customizeTile()")); await shot('customize-icons-ar-light'); await js("document.querySelectorAll('.kpdf-tile-tip').forEach(n=>n.remove());document.querySelector('#customizeModal .kx-custom-close,#customizeModal [data-kx-close]')?.click();1"); await pause(800); }
    if (want('dark')) { await js("kex.openSettings('extensions');1"); await setup('ar', 'midnight'); await pause(600); await inject(); await js("KPDF_MOCK.editor({panel:'text'});1"); tabs.dark = await shot('pdf-editor-ar-dark'); }
    if (want('en')) { await setup('en', 'soft'); await js("kex.openSettings('extensions');1"); await pause(1200); await inject(); await js("KPDF_MOCK.editor({panel:'fields'});1"); await shot('pdf-editor-en-light'); }
    // Tab icon close-up: the tab strip's end (Arabic: right) in light and dark, 3× zoom, side by side.
    if (tabs.light && tabs.dark) {
      const crop = { x: 1180, y: 0, width: 260, height: 48 }, k = 3;
      fs.writeFileSync(path.join(OUT, 'pdf-tab-icon-light.png'), tabs.light.crop(crop).resize({ width: crop.width * k, height: crop.height * k, quality: 'best' }).toPNG());
      fs.writeFileSync(path.join(OUT, 'pdf-tab-icon-dark.png'), tabs.dark.crop(crop).resize({ width: crop.width * k, height: crop.height * k, quality: 'best' }).toPNG());
      // compose.py joins the two into pdf-tab-icon.png.
    }
    if (process.env.MEASURE) fs.writeFileSync(process.env.MEASURE, JSON.stringify(measured, null, 1));
    app.exit(0);
  } catch (e) { console.error(e); app.exit(1); }
});
