'use strict';
// Live check of the tab anatomy (ui/tab-anatomy.css, tileOf in ui/app-toolbar.js) in the real app: the horizontal strip,
// the vertical list and the vertical icon rail, with a site in several accounts, a tab in an account and a split, in
// Arabic (RTL) and English (LTR), at 1280px and 800px.
//   - LEAD (icon, sound pip, speaker), title, × and the account edge never overlap, and nothing is drawn outside its tile;
//   - × and speaker targets are at least 26px; background icon tiles have no × and no speaker button (even hovered);
//   - the click guard: a pointer click on a × within 400ms of its tab becoming current (or of hover-expand revealing it)
//     does not close; after that it does; middle-click on a background tile still closes it;
//   - hover-expand is unchanged: the same 220 / 420 / 320 ms and 300 / 250 ms rail peek, the open sizes 0.9.167 ships;
//   - the × has no coloured ring, border or shadow on hover or keyboard focus (a neutral fill); keyboard focus adds the
//     tab's 2px accent outline (UI audit B8).
// Run: npm run check:tab-anatomy (KINAN_TAB_SHOTS=<folder> saves strip pictures; KINAN_TAB_THEMES=light,dark adds the dark theme).
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-tab-anatomy-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const COLORS=['#d93025','#1a73e8','#188038','#f29900','#9334e6','#007b83','#c5221f','#5f6368'];
const fav=i=>`<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><rect width="32" height="32" rx="7" fill="${COLORS[i%COLORS.length]}"/></svg>`;
const server=http.createServer((req,res)=>{const m=req.url.match(/^\/fav\/(\d+)/);if(m){res.setHeader('content-type','image/svg+xml');return res.end(fav(+m[1]))}
 const n=+(req.url.match(/p(\d+)/)||[0,0])[1];res.setHeader('content-type','text/html; charset=utf-8');
 res.end(`<!doctype html><meta charset="utf-8"><title>${n%2?'صفحة طويلة العنوان رقم ':'A rather long page title number '}${n}</title><link rel="icon" href="/fav/${n}"><body style="background:#fff">${req.url}</body>`)}).listen(0,'127.0.0.1');
require('../electron/main.js');
const SHOTS=process.env.KINAN_TAB_SHOTS||'',THEMES=(process.env.KINAN_TAB_THEMES||'light').split(',');
// Hover-expand open size of the site tile as 0.9.167 ships it (owner 2026-12-06: the current 0.9.167 behaviour is the
// reference). Timers and the strip/rail sizes are 0.9.165's; the list opens 184px wide (0.9.165 measured 186).
const EXPECT={timers:{open:220,peek:420,fold:320,railIn:300,railOut:250},openSound:160,
 open:{'ar horizontal':[160,40],'en horizontal':[160,40],'ar list':[184,180],'en list':[184,180],'ar rail':[48,183],'en rail':[48,183]}};
