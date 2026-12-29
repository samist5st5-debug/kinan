'use strict';
// Startup timings (hark/startup): every step of app.whenReady is marked, the log stays local and small, and a log
// that cannot be written never changes the start.
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const root=path.join(__dirname,'..'),read=p=>fs.readFileSync(path.join(root,p),'utf8').replace(/\r\n/g,'\n');
const {EventEmitter}=require('node:events');
const {createStartupTiming,watchFirstStartupPage,MAX_RUNS}=require('../electron/startup/timing.js');
const temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-startup-timing-'));
(async()=>{try{
 const file=path.join(temp,'logs','startup-timing.jsonl');
 let clock=0;const timing=createStartupTiming({file,version:'9.9.9',now:()=>clock});
 clock=12.4;assert.equal(timing.mark('ready'),true);clock=40;timing.mark('profile');
 assert.equal(timing.mark('ready'),false,'a step is marked once');
 assert.deepEqual(timing.steps(),[{name:'ready',ms:12},{name:'profile',ms:40}]);
 const line=timing.finish({windows:1});
 assert.deepEqual(line.steps,{ready:12,profile:40});assert.equal(line.version,'9.9.9');assert.equal(line.windows,1);
 assert.equal(timing.finish(),null,'written once');assert.equal(timing.mark('late'),false);
 await timing.flushed();
 assert.deepEqual(JSON.parse(fs.readFileSync(file,'utf8').trim()).steps,{ready:12,profile:40});
 const queued=[];
 for(let i=0;i<MAX_RUNS+5;i++){const t=createStartupTiming({file,now:()=>i});t.mark('ready');t.finish();queued.push(t.flushed())}
 await Promise.all(queued);
 assert.equal(fs.readFileSync(file,'utf8').trim().split('\n').length,MAX_RUNS,'only the newest starts are kept');
 const required=['first-window-shown','first-page-loaded','launches'];
 for(const order of [required,[required[1],required[2],required[0]]]){
  const t=createStartupTiming({now:()=>++clock});
  assert.equal(t.finishWhenMarked(required),null);
  for(const key of order.slice(0,-1)){t.mark(key);assert.equal(t.finishWhenMarked(required),null)}
  t.mark(order.at(-1));const complete=t.finishWhenMarked(required);
  assert.deepEqual(Object.keys(complete.steps),order);
  assert.equal(t.finishWhenMarked(required),null);
 }
 const previous=fs.readFileSync(file,'utf8');
 const broken=createStartupTiming({file,fsModule:{promises:{...fs.promises,async rename(){throw Error('EACCES')}}}});
 broken.mark('ready');assert.doesNotThrow(()=>broken.finish(),'a log that cannot be written never throws');
 await broken.flushed();
 assert.equal(fs.readFileSync(file,'utf8'),previous,'a failed rename keeps the existing log');
 assert.deepEqual(fs.readdirSync(path.dirname(file)),['startup-timing.jsonl'],'only the temporary directory created by the write is removed');
 fs.writeFileSync(file,'x'.repeat(80000)+'\n'+JSON.stringify({steps:{previous:8}})+'\n');
 let release;
 const gate=new Promise(r=>{release=r});
 const slow=createStartupTiming({file,fsModule:{promises:{...fs.promises,mkdir:async(...args)=>{await gate;return fs.promises.mkdir(...args)}}}});
 slow.mark('ready');
 assert(slow.finish()?.steps.ready>=0,'finish is immediate while file I/O is pending');
 assert.match(fs.readFileSync(file,'utf8'),/^x{25}/);
 release();await slow.flushed();
 const tail=fs.readFileSync(file,'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(tail.length,2);assert.equal(tail[0].steps.previous,8,'reads only the bounded recent tail');

 // An initial blank load or a shell/private load must not consume the one startup page marker.
 const app=new EventEmitter(),owners=new Map();let marks=0;
 const page=(url,owner)=>{
  const wc=new EventEmitter();
  wc.url=url;wc.getURL=()=>wc.url;
  if(owner)owners.set(wc,owner);
  app.emit('web-contents-created',null,wc);return wc;
 };
 watchFirstStartupPage(app,wc=>owners.get(wc),()=>marks++);
 const shell=page('file:///shell.html'),hidden=page('https://private.example.test/',{p:{private:true}}),tab=page('about:blank');
 for(const wc of [shell,hidden,tab])wc.emit('did-finish-load');
 assert.equal(marks,0);
 owners.set(tab,{p:{private:false}});tab.url='https://regular.example.test/';tab.emit('did-finish-load');
 assert.equal(marks,1);assert.equal(app.listenerCount('web-contents-created'),0);
 for(const wc of [shell,hidden,tab])assert.equal(wc.listenerCount('did-finish-load'),0);
 const stop=watchFirstStartupPage(app,wc=>owners.get(wc),()=>assert.fail('incomplete start'));
 const pending=page('about:blank');
 const incomplete=createStartupTiming({onFinish:stop});
 incomplete.finish({incomplete:true});
 assert.equal(pending.listenerCount('did-finish-load'),0,'completion also cleans up after no page loads');

 // main.js marks each step of app.whenReady, in start order, and the log lives in user data.
 const main=read('electron/main.js'),start=main.indexOf('app.whenReady().then(async()=>{'),end=main.indexOf("app.on('window-all-closed'",start);
 const body=main.slice(start,end);
 assert(main.includes("createStartupTiming({file:path.join(app.getPath('userData'),'logs','startup-timing.jsonl')"),'the timings are written to user data');
 const order=['upgrade-snapshot','encryption-ready','vpn','profile','secrets-warmed','field-memory-ready','profile-prepared','adblock-ready','video-skip','logins-restored','widevine','first-window','pages-released','floating','launches'];
 for(const step of order)assert(body.includes("startupTiming.mark('"+step+"')"),'step marked: '+step);
 assert(/startupTiming\.mark\('first-window-shown'\)/.test(main)&&/startupTiming\.mark\('first-page-loaded'\)/.test(main),'the first window on screen and the first page loaded are marked');
 assert(main.includes("app.once('ready',()=>startupTiming.mark('ready'))"),'the ready moment is marked');
 const timer=main.indexOf("app.once('ready',()=>startupTiming.finishLater())");
 assert(timer!==-1&&timer<start,'the incomplete timer is registered before the startup gates');
 console.log('PASS startup timings: each whenReady step marked once, local JSON lines in user data (newest '+MAX_RUNS+'), never throws.');
}finally{fs.rmSync(temp,{recursive:true,force:true})}})().catch(error=>{console.error(error);process.exitCode=1});
