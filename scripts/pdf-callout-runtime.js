'use strict';
// The PDF editor's speech bubble on the page is the screenshot editor's (owner 2026-12-11 item 3): drawn with the
// callout tool in the real editor, it is one outline (one path, curved corners and tail, ui/pdf-editor/pdf-shapes.js),
// its tail's mouth is open (paper, not a line) and the tail is not a solid triangle. callout-shape-qa.js checks the saved
// file. Arabic interface. Run: npm run check:pdf-callout   (screenshot: KINAN_QA_CAPTURE_DIR=<dir>). Not a Windows test.
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-callout-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const state=wc=>wc.executeJavaScript('window.__kpdfState&&window.__kpdfState()',true);
const mouse=(wc,type,x,y,extra={})=>wc.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1,...extra});
async function rectOf(wc,sel){return until('element '+sel,()=>wc.executeJavaScript(`(()=>{const el=document.querySelector(${JSON.stringify(sel)});if(!el)return null;const r=el.getBoundingClientRect();return r.width&&r.height?{x:r.left,y:r.top,w:r.width,h:r.height}:null})()`,true),8000)}
async function click(wc,sel){const r=await rectOf(wc,sel);mouse(wc,'mouseMove',r.x+r.w/2,r.y+r.h/2);mouse(wc,'mouseDown',r.x+r.w/2,r.y+r.h/2);await pause(30);mouse(wc,'mouseUp',r.x+r.w/2,r.y+r.h/2);await pause(150)}
// The start page (Sami's design 2026-12-12): a tool that is neither a tile nor a drop-zone button is in «All tools».
async function startTool(wc,act){
 if(await wc.executeJavaScript('!!document.querySelector(\'.kpdf-home [data-act="'+act+'"]\')',true)){await click(wc,'.kpdf-home [data-act="'+act+'"]');return}
 await click(wc,'[data-act="tile-all"]');await until('all tools',()=>wc.executeJavaScript('!!document.querySelector(\'.kpdf-dialog[data-dialog="all-tools"]\')',true),5000);
 await click(wc,'.kpdf-dialog[data-dialog="all-tools"] [data-act="'+act+'"]');
}
const deadline=setTimeout(()=>{console.error('FAIL pdf callout: deadline');app.exit(1)},120000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 win.setSize(1300,900);await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 await startTool(ed,'quick-blank');
 await until('blank page',async()=>{const s=await state(ed);return s&&s.pages.length&&await ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true)},20000);
 // The callout tool: its own button, or from the shapes group's list.
 const where=await ed.executeJavaScript(`(()=>{if(document.querySelector('.kpdf-rail [data-tool="callout"]'))return 'direct';const g=document.querySelector('.kpdf-group[data-tools~="callout"]');return g?g.dataset.group:''})()`,true);
 if(where==='direct')await click(ed,'.kpdf-rail [data-tool="callout"]');else{await click(ed,'[data-group-more="'+where+'"]');await click(ed,'.kpdf-menu [data-tool="callout"]')}
 await until('callout tool',async()=>(await state(ed)).tool==='callout',3000);
 const p=await ed.executeJavaScript(`(()=>{const r=document.querySelector('.kpdf-sheet[data-index="0"]').getBoundingClientRect(),z=window.__kpdfState().zoom*96/72;return {x:r.left+80*z,y:r.top+90*z,z}})()`,true);
 const to={x:p.x+300*p.z,y:p.y+190*p.z};
 mouse(ed,'mouseMove',p.x,p.y);mouse(ed,'mouseDown',p.x,p.y);await pause(40);
 for(let i=1;i<=10;i++){mouse(ed,'mouseMove',p.x+(to.x-p.x)*i/10,p.y+(to.y-p.y)*i/10,{modifiers:['leftbuttondown']});await pause(25)}
 mouse(ed,'mouseUp',to.x,to.y);await pause(400);
 const st=await state(ed),item=st.pages[0].list.at(-1);
 assert.equal(item&&item.type,'callout','a callout is on the page: '+JSON.stringify(item));
 const svg=await until('callout drawn',()=>ed.executeJavaScript(`(()=>{const paths=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .kpdf-item svg path')];if(!paths.length)return null;
  const p=paths.at(-1),r=p.closest('.kpdf-item').getBoundingClientRect();return {count:paths.length,d:p.getAttribute('d'),fill:p.getAttribute('fill'),box:{x:r.left,y:r.top,w:r.width,h:r.height}}})()`,true),4000);
 assert.equal((svg.d.match(/M/g)||[]).length,1,'one outline: '+svg.d.slice(0,80));
 assert.ok((svg.d.match(/C/g)||[]).length===6,'rounded corners and a curved tail: '+svg.d);
 assert.equal(svg.fill,'none','no solid fill or tail without a fill colour');
 await ed.executeJavaScript('document.activeElement?.blur?.();1',true);
 await click(ed,'.kpdf-rail [data-tool="select"]').catch(()=>{});
 await ed.executeJavaScript(`(()=>{document.querySelectorAll('.kpdf-handle,.kpdf-handles,.kpdf-sel').forEach(h=>h.style.visibility='hidden');return 1})()`,true);
 await pause(300);
 const img=await ed.capturePage(),bmp=img.toBitmap(),size=img.getSize(),sf=size.width/(await ed.executeJavaScript('innerWidth',true));
 const px=(x,y)=>{const k=(Math.round(y*sf)*size.width+Math.round(x*sf))*4;return bmp[k]+bmp[k+1]+bmp[k+2]};
 const {x,y,w,h}=svg.box,i=Math.max(1,p.z),bw=w-2*i,body=(h-2*i)/1.28,bottom=y+i+body,a=x+i+bw*.22,b=x+i+bw*.42;
 const inkNear=(cx,cy)=>{for(let d=-3;d<=3;d++)if(px(cx,cy+d)<450)return true;return false};
 assert.ok(inkNear(x+i+bw*.75,bottom),'the body\'s bottom edge is drawn');
 assert.ok(px((a+b)/2,bottom)>600&&px((a+b)/2,bottom+5)>600,'the tail\'s mouth is open and the tail is not solid');
 if(out)img.toPNG&&fs.writeFileSync(path.join(out,'o13-3.png'),img.toPNG());
 console.log('PASS pdf callout: one outline with rounded corners and a curved open tail, as in the screenshot editor');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL pdf callout:',e.message||e);clearTimeout(deadline);app.exit(1)}})();
