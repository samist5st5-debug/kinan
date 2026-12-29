'use strict';
// Sticky notes and the theme, measured (owner, 2026-12-04, audit S5). Runs the real shell in Electron with a throwaway
// profile, adds a note on Home and, for every note colour in light, dark (standard, dim, gray), high contrast and the
// gradient looks (ready gradients and customs, gradient buttons on, every tint), resolves the note in Chromium and
// fails when:
//  - the note's ink on its paper is under 4.5:1 (WCAG AA text), or on the bar under 4.5:1;
//  - the soft ink (the «add item» line) or a checkbox edge on the paper is under 3:1 (non-text UI);
//  - the paper is not the colour the person picked (light themes) or not that colour dimmed toward --page (dark).
// Model: scripts/theme-contrast-runtime.js. The static rules are scripts/sticky-notes-theme-qa.js.
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const OUT=path.join(os.tmpdir(),'kinan-sticky-notes-theme.json');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-sticky-notes-theme-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan',language:'ar'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;
const js=code=>win.webContents.executeJavaScript('Promise.resolve().then(()=>('+code+'))',true);
async function until(label,fn,ms=20000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+label)}
const LIMITS={inkPaper:4.5,inkBar:4.5,softPaper:3,checkPaper:3};
const deadline=setTimeout(()=>{console.error('FAIL sticky notes theme: deadline');app.exit(1)},110000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof KINAN_NOTES_UI!=="undefined"&&typeof kex!=="undefined"&&!!document.getElementById("stickyNotesLayer")')});
 await js('api.shortcutRun("stickyNote")');
 await until('note added',()=>js('document.querySelectorAll(".kn-note").length===1'));
 await js(`(()=>{const a=document.querySelector('.kn-text');a.value='قبل الاجتماع';a.dispatchEvent(new Event('input',{bubbles:true}));
  document.querySelector('[data-kn-add-item]').click();const it=[...document.querySelectorAll('.kn-txt')].at(-1);it.textContent='أ';it.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
 await until('item added',()=>js('document.querySelectorAll(".kn-item").length===1'));
 const report=await js(`(()=>{
  const cv=document.createElement('canvas');cv.width=cv.height=1;const cx=cv.getContext('2d',{willReadFrequently:true});
  const parse=css=>{try{cx.clearRect(0,0,1,1);cx.fillStyle='#010203';cx.fillStyle=css;cx.fillRect(0,0,1,1);const d=cx.getImageData(0,0,1,1).data;return [d[0],d[1],d[2],d[3]/255]}catch{return null}};
  const lum=rgb=>{const f=v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4};return .2126*f(rgb[0])+.7152*f(rgb[1])+.0722*f(rgb[2])};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
  const over=(fg,bg)=>fg[3]>=1?fg:[fg[0]*fg[3]+bg[0]*(1-fg[3]),fg[1]*fg[3]+bg[1]*(1-fg[3]),fg[2]*fg[3]+bg[2]*(1-fg[3]),1];
  const note=document.querySelector('.kn-note'),q=s=>note.querySelector(s),cs=el=>getComputedStyle(el);
  // Show the «add item» line so its colour resolves like on hover.
  const add=q('[data-kn-add-item]');add.style.display='flex';
  const looks=[
   ['light',{theme:'soft'}],['dark',{theme:'midnight',darkTone:'standard'}],['dark-dim',{theme:'midnight',darkTone:'dim'}],['dark-gray',{theme:'midnight',darkTone:'gray'}],
   ['light-hc',{theme:'soft',hc:true}],['dark-hc',{theme:'midnight',hc:true}],
   ...['duskViolet','goldenHour'].flatMap(id=>[['gradient-'+id+'-light',{theme:'soft',accent:id,grad:true}],['gradient-'+id+'-dark',{theme:'midnight',accent:id,grad:true}]]),
   ...[['#3f74d1','#ffc56a','#bf3060'],['#9479ec','#9fd46e'],['#ffffff','#000000'],['#ffff00']].flatMap(c=>[['gradient-'+c.join('+')+'-light',{theme:'soft',custom:c,grad:true}],['gradient-'+c.join('+')+'-dark',{theme:'midnight',custom:c,grad:true}]])
  ];
  const original={theme:pref.theme,look:{...pref.look},hc:pref.highContrast},rows=[];
  for(const tint of ['none','soft','medium','strong'])for(const [name,o] of looks)for(const color of KINAN_STICKY_NOTES.COLORS){
   pref.theme=o.theme;pref.highContrast=!!o.hc;pref.look.darkTone=o.darkTone||'standard';pref.look.tint=tint;pref.look.accentGradient=!!o.grad;
   if(o.custom)Object.assign(pref.look,{accent:'custom',customColor:o.custom[0],customAccent:'',customGradient:o.custom});else pref.look.accent=o.accent||original.look.accent;
   applyTheme();kex.appearance();
   note.style.setProperty('--kn-c',KINAN_STICKY_NOTES.SWATCH[color]);
   const page=parse(cs(document.body).getPropertyValue('--page'))||[255,255,255,1];
   const paper=over(parse(cs(note).backgroundColor),page),bar=over(parse(cs(q('.kn-bar')).backgroundColor),paper);
   const ink=parse(cs(q('.kn-text')).color),soft=parse(cs(add).color),edge=parse(cs(q('.kn-check')).borderTopColor);
   const picked=parse(KINAN_STICKY_NOTES.SWATCH[color]),dark=document.body.classList.contains('dark')||document.body.classList.contains('theme-midnight');
   rows.push({look:name+(tint==='soft'?'':':'+tint),color,dark,paper:paper.slice(0,3).join(','),ink:ink.slice(0,3).join(','),
    inkPaper:+ratio(over(ink,paper),paper).toFixed(2),inkBar:+ratio(over(ink,bar),bar).toFixed(2),
    softPaper:+ratio(over(soft,paper),paper).toFixed(2),checkPaper:+ratio(over(edge,paper),paper).toFixed(2),
    paperIsPicked:paper.slice(0,3).join()===picked.slice(0,3).join(),inkAlpha:ink[3]});
  }
  add.style.display='';note.style.setProperty('--kn-c',KINAN_STICKY_NOTES.SWATCH.yellow);
  pref.theme=original.theme;pref.look={...original.look};pref.highContrast=original.hc;applyTheme();kex.appearance();
  return {rows};
 })()`);
 fs.writeFileSync(OUT,JSON.stringify(report,null,2));
 const failures=[];let checks=0;
 for(const r of report.rows){
  for(const [k,lim] of Object.entries(LIMITS)){checks++;if(!(r[k]>=lim))failures.push(r.look+'/'+r.color+' '+k+'='+r[k]+' < '+lim)}
  checks++;if(r.inkAlpha<1)failures.push(r.look+'/'+r.color+' ink is see-through ('+r.inkAlpha+')');
  checks++;if(r.dark===r.paperIsPicked)failures.push(r.look+'/'+r.color+(r.dark?' dark paper is not dimmed':' light paper is not the picked colour')+' ('+r.paper+')');
 }
 if(!report.rows.length)failures.push('no rows measured');
 const lows=Object.keys(LIMITS).map(k=>k+' min '+Math.min(...report.rows.map(r=>r[k])).toFixed(2)).join(', ');
 if(failures.length){console.error('FAIL sticky notes theme: '+failures.length+' of '+checks+' checks');for(const f of failures.slice(0,60))console.error('  '+f);console.error('Report: '+OUT);clearTimeout(deadline);app.exit(1);return}
 console.log('PASS sticky notes theme: '+checks+' checks over '+report.rows.length+' look/colour rows; '+lows);
 console.log('Report: '+OUT);clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL sticky notes theme',e&&e.stack||e);app.exit(1)}})();
