'use strict';
// Audit B-ش3 (2026-12-18): the main window's tab strip and toolbar, measured on the real render in Arabic and English,
// light, dark and the app's high contrast. Fails when
//   - the keyboard focus ring of a toolbar button, a strip button or the current tab is under 3:1 against the bar
//     pixels around it (WCAG 1.4.11), or the button does not match :focus-visible after a key press;
//   - the address field's placeholder (the Home tab) is under 4.5:1 against the field pixels behind it (WCAG 1.4.3).
// Dark windows drew the ring in the fill accent (2.4:1 on the bar, 1.5:1 on the current tab); light windows drew the
// placeholder in --muted on the darker field film (3.9:1). Disabled back/forward are exempt and not measured here.
// npm run check:bar-focus-contrast
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-bar-focus-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows'); app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/main.js');

const pause = ms => new Promise(r => setTimeout(r, ms));
let w;
const js = code => w.webContents.executeJavaScript(code, true);
const lum = c => { const f = v => { v /= 255; return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]); };
const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const over = (fg, bg) => fg[3] >= 1 ? fg.slice(0, 3) : [0, 1, 2].map(i => fg[i] * fg[3] + bg[i] * (1 - fg[3]));
// The colour filling most of a captured box is what the ring or the text sits on.
function backdrop(image) {
  const { width, height } = image.getSize(); const px = image.toBitmap();
  const counts = new Map(); let best = null, top = 0;
  for (let i = 0; i < width * height * 4; i += 4) {
    const key = (px[i + 2] >> 3) << 10 | (px[i + 1] >> 3) << 5 | (px[i] >> 3);
    const n = (counts.get(key) || 0) + 1; counts.set(key, n);
    if (n > top) { top = n; best = [px[i + 2], px[i + 1], px[i]]; }
  }
  return best;
}
const RINGS = ['#back', '#reload', '#home', '#mainmenu', '#newtab', '#tabSearchButton', '.tabstrip:not(#verticalTabs) .tab.current'];
const RGBA = `const cv=document.createElement('canvas').getContext('2d');const rgba=c=>{cv.clearRect(0,0,1,1);cv.fillStyle=c;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;return[d[0],d[1],d[2],d[3]/255]};`;

