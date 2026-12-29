'use strict';
// Live check (Electron): the CURRENT tile of the collapsed vertical tab rail (icon rail) carries two corner controls on its
// END side (owner 2026-12-06, plan A §4): the × centred on the top end corner, the speaker (mute / unmute) centred on the
// bottom end corner. Each is an 18px disc (glyph 9-11px), half outside the tile, so neither ever overlaps the site icon;
// each is a 26px hit area and the rest of the tile selects the tab. Clicking the speaker toggles mute; the favicon stays;
// muted = struck-through speaker (volume-off) in the --muted colour in the same disc. The speaker is armed only 400ms
// after the tile becomes current (KINAN_CLOSE_GUARD) and ignores a second click of a double-click (detail>1). The discs are
// never clipped by the rail (AR and EN, first tile, pinned tile). A sounding BACKGROUND tile keeps only the small status
// dot: a click anywhere on it selects it, never mutes. Other modes (strip, expanded list) keep their speaker in the LEAD.
// Run: npm run check:rail-corner-controls   (KINAN_RAIL_CORNER_SHOTS=<folder> saves cropped rail pictures)
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-rail-corner-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const COLORS=['#d93025','#1a73e8','#188038','#f29900'];
const fav=i=>`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="${COLORS[i%COLORS.length]}"/></svg>`;
const server=http.createServer((req,res)=>{const m=req.url.match(/^\/fav\/(\d+)/);if(m){res.setHeader('content-type','image/svg+xml');return res.end(fav(+m[1]))}
 const n=+(req.url.match(/p(\d+)/)||[0,0])[1];res.setHeader('content-type','text/html; charset=utf-8');
 res.end(`<!doctype html><meta charset="utf-8"><title>Page ${n}</title><link rel="icon" href="/fav/${n}"><body></body>`)}).listen(0,'127.0.0.1');
require('../electron/main.js');
const SHOTS=process.env.KINAN_RAIL_CORNER_SHOTS||'';
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});
const away=async()=>{move({x:700,y:600});await pause(300)};
async function click(p,count=1){move(p);await pause(40);
 win.webContents.sendInputEvent({type:'mouseDown',x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:count});await pause(30);
 win.webContents.sendInputEvent({type:'mouseUp',x:Math.round(p.x),y:Math.round(p.y),button:'left',clickCount:count});await pause(60)}
const pageWc=n=>webContents.getAllWebContents().find(w=>w.getURL().endsWith('/p'+n));
const tabSel=n=>`#verticalTabs .tab[data-activate="${n}"]`;
const muted=id=>js(`!!browser.tabs.find(t=>t.id===${id})?.muted`);
// Everything the geometry asserts need, read in one go from the page.
const GEO=id=>`(()=>{const t=document.querySelector(${JSON.stringify(tabSel(id))});if(!t)return null;const R=e=>{if(!e)return null;const r=e.getBoundingClientRect();return{l:r.left,t:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height,x:r.left+r.width/2,y:r.top+r.height/2}};
 const shown=e=>!!e&&getComputedStyle(e).display!=='none'&&e.getBoundingClientRect().width>0;
 const ctl=sel=>{const b=[...t.querySelectorAll(sel)].find(shown);if(!b)return null;const before=getComputedStyle(b,'::before'),svg=b.querySelector('svg');
  const bb=b.getBoundingClientRect(),left=bb.left+(parseFloat(before.left)||0); // the disc is ::before (absolute, so its left/top resolve to px)
  return{discBox:{l:left,t:bb.top+(parseFloat(before.top)||0),r:left+parseFloat(before.width),b:bb.top+(parseFloat(before.top)||0)+parseFloat(before.height)},box:R(b),disc:{w:parseFloat(before.width)||0,h:parseFloat(before.height)||0,content:before.content,radius:before.borderRadius},glyph:svg?R(svg):null,
   colour:getComputedStyle(svg||b).color,tip:b.getAttribute('data-k-tip')||'',title:b.getAttribute('title'),muted:b.classList.contains('is-muted'),pressed:b.getAttribute('aria-pressed'),html:svg?svg.outerHTML:''}};
 const mark=t.querySelector('.tab-mark'),img=mark&&(mark.querySelector('img,svg')||mark);
 const clips=[];for(let e=t.parentElement;e&&e!==document.body;e=e.parentElement){const s=getComputedStyle(e);if(s.overflowX!=='visible'||s.overflowY!=='visible'||s.contain.includes('paint'))clips.push({sel:e.id?'#'+e.id:e.className.toString().slice(0,40),...R(e)})}
 const v=getComputedStyle(document.documentElement);
 return{tile:R(t),mark:R(img),markOp:+getComputedStyle(mark).opacity,close:ctl('.tabclose'),sound:ctl('[data-tab-audio]'),pip:(()=>{const p=t.querySelector('.tab-pip');return shown(p)?{op:+getComputedStyle(p).opacity,box:R(p),pe:getComputedStyle(p).pointerEvents}:null})(),
  lead:R(t.querySelector('.tab-symbol')),rail:R(document.getElementById('verticalTabs')),rtl:document.documentElement.dir==='rtl',clips,mutedInk:getComputedStyle(document.body).getPropertyValue('--muted').trim()}})()`;
