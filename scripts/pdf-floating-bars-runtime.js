'use strict';
// PDF editor, the floating rail and options bar (Sami 2026-12-13, his final decision): the options bar is a pill the
// user drags by its grip to anywhere; it never follows the selected shape or text (selecting, moving and resizing a
// shape, and typing in a text box leave it where it is), only its own grip moves it, and its place is kept when the
// editor opens again (kpdf.propsPos). The tool rail is PDF24's: at most 52px wide, every tool button the same size,
// four groups split by separators, at the reading start (right in Arabic, left in English); the bar does not cover the
// selection. Real Electron, real mouse and keys, Arabic and English.
// Run: npm run check:pdf-floating-bars   (Linux without a screen: xvfb-run -a …). Not a Windows test.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-float-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const {makeFixtures}=require('./pdf-editor-fixtures.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
async function shot(name){if(!out)return;const img=await ed.capturePage();fs.writeFileSync(path.join(out,name+'.png'),img.toPNG());
 if(name.endsWith('-shape'))fs.writeFileSync(path.join(out,name.replace(/-.*/,'')+'-geom.json'),JSON.stringify({rail:await box('.kpdf-rail'),pill:await box('#kpdfProps')}))}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const mouse=(wc,type,x,y,extra={})=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;el.scrollIntoView({block:'nearest',inline:'nearest'});const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function clickAt(wc,x,y){mouse(wc,'mouseMove',x,y);mouse(wc,'mouseDown',x,y);await pause(30);mouse(wc,'mouseUp',x,y);await pause(150)}
async function click(wc,sel){const r=await rectOf(wc,sel);await clickAt(wc,r.x+r.w/2,r.y+r.h/2)}
const deadline=setTimeout(()=>{console.error('FAIL pdf floating bars: deadline');app.exit(1)},280000);
const rows=[];
async function row(name,fn){try{const note=await fn();rows.push({name,ok:true,note:note||''})}catch(error){rows.push({name,ok:false,note:String(error&&error.message||error).slice(0,300)})}}
const must=(c,m)=>{if(!c)throw Error(m)};
let ed;
const items=()=>ed.executeJavaScript('window.__kpdfItems()[0]',true);
const last=async()=>(await items()).at(-1);
async function tool(name){
 const where=await ed.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="${name}"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="${name}"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(ed,'.kpdf-rail [data-tool="'+name+'"]');else{await click(ed,'[data-group-more="'+where+'"]');await click(ed,'.kpdf-menu [data-tool="'+name+'"]')}
 await until('tool '+name,async()=>(await state(ed)).tool===name,3000);
}
// page points → window pixels (the page scrolled so the point is in view)
async function pt(x,y){return ed.executeJavaScript(`(()=>{const s=document.querySelector('.kpdf-sheet[data-index="0"]'),main=document.querySelector('#kpdfMain'),z=window.__kpdfState().zoom*96/72;
 let r=s.getBoundingClientRect();const m=main.getBoundingClientRect();const py=r.top+${y}*z;if(py<m.top+80||py>m.bottom-80)main.scrollTop+=py-(m.top+main.clientHeight/2);
 r=s.getBoundingClientRect();return {x:r.left+${x}*z,y:r.top+${y}*z,z}})()`,true)}
async function drag(a,b,mods=[],steps=8){mouse(ed,'mouseMove',a.x,a.y,{modifiers:mods});mouse(ed,'mouseDown',a.x,a.y,{modifiers:mods});await pause(40);
 for(let i=1;i<=steps;i++){mouse(ed,'mouseMove',a.x+(b.x-a.x)*i/steps,a.y+(b.y-a.y)*i/steps,{modifiers:['leftbuttondown',...mods]});await pause(25)}
 mouse(ed,'mouseUp',b.x,b.y,{modifiers:mods});await pause(180)}
const kb=(keyCode,mods=[],type)=>{for(const t of type?[type]:['keyDown','keyUp'])ed.sendInputEvent({type:t,keyCode,modifiers:mods})};
async function draw(name,x,y,w,h,mods=[]){await tool(name);const a=await pt(x,y);await drag(a,{x:a.x+w*a.z,y:a.y+h*a.z},mods);kb('Escape');await pause(120)}
async function clean(){for(let i=0;i<30&&(await items()).length;i++){ed.focus();kb('Z',['control']);await pause(60)}must(!(await items()).length,'could not clear the page')}
const sel=k=>'.kpdf-item[data-page="0"][data-item="'+k+'"]';
async function select(k){await tool('select');const r=await rectOf(ed,sel(k));await clickAt(ed,r.x+r.w/2,r.y+Math.min(4,r.h/2));await until('selected',async()=>(await state(ed)).sel?.index===k,3000)}

