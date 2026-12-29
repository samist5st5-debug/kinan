'use strict';
// Live check (owner, Windows 0.9.166, bug 17): the right-click menu on a page (back Alt+Left … inspect F12, a video's
// loop / controls / picture in picture / save / all sources submenu) was laid out left to right in Arabic: labels at the
// left, shortcuts at the right. In Arabic it reads right to left: the menu is RTL, each label starts at the right edge,
// the shortcut (kept left to right inside) sits at the left end, a submenu's arrow is at the left end and points left.
// English stays left to right, mirrored. A real right-click on a website opens the menu (the shell draws it).
// Run: npm run check:page-menu-direction
const {app,BrowserWindow,webContents}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-page-menu-dir-'));
app.setPath('userData',profile);app.disableHardwareAcceleration();app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
require('../electron/main.js');
let win,server;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const deadline=setTimeout(()=>{console.error('FAIL page menu direction deadline');app.exit(1)},150000);
// Each row of the open menu: its box, its label's box and text, its shortcut's box, its submenu arrow's box.
const ROWS=`(()=>{const m=document.getElementById('tabContext'),cs=getComputedStyle(m);
 const box=e=>{if(!e)return null;const r=e.getBoundingClientRect();return r.width?{l:r.left,r:r.right}:null};
 return{dir:cs.direction,hidden:m.hidden,rows:[...m.querySelectorAll(':scope>button,:scope>[role=menuitem],:scope .kx-submenu-row,:scope>*>button')].filter(b=>b.offsetWidth).map(b=>{
  const label=[...b.querySelectorAll('span')].find(s=>s.textContent.trim()&&!s.querySelector('svg')&&!s.classList.contains('themed-menu-check'));
  const arrow=[...b.querySelectorAll('svg')].pop();
  return{text:(label?.textContent||b.textContent).trim(),dir:getComputedStyle(b).direction,row:box(b),label:box(label),kbd:box(b.querySelector('kbd')),kbdDir:b.querySelector('kbd')?getComputedStyle(b.querySelector('kbd')).direction:'',
   sub:b.getAttribute('aria-haspopup')==='menu'||b.hasAttribute('aria-haspopup'),arrow:b.hasAttribute('aria-haspopup')?box(arrow):null,arrowScale:b.hasAttribute('aria-haspopup')&&arrow?getComputedStyle(arrow).transform:''}})}})()`;
