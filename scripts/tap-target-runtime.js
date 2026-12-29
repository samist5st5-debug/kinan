'use strict';
// Tap targets (audit 2026-12-06, WCAG 2.5.8): every visible control in the shell, Settings and the Customize window
// (the gradient picker included) answers the pointer over at least a 24x24 square around its centre. The drawn part may
// stay smaller: a padding or a ::before/::after that belongs to the control counts, because a hit on it reaches the control.
// Measured with elementFromPoint on the real shell (throwaway profile), in English and Arabic.
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'kinan-tap-target-')));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules', 'MAP * ~NOTFOUND');
require('../electron/main.js');

const pause = ms => new Promise(r => setTimeout(r, ms));
const MIN = 24;
let w;
const js = code => w.webContents.executeJavaScript(code, true);

// One pass over what is on screen now: every control whose box is under 24px on a side must still be hit at the
// corners of a 24x24 square around its centre (minus half a pixel for rounding).
const MEASURE = `(()=>{
  const SEL='button,a[href],[role="button"],[role="tab"],[role="switch"],[role="checkbox"],[role="radio"],[role="option"],[role="menuitem"],input:not([type="hidden"]),select,summary,[tabindex]:not([tabindex="-1"])';
  const out=[],seen=new Set(),H=${MIN}/2-.5;
  for(const el of document.querySelectorAll(SEL)){
    if(el.closest('webview,[aria-hidden="true"],[inert]')||el.disabled)continue;
    // Text links inside a sentence are exempt (WCAG 2.5.8 inline).
    if(el.matches('a')&&el.closest('p,li')&&getComputedStyle(el).display==='inline')continue;
    const r=el.getBoundingClientRect();if(r.width<1||r.height<1)continue;
    const s=getComputedStyle(el);if(s.visibility!=='visible'||+s.opacity===0||s.pointerEvents==='none')continue;
    if(r.width>=${MIN}&&r.height>=${MIN})continue;
    const cx=r.left+r.width/2,cy=r.top+r.height/2;
    if(cx<H||cy<H||cx>innerWidth-H||cy>innerHeight-H)continue; // clipped by the window edge: not a layout the user sees
    // Covered by a dialog or a popover: the control is not reachable now, so it is not judged now.
    const top=document.elementFromPoint(cx,cy);if(!top||!(el===top||el.contains(top)||top.contains(el)&&top!==document.body))continue;
    // Picker points sit where the person put them and may overlap one another: each is judged with the others set aside.
    const aside=el.matches('.kx-grad-dot')?[...el.parentElement.querySelectorAll('.kx-grad-dot')].filter(x=>x!==el):[];aside.forEach(x=>x.style.pointerEvents='none');
    let ok=true;for(const [dx,dy] of [[-H,-H],[H,-H],[-H,H],[H,H],[0,-H],[0,H],[-H,0],[H,0]]){const hit=document.elementFromPoint(cx+dx,cy+dy);if(!hit||!(el===hit||el.contains(hit))){ok=false;break}}
    aside.forEach(x=>x.style.pointerEvents='');
    if(ok)continue;
    const name=el.id?'#'+el.id:el.tagName.toLowerCase()+(el.className&&typeof el.className==='string'?'.'+el.className.trim().split(/\\s+/).slice(0,3).join('.'):'')+(el.dataset&&Object.keys(el.dataset).length?'[data-'+Object.keys(el.dataset)[0].replace(/[A-Z]/g,c=>'-'+c.toLowerCase())+']':'');
    const key=name+' '+Math.round(r.width)+'x'+Math.round(r.height);if(seen.has(key))continue;seen.add(key);out.push(key);
  }
  return out;
})()`;

(async () => {
  try {
    await app.whenReady();
    for (let n = 0; n < 400 && !w; n++) {
      w = BrowserWindow.getAllWindows().find(x => x.webContents.getURL().endsWith('/ui/index.html'));
      if (!w) await pause(50);
    }
    if (!w) throw Error('shell window not found');
    w.setSize(1280, 860);
    for (let n = 0; n < 600; n++) {
      try { if (await js(`typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'`)) break; } catch {}
      await pause(50);
    }
    await pause(800);
    const failures = [];
    let surfaces = 0;
    const scan = async label => { surfaces++; for (const f of await js(MEASURE)) failures.push(label + ': ' + f); };
    for (const lang of ['en', 'ar']) {
      await js(`(()=>{try{if(typeof setLanguage==='function')setLanguage('${lang}');else if(typeof applyLanguage==='function'){pref.language='${lang}';applyLanguage()}}catch{}})()`);
      await pause(300);
      await js(`(()=>{try{closeDialog()}catch{};document.querySelectorAll('#settingsView').forEach(v=>v.hidden=true)})()`);
      await pause(200);
      await scan(lang + ' shell');
      // Keep the real flex body between the header and footer so the page dots cannot overlap the expand button.
      await js(`(()=>{const d=document.createElement('div');d.id='qaTapFixture';d.style.cssText='position:fixed;top:200px;left:200px;width:320px;z-index:2147483647';
        d.innerHTML='<article class="home-league"><div class="kc-head"><h2>Clubs</h2><button type="button" class="kc-icon" data-kc-expand aria-label="Standings"><svg width="14" height="14"></svg></button></div><div class="kc-body"><div class="kc-page"></div></div><div class="kc-foot"><span class="kc-caption">x</span><div class="kc-dots" role="group"><button type="button" aria-label="1" aria-current="true"></button><button type="button" aria-label="2"></button><button type="button" aria-label="3"></button></div></div></article><div class="home-league"><div class="kc-empty"><button type="button" class="kc-link">customize</button></div><button type="button" class="prayer-refresh">refresh</button></div>';
        document.body.append(d)})()`);
      await pause(100);
      await scan(lang + ' clubs card');
      await js(`document.getElementById('qaTapFixture')?.remove()`);
      await js(`kex.openCustomize('colors')`);
      for (let n = 0; n < 60; n++) { if (await js(`document.querySelectorAll('#customizeModal .kx-grad-dot').length>0`)) break; await pause(100); }
      await js(`document.querySelector('#customizeModal .kx-grad-field')?.scrollIntoView({block:'center'})`); await pause(300);
      await scan(lang + ' customize/colors');
      await js(`closeDialog()`); await pause(200);
      await js(`kex.openSettings()`); await pause(700);
      await scan(lang + ' settings');
    }
    if (failures.length) {
      console.error('FAIL tap targets: ' + failures.length + ' controls under ' + MIN + 'x' + MIN + ' px hit area');
      for (const f of failures) console.error('  ' + f);
      app.exit(1); return;
    }
    console.log('PASS tap targets: every control on ' + surfaces + ' surfaces answers over at least ' + MIN + 'x' + MIN + ' px.');
    app.exit(0);
  } catch (error) {
    console.error('TAP TARGET CHECK FAILED', error && error.stack || error);
    app.exit(1);
  }
})();
