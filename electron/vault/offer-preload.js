'use strict';
const {ipcRenderer}=require('electron');
const node=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text)el.textContent=text;return el};
const keyIcon=()=>{
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),line=document.createElementNS(ns,'path');
 svg.setAttribute('aria-hidden','true');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');
 svg.setAttribute('stroke-width','1.65');svg.setAttribute('stroke-linecap','round');svg.setAttribute('stroke-linejoin','round');
 const circle=document.createElementNS(ns,'circle');
 circle.setAttribute('cx','8');circle.setAttribute('cy','9');circle.setAttribute('r','4');
 line.setAttribute('d','M11 12l7 7m-3-3 2-2m0 4 2-2');svg.append(circle,line);return svg;
};
ipcRenderer.once('offer-list',(_event,{origin,rows,login,generate})=>{
 document.body.setAttribute('aria-label',origin);
 ipcRenderer.on('offer-highlight',(_event,index)=>{
  document.querySelectorAll('button[aria-selected]').forEach((button,i)=>{
   button.setAttribute('aria-selected',String(i===index));
   if(i===index)button.scrollIntoView({block:'nearest'});
  });
 });
 rows.forEach(({label,detail},index)=>{
  const button=node('button'),copy=node('div','copy'),name=node('span','',label);
  button.type='button';button.setAttribute('role','option');button.setAttribute('aria-selected','false');name.dir='auto';copy.append(name);
  if(generate)detail=document.documentElement.dir==='rtl'?'توليد عند الاختيار':'Generate on selection';
  if(detail){const small=node('small','',detail);small.dir='auto';copy.append(small)}
  if(login||generate)button.append(keyIcon());
  button.title=origin;
  button.append(copy);
  button.addEventListener('click',event=>{if(event.isTrusted)ipcRenderer.send('offer-choice',index)});
  document.body.append(button);
 });
 if(login){
  const footer=node('footer'),manage=node('button','manage',document.documentElement.dir==='rtl'?'إدارة كلمات المرور':'Manage passwords');
  manage.type='button';
  manage.addEventListener('click',event=>{if(event.isTrusted)ipcRenderer.send('offer-manage')});
  footer.append(manage);document.body.append(footer);
 }
});
