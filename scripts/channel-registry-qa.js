'use strict';
// Every IPC channel against the policy table (0.9.118, before channel-policy.js refuses unknown channels):
//  - every name registered through main's handle() (any electron/**/*.js, comments skipped) has a policy;
//  - every 'kinan:' channel a KINAN preload invokes (preload.js methods list and direct invokes, floating-preload.js)
//    is registered and has a policy, so refusing unknown channels cannot silently break a button;
//  - handle() is never called with a computed name outside the known wrappers (a name the scan cannot see);
//  - the guard refuses a channel with no policy: the call rejects and the real function is never run.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {POLICY,guardChannels}=require('../electron/channel-policy.js');
const dir=path.join(__dirname,'..','electron');
const files=[];(function walk(d){for(const e of fs.readdirSync(d,{withFileTypes:true})){const f=path.join(d,e.name);if(e.isDirectory()){if(e.name!=='vendor')walk(f)}else if(e.name.endsWith('.js'))files.push(f)}})(dir);
const code=f=>fs.readFileSync(f,'utf8').replace(/^\s*\/\/.*$/gm,'');
const registered=new Set(),computed=[];
for(const f of files){
 const s=code(f),rel=path.relative(dir,f).split(path.sep).join('/');
 for(const m of s.matchAll(/(?<![\w.])handle\('([a-z0-9-]+)'/g))registered.add(m[1]);
 for(const m of s.matchAll(/(?<![\w.])handle\((?!')([^)]{0,40})/g))if(!['channel-policy.js','floating/floating-controls.js','reader-mode.js'].includes(rel))computed.push(rel+': handle('+m[1]);
}
assert.deepEqual(computed,[],'handle() with a computed channel name: the registry scan cannot see it');
const invoked=new Set();
const preload=fs.readFileSync(path.join(dir,'preload.js'),'utf8');
for(const name of JSON.parse(preload.match(/const methods=(\[[^\]]*\])/)[1].replace(/'/g,'"')))invoked.add(name);
for(const f of ['preload.js','floating/floating-preload.js'])for(const m of fs.readFileSync(path.join(dir,f),'utf8').matchAll(/invoke\('kinan:([a-z0-9-]+)'/g))invoked.add(m[1]);
const noPolicy=[...registered].filter(n=>!POLICY[n]);
const notRegistered=[...invoked].filter(n=>!registered.has(n)),invokedNoPolicy=[...invoked].filter(n=>!POLICY[n]);
assert.deepEqual(noPolicy,[],'registered channels without a policy');
assert.deepEqual(invokedNoPolicy,[],'channels the shell calls without a policy');
assert.deepEqual(notRegistered,[],'channels the shell calls that main never registers');
// Named-area inventory (audit B-م1 / A-1.8): the scans above only match invoke channels, so an event or
// send channel renamed on one side would break its feature silently while this check stayed green.
// For Quick Peek, printing, reader state and media saving, every channel is listed with its direction:
// invoke channels must be called by the shell, registered and policied; send channels must be sent by
// the named preload and registered with ipcMain.on/onPage; event channels must be sent by the main
// process and listened for by the named preload. Listing a channel here grants it no new access.
const electronSource=files.map(f=>code(f)).join('\n');
const preloadSource=rel=>fs.readFileSync(path.join(dir,rel),'utf8');
const AREAS=[
 ['quick-peek',['quick-peek-action'],
  [['kinan:page-quick-peek','page-preload.js']],
  [['kinan:quick-peek','preload.js','quick-peek.js']]],
 ['print',['page-print'],
  [['kinan:page-print-request','page-preload.js'],['kinan:pp-ready','print-preview-preload.js'],
   ['kinan:pp-print','print-preview-preload.js'],['kinan:pp-set','print-preview-preload.js'],
   ['kinan:pp-advanced','print-preview-preload.js'],['kinan:pp-native','print-preview-preload.js'],
   ['kinan:pp-close','print-preview-preload.js']],
  [['kinan:print-native','page-preload.js','main.js'],['kinan:pp-state','print-preview-preload.js','print-preview.js'],
   ['kinan:pp-pages','print-preview-preload.js','print-preview.js'],['kinan:pp-status','print-preview-preload.js','print-preview.js']]],
 ['reader',['reader-toggle','reader-prefs','reader-prefs-set','reader-summarize','reader-summary-cancel'],[],
  [['kinan:reader-summary-request','preload.js','tabs-controller.js'],['kinan:reader-summary-progress','preload.js','page-tools-ipc.js']]],
 ['media-save',['media-panel-save','media-panel-save-zip'],[],
  [['kinan:media-save-error','preload.js','page-actions.js']]]
];
let areaChannels=0;
for(const [area,invokeChannels,sendChannels,eventChannels] of AREAS){
 for(const name of invokeChannels){areaChannels++;
  assert(invoked.has(name),area+': '+name+' is no longer called by the shell preload');
  assert(registered.has(name),area+': '+name+' has no registered handler');
  assert(POLICY[name],area+': '+name+' has no channel policy');}
 for(const [channel,from] of sendChannels){areaChannels++;
  assert(new RegExp("(?:ipcMain\\.on|onPage)\\('"+channel+"'").test(electronSource),
   area+': '+channel+' is sent by '+from+' but no ipcMain.on/onPage handler registers it');
  const sender=preloadSource(from);
  assert(sender.includes("send('"+channel+"'")||sender.includes("ipcRenderer.send('"+channel+"'"),
   area+': '+from+' no longer sends '+channel);}
 for(const [channel,to,from] of eventChannels){areaChannels++;
  assert(new RegExp("(?:\\.send\\(|send\\([^,()]+,)'"+channel+"'").test(preloadSource(from)),
   area+': '+from+' no longer sends '+channel+' to '+to);
  assert(preloadSource(to).includes("ipcRenderer.on('"+channel+"'"),
   area+': '+to+' no longer listens for '+channel);}
}
(async()=>{
 const handlers={},warnings=[];let ran=0;
 guardChannels((name,fn)=>{handlers[name]=fn},{mode:'enforce',warn:w=>warnings.push(w)})('qa-no-policy',()=>{ran++;return 'leaked'});
 assert.equal(typeof handlers['qa-no-policy'],'function','an unknown channel answers (with a refusal) instead of hanging');
 await assert.rejects(async()=>handlers['qa-no-policy']({private:false}),/no policy/,'an unknown channel is refused');
 assert.equal(ran,0,'its function never runs');assert(warnings.some(w=>/no policy for qa-no-policy/.test(w)));
 console.log('PASS channel registry: '+registered.size+' registered and '+invoked.size+' invoked channels all have a policy and a handler; unknown channels refused; '+areaChannels+' named-area channels matched by direction.');
})().catch(e=>{console.error(e);process.exit(1)});
