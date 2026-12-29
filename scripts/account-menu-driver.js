'use strict';
// Runtime tests drive the native account menus (the only production path to adding an account to a tab or detaching one;
// the group-account-add / detach-site-account channels had no UI caller and were removed). Call before the first menu opens.
const I18N=require('../ui/i18n.js');
const MAIN=['ar','en'].map(l=>I18N.t(l,'accountsMain'));
module.exports=function accountMenuDriver(Menu,js,wait=ms=>new Promise(r=>setTimeout(r,ms))){
 let shown=null;const build=Menu.buildFromTemplate.bind(Menu);
 Menu.buildFromTemplate=items=>{const menu=build(items);menu.popup=o=>{shown={items,close:(o&&o.callback)||(()=>{})}};return menu};
 async function open(kind,tabId){
  shown=null;if(!await js('kinan.accountMenu('+JSON.stringify(kind)+','+tabId+')'))return null;
  for(let i=0;i<100&&!shown;i++)await wait(50);return shown;
 }
 async function pick(kind,tabId,choose){
  const menu=await open(kind,tabId),item=menu&&menu.items.find(choose);
  if(!item||!item.click||item.enabled===false)return false;
  item.click();menu.close();await wait(150);return true;
 }
 // Waits for the menu a real input opens (a right click).
 async function watch(act){shown=null;await act();for(let i=0;i<60&&!shown;i++)await wait(50);return shown}
 // label: the account name, or 'main' for the main account. True when the menu offered it and it was clicked.
 const add=(tabId,label)=>pick('add-account',tabId,x=>label==='main'?MAIN.includes(x.label):x.label===label);
 // The group-item menu is [close this one, detach].
 const detach=async tabId=>{const menu=await open('group-item',tabId);if(!menu)return false;menu.items[1].click();menu.close();await wait(150);return true};
 return{open,add,detach,watch};
};