const box=sel=>ed.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;const r=el.getBoundingClientRect();return r.width?{x:Math.round(r.left),y:Math.round(r.top),w:Math.round(r.width),h:Math.round(r.height)}:null})()`,true);
// the same place: its top, and its nearer edge (a bar that grows with its options keeps that edge)
const same=(a,b)=>a&&b&&Math.abs(a.y-b.y)<=1&&(Math.abs(a.x-b.x)<=1||Math.abs(a.x+a.w-b.x-b.w)<=1);
const overlap=(a,b)=>a&&b&&a.x<b.x+b.w&&b.x<a.x+a.w&&a.y<b.y+b.h&&b.y<a.y+a.h;
async function openEditor(lang,file,fresh=false){
 await js('kinan.setLanguage('+JSON.stringify(lang)+')');await pause(300);
 // fresh: the places kept by an earlier run are forgotten first (the editors share one origin)
 if(fresh)for(const e of editors())await e.executeJavaScript('localStorage.removeItem("kpdf.propsPos");localStorage.removeItem("kpdf.railPos");true',true).catch(()=>{});
 for(const e of editors())try{e.close()}catch{}
 await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await until('editor language',()=>ed.executeJavaScript('document.documentElement.lang==='+JSON.stringify(lang)),8000).catch(()=>{});
 nextOpen=file;await click(ed,'[data-act="open-file"]');
 await until('pdf open',async()=>{const s=await state(ed);return s&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 await pause(300);
}
(async()=>{try{
 await app.whenReady();
 const fx=await makeFixtures(path.join(temp,'fixtures'));
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 for(const lang of ['ar','en']){
  const L=lang+': ';
  await openEditor(lang,fx.plain,true);
  await row(L+'rail: one narrow card, every tool the same size, four groups split by lines, at the reading start',async()=>{
   const r=await ed.executeJavaScript(`(()=>{const rail=document.querySelector('.kpdf-rail'),rr=rail.getBoundingClientRect(),m=document.querySelector('#kpdfMain').getBoundingClientRect();
    const btns=[...rail.querySelectorAll('[data-tool],[data-group-more]')].map(b=>{const q=b.getBoundingClientRect();return Math.round(q.width)+'x'+Math.round(q.height)});
    const groups=[...rail.querySelectorAll('.kpdf-rail-group')];const seps=groups.slice(1).every(g=>g.previousElementSibling&&g.previousElementSibling.classList.contains('kpdf-rail-sep'));
    return {w:rr.width,cx:rr.left+rr.width/2,mx:m.left+m.width/2,sizes:[...new Set(btns)],n:btns.length,groups:groups.map(g=>[...g.querySelectorAll('[data-tool],[data-group-more]')].map(b=>b.dataset.tool||b.dataset.groupMore).join(' ')),seps}})()`,true);
   must(r.w<=52,'rail '+r.w+'px wide (at most 52)');
   must(r.sizes.length===1&&r.sizes[0]==='32x32','tool buttons are not all exactly 32x32: '+r.sizes.join(', '));
   must(r.groups.length===4&&r.seps,'groups: '+JSON.stringify(r.groups)+' separated '+r.seps);
   must(r.groups[0]==='select hand text'&&r.groups[1]==='ink marker highlight eraser'&&r.groups[2]==='shapes underline strike date'&&r.groups[3]==='image stamp signature qr more','group order: '+JSON.stringify(r.groups));
   must(lang==='ar'?r.cx>r.mx:r.cx<r.mx,'the rail is not at the reading start (rail '+Math.round(r.cx)+', page area '+Math.round(r.mx)+')');
   return Math.round(r.w)+'px, '+r.n+' buttons '+r.sizes[0];
  });
  // Sami 2026-12-13 (side by side with PDF24): our icons were thin and faint. Every rail icon draws a ~2px line in a
  // near-black ink in the light theme (the same weight on every icon) and stays readable in a dark theme.
  const railInk=()=>ed.executeJavaScript(`(()=>{const rail=document.querySelector('.kpdf-rail'),cx=document.createElement('canvas').getContext('2d',{willReadFrequently:true}),
    rgb=c=>{cx.clearRect(0,0,1,1);cx.fillStyle='#fff';cx.fillRect(0,0,1,1);cx.fillStyle=c;cx.fillRect(0,0,1,1);return [...cx.getImageData(0,0,1,1).data].slice(0,3)},
    lum=c=>{const m=rgb(c).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*m[0]+.7152*m[1]+.0722*m[2]};
    let bg=getComputedStyle(rail).backgroundColor;const lb=lum(bg);
    const icons=[...rail.querySelectorAll('[data-tool]:not([aria-pressed="true"]) svg.ki,[data-group-more]:not([aria-pressed="true"]) svg.ki')];
    const px=icons.map(s=>{const w=s.getBoundingClientRect().width,vb=(s.viewBox&&s.viewBox.baseVal&&s.viewBox.baseVal.width)||24;return +(parseFloat(getComputedStyle(s).strokeWidth)*w/vb).toFixed(2)});
    const inks=icons.map(s=>getComputedStyle(s).color),li=inks.map(lum);
    const ratio=Math.min(...li.map(l=>(Math.max(l,lb)+.05)/(Math.min(l,lb)+.05)));
    return {n:icons.length,px:[...new Set(px)],inks:[...new Set(inks.map(c=>'rgb('+rgb(c).join(' ')+')'))],maxLum:Math.max(...li),ratio:+ratio.toFixed(1),bg:'rgb('+rgb(bg).join(' ')+')'}})()`,true);
  await row(L+'rail: every icon is bold (a ~2px line, the same on every icon) and near-black in the light theme, readable in dark',async()=>{
   const setTheme=async dark=>{await js(`pref.theme=${JSON.stringify(dark?'midnight':'light')};save();applyTheme();kex.refresh();renderBrowser();true`);
    await until('editor theme '+(dark?'dark':'light'),()=>ed.executeJavaScript(`document.body.classList.contains('dark')===${dark}`,true),8000);await pause(400)};
   await setTheme(false);const lt=await railInk();
   must(lt.n>=14,'only '+lt.n+' rail icons');
   must(lt.px.length===1,'the icons are not all the same weight: '+lt.px.join(', ')+'px');
   must(lt.px[0]>=1.8&&lt.px[0]<=2.3,'the icon line is '+lt.px[0]+'px (about 2px wanted)');
   must(lt.maxLum<=0.03,'the light-theme ink is not near-black: '+lt.inks.join(' ')+' (luminance '+lt.maxLum.toFixed(3)+')');
   must(lt.ratio>=12,'light-theme contrast '+lt.ratio+':1 on '+lt.bg);
   await setTheme(true);const dk=await railInk();await setTheme(false);
   must(dk.px.length===1&&dk.px[0]>=1.8&&dk.px[0]<=2.3,'dark-theme weight: '+dk.px.join(', '));
   must(dk.ratio>=7,'dark-theme contrast '+dk.ratio+':1 ('+dk.inks.join(' ')+' on '+dk.bg+')');
   return lt.px[0]+'px, light '+lt.inks[0]+' '+lt.ratio+':1, dark '+dk.inks[0]+' '+dk.ratio+':1';
  });
  // PDF24's red dot: the colour dot at the rail's foot is the current colour as a solid dot, also with Select (it was
  // a hatched empty circle for the tools without a colour), and it follows a colour picked in the pill.
  const dot=()=>ed.executeJavaScript(`(()=>{const d=document.querySelector('.kpdf-rail-colour'),cs=getComputedStyle(d),s=window.__kpdfState();
    return {fill:cs.backgroundColor,image:cs.backgroundImage,current:s.colour,disabled:d.disabled,w:Math.round(d.getBoundingClientRect().width)}})()`,true);
  const sameRgb=(a,b)=>{const n=x=>(String(x).match(/[\d.]+/g)||[]).slice(0,3).map(v=>Math.round(+v));const p=n(a),q=n(b);return p.length===3&&q.length===3&&p.every((v,i)=>Math.abs(v-q[i])<=1)};
  await row(L+'rail: the colour dot is the current colour, a solid dot (with Select too), and follows a colour picked in the pill',async()=>{
   await tool('select');let d=await dot();
   must(d.current,'the editor does not report its current colour');
   must(d.image==='none','the dot is drawn with a pattern ('+d.image.slice(0,60)+')');
   must(sameRgb(d.fill,d.current),'with Select the dot is '+d.fill+', the current colour is '+d.current);
   await tool('rect');const [sw,name]=await ed.executeJavaScript(`(()=>{const b=[...document.querySelectorAll('#kpdfProps .kpdf-swatch')][2];return b?[getComputedStyle(b).backgroundColor,b.dataset.swatch]:['','']})()`,true);
   must(sw,'no third swatch in the pill');
   await click(ed,'#kpdfProps .kpdf-swatch[data-swatch="'+name+'"]');await pause(150);d=await dot();
   must(sameRgb(d.current,sw),'the picked swatch '+sw+' is not the current colour '+d.current);
   must(sameRgb(d.fill,d.current)&&d.image==='none','after picking, the dot is '+d.fill+' (current '+d.current+')');
   await tool('select');d=await dot();must(sameRgb(d.fill,sw),'back on Select the dot lost the colour: '+d.fill);
   return 'dot '+d.fill;
  });
  let bar=null,shapeW=0;
  await row(L+'bar: does not cover the selected shape',async()=>{
   await clean();await draw('rect',150,260,120,80);await select(0);
   bar=await until('options bar',()=>box('#kpdfProps'),4000);const it=await box(sel(0));
   must(!overlap(bar,it),'the bar '+JSON.stringify(bar)+' covers the selection '+JSON.stringify(it));
   const m=await box('#kpdfMain');must(lang==='ar'?bar.x+bar.w/2<m.x+m.w/2:bar.x+bar.w/2>m.x+m.w/2,'the bar does not start at the reading end ('+JSON.stringify(bar)+')');
   await shot(lang+'-shape');shapeW=bar.w;return 'bar at '+bar.x+','+bar.y+' '+bar.w+'x'+bar.h;
  });
  await row(L+'bar: a shape\'s pill is one compact row (8 colours, 5 widths, opacity slider, «⋯»), at most 460px wide and about 40px high',async()=>{
   const r=await ed.executeJavaScript(`(()=>{const p=document.querySelector('#kpdfProps'),q=p.getBoundingClientRect(),vis=el=>!!el&&el.getClientRects().length>0&&!el.closest('[hidden]');
    const kids=[...p.querySelectorAll('button,input,select')].filter(vis),tops=new Set(kids.map(el=>{const b=el.getBoundingClientRect();return Math.round(b.top+b.height/2)}));
    return {w:Math.round(q.width),h:Math.round(q.height),rows:Math.max(...tops)-Math.min(...tops),
     sw:[...p.querySelectorAll('.kpdf-swatch,[data-act="colour"]')].filter(vis).length,widths:[...p.querySelectorAll('[data-act^="width-"]')].filter(vis).length,
     slider:vis(p.querySelector('input[type=range][data-act="opacity"]')),more:vis(p.querySelector('[data-act="props-more"]')),
     tucked:['dash-dashed','fill-same','opacity-num','duplicate','delete'].filter(a=>vis(p.querySelector('[data-act="'+a+'"]')))}})()`,true);
   must(r.w<=460,'the shape pill is '+r.w+'px wide (at most 460)');
   must(r.h>=36&&r.h<=44&&r.rows<=2,'the shape pill is not one row about 40px high: '+r.h+'px, controls spread '+r.rows+'px');
   must(r.sw===8&&r.widths===5&&r.slider&&r.more,'pill content: '+JSON.stringify(r));
   must(!r.tucked.length,'less-used options show in the pill instead of behind «⋯»: '+r.tucked.join(' '));
   return r.w+'x'+r.h+'px';
  });
  await row(L+'bar: «⋯» opens the less-used options (line style, fill, opacity number, duplicate, delete) inside the pill and they work',async()=>{
   const w0=(await box('#kpdfProps')).w;await click(ed,'#kpdfProps [data-act="props-more"]');
   const pop=await until('«⋯» popover',()=>box('#kpdfProps .kpdf-props-pop:not([hidden])'),3000);
   const in1=await ed.executeJavaScript(`['dash-dashed','fill-same','opacity-num','duplicate','delete'].filter(a=>{const el=document.querySelector('#kpdfProps .kpdf-props-pop [data-act="'+a+'"]');return !el||!el.getClientRects().length})`,true);
   await shot(lang+'-more');must(!in1.length,'missing from the popover: '+in1.join(' '));
   must((await box('#kpdfProps')).w===w0,'opening «⋯» changed the pill width');
   await click(ed,'#kpdfProps [data-act="dash-dashed"]');must((await last()).dash==='dashed','line style not set: '+JSON.stringify(await last()));
   must(await ed.executeJavaScript('!!document.querySelector("#kpdfProps .kpdf-props-pop:not([hidden])")',true),'the popover closed after a choice');
   await ed.executeJavaScript(`(()=>{const n=document.querySelector('#kpdfProps [data-act="opacity-num"]');n.value='55';n.dispatchEvent(new Event('change',{bubbles:true}));return true})()`,true);await pause(120);
   must(Math.abs(((await last()).opacity??1)-0.55)<0.01,'opacity number not applied: '+JSON.stringify(await last()));
   kb('Escape');await pause(150);must(!(await box('#kpdfProps .kpdf-props-pop:not([hidden])')),'Escape did not close the popover');
   must((await state(ed)).sel?.index===0,'Escape closed the selection with the popover');
   return 'popover '+pop.w+'x'+pop.h;
  });
  await row(L+'bar: stays put while the shape is dragged 200px',async()=>{
   const it=await box(sel(0));await drag({x:it.x+it.w/2,y:it.y+3},{x:it.x+it.w/2+200,y:it.y+3});
   const moved=await box(sel(0));must(moved&&Math.abs(moved.x-it.x-200)<=3,'the shape did not move 200px ('+JSON.stringify(it)+' -> '+JSON.stringify(moved)+')');
   const now=await box('#kpdfProps');must(same(now,bar),'the bar moved with the shape: '+JSON.stringify(bar)+' -> '+JSON.stringify(now));
  });
  await row(L+'bar: stays put while the shape is resized',async()=>{
   const hd=await rectOf(ed,'.kpdf-handle[data-handle="resize"]');const before=await box(sel(0));
   await drag({x:hd.x+hd.w/2,y:hd.y+hd.h/2},{x:hd.x+hd.w/2+60,y:hd.y+hd.h/2+40});
   const after=await box(sel(0));must(after&&(after.w!==before.w||after.h!==before.h),'the shape was not resized');
   const now=await box('#kpdfProps');must(same(now,bar),'the bar moved on resize: '+JSON.stringify(bar)+' -> '+JSON.stringify(now));
  });
  await row(L+'bar: stays put when a text box is selected and typed in',async()=>{
   await tool('text');const a=await pt(120,560);await clickAt(ed,a.x,a.y);await pause(200);
   for(const ch of 'Kinan')ed.sendInputEvent({type:'char',keyCode:ch});await pause(250);
   const now=await until('bar for the text',()=>box('#kpdfProps'),3000);
   must(same(now,bar),'the bar moved for the text box: '+JSON.stringify(bar)+' -> '+JSON.stringify(now));
   const tb=await box('#kpdfProps');const w=await ed.executeJavaScript(`(()=>{const p=document.querySelector('#kpdfProps'),vis=el=>!!el&&el.getClientRects().length>0&&!el.closest('[hidden]');
    return ['font','size','bold','italic','colour','props-more'].filter(a=>!vis(p.querySelector('[data-act="'+a+'"]')))})()`,true);
   await shot(lang+'-text');must(!w.length,'the text pill lacks: '+w.join(' '));
   must(tb.w<shapeW&&tb.w<=430,'the text pill is '+tb.w+'px (shape '+shapeW+'px; at most 430 and narrower than the shape\'s)');
   must(tb.h>=36&&tb.h<=44,'the text pill is '+tb.h+'px high');
   await click(ed,'#kpdfProps [data-act="italic"]');await pause(150);
   const it=(await items()).find(x=>x.type==='text');must(it&&it.italic===true,'italic not set on the text: '+JSON.stringify(it));
   kb('Escape');await pause(150);
   return 'text pill '+tb.w+'x'+tb.h+'px';
  });
  let moved=null;
  await row(L+'bar: its own grip moves it, and only it',async()=>{
   await select(0);const g=await rectOf(ed,'.kpdf-props-grip');
   await drag({x:g.x+g.w/2,y:g.y+g.h/2},{x:g.x+g.w/2+(lang==='ar'?160:-160),y:g.y+g.h/2+120});
   moved=await box('#kpdfProps');must(moved&&Math.abs(moved.x-bar.x-(lang==='ar'?160:-160))<=2&&Math.abs(moved.y-bar.y-120)<=2,'the grip did not move the bar by its drag: '+JSON.stringify(bar)+' -> '+JSON.stringify(moved));
   return JSON.stringify(bar)+' -> '+moved.x+','+moved.y;
  });
  await row(L+'bar: its place is kept when the editor opens again',async()=>{
   await openEditor(lang,fx.plain);await clean();await draw('rect',150,260,120,80);await select(0);
   const now=await until('options bar',()=>box('#kpdfProps'),4000);
   must(same(now,moved),'the bar did not keep its place: '+JSON.stringify(moved)+' -> '+JSON.stringify(now));
  });
 }
 clearTimeout(deadline);
 for(const r of rows)console.log((r.ok?'ok   ':'FAIL ')+r.name+(r.note?' — '+r.note:''));
 const bad=rows.filter(r=>!r.ok);
 if(bad.length){console.error('FAIL pdf floating bars: '+bad.length+' of '+rows.length);app.exit(1)}
 else{console.log('PASS pdf floating bars '+rows.length+'/'+rows.length+' (ar, en)');app.exit(0)}
}catch(error){console.error('FAIL pdf floating bars:',error.stack||error);app.exit(1)}})();
