'use strict';
// The standalone windows (Hark card, failure page) wear the chosen
// colours at open and follow a change while open; websites never get them, and the floating browser never follows them (docs/project/themes.md, ي5). Real app, throwaway profile,
// neutral sample data, no network. Text contrast is measured on real pixels: the window with its text hidden, composited
// over white (the worst backdrop of a see-through window).
const {app,BrowserWindow,session,webContents}=require('electron');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-standalone-'));app.setPath('userData',profile);
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',floatingBrowserEnabled:true}));
app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const THEME=require('../ui/theme-preferences.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,test,timeout=15000){const end=Date.now()+timeout;let last;while(Date.now()<end){try{const v=await test();if(v)return v}catch(e){last=e}await pause(60)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const run=(wc,code)=>wc.executeJavaScript(code,true);
const find=part=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL().includes(part));
const FIRST=['#3f74d1','#ffc56a','#bf3060'],SECOND=['#9479ec','#9fd46e'];
// Lowest contrast of every text element against the pixels under it.
async function textContrast(wc,label,selectors){
 const shots=process.env.KINAN_STANDALONE_SHOTS;
 // Entrance animations are stopped before anything is read, or a half-faded page is measured.
 const still=await wc.insertCSS('*,*::before,*::after{transition:none!important;animation:none!important}');await pause(150);
 if(shots){wc.invalidate();await pause(250);fs.mkdirSync(shots,{recursive:true});fs.writeFileSync(path.join(shots,'standalone-'+label.replace(/[^a-z0-9]+/gi,'-')+'.png'),(await wc.capturePage()).toPNG())}
 const boxes=await run(wc,`(()=>{const c=document.createElement('canvas').getContext('2d',{willReadFrequently:true});
  const parse=v=>{c.clearRect(0,0,1,1);c.fillStyle=v;c.fillRect(0,0,1,1);const d=c.getImageData(0,0,1,1).data;return[d[0],d[1],d[2],d[3]/255]};
  return ${JSON.stringify(selectors)}.flatMap(sel=>[...document.querySelectorAll(sel)].slice(0,4).map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);let o=1;for(let n=e;n;n=n.parentElement)o*=+getComputedStyle(n).opacity;const col=parse(e.matches('input:placeholder-shown')?getComputedStyle(e,'::placeholder').color:s.color);col[3]*=o;return{sel,col,x:r.x,y:r.y,w:r.width,h:r.height}})).filter(b=>b.w>3&&b.h>3)})()`);
 assert(boxes.length>=selectors.length,label+': every measured text exists '+JSON.stringify(boxes.map(b=>b.sel)));
 const key=await wc.insertCSS('*,*::before,*::after{transition:none!important;animation:none!important;color:transparent!important;text-shadow:none!important;caret-color:transparent!important;-webkit-text-stroke:0!important}*::placeholder{color:transparent!important}svg,img{visibility:hidden!important}');
 await pause(250);wc.invalidate();await pause(150);
 const image=await wc.capturePage(),size=image.getSize(),bitmap=image.toBitmap(),css=await run(wc,'[innerWidth,innerHeight]'),k=size.width/css[0];
 await wc.removeInsertedCSS(key);await wc.removeInsertedCSS(still);
 const lum=([r,g,b])=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(r)+.7152*f(g)+.0722*f(b)};
 const results=[];
 for(const box of boxes){
  let worst=99;
  for(const fx of [.1,.3,.5,.7,.9])for(const fy of [.2,.5,.8]){
   const x=Math.min(size.width-1,Math.round((box.x+box.w*fx)*k)),y=Math.min(size.height-1,Math.round((box.y+box.h*fy)*k)),i=(y*size.width+x)*4,a=bitmap[i+3]/255;
   const under=[bitmap[i+2],bitmap[i+1],bitmap[i]].map(v=>v+(1-a)*255);
   const ink=box.col.slice(0,3).map((v,n)=>v*box.col[3]+under[n]*(1-box.col[3]));
   const [p,q]=[lum(ink),lum(under)];worst=Math.min(worst,(Math.max(p,q)+.05)/(Math.min(p,q)+.05));
  }
  results.push({sel:box.sel,ratio:Math.round(worst*100)/100});
 }
 const bad=results.filter(r=>r.ratio<4.5);
 assert(!bad.length,label+': text under 4.5:1 '+JSON.stringify(bad));
 return Math.min(...results.map(r=>r.ratio));
}
const lowest=[];const measure=async(wc,label,sel)=>lowest.push(label+' '+await textContrast(wc,label,sel));
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL standalone colours deadline\n');app.exit(1)},240000);
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',request=>new URL(request.url).hostname==='broken.test'?Response.error():new Response('<!doctype html><html><head><title>Site</title></head><body style="background:#fff"><h1 class="kx">A website</h1></body></html>',{headers:{'content-type':'text/html'}}));
 let shell;await until('shell',async()=>{shell=BrowserWindow.getAllWindows().map(w=>w.webContents).find(w=>w.getURL().endsWith('/ui/index.html'));return shell&&run(shell,'typeof browser!=="undefined"&&!!browser.activeId&&uiPreferencesRestored')});
 const setColours=async(stops,extra='')=>{await run(shell,`Object.assign(pref.look,{accent:'custom',customColor:'${stops[0]}',customAccent:'',customGradient:${JSON.stringify(stops)},accentGradient:true});${extra};save();applyTheme();kex.appearance()`)};
 await setColours(FIRST,"pref.theme='soft';pref.highContrast=false");

 // ---- the floating browser keeps its own look (manager's order): a colour change while it is open changes nothing ----
 const bar=await until('floating bar',()=>find('/electron/floating/floating-bar.html'));
 await until('floating bar ready',()=>run(bar,`!!document.querySelector('#search svg')&&!!document.querySelector('#q').placeholder`));
 const look=wc=>run(wc,`JSON.stringify([document.documentElement.getAttribute('style'),document.body.getAttribute('style'),...[...document.querySelectorAll('html,body,body *')].map(e=>{const s=getComputedStyle(e);return[s.backgroundColor,s.backgroundImage,s.color,s.borderColor,s.outlineColor,s.borderRadius].join('|')})])`);
 // The bar's own controls change by themselves: every 3 s it asks the real services (refreshControls in
 // floating-bar.js) and the ad blocker and video-skip buttons turn pressed (background #ffffff22, a .12 s transition)
 // a moment after the bar is ready. Taken before that, the baseline differed from the next look with no colour change
 // at all ("does not follow the main browser" failed on every branch, owner audit 2026-12-12). So the baseline is
 // taken once the surface is still: the same look twice, more than one poll apart, with nothing changed in between.
 const settled=async(wc,label)=>{let last=await look(wc);for(let i=0;i<8;i++){await pause(3400);const now=await look(wc);if(now===last)return now;last=now}throw Error(label+' never settles by itself')};
 const unmoved=async(wc,label)=>{
  const before=await settled(wc,label);
  for(const change of ["pref.theme='midnight'","pref.theme='soft';pref.highContrast=true","pref.highContrast=false"]){
   await setColours(SECOND,change);await pause(1600);assert.equal(await look(wc),before,label+' does not follow the main browser ('+change+')');
   await setColours(FIRST);
  }
 };
 await unmoved(bar,'floating bar');
 for(const kind of ['history','downloads']){
  assert.equal(await run(bar,`floating.action('${kind}')`),true);
  const panel=await until(kind+' panel',()=>find('/electron/floating/floating-'+kind+'.html'));
  // The panel closes when another window takes the focus; held open here so a busy desktop cannot end the check.
  BrowserWindow.fromWebContents(panel).removeAllListeners('blur');
  await until(kind+' panel text',()=>run(panel,`!!document.querySelector('.empty')&&!!document.getElementById('title').textContent`));
  await unmoved(panel,kind+' panel');
  await run(panel,`floating.action('${kind}-close')`);await until(kind+' closed',()=>panel.isDestroyed());
 }
 assert.equal(await run(bar,'floating.navigate("https://broken.test/x")'),false);
 const status=await until('floating status page',()=>find('/electron/floating/floating-page.html'));
 await until('status text',()=>run(status,`!!document.getElementById('detail').textContent`));
 await unmoved(status,'floating status page');
 const untouched=wc=>run(wc,`(()=>({style:document.documentElement.getAttribute('style'),body:getComputedStyle(document.body).backgroundImage}))()`);
 // ---- KINAN's failure page inside a tab ----
 const stopsOf=wc=>run(wc,`document.documentElement.style.getPropertyValue('--wash-stops')`);
 const painted=(wc,selector)=>run(wc,`getComputedStyle(document.querySelector('${selector}')).backgroundImage`);
 await run(shell,'api.navigate(browser.activeId,"https://broken.test/page")');
  const failure=await until('failure page',()=>webContents.getAllWebContents().find(w=>w.getURL().startsWith('data:text/html')&&decodeURIComponent(w.getURL()).includes('broken.test/page')));
 for(const [theme,dark] of [['soft',false],['midnight',true]]){
  await setColours(FIRST,`pref.theme='${theme}'`);
  const wears=async(stops,label)=>{
   const want=THEME.washColors({accent:'custom',customGradient:stops},dark).join(',');
   await until(label,async()=>await stopsOf(failure)===want);
   assert((await painted(failure,'body')).includes('linear-gradient'),label+' is painted');
  };
  await wears(FIRST,'failure page '+theme);
  await measure(failure,'failure page '+theme,['.eyebrow','h1','.lead','.btn.p span','.btn.g span','.hint','summary','.mark']);
  await setColours(SECOND);await wears(SECOND,'failure page while open '+theme);
  await measure(failure,'failure page '+theme+', second colours',['h1','.lead','.btn.p span','.hint','.mark']);
 }
 await setColours(FIRST,'pref.highContrast=true');
 await until('no gradient on the failure page in high contrast',async()=>await stopsOf(failure)===''&&await painted(failure,'body')==='none');
 await setColours(FIRST,"pref.highContrast=false;pref.theme='soft'");
 // The same tab then shows a website, and a colour change never reaches it.
 await run(shell,'api.navigate(browser.activeId,"https://fixture.test/two")');
 await until('website in the tab',()=>failure.getURL()==='https://fixture.test/two'&&!failure.isLoading());
 await setColours(SECOND);await pause(700);
 assert.deepEqual(await untouched(failure),{style:null,body:'none'},'a website in the tab is not painted');

 // ---- Hark card frame (the Hark page inside it is a website) ----
 await setColours(FIRST);
 await run(shell,'api.harkToggle()');
 const card=await until('Hark card',()=>find('/ui/hark-card.html'));
 for(const [theme,dark] of [['soft',false],['midnight',true]]){
  await setColours(FIRST,`pref.theme='${theme}'`);
  const wears=async stops=>{
   const want=THEME.washColors({accent:'custom',customGradient:stops},dark).join(',');
   await until('Hark card wears '+theme,async()=>await run(card,`document.documentElement.style.getPropertyValue('--wash-stops')`)===want);
   assert((await painted(card,'body')).includes('linear-gradient'),'the Hark card is painted');
  };
  await wears(FIRST);await measure(card,'Hark card '+theme,['#title']);
  await setColours(SECOND);await wears(SECOND);await measure(card,'Hark card '+theme+', second colours',['#title']);
 }
 await setColours(FIRST,'pref.highContrast=true');
 await until('no gradient on the Hark card in high contrast',async()=>await painted(card,'body')==='none');
 await setColours(FIRST,"pref.highContrast=false;pref.theme='soft'");

 fs.writeSync(1,'PASS standalone colours: the floating bar, history, downloads and status page do not follow a colour change while open; failure page and Hark card wear the chosen colours at open and while open; high contrast is flat; websites are not painted. Lowest text contrast per surface: '+lowest.join(' | ')+'\n');
 clearTimeout(deadline);app.exit(0);
}catch(error){fs.writeSync(2,'FAIL standalone colours '+error.stack+'\n');clearTimeout(deadline);app.exit(1)}})();
