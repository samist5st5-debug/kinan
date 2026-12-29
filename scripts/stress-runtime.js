'use strict';
// Real Electron stress run (Windows): many heavy tabs, switching, a crashed page, a hung page, a page that eats
// memory, and open/close cycles for leaks. Prints a results table and writes it to the temp folder (never into
// the repository). Hard failures: the shell stops answering, a crashed page is not replaced by KINAN's notice, a
// hung page freezes the shell or is not noticed, or the main process keeps growing across cycles.
//   npx electron scripts/stress-runtime.js            (about 3-6 minutes)
const {app,BrowserWindow,webContents}=require('electron'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-stress-'));
app.setPath('userData',profile);app.setPath('downloads',fs.mkdtempSync(path.join(os.tmpdir(),'kinan-stress-dl-')));
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('js-flags','--expose-gc');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

// Test pages: a heavy one (big DOM, an animated canvas, timers), one that hangs, one that eats memory.
const pages={
 heavy:'<!doctype html><title>heavy</title><body><canvas id=c width=600 height=300></canvas><div id=d></div><script>'
  +'const d=document.getElementById("d");for(let i=0;i<3000;i++){const e=document.createElement("p");e.textContent="row "+i+" "+"x".repeat(40);d.append(e)}'
  +'const g=document.getElementById("c").getContext("2d");let t=0;(function f(){t++;g.clearRect(0,0,600,300);for(let i=0;i<200;i++){g.fillRect((i*37+t)%600,(i*13+t)%300,8,8)}requestAnimationFrame(f)})();'
  +'setInterval(()=>{document.title="heavy "+Date.now()%1000},1000)</script>',
 hang:'<!doctype html><title>hang</title><body>hang<script>setTimeout(()=>{for(;;){}},300)</script>',
 oom:'<!doctype html><title>oom</title><body>oom<script>const keep=[];setInterval(()=>{for(let i=0;i<4;i++)keep.push(new Float64Array(8*1024*1024).fill(Math.random()))},20)</script>'
};
const server=http.createServer((req,res)=>{const name=(req.url||'').split('?')[0].slice(1);res.writeHead(pages[name]?200:404,{'content-type':'text/html; charset=utf-8'});res.end(pages[name]||'nope')});

(async()=>{const results=[],failures=[];let win;
 const note=(check,value,ok=true)=>{results.push({check,value:typeof value==='object'?JSON.stringify(value):String(value),ok});if(!ok)failures.push(check+': '+JSON.stringify(value))};
 try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port+'/';
 await app.whenReady();
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 win.setBounds({x:0,y:0,width:1400,height:850});await wait(800);
 // Main-process responsiveness: the largest delay of a 50 ms timer while the run goes on.
 let lagMax=0,last=Date.now();const lag=setInterval(()=>{const n=Date.now();lagMax=Math.max(lagMax,n-last-50);last=n},50);
 const shellLatency=async()=>{const t=Date.now();await Promise.race([js('1'),wait(5000)]);return Date.now()-t};
 const memMB=()=>Math.round(app.getAppMetrics().reduce((n,m)=>n+(m.memory?.workingSetSize||0),0)/1024);
 const state=()=>js('kinan.state()');
 const pageOf=url=>webContents.getAllWebContents().find(w=>!w.isDestroyed()&&w.getURL().startsWith(url));
 const until=async(test,ms)=>{const end=Date.now()+ms;while(Date.now()<end){if(await test())return true;await wait(150)}return false};

 // 1. Many heavy tabs.
 const startMem=memMB();
 for(const target of [25,50,100]){
  lagMax=0;const t0=Date.now();
  while((await state()).tabs.length<target)await js('kinan.newTab('+JSON.stringify(base+'heavy?'+Math.random())+')');
  await wait(3000);
  const lat=[];for(let i=0;i<10;i++)lat.push(await shellLatency());lat.sort((a,b)=>a-b);
  const s=await state(),m=memMB();
  note('open '+target+' heavy tabs',{seconds:((Date.now()-t0)/1000).toFixed(1),shellLatencyMs:{median:lat[5],max:lat[9]},mainLoopLagMaxMs:lagMax,memoryMB:m,processes:app.getAppMetrics().length,tabs:s.tabs.length},lat[9]<1500);
 }
 // 2. Switching between tabs.
 {const s=await state(),ids=s.tabs.map(t=>t.id).slice(-50),times=[];
  for(const id of ids){const t=Date.now();await js('kinan.activate('+id+')');await until(async()=>(await state()).activeId===id,3000);times.push(Date.now()-t)}
  times.sort((a,b)=>a-b);const p95=times[Math.floor(times.length*.95)];
  note('switch through 50 tabs (ms)',{median:times[times.length>>1],p95,max:times.at(-1)},p95<1500);}
 // 3. A page that crashes is replaced by KINAN's notice, and only that tab is affected.
 {await js('kinan.newTab('+JSON.stringify(base+'heavy?crash')+')');await wait(2500);
  const wc=pageOf(base+'heavy?crash');const before=(await state()).tabs.length;
  wc?.forcefullyCrashRenderer();
  const shown=await until(async()=>{const s=await state(),t=s.tabs.find(x=>String(x.url).includes('heavy?crash'));return t?.loadFailed===true},15000);
  const s=await state();
  note('crashed page shows "This page stopped"',{shown,otherTabsKept:s.tabs.length===before},shown&&s.tabs.length===before);}
 // 4. A hung page: the shell keeps answering, KINAN notices (log), and ending it frees the tab.
 {await js('kinan.newTab('+JSON.stringify(base+'hang')+')');await wait(1500);
  // Chromium judges a page hung when it stops answering input, so the test types into it while it spins.
  const hung=pageOf(base+'hang'),logFile=path.join(profile,'logs','kinan-errors.log');
  const lat=[];const end=Date.now()+45000;let noticed=false;
  while(Date.now()<end&&!noticed){try{hung?.sendInputEvent({type:'mouseDown',x:20,y:20,button:'left',clickCount:1});hung?.sendInputEvent({type:'mouseUp',x:20,y:20,button:'left',clickCount:1});hung?.sendInputEvent({type:'keyDown',keyCode:'A'})}catch{}
   lat.push(await shellLatency());await wait(500);noticed=fs.existsSync(logFile)&&fs.readFileSync(logFile,'utf8').includes('tab-unresponsive')}
  lat.sort((a,b)=>a-b);
  note('hung page: shell latency while it hangs (ms)',{median:lat[lat.length>>1],max:lat.at(-1)},lat.at(-1)<2000);
  note('hung page noticed (Wait / Reload question)',noticed,noticed);
  pageOf(base+'hang')?.forcefullyCrashRenderer();await wait(1500);} // ending it also closes the question
 // 5. A page that eats memory: it ends on its own (out of memory) and KINAN shows the notice; the shell survives.
 {await js('kinan.newTab('+JSON.stringify(base+'oom')+')');
  const ended=await until(async()=>{const s=await state();return s.tabs.find(x=>String(x.url).includes('/oom'))?.loadFailed===true},90000);
  const latency=await shellLatency();
  note('memory-eating page ends with a notice',{ended,shellLatencyAfterMs:latency},latency<2000);
  if(!ended)pageOf(base+'oom')?.forcefullyCrashRenderer();}
 // 6. Leaks: close everything, then open and close 20 tabs five times; the main process must not keep growing.
 const closeAll=async()=>{for(const t of (await state()).tabs.slice(1))await js('kinan.closeTab('+t.id+')');await wait(1500)};
 await closeAll();const heap=()=>{global.gc?.();return Math.round(process.memoryUsage().heapUsed/1048576)};
 const heaps=[heap()],mems=[memMB()];
 for(let c=0;c<5;c++){for(let i=0;i<20;i++)await js('kinan.newTab('+JSON.stringify(base+'heavy?cycle'+c+'-'+i)+')');await wait(2500);await closeAll();await wait(1000);heaps.push(heap());mems.push(memMB())}
 const growth=heaps.at(-1)-heaps[1];
 note('open/close 20 tabs x5: main heap MB per cycle',heaps.join(' → '),growth<60);
 note('open/close 20 tabs x5: all processes MB',mems.join(' → ')+' (start '+startMem+')');
 note('main loop largest delay during the whole run (ms)',lagMax);
 clearInterval(lag);
 }catch(error){failures.push('run stopped: '+(error.stack||error))}
 console.table(results);
 const out=path.join(os.tmpdir(),'kinan-stress-results.json');fs.writeFileSync(out,JSON.stringify({at:new Date().toISOString(),results,failures},null,2));
 console.log('Results written to',out);
 if(failures.length){console.error('FAILED\n'+failures.join('\n'));process.exitCode=1}else console.log('PASS stress: many tabs, switching, crash, hang, memory, leaks.');
 server.close();app.exit(process.exitCode||0);
})();
