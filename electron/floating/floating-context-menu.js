'use strict';
// A deliberately bounded native edit/navigation menu; no main-window or vault capabilities.
const {webAddress}=require('./floating-browser.js');
// openTab(url,{private}): «Open link in new tab» opens a floating tab beside the page (floating tabs, 2026-12-16); a private
// window is a main-window page.
function showFloatingContextMenu({Menu,clipboard,nativeText,wc,params,navigate,openTab=null,showMenu=null}){
 if((!Menu&&!showMenu)||wc.isDestroyed())return;
 const item=(key,click,enabled=true)=>({label:nativeText(key),click,enabled});
 const items=[];
 if(params.isEditable){
  items.push(item('ctxUndo',()=>wc.undo(),!!params.editFlags?.canUndo),item('ctxRedo',()=>wc.redo(),!!params.editFlags?.canRedo),{type:'separator'},item('ctxCut',()=>wc.cut(),!!params.editFlags?.canCut),item('ctxCopy',()=>wc.copy(),!!params.editFlags?.canCopy),item('ctxPaste',()=>wc.paste(),!!params.editFlags?.canPaste),item('ctxSelectAll',()=>wc.selectAll()));
 }else if(params.selectionText)items.push(item('ctxCopy',()=>wc.copy()),item('ctxSelectAll',()=>wc.selectAll()));
 const link=webAddress(params.linkURL||'');
 if(link){
  if(openTab)items.push(item('ctxOpenLinkNewTab',()=>{openTab(link,{background:false})}));
  items.push(item('kxFloatOpen',()=>{void navigate(link)}));
  if(openTab)items.push(item('ctxOpenLinkPrivate',()=>{openTab(link,{private:true})}));
  items.push(item('ctxCopyLink',()=>clipboard.writeText(link)),item('ctxSaveLinkAs',()=>{try{wc.downloadURL(link)}catch{}}));
 }
 const image=params.mediaType==='image'?webAddress(params.srcURL||''):null;
 if(image)items.push(item('ctxSaveImageAs',()=>wc.downloadURL(image)));
 if(items.length)items.push({type:'separator'});
 items.push(item('back',()=>{if(wc.navigationHistory.canGoBack())wc.navigationHistory.goBack()},wc.navigationHistory.canGoBack()),item('forward',()=>{if(wc.navigationHistory.canGoForward())wc.navigationHistory.goForward()},wc.navigationHistory.canGoForward()),item('reload',()=>wc.reload()));
 if(showMenu)return showMenu(items);
 Menu.buildFromTemplate(items).popup();
}
module.exports={showFloatingContextMenu};
