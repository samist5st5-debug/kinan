'use strict';
// Exercise the real renderer functions with DOM/IPC doubles; no browser or user data.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const dict=require('../ui/i18n.js');global.window=global;require('../ui/kinan-icons.js');
const source=fs.readFileSync(path.join(__dirname,'../ui/kinan-experience.js'),'utf8');
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const list={innerHTML:'',isConnected:true,querySelectorAll:()=>[]},settings={hidden:false},disclosure={open:true};
const fields=[],timers=new Map(),notices=[],calls=[];let language='ar',reply={ok:true,value:'< & " example secret'},timerId=0;
const nodes={kxVaultList:list,settingsView:settings,kxVaultDisclosure:disclosure};
const context=vm.createContext({URL,Map,Set,console,esc,KinanIcons:global.KinanIcons,
 t:key=>dict.t(language,key),tr:key=>esc(dict.t(language,key)),$:id=>nodes[id],
 vaultCache:[],vaultQuery:'',vaultType:'',vaultConfirm:'',vaultOpenGroups:new Set(),vaultIcons:new Map(),
 vaultSecretEpoch:0,vaultSecretTimer:0,section:'autofill',VAULT_LABELS:{password:'vaultPasswords'},
 document:{hidden:false,querySelectorAll:()=>fields},
 setTimeout:(fn,delay)=>{const id=++timerId;timers.set(id,{fn,delay});return id},clearTimeout:id=>timers.delete(id),
 h:{notify:key=>notices.push(key)},api:{vaultPasswordAction:async(id,action)=>{calls.push({id,action});return typeof reply==='function'?reply():reply}}
});
vm.runInContext(source.slice(source.indexOf(' const vaultHost='),source.indexOf(' async function loadDupes()')),context);
function control(id,reveal=true,username=false){
 const attrs={},field={value:'',type:'password'},button={dataset:reveal?{vaultReveal:id}:{vaultCopy:id,vaultCopyField:username?'username':'password'},
  disabled:false,isConnected:true,hasAttribute:n=>reveal&&n==='data-vault-reveal',setAttribute:(k,v)=>attrs[k]=v};
 const wrap={querySelector:selector=>selector==='[data-vault-password]'?field:button};
 field.closest=button.closest=()=>wrap;fields.push(field);return{field,button,attrs};
}
(async()=>{
 context.vaultCache=[{id:'a',category:'password',origin:'https://www.example.com',username:'a<&"'},
  {id:'b',category:'password',origin:'https://example.com/login',username:'b'},
  {id:'c',category:'password',origin:'https://other.example.org',username:'c'}];
 context.drawVault();assert.equal((list.innerHTML.match(/data-vault-group=/g)||[]).length,2);
 assert(list.innerHTML.includes('الحسابات: 2'));assert(!list.innerHTML.includes('data-vault-reveal='),'collapsed sites contain no accounts');
 context.vaultOpenGroups.add('site:example.com');context.drawVault();
 assert.equal((list.innerHTML.match(/data-vault-password /g)||[]).length,2);
 assert.equal((list.innerHTML.match(/data-vault-copy-field="password"/g)||[]).length,2);
 assert(list.innerHTML.includes('a&lt;&amp;&quot;'),'user text escaped');
 language='en';context.drawVault();assert(list.innerHTML.includes('Accounts: 2')&&list.innerHTML.includes('Show password'));
 const a=control('a'),b=control('b');await context.vaultPasswordAction(a.button);
 assert.equal(a.field.value,reply.value);assert.equal(a.attrs['aria-pressed'],'true');assert.equal(b.field.value,'');
 await context.vaultPasswordAction(a.button);assert.equal(a.field.value,'');assert.equal(a.field.type,'password');
 const copy=control('b',false);await context.vaultPasswordAction(copy.button);
 assert.deepEqual(calls.at(-1),{id:'b',action:'copy'});assert.equal(copy.field.value,'');
 await context.vaultPasswordAction(control('a',false,true).button);assert.equal(calls.at(-1).action,'copy-username');
 await context.vaultPasswordAction(a.button);const timer=[...timers.values()].at(-1);assert.equal(timer.delay,60000);timer.fn();assert.equal(a.field.value,'');
 let finish;reply=()=>new Promise(r=>finish=r);const pending=context.vaultPasswordAction(a.button);
 context.hideVaultPasswords();finish({ok:true,value:'late secret'});await pending;assert.equal(a.field.value,'');assert.equal(a.button.disabled,false);
 for(const state of ['hidden','closed','detached']){
  reply={ok:true,value:'hidden secret'};
  if(state==='hidden')settings.hidden=true;if(state==='closed')disclosure.open=false;if(state==='detached')a.button.isConnected=false;
  await context.vaultPasswordAction(a.button);assert.equal(a.field.value,'');settings.hidden=false;disclosure.open=true;a.button.isConnected=true;
 }
 reply={ok:false};await context.vaultPasswordAction(a.button);assert.equal(notices.at(-1),'kxOperationFailed');assert.equal(a.button.disabled,false);
 reply=()=>Promise.reject(Error('test failure'));await context.vaultPasswordAction(copy.button);assert.equal(notices.at(-1),'kxOperationFailed');assert.equal(copy.button.disabled,false);
 reply={ok:true,value:'shown'};await context.vaultPasswordAction(a.button);context.drawVault();assert.equal(a.field.value,'','redrawing clears values');
 console.log('OK renderer doubles: site groups/counts, separate controls, escaped text, translations, eye/copy isolation, clearing, timeout, failures and stale responses.');
})().catch(e=>{console.error(e);process.exitCode=1});
