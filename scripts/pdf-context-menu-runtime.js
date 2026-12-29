'use strict';
// Live check (owner, Windows, hark/windows-test-all item 1): a PDF opened from the device (file:///…/1.pdf, Chromium's
// viewer) went blank on a right-click: the page menu raised the shell above the page, and the shell was transparent only
// for http(s) pages and the PDF editor, so its theme background covered the PDF. Any page shown in a view (file:, data:,
// view-source:, about:blank …) keeps the shell transparent; KINAN's own pages (Home, Settings, Bookmarks) stay opaque.
// The menu is the page menu, and the PDF's view stays in the window, under the shell, at its place.
// Run: npm run check:pdf-context-menu
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-pdf-ctx-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
function fixturePdf(){const objects=['<< /Type /Catalog /Pages 2 0 R >>',null,'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];const kids=[];
 for(let page=0;page<3;page++){const text='BT /F1 28 Tf 72 700 Td (KINAN PDF page '+(page+1)+') Tj ET';const pageId=objects.length+1,contentId=objects.length+2;kids.push(pageId+' 0 R');
  objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents '+contentId+' 0 R /Resources << /Font << /F1 3 0 R >> >> >>');objects.push('<< /Length '+text.length+' >>\nstream\n'+text+'\nendstream')}
 objects[1]='<< /Type /Pages /Kids ['+kids.join(' ')+'] /Count 3 >>';let out='%PDF-1.4\n';const offsets=[];
 objects.forEach((o,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+o+'\nendobj\n'});const xref=out.length;
 out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(o=>String(o).padStart(10,'0')+' 00000 n \n').join('');
 out+='trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(out,'latin1')}
const file=path.join(profile,'1.pdf');fs.writeFileSync(file,fixturePdf());
const url=require('node:url').pathToFileURL(file).href;
let win;const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=c=>win.webContents.executeJavaScript(c,true);
async function until(l,fn,ms=15000){const e=Date.now()+ms;while(Date.now()<e){try{if(await fn())return}catch{}await pause(50)}throw Error('Timeout: '+l)}
const deadline=setTimeout(()=>{console.error('FAIL pdf context menu: deadline');app.exit(1)},120000);
const MENU=`(()=>{const m=document.getElementById('tabContext');return{hidden:m.hidden,rows:m.hidden?0:m.querySelectorAll('button').length,live:document.documentElement.classList.contains('site-live'),
 bg:getComputedStyle(document.body).backgroundColor,html:getComputedStyle(document.documentElement).backgroundImage+'|'+getComputedStyle(document.documentElement).backgroundColor}})()`;
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1200,height:800});await pause(400);
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 let wc,view;await until('pdf tab',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL()===url);view=wc&&win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 await pause(2000);
 const b=view.getBounds(),x=Math.round(b.width/2),y=Math.round(b.height/2);
 wc.focus();wc.sendInputEvent({type:'mouseMove',x,y});await pause(80);
 wc.sendInputEvent({type:'mouseDown',button:'right',x,y,clickCount:1});wc.sendInputEvent({type:'mouseUp',button:'right',x,y,clickCount:1});
 await until('page menu open',async()=>(await js(MENU)).rows>0);await pause(400);
 const m=await js(MENU);
 const kids=win.contentView.children;
 assert(kids.includes(view)&&view.getVisible?.()!==false,'the PDF view stays in the window while the menu is open');
 assert.deepEqual(view.getBounds(),b,'the PDF view keeps its place');
 assert(kids.indexOf(win.contentView.children.find(v=>v.webContents===win.webContents))>kids.indexOf(view),'the shell draws the menu above the PDF');
 const shot=await win.webContents.capturePage({x:b.x+x-2,y:b.y+y-2,width:4,height:4});const bm=shot.toBitmap();
 const alpha=Math.max(...[...bm].filter((_,i)=>i%4===3));
 console.log('INFO',JSON.stringify(m),'shell alpha over the PDF',alpha);
 assert(m.live,'the shell is transparent (site-live) over a PDF from the device');
 assert(alpha<8,'the shell paints nothing over the PDF while its menu is open (alpha '+alpha+')');
 console.log('PASS a right-click on a PDF from the device keeps the PDF visible under its menu');
 await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1`);
 // KINAN's own page (Home) stays opaque: the shell draws it.
 await js('kinan.newTab("kinan://home");1');await pause(800);
 assert.equal((await js(MENU)).live,false,'Home is drawn by the shell (not transparent)');
 console.log('PASS Home keeps the opaque shell');
 clearTimeout(deadline);app.exit(0);
}catch(e){console.error('FAIL',e.stack||e);app.exit(1)}})();
