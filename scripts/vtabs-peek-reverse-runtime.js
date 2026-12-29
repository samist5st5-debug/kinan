'use strict';
// Agreed motion 3c (owner 2026-12-09): the icon rail's hover reveal is interruptible. Coming back onto the rail while it
// folds turns the fold round from where the rail is drawn (no restart from the icon width, no jump to the open width), and
// leaving while it opens folds from there; nothing is rebuilt on the way (the rows stay the same elements, no tile/row
// swap in the middle). Driven through setVtabsPeek (the 300 / 250ms pointer delays are check:vtabs-peek-push's), per drawn
// frame, Arabic and English: the rail's width never moves faster than its glide allows between two frames, it reverses at the width it
// had, the rows are the same nodes from before the fold to the end of the re-open, and the icons class never comes back
// in between. Reduced motion: no glide (instant).
// Run: npm run check:vtabs-peek-reverse
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-vtabs-peek-reverse-'));
if(process.platform==='win32'){
 app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
 app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
}
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>r'+q.url.replace(/\W/g,'')+'</title><body style="background:#111">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=10000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(30)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL vtabs peek reverse deadline');app.exit(1)},100000);
const RECORD=`(()=>{window.__rv=[];const f=()=>{const r=document.getElementById('verticalTabs'),row=r?.querySelector('#tabs .tab');
 window.__rv.push({t:performance.now(),w:r?r.getBoundingClientRect().width:0,icons:document.body.classList.contains('kx-vertical-icons'),marked:!!row&&row.__mark===1&&row.isConnected,glide:document.body.classList.contains('kx-vtabs-peek-glide')});
 if(window.__rv.length<150)requestAnimationFrame(f)};requestAnimationFrame(f);return 1})()`;
const width=()=>js(`document.getElementById('verticalTabs').getBoundingClientRect().width`);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 // The test samples requestAnimationFrame; don't suspend it when another window covers the fixture.
 win.webContents.setBackgroundThrottling(false);
 win.setBounds({x:0,y:0,width:1200,height:760});await pause(400);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=false;pref.tabHoverPreview=false;save();1');
 const base='http://127.0.0.1:'+server.address().port+'/';
 for(let i=0;i<3;i++)await js('kinan.newTab('+JSON.stringify(base+'p'+i)+');1');
 await until('pages',()=>webContents.getAllWebContents().filter(w=>w.getURL().startsWith(base)&&!w.isLoading()).length>=3);
 const failures=[];
 for(const lang of ['ar','en']){
  await js(`(()=>{kinan.setLanguage('${lang}');pref.verticalTabs=true;pref.verticalTabsIcons=true;pref.verticalTabsHoverExpand=true;save();kex.sync();render();return 1})()`);
  await until(lang+' rail',()=>js(`document.documentElement.lang==='${lang}'&&document.body.classList.contains('kx-vertical-icons')`));await pause(900);
  const rest=await width();
  // Fold, then back in mid-fold.
  await js('setVtabsPeek(true);1');await until(lang+' open',()=>js('document.body.classList.contains("kx-vtabs-peek")&&!document.body.classList.contains("kx-vtabs-peek-glide")'),3000);await pause(500);
  const open=await width();
  await js(`document.querySelector('#verticalTabs #tabs .tab').__mark=1;1`);
  await js(RECORD);await js('setVtabsPeek(false);1');await pause(90);
  const at=await js(`(()=>{const w=document.getElementById('verticalTabs').getBoundingClientRect().width;setVtabsPeek(true);return w})()`);
  await until(lang+' re-opened',()=>js('!document.body.classList.contains("kx-vtabs-peek-glide")'),3000);await pause(150);
  let f=await js('window.__rv'),cut=f.findIndex(x=>!x.glide&&f.indexOf(x)>2);if(cut<0)cut=f.length;const g=f.slice(0,cut);
  const tag=lang+' fold->open';
  // A jump: more than the glide's own top speed (2px per ms, 1.75 for the open ease-out) allows for the time between frames.
  const over=(a,b)=>Math.abs(b.w-a.w)-Math.max(8,2*(b.t-a.t));
  let jump=0;for(let i=1;i<g.length;i++)jump=Math.max(jump,over(g[i-1],g[i]));
  if(jump>0)failures.push(tag+': the rail jumped '+jump.toFixed(1)+'px more than its glide allows between two frames');
  if(!(at<open-4&&at>rest+4))failures.push(tag+': the fold had not reached a middle width when re-entered ('+at+' between '+rest+' and '+open+')');
  const low=Math.min(...g.map(x=>x.w));if(low<at-12)failures.push(tag+': after re-entering the rail kept folding to '+low+' (re-entered at '+at+')');
  if(g.some(x=>x.icons))failures.push(tag+': the rows turned into tiles in between');
  if(g.some(x=>!x.marked))failures.push(tag+': the rows were rebuilt in between');
  if(Math.abs(await width()-open)>1)failures.push(tag+': it does not end open ('+(await width())+' vs '+open+')');
  // Open, then out mid-open.
  await js('setVtabsPeek(false);1');await until(lang+' folded',()=>js('document.body.classList.contains("kx-vertical-icons")&&!document.body.classList.contains("kx-vtabs-peek")'),3000);await pause(400);
  await js(RECORD);await js('setVtabsPeek(true);1');await until(lang+' widening',async()=>(await width())>rest+20,2000);
  const mid=await js(`(()=>{const w=document.getElementById('verticalTabs').getBoundingClientRect().width;setVtabsPeek(false);return w})()`);
  await until(lang+' folded again',()=>js('document.body.classList.contains("kx-vertical-icons")&&!document.body.classList.contains("kx-vtabs-peek")'),3000);await pause(200);
  f=await js('window.__rv');
  jump=0;for(let i=1;i<f.length;i++)if(!f[i].icons||!f[i-1].icons)jump=Math.max(jump,over(f[i-1],f[i]));
  const high=Math.max(...f.map(x=>x.w));
  if(jump>0)failures.push(lang+' open->fold: the rail jumped '+jump.toFixed(1)+'px between two frames');
  if(high>mid+12)failures.push(lang+' open->fold: after leaving the rail kept opening to '+high+' (left at '+mid+')');
  if(Math.abs(await width()-rest)>1)failures.push(lang+' open->fold: it does not end at the icon width');
  console.log('measured '+lang+': rest '+rest+', open '+open+', re-entered at '+Math.round(at)+' (lowest after '+Math.round(low)+'), left at '+Math.round(mid)+' (highest after '+Math.round(high)+')');
  // Reduced motion: instant both ways.
  await js('pref.reducedMotion=true;kex.appearance();setVtabsPeek(true);1');
  if(Math.abs(await width()-open)>1)failures.push(lang+': reduced motion does not open at once');
  await js('setVtabsPeek(false);1');if(Math.abs(await width()-rest)>1)failures.push(lang+': reduced motion does not fold at once');
  await js('pref.reducedMotion=false;kex.appearance();pref.verticalTabs=false;save();kex.sync();render();1');await pause(500);
 }
 for(const x of failures)console.log('FAIL '+x);
 assert.deepEqual(failures,[]);
 console.log('PASS vtabs peek reverse: the hover reveal turns round from where it is drawn, both ways, without a rebuild; instant under reduced motion.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL vtabs peek reverse:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
