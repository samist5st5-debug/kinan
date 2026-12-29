'use strict';
// Live check (Electron): a sounding tab in the vertical rail has ONE sound control, the horizontal strip's speaker, plus
// the strip's small sound dot at rest as status only (owner, 2026-12-05). Owner report 2026-12-04: the rail showed a
// clickable corner badge (.tab-pip) AND the speaker over the icon (.tab-audio).
// In Arabic and English, in the icon rail (at rest) and the expanded list, for a background tab and the current tab,
// playing and muted: exactly one CONTROL is laid out, it is the <button class="tab-audio">, it is what the pointer hits
// over the icon AND over the dot; the dot is drawn at rest (pointer-events none, muted look when muted) and fades while
// the speaker is hovered; the tooltip says Mute / Unmute in the UI language, a click mutes and a second click unmutes.
// The strip keeps its pip (never a click target) and its speaker. Static counterpart (in npm run check): rail-audio-one-form-qa.js.
// Since owner 2026-12-06 the collapsed ICON rail differs: a sounding background tile has the dot alone (no control; a
// click selects it) and the current tile's one control is the bottom-end corner disc (.tab-sound), whose geometry, guard
// and clipping scripts/rail-corner-controls-runtime.js checks. The expanded list is as described above.
// Run: npm run check:rail-audio   (KINAN_RAIL_AUDIO_SHOTS=<folder> saves rail pictures)
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-rail-audio-'));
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
const SHOTS=process.env.KINAN_RAIL_AUDIO_SHOTS||'';
let win;const failures=[];let passed=0;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=8000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(50)}throw Error('Timeout: '+label)}
const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:Math.round(p.x),y:Math.round(p.y)});
const away=async()=>{move({x:640,y:600});await pause(350)};
const pageWc=n=>webContents.getAllWebContents().find(w=>w.getURL().endsWith('/p'+n));
const tabSel=n=>`#verticalTabs .tab[data-activate="${n}"]`;
const centre=sel=>js(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e)return null;const r=e.getBoundingClientRect();return r.width?{x:r.left+r.width/2,y:r.top+r.height/2}:null})()`);
// The sound elements of a tile that are laid out (display not none, non-zero box), whatever their opacity.
const SOUND=sel=>`(()=>{const t=document.querySelector(${JSON.stringify(sel)});if(!t)return null;return [...t.querySelectorAll('.tab-pip,.tab-audio,[data-tab-audio]')].filter(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return s.display!=='none'&&r.width>0}).map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e),h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return{cls:String(e.className.baseVal??e.className),tag:e.tagName,w:Math.round(r.width),h:Math.round(r.height),op:+s.opacity,title:e.getAttribute('title')||'',tip:e.getAttribute('data-k-tip')||'',top:!!h&&h.closest('.tab-audio,.tab-pip')===e,glyph:Math.round(e.querySelector('svg')?.getBoundingClientRect().width||0)}})})()`;
async function shot(name){if(!SHOTS)return;fs.mkdirSync(SHOTS,{recursive:true});const img=await win.webContents.capturePage(),s=img.getSize(),side=await js('document.body.dataset.vtabsSide'),w=Math.min(s.width,320);
 fs.writeFileSync(path.join(SHOTS,name+'.png'),img.crop({x:side==='left'?0:s.width-w,y:0,width:w,height:Math.min(s.height,520)}).toPNG())}
async function muted(id){return js(`!!browser.tabs.find(t=>t.id===${id})?.muted`)}
// The status dot of a tile: laid out, not hit by the pointer at its own centre, pointer-events none.
const DOT=sel=>`(()=>{const t=document.querySelector(${JSON.stringify(sel)});const d=t&&t.querySelector('.tab-pip');if(!d)return null;const s=getComputedStyle(d),r=d.getBoundingClientRect();if(s.display==='none'||!r.width)return null;
  const h=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return{op:+s.opacity,pe:s.pointerEvents,muted:d.classList.contains('is-muted'),hitSelf:!!h&&!!h.closest('.tab-pip'),hitTile:!!h&&h.closest('.tab')===t,hitSpeaker:!!h&&!!h.closest('.tab-audio'),w:Math.round(r.width)}})()`;
async function dot(tag,id,isMuted){
 const d=await js(DOT(tabSel(id)));
 check(d&&d.op>0.9,`${tag}: the sound dot shows at rest (${d&&d.op})`);if(!d)return;
 check(d.pe==='none'&&!d.hitSelf&&d.hitTile,`${tag}: the dot has no hit area (pointer-events ${d.pe}; a click there reaches the tile${d.hitSpeaker?' / speaker':''})`);
 check(d.muted===!!isMuted,`${tag}: the dot shows the ${isMuted?'muted':'playing'} state`);
}
async function one(tag,id,expectTitle,corner=false){
 const parts=(await js(SOUND(tabSel(id))))?.filter(p=>!/\btab-pip\b/.test(p.cls));
 check(Array.isArray(parts)&&parts.length===1,`${tag}: one sound control (found ${parts&&parts.map(p=>p.cls).join(', ')})`);
 const p=parts&&parts[0];if(!p)return;
 if(corner){ // icon rail current tile: the corner disc, named in KINAN's tip
  check(p.tag==='BUTTON'&&/\btab-sound\b/.test(p.cls),`${tag}: it is the corner speaker button (${p.cls})`);
  check(p.w>=26&&p.h>=26,`${tag}: speaker target ≥26px (${p.w}×${p.h})`);
  check(!p.title&&p.tip.startsWith(expectTitle),`${tag}: tip «${p.tip}» starts with «${expectTitle}», no native title`);return}
 check(p.tag==='BUTTON'&&/\btab-audio\b/.test(p.cls),`${tag}: it is the strip's speaker button (${p.cls})`);
 check(p.w>=26&&p.h>=26,`${tag}: speaker target ≥26px (${p.w}×${p.h})`);
 check(p.top,`${tag}: the pointer over the icon hits the speaker`);
 check(p.title===expectTitle,`${tag}: tooltip «${p.title}» = «${expectTitle}»`);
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
 check(ids.length===2,'two tabs report sound');const cur=await js('browser.activeId'),bg=ids.find(i=>i!==cur);
 check(ids.includes(cur)&&bg,'the current tab and a background tab are sounding');
 for(const lang of ['ar','en']){
  const T=await js(`(()=>{setLanguage('${lang}');return{mute:t('tabMute'),unmute:t('tabUnmute')}})()`);
  for(const layout of ['rail','expanded']){
   await js(`(()=>{pref.verticalTabs=true;pref.verticalTabsIcons=${layout==='rail'};save();kex.appearance();refresh();return 1})()`);
   await pause(900);await away();
   const tag=`${lang} ${layout}`;
   for(const [who,id] of [['background',bg],['current',cur]]){
    if(layout==='rail'){
     if(who==='background'){ // the dot alone: no control, the whole tile selects (owner 2026-12-06)
      const parts=(await js(SOUND(tabSel(id))))?.filter(p=>!/\btab-pip\b/.test(p.cls));
      check(Array.isArray(parts)&&parts.length===0,`${tag} background: no sound control on a background rail tile (found ${parts&&parts.map(p=>p.cls).join(', ')})`);
      await dot(`${tag} background playing`,id,false);
      const c=await centre(tabSel(id)+' .tab-symbol');move(c);await pause(300);
      check(await js(`(()=>{const h=document.elementFromPoint(${c.x},${c.y});return !!h&&!h.closest('[data-tab-audio]')&&h.closest('.tab')===document.querySelector(${JSON.stringify(tabSel(id))})})()`),`${tag} background: hovered, the icon is still the tile (no speaker)`);
      await away();continue}
     await one(`${tag} current playing`,id,T.mute,true);
     await js(`document.querySelector(${JSON.stringify(tabSel(id)+' .tab-sound')}).click()`);
     check(await until('muted',()=>muted(id),3000).catch(()=>false),`${tag} current: corner click mutes`);await pause(300);
     await one(`${tag} current muted`,id,T.unmute,true);await shot(`${lang}-${layout}-${who}-muted`);
     await js(`document.querySelector(${JSON.stringify(tabSel(id)+' .tab-sound')}).click()`);
     check(await until('unmuted',async()=>!(await muted(id)),3000).catch(()=>false),`${tag} current: second click unmutes`);await pause(300);
     continue}
    await one(`${tag} ${who} playing`,id,T.mute);await dot(`${tag} ${who} playing`,id,false);
    // hovering the icon shows the speaker (the strip's look: drawn over the icon)
    const c=await centre(tabSel(id)+' .tab-symbol');move({x:c.x-20,y:c.y});await pause(60);move(c);await pause(300);
    const h=(await js(SOUND(tabSel(id))))?.filter(p=>!/\btab-pip\b/.test(p.cls));
    check(((await js(DOT(tabSel(id))))?.op??0)<0.1,`${tag} ${who}: hovered, the dot gives way to the speaker`);const k=await js(`(()=>{const t=document.querySelector(${JSON.stringify(tabSel(id))});return t.getBoundingClientRect().width/(t.offsetWidth||1)})()`); // the rail's current tile may be drawn scaled
    check(h&&h.length===1&&h[0].op>0.9&&Math.abs(h[0].glyph/k-18)<=1,`${tag} ${who}: hovered, the speaker shows with the strip's 18px glyph (${h&&h[0].glyph}px at ×${k.toFixed(2)})`);
    await shot(`${lang}-${layout}-${who}-playing-hover`);
    // click = mute (real IPC round trip), the tooltip turns to Unmute; second click = unmute
    await js(`document.querySelector(${JSON.stringify(tabSel(id)+' .tab-audio')}).click()`);
    check(await until('muted',()=>muted(id),3000).catch(()=>false),`${tag} ${who}: click mutes`);await pause(300);
    await one(`${tag} ${who} muted`,id,T.unmute);
    check(await js(`(()=>{const b=document.querySelector(${JSON.stringify(tabSel(id)+' .tab-audio')}),x=document.createElement('i');x.innerHTML=KinanIcons.svg('volume-off');return b.classList.contains('is-muted')&&b.getAttribute('aria-pressed')==='true'&&b.innerHTML===x.innerHTML})()`),`${tag} ${who}: muted speaker (volume-off, pressed)`);
    await away();await dot(`${tag} ${who} muted`,id,true);await shot(`${lang}-${layout}-${who}-muted`);
    await js(`document.querySelector(${JSON.stringify(tabSel(id)+' .tab-audio')}).click()`);
    check(await until('unmuted',async()=>!(await muted(id)),3000).catch(()=>false),`${tag} ${who}: second click unmutes`);await pause(300);
   }
   await away();await shot(`${lang}-${layout}-rest`);
  }
 }
 // The horizontal strip is unchanged: its pip stays (never a click target) beside its speaker.
 await js("(()=>{pref.verticalTabs=false;save();kex.appearance();refresh();return 1})()");await pause(900);
 const strip=await js(`(()=>{const t=document.querySelector('#tabs .tab.current');const p=t.querySelector('.tab-pip'),a=t.querySelector('.tab-audio');return{pip:!!p&&getComputedStyle(p).pointerEvents==='none',audio:!!a&&a.tagName==='BUTTON'}})()`);
 check(strip.pip&&strip.audio,'strip: pip (not clickable) and speaker button as before');
 console.log(`rail audio runtime: ${passed} passed, ${failures.length} failed`);
 app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
