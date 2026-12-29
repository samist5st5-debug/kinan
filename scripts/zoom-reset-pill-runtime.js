'use strict';
// The zoom bubble's reset button (owner 2026-12-06, screenshot: a pale pill «إعادة» whose label and border looked
// clipped). It reads «إعادة الضبط» / "Reset", and in Arabic and English, light and dark: the whole label fits (no
// overflow, no ellipsis, one line), the padding is even on both sides, the border is complete on all four sides (one
// colour, one width), and the button sits whole inside the bubble. Screenshots: NAME=after SHOTS=<dir>.
// Run: npm run check:zoom-reset-pill
const {app,BrowserWindow}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-zoom-reset-'));app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const failures=[];let passed=0;const check=(ok,msg)=>{if(ok)passed++;else{failures.push(msg);console.log('FAIL '+msg)}};
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(label,fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){try{const v=await fn();if(v)return v}catch{}await pause(60)}throw Error('Timeout: '+label)}
const MEASURE=`(()=>{const b=document.querySelector('#zoomBubble .zoom-bubble-reset'),bub=document.getElementById('zoomBubble');
 const s=getComputedStyle(b),r=b.getBoundingClientRect(),br=bub.getBoundingClientRect();
 const range=document.createRange();range.selectNodeContents(b);const rects=[...range.getClientRects()].filter(x=>x.width>0);
 const t={left:Math.min(...rects.map(x=>x.left)),right:Math.max(...rects.map(x=>x.right)),top:Math.min(...rects.map(x=>x.top)),bottom:Math.max(...rects.map(x=>x.bottom))};
 const side=k=>({w:parseFloat(s['border'+k+'Width']),style:s['border'+k+'Style'],color:s['border'+k+'Color']});
 return{label:b.textContent.trim(),aria:b.getAttribute('aria-label')||'',sw:b.scrollWidth,cw:b.clientWidth,sh:b.scrollHeight,ch:b.clientHeight,
  r:{l:r.left,r:r.right,t:r.top,b:r.bottom,w:r.width,h:r.height},bub:{l:br.left,r:br.right,t:br.top,b:br.bottom},text:t,lines:new Set(rects.map(x=>Math.round(x.top))).size,
  borders:['Top','Right','Bottom','Left'].map(side),overflow:s.overflow,ellipsis:s.textOverflow,white:s.whiteSpace}})()`;
app.whenReady().then(async()=>{try{
 const win=await until('window',()=>BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html')));
 const js=c=>win.webContents.executeJavaScript(c,true);win.setBounds({x:0,y:0,width:1280,height:720});
 await until('ui',()=>js("typeof browser!=='undefined'&&!!browser.activeId&&typeof showZoomBubble==='function'"));
 await js("document.querySelectorAll('.ks-skip,[data-ks-skip]').forEach(b=>b.click());true");await pause(500);
 win.webContents.sendInputEvent({type:'mouseMove',x:400,y:600});
 for(const lang of ['ar','en'])for(const [mode,theme] of [['light','soft'],['dark','midnight']])for(const accent of ['goldenHour','meadow']){
  const tag=`${lang} ${mode} ${accent}`;
  await js(`(()=>{setLanguage('${lang}');pref.look=pref.look||{};pref.look.accent='${accent}';save();setTheme('${theme}');kex.appearance();render();document.getElementById('zoomBubble')?.remove();return 1})()`);
  await pause(400);await js('kinan.pageZoom(1.25).then(l=>{showZoomBubble(l);return 1})');await pause(450);
  const m=await js(MEASURE);
  const want=lang==='ar'?'إعادة الضبط':'Reset';
  check(m.label===want,`${tag}: the label reads «${want}» (${m.label})`);
  if(lang==='ar')check(!/[A-Za-z]/.test(m.label+m.aria),`${tag}: no Latin letters in the Arabic label`);
  check(m.sw<=m.cw+.5&&m.sh<=m.ch+.5,`${tag}: the whole label fits (scroll ${m.sw}x${m.sh} in ${m.cw}x${m.ch})`);
  check(m.lines===1,`${tag}: one line (${m.lines})`);
  check(m.text.left>=m.r.l+6&&m.text.right<=m.r.r-6,`${tag}: the label sits inside the button with room (text ${m.text.left.toFixed(1)}–${m.text.right.toFixed(1)} in ${m.r.l.toFixed(1)}–${m.r.r.toFixed(1)})`);
  const startPad=m.text.left-m.r.l,endPad=m.r.r-m.text.right;
  check(Math.abs(startPad-endPad)<=1.5,`${tag}: even padding (${startPad.toFixed(1)} / ${endPad.toFixed(1)})`);
  const topPad=m.text.top-m.r.t,botPad=m.r.b-m.text.bottom;check(Math.abs(topPad-botPad)<=2,`${tag}: centred vertically (${topPad.toFixed(1)} / ${botPad.toFixed(1)})`);
  check(m.borders.every(x=>x.style==='solid'&&x.w>=.75&&x.w===m.borders[0].w&&x.color===m.borders[0].color),`${tag}: a complete border on all four sides (${JSON.stringify(m.borders)})`);
  check(m.r.l>=m.bub.l+1&&m.r.r<=m.bub.r-1&&m.r.t>=m.bub.t+1&&m.r.b<=m.bub.b-1,`${tag}: the button is whole inside the bubble`);
  if(process.env.SHOTS&&accent==='goldenHour'){
   const f=win.webContents.getZoomFactor(),pad=14,c=await win.webContents.capturePage({x:Math.floor(m.bub.l*f-pad),y:Math.floor(m.bub.t*f-pad),width:Math.ceil((m.bub.r-m.bub.l)*f+pad*2),height:Math.ceil((m.bub.b-m.bub.t)*f+pad*2)});
   const img=c.resize({width:c.getSize().width*2,quality:'best'});
   fs.writeFileSync(path.join(process.env.SHOTS,`zoom-reset-${lang}-${mode}-${process.env.NAME||'after'}.png`),img.toPNG());
  }
  await js('hideZoomBubble();kinan.pageZoom(1)');
 }
 console.log(`zoom reset pill: ${passed} passed, ${failures.length} failed`);app.exit(failures.length?1:0);
}catch(e){console.error('FAIL',e&&e.stack||e);app.exit(1)}});
