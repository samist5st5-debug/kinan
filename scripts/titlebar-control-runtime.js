'use strict';
// Isolated Chromium fixture: production title-bar markup, all shell CSS in load order,
// real icon paths and KINAN theme tokens. No browser session, app services or external navigation.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const {pathToFileURL}=require('node:url');
const root=path.resolve(__dirname,'..'),baseline=process.env.KINAN_CAPTION_BASELINE,output=process.env.KINAN_CAPTION_OUT;
const scratch=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-caption-qa-'));
app.setPath('userData',scratch);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
const controls=['#windowClose','#windowMaximize','#windowMinimize','#mainmenu'];
const themes=[
 ['light','highNoon','soft','standard',false,false],['tinted','plum','strong','standard',false,false],
 ['dark','astroDawn','soft','standard',true,false],['dark-gray','highNoon','strong','gray',true,false],
 ['high-contrast','plum','strong','standard',false,true],['private','astroDawn','medium','standard',true,false]];
const states=[['rest',[]],['hover',['hover']],['active',['hover','active']],['focus',['focus','focus-visible']],['disabled',['hover']],['aria-disabled',['hover']]];
async function snapshot(w,dir,label){
 const html=fs.readFileSync(path.join(dir,'ui','index.html'),'utf8');
 const base=pathToFileURL(path.join(dir,'ui')+path.sep).href;
 const css=[...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map(m=>m[0]).join('\n');
 const header=html.match(/<header class="browser-chrome" id="browserChrome">[\s\S]*?<\/header>/)?.[0];
 assert(header,'production header found');
 const file=path.join(scratch,label+'.html');
 fs.writeFileSync(file,'<!doctype html><html dir="rtl"><head><meta charset="utf-8"><base href="'+base+'">'+css+'<style>*{transition:none!important;animation:none!important}</style></head><body>'+header+'<script src="theme-preferences.js"></script><script src="kinan-icons.js"></script></body></html>');
 await w.loadFile(file);
 const js=code=>w.webContents.executeJavaScript(code,true);
 assert(await js('!!window.KINAN_THEME&&!!window.KinanIcons&&matchMedia("(hover:hover)").matches'),'real theme/icons and mouse present');
 await js('KinanIcons.mount(document);true');
 const dt=w.webContents.debugger;dt.attach('1.3');await dt.sendCommand('DOM.enable');await dt.sendCommand('CSS.enable');
 const {root:doc}=await dt.sendCommand('DOM.getDocument');
 const ids=[];for(const selector of controls){const {nodeId}=await dt.sendCommand('DOM.querySelector',{nodeId:doc.nodeId,selector});assert(nodeId,selector);ids.push(nodeId)}
 const rows=[];
 for(const [theme,accent,tint,darkTone,dark,hc] of themes)for(const direction of ['rtl','ltr'])for(const layout of ['horizontal','vertical','popup']){
  await js('(()=>{const [theme,accent,tint,darkTone,dark,hc,direction,layout]='+JSON.stringify([theme,accent,tint,darkTone,dark,hc,direction,layout])+';document.documentElement.dir=direction;document.body.className=["kx-reduced-motion",dark?"dark theme-midnight":"",hc?"kx-high-contrast":"",theme==="private"?"private-mode":"",layout==="vertical"?"kx-vertical-tabs":layout==="popup"?"popup-window":""].join(" ");KINAN_THEME.apply(document.body,{accent,tint,darkTone},dark);document.body.dataset.iconStroke=layout==="vertical"?"thin":"regular";return true})()');
  for(const restore of [false,true]){
   await js('(()=>{const b=document.querySelector("#windowMaximize");b.classList.toggle("is-maximized",'+restore+');b.innerHTML=KinanIcons.svg("'+(restore?'win-restore':'win-max')+'");return true})()');
   for(const [state,pseudos] of states){
    await js('(()=>{for(const id of '+JSON.stringify(controls)+'){const b=document.querySelector(id);b.disabled='+String(state==='disabled')+';b.setAttribute("aria-disabled","'+String(state==='aria-disabled')+'")}return true})()');
    for(const nodeId of ids)await dt.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:pseudos});

    const detail=await js('(()=>{const cv=document.createElement("canvas");cv.width=cv.height=1;const ctx=cv.getContext("2d",{willReadFrequently:true});const rgb=c=>{ctx.clearRect(0,0,1,1);ctx.fillStyle="#010203";ctx.fillStyle=c;ctx.fillRect(0,0,1,1);return [...ctx.getImageData(0,0,1,1).data]};const over=(a,b)=>a.slice(0,3).map((v,i)=>v*a[3]/255+b[i]*(1-a[3]/255));const lum=c=>c.slice(0,3).reduce((s,x,i)=>s+[.2126,.7152,.0722][i]*(x/255<=.04045?x/255/12.92:((x/255+.055)/1.055)**2.4),0);const ratio=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);const root=getComputedStyle(document.body);const bar=rgb(KINAN_THEME.fabricColor({accent:'+JSON.stringify(accent)+',tint:'+JSON.stringify(tint)+',darkTone:'+JSON.stringify(darkTone)+'},'+dark+'));return '+JSON.stringify(controls)+'.map(id=>{const b=document.querySelector(id),svg=b.querySelector("svg.ki"),line=svg.querySelector(".ki-line"),s=getComputedStyle(b),l=getComputedStyle(line),v=getComputedStyle(svg),r=b.getBoundingClientRect(),g=svg.getBoundingClientRect(),bg=over(rgb(s.backgroundColor),bar),ink=rgb(l.stroke);return{id,cursor:s.cursor,lineCursor:l.cursor,stroke:l.stroke,strokeWidth:parseFloat(l.strokeWidth),color:v.color,opacity:s.opacity,background:s.backgroundColor,outline:s.outline,shadow:s.boxShadow,path:line.getAttribute("d"),box:[r.width,r.height],svg:[g.width,g.height],ratio:+ratio(ink,bg).toFixed(3)}})})()');
    rows.push({theme,direction,layout,restore,state,detail});
   }
  }
 }
 for(const nodeId of ids)await dt.sendCommand('CSS.forcePseudoState',{nodeId,forcedPseudoClasses:[]});
 dt.detach();
 return rows;
}
(async()=>{let w;try{
 await app.whenReady();w=new BrowserWindow({show:false,width:1100,height:720,useContentSize:true,webPreferences:{sandbox:true,contextIsolation:true,backgroundThrottling:false}});
 const before=baseline?await snapshot(w,baseline,'before'):null,after=await snapshot(w,root,'after');
 if(output)fs.writeFileSync(path.join(output,'caption-results.json'),JSON.stringify({before,after},null,2));
 let count=0;for(let i=0;i<after.length;i++){const row=after[i];for(let j=0;j<3;j++){const a=row.detail[j],b=before?.[i]?.detail[j];const cursor=row.state==='disabled'?'default':'pointer';assert.equal(a.cursor,cursor,JSON.stringify({row:row.state,id:a.id,cursor:a.cursor}));assert.equal(a.lineCursor,cursor);assert(a.strokeWidth>=1.75,JSON.stringify(a));assert(a.ratio>=3,JSON.stringify(a));if(b){for(const key of ['path','box','svg','opacity','background','outline','shadow'])assert.deepEqual(a[key],b[key],key+' '+JSON.stringify({theme:row.theme,state:row.state,id:a.id}));if(row.state==='rest'||row.state==='hover'||row.state==='active')assert(a.ratio+.01>=b.ratio,'contrast regressed')}count++}
 if(before)assert.deepEqual(row.detail[3],before[i].detail[3],'ordinary toolbar button unchanged');
 }

 const samples=['rest','hover','active'].map(state=>{const i=after.findIndex(r=>r.theme==='light'&&r.direction==='rtl'&&r.layout==='horizontal'&&!r.restore&&r.state===state);return{state,before:before?.[i]?.detail.slice(0,3),after:after[i].detail.slice(0,3)}});
 console.log('PASS '+count+' caption state checks; same geometry/path/hover backgrounds/disabled opacity/focus and toolbar controls.');console.log(JSON.stringify(samples));w.destroy();app.exit(0)
 }catch(e){console.error(e.stack);if(w&&!w.isDestroyed())w.destroy();app.exit(1)}})();
