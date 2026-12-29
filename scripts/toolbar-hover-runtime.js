'use strict';
// Live check (Sami 2026-12-12, «it shows a highlight on hover over the extensions and the toolbar»): the toolbar and
// extension buttons look on hover, and at rest, exactly as they did before the address-bar work (99a2eabe, the
// baseline in scripts/fixtures/toolbar-hover.json): background, background image, shadow, outline, filter and icon ink,
// light and dark, at 1440 and at 620 with vertical tabs. The pointer is a real mouse move (sendInputEvent), so :hover is
// the browser's own. --update rewrites the fixture (only on the baseline commit). Run: npm run check:toolbar-hover
const {app,BrowserWindow,session,screen}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-toolbar-hover-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
const UPDATE=process.argv.includes('--update'),FIXTURE=path.join(__dirname,'fixtures','toolbar-hover.json');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=20000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL toolbar hover: deadline');app.exit(1)},240000);
// The toolbar row and the tab strip: every button a normal window shows by default, the extensions button among them.
const IDS=['mainmenu','downloadsToolbar','privateToolbar','addons','canvasToolbar','splitToolbar','home','reload','back','forward','harkToggle','newtab','tabSearchButton'];
const move=(x,y)=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(x),y:Math.round(y)});
const LOOK=id=>`(()=>{const b=document.getElementById(${JSON.stringify(id)});if(!b||!b.getClientRects().length||!b.offsetWidth)return null;
 const c=getComputedStyle(b),s=b.querySelector('svg'),sc=s&&getComputedStyle(s);
 return {hover:b.matches(':hover'),bg:c.backgroundColor,bgi:c.backgroundImage,shadow:c.boxShadow,outline:c.outlineStyle,filter:c.filter,opacity:c.opacity,ink:sc?sc.color:c.color}})()`;
// The same colour can serialise as oklch(), oklab(), color(srgb ...) or rgb() on different Chromium runs (the vertical
// rail re-renders its icons while it peeks): compare the colour itself to two oklab decimals, where a real theme change
// still differs.
const num=n=>{const r=Number(n);return Math.abs(r)<0.005?'0':r.toFixed(2)};
const oklabOf=(p,alpha)=>{
 const q=p.map(c=>c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4));
 const l=Math.cbrt(0.4122214708*q[0]+0.5363325363*q[1]+0.0514459929*q[2]);
 const m=Math.cbrt(0.2119034982*q[0]+0.6806995451*q[1]+0.1073969566*q[2]);
 const s=Math.cbrt(0.0883024619*q[0]+0.2817188376*q[1]+0.6299787005*q[2]);
 return 'oklab('+num(0.2104542553*l+0.7936177850*m-0.0040720468*s)+' '+
  num(1.9779984951*l-2.4285922050*m+0.4505937099*s)+' '+
  num(0.0259040371*l+0.7827717662*m-0.8086757660*s)+(alpha===undefined?'':' / '+num(alpha))+')';
};
const canonColour=v=>typeof v==='string'?v
 .replace(/color\(\s*srgb\s+([^)]+)\)/gi,(all,body)=>{
  const [vals,alpha]=body.split('/').map(s=>s.trim());
  return oklabOf(vals.split(/[\s,]+/).map(Number),alpha);
 })
 .replace(/rgba?\(([^)]+)\)/gi,(all,body)=>{
  const [vals,alpha0]=body.split('/').map(s=>s.trim());
  let p=vals.split(/[\s,]+/).map(s=>s.trim()).filter(Boolean),alpha=alpha0;
  if(alpha===undefined&&p.length===4){alpha=p[3];p=p.slice(0,3)}
  return oklabOf(p.slice(0,3).map(s=>s.endsWith('%')?parseFloat(s)/100:Number(s)/255),alpha);
 })
 .replace(/(oklch|oklab)\(([^)]+)\)/gi,(all,fn,body)=>{
  const [vals,alpha]=body.split('/').map(s=>s.trim()),p=vals.split(/[\s,]+/).map(Number);let L,a,b;
  if(fn.toLowerCase()==='oklch'){L=p[0];const h=p[2]*Math.PI/180;a=p[1]*Math.cos(h);b=p[1]*Math.sin(h)}else [L,a,b]=p;
  return 'oklab('+num(L)+' '+num(a)+' '+num(b)+(alpha===undefined?'':' / '+num(alpha))+')';
 })
 :v;
