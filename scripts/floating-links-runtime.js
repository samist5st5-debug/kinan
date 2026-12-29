'use strict';
// The floating browser follows links like a tab (hark/floating-browser-parity), with REAL input (sendInputEvent):
//  - an address for another program (zoommtg:, mailto:...) clicked in the floating page reaches the same question as a
//    tab (external-links.js), over the floating window; a hard-blocked scheme (ms-settings:) and an unregistered one stay
//    silent; window.open to an app needs a click (a timer is refused); a server redirect to an app is asked;
//  - "Always allow" is the site's own permission, shared with the tabs (a tab on that site then opens without asking);
//  - Ctrl+click / middle click open a real background tab in the main window; Alt+click (Quick Peek in a tab) opens the
//    link in a floating window of its own; the link menu has "Open link in new tab".
// Local http servers only. npm run check:floating-links
const {app,BrowserWindow,webContents}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-float-links-')),externalLog=path.join(profile,'external.log');
app.setPath('userData',profile);app.setPath('downloads',profile);app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',floatingBrowserEnabled:true}));
process.env.KINAN_QA_EXTERNAL_LOG=externalLog;process.env.KINAN_QA_EXTERNAL_APPS='zoommtg=Zoom,mailto=Mail';
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
const boxes=[];let answer={response:1,checkboxChecked:false};
require('../electron/kinan-dialog.js').showMessageBox=async(...args)=>{const o=args.find(x=>x&&typeof x==='object'&&'buttons' in x)||{};boxes.push({...o,parent:args[0]});return answer};
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const deadline=setTimeout(()=>{fs.writeSync(2,'FAIL floating links deadline\n');app.exit(1)},180000);
async function until(label,fn,limit=200){for(let i=0;i<limit;i++){try{if(await fn())return}catch{}await wait(50)}throw Error('Timed out: '+label)}
const html=body=>'<!doctype html><meta charset=utf-8><body style="margin:0;font:16px sans-serif">'+body;
const row=(id,href,extra='')=>`<a id=${id} href="${href}" ${extra} style="display:block;padding:6px">${id}</a>`;
(async()=>{try{
 await app.whenReady();
 const server=http.createServer((req,res)=>{
  const p=new URL(req.url,'http://x').pathname;if(p.startsWith('/favicon')){res.writeHead(204);return res.end()}
  if(p==='/redir-zoom'){res.writeHead(302,{location:'zoommtg://zoom.us/join?confno=302'});return res.end()}
  res.writeHead(200,{'content-type':'text/html; charset=utf-8'});
  if(p==='/')return res.end(html('<title>home</title>'+row('zoom','zoommtg://zoom.us/join?confno=1')+row('mail','mailto:a@b.test')+row('blocked','ms-settings:privacy')+
   row('unknown','unknown-app://x')+'<button id=winzoom style="display:block;padding:6px" onclick="window.open(\'zoommtg://zoom.us/join?confno=open\')">open zoom</button>'+
   row('redir','/redir-zoom')+row('plain','/t/plain')+row('timer','/timer-open')));
  if(p==='/iframe-zoom')return res.end(html('<title>iframe</title><iframe src="zoommtg://zoom.us/join?confno=iframe"></iframe>'));
  if(p==='/timer-open')return res.end(html('<title>timer</title><script>setTimeout(()=>window.open("zoommtg://zoom.us/join?confno=timer"),300)</script>'));
  res.end(html('<title>'+p+'</title>'+p));
 }).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 let normal,bar;
 await until('main window',()=>{normal=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return normal&&normal.webContents.executeJavaScript('typeof kinan!=="undefined"',true)});
 await until('floating bar',()=>{bar=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/electron/floating/floating-bar.html'));return bar&&!bar.webContents.isLoading()});
 const js=(w,code)=>w.webContents.executeJavaScript(code,true);
 const st=()=>js(normal,'kinan.state()');
 const hosts=()=>BrowserWindow.getAllWindows().filter(w=>w.webContents.getURL().endsWith('/electron/floating/floating-page.html'));
 const pageOf=url=>webContents.getAllWebContents().find(w=>w.getURL()===url);
 const log=()=>fs.existsSync(externalLog)?fs.readFileSync(externalLog,'utf8').split('\n').filter(Boolean):[];
 const asked=()=>boxes.filter(b=>b.type==='question').length;
 async function press(wc,selector,{button='left',modifiers=[]}={}){
  const at=await wc.executeJavaScript(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return{x:Math.round(r.x+10),y:Math.round(r.y+r.height/2)}})()`);
  wc.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(60);
  const mods=button==='middle'?[...modifiers,'middleButtonDown']:modifiers;
  wc.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button,clickCount:1,modifiers:mods});wc.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button,clickCount:1,modifiers:mods});
 }
 assert.equal(await js(bar,'floating.navigate('+JSON.stringify(base+'/')+')'),true,'the floating page opens');
 let page;await until('floating page',()=>{page=pageOf(base+'/');return page&&!page.isLoading()});
 const host=hosts().find(w=>w.contentView.children.some(v=>v.webContents===page));assert(host,'the floating page window');
 await wait(300);
 // 1. A registered app link: the tab's question, over the floating window; Open hands it to the program.
 await press(page,'#zoom');await until('zoommtg asked',()=>asked()===1);await until('zoommtg opened',()=>log().length===1);
 assert.equal(boxes[0].parent,host,'the question belongs to the floating window');assert.match(boxes[0].message,/Zoom/);
 assert.equal(log()[0],'zoommtg://zoom.us/join?confno=1');assert.equal(page.getURL(),base+'/','the floating page stays');
 fs.writeSync(1,'CHECK registered app link asked over the floating window\n');
 // 2. mailto is asked like any registered scheme; a hard-blocked scheme and an unregistered one are silent.
 await wait(1100);await press(page,'#mail');await until('mailto asked',()=>asked()===2);await until('mailto opened',()=>log().length===2);
 await wait(1100);await press(page,'#blocked');await press(page,'#unknown');await wait(900);
 assert.equal(asked(),2,'blocked and unregistered schemes are never asked');assert.equal(log().length,2,'nothing opened for them');
 assert.equal(page.getURL(),base+'/');
 fs.writeSync(1,'CHECK mailto asked; ms-settings blocked and unregistered silent\n');
 // 3. window.open to an app right after a click is asked; from a timer (no click) it is refused.
 await wait(1100);await press(page,'#winzoom');await until('window.open app asked',()=>asked()===3);await until('opened',()=>log().length===3);
 assert.equal(log().at(-1),'zoommtg://zoom.us/join?confno=open');
 await wait(1100);await press(page,'#redir');await until('server redirect to the app asked',()=>asked()===4);await until('opened',()=>log().length===4);
 assert.equal(log().at(-1),'zoommtg://zoom.us/join?confno=302');
 await wait(1100);assert.equal(await js(bar,'floating.navigate('+JSON.stringify(base+'/timer-open')+')'),true);await wait(1200);
 assert.equal(asked(),4,'window.open to an app without a click is refused');
 assert.equal(await js(bar,'floating.navigate('+JSON.stringify(base+'/iframe-zoom')+')'),true);await wait(1200);
 assert.equal(asked(),4,'an iframe nobody clicked in never asks');assert.equal(log().length,4);
 assert.equal(await js(bar,'floating.navigate('+JSON.stringify(base+'/')+')'),true);await until('back home',()=>{page=pageOf(base+'/');return page&&!page.isLoading()});await wait(300);
 fs.writeSync(1,'CHECK window.open after a click asked, timer refused, redirect asked\n');
 // 4. "Always allow" is the site's permission, the same one the tabs use.
 answer={response:1,checkboxChecked:true};await wait(1100);
 await press(page,'#zoom');await until('asked with Always allow',()=>asked()===5);await until('opened',()=>log().length===5);
 assert.ok(boxes.at(-1).checkboxLabel,'Always allow offered');
 await wait(1100);await press(page,'#zoom');await until('allowed site opens without asking',()=>log().length===6);assert.equal(asked(),5);
 const tabId=await js(normal,'kinan.newTab('+JSON.stringify(base+'/')+')');let tabPage;
 await until('tab page',()=>{tabPage=webContents.getAllWebContents().find(w=>w.getURL()===base+'/'&&w!==page);return tabPage&&!tabPage.isLoading()});
 normal.show();normal.focus();await js(normal,'kinan.activate('+tabId+')');await wait(400);
 await press(tabPage,'#zoom');await until('the tab honours the floating choice',()=>log().length===7);assert.equal(asked(),5,'no question in the tab');
 await js(normal,'kinan.closeTab('+tabId+')');answer={response:1,checkboxChecked:false};
 fs.writeSync(1,'CHECK Always allow shared with the tabs\n');
 // 5. Ctrl+click and middle click: a background floating tab beside the page (floating tabs 2026-12-16); the page stays,
 // the main window gets no tab.
 const ftabs=async()=>(await js(bar,'JSON.parse(JSON.stringify(browser))')).tabs;
 const closePlain=async()=>{for(const t of await ftabs())if(t.url===base+'/t/plain')await js(bar,'floating.action("tab-close",{id:'+t.id+'})')};
 let before=(await ftabs()).length;const mainBefore=(await st()).tabs.length;
 await press(page,'#plain',{modifiers:['control']});await until('ctrl+click opens a floating tab',async()=>(await ftabs()).some(t=>t.url===base+'/t/plain'));
 assert.equal(page.getURL(),base+'/','ctrl+click leaves the floating page');assert.equal((await ftabs()).length,before+1);
 assert.equal((await st()).tabs.length,mainBefore,'no main-window tab');
 await closePlain();await until('plain closed',async()=>!(await ftabs()).some(t=>t.url===base+'/t/plain'));
 before=(await ftabs()).length;await wait(300);
 await press(page,'#plain',{button:'middle'});await until('middle click opens a floating tab',async()=>(await ftabs()).some(t=>t.url===base+'/t/plain'));
 assert.equal(page.getURL(),base+'/');assert.equal((await ftabs()).length,before+1);assert.equal((await st()).tabs.length,mainBefore);
 await closePlain();await until('plain closed again',async()=>!(await ftabs()).some(t=>t.url===base+'/t/plain'));
 fs.writeSync(1,'CHECK ctrl/middle click open background floating tabs\n');
 // 6. Alt+click (Quick Peek's place): a floating tab beside the page (floating tabs 2026-12-16); the page stays.
 before=(await ftabs()).length;const hostsBefore=hosts().length;await wait(300);
 await press(page,'#plain',{modifiers:['alt']});await until('Alt+click opens a floating tab',async()=>(await ftabs()).some(t=>t.url===base+'/t/plain'));
 assert.equal(page.getURL(),base+'/','Alt+click leaves the floating page');assert.equal(hosts().length,hostsBefore,'no second floating window');
 await closePlain();
 fs.writeSync(1,'CHECK Alt+click opens a floating tab\n');
 // 7. The link menu: "Open link in new tab" in the main window (no app or javascript link entries).
 const {showFloatingContextMenu}=require('../electron/floating/floating-context-menu.js');
 let template=null;const opened=[];
 const Menu={buildFromTemplate:t=>{template=t;return{popup(){}}}};
 showFloatingContextMenu({Menu,clipboard:{writeText(){}},nativeText:k=>k,wc:page,params:{linkURL:base+'/t/menu',editFlags:{}},navigate:()=>{},openTab:url=>opened.push(url)});
 const item=template.find(i=>i.label==='ctxOpenLinkNewTab');assert(item,'Open link in new tab is offered');item.click();assert.deepEqual(opened,[base+'/t/menu']);
 showFloatingContextMenu({Menu,clipboard:{writeText(){}},nativeText:k=>k,wc:page,params:{linkURL:'zoommtg://x',editFlags:{}},navigate:()=>{},openTab:url=>opened.push(url)});
 assert(!template.some(i=>i.label==='ctxOpenLinkNewTab'),'no tab entry for an app link');
 fs.writeSync(1,'CHECK link menu opens a real tab\n');
 fs.writeSync(1,'PASS floating links runtime: app links asked over the floating window (registered asked, blocked/unregistered silent, click needed for window.open, redirect asked), Always allow shared with tabs, ctrl/middle click to floating tabs, Alt+click floating tab, link menu new tab.\n');
 clearTimeout(deadline);app.exit(0);
}catch(e){fs.writeSync(2,'FAIL floating links '+e.stack+'\nboxes='+boxes.length+' log='+JSON.stringify(log2())+'\n');clearTimeout(deadline);app.exit(1)}})();
function log2(){try{return fs.readFileSync(externalLog,'utf8').split('\n').filter(Boolean)}catch{return []}}
