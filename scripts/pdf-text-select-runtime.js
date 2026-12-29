'use strict';
// Selecting text on a PDF page by dragging (owner 2026-12-12 batch B item 6: «the selection is poor»). In a file printed
// by Chromium (KINAN's «Save as PDF», Chrome, Edge) each Arabic glyph is a piece of its own, written left to right;
// pdf.js put them in the page's text layer in that order, so a drag from a word of an Arabic line to a word two lines
// down selected the right-hand part of the first line (the part before the pointer) and the left-hand part of the
// last one. A selection must cover what the pointer went over in reading order: in the first line from the pointer to
// the line's end (to its left), the lines between whole, in the last line from its start (its right) to the pointer;
// no glyph of another line, no glyph outside. Each glyph's selection box sits on the glyph (pdf.js left a one-letter
// piece at this computer's font width). Also a drag that ends in the empty page below the text.
// Real Electron (electron/main.js, throwaway profile, stubbed open dialog, real mouse input); the fixture is printed
// here by Chromium itself (webContents.printToPDF). Run: npm run check:pdf-text-select
// (screenshots: KINAN_QA_CAPTURE_DIR=<dir>, pdf-text-select-*.png). Not a Windows test.
const {app,BrowserWindow,dialog,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-text-select-'));
const profile=path.join(temp,'profile');fs.mkdirSync(profile,{recursive:true});
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
let nextOpen=null;
dialog.showOpenDialog=async()=>{const f=nextOpen;nextOpen=null;return f?{canceled:false,filePaths:[f]}:{canceled:true,filePaths:[]}};
dialog.showMessageBoxSync=()=>2;
require('../electron/main.js');
const out=process.env.KINAN_QA_CAPTURE_DIR;if(out)fs.mkdirSync(out,{recursive:true});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
let win;const js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=15000){const end=Date.now()+ms;let last;while(Date.now()<end){try{const v=await fn();if(v)return v}catch(e){last=e}await pause(80)}throw Error('Timeout: '+label+(last?' ('+last.message+')':''))}
const editors=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&w.getURL().startsWith('kinan-pdf://app/editor/'));
const deadline=setTimeout(()=>{console.error('FAIL pdf text select: deadline');app.exit(1)},150000);
// Set in a Naskh face (Windows: Times New Roman), not the sans-serif face the text layer is drawn in, so a glyph box
// left at this computer's width shows.
const LINES=['عمل الليل','الاختصارات وخريطتها 0ef02c27','الكوبونات e0d3d334 — لم تُجرّب على المتاجر الحية','الوميض الأبيض للنافذة 5060c414',
 'شريط النوافذ المنبثقة b447325f','مسجّل المقاطع وفتح المحرر من المشغّل b3b24d41'];
const codeHtml=s=>s.replace(/\b([0-9a-f]{8})\b/g,'<code>$1</code>');
const HTML='<!doctype html><html lang="ar" dir="rtl"><meta charset="utf-8"><body style="font-family:\'Noto Naskh Arabic\',\'Times New Roman\',serif;font-size:15px;margin:40px">'+
 '<h3>'+LINES[0]+'</h3><ul>'+LINES.slice(1).map(l=>'<li>'+codeHtml(l)+'</li>').join('')+'</ul></body></html>';
// The page's text layer as lines (top to bottom) of glyph boxes, each marked selected or not by the live selection.
const LAYER=`(()=>{const layer=document.querySelector('.kpdf-sheet[data-index="0"] .textLayer'),sel=getSelection(),r=sel.rangeCount?sel.getRangeAt(0):null;
 const spans=[...layer.querySelectorAll('span')].filter(s=>!s.children.length&&s.textContent.trim()&&s.getBoundingClientRect().width>0.5);
 const on=s=>{if(!r||sel.isCollapsed)return false;const tn=s.firstChild;if(!r.intersectsNode(tn))return false;
  if(r.endContainer===tn&&r.endOffset===0)return false;if(r.startContainer===tn&&r.startOffset===tn.length)return false;
  if(r.endContainer===s&&r.endOffset===0)return false;if(r.startContainer===s&&r.startOffset===s.childNodes.length)return false;return true};
 const boxes=spans.map(s=>{const b=s.getBoundingClientRect();return {t:s.textContent,x:b.left,r:b.right,cx:b.left+b.width/2,cy:b.top+b.height/2,h:b.height,on:on(s)}}).sort((a,b)=>a.cy-b.cy);
 const lines=[];for(const b of boxes){const l=lines[lines.length-1];if(l&&Math.abs(b.cy-l.cy)<=Math.max(3,b.h*.5))l.list.push(b);else lines.push({cy:b.cy,list:[b]})}
 return {lines:lines.map(l=>({cy:l.cy,list:l.list.sort((a,b)=>a.x-b.x)})),text:sel.toString()}})()`;
