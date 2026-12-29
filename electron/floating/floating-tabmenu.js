'use strict';
/* global floating:readonly */
const list=document.getElementById('list');
const closeMenu=()=>floating.action('tabmenu-close');
async function start(){
 const state=await floating.action('tabmenu-state');
 if(!state)return closeMenu();
 const {rtl,rows}=state;
 document.documentElement.dir=rtl?'rtl':'ltr';
 document.documentElement.lang=rtl?'ar':'en';
 let parent=null;
 function render(items,restore){
  list.replaceChildren();
  if(parent){
   const back=document.createElement('button');
   back.role='menuitem';back.textContent=(rtl?'\u2192 ':'\u2190 ')+parent.label;
   back.onclick=goBack;list.append(back);
  }
  for(const item of items){
   if(item.separator){
    const line=document.createElement('div');line.role='separator';list.append(line);continue;
   }
   const button=document.createElement('button'),label=document.createElement('span');
   button.role='menuitem';button.disabled=item.disabled;label.textContent=item.label;
   button.append(label);
   if(item.children){
    button.setAttribute('aria-haspopup','menu');button.append(rtl?'\u2039':'\u203a');
    button.onclick=()=>{parent=item;render(item.children)};
   }else button.onclick=()=>floating.action('tabmenu-select',{index:item.index});
   list.append(button);
   if(item===restore)button.focus();
  }
  if(!restore)list.querySelectorAll('button:enabled')[parent?1:0]?.focus();
  void floating.action('surface-fit',{height:list.scrollHeight+2});
 }
 function goBack(){const old=parent;parent=null;render(rows,old)}
 document.addEventListener('keydown',event=>{
  const buttons=[...list.querySelectorAll('button:enabled')],i=buttons.indexOf(document.activeElement);
  const key=event.key;
  if(key==='Escape'||key==='Tab')void closeMenu();
  else if(key==='Home'||key==='End')buttons.at(key==='Home'?0:-1)?.focus();
  else if(key==='ArrowDown'||key==='ArrowUp')buttons[(buttons.length+i+(key==='ArrowDown'?1:-1))%buttons.length]?.focus();
  else if(key===(rtl?'ArrowLeft':'ArrowRight')&&buttons[i]?.hasAttribute('aria-haspopup'))buttons[i].click();
  else if(key===(rtl?'ArrowRight':'ArrowLeft')&&parent)goBack();
  else return;
  event.preventDefault();
 });
 render(rows);
}
void start();
