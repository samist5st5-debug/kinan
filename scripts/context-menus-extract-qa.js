'use strict';
/* Audit B-ش4: the editing/selection group was extracted unchanged from showPageContextMenu into
   editableSelectionItems. This check pins the representative editable menu's item order (spelling
   suggestions, dictionary, undo/redo, cut/copy/paste/select-all, then navigation and page items)
   and the cancel state: a themed menu closed with no pick, or answered with a stale sequence,
   runs no action. Dependencies are stubbed; no Electron window is opened. */
const assert=require('node:assert/strict');
const Module=require('node:module');
const stubs={
 './group-colors.js':{nextGroupColor:()=>'blue'},
 './live-store.js':{liveStore:getStore=>getStore()},
 './vault/autofill-policy.js':{webOrigin:()=>''},
 '../ui/shortcuts.js':{bindings:()=>({}),runnable:()=>false},
 './page-translate.js':{},
 './page-state.js':{liveContents:()=>null},
 './browser-zoom.js':{},
 './media-download.js':{web:()=>false,rankMedia:()=>[],wholeTrack:url=>url},
 './media-panel.js':{REVERSE_ENGINES:[],reverseSearchUrl:()=>null,youTubePage:()=>false},
 './navigation.js':{traverse:()=>true}
};
const load=Module._load;
Module._load=function(request,...rest){
  if(Object.hasOwn(stubs,request))return stubs[request];
  return load.call(this,request,...rest);
};
let captured=null;
const {createContextMenus}=require('../electron/context-menus.js');
Module._load=load;
const menus=createContextMenus({
  getStore:()=>({language:'ar',shortcuts:{}}),
  dialog:{},Menu:{buildFromTemplate:items=>({popup:({callback})=>{captured=items;if(callback)callback()}})},
  BOOKMARKS:'kinan://bookmarks',searchHome:()=>'https://search.example/',HOME:'kinan://home',SETTINGS:'kinan://settings',
  accountMenuItems:()=>[],activateRelativeTab:()=>{},closeTab:()=>{},copyPageText:()=>{},createWindow:()=>{},
  forcedImageDownloads:new Map(),forcedPositions:new Map(),inspectElementAt:()=>{},mediaCatalog:{list:()=>[]},
  nativeText:key=>key,navigate:()=>{},newTab:()=>{},notify:()=>{},openViewSource:()=>{},parseTarget:text=>text,
  reloadWebsiteTab:()=>{},restoreClosedTab:()=>false,safeWebURL:url=>/^https:/.test(String(url||'')),
  saveMedia:()=>{},saveWebsitePage:()=>{},showTab:()=>{},toggleDevTools:()=>{},
  translateText:async()=>({status:'unsupported'}),translateSelectionOn:()=>true
});
const shell={isDestroyed:()=>false,isLoading:()=>true,isFocused:()=>true,
  executeJavaScript:async()=>{},send:()=>{},focus:()=>{}};
const wc={id:7,isDestroyed:()=>false,getURL:()=>'https://example.com/',navigationHistory:{canGoBack:()=>true,canGoForward:()=>false},
  session:{addWordToSpellCheckerDictionary:()=>{}},replaceMisspelling:()=>{},undo:()=>{},redo:()=>{},
  cut:()=>{},copy:()=>{},paste:()=>{},selectAll:()=>{}};
const tab={id:1,accountId:null,view:{webContents:wc}};
const p={win:{webContents:shell,isDestroyed:()=>false},tabs:[tab],activeId:1,private:false};
(async()=>{
menus.showPageContextMenu(p,tab,{isEditable:true,misspelledWord:'teh',dictionarySuggestions:['the','ten'],
  editFlags:{canUndo:true,canRedo:false,canCut:true,canCopy:true,canPaste:true,canSelectAll:true},
  mediaType:'none',linkURL:'',srcURL:'',selectionText:'teh',x:10,y:10});
await new Promise(resolve=>setImmediate(resolve));
assert(captured,'the native fallback menu was built');
const labels=captured.map(item=>item.type==='separator'?'—':item.label);
assert.deepEqual(labels,['the','ten','ctxAddToDictionary','—','ctxUndo','ctxRedo','—','ctxCut','ctxCopy','ctxPaste',
  'ctxSelectAll','—','back','forward','reload','—','kxSavePage','kxPrint','ctxTranslatePage','ctxCopyPageAddress','—',
  'siteAppsInstallCurrent','—','ctxViewSource','ctxInspect'],'editable menu order is unchanged');
const redo=captured.find(item=>item.label==='ctxRedo');
assert.equal(redo.enabled,false,'a disabled edit flag stays disabled');
// Cancel: the menu closes with no pick (id null), then a stale answer arrives. Neither runs an action.
let ran=0;
p.themedMenu={seq:5,actions:[{label:'x',click:()=>{ran++}}],returnFocus:null,activeId:1};
assert.equal(menus.pickThemedMenu(p,5,null),false,'closing with no pick runs nothing');
assert.equal(p.themedMenu,null,'the cancelled menu is cleared');
p.themedMenu={seq:6,actions:[{label:'x',click:()=>{ran++}}],returnFocus:null,activeId:1};
assert.equal(menus.pickThemedMenu(p,5,'0'),false,'a stale sequence runs nothing');
assert.equal(ran,0,'no menu action ran on cancel');
console.log('PASS context menus extract: editable order pinned ('+labels.length+' rows), cancel and stale picks run nothing.');
})().catch(error=>{console.error(error);process.exit(1)});