(async () => {
  const failures = [];
  let checks = 0;
  try {
    await app.whenReady();
    for (let n = 0; n < 400 && !w; n++) { w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('/ui/index.html')); if (!w) await pause(50); }
    if (!w) throw Error('shell window not found');
    for (let n = 0; n < 600; n++) { try { if (await js(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'`)) break; } catch {} await pause(50); }
    for (let n = 0; n < 200; n++) { if (await js(`uiPreferencesRestored`)) break; await pause(50); }
    await pause(1200);
    w.setBounds({ x: 0, y: 0, width: 1280, height: 800 });
    await js(`(()=>{const st=document.createElement('style');st.textContent='*,*::before,*::after{transition:none!important;animation:none!important}';document.head.append(st)})()`);
    // A web tab with history (back enabled, reload enabled) and a Home tab (empty address, placeholder shown).
    const srv = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(q.url === '/a' ? '<title>A</title><script>setTimeout(()=>location.href="/b",300)</script>a' : '<title>Example page</title>b'); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r));
    await js(`kinan.newTab("http://127.0.0.1:${srv.address().port}/a")`);
    await pause(2500);
    const webId = await js(`browser.activeId`);
    await js(`kinan.newTab("kinan://home")`); await pause(1200);
    const homeId = await js(`browser.activeId`);
    for (const lang of ['ar', 'en']) for (const mode of ['light', 'dark', 'hcLight', 'hcDark']) {
      const dark = /dark/i.test(mode), hc = mode.startsWith('hc'), label = `${lang} ${mode}`;
      await js(`(()=>{setLanguage('${lang}');pref.theme=${dark}?"midnight":"soft";pref.look.accent="duskViolet";pref.look.tint="soft";pref.look.darkTone="standard";pref.highContrast=${hc};pref.verticalTabs=false;save();applyTheme();kex.appearance();refresh();return 1})()`);
      await pause(800);
      // Placeholder on the Home tab.
      await js(`api.activate(${homeId})`); await pause(700);
      const ph = await js(`(()=>{const a=document.querySelector('#address');a.value='';a.dispatchEvent(new Event('input'));const r=a.getBoundingClientRect();${RGBA}
        return{x:Math.floor(r.left),y:Math.floor(r.top),w:Math.ceil(r.width),h:Math.ceil(r.height),color:rgba(getComputedStyle(a,'::placeholder').color),shown:a.matches(':placeholder-shown')&&!!a.placeholder}})()`);
      await pause(300);
      checks++;
      if (!ph.shown) failures.push(`${label}: the address placeholder is not shown on Home`);
      else {
        const bg = backdrop(await w.webContents.capturePage({ x: ph.x, y: ph.y, width: ph.w, height: ph.h }));
        const v = ratio(over(ph.color, bg), bg);
        if (v < 4.5) failures.push(`${label} address placeholder: ${v.toFixed(2)}:1 (rgba(${ph.color}) on rgb(${bg}))`);
      }
      // Focus rings on the web tab, after a real key press so programmatic focus is :focus-visible.
      await js(`api.activate(${webId})`); await pause(700);
      for (const sel of RINGS) {
        w.webContents.focus();
        w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Shift' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Shift' });
        await pause(80); // the key press must land before focus() for the focus to count as keyboard focus
        const f = await js(`(()=>{const el=[...document.querySelectorAll(${JSON.stringify(sel)})].find(e=>e.offsetWidth);if(!el)return null;if(!el.hasAttribute('tabindex')&&el.tagName!=='BUTTON')el.tabIndex=-1;el.focus();${RGBA}
          const s=getComputedStyle(el),r=el.getBoundingClientRect();return{fv:el.matches(':focus-visible'),disabled:!!el.disabled,width:parseFloat(s.outlineWidth)||0,dpr:window.devicePixelRatio,style:s.outlineStyle,color:rgba(s.outlineColor),
          x:Math.floor(r.left),y:Math.floor(r.top),w:Math.ceil(r.width),h:Math.ceil(r.height)}})()`);
        checks++;
        if (!f) { failures.push(`${label} ${sel}: not on screen`); continue; }
        if (f.disabled) { failures.push(`${label} ${sel}: disabled on a page with history`); continue; }
        await pause(100);
        const pad = 6;
        const bg = backdrop(await w.webContents.capturePage({ x: Math.max(0, f.x - pad), y: Math.max(0, f.y - pad), width: f.w + 2 * pad, height: f.h + 2 * pad }));
        const v = f.style === 'none' || !f.width ? 0 : ratio(over(f.color, bg), bg);
        if (!f.fv || v < 3) failures.push(`${label} focus ${sel}: ${f.fv ? '' : 'not :focus-visible, '}${v.toFixed(2)}:1 (rgba(${f.color}) ${f.width}px ${f.style} on rgb(${bg}))`);
        if (hc && (f.width <= 2 || (3 - f.width) * f.dpr >= 1.0001)) failures.push(`${label} focus ${sel}: high contrast ring is ${f.width}px, not 3px`);
        await js(`document.activeElement&&document.activeElement.blur()`);
      }
    }
    srv.close();
  } catch (error) {
    failures.push('BAR FOCUS CONTRAST FAILED ' + (error && error.stack || error));
  }
  if (failures.length) {
    console.error('FAIL bar focus contrast: ' + failures.length + ' of ' + checks + ' checks');
    for (const f of failures) console.error('  ' + f);
    app.exit(1); return;
  }
  console.log('PASS bar focus contrast: ' + checks + ' checks (ar/en x light/dark/high contrast): toolbar, strip and current-tab focus rings at 3:1 on the bar pixels, the address placeholder at 4.5:1 on the field.');
  app.exit(0);
})();
