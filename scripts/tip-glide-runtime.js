'use strict';
// Agreed motion 3f (owner 2026-12-09): a toolbar tip glides from one button to the next. With a tip showing, the pointer
// moving straight to the next button brings the tip over in a glide on the shared spring curve (--ease-spring, read by
// the shell through KinanMotion and handed to main), instead of a jump. The tip view (electron/hint-view.js) keeps its
// rules: the new tip is drawn parked at its final size first, and on screen the view only moves (setBounds with the size
// unchanged, never resized or redrawn there; check:tip-steady guards the frames). First show and hide are unchanged
// (one placement), and under reduced motion the tip goes straight to its place.
// Real mouse input on the shell over a website, Arabic and English: back → forward → reload.
// Run: npm run check:tip-glide
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tip-glide-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Blue</title><body style="margin:0;background:#2563eb;height:100vh">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const deadline=setTimeout(()=>{console.error('FAIL tip glide deadline');app.exit(1)},120000);
const tipView=()=>win.contentView.children.find(v=>v!==win.contentView&&v.webContents&&!v.webContents.isDestroyed()&&/\/ui\/hint-view\.html$/.test(v.webContents.getURL()));
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId&&typeof kex!=="undefined"')});
 win.setBounds({x:0,y:0,width:1280,height:820});await pause(600);
 await js('document.getElementById("kinanSetup")?.remove();pref.showHints=true;pref.verticalTabs=false;save();kex.refresh();renderBrowser();overlay();true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${server.address().port}/'))`);
 await until('page',()=>js('browser.tabs[0].title==="Blue"'));
 // Every placement of the tip view while it is seen (more than its parked corner pixel inside the window).
 const seen=b=>{const [W,H]=win.getContentSize();return Math.min(W,b.x+b.width)-Math.max(0,b.x)>=2&&Math.min(H,b.y+b.height)-Math.max(0,b.y)>=2};
 let placed=[];const wrapped=new WeakSet();
 const watch=()=>{const v=tipView();if(!v||wrapped.has(v))return;wrapped.add(v);
  for(const name of ['setBounds','setVisible']){const own=v[name].bind(v);v[name]=(...a)=>{const r=own(...a);const b=v.getBounds();if(v.getVisible?.()!==false&&seen(b))placed.push(b);else placed.push(null);return r}}};
 const watcher=setInterval(watch,5);
 const failures=[];
 for(const lang of ['ar','en'])for(const reduced of [false,true]){
  const name=lang+(reduced?' reduced motion':'');
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));
  await js(`pref.reducedMotion=${reduced};save();kex.appearance();true`);await pause(500);
  const icons=await js(`['back','forward','reload'].map(id=>{const b=document.getElementById(id),r=b&&b.getBoundingClientRect();return r&&r.width?{id,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null}).filter(Boolean)`);
  assert.equal(icons.length,3,name+': toolbar icons');
  move({x:640,y:600});await pause(700);
  const tipShows=id=>until(name+' tip on '+id,async()=>{const v=tipView();if(!v||v.getVisible?.()===false||!seen(v.getBounds()))return false;return await js(`!document.getElementById('kHintTip')?.hidden&&document.getElementById(${JSON.stringify(id)}).getAttribute('aria-describedby')==='kHintTip'`)},2500);
  // First show, from the page: one placement, no glide.
  placed=[];move({x:icons[0].x-3,y:icons[0].y});await pause(30);move(icons[0]);await tipShows(icons[0].id);await pause(500);
  const first=placed.filter(Boolean);
  if(first.length!==1)failures.push(name+': the first tip went on screen in '+first.length+' placements (one expected)');
  // Straight to the next buttons while the tip shows.
  for(const [a,b] of [[icons[0],icons[1]],[icons[1],icons[2]]]){
   const from=tipView().getBounds();placed=[];
   move({x:b.x,y:b.y});await tipShows(b.id);await pause(600);
   const to=tipView().getBounds(),on=placed.filter(Boolean);
   const sizes=new Set(on.map(x=>x.width+'x'+x.height));
   const mids=on.filter(x=>Math.abs(x.x-to.x)>=2&&Math.abs((x.x+x.width/2)-(from.x+from.width/2))>=2);
   console.log(name+' '+a.id+'→'+b.id+': '+on.map(x=>x.x+','+x.y+' '+x.width+'x'+x.height).join(' | '));
   if(JSON.stringify(on.at(-1))!==JSON.stringify(to))failures.push(name+' '+a.id+'→'+b.id+': the tip did not end at its place');
   if(sizes.size>1)failures.push(name+' '+a.id+'→'+b.id+': the tip view changed size on screen ('+[...sizes].join(', ')+')');
   if(reduced){if(on.length!==1)failures.push(name+' '+a.id+'→'+b.id+': '+on.length+' placements under reduced motion (one expected)')}
   else{
    // Two tips held at the window's edge can lie a few pixels apart: nothing to glide there.
    const far=Math.abs(to.x+to.width/2-(from.x+from.width/2))>=12;
    if(far&&mids.length<3)failures.push(name+' '+a.id+'→'+b.id+': the tip jumped ('+mids.length+' steps between the two buttons)');
    // It starts where the last tip was (same middle) and heads toward the new button.
    // (Its middle on the last tip's middle, kept inside the window.)
    const [W]=win.getContentSize(),want=on[0]&&Math.max(0,Math.min(from.x+from.width/2-on[0].width/2,W-on[0].width));
    if(far&&on[0]&&Math.abs(on[0].x-want)>2)failures.push(name+' '+a.id+'→'+b.id+': the glide starts at x '+on[0].x+', the last tip was at x '+want);
   }
  }
  move({x:640,y:600});await pause(600);
  if(tipView()?.getVisible?.()!==false&&seen(tipView().getBounds()))failures.push(name+': the tip stayed after the pointer left');
 }
 await js('pref.reducedMotion=false;save();kex.appearance();true');
 clearInterval(watcher);
 for(const x of failures)console.log('FAIL '+x);
 assert.deepEqual(failures,[]);
 console.log('PASS tip glide: a toolbar tip glides to the next button on the spring curve (moves only, its size set while parked), first show and hide unchanged, straight to its place under reduced motion, Arabic and English.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL tip glide:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
