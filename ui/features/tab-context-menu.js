'use strict';
// Tab group menu and the tab, tab-strip and several-tabs context menus (moved verbatim from ui/app-managers.js; same global scope, loads right after it).
// Tab group menu (Chrome's): a popover under the group's chip with its name, the nine colours and the group actions.
// It opens when a group is made and from the chip's menu button or right-click, never when a tab joins a group.
const GROUP_COLOR_IDS=['grey','blue','red','yellow','green','pink','purple','cyan','orange'];
let groupPopId='',groupNameTimer=0;
function closeGroupPopover(){
  const pop=$('groupPopover');if(!pop||pop.hidden)return;
  clearTimeout(groupNameTimer);saveGroupName();
  pop.hidden=true;groupPopId='';overlay();
}
function saveGroupName(){
  const input=$('groupPopName');if(!groupPopId||!input)return;
  const group=browser.groups?.find(g=>g.id===groupPopId);if(!group||(group.name||'')===input.value.trim())return;
  api.updateGroup(groupPopId,{name:input.value.trim()}).catch(()=>notice('tabActionError'));
}
// An existing group's row in the «Tab groups» submenu. An unnamed group is named by its colour and tab count, never by
// the default «New group» label: that row sat under the «New group» action with the same words, so picking it added the
// tabs to the existing group instead of making a new one (owner, 2026-12-08).
function groupMenuName(group){
  if(group.name)return group.name;
  const count=(browser.tabs||[]).filter(tab=>tab.groupId===group.id).length;
  return t('tabGroupUnnamed').replace('{c}',t('tabColor_'+(GROUP_COLOR_IDS.includes(group.color)?group.color:'grey'))).replace('{n}',count);
}
function groupEditor(groupId){
  const group=browser.groups?.find(g=>g.id===groupId);
  if(!group)return;
  hideMenu(true);closeTabContext(true);
  let pop=$('groupPopover');
  if(!pop){
    pop=document.createElement('div');pop.id='groupPopover';pop.className='tab-context-menu group-popover';pop.hidden=true;document.body.append(pop);
    pop.addEventListener('input',e=>{if(e.target.id==='groupPopName'){clearTimeout(groupNameTimer);groupNameTimer=setTimeout(saveGroupName,300)}});
    pop.addEventListener('keydown',e=>{if(e.target.id==='groupPopName'&&e.key==='Enter'){e.preventDefault();closeGroupPopover()}});
    pop.addEventListener('click',async e=>{
      const swatch=e.target.closest('[data-gp-color]');
      if(swatch){const id=groupPopId;pop.querySelectorAll('[data-gp-color]').forEach(b=>b.setAttribute('aria-checked',String(b===swatch)));api.updateGroup(id,{color:swatch.dataset.gpColor}).then(()=>refresh()).catch(()=>notice('tabActionError'));return}
      const row=e.target.closest('[data-gp]');if(!row)return;
      const id=groupPopId,action=row.dataset.gp;
      closeGroupPopover();
      if(action==='save'){void saveGroupSession(id);return}
      if(action==='delete'&&!await kinanConfirm(t('groupDeleteConfirm'),{confirmLabel:'groupDelete'}))return;
      requireCommandResult(api.groupAction(id,action)).then(()=>refresh()).catch(()=>notice('tabActionError'));
    });
    document.addEventListener('pointerdown',e=>{if(!pop.hidden&&!pop.contains(e.target)&&!e.target.closest('[data-group-edit]'))closeGroupPopover()},true);
    document.addEventListener('keydown',e=>{if(!pop.hidden&&e.key==='Escape'){e.preventDefault();closeGroupPopover()}},true);
  }
  closeGroupPopover();
  groupPopId=groupId;
  const row=(action,key,icon)=>'<button type="button" role="menuitem" data-gp="'+action+'" title="'+esc(t('gpHint_'+action))+'"><span>'+KinanIcons.svg(icon)+' '+esc(t(key))+'</span></button>';
  pop.innerHTML='<input id="groupPopName" class="gp-name" maxlength="32" autocomplete="off" placeholder="'+esc(t('tabDefaultGroup'))+'" title="'+esc(t('tabGroupName'))+'" aria-label="'+esc(t('tabGroupName'))+'" value="'+esc(group.name||'')+'">'+
    '<div class="gp-colors" role="radiogroup" aria-label="'+esc(t('tabGroupColor'))+'">'+GROUP_COLOR_IDS.map(id=>'<button type="button" role="radio" class="gp-color tab-group-'+id+'" data-gp-color="'+id+'" aria-checked="'+(group.color===id)+'" aria-label="'+esc(t('tabColor_'+id))+'" title="'+esc(t('tabColor_'+id))+'"></button>').join('')+'</div>'+
    '<div class="tab-menu-divider" role="separator"></div>'+
    row('new-tab','groupNewTab','plus')+(browser.private?'':row('save','groupSave','save'))+row('window','groupToWindow','new-window')+row('close','tabCloseGroup','close')+
    '<div class="tab-menu-divider" role="separator"></div>'+row('ungroup','tabUngroupAll','link-off')+row('delete','groupDelete','trash');
  pop.hidden=false;
  const chip=document.querySelector('.tab-group-heading[data-group-id="'+CSS.escape(groupId)+'"]'),r=chip?.getBoundingClientRect(),w=pop.offsetWidth||280,h=pop.offsetHeight||300,rtl=document.documentElement.dir==='rtl';
  const top=r?r.bottom+6:Math.max(80,shellBottom()+6);
  pop.style.top=Math.max(8,Math.min(Math.round(top),window.innerHeight-h-8))+'px';
  pop.style.left=Math.max(8,Math.min(Math.round(r?(rtl?r.right-w:r.left):40),window.innerWidth-w-8))+'px';
  overlay(true);
  $('groupPopName').focus();$('groupPopName').select();
}
function showTabContext(tabId,clientX,clientY){
  const tab=browser.tabs.find(t=>t.id===tabId);
  if(!tab)return;
  if(selectedTabs.size>1&&selectedTabs.has(tabId))return showMultiTabContext(tabId,clientX,clientY);
  if(selectedTabs.size)clearTabSelection();
  hideMenu(true);closeTabContext(true);
  tabContextId=tabId;
  const canAddAccount=!browser.private&&!tab.pinned&&validURL(tab.url)&&(tab.siteGroup?browser.tabs.filter(x=>x.siteGroup===tab.siteGroup).length:1)<window.KINAN_TAB_SITES.MAX;
  const hints={'new-after':'newAfter',split:'splitView',reload:'reload',duplicate:'duplicate',pin:'pin',mute:'mute','new-group':'group',restore:'restoreTab',close:'closeTab'};
  const row=(action,key,hint='')=>'<button type="button" role="menuitem" data-tab-action="'+action+'">'+
      '<span>'+esc(t(key))+'</span>'+(shortcutText(hints[action])?'<kbd dir="ltr">'+esc(shortcutText(hints[action]))+'</kbd>':'')+'</button>';
  const sep=()=>'<div class="tab-menu-divider" role="separator"></div>';
  let html='';
  // A split is one merged tab: its menu arranges the pair (Chrome's «Arrange split view») and acts on both tabs.
  const pair=browser.split?.ids.includes(tab.id)?browser.split:null,splitRow=pair?'':validURL(tab.url)?row('split','kxSplitTab'):'';
  // Rows with options of their own open them in a submenu beside the menu on hover (ui/menu-submenu.js).
  const sub=(key,items)=>window.KINAN_SUBMENU.row(esc(t(key)),items);
  // «Add an account for this site» lists the free accounts in its submenu beside this menu (sami, 2026-11-25): the native
  // menu it opened before appeared far from the tab. No account yet: the submenu says where to add one.
  const accounts=browser.accounts||[],free=canAddAccount?window.KINAN_TAB_SITES.available(browser.tabs,tab,accounts.map(a=>a.id)):[];
  const accRow=key=>'<button type="button" role="menuitem" data-tab-action="add-account|'+esc(key)+'"><span dir="auto">'+esc(key==='main'?t('accountsMain'):accounts.find(a=>a.id===key)?.name||'')+'</span></button>';
  const addAccountRow=canAddAccount?sub('siteAccountAdd',free.length?free.map(accRow).join(''):'<button type="button" role="menuitem" disabled><span>'+esc(t(accounts.length?'accountMenuAllUsed':'accountMenuNone'))+'</span></button>'):'';
  html+=row('new-after','tabNewBeside','Ctrl+T')+splitRow+row('reload','tabReload','Ctrl+R')+
    row('duplicate','tabDuplicate')+addAccountRow+sep();
  if(pair)html+=row('split-separate','kxSplitSeparate')+sub('kxSplitArrange',row('split-close-right','kxSplitCloseRight')+
    row('split-close-left','kxSplitCloseLeft')+row('split-swap','kxSplitSwap'))+row('split-group','kxSplitGroupBoth')+row('split-window','kxSplitWindowBoth')+sep();
  html+=row('pin',tab.pinned?'tabUnpin':'tabPin')+
    (tab.url==='kinan://home'?'':row('mute',tab.muted?'tabUnmute':'tabMute'));
  if(!pair){
    let groups=row('new-group','tabGroupNew');
    if(tab.groupId){
      const g=browser.groups?.find(g=>g.id===tab.groupId);
      groups+=row('ungroup','tabGroupRemove')+row('edit-group','tabGroupEdit')+(browser.private?'':row('save-group-session','sessionsSaveGroup'));
      if(g)groups+=row('toggle-group',g.collapsed?'tabGroupExpand':'tabGroupCollapse');
    }
    for(const group of (browser.groups||[])){
      if(group.id===tab.groupId)continue;
      groups+='<button type="button" role="menuitem" data-tab-action="group|'+esc(group.id)+("\"><span>"+KinanIcons.svg("radio-on")+" ")+esc(groupMenuName(group))+'</span></button>';
    }
    html+=sub('tabGroups',groups);
  }
  html+=(!browser.private&&window.KINAN_COMMANDS.hostOf(tab.url)?row('command-alias','commandAliasMenu'):'')+sep()+(pair?'':row('separate','tabMoveWindow'))+
    row('restore','tabRestoreClosed','Ctrl+Shift+T')+sep()+
    row('close','closeTab','Ctrl+W')+(tab.siteGroup&&browser.tabs.filter(x=>x.siteGroup===tab.siteGroup).length>1?row('close-all-accounts','accountCloseAll'):'')+sub('tabCloseMore',row('close-others','tabCloseOthers')+row('close-before','tabCloseBefore')+row('close-after','tabCloseAfter')+row('close-duplicates','tabCloseDuplicates'));
  const el=$('tabContext');window.KINAN_SUBMENU.attach(el);el.innerHTML=html;el.hidden=false;
  placeAtPointer(el,clientX,clientY);
  overlay(true);
}
// The empty tab strip's menu: the tab menu's own element, so it looks like it in every theme.
function showTabStripContext(clientX,clientY){
  hideMenu(true);closeTabContext(true);
  const vertical=document.body.classList.contains('kx-vertical-tabs');
  const row=(command,key,hint='')=>'<button type="button" role="menuitem" data-strip-command="'+command+'"><span>'+esc(t(key))+'</span>'+(hint?'<kbd dir="ltr">'+esc(hint)+'</kbd>':'')+'</button>';
  const el=$('tabContext');
  el.innerHTML=row('newTab','newTab',shortcutText('newTab'))+row('restoreTab','tabRestoreClosed',shortcutText('restoreTab'))+'<div class="tab-menu-divider" role="separator"></div>'+
    row('verticalTabs',vertical?'tabStripHorizontal':'tabStripVertical')+row('tabSettings','tabStripSettings');
  el.hidden=false;
  placeAtPointer(el,clientX,clientY);
  overlay(true);el.querySelector('button')?.focus({preventScroll:true,focusVisible:false});
}
async function tabContextAction(action){
  const id=tabContextId;
  const tab=browser.tabs.find(t=>t.id===id);
  closeTabContext();
  if(!tab)return;
  if(action.startsWith('multi-')){await multiTabAction(action);return}
  try{
    if(action==='new-after')await runCommand('newAfter',id);
    else if(action==='split')await toggleSplitView(id);
    else if(action==='split-separate'){await requireCommandResult(api.splitView('close'));notice('noticeSplitClosed')}
    else if(action==='split-close-right'||action==='split-close-left'){const sides=splitSides();if(sides){await requireCommandResult(api.splitView(sides[action==='split-close-right'?'rightAction':'leftAction']));notice('noticeSplitPaneClosed')}}
    else if(action==='split-swap'){await requireCommandResult(api.splitView('swap'));notice('noticeSplitSwapped')}
    else if(action==='split-group'){await requireCommandResult(api.splitView('group'));notice('noticeSplitGrouped')}
    else if(action==='split-window'){await requireCommandResult(api.splitView('window'));notice('noticeSplitMoved')}
    else if(action==='reload')await requireCommandResult(api.reloadTab(id));
    else if(action==='duplicate'){await requireCommandResult(api.duplicateTab(id));notice('noticeTabDuplicated')}
    else if(action.startsWith('add-account|')){if(!await api.accountAddToTab(id,action.slice(12)))notice('kxOperationFailed')}
    else if(action==='pin'){await requireCommandResult(api.pinTab(id,!tab.pinned));notice(tab.pinned?'noticeTabUnpinned':'noticeTabPinned')}
    else if(action==='mute'){await requireCommandResult(api.muteTab(id,!tab.muted));notice(tab.muted?'noticeTabUnmuted':'noticeTabMuted')}
    else if(action==='new-group'){const made=await api.groupTabs([id],'new');if(!made?.ok)throw Error('group');await refresh();requestAnimationFrame(()=>groupEditor(made.groupId))}
    else if(action==='ungroup'){await requireCommandResult(api.groupTab(id,null));notice('noticeTabUngrouped')}
    else if(action==='save-group-session'&&tab.groupId)await saveGroupSession(tab.groupId);
    else if(action==='edit-group')groupEditor(tab.groupId);
    else if(action==='toggle-group'){
      const g=browser.groups?.find(group=>group.id===tab.groupId);
      if(g){await requireCommandResult(api.updateGroup(g.id,{collapsed:!g.collapsed}));notice(g.collapsed?'noticeGroupExpanded':'noticeGroupCollapsed')}
    }
    else if(action==='restore'){
      if(await api.restoreTab())notice('tabReopened');else notice('tabNothingToRestore');
    }
    else if(action.startsWith('group|')){await requireCommandResult(api.groupTab(id,action.slice(6)));notice('noticeTabGrouped')}
    else if(action==='separate'){await requireCommandResult(api.moveTabWindow(id));notice('noticeTabMoved')}
    else if(action==='command-alias')await commandAliasDialog(tab); // app-commands.js
    else if(action==='close')await requireCommandResult(api.closeTab(id));
    else if(action==='close-all-accounts')await requireCommandResult(api.closeSiteGroup(id));
    else if(action==='close-others'||action==='close-after'||action==='close-before'||action==='close-duplicates'){await requireCommandResult(api.closeTabs(id,action.slice(6)));notice('noticeTabsClosed')}
  }catch(error){console.error(error);notice('tabActionError')}
}
// The menu of several picked tabs: group them (a new group or an existing one), take them out of a group, move them to a
// window of their own, or close them. It acts on the picked tabs in strip order.
function showMultiTabContext(tabId,clientX,clientY){
  hideMenu(true);closeTabContext(true);
  tabContextId=tabId;
  const row=(action,key)=>'<button type="button" role="menuitem" data-tab-action="'+action+'"><span>'+esc(t(key))+'</span></button>';
  const sep='<div class="tab-menu-divider" role="separator"></div>';
  let groups=row('multi-new-group','tabGroupNew');
  for(const group of (browser.groups||[]))groups+='<button type="button" role="menuitem" data-tab-action="multi-group|'+esc(group.id)+'"><span>'+KinanIcons.svg('radio-on')+' '+esc(groupMenuName(group))+'</span></button>';
  const picked=browser.tabs.filter(x=>selectedTabs.has(x.id));
  const html='<div class="tab-menu-count">'+esc(t('tabsSelected').replace('{n}',selectedTabs.size))+'</div>'+sep+
    window.KINAN_SUBMENU.row(esc(t('tabGroups')),groups)+row('multi-ungroup','tabsUngroupSelected')+sep+row('multi-pin',picked.every(x=>x.pinned)?'tabsUnpinSelected':'tabsPinSelected')+row('multi-mute',picked.every(x=>x.muted)?'tabsUnmuteSelected':'tabsMuteSelected')+row('multi-duplicate','tabsDuplicateSelected')+row('multi-reload','tabsReloadSelected')+sep+row('multi-window','tabsMoveSelected')+sep+row('multi-close','tabsCloseSelected');
  const el=$('tabContext');window.KINAN_SUBMENU.attach(el);el.innerHTML=html;el.hidden=false;
  placeAtPointer(el,clientX,clientY);
  overlay(true);
}
async function multiTabAction(action){
  const order=stripTabIds(),ids=order.filter(id=>selectedTabs.has(id));
  if(ids.length<2)return;
  try{
    if(action==='multi-close')await closeSelectedTabs(ids);
    else if(action==='multi-pin'){const on=!ids.every(id=>browser.tabs.find(x=>x.id===id)?.pinned);for(const id of ids)await requireCommandResult(api.pinTab(id,on));notice(on?'noticeTabPinned':'noticeTabUnpinned')}
    else if(action==='multi-mute'){const on=!ids.every(id=>browser.tabs.find(x=>x.id===id)?.muted);for(const id of ids)await requireCommandResult(api.muteTab(id,on));notice(on?'noticeTabMuted':'noticeTabUnmuted')}
    else if(action==='multi-reload'){for(const id of ids)await requireCommandResult(api.reloadTab(id))}
    else if(action==='multi-duplicate'){for(const id of [...ids].reverse())await requireCommandResult(api.duplicateTab(id));notice('noticeTabDuplicated')}
    else if(action==='multi-window')await requireCommandResult(api.moveTabWindow(ids));
    else if(action==='multi-ungroup'){await api.groupTabs(ids,null)}
    // «New group» always makes a new group of exactly the picked tabs, in one call that names it (owner, 2026-12-08).
    else if(action==='multi-new-group'){
      const made=await api.groupTabs(ids,'new');if(!made?.ok)throw Error('group');
      clearTabSelection();await refresh();requestAnimationFrame(()=>groupEditor(made.groupId));return;
    }
    else if(action.startsWith('multi-group|')){const made=await api.groupTabs(ids,action.slice(12));if(!made?.ok)throw Error('group')}
    clearTabSelection();
  }catch{notice('tabActionError')}
}