const canonStyle=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,canonColour(v)]));
(async()=>{try{
 await app.whenReady();
 await session.defaultSession.protocol.handle('https',()=>new Response('<!doctype html><meta charset=utf-8><title>صفحة</title><body style="background:#fff">نص',{headers:{'content-type':'text/html; charset=utf-8'}}));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 // Tips are native views over the window: on Windows one can land over its own button and clear the shell's :hover while
 // the shell still sees the button under the point. Tips are not what this check measures (check:tip-steady is).
 await js('pref.showHints=false;save();1');
 await js('kinan.newTab("https://example.com/a");1');await until('page',async()=>!(await js(`document.getElementById('secure').hidden`)));await pause(800);
 const got={},covered=[];
 for(const theme of ['soft','midnight'])for(const [width,vertical] of [[1440,false],[620,true]]){
  await js(`setTheme(${JSON.stringify(theme)});1`);
  const on=await js('document.body.classList.contains("kx-vertical-tabs")');
  if(on!==vertical){await js('receiveCommand("verticalTabs")');await until('vertical '+vertical,async()=>(await js('document.body.classList.contains("kx-vertical-tabs")'))===vertical)}
  // Content size, not window bounds: Windows adds the frame's borders to setBounds, so innerWidth never equalled the
  // requested width there and the check timed out before comparing anything (owner's machine 2026-12-13).
  win.setMinimumSize(400,300);win.unmaximize();win.setContentSize(width,800);await until('width',async()=>(await js('innerWidth'))===width);await pause(500);win.focus();
  for(const id of IDS){
   const key=`${theme==='soft'?'light':'dark'} ${width}${vertical?' vtabs':''} ${id}`;
   const r=await js(`(()=>{const b=document.getElementById(${JSON.stringify(id)});if(!b||!b.getClientRects().length||!b.offsetWidth)return null;const r=b.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
   if(!r)continue;
   move(width/2,700);await pause(300);const rest=await js(LOOK(id));
   // Windows loses a synthetic hover when the real cursor is elsewhere or another window blinks; enter again, read while
   // it is set (after the strip's own transition and the tip's delay), and retry a lost hover instead of calling it covered.
   let hov=null;const trace=[];
   for(let attempt=0;attempt<3&&!hov?.hover;attempt++){
    // No focus() here: on Windows focusing a window whose real cursor is outside it sends the shell a mouse-leave that
    // clears the synthetic hover after it was set (window 620 wide on the owner's screen, 2026-12-13).
    move(r.x-3,r.y);await pause(30);move(r.x,r.y);
    // Read the settled hover: three equal reads in a row. The rail re-renders its rows when the tab list changes, which
    // restarts the icon's colour transition from the rest ink; one read (or two) can still land on a restarted one.
    let last=null,stable=0;
    for(let w=0;w<16&&!hov;w++){
     await pause(120);const cur=await js(LOOK(id));
     if(trace.length<48&&cur)trace.push((cur.hover?'H ':'x ')+cur.ink);
     stable=cur&&cur.hover&&last&&last.hover&&JSON.stringify(cur)===JSON.stringify(last)?stable+1:0;
     last=cur;if(stable>=2)hov=cur;
    }
    if(!hov)hov=last;
   }
   if(!hov){covered.push(key+' unmeasurable');continue}
   if(!hov.hover){
    // A lost synthetic hover on Windows: say what the last samples saw, where the real cursor was and whether the
    // window had focus, so a false "covered" can be told from a real overlap.
    const at=await js(`(()=>{const e=document.elementFromPoint(${r.x},${r.y});if(!e)return '';const t=e.closest&&e.closest('button,[role="button"],.k-ib');return (t&&(t.id||t.getAttribute('aria-label')))||e.id||e.tagName})()`);
    console.log('INFO '+key+' hover lost: '+trace.slice(-6).join(' | ')+' at='+at+' cursor='+JSON.stringify(screen.getCursorScreenPoint())+' bounds='+JSON.stringify(win.getBounds())+' focused='+win.isFocused()+' doc='+await js('document.hasFocus()'));
    covered.push(key+' under '+at);continue
   }
   delete rest.hover;delete hov.hover;got[key]={rest,hover:hov};
  }
  move(width/2,700);await pause(200);
 }
 if(covered.length)console.log('INFO covered by another control: '+covered.join(', '));
 if(UPDATE){fs.mkdirSync(path.dirname(FIXTURE),{recursive:true});fs.writeFileSync(FIXTURE,JSON.stringify(got,null,1)+'\n');console.log('UPDATED '+FIXTURE+' '+Object.keys(got).length);clearTimeout(deadline);return app.exit(0)}
 const want=JSON.parse(fs.readFileSync(FIXTURE,'utf8'));let n=0;
 for(const [key,w] of Object.entries(want)){if(!got[key])continue;n++;
  assert.deepEqual(canonStyle(got[key].rest),canonStyle(w.rest),'at rest as before: '+key);
  assert.deepEqual(canonStyle(got[key].hover),canonStyle(w.hover),'hovered as before: '+key);
 }
 assert.deepEqual(covered,[],'no toolbar button is covered by another control');
 assert(n>=30,'compared '+n+' buttons');
 console.log('PASS toolbar hover: '+n+' toolbar and tab-strip buttons (extensions included) look as on 99a2eabe at rest and hovered, light and dark, 1440 and 620 with vertical tabs');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL toolbar hover:',e&&e.stack||e);clearTimeout(deadline);app.exit(1)}})();
