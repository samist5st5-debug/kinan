'use strict';
// Themed context menus (UI audit B3): the page and address-bar right-click menus are drawn by the shell like the tab
// menu, not as a native white menu. Main builds the same Electron menu template as before; serializeMenu turns it into
// plain rows for the shell (label, shortcut, checked, enabled, submenu) and keeps the items by id, and runPick runs the
// row the person chose: its click (checkboxes and radio items get their new state), or an edit role (cut, copy,
// paste...) on the page or field the menu was for. Nothing but plain data crosses to the shell.
const {fileErrorCode}=require('./error-log.js');
const ROLES=Object.freeze({undo:'undo',redo:'redo',cut:'cut',copy:'copy',paste:'paste',pasteAndMatchStyle:'pasteAndMatchStyle',selectAll:'selectAll',delete:'delete'});
function serializeMenu(items,actions=[]){
 const list=[];
 for(const item of Array.isArray(items)?items:[]){
  if(!item||item.visible===false)continue;
  if(item.type==='separator'){if(list.length&&!list.at(-1).sep)list.push({sep:true});continue}
  const id=String(actions.length);actions.push(item);
  const row={id,label:String(item.label||''),enabled:item.enabled!==false,accel:item.accelerator?String(item.accelerator):''};
  if(item.type==='checkbox'||item.type==='radio')row.checked=!!item.checked;
  if(Array.isArray(item.submenu)){row.submenu=serializeMenu(item.submenu,actions).list;if(!row.submenu.length)row.enabled=false}
  list.push(row);
 }
 while(list.length&&list.at(-1).sep)list.pop();
 return {list,actions};
}
function runPick(actions,id,target=null,win=null){
 if(id===null||id===undefined||!/^\d+$/.test(String(id)))return false;
 const item=actions?.[Number(id)];
 if(!item||item.enabled===false||Array.isArray(item.submenu))return false;
 if(item.role){
  const method=ROLES[item.role];
  if(!method||!target||target.isDestroyed?.()||typeof target[method]!=='function')return false;
  try{target[method]()}catch{}
  return true;
 }
 if(typeof item.click!=='function')return false;
 const menuItem=item.type==='checkbox'?{...item,checked:!item.checked}:item.type==='radio'?{...item,checked:true}:item;
 try{item.click(menuItem,win,{})}catch(error){console.warn('Themed menu item failed:',fileErrorCode(error))}
 return true;
}
module.exports={serializeMenu,runPick,ROLES};
