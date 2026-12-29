'use strict';
// Run the actual preload handlers with local form fixtures only.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const src=fs.readFileSync(require.resolve('../electron/page-preload.js'),'utf8');
class Input{
 constructor(form,type,autocomplete){
  this.form=form;this.type=type;this.autocomplete=autocomplete;this.name=autocomplete;
  this.id='';this.isConnected=true;this.value='';form.elements.push(this);
 }
 getAttribute(key){return this[key]||''}
 closest(){return null}
 getBoundingClientRect(){return {x:8,y:8,width:220,height:32}}
 get value(){return this.text}
 set value(text){this.text=text}
 dispatchEvent(){}
}
const listeners={},sent=[],document={};
const view={};view.top=view;
const ctx=vm.createContext({document,window:view,scrollX:0,scrollY:0,HTMLInputElement:Input,HTMLTextAreaElement:class{},Event:class{},
 ipcRenderer:{on:(channel,fn)=>{listeners[channel]=fn},send:(name,data)=>sent.push({name,data})}});
const section=(from,to)=>src.slice(src.indexOf(from),src.indexOf(to,src.indexOf(from)));
vm.runInContext(section('let activeOffer=null','// Field memory (Chrome')+
 section('function setFieldValue(','function captureForm(')+
 ';this.ask=requestSuggestions;',ctx);
ctx.pick=()=>listeners['kinan:page-autofill-choice'](null,{requestId:sent.at(-1).data.requestId,token:'fixture'});
function begin(){
 const form={elements:[]},input=new Input(form,'password','current-password');
 document.activeElement=input;ctx.ask(input);
 return {form,input,requestId:sent.at(-1).data.requestId};
}
const deliver=({requestId})=>listeners['kinan:page-autofill-data'](null,{requestId,values:{password:'fixture-value'}});
{
 const f=begin();ctx.pick(0);deliver(f);
 assert.equal(f.input.value,'fixture-value');
}
for(const change of [x=>{x.placeholder='OTP'},x=>{x.labels=[{textContent:'رمز التحقق'}]},x=>{x.readOnly=true},x=>{x.type='text'},x=>{x.autocomplete='new-password'},x=>{x.form={elements:[x]}}]){
 const f=begin();change(f.input);ctx.pick(0);
 assert.equal(sent.at(-1).name,'kinan:page-autofill-dismiss','field changed before selection');
}
{
 const f=begin();ctx.pick(0);f.input.type='text';deliver(f);
 assert.equal(f.input.value,'','do not fill a changed field after the reply');
}
{
 const f=begin();ctx.pick(0);const later=new Input(f.form,'password','current-password');deliver(f);
 assert.equal(f.input.value,'fixture-value');assert.equal(later.value,'','new fields need a fresh offer');
}
{
 const form={elements:[]},input=new Input(form,'password','new-password');
 const confirm=new Input(form,'password','new-password');
 document.activeElement=input;ctx.ask(input);
 let generations=0;
 ctx.strongPassword=()=>{generations++;return 'generated-fixture'};
 assert.equal(input.value,'');
 const late=new Input(form,'password','new-password');
 ctx.origin=()=> 'https://example.invalid';
 ctx.pick(0);
 assert.equal(generations,0);
 listeners['kinan:page-autofill-generate'](null,{requestId:sent.at(-1).data.requestId});
 assert.equal(generations,1);
 assert.equal(input.value,'generated-fixture');
 assert.equal(confirm.value,'generated-fixture');
 assert.equal(late.value,'');
}
console.log('PASS autofill binds a selection to the original form and fields through delivery');