(async()=>{let failed=0;const results=[];try{
 await app.whenReady();
 const printer=new BrowserWindow({show:false,width:900,height:1000});
 await printer.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(HTML));await pause(300);
 const file=path.join(temp,'report.pdf');fs.writeFileSync(file,await printer.webContents.printToPDF({}));printer.destroy();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')},30000);
 if(win.isMinimized()||win.isMaximized())win.restore();win.show();win.focus();win.setSize(1300,900);await pause(300);
 assert.equal((await js('kinan.pdfEditorOpen({})')).ok,true,'the editor opens');
 const ed=await until('editor',()=>editors().find(e=>!e.isLoading()));
 nextOpen=file;await until('open button',()=>ed.executeJavaScript('(()=>{const b=document.querySelector(\'[data-act="open-file"]\');if(!b)return false;b.click();return true})()',true),10000);
 await until('report.pdf open',()=>ed.executeJavaScript('!!document.querySelector(".kpdf-sheet canvas")',true),20000);
 await ed.executeJavaScript(`document.querySelector('.kpdf-rail [data-tool="select"]')?.click()`,true);
 for(let z=0;z<4;z++){ed.sendInputEvent({type:'keyDown',keyCode:'=',modifiers:['control']});ed.sendInputEvent({type:'keyUp',keyCode:'=',modifiers:['control']});await pause(250)}
 await until('text layer',()=>ed.executeJavaScript(`[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .textLayer span')].some(s=>s.textContent==='b447325f')`,true),10000);
 await pause(800);
 await ed.executeJavaScript(`(()=>{const s=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .textLayer span')].find(s=>s.textContent==='5060c414');s.scrollIntoView({block:'center',inline:'center'});return 1})()`,true);
 await pause(600);
 const m=(type,x,y)=>ed.sendInputEvent({type,x:Math.round(x),y:Math.round(y),button:'left',clickCount:1});
 async function drag(a,...via){await ed.executeJavaScript('getSelection().removeAllRanges(),1',true);m('mouseMove',a.x,a.y);m('mouseDown',a.x,a.y);await pause(40);
  let p=a;for(const b of via){for(let i=1;i<=12;i++){m('mouseMove',p.x+(b.x-p.x)*i/12,p.y+(b.y-p.y)*i/12);await pause(25)}p=b}m('mouseUp',p.x,p.y);await pause(250);return ed.executeJavaScript(LAYER,true)}
 const base=await ed.executeJavaScript(LAYER,true);
 assert.ok(base.lines.length>=6,'six lines of text: '+base.lines.length);
 const L=base.lines;
 // the pointer's places: in the second Arabic word of line 2 («e0d3d334» is further left), and in «النوافذ» of line 4
 const glyphAt=(line,n)=>{const ar=line.list.filter(b=>/[\u0600-\u06ff\ufb50-\ufeff]/.test(b.t)).sort((a,b)=>b.x-a.x);return ar[Math.min(n,ar.length-1)]};
 const g2=glyphAt(L[2],4),g4=glyphAt(L[4],8);
 const A={x:g2.cx,y:L[2].cy},B={x:g4.cx,y:L[4].cy};
 // What a drag must cover, glyph by glyph (the glyph under the pointer itself may go either way).
 function judge(what,st,from,to){
  const bad=[];
  st.lines.forEach((l,n)=>{for(const b of l.list){
   if(n===from.line&&Math.abs(b.cx-from.x)<b.r-b.x+1||n===to.line&&Math.abs(b.cx-to.x)<b.r-b.x+1)continue;
   let want;
   if(n<from.line||n>to.line)want=false;
   else if(n===from.line&&n===to.line)want=b.cx<from.x&&b.cx>to.x;
   else if(n===from.line)want=b.cx<from.x;
   else if(n===to.line)want=to.end?true:b.cx>to.x;
   else want=true;
   if(want!==b.on)bad.push('line '+n+' «'+b.t+'» '+(b.on?'selected':'left out'));
  }});
  const ok=!bad.length;if(!ok)failed++;
  results.push(what);console.log((ok?'  ok   ':'  FAIL ')+what+(ok?'':': '+bad.length+' glyphs wrong: '+bad.slice(0,12).join(', ')+(bad.length>12?' …':'')+'\n         selection: '+JSON.stringify(st.text)));
 }
 const shot=async name=>{if(!out)return;const p=await ed.executeJavaScript(`(()=>{const r=document.querySelector('.kpdf-sheet[data-index="0"] .textLayer').getBoundingClientRect();return {x:Math.max(0,r.left),y:Math.max(0,r.top),w:r.width,h:r.height}})()`,true);
  const ys=L.map(l=>l.cy),top=Math.max(0,Math.min(...ys)-40),bottom=Math.max(...ys)+60;
  const img=await ed.capturePage({x:Math.round(Math.max(0,p.x)),y:Math.round(top),width:Math.round(Math.min(p.w,1300-p.x)),height:Math.round(bottom-top)});fs.writeFileSync(path.join(out,'pdf-text-select-'+name+'.png'),img.toPNG())};
 // 0. each glyph's box (what the selection paints) sits on the glyph the file draws: its place and width from the file
 const truth=await ed.executeJavaScript(`(async()=>{const pdfjs=await import('../vendor/pdfjs/pdf.min.mjs');
  const bin=Uint8Array.from(atob(${JSON.stringify(fs.readFileSync(file).toString('base64'))}),c=>c.charCodeAt(0));
  const doc=await pdfjs.getDocument({data:bin}).promise,page=await doc.getPage(1),tc=await page.getTextContent(),vp=page.getViewport({scale:1});
  const sheet=document.querySelector('.kpdf-sheet[data-index="0"] .textLayer').getBoundingClientRect(),z=sheet.width/vp.width;
  const spans=[...document.querySelectorAll('.kpdf-sheet[data-index="0"] .textLayer span')].filter(x=>!x.children.length).map(x=>({t:x.textContent,b:x.getBoundingClientRect()}));
  const bad=[];let n=0;
  for(const it of tc.items){if(typeof it.str!=='string'||it.str.length!==1||!it.str.trim()||!(it.width>0.5))continue;n++;
   const ex=sheet.left+it.transform[4]*z,ew=it.width*z;
   const sp=spans.filter(x=>x.t===it.str).sort((a,b)=>Math.abs(a.b.left-ex)-Math.abs(b.b.left-ex))[0];
   if(!sp||Math.abs(sp.b.left-ex)>1.5||Math.abs(sp.b.width-ew)>1.5)bad.push(it.str+' '+(sp?(sp.b.left-ex).toFixed(1)+'/'+(sp.b.width-ew).toFixed(1):'none'))}
  // neighbouring boxes on a line neither overlap nor leave a gap the page does not have
  const lines=[];for(const it of tc.items){if(typeof it.str!=='string'||!it.str.trim()||!(it.width>0.5))continue;const y=Math.round(it.transform[5]);let l=lines.find(l=>Math.abs(l.y-y)<=1);if(!l)lines.push(l={y,list:[]});l.list.push(it)}
  const boxOf=it=>spans.filter(x=>x.t===it.str).sort((a,b)=>Math.abs(a.b.left-(sheet.left+it.transform[4]*z))-Math.abs(b.b.left-(sheet.left+it.transform[4]*z)))[0];
  const seams=[];
  for(const l of lines){l.list.sort((a,b)=>a.transform[4]-b.transform[4]);for(let j=1;j<l.list.length;j++){const a=l.list[j-1],b=l.list[j],pageGap=(b.transform[4]-(a.transform[4]+a.width))*z;
   const A=boxOf(a),B=boxOf(b);if(!A||!B)continue;const gap=B.b.left-A.b.right;if(Math.abs(gap-pageGap)>0.75)seams.push(a.str+b.str+' '+gap.toFixed(1)+'/'+pageGap.toFixed(1))}}
  return {n,bad,seams}})()`,true);
 {const ok=truth.n>50&&!truth.bad.length;if(!ok)failed++;results.push('boxes');
  console.log((ok?'  ok   ':'  FAIL ')+'each glyph\'s selection box covers the glyph the page draws (place and width within 1.5 px; '+truth.n+' one-letter glyphs)'+(ok?'':': '+truth.bad.length+' off (left/width px): '+truth.bad.slice(0,12).join(', ')))}
 {const ok=!truth.seams.length;if(!ok)failed++;results.push('seams');
  console.log((ok?'  ok   ':'  FAIL ')+'neighbouring boxes on a line meet as the glyphs do: no overlap, no gap the page does not have (0.75 px)'+(ok?'':': '+truth.seams.length+' (box gap/page gap px): '+truth.seams.slice(0,12).join(', ')))}
 // 1. right to left, line 2 → line 4 (the owner's case)
 let st=await drag(A,B);await shot('down');
 judge('a drag from a word of an Arabic line to a word two lines down selects from the pointer to the line\'s end, the line between, and the start of the last line up to the pointer',st,{line:2,x:A.x},{line:4,x:B.x});
 // 2. the same, dragged back up (focus before anchor)
 st=await drag(B,A);await shot('up');
 judge('the same drag made upwards selects the same glyphs',st,{line:2,x:A.x},{line:4,x:B.x});
 // 3. within one line, right to left
 const g2b=glyphAt(L[2],12);st=await drag(A,{x:g2b.cx,y:L[2].cy});
 judge('a drag inside one Arabic line selects only the glyphs between the two points, nothing of the lines above or below',st,{line:2,x:A.x},{line:2,x:g2b.cx});
 // 4. ending in the empty page under the text
 const lastLine=L[L.length-1];st=await drag(A,{x:A.x-40,y:lastLine.cy},{x:A.x-40,y:lastLine.cy+160});await shot('below');
 // (as in pdf.js's own viewer: the end stays where the pointer last was over the text - here the last line under the pointer)
 judge('a drag that ends in the empty page below the text keeps its end where the pointer left the text (the last line, from its start to the pointer), nothing above the start',st,{line:2,x:A.x},{line:L.length-1,x:A.x-40});
}catch(e){failed++;console.error('  FAIL '+(e.stack||e))}
 clearTimeout(deadline);
 console.log(failed?'FAIL pdf text select ('+failed+')':'PASS pdf text select ('+results.length+')');
 app.exit(failed?1:0);
})();
