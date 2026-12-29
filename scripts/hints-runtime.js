'use strict';
const readFixtureProfile=require('./runtime-fixture-profile.js');
// Settings > Appearance > «إظهار التلميحات», in the real window: with it off no tip appears and the «?» marks are hidden,
// and the choice is sent to the profile and kept by its filter; turning it on brings the tips back.
// Run with: npx electron scripts/hints-runtime.js
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hints-'));
app.setPath('userData',profile);
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
setTimeout(()=>{console.log('FAIL tooltips setting: timed out');app.exit(1)},60000);
(async()=>{try{
  await app.whenReady();let w;
  const js=code=>w.webContents.executeJavaScript(code,true);
  for(let n=0;n<400;n++){w=BrowserWindow.getAllWindows().find(x=>x.webContents.getURL().endsWith('/ui/index.html'));if(w&&await js('typeof pref==="object"&&typeof kex==="object"&&typeof browser==="object"&&!!browser').catch(()=>false))break;await pause(50)}
  // A synthetic pointerover never makes the probe :hover, so the tip's wait (--t-tip-delay, KinanMotion.tips) would drop it:
  // the probe runs under KINAN's reduced motion, where the tip opens without a wait.
  const hover=`(()=>{const reduced=document.body.classList.contains('kx-reduced-motion');document.body.classList.add('kx-reduced-motion');const b=document.createElement('button');b.id='hintProbe';b.dataset.kTip='probe tip';b.textContent='x';document.body.append(b);b.dispatchEvent(new PointerEvent('pointerover',{bubbles:true}));const t=document.getElementById('kHintTip');const shown=!!t&&!t.hidden&&t.classList.contains('k-hint-tip-on');KINAN_HINT.hide();b.remove();if(!reduced)document.body.classList.remove('kx-reduced-motion');return shown})()`;
  const mark=`(()=>{const m=KINAN_HINT.node('probe');document.body.append(m);const d=getComputedStyle(m).display;m.remove();return d})()`;
  assert.equal(await js(hover),true,'tips show by default');
  await js('pref.showHints=false;save();kex.appearance();true');
  assert.equal(await js(hover),false,'no tip when off');
  assert.equal(await js(mark),'none','the «?» mark is hidden when off');
  let kept=false;
  for(let n=0;n<100&&!kept;n++){await pause(100);try{kept=(await readFixtureProfile(profile)).uiPreferences?.dashboardLayout?.showHints===false}catch{}}
  assert.ok(kept,'the choice is saved in the profile (it survives the preference filter)');
  await js('pref.showHints=true;save();kex.appearance();true');
  assert.equal(await js(hover),true,'tips come back');
  console.log('PASS tooltips setting: off hides tips and «?» marks and is saved; on brings them back.');app.exit(0);
}catch(error){console.log('FAIL tooltips setting:',error&&error.message||error);app.exit(1)}})();