const HITS=(id,points)=>`(()=>{const t=document.querySelector(${JSON.stringify(tabSel(id))});return ${JSON.stringify(points)}.map(([x,y])=>{const h=document.elementFromPoint(x,y);return !h?'none':h.closest('.tabclose')?'close':h.closest('[data-tab-audio]')?'sound':h.closest('.tab')===t?'tile':'other'})})()`;
const colourOf=v=>js(`(()=>{const e=document.createElement('i');e.style.color=${JSON.stringify(v)};document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c})()`);
const inter=(a,b)=>a.l<b.r&&b.l<a.r&&a.t<b.b&&b.t<a.b;
async function shot(name,id){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});const img=await win.webContents.capturePage(),s=img.getSize();
 const rail=await js(`(()=>{const r=document.getElementById('verticalTabs').getBoundingClientRect();return{x:Math.max(0,Math.floor(r.left)),w:Math.ceil(r.width)}})()`);
 fs.writeFileSync(path.join(SHOTS,name+'.png'),img.crop({x:rail.x,y:0,width:Math.min(rail.w,s.width-rail.x),height:Math.min(s.height,420)}).toPNG())}
async function geometry(tag,id,sounding){
 const g=await js(GEO(id));check(!!g,`${tag}: tile found`);if(!g)return null;
 const endX=g.rtl?g.tile.l:g.tile.r;
 for(const [name,c,cornerY] of [['×',g.close,g.tile.t],['speaker',g.sound,g.tile.b]]){
  if(name==='speaker'&&!sounding){check(!c,`${tag}: a silent current tile has no speaker`);continue}
  check(!!c,`${tag}: ${name} control is shown`);if(!c)continue;
  check(Math.abs(c.box.w-26)<=0.5&&Math.abs(c.box.h-26)<=0.5,`${tag}: ${name} hit area 26×26 (${c.box.w.toFixed(1)}×${c.box.h.toFixed(1)})`);
  check(Math.abs(c.disc.w-18)<=0.5&&Math.abs(c.disc.h-18)<=0.5&&/50%|9px/.test(c.disc.radius),`${tag}: ${name} drawn as an 18px disc (${c.disc.w}×${c.disc.h}, radius ${c.disc.radius})`);
  check(c.glyph&&c.glyph.w>=9&&c.glyph.w<=11.5,`${tag}: ${name} glyph 9-11px (${c.glyph&&c.glyph.w.toFixed(1)})`);
  const d=c.discBox,dx=d.l+9,dy=d.t+9,gx=c.glyph?c.glyph.x:0,gy=c.glyph?c.glyph.y:0;
  check(Math.abs(dx-endX)<=1&&Math.abs(dy-cornerY)<=1,`${tag}: ${name} disc centred on the tile's ${name==='×'?'top':'bottom'} END corner (Δ ${(dx-endX).toFixed(1)}, ${(dy-cornerY).toFixed(1)})`);
  check(Math.abs(gx-dx)<=0.75&&Math.abs(gy-dy)<=0.75,`${tag}: ${name} glyph centred in its disc (Δ ${(gx-dx).toFixed(1)}, ${(gy-dy).toFixed(1)})`);
  check(c.box.l<=d.l+0.5&&c.box.r>=d.r-0.5&&c.box.t<=d.t+0.5&&c.box.b>=d.b-0.5,`${tag}: ${name} 26px area covers its disc`);
  const disc=d;
  check(!inter(disc,g.mark),`${tag}: ${name} disc does not overlap the site icon`);
  check(c.tip&&c.title==null,`${tag}: ${name} names itself in KINAN's tip, no native title («${c.tip}»)`);
  // every edge of the disc and of its 26px area takes the pointer: nothing clips or covers it (rail, scroller, next tile)
  // the disc and the round 26px target take the pointer: nothing clips or covers them (rail, scroller, next tile). Only
  // the target's outer side may run past the rail's edge (where the page begins), by 4px at most.
  const hit=name==='×'?'close':'sound',out=g.rtl?-1:1,pts=[[dx,dy],[dx-8,dy],[dx+8,dy],[dx,dy-8],[dx,dy+8],[c.box.x-12*out,c.box.y],[c.box.x,c.box.y-12],[c.box.x,c.box.y+12],[g.rtl?g.rail.l+1:g.rail.r-1,c.box.y]];
  const hits=await js(HITS(id,pts));
  check(hits.every(h=>h===hit),`${tag}: ${name} disc and round 26px target are whole (not clipped/covered): ${hits.join(',')}`);
  const past=g.rtl?g.rail.l-c.box.l:c.box.r-g.rail.r;check(past<=4.5,`${tag}: ${name} target runs at most 4px past the rail edge (${past.toFixed(1)})`);
  const reach=Math.hypot(Math.max(g.mark.l-c.box.x,0,c.box.x-g.mark.r),Math.max(g.mark.t-c.box.y,0,c.box.y-g.mark.b));check(reach>=13,`${tag}: ${name} round target stays off the site icon (nearest icon point ${reach.toFixed(1)}px from its centre)`);
  for(const clip of g.clips)check(disc.l>=clip.l-0.5&&disc.r<=clip.r+0.5&&disc.t>=clip.t-0.5&&disc.b<=clip.b+0.5&&c.box.t>=clip.t-0.5&&c.box.b<=clip.b+0.5,`${tag}: ${name} disc (and the target's height) inside the clipping box of ${clip.sel}`);
 }
 // the rest of the tile selects: the icon and the start half
 const inner=[[g.mark.x,g.mark.y],[g.mark.l+1,g.mark.t+1],[g.mark.r-1,g.mark.b-1],[g.mark.l+1,g.mark.b-1],[g.mark.r-1,g.mark.t+1],[g.rtl?g.tile.r-4:g.tile.l+4,g.tile.y],[g.tile.x,g.tile.t+3],[g.tile.x,g.tile.b-3]];
 const hi=await js(HITS(id,inner));check(hi.every(h=>h==='tile'),`${tag}: icon and the rest of the tile select the tab: ${hi.join(',')}`);
 if(g.close&&g.sound)check(!inter(g.close.box,g.sound.box),`${tag}: × and speaker areas do not overlap`);
 check(!g.pip||g.pip.op<0.05,`${tag}: no second sound mark on the current tile (the disc is the status)`);
 return g;
}
app.whenReady().then(async()=>{try{
 await until('window',()=>(win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'))),20000);
 win.setBounds({x:0,y:0,width:1200,height:720});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof kex!=='undefined'"),30000);
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");
 const port=server.address().port;
 for(let i=0;i<4;i++){await js(`kinan.newTab('http://127.0.0.1:${port}/p${i}')`);await pause(250)}
 await until('pages',()=>[0,1,2,3].every(n=>pageWc(n)),15000);await pause(800);
 for(const n of [1,3])pageWc(n).emit('audio-state-changed',{audible:true});
 const ids=await until('sound reaches the shell',async()=>{const v=JSON.parse(await js(`JSON.stringify(browser.tabs.filter(t=>t.audible).map(t=>t.id))`));return v.length===2&&v},5000).catch(()=>[]);
 const cur=await js('browser.activeId'),bg=ids.find(i=>i!==cur);
 check(ids.length===2&&ids.includes(cur)&&bg,'the current tab and a background tab are sounding');
 const silent=await js(`browser.tabs.find(t=>!t.audible&&/\\/p\\d$/.test(t.url||''))?.id`);
 for(const lang of ['ar','en']){
  await js(`(()=>{setLanguage('${lang}');pref.verticalTabs=true;pref.verticalTabsIcons=true;save();kex.appearance();refresh();return 1})()`);
  await pause(1000);await away();
  const tag=`${lang} rail`;
  const T=await js(`({mute:t('tabMute'),unmute:t('tabUnmute')})`);
  // --- current sounding tile at rest
  const g=await geometry(`${tag} current playing`,cur,true);await shot(`${lang}-corner-rest`,cur);
  if(g?.sound){
   // playing: the theme's foreground accent (--accent-text: the light ink in dark themes, where --accent is a fill)
   check(g.sound.colour===await colourOf('var(--accent-text,var(--accent))'),`${tag}: playing glyph in --accent-text (${g.sound.colour})`);
   check(g.sound.tip.startsWith(T.mute),`${tag}: speaker tip says «${T.mute}» (${g.sound.tip})`);
   // --- click mutes (armed: the tile became current long ago); favicon stays; muted look
   await click({x:g.sound.box.x,y:g.sound.box.y});
   check(await until('muted',()=>muted(cur),3000).catch(()=>false),`${tag}: clicking the speaker mutes`);await pause(250);await away();
   const m=await geometry(`${tag} current muted`,cur,true);
   if(m?.sound){const ink=await colourOf('var(--muted)');
    check(m.sound.muted&&m.sound.pressed==='true'&&m.sound.html.includes(await js(`(()=>{const x=document.createElement('i');x.innerHTML=KinanIcons.svg('volume-off');return x.querySelector('svg').innerHTML})()`)),`${tag}: muted = struck-through speaker (volume-off, pressed)`);
    check(m.sound.colour===ink,`${tag}: muted glyph in --muted (${m.sound.colour} vs ${ink})`);
    check(m.sound.tip.startsWith(T.unmute),`${tag}: muted tip says «${T.unmute}»`);
    check(m.markOp>0.95,`${tag}: the site icon stays when muted (opacity ${m.markOp})`);}
   check(await js(`!!browser.tabs.find(t=>t.id===${cur})`)&&(await js('browser.activeId'))===cur,`${tag}: muting neither closed nor switched the tab`);
   await shot(`${lang}-corner-muted`,cur);
   // --- a second click of a double-click is ignored; a fresh single click unmutes
   await click({x:m.sound.box.x,y:m.sound.box.y},2);await pause(400);
   check(await muted(cur),`${tag}: a double-click's second click (detail 2) does not toggle`);
   await click({x:m.sound.box.x,y:m.sound.box.y});
   check(await until('unmuted',async()=>!(await muted(cur)),3000).catch(()=>false),`${tag}: a second single click unmutes`);await pause(250);
  }
  // --- dark theme: the playing glyph reads on its disc (contrast ≥3:1 for a non-text mark)
  if(lang==='ar'){await js("setTheme('midnight')");await pause(700);await away();
   const ratio=await js(`(()=>{const b=document.querySelector(${JSON.stringify(tabSel(cur)+' .tab-sound')});if(!b)return 0;const cv=document.createElement('canvas').getContext('2d');
    const rgb=c=>{cv.fillStyle='#000';cv.fillStyle=c;cv.fillRect(0,0,1,1);const d=cv.getImageData(0,0,1,1).data;return[d[0],d[1],d[2]]};
    const L=c=>{const v=rgb(c).map(x=>{x/=255;return x<=.03928?x/12.92:((x+.055)/1.055)**2.4});return .2126*v[0]+.7152*v[1]+.0722*v[2]};
    const fg=getComputedStyle(b.querySelector('svg')).color,bg=getComputedStyle(b,'::before').backgroundColor,a=L(fg),c=L(bg);return (Math.max(a,c)+.05)/(Math.min(a,c)+.05)})()`);
   check(ratio>=3,`${tag} dark: playing speaker glyph contrast on its disc ${ratio.toFixed(2)}:1 ≥ 3:1`);await shot(`${lang}-corner-dark`,cur);
   await js("setTheme('soft')");await pause(700);await away()}
  // --- background sounding tile: status dot only, a click anywhere selects it (never mutes)
  const b=await js(GEO(bg));
  check(b&&!b.sound,`${tag}: a sounding background tile has no speaker control (${b&&b.sound?'speaker shown':'none'})`);
  check(b&&b.pip&&b.pip.op>0.9&&b.pip.pe==='none',`${tag}: a sounding background tile shows the status dot (no hit area)`);
  check(b&&Math.abs(b.lead.w-22)<=0.5,`${tag}: its icon slot is not grown for a speaker (${b&&b.lead.w}px)`);
  check(b&&!b.close,`${tag}: background tile has no ×`);
  if(b){const hits=await js(HITS(bg,[[b.mark.x,b.mark.y],[b.pip?b.pip.box.x:b.mark.x,b.pip?b.pip.box.y:b.mark.y]]));check(hits.every(h=>h==='tile'),`${tag}: icon and dot of the background tile select it: ${hits}`);
   await click({x:b.pip?b.pip.box.x:b.mark.x,y:b.pip?b.pip.box.y:b.mark.y});
   check(await until('selected',async()=>(await js('browser.activeId'))===bg,3000).catch(()=>false),`${tag}: clicking the background tile's dot selects it`);
   check(!(await muted(bg)),`${tag}: and does not mute it`);
   // --- the speaker of the tile that just became current is not armed for 400ms
   await pause(60);const n=await js(GEO(bg));
   if(n?.sound){await click({x:n.sound.box.x,y:n.sound.box.y});await pause(150);
    check(!(await muted(bg)),`${tag}: speaker ignores a click within 400ms of the tile becoming current`);
    await pause(450);await click({x:n.sound.box.x,y:n.sound.box.y});
    check(await until('muted bg',()=>muted(bg),3000).catch(()=>false),`${tag}: after 400ms the speaker mutes`);
    await pause(200);await click({x:n.sound.box.x,y:n.sound.box.y});await until('unmuted bg',async()=>!(await muted(bg)),3000).catch(()=>false);
   }else check(false,`${tag}: the newly current sounding tile shows its speaker`);
   await geometry(`${tag} newly current`,bg,true);
  }
  // --- keyboard: Enter on the focused speaker toggles (no pointer gesture, never guarded)
  await js(`api.activate(${cur})`);await pause(700);
  await js(`document.querySelector(${JSON.stringify(tabSel(cur)+' [data-tab-audio]')})?.click()`);
  check(await until('kbd mute',()=>muted(cur),3000).catch(()=>false),`${tag}: a programmatic / keyboard click (detail 0) mutes at once`);
  await js(`document.querySelector(${JSON.stringify(tabSel(cur)+' [data-tab-audio]')})?.click()`);await until('kbd unmute',async()=>!(await muted(cur)),3000).catch(()=>false);
  // --- a silent current tile: × only; the first tile of the scroller and a pinned current tile keep whole discs
  if(silent){await js(`api.activate(${silent})`);await pause(700);await away();await geometry(`${tag} silent current`,silent,false)}
  await js(`api.activate(${cur})`);await pause(400);
  // first tile of the scroller: its top disc must not be cut by the scroller's top edge
  await js(`(async()=>{const f=browser.tabs.find(t=>!t.pinned);if(f&&f.id!==${cur})await api.reorderTab(${cur},f.id,false);return 1})()`).catch(()=>0);await pause(700);await away();
  if((await js(`browser.tabs.find(t=>!t.pinned)?.id`))===cur)await geometry(`${tag} first tile current`,cur,true);else check(false,`${tag}: could not move the current tab first`);
  await js(`(async()=>{await api.pinTab?.(${cur},true);return 1})()`).catch(()=>0);await pause(800);await away();
  if(await js(`!!browser.tabs.find(t=>t.id===${cur})?.pinned`)){await geometry(`${tag} pinned current`,cur,true);await js(`(async()=>{await api.pinTab?.(${cur},false);return 1})()`).catch(()=>0);await pause(600)}
  else console.log('note: pinning not reachable from the test (api.pinTab) — pinned case skipped');
 }
 // --- other modes keep their own speaker in the LEAD, no corner speaker
 await js("(()=>{pref.verticalTabsIcons=false;save();kex.appearance();refresh();return 1})()");await pause(900);
 const list=await js(`(()=>{const t=document.querySelector('#verticalTabs .tab.current');const a=t&&t.querySelector('.tab-symbol>.tab-audio'),s=[...t.querySelectorAll('.tab-sound')].filter(e=>getComputedStyle(e).display!=='none');return{audio:!!a&&a.tagName==='BUTTON',corner:s.length}})()`);
 check(list.audio&&!list.corner,'expanded list: speaker stays in the LEAD, no corner speaker');
 await js("(()=>{pref.verticalTabs=false;save();kex.appearance();refresh();return 1})()");await pause(900);
 const strip=await js(`(()=>{const t=document.querySelector('#tabs .tab.current');const a=t.querySelector('.tab-symbol>.tab-audio'),p=t.querySelector('.tab-pip'),s=[...t.querySelectorAll('.tab-sound')].filter(e=>getComputedStyle(e).display!=='none');return{audio:!!a,pip:!!p&&getComputedStyle(p).pointerEvents==='none',corner:s.length}})()`);
 check(strip.audio&&strip.pip&&!strip.corner,'strip: pip and LEAD speaker as before, no corner speaker');
 console.log(`rail corner controls: ${passed} passed, ${failures.length} failed`);
 app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
