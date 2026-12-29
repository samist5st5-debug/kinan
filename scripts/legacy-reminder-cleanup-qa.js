'use strict';
// The Tasks feature and its desktop reminders are removed. This check keeps them removed and checks the clean-up of
// what an earlier version left on a Windows profile (electron/legacy-reminder-cleanup.js):
// - no task/reminder module, page, channel or agent is left in the source, the preload, the channel policy or the
//   private-channel contract, and the build no longer compiles or ships the reminder agent;
// - a legacy agent copy is asked to unregister itself (--unregister), then its folder, the reminder window profile
//   and the visible-lease file go; the task data (kinan-tasks.json, task-icons) is never touched;
// - started with --kinan-reminder-ui (by a legacy agent), KINAN opens no window: it retires the agent and exits.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8');
for(const f of ['electron/task-application-service.js','electron/task-service.js','electron/task-store.js','electron/tasks-ipc.js','electron/task-icons.js','electron/tab-lookup.js',
 'electron/reminder-preload.js','electron/reminder-registration.js','electron/reminder-runtime.js','electron/reminder-service.js',
 'ui/tasks-core.js','ui/tasks-ui.js','ui/tasks.css','ui/reminder.html','ui/reminder.js','ui/reminder.css','windows/reminder-agent.cs','scripts/build-reminder-agent.js'])
 assert(!fs.existsSync(path.join(root,f)),f+' must stay removed');
const policy=read('electron/channel-policy.js'),preload=read('electron/preload.js'),contract=read('scripts/contracts/private-channels.json'),main=read('electron/main.js');
for(const ch of ['tasks-state','tasks-migrate','tasks-action','tasks-icon-import','tasks-open','tasks-agent-status']){
 assert(!policy.includes("'"+ch+"'"),ch+': still in channel-policy.js');
 assert(!preload.includes("'"+ch+"'"),ch+': still in preload.js');
 assert(!contract.includes('"'+ch+'"'),ch+': still in private-channels.json');
}
assert(!/tasks-changed|onTasksChanged/.test(preload),'preload must not listen for task changes');
assert(!/registerTasksIpc|createTaskService|createReminderRegistration|kinan\.tasks|kinan\.reminders|kinan-task-open/.test(main),'main.js must not wire tasks or reminders');
assert(/if\(process\.argv\.includes\('--kinan-reminder-ui'\)\)\{const \{app\}=require\('electron'\);require\('\.\/legacy-reminder-cleanup\.js'\)\.retire\(/.test(main.split('\n').slice(0,6).join('\n')),
 '--kinan-reminder-ui (a legacy agent) must retire the agent and exit before anything else starts');
assert(/legacy-reminder-cleanup\.js'\)\.retire\(\{userData:app\.getPath\('userData'\)\}\)\.catch/.test(main),'a normal start retires a legacy agent in the background');
const pkg=JSON.parse(read('package.json'));
assert(!JSON.stringify(pkg).includes('reminder'),'package.json must not build, check or ship the reminder agent');
assert(!read('ui/home-appearance.js').includes('.home-tasks'),'Home no longer samples the removed task card');
assert(!read('ui/kinan-icons.js').includes('"add-task":'),'the unused add-task glyph remains removed');
for(const file of ['ui/experience-v2.css','ui/theme-system.css']){
 const css=read(file);
 assert(!/\.(?:home-tasks|tasks-heading|task-main|task-stage|task-list|add-task)\b/.test(css),file+' must not contain retired task-card rules');
 assert(css.includes('.home-league'),file+' preserves the live league card rules');
}
for(const ui of ['ui/index.html','scripts/build-web-preview.js'])assert(!/tasks-core|tasks-ui|tasks\.css|reminder\./.test(read(ui)),ui+' must not load task or reminder files');

const {retire}=require('../electron/legacy-reminder-cleanup.js');
const sep=path.sep,user=path.join(sep,'u','KINAN');
function fakeFs(files){
 const set=new Set(files),removed=[];
 return{removed,set,
  readdirSync:dir=>{const kids=new Set();for(const f of set)if(f.startsWith(dir+sep))kids.add(f.slice(dir.length+1).split(sep)[0]);if(!kids.size)throw Error('ENOENT');return[...kids]},
  existsSync:f=>set.has(f),
  rm:(p,opts,cb)=>{removed.push(p);for(const f of [...set])if(f===p||f.startsWith(p+sep))set.delete(f);cb()}};
}
function fakeSpawn(code=0){
 const calls=[];return{calls,spawn:(file,args)=>{calls.push([file,args]);const h={};setTimeout(()=>h.exit?.(code),5);return{on:(ev,fn)=>{h[ev]=fn}}}};
}
// The 1.5 s settle runs at once; the 10 s give-up never fires during the check.
const now=(fn,ms)=>{if(ms>=10000)setTimeout(fn,60000).unref();else setTimeout(fn,0)};
(async()=>{
 // Not Windows: nothing happens.
 {const fsx=fakeFs([path.join(user,'kinan-tasks.json')]),sp=fakeSpawn();
  const r=await retire({userData:user,platform:'linux',fsModule:fsx,spawnImpl:sp.spawn,wait:now});
  assert(r.skipped&&!sp.calls.length&&!fsx.removed.length,'other systems: nothing to do')}
 // A legacy agent: it unregisters itself, then its copies, the reminder profile and the lease go; task data stays.
 {const agent=path.join(user,'reminder-agent','0.9.170','KINAN Reminder Agent.exe');
  const keep=[path.join(user,'kinan-tasks.json'),path.join(user,'task-icons','a.png'),path.join(user,'kinan-data.json')];
  const fsx=fakeFs([agent,path.join(user,'reminder-agent','0.9.170','agent-config.json'),path.join(user,'ReminderUI','Preferences'),path.join(user,'kinan-reminder-visible'),...keep]),sp=fakeSpawn(0);
  const r=await retire({userData:user,platform:'win32',fsModule:fsx,spawnImpl:sp.spawn,wait:now});
  assert.deepEqual(sp.calls,[[agent,['--unregister']]],'the agent copy is asked to unregister itself');
  assert(r.ok&&r.agents===1,'retired: '+JSON.stringify(r));
  assert.deepEqual(fsx.removed.sort(),[path.join(user,'ReminderUI'),path.join(user,'kinan-reminder-visible'),path.join(user,'reminder-agent')].sort(),'only the agent leftovers are removed');
  for(const f of keep)assert(fsx.set.has(f),f+' must be left alone')}
 // No agent copy: only the leftovers are tidied, nothing is started.
 {const fsx=fakeFs([path.join(user,'kinan-tasks.json')]),sp=fakeSpawn();
  const r=await retire({userData:user,platform:'win32',fsModule:fsx,spawnImpl:sp.spawn,wait:now});
  assert(r.ok&&r.agents===0&&!sp.calls.length,'no agent: nothing started');assert(fsx.set.has(path.join(user,'kinan-tasks.json')))}
 // An agent that cannot start still lets KINAN go on.
 {const agent=path.join(user,'reminder-agent','0.9.160','KINAN Reminder Agent.exe');
  const fsx=fakeFs([agent]),r=await retire({userData:user,platform:'win32',fsModule:fsx,spawnImpl:()=>{throw Error('blocked')},wait:now});
  assert(r.ok===false&&r.agents===1,'a blocked agent is reported, not thrown')}
 console.log('PASS legacy reminder cleanup: tasks and reminders stay removed (files, channels, build), a legacy agent unregisters itself and its leftovers go, task data stays on disk.');
})().catch(e=>{console.error(e);process.exit(1)});
