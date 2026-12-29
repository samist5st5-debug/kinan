'use strict';
// Browser-facing regressions in the rc9 form helper. These tests exercise the
// same functions and trusted-event decisions without any external account.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../electron/page-preload.js'),'utf8');
class Input{
 constructor({autocomplete='username webauthn',type='text',name='identifier',id='identifierId'}={}){
  Object.assign(this,{autocomplete,type,name,id,disabled:false,readOnly:false,isConnected:true});
 }
 getAttribute(){return ''}
}
const metaStart=source.indexOf('const CODE_FIELD='),metaEnd=source.indexOf('\nfunction ',source.indexOf('function fieldMeta(')+10);
const metaContext=vm.createContext({HTMLInputElement:Input,HTMLTextAreaElement:class{}});
vm.runInContext(source.slice(metaStart,metaEnd),metaContext);
for(const [autocomplete,field] of [['username webauthn','username'],['section-login username webauthn','username'],['email webauthn','email'],['current-password webauthn','password']]){
 const result=metaContext.fieldMeta(new Input({autocomplete}));
 assert.equal(result?.field,field,'Trailing webauthn must preserve the underlying autofill field: '+autocomplete);
}
assert.equal(metaContext.fieldMeta(new Input({autocomplete:'one-time-code',type:'text'})),null,'Do not treat verification codes as saved credentials');
const input=new Input(),other=new Input(),listeners={};
let selected=0,closed=0,prevented=0;
const context=vm.createContext({Date,document:{activeElement:input,addEventListener:(name,callback)=>{listeners[name]=callback}},
 activeOffer:{input,suggestions:[{token:'fixture'}]},offerHost:{isConnected:true},offerRoot:null,selectedOffer:0,lastGesture:0,
 closeSuggestions:()=>{closed++},requestSuggestions:()=>{},pickSuggestion:()=>{selected++}});
const keyStart=source.indexOf("document.addEventListener('keydown',event=>{"),keyEnd=source.indexOf("\nwindow.addEventListener('blur'",keyStart);
vm.runInContext(source.slice(keyStart,keyEnd),context);
const event=(key,target=input,extra={})=>({isTrusted:true,key,target,preventDefault:()=>{prevented++},...extra});
listeners.keydown(event('Enter',other));
assert.equal(prevented,0,'A stale suggestion must not swallow Enter in another login field or on Next');
assert.equal(selected,0);
context.offerHost=null;listeners.keydown(event('Enter'));
assert.equal(prevented,0,'A hidden/removed dropdown cannot block form submission');
context.offerHost={isConnected:true};
listeners.keydown(event('Enter',input,{isComposing:true}));
assert.equal(prevented,0,'IME confirmation must not choose a saved credential');
listeners.keydown(event('Enter',input,{defaultPrevented:true}));
assert.equal(prevented,0,'Respect an already handled event');
listeners.keydown(event('Enter'));
assert.equal(prevented,1);assert.equal(selected,1,'A visible focused suggestion still supports Enter');
context.selectedOffer=-1;listeners.keydown(event('Enter'));
assert.equal(prevented,1);assert.equal(selected,1,'Opening suggestions alone must not replace normal Enter submission');
listeners.keydown(event('ArrowDown'));
assert.equal(prevented,2,'Visible suggestion navigation remains functional');
assert.equal(context.selectedOffer,0,'ArrowDown deliberately selects the first account');
listeners.keydown(event('Tab'));
assert(closed>0,'Tab leaves the field normally');
console.log('PASS sign-in regressions: username/webAuthn tokens, stale dropdowns, Next/Enter, composition and explicit suggestion choice.');
