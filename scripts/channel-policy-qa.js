'use strict';
// Channel policy: every window channel has exactly one private-window policy, the table has nothing extra,
// and the guard behaves as documented in shadow and enforce modes. Node only.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {POLICY,guardChannels}=require('../electron/channel-policy.js');
const dir=path.join(__dirname,'..','electron'),names=new Set(),syncNames=new Set();
for(const f of require('./electron-files.js').electronFiles()){const s=fs.readFileSync(path.join(dir,f),'utf8').replace(/^\s*\/\/.*$/gm,'');for(const m of s.matchAll(/(?<![\w.])handle\('([a-z0-9-]+)'/g))names.add(m[1]);for(const m of s.matchAll(/ipcMain\.on\('kinan:([a-z0-9-]+)'/g))syncNames.add(m[1])}
const missing=[...names].filter(n=>!POLICY[n]),extra=Object.keys(POLICY).filter(n=>!names.has(n)&&!syncNames.has(n));
// Window channels registered with ipcMain.on (sendSync) may carry a policy too (ui-preferences-flush).
assert.ok(POLICY['ui-preferences-flush']&&syncNames.has('ui-preferences-flush'),'ui-preferences-flush policy');
assert.deepEqual(missing,[],'channels without a private-window policy');assert.deepEqual(extra,[],'policies for channels that no longer exist');
for(const [name,p] of Object.entries(POLICY)){
 assert(['deny','custom','session','read-only'].includes(p.private),name+': private policy');assert(['store','none'].includes(p.writes),name+': writes');
 if(p.private==='deny')assert('refuse' in p,name+': a deny channel declares its reply');else assert(!('refuse' in p),name+': only deny channels declare a reply');
}
assert(Object.values(POLICY).every(p=>p.writes!=='store'||['deny','custom'].includes(p.private)),'a channel that writes the profile is never open to private windows');
(async()=>{
 const registered={},warnings=[];const T='account-create',REFUSE=POLICY[T].refuse;assert.deepEqual(REFUSE,{ok:false,error:'private'});
 const reg=mode=>guardChannels((name,fn)=>{registered[mode+name]=fn},{mode,warn:w=>warnings.push(w)});
 let calls=0;const fn=p=>{calls++;return p.private?{ok:false,error:'private'}:{ok:true}};
 reg('shadow')(T,fn);reg('enforce')(T,fn);
 assert.deepEqual(registered['shadow'+T]({private:false}),{ok:true});assert.deepEqual(registered['shadow'+T]({private:true}),REFUSE);assert.equal(calls,2,'shadow mode still calls the channel');
 const leaky=()=>({ok:true});reg('shadow')(T,leaky);await registered['shadow'+T]({private:true});await new Promise(r=>setImmediate(r));
 assert.equal(warnings.length,1,'shadow mode reports a private reply that differs from the policy');
 calls=0;const r=registered['enforce'+T]({private:true});assert.deepEqual(r,REFUSE);assert.equal(calls,0,'enforce mode answers without calling the channel');
 r.ok=true;assert.deepEqual(registered['enforce'+T]({private:true}),REFUSE,'each refusal is a fresh copy');
 assert.deepEqual(registered['enforce'+T]({private:false}),{ok:true});
 reg('shadow')('qa-unknown',()=>1);assert(warnings.some(w=>/no policy for qa-unknown/.test(w)));
 const counts={};for(const p of Object.values(POLICY))counts[p.private]=(counts[p.private]||0)+1;
 // A channel the private contract saw writing the profile from a normal window is declared writes:'store'.
 for(const [name,entry] of Object.entries(require('./contracts/private-channels.json')))if(entry.writesProfile)assert.equal(POLICY[name]?.writes,'store',name+' writes the profile');
 // The shell's channels answer the window's top frame only (main.js), never a frame inside it.
 const {fromTopFrame}=require('../electron/channel-policy.js'),top={},sender={mainFrame:top};
 assert.equal(fromTopFrame({sender,senderFrame:top}),true);
 assert.equal(fromTopFrame({sender,senderFrame:{}}),false,'a subframe');
 assert.equal(fromTopFrame({sender,senderFrame:null}),false,'a frame that is gone');
 assert.equal(fromTopFrame({}),false);
 const mainText=require('node:fs').readFileSync(require('node:path').join(__dirname,'../electron/main.js'),'utf8');
 assert.equal((mainText.match(/fromTopFrame\(/g)||[]).length,2,'the channel handler and the synchronous shell message check the frame (download-drag is a handled channel now)');
 console.log('PASS channel policy: '+names.size+' channels, one policy each ('+Object.entries(counts).map(([k,v])=>v+' '+k).join(', ')+'); shadow reports, enforce refuses without calling.');
})().catch(e=>{console.error(e);process.exit(1)});
