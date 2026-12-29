'use strict';
// Desktop reminders only ever reminded about tasks, and the Tasks feature has been removed. Earlier versions could
// leave a per-user native agent behind: a copy under <userData>\reminder-agent\<version>\, started at sign-in by the
// HKCU Run value «KINANReminder», that starts KINAN with --kinan-reminder-ui when a task is due.
// retire() asks that agent to unregister itself (its own --unregister removes the Run value and signals its stop
// event), then removes the agent copies and the reminder window's own browser profile (ReminderUI). Windows only, best
// effort, never blocking the start: a copy that is still running is locked and goes on a later start.
// The task data itself (kinan-tasks.json, task-icons) is never read, changed or deleted here: it stays on disk.
const fs=require('node:fs'),path=require('node:path'),{spawn}=require('node:child_process');
const AGENT='KINAN Reminder Agent.exe';
function agentCopies(root,fsModule){
 let names=[];try{names=fsModule.readdirSync(root)}catch{return[]}
 return names.map(name=>path.join(root,name,AGENT)).filter(file=>{try{return fsModule.existsSync(file)}catch{return false}});
}
function retire({userData,platform=process.platform,fsModule=fs,spawnImpl=spawn,wait=(fn,ms)=>setTimeout(fn,ms)}={}){
 if(platform!=='win32'||!userData)return Promise.resolve({ok:true,skipped:true});
 const root=path.join(userData,'reminder-agent');
 const leftovers=[root,path.join(userData,'ReminderUI'),path.join(userData,'kinan-reminder-visible')];
 const remove=()=>Promise.all(leftovers.map(p=>new Promise(r=>{try{fsModule.rm(p,{recursive:true,force:true},()=>r())}catch{r()}})));
 const copies=agentCopies(root,fsModule);
 if(!copies.length)return remove().then(()=>({ok:true,agents:0}));
 return new Promise(resolve=>{
  let settled=false;
  // The agent leaves its loop within a moment of its stop signal; its files are removed after that.
  const done=ok=>{if(settled)return;settled=true;wait(()=>{void remove().then(()=>resolve({ok,agents:copies.length}))},1500)};
  let child;
  try{child=spawnImpl(copies[copies.length-1],['--unregister'],{stdio:'ignore',windowsHide:true,shell:false})}catch{done(false);return}
  child.on('exit',code=>done(code===0));child.on('error',()=>done(false));wait(()=>done(false),10000);
 });
}
module.exports={retire,AGENT};
