'use strict';
// Behaviour contract for private windows, over every window channel of every channel module:
// called from a private window, with several kinds of arguments, no channel may change the saved profile.
// The same calls from a normal window show which channels do write the profile; that list is recorded in
// private-channels.json, and a new channel (or one whose behaviour changes) must be classified there.
// Node only. It compares a fingerprint of the whole store before and after each call.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
// No real browser data on the test machine may leak in (chrome-import reads Chrome's folder under LOCALAPPDATA on
// Windows, the home folder elsewhere): point both at an empty folder so every machine gives the same answers.
{const empty=fs.mkdtempSync(path.join(require('node:os').tmpdir(),'kinan-contract-home-'));process.env.LOCALAPPDATA=empty;process.env.HOME=empty;process.env.USERPROFILE=empty}
const {makeEnv,ROOT}=require('./env.js');
const MODULES=require('../electron-files.js').electronFiles().filter(f=>/-ipc\.js$/.test(f)&&f!=='page-channels-ipc.js');
const ARGS=[[],['https://a.example/page'],[true],[false],[1],['id-1','https://a.example/'],[{}],[{theme:'midnight',url:'https://a.example/',name:'X'}],['searchEngine','bing'],['tabSleepMinutes',0]];
const SAMPLE={language:'ar',history:[{url:'https://a.example/page',at:1,title:'A'}],downloads:[{id:'id-1',filename:'a.txt',status:'completed'}],
 bookmarks:[{url:'https://a.example/page',title:'A',folderId:null}],bookmarkFolders:[],accounts:[{id:'id-1',name:'Work',color:'teal'}],accountRoutes:{},
 sitePermissions:{'https://a.example':{geolocation:'allow'}},sitePermissionTimes:{},adBlockAllowedSites:['a.example'],adBlockCookies:false,
 savedSessions:[{id:'id-1',name:'S',tabs:[]}],siteNotes:{},apps:[{id:'id-1',name:'App',path:'C:\\a.exe'}],uiPreferences:{theme:'soft'},
 wallpaperFolder:'C:\\w',vpnSelection:'warp',shortcuts:{},localProfile:{name:'Me'},autofillNeverSites:['a.example'],tabSleepMinutes:30,restoreTabLimit:35};
const policyMismatch=new Set();
const withTimeout=(promise,ms=250)=>Promise.race([Promise.resolve(promise).catch(()=>undefined),new Promise(r=>setTimeout(r,ms))]);
async function observe(file,privateWindow){
 const out={};
 const e=makeEnv(SAMPLE);
 try{require(path.join(ROOT,'electron',file))[Object.keys(require(path.join(ROOT,'electron',file))).find(k=>/^register/.test(k))](e.deps())}catch(error){throw Error(file+' could not be registered: '+error.message)}
 const names=Object.keys(e.channels);e.cleanup();
 for(const name of names){
  let writes=false;
  for(const args of ARGS){
   const env=makeEnv(SAMPLE);const mod=require(path.join(ROOT,'electron',file));
   try{mod[Object.keys(mod).find(k=>/^register/.test(k))](env.deps({profileWritable:()=>true}))}catch{}
   const before=JSON.stringify(env.store);
   try{await withTimeout(env.channels[name](privateWindow?env.private:env.normal,...args))}catch{}
   await new Promise(r=>setImmediate(r));
   if(JSON.stringify(env.store)!==before)writes=true;
   for(const w of env.policyWarnings)policyMismatch.add(w);
   env.cleanup();
  }
  out[name]=writes;
 }
 return out;
}
(async()=>{
 const snapshotFile=path.join(__dirname,'private-channels.json');
 const recorded=fs.existsSync(snapshotFile)?JSON.parse(fs.readFileSync(snapshotFile,'utf8')):null;
 const observed={},leaks=[];
 for(const file of MODULES){
  const normal=await observe(file,false),priv=await observe(file,true);
  for(const name of Object.keys(normal)){observed[name]={module:file,writesProfile:normal[name]};if(priv[name])leaks.push(name)}
 }
 assert.deepEqual([...policyMismatch],[],'a channel answered a private window differently from channel-policy.js');
 assert.deepEqual(leaks,[],'a private window changed the saved profile through: '+leaks.join(', '));
 // Channels registered outside an *-ipc.js module (main.js, coupons.js) cannot be called here: their entries are
 // classified by hand, kept as recorded, and checked by their own QA (page-behavior-qa, coupons-qa).
 for(const [name,entry] of Object.entries(recorded||{}))if(!MODULES.includes(entry.module)&&!observed[name])observed[name]=entry;
 const sorted=Object.fromEntries(Object.keys(observed).sort().map(k=>[k,observed[k]]));
 if(process.argv.includes('--update')||!recorded){fs.writeFileSync(snapshotFile,JSON.stringify(sorted,null,1)+'\n');console.log('private-channels.json written ('+Object.keys(sorted).length+' channels)');}
 else assert.deepEqual(sorted,recorded,'channel list or profile-writing behaviour changed: classify it, then run with --update');
 const writers=Object.values(sorted).filter(x=>x.writesProfile).length;
 console.log('PASS private contract: '+Object.keys(sorted).length+' window channels in '+MODULES.length+' modules × '+ARGS.length+' argument shapes; from a private window none changes the saved profile ('+writers+' do from a normal window).');
 process.exit(0);
})().catch(e=>{console.error(e);process.exit(1)});
