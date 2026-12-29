'use strict';
// Item A (perf/page-overhead): a load cycle only an iframe starts does not turn the tab's loading on.
// The rule rests on Chromium answering isLoadingMainFrame() at did-start-loading: true for every page load
// (normal, 301/302 chain, back/forward, reload, a navigation that becomes a download, an error page, stop),
// false for an iframe added later. This checks that answer in this Electron, then the controller's wiring.
const {app,BrowserWindow}=require('electron');const http=require('http'),assert=require('assert'),fs=require('fs'),path=require('path');
const root=path.join(__dirname,'..');
const server=http.createServer((q,r)=>{
 if(q.url==='/r301')return r.writeHead(301,{Location:'/r302'}),r.end();
 if(q.url==='/r302')return r.writeHead(302,{Location:'/a'}),r.end();
 if(q.url==='/slow')return setTimeout(()=>r.end('x'),300);
 if(q.url==='/dl'){r.writeHead(200,{'Content-Disposition':'attachment; filename=a.bin'});return r.end('abc')}
 if(q.url==='/err')return q.socket.destroy();
 r.setHeader('content-type','text/html');
 r.end(q.url==='/a'?'<p>a<script>setTimeout(()=>{const f=document.createElement("iframe");f.src="/slow";document.body.append(f)},400)</script>'
  :q.url==='/pop'?'<p>pop':'<p>b<script>window.kinanOpen=()=>window.open("/pop","_blank")</script>');
}).listen(0,'127.0.0.1');
app.whenReady().then(async()=>{
 const base='http://127.0.0.1:'+server.address().port;
 const win=new BrowserWindow({show:false}),wc=win.webContents;let starts=[];
 wc.session.on('will-download',e=>e.preventDefault());
 const watch=c=>c.on('did-start-loading',()=>starts.push(c.isLoadingMainFrame()));watch(wc);
 let popup=null;wc.setWindowOpenHandler(()=>({action:'allow',overrideBrowserWindowOptions:{show:false}}));
 wc.on('did-create-window',w=>{popup=w.webContents;watch(popup)});
 const pause=ms=>new Promise(r=>setTimeout(r,ms));
 const step=async(name,fn,expect)=>{starts=[];try{await fn()}catch{}await pause(1100);
  assert.deepStrictEqual(starts,expect,name+': '+JSON.stringify(starts))};
 try{
  await step('301/302 chain, then a late iframe',()=>wc.loadURL(base+'/r301'),[true,false]);
  await step('normal navigation',()=>wc.loadURL(base+'/b'),[true]);
  await step('back (page with a late iframe)',()=>wc.navigationHistory.goBack(),[true,false]);
  await step('forward',()=>wc.navigationHistory.goForward(),[true]);
  await step('reload',()=>wc.reload(),[true]);
  await step('navigation that becomes a download',()=>wc.loadURL(base+'/dl'),[true]);
  await step('error page',()=>wc.loadURL(base+'/err'),[true]);
  await step('stop during load',async()=>{wc.loadURL(base+'/slow').catch(()=>{});await pause(50);wc.stop()},[true]);
  await wc.loadURL(base+'/b');starts=[];
  await wc.executeJavaScript('window.kinanOpen();1',true);await pause(1100);
  assert(popup&&starts.includes(true),'popup window: its page load counts as a main-frame load');
  const c=fs.readFileSync(path.join(root,'electron/tabs-controller.js'),'utf8');
  assert(c.includes("if(!mainFrame){t.frameOnlyLoad=true;return}"),'iframe-only cycles leave loading off');
  assert(c.includes("wc.on('did-stop-loading',finishLoading)")&&c.includes("wc.on('did-finish-load',finishLoading)"),'Chromium stop/finish still end every load');
  assert(!/const finishLoading=\(\)=>\{[\s\S]*?isLoadingMainFrame[\s\S]*?\n    \};/.test(c),'no main-frame re-check inside did-stop-loading');
  assert(c.includes("if(!t.lastStopFrameOnly)scheduleReaderCheck(p,t,wc)"),'reader check skipped after iframe-only cycles');
  console.log('PASS frame loading: isLoadingMainFrame() at did-start-loading is true for normal, 301/302, back/forward, reload, download, error, stop and popup loads and false for a late iframe; controller ignores iframe-only cycles without re-checking at stop.');
  app.exit(0);
 }catch(e){console.error(e.message);app.exit(1)}
});