(async()=>{try{
 server=http.createServer((_q,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><title>menu</title><style>html,body{margin:0;height:100%}</style><p>page</p>')});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.setBounds({x:0,y:0,width:1280,height:860});await pause(400);
 const url='http://127.0.0.1:'+server.address().port+'/';
 await js('kinan.newTab('+JSON.stringify(url)+');1');
 let wc,view;
 await until('website',()=>{wc=webContents.getAllWebContents().find(w=>w.getURL()===url);view=wc&&win.contentView.children.find(v=>v.webContents===wc);return view&&!wc.isLoading()});
 await pause(500);
 for(const lang of ['ar','en']){
  await js('kinan.setLanguage('+JSON.stringify(lang)+')');await until('language',()=>js('document.documentElement.lang==='+JSON.stringify(lang)));await pause(400);
  const rtl=lang==='ar',b=view.getBounds(),x=Math.round(b.width/2),y=Math.round(b.height/3);
  wc.focus();wc.sendInputEvent({type:'mouseMove',x,y});await pause(60);
  wc.sendInputEvent({type:'mouseDown',button:'right',x,y,clickCount:1});wc.sendInputEvent({type:'mouseUp',button:'right',x,y,clickCount:1});
  await until(lang+' page menu open',()=>js(`!document.getElementById('tabContext').hidden&&document.querySelectorAll('#tabContext kbd').length>0`));
  await pause(250);
  const m=await js(ROWS);
  assert.equal(m.dir,rtl?'rtl':'ltr',lang+': the page menu is '+(rtl?'right to left':'left to right'));
  const withKbd=m.rows.filter(r=>r.kbd&&r.label);
  assert(withKbd.length>0,lang+': rows with a shortcut were found ('+JSON.stringify(m.rows.map(r=>r.text))+')');
  for(const r of m.rows){
   assert.equal(r.dir,rtl?'rtl':'ltr',lang+' «'+r.text+'»: the row reads '+(rtl?'right to left':'left to right'));
   if(!r.label)continue;
   const startGap=rtl?r.row.r-r.label.r:r.label.l-r.row.l;
   assert(startGap>=0&&startGap<=44,lang+' «'+r.text+'»: the label starts at the '+(rtl?'right':'left')+' edge (gap '+Math.round(startGap)+'px)');
   if(r.kbd){
    assert.equal(r.kbdDir,'ltr',lang+' «'+r.text+'»: the shortcut stays left to right inside');
    assert(rtl?r.kbd.r<=r.label.l+1:r.kbd.l>=r.label.r-1,lang+' «'+r.text+'»: the shortcut sits at the '+(rtl?'left':'right')+' end, after the label');
    const endGap=rtl?r.kbd.l-r.row.l:r.row.r-r.kbd.r;assert(endGap>=0&&endGap<=24,lang+' «'+r.text+'»: the shortcut is at the row\'s end (gap '+Math.round(endGap)+'px)');
   }
  }
  console.log('INFO',lang,m.dir,m.rows.length,'rows; e.g.',JSON.stringify(withKbd[0]));
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));1`);
  await until(lang+' menu closed',()=>js(`document.getElementById('tabContext').hidden`)).catch(async()=>{await js('closeTabContext&&closeTabContext();1')});
  await pause(200);
  // A submenu row (a video's «all sources (n)»): its arrow sits at the row's end and points the reading way (left in Arabic).
  await js('showThemedContext('+JSON.stringify({seq:0,x:600,y:300,items:[{id:'a',label:rtl?'رجوع':'Back',accel:'Alt+Left'},{id:'s',label:rtl?'كل المصادر (2)':'All sources (2)',submenu:[{id:'s1',label:'1'},{id:'s2',label:'2'}]}]})+');1');
  await pause(150);
  const sub=await js(`(()=>{const b=document.querySelector('#tabContext .kx-cascade-trigger'),a=b.querySelector('.kx-cascade-arrow'),svg=a.querySelector('svg'),r=b.getBoundingClientRect(),ar=a.getBoundingClientRect(),l=b.querySelector('span').getBoundingClientRect();
   // Which way the chevron points: its tip (the middle point of the path) against its ends, in the icon's own drawing,
   // turned by any mirroring on the icon or its boxes (getScreenCTM leaves CSS transforms out).
   const path=svg.querySelector('path,polyline'),len=path.getTotalLength(),at=f=>path.getPointAtLength(len*f),tip=at(.5),e0=at(0),e1=at(1);
   let flip=1;for(let e=svg;e&&e!==document.body;e=e.parentElement){const t=getComputedStyle(e).transform;if(t&&t!=='none'&&new DOMMatrix(t).a<0)flip=-flip;const sc=getComputedStyle(e).scale;if(sc&&sc!=='none'&&parseFloat(sc)<0)flip=-flip}
   const drawnRight=tip.x>(e0.x+e1.x)/2;
   return{dir:getComputedStyle(b).direction,row:[r.left,r.right],arrow:[ar.left,ar.right],label:[l.left,l.right],points:(drawnRight===(flip>0))?'right':'left'}})()`);
  assert.equal(sub.dir,rtl?'rtl':'ltr',lang+' submenu row reads '+(rtl?'right to left':'left to right'));
  assert(rtl?sub.arrow[1]<=sub.label[0]+1&&sub.arrow[0]-sub.row[0]<=24:sub.arrow[0]>=sub.label[1]-1&&sub.row[1]-sub.arrow[1]<=24,lang+' the submenu arrow is at the row\'s '+(rtl?'left':'right')+' end '+JSON.stringify(sub));
  assert.equal(sub.points,rtl?'left':'right',lang+' the submenu arrow points '+(rtl?'left':'right'));
  await js('closeTabContext();1');
  await until(lang+' menu closed',()=>js(`document.getElementById('tabContext').hidden`)).catch(async()=>{await js('closeTabContext&&closeTabContext();1')});
  await pause(300);
  console.log('OK page menu direction '+lang);
 }
 console.log('PASS page menu direction runtime');clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.error('FAIL',e.message||e);clearTimeout(deadline);app.exit(1)}})();