let win;const failures=[],passes=[];
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(40)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const check=(ok,msg)=>{(ok?passes:failures).push(msg);if(!ok)console.log('FAIL '+msg)};
const at=p=>({x:Math.round(p.x),y:Math.round(p.y)});
const move=p=>{if(p)win.webContents.sendInputEvent({type:'mouseMove',...at(p)})};
const press=(type,p,button='left')=>{if(p)win.webContents.sendInputEvent({type,...at(p),button,clickCount:1})};
async function click(p,button='left'){if(!p)return;move(p);await pause(30);press('mouseDown',p,button);await pause(30);press('mouseUp',p,button)}
const state=()=>js('({active:browser.activeId,split:browser.split&&browser.split.ids,tabs:browser.tabs.map(t=>({id:t.id,u:t.url,g:t.siteGroup,a:t.accountId,au:!!t.audible,m:!!t.muted}))})');
const idOf=async n=>(await state()).tabs.find(t=>t.u.endsWith('/p'+n))?.id;
const centre=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`);
const away=async()=>{move({x:640,y:700});await js('document.activeElement?.blur()');await pause(450)};
// Every tab's parts. A part counts when it is laid out (display not none); "visible" = drawn now (opacity > 0).
const MEASURE=`(()=>{const B=e=>{if(!e)return null;const s=getComputedStyle(e),r=e.getBoundingClientRect();if(s.display==='none'||!r.width||!r.height)return null;
  return{x:r.left,y:r.top,r:r.right,b:r.bottom,w:r.width,h:r.height,vis:+s.opacity>0.05&&s.visibility!=='hidden',pe:s.pointerEvents!=='none'}};
 const rtl=document.documentElement.dir==='rtl';
 return [...document.querySelectorAll('#tabs .tab')].filter(t=>t.getBoundingClientRect().width>0).map(t=>{const s=getComputedStyle(t),bw=parseFloat(s.borderTopWidth)||0,sc=t.getBoundingClientRect().width/(t.offsetWidth||1);
  const name=t.querySelector(':scope>.tabname'),nb=B(name);let opaque=nb;
  // The readable part of a title: its content box (no padding), less the faded end when a mask is on.
  if(nb){const ns=getComputedStyle(name);opaque={...nb,x:nb.x+(parseFloat(ns.paddingLeft)||0),r:nb.r-(parseFloat(ns.paddingRight)||0)}}
  if(nb&&nb.vis){const m=getComputedStyle(name).maskImage||getComputedStyle(name).webkitMaskImage;if(m&&m!=='none')opaque=rtl?{...opaque,x:nb.x+34}:{...opaque,r:nb.r-34}}
  return{id:+t.dataset.activate,cls:t.className,current:t.classList.contains('current'),open:t.classList.contains('accounts-open'),site:t.classList.contains('site-group'),split:t.classList.contains('split-group'),pinned:t.classList.contains('pinned'),
   tile:B(t),border:bw*sc,mark:B(t.querySelector('.tab-mark'))||B(t.querySelector(':scope>.tab-symbol')),pip:B(t.querySelector('.tab-pip')),audio:B(t.querySelector('.tab-audio')),sound:B(t.querySelector(':scope>.tab-sound')),close:B(t.querySelector(':scope>.tabclose')),rtl,
   name:nb&&nb.vis?nb:null,opaque:opaque&&opaque.vis?opaque:null,bar:B(t.querySelector('.tab-account-bar')),count:B(t.querySelector('.site-count'))}})})()`;
const ov=(a,b)=>a&&b?Math.max(0,Math.min(a.r,b.r)-Math.max(a.x,b.x))*Math.max(0,Math.min(a.b,b.b)-Math.max(a.y,b.y)):0;
const inside=(a,t,inset=0)=>!a||(a.x>=t.x+inset-.6&&a.r<=t.r-inset+.6&&a.y>=t.y+inset-.6&&a.b<=t.b-inset+.6);
function geometry(tag,tabs,mode,{hovered=null}={}){
 const tiles=mode!=='list';
 for(const t of tabs){if(t.open)continue;const k=`${tag} tab ${t.id}${t.current?' (current)':''}${t.site?' (site)':''}${t.split?' (split)':''}`;
  const tile=tiles||t.pinned,bg=tile&&!t.current,rail=mode==='rail';
  // Rail audio (owner 2026-12-06, scripts/rail-corner-controls-runtime.js): a background icon-rail tile has no sound
  // control at all (the dot is status, a click selects the tab); the current tile's speaker is its bottom-end corner disc.
  if(bg){check(!t.close,k+': an icon tile has no ×');if(rail)check((!t.audio||!t.audio.vis)&&!t.sound,k+': a background rail tile has no speaker, even on hover');else check(!t.audio,k+': an icon tile has no speaker button')}
  if(!rail||!t.current)check(!t.sound,k+': the corner speaker is drawn only on the icon rail\'s current tile');
  check(!t.count,k+': no count bubble on the tile');
  // Rail (UI audit G5; owner 2026-12-06): the current tile's × and speaker are 26px hit targets drawn as 18px discs
  // (RAIL_DISC radius) centred on the tile's top and bottom END corners, half outside the tile, clear of the site icon.
  const RAIL_DISC=9,discOf=b=>b?{x:b.x+b.w/2-RAIL_DISC,r:b.x+b.w/2+RAIL_DISC,y:b.y+b.h/2-RAIL_DISC,b:b.y+b.h/2+RAIL_DISC}:null,railCur=rail&&t.current,disc=railCur?discOf(t.close):null,sdisc=railCur?discOf(t.sound):null;
  if(railCur){const endX=t.rtl?t.tile.x:t.tile.r;
   for(const [n,d,y] of [['×',disc,t.tile.y],['speaker',sdisc,t.tile.b]])if(d){const cx=(d.x+d.r)/2,cy=(d.y+d.b)/2;
    check(Math.abs(cx-endX)<=1.6&&Math.abs(cy-y)<=1.6,`${k}: ${n} disc centred on the tile's ${n==='×'?'top':'bottom'} end corner (Δ ${(cx-endX).toFixed(1)}, ${(cy-y).toFixed(1)})`);
    check(ov(d,t.mark)===0,`${k}: ${n} disc clear of the site icon`)}
   if(disc&&sdisc)check(ov(t.close,t.sound)===0,`${k}: × and speaker targets do not overlap`)}
  const parts={mark:t.mark,pip:railCur?null:t.pip,audio:t.audio,close:railCur?null:t.close,bar:t.bar,title:t.name};
  for(const [n,p] of Object.entries(parts))if(p)check(inside(p,t.tile),`${k}: ${n} is drawn inside its tile`);
  for(const n of ['mark','pip','audio','close'])if(parts[n])check(inside(parts[n],t.tile,t.border),`${k}: ${n} stays inside the tile's edge (clear of the account colour)`);
  if(t.close){check(Math.min(t.close.w,t.close.h)>=25.9,`${k}: × target ${t.close.w.toFixed(1)}px ≥ 26px`);
   if(disc){
    // The rail's current tile shows no pip (its speaker disc is the status) and no LEAD speaker (owner 2026-12-06).
    check(!t.pip||!t.pip.vis,`${k}: no pip on the rail's current tile`);check(!t.audio||!t.audio.vis,`${k}: no LEAD speaker on the rail's current tile`);
   }else check(ov(t.close,t.mark)===0&&ov(t.close,t.pip)===0&&ov(t.close,t.audio)===0,`${k}: × clear of the icon, pip and speaker`);
   if(t.close.vis)check(ov(t.close,t.opaque)===0,`${k}: × clear of the readable title`);
   if(t.bar&&mode==='list')check(ov(t.close,t.bar)===0,`${k}: × clear of the account bar`)}
  if(t.audio)check(Math.min(t.audio.w,t.audio.h)>=25.9,`${k}: speaker target ${t.audio.w.toFixed(1)}px ≥ 26px`);
  if(t.name){check(ov(t.name,t.mark)===0&&ov(t.name,t.pip)===0,`${k}: title clear of the icon and pip`);if(t.audio)check(ov(t.name,t.audio)===0,`${k}: title clear of the speaker`)}
  if(t.bar&&mode==='list')check(ov(t.bar,t.mark)===0,`${k}: account bar clear of the icon`);
 }
 // Tiles never cover one another.
 const vis=tabs.filter(t=>!t.open);for(let i=0;i<vis.length;i++)for(let j=i+1;j<vis.length;j++)check(ov(vis[i].tile,vis[j].tile)<1,`${tag}: tabs ${vis[i].id} and ${vis[j].id} do not overlap`);
}
async function neutralClose(tag,sel,how){
 const c=await centre(sel);if(!c){check(false,tag+': × to test is on screen ('+sel+')');return}
 if(how==='hover'){move({x:c.x+3,y:c.y});await pause(60);move(c);await pause(260)}else{await away();await js(`document.querySelector(${JSON.stringify(sel)}).focus({focusVisible:true})`);await pause(220)}
 const st=await js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)}),s=getComputedStyle(e);return{ow:parseFloat(s.outlineWidth)||0,os:s.outlineStyle,bs:s.boxShadow,bt:[s.borderTopWidth,s.borderRightWidth,s.borderBottomWidth,s.borderLeftWidth].map(parseFloat),bc:[s.borderTopColor],bg:s.backgroundColor,hover:e.matches(':hover'),focus:e.matches(':focus-visible'),inner:(()=>{const a=getComputedStyle(e,'::after'),b=getComputedStyle(e,'::before');return [a.content,a.boxShadow,a.outlineStyle,b.content,b.boxShadow]})()}})()`);
 // A colour is neutral when it has (almost) no chroma: rgb channels within 24 of each other, or an oklch/oklab chroma under 0.03.
 const neutral=c=>{const v=(String(c).match(/-?[\d.]+/g)||[]).map(Number);if(/^oklch/.test(c))return v[1]<=0.03||(v.length>3&&v[3]<0.02);if(/^oklab/.test(c))return Math.hypot(v[1],v[2])<=0.03||(v.length>3&&v[3]<0.02);
  if(v.length<3)return true;return Math.max(v[0],v[1],v[2])-Math.min(v[0],v[1],v[2])<=24||(v.length>3&&v[3]<0.02)};
 const colours=s=>String(s).match(/(rgba?|oklch|oklab)\([^)]*\)/g)||[];
 // The mini × keeps its 1.5px ring in the tile colour (a neutral cut-out, never an accent): only coloured edges fail.
 const ringOk=st.bs==='none'||colours(st.bs).every(neutral);
 // Keyboard focus draws the tab's own 2px accent outline (UI audit B8, owner 2026-12-04); hover never draws one.
 const outlineOk=how==='hover'?(st.os==='none'||st.ow===0):(st.os==='solid'&&st.ow===2);
 check(outlineOk&&st.bt.every(w=>w===0)&&ringOk,`${tag}: × on ${how}: ${how==='hover'?'no outline':'the 2px focus outline'}, no border or coloured ring (outline ${st.os} ${st.ow}px, border ${st.bt.join('/')}, shadow ${st.bs})`);
 check(neutral(st.bg),`${tag}: × on ${how} fills with a neutral colour (${st.bg})`);
 check(!/rgb/.test(String(st.inner[1]))&&!/rgb/.test(String(st.inner[4])),`${tag}: × draws no ring through ::before/::after`);
}
const deadline=setTimeout(()=>{console.error('FAIL tab anatomy runtime deadline');app.exit(1)},600000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.unmaximize();win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(600);
 win.webContents.debugger.attach('1.3');await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled',{enabled:true});
 const port=server.address().port,url=n=>`http://127.0.0.1:${port}/p${n}`;
 // The hover-expand timers in the source are the ones 0.9.165 ships.
 const src=fs.readFileSync(path.join(__dirname,'../ui/app-account-tabs.js'),'utf8'),tb=require('./ui-source.js').partSource('app-toolbar.js');
 const m=src.match(/const ACCT_OPEN_MS=(\d+),ACCT_PEEK_MS=(\d+),ACCT_FOLD_MS=(\d+);/);
 check(!!m&&+m[1]===EXPECT.timers.open&&+m[2]===EXPECT.timers.peek&&+m[3]===EXPECT.timers.fold,'hover-expand timers are 220 / 420 / 320 ms');
 check(/setTimeout\(\(\)=>setVtabsPeek\(true\),300\)/.test(tb)&&/setTimeout\(\(\)=>setVtabsPeek\(false\),250\)/.test(tb),'icon rail peek timers are 300 / 250 ms');
 const W=(await js('kinan.accountCreate("Work","purple")'));await js('kinan.accountCreate("Home","amber")');
 const accounts=await js('kinan.accountsList()'),list=(accounts&&(accounts.accounts||accounts))||[];
 const work=list.find(a=>a.name==='Work'),home=list.find(a=>a.name==='Home');check(!!(W&&work&&home),'two accounts created');
 const emitAudible=async id=>{const u=(await state()).tabs.find(t=>t.id===id).u;for(const w of webContents.getAllWebContents())if(!w.isDestroyed()&&w.getURL()===u)w.emit('audio-state-changed',{audible:true});await pause(200)};
 // p0 sound · p1 plain · p2 muted · p3 site in three accounts · p4 a tab in an account · p5+p6 a split (scenario B) · p7 plain.
 async function build(){
  await js(`kinan.splitView('close')`).catch(()=>{});
  const old=(await state()).tabs.map(t=>t.id);
  for(let i=0;i<8;i++)await js(i===4?`kinan.newTab(${JSON.stringify(url(i))},${JSON.stringify(work.id)})`:`kinan.newTab(${JSON.stringify(url(i))})`);
  for(const id of old)await js(`kinan.closeTab(${id})`);
  await until('tabs',async()=>(await state()).tabs.length===8,15000);
  await until('icons',()=>js('browser.tabs.every(t=>!t.loading)'),15000).catch(()=>{});
  const p3=await idOf(3);
  for(const a of [work,home])await js(`kinan.accountAddToTab(${p3},${JSON.stringify(a.id)})`);
  await until('site in three accounts',async()=>{const st=await state(),g=(st.tabs.find(x=>x.id===p3)||{}).g;return !!g&&st.tabs.filter(t=>t.g===g).length===3},10000);
  await js(`kinan.muteTab(${await idOf(2)},true)`);
  const p0=await idOf(0);await js(`kinan.activate(${p0})`);await pause(300);await emitAudible(p0);
  await until('sound shows',async()=>(await state()).tabs.find(t=>t.id===p0).au,4000).catch(()=>check(false,'audible state reached the shell'));
  await pause(500);
 }
 const setMode=async(mode,peek=false)=>{const vertical=mode!=='horizontal',icons=mode==='rail';
  await js(`pref.verticalTabs=${vertical};pref.verticalTabsIcons=${icons};pref.verticalTabsHoverExpand=${peek};save();kex.appearance();refresh()`);
  await until('mode',()=>js(`document.body.classList.contains('kx-vertical-tabs')===${vertical}&&document.body.classList.contains('kx-vertical-icons')===${icons}`));await pause(700)};
 const stripRect=()=>js(`(()=>{const v=document.querySelector('#verticalTabs');if(v&&v.getBoundingClientRect().width){const r=v.getBoundingClientRect();return{x:Math.floor(r.x),y:Math.floor(r.y),width:Math.ceil(r.width),height:Math.min(innerHeight-Math.floor(r.y),520)}}const r=document.querySelector('#browserChrome .tabstrip').getBoundingClientRect();return{x:0,y:0,width:innerWidth,height:Math.ceil(r.bottom)+2}})()`);
 const shot=async name=>{if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});await pause(200);const img=await win.webContents.capturePage(await stripRect());fs.writeFileSync(path.join(SHOTS,name+'.png'),img.toPNG())};
 const siteSel='#tabs .tab.site-group:not(.split-group)';
 for(const theme of THEMES){
  await js(`pref.theme=${JSON.stringify(theme==='dark'?'midnight':'default')};save();typeof applyTheme==='function'&&applyTheme();refresh()`);await pause(500);
  const full=theme===THEMES[0]; // assertions on the first theme; later themes only add pictures
  for(const lang of ['ar','en']){
   await js(`kinan.setLanguage(${JSON.stringify(lang)})`);await until('language',()=>js(`document.documentElement.lang===${JSON.stringify(lang)}`));await pause(400);
   for(const mode of ['horizontal','list','rail']){
    await setMode(mode);await build();
    for(const width of full?[800,1280]:[1280]){
     win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width,height:820});await pause(700);await away();
     const tag=`[${lang} ${mode} ${width}]`,sh=`${theme}_${lang}_${mode}`;
     const rest=await js(MEASURE);if(full)geometry(tag+' rest',rest,mode);
     if(width===1280)await shot(`${sh}_rest`);
     // Hover a background tab (a plain one) and the current one's lead; pictures and geometry while hovered.
     const p1=await idOf(1),c1=await centre(`#tabs .tab[data-activate="${p1}"] .tab-symbol`);
     if(c1){move({x:c1.x+2,y:c1.y});await pause(60);move(c1);await pause(350);if(full)geometry(tag+' hover background',await js(MEASURE),mode);if(width===1280)await shot(`${sh}_hoverbg`)}
     const p0=await idOf(0),c0=await centre(`#tabs .tab[data-activate="${p0}"] .tab-symbol`);
     if(c0){move({x:c0.x+2,y:c0.y});await pause(60);move(c0);await pause(350);
      if(full){const now=await js(MEASURE),cur=now.find(t=>t.id===p0);geometry(tag+' hover current lead',now,mode);
       if(mode==='rail')check(!!cur&&!!cur.sound&&cur.sound.vis&&cur.sound.pe&&(!cur.audio||!cur.audio.vis),tag+': the rail\'s current tile shows its corner speaker (the icon stays the icon)');
       else check(!!cur&&!!cur.audio&&cur.audio.vis&&cur.audio.pe,tag+': hovering the current tab\'s icon shows its speaker');}
      if(width===1280)await shot(`${sh}_hoverlead`)}
     if(!full||width!==1280){await away();continue}
     // × of the current tab: neutral on hover and on keyboard focus.
     await neutralClose(tag+' current tab',`#tabs .tab[data-activate="${p0}"] .tabclose`,'hover');
     if(SHOTS)await shot(`${sh}_hoverx`);
     await neutralClose(tag+' current tab',`#tabs .tab[data-activate="${p0}"] .tabclose`,'focus');
     // The speaker mutes and unmutes with one click (the current tab), and does not activate or close anything.
     {const before=(await state()).tabs.length,c=await centre(`#tabs .tab[data-activate="${p0}"] `+(mode==='rail'?'.tab-sound':'.tab-symbol'));move({x:c.x+1,y:c.y});await pause(80);await click(c);
      await until('muted',async()=>(await state()).tabs.find(t=>t.id===p0)?.m===true,3000).then(()=>check(true,tag+': the speaker mutes')).catch(()=>check(false,tag+': the speaker mutes'));
      check((await state()).tabs.length===before,tag+': the speaker click closes nothing');
      await js(`kinan.muteTab(${p0},false)`);await pause(300)}
     // Hover-expand: same timers as 0.9.165, open size as 0.9.167.
     {await away();const s=await centre(siteSel+' .site-symbol'),t0=Date.now();move({x:s.x+1,y:s.y});await pause(10);move(s);
      await until('opens',()=>js(`!!document.querySelector('${siteSel}.accounts-open')`),3000).catch(()=>{});const took=Date.now()-t0;
      check(took>=EXPECT.timers.open-30&&took<=EXPECT.timers.open+400,`${tag}: hover-expand opens after ~${EXPECT.timers.open}ms (took ${took}ms)`);
      await pause(400);
      const box=await js(`(()=>{const e=document.querySelector('${siteSel}');return[Math.round(e.offsetWidth),Math.round(e.offsetHeight)]})()`);
      const exp=EXPECT.open[`${lang} ${mode}`];console.log(`open size ${lang} ${mode}: ${box.join('x')}`);
      check(!!exp&&Math.abs(box[0]-exp[0])<=1&&Math.abs(box[1]-exp[1])<=1,`${tag}: hover-expand open size ${box.join('×')} = 0.9.167 ${exp&&exp.join('×')}`);
      await shot(`${sh}_accopen`);
      // The account's × chip: inside the open tile, clear of every other mini tab.
      const cell=await js(`(()=>{const t=document.querySelector('${siteSel}');const cells=[...t.querySelectorAll('.site-acc-cell')];const c=cells[1]||cells[0];const r=c.querySelector('.site-acc').getBoundingClientRect();return{x:r.left+r.width/2,y:r.top+r.height/2}})()`);
      move(cell);await pause(300);
      const chip=await js(`(()=>{const t=document.querySelector('${siteSel}'),T=t.getBoundingClientRect(),cells=[...t.querySelectorAll('.site-acc-cell')];const own=cells.find(c=>c.matches(':hover'))||cells[1];
       const x=own.querySelector('.site-acc-close').getBoundingClientRect(),others=cells.filter(c=>c!==own).map(c=>c.querySelector('.site-acc').getBoundingClientRect());
       const o=(a,b)=>Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left))*Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
       return{inTile:x.left>=T.left-.6&&x.right<=T.right+.6&&x.top>=T.top-.6&&x.bottom<=T.bottom+.6,over:others.reduce((s,r)=>s+o(x,r),0),w:x.width}})()`);
      check(chip.inTile,`${tag}: the account × chip stays inside the open tile`);check(chip.over<1,`${tag}: the account × chip is clear of the other mini tabs (${chip.over.toFixed(1)}px²)`);
      await neutralClose(tag+' account ×',`${siteSel} .site-acc-cell:nth-child(2) .site-acc-close`,'hover');
      // Folds 320ms after the pointer leaves.
      const t1=Date.now();move({x:640,y:700});await until('folds',()=>js(`!document.querySelector('#tabs .accounts-open')`),3000).catch(()=>{});const fold=Date.now()-t1;
      check(fold>=EXPECT.timers.fold-30&&fold<=EXPECT.timers.fold+400,`${tag}: hover-expand folds after ~${EXPECT.timers.fold}ms (took ${fold}ms)`);
      // A site tab with sound (here muted) opens to the same size as in 0.9.165 too.
      if(mode==='horizontal'){const rep=await js(`+document.querySelector('${siteSel}').dataset.activate`);await js(`kinan.muteTab(${rep},true)`);await pause(500);
       const s2=await centre(siteSel+' .site-symbol');move({x:s2.x+1,y:s2.y});await pause(10);move(s2);await until('opens',()=>js(`!!document.querySelector('${siteSel}.accounts-open')`),3000).catch(()=>{});await pause(400);
       const w=await js(`Math.round(document.querySelector('${siteSel}').offsetWidth)`);console.log(`open size with sound ${lang}: ${w}`);
       check(Math.abs(w-EXPECT.openSound)<=1,`${tag}: hover-expand open width with sound ${w} = 0.9.165 ${EXPECT.openSound}`);
       const sp=await js(`(()=>{const t=document.querySelector('${siteSel}'),T=t.getBoundingClientRect(),a=[...t.querySelectorAll('.tab-audio,.tab-pip')].find(n=>getComputedStyle(n).display!=='none'),r=a&&a.getBoundingClientRect(),cells=[...t.querySelectorAll('.site-acc')].map(c=>c.getBoundingClientRect());
        const o=(x,y)=>Math.max(0,Math.min(x.right,y.right)-Math.max(x.left,y.left))*Math.max(0,Math.min(x.bottom,y.bottom)-Math.max(x.top,y.top));return !!r&&r.width>8&&r.left>=T.left-.6&&r.right<=T.right+.6&&r.top>=T.top-.6&&r.bottom<=T.bottom+.6&&cells.every(c=>o(c,r)<1)})()`);
       check(sp,`${tag}: the open tab's sound (pip or speaker) sits inside it, clear of the mini tabs`);
       move({x:640,y:700});await until('folds',()=>js(`!document.querySelector('#tabs .accounts-open')`),3000).catch(()=>{});await js(`kinan.muteTab(${rep},false)`);await pause(400)}
     }
     // Rows: a background row's × on hover (neutral), clear of the title.
     if(mode==='list'){const p7=await idOf(7),c=await centre(`#tabs .tab[data-activate="${p7}"] .tabname`);move(c);await pause(300);
      const now=await js(MEASURE),row=now.find(t=>t.id===p7);check(!!row&&!!row.close&&row.close.vis,tag+': a hovered row shows its ×');geometry(tag+' hovered row',now,mode);
      await neutralClose(tag+' row',`#tabs .tab[data-activate="${p7}"] .tabclose`,'hover')}
     // Click guard: a pointer click on the × right after a tab becomes current does not close it; after 400ms it does.
     {await away();const target=await idOf(7),tc=await centre(`#tabs .tab[data-activate="${target}"] .tab-symbol`);
      await click(tc);await until('activated',async()=>(await state()).active===target,3000);
      const t0=Date.now(),xc=await until('× shows',()=>centre(`#tabs .tab[data-activate="${target}"] .tabclose`),2000);
      move(xc);await pause(20);await click(xc);await pause(120);const early=Date.now()-t0;
      check((await state()).tabs.some(t=>t.id===target),`${tag}: a click on the × ${early}ms after the tab became current does not close it`);
      await pause(Math.max(0,520-(Date.now()-t0)));const end=await centre(`#tabs .tab[data-activate="${target}"] .tabclose`);
      const start=await centre(`#tabs .tab[data-activate="${target}"] .tab-symbol`);
      move(start);press('mouseDown',start);await pause(450);move(end);press('mouseUp',end);await pause(80);
      check((await state()).tabs.some(t=>t.id===target),tag+': pressing the icon and releasing on the close button keeps the tab');
      move(end);press('mouseDown',end);move(start);press('mouseUp',start);await pause(80);
      check((await state()).tabs.some(t=>t.id===target),tag+': dragging off the close button keeps the tab');
      await click(await centre(`#tabs .tab[data-activate="${target}"] .tabclose`));
      await until('closed',async()=>!(await state()).tabs.some(t=>t.id===target),3000).then(()=>check(true,`${tag}: after 400ms the × closes the tab`)).catch(()=>check(false,`${tag}: after 400ms the × closes the tab`));
      // Middle-click on a background tile closes it (its × is not drawn, the tile still closes).
      const victim=await idOf(1);if(mode!=='list'){await away();await pause(500);const vc=await centre(`#tabs .tab[data-activate="${victim}"]`);move(vc);await pause(40);press('mouseDown',vc,'middle');await pause(30);press('mouseUp',vc,'middle');
       await until('middle closed',async()=>!(await state()).tabs.some(t=>t.id===victim),3000).then(()=>check(true,`${tag}: middle-click closes a background tile`)).catch(()=>check(false,`${tag}: middle-click closes a background tile`))}}
     // Click guard after hover-expand reveals a ×: the account × chip ignores a click in its first 400ms.
     {await away();const s=await centre(siteSel+' .site-symbol');move({x:s.x+1,y:s.y});await pause(10);move(s);
      await until('opens',()=>js(`!!document.querySelector('${siteSel}.accounts-open')`),3000);const t0=Date.now();
      const group=((await state()).tabs.find(x=>x.u.endsWith('/p3'))||{}).g,members=async()=>(await state()).tabs.filter(t=>t.g&&t.g===group).length;const n0=await members();
      const cell=await js(`(()=>{const c=document.querySelectorAll('${siteSel} .site-acc-cell')[1].querySelector('.site-acc').getBoundingClientRect();return{x:c.left+c.width/2,y:c.top+c.height/2}})()`);move(cell);await pause(60);
      const xc=await centre(`${siteSel} .site-acc-cell:nth-child(2) .site-acc-close`);await click(xc);await pause(80);
      check(await members()===n0,`${tag}: an account × clicked ${Date.now()-t0}ms after hover-expand revealed it does not close`);
      await pause(Math.max(0,520-(Date.now()-t0)));const xc2=await centre(`${siteSel} .site-acc-cell:nth-child(2) .site-acc-close`);if(xc2){move(xc2);await pause(40);await click(xc2)}
      await until('closed',async()=>await members()===n0-1,3000).then(()=>check(true,`${tag}: after 400ms the account × closes that account`)).catch(()=>check(false,`${tag}: after 400ms the account × closes that account`));
      await away()}
     // Icon rail peek: the same 300 / 250 ms.
     if(mode==='rail'){await setMode('rail',true);await away();const r=await stripRect(),p={x:r.x+r.width/2,y:r.y+300},t0=Date.now();move({x:p.x+1,y:p.y});await pause(10);move(p);
      await until('peek',()=>js(`document.body.classList.contains('kx-vtabs-peek')`),3000).catch(()=>{});const took=Date.now()-t0;
      check(took>=EXPECT.timers.railIn-30&&took<=EXPECT.timers.railIn+400,`${tag}: the icon rail peeks after ~300ms (took ${took}ms)`);
      const t1=Date.now();move({x:900,y:700});await until('unpeek',()=>js(`!document.body.classList.contains('kx-vtabs-peek')`),3000).catch(()=>{});const out=Date.now()-t1;
      check(out>=EXPECT.timers.railOut-30&&out<=EXPECT.timers.railOut+400,`${tag}: the icon rail folds back after ~250ms (took ${out}ms)`);await setMode('rail',false)}
    }
    // Split (scenario B): a joined pair in one tile, in pane order.
    win.setBounds({x:process.platform==='linux'?0:-4000,y:40,width:1280,height:820});await pause(500);
    await build();const a=await idOf(5),b=await idOf(6);await js(`kinan.activate(${a})`);await pause(200);
    const opened=await js(`kinan.splitView('open',${b},${lang==='ar'})`);check(!!(opened&&opened.ok),`[${lang} ${mode}] split view opens`);await pause(900);await away();
    const tagS=`[${lang} ${mode} split]`;
    if(full){geometry(tagS+' rest',await js(MEASURE),mode);
     const pair=await js(`(()=>{const t=document.querySelector('#tabs .tab.split-group');const p=t&&t.querySelector('.tab-pair');if(!p)return null;return[...p.querySelectorAll('img,svg')].map(e=>e.getBoundingClientRect().width>0)})()`);
     check(!!pair&&pair.length===2&&pair.every(Boolean),tagS+': the split tile shows both pages\' icons')}
    await shot(`${theme}_${lang}_${mode}_split`);
    {const s=await centre('#tabs .tab.split-group .tab-symbol');if(s){move({x:s.x+1,y:s.y});await pause(10);move(s);await until('split opens',()=>js(`!!document.querySelector('#tabs .tab.split-group.accounts-open')`),3000).catch(()=>{});await pause(400);await shot(`${theme}_${lang}_${mode}_splitopen`)}}
    await away();await js(`kinan.splitView('close')`);await pause(400);
   }
  }
 }
 console.log(`\n${passes.length} checks passed, ${failures.length} failed`);
 if(failures.length){console.log('FAIL tab anatomy runtime');for(const f of [...new Set(failures)].slice(0,80))console.log('  - '+f);clearTimeout(deadline);app.exit(1);return}
 console.log('PASS tab anatomy runtime');clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL tab anatomy runtime',e&&e.stack||e);app.exit(1)}})();
