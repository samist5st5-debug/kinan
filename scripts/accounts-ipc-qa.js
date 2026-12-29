'use strict';
// Behaviour of the accounts IPC module on its own (moved out of main.js): listing, creating, renaming and recoloring accounts,
// clearing an account's data, and deleting an account (its tabs close first, its data goes before the account, nothing
// is left behind), with private windows refused and every window told.
const assert=require('node:assert/strict');
const {registerAccountsIpc}=require('../electron/accounts-ipc.js');
const ACC=require('../electron/accounts.js');
(async()=>{
 const channels={},events=[];let store={accounts:[],accountRoutes:{}},persists=0,live=0,soon=0;
 const sessions=new Map(),accountSessions=new Map(),accountLogins=new Map();
 const sessionFor=id=>{if(!ACC.find(store.accounts,id))return null;if(!sessions.has(id))sessions.set(id,{id,failClear:false,async clearStorageData(){events.push('clear-data:'+id);if(this.failClear)throw Error('disk')},async clearCache(){events.push('clear-cache:'+id)}});return sessions.get(id)};
 const windowA={win:{isDestroyed:()=>false},tabs:[],closedTabs:[]},windowB={win:{isDestroyed:()=>false},tabs:[],closedTabs:[]};
 registerAccountsIpc({handle:(name,fn)=>{assert(!channels[name],'registered once: '+name);channels[name]=require('./contracts/enforced.js')(name,fn)},getStore:()=>store,storeWriter:require('../electron/store-writer.js').createStoreWriter({getStore:()=>store,persist:()=>{persists++;return true}}),persist:()=>{persists++;return true},persistSoon:()=>{soon++},notifyLive:()=>{live++},windows:()=>[windowA,windowB],
  closeTab:(owner,id,record)=>{events.push('close-tab:'+id+':'+record);owner.tabs=owner.tabs.filter(t=>t.id!==id)},accountSession:sessionFor,accountSessions,accountLogins});
 const expected=['accounts-list','account-create','account-rename','account-recolor','account-clear','account-delete'];
 assert.deepEqual(Object.keys(channels).sort(),[...expected].sort(),'the same six channels as before the move');
 const normal={private:false},priv={private:true};
 // List.
 assert.deepEqual(JSON.parse(JSON.stringify(channels['accounts-list'](priv))),{accounts:[],colors:ACC.COLORS,max:0,private:true});
 let list=channels['accounts-list'](normal);assert.deepEqual(list.accounts,[]);assert.equal(list.max,ACC.MAX_ACCOUNTS);
 // Create, rename, recolor: saved, announced, validated, refused for private windows.
 assert.equal(JSON.stringify(channels['account-create'](priv,'x','blue')),JSON.stringify({ok:false,error:'private'}));
 let made=channels['account-create'](normal,'Work',ACC.COLORS[1]);assert.equal(made.ok,true);assert.equal(made.accounts.length,1);assert.equal(persists,1);assert.equal(live,1,'every live window is told');
 const id=made.accounts[0].id;assert(ACC.find(store.accounts,id));
 assert.equal(channels['account-create'](normal,'   ',null).ok,false,'an empty name is refused');
 assert.equal(channels['account-rename'](normal,id,'Office').accounts[0].name,'Office');assert.equal(channels['account-rename'](priv,id,'Hacked').error,'private');assert.equal(channels['account-rename'](normal,'missing','x').ok,false);
 assert.equal(channels['account-recolor'](normal,id,ACC.COLORS[2]).ok,true);assert.equal(channels['account-recolor'](normal,id,'not-a-color').ok,false);assert.equal(channels['account-recolor'](priv,id,ACC.COLORS[0]).error,'private');
 for(let i=1;i<ACC.MAX_ACCOUNTS;i++)assert.equal(channels['account-create'](normal,'A'+i,ACC.COLORS[0]).ok,true);
 assert.equal(channels['account-create'](normal,'One too many',ACC.COLORS[0]).ok,false,'the account limit holds');
 // Clear: only an existing account, private refused, failure reported.
 assert.equal(JSON.stringify(await channels['account-clear'](priv,id)),JSON.stringify({ok:false,error:'private'}));
 assert.equal(JSON.stringify(await channels['account-clear'](normal,'missing')),JSON.stringify({ok:false,error:'missing'}));
 accountLogins.set(id,{purge(){events.push('purge')}});
 events.length=0;assert.equal(JSON.stringify(await channels['account-clear'](normal,id)),JSON.stringify({ok:true}));assert.deepEqual(events,['purge','clear-data:'+id,'clear-cache:'+id,'purge'],'sign-ins are purged before and after the data is cleared');
 sessionFor(id).failClear=true;assert.equal(JSON.stringify(await channels['account-clear'](normal,id)),JSON.stringify({ok:false,error:'failed'}));sessionFor(id).failClear=false;
 {
  const ses=sessionFor(id),clear=ses.clearStorageData,warn=console.warn,logs=[];
  try{
   console.warn=(...parts)=>logs.push(parts.join(' '));
   ses.clearStorageData=async()=>{throw Object.assign(Error('SECRET7'),{code:'EBUSY'})};
   assert.equal((await channels['account-clear'](normal,id)).ok,false);
  }finally{ses.clearStorageData=clear;console.warn=warn}
  assert.deepEqual(logs,['Account data could not be cleared: EBUSY']);
 }
 // Delete: tabs of that account close in every window (without recording), closed-tab history forgets it, data goes first,
 // and if clearing fails the account stays.
 windowA.tabs=[{id:1,accountId:id},{id:2,accountId:null}];windowB.tabs=[{id:3,accountId:id}];
 windowA.closedTabs=[{accountId:id},{accountId:null},{members:[{accountId:id}]}];windowB.closedTabs=[{accountId:'other'}];
 accountSessions.set(id,sessionFor(id));store.accountRoutes={['x']:id};
 assert.equal(JSON.stringify(await channels['account-delete'](priv,id)),JSON.stringify({ok:false,error:'private'}));assert.equal(JSON.stringify(await channels['account-delete'](normal,'missing')),JSON.stringify({ok:false,error:'missing'}));
 sessionFor(id).failClear=true;assert.equal(JSON.stringify(await channels['account-delete'](normal,id)),JSON.stringify({ok:false,error:'failed'}));assert(ACC.find(store.accounts,id),'a failed data clear keeps the account');sessionFor(id).failClear=false;
 windowA.tabs=[{id:1,accountId:id},{id:2,accountId:null}];windowB.tabs=[{id:3,accountId:id}];windowA.closedTabs=[{accountId:id},{accountId:null},{members:[{accountId:id}]}];
 events.length=0;const removed=await channels['account-delete'](normal,id);assert.equal(removed.ok,true);
 assert.deepEqual(events.slice(0,2),['close-tab:1:false','close-tab:3:false'],'its tabs close first, in every window, without being recorded');assert(events.indexOf('clear-data:'+id)>events.indexOf('close-tab:3:false'),'the data is cleared after the tabs close');
 assert.deepEqual(windowA.tabs.map(t=>t.id),[2]);assert.deepEqual(windowA.closedTabs,[{accountId:null}],'closed-tab history forgets the account');assert.deepEqual(windowB.closedTabs,[{accountId:'other'}]);
 assert(!ACC.find(store.accounts,id)&&!accountSessions.has(id)&&!accountLogins.has(id),'the account, its session entry and its sign-in store are gone');assert(!Object.values(store.accountRoutes).includes(id),'remembered routes to it are forgotten');assert.equal(soon,1,'the clean-up is saved');
 store={accounts:[],accountRoutes:{}};assert.deepEqual(channels['accounts-list'](normal).accounts,[],'the handlers follow a store main replaced');
 console.log('PASS accounts IPC module: six channels as before, create/rename/recolor validated and announced, limit, clear with sign-in purge, delete closes tabs first and keeps the account if clearing fails, private windows refused, replaced store followed.');
})().catch(error=>{console.error(error);process.exitCode=1});
