'use strict';
// Exercise the actual frozen bridge with a local transport. No Electron process or user profile.
// node scripts/preload-contract-qa.js --inventory prints the observed channels and literal UI references.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const {EventEmitter}=require('node:events');
const {POLICY,guardChannels}=require('../electron/channel-policy.js');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const transport=new EventEmitter(),calls=[],rows=[];
const result=Object.freeze({fixture:true});
for(const kind of ['invoke','send','sendSync']){
 transport[kind]=(channel,...args)=>{calls.push({kind,channel,args});return result};
}
let api;
const contextBridge={exposeInMainWorld(key,value){
 assert.equal(key,'kinan');assert.equal(api,undefined);api=value;
}};
vm.runInNewContext(read('electron/preload.js'),{require(name){
 assert.equal(name,'electron');return {contextBridge,ipcRenderer:transport};
}});
assert(api&&Object.isFrozen(api));
const seen=new Set();
function record(method,kind,channel){
 assert.match(channel,/^kinan:[a-z0-9-]+$/);
 const key=kind+' '+channel;
 assert(!seen.has(key),'duplicate bridge entry '+key);
 seen.add(key);
 rows.push({method,kind,channel});
}
function listener(method,subscribe){
 const event=Object.freeze({sender:transport});
 let delivered=0;
 const unsubscribe=subscribe((...args)=>{
  assert(!args.includes(event)&&!args.includes(transport),method+' must not expose the IPC event or sender');
  assert.equal(calls.length,0,method+' acknowledged before the UI rendered');
  delivered++;
  return true;
 });
 assert.equal(typeof unsubscribe,'function',method);
 const channels=transport.eventNames();
 assert.equal(channels.length,1,method);
 const [channel]=channels;
 record(method,'on',channel);
 const payload={id:73};
 transport.emit(channel,event,payload);
 assert.equal(delivered,1,method);
 if(method==='onKinanDialog'){
  assert.deepEqual(calls.splice(0),[{kind:'send',channel:'kinan:dialog-ack',args:[73]}]);
  record(method,'send','kinan:dialog-ack');
 }
 assert.equal(calls.length,0,method);
 unsubscribe();
 assert.equal(transport.listenerCount(channel),0,method+' left a listener attached');
 transport.emit(channel,event,payload);
 assert.equal(delivered,1,method);
 if(method==='onKinanDialog'){
  for(const fail of [()=>false,()=>{throw Error('renderer failed')}]){
   const off=subscribe(fail);
   transport.emit(channel,event,payload);
   assert.equal(calls.length,0,'a missing box must not be acknowledged');
   off();
  }
 }
}
for(const [method,fn] of Object.entries(api)){
 assert.equal(typeof fn,'function',method);
 if(/^on[A-Z]/.test(method)){listener(method,fn);continue}
 const returned=fn('fixture');
 assert.equal(calls.length,1,method+' must make one IPC call');
 const {kind,channel}=calls.pop();
 record(method,kind,channel);
 if(method==='uiPreferencesFlush'||method==='kinanDialogAnswer'){
  assert.equal(kind,method==='uiPreferencesFlush'?'sendSync':'send');
  assert.equal(channel,method==='uiPreferencesFlush'?'kinan:ui-preferences-flush':'kinan:dialog-answer');
  continue;
 }
 assert.equal(kind,'invoke',method);
 assert.equal(returned,result,method+' must return the IPC result');
 const name=channel.slice(6);
 assert(Object.hasOwn(POLICY,name),method+' has no policy');
 const expected=name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
 assert.equal(method,name==='download-drag'?'downloadDragStart':expected);
 let handler,ran=0;
 guardChannels((_,fn)=>{handler=fn},{mode:'enforce'})(name,()=>++ran);
 assert.equal(handler({private:false}),1);
 const answer=handler({private:true});
 if(POLICY[name].private==='deny'){
  assert.equal(ran,1,method+' ran for a private window');
  assert.deepEqual(answer,POLICY[name].refuse);
 }else assert.equal(ran,2);
}
assert.equal(calls.length,0);
assert.equal(transport.eventNames().length,0);
if(process.argv.includes('--inventory')){
 const refs=new Map(),handlers=new Map();
 // These are source locations, not proof of use. Computed calls require runtime review.
 for(const file of require('./electron-files.js').electronFiles()){
  const source=read('electron/'+file).replace(/^\s*\/\/.*$/gm,'');
  for(const match of source.matchAll(/(?<![\w.])handle\('([a-z0-9-]+)'|ipcMain\.on\('kinan:([a-z0-9-]+)'|\.send\('kinan:([a-z0-9-]+)'/g)){
   const key=(match[1]?'invoke':match[2]?'send':'on')+':'+(match[1]||match[2]||match[3]);
   if(!handlers.has(key))handlers.set(key,new Set());
   handlers.get(key).add(file);
  }
 }
 for(const [,file] of read('ui/index.html').matchAll(/<script\b[^>]*\bsrc=["']([^"'?]+\.js)/g)){
  if(file.startsWith('../')||file.includes('vendor/'))continue;
  for(const word of new Set(read('ui/'+file).match(/[a-zA-Z_$][\w$]*/g))){
   if(!Object.hasOwn(api,word))continue;
   if(!refs.has(word))refs.set(word,[]);
   refs.get(word).push(file);
  }
 }
 console.log(JSON.stringify(rows.map(row=>{
  const name=row.channel.slice(6),policy=row.kind==='invoke'?POLICY[name]:null;
  const key=(row.kind==='sendSync'?'send':row.kind)+':'+name;
  return {...row,private:policy?.private||null,writes:policy?.writes||null,
   mainReferences:[...(handlers.get(key)||[])],literalReferences:refs.get(row.method)||[]};
 }),null,2));
}else console.log('PASS preload contracts: '+Object.keys(api).length+' methods, '+seen.size+' routes, private refusals and listener cleanup.');
