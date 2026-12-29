// Command bar ("say it and KINAN does it"): one sentence in Arabic or English, a preview of what will happen, then
// Enter. Understanding lives in command-parser.js (pure, tested by scripts/command-parser-qa.js); this file only
// shows the preview and runs the plan through channels the shell already has, plus command-bar-ipc.js for windows
// and the site names the person gives. Loaded after app-boot.js and nothing earlier calls it while loading.
const COMMAND_PARSER=window.KINAN_COMMANDS;
const COMMAND_UNDO_MS=60000;
let commandBarState=null,commandUndo=null;

function commandText(key,values={}){
  let text=t(key);
  for(const [name,value] of Object.entries(values))text=text.split('{'+name+'}').join(String(value));
  return text;
}
function commandShortcutList(){
  const other=locale==='ar'?'en':'ar';
  return SHORTCUTS.commands.filter(c=>c.id!=='commandBar'&&!/^tab[1-9]$/.test(c.id)).map(c=>({id:c.id,label:t(c.label),labelOther:I18N.translations[other][c.label]||''}));
}
// What the shell itself names, from each one's own source, so a command, settings page, toolbar button or color
// added later is reachable from the bar without touching it (scripts/command-actions-qa.js checks the same sources).
function commandCatalog(){
  const both=key=>[I18N.translations.ar[key],I18N.translations.en[key]].filter(Boolean);
  const nodes=toolbarNodes();
  return{
    commands:SHORTCUTS.commands.filter(c=>!/^tab[1-9]$/.test(c.id)).map(c=>({id:c.id,names:both(c.label)})),
    sections:kex.sections().map(x=>({id:x.id,names:both(x.label)})),
    toolbar:Object.entries(nodes).filter(([,el])=>el).map(([id,el])=>({id,names:el.dataset.i18nTitle?both(el.dataset.i18nTitle):[el.getAttribute('aria-label')||id]})),
    // «background»: the gradient wallpaper's own colours, only while one is chosen.
    colors:[...window.KINAN_THEME.colors,...(kex.wallColors()?['background']:[])].map(id=>({id,names:[...both('kxLookAccent_'+id),...both('kxLookAccentAlias_'+id).flatMap(x=>x.split(/[,،]/)).map(x=>x.trim()).filter(Boolean)]}))
  };
}
function commandContext(){
  return{now:Date.now(),catalog:commandBarState?.catalog||commandCatalog(),tabs:browser.tabs.map(tab=>({id:tab.id,title:displayTab(tab),url:tab.url,muted:!!tab.muted,pinned:!!tab.pinned})),activeId:browser.activeId,
    windows:commandBarState?.windows||[],aliases:commandBarState?.aliases||{},private:!!browser.private,
    undo:!!commandUndo&&Date.now()-commandUndo.at<COMMAND_UNDO_MS};
}
async function openCommandBar(){
  // Settings › Appearance can switch the command bar off; its shortcut and menu entry then say so instead.
  if(pref?.commandBarEnabled===false){notice('commandBarOff');return}
  commandBarState={windows:[],aliases:{},catalog:commandCatalog(),rows:[],selected:-1};
  showDialog('<div class="command-bar"><label class="command-input">'+KinanIcons.svg('search')+
    '<input id="commandInput" type="text" autocomplete="off" spellcheck="false" role="combobox" aria-expanded="true" aria-controls="commandResults" aria-label="'+esc(t('commandBarTitle'))+'" placeholder="'+esc(t('commandBarHint'))+'"></label>'+
    '<div id="commandResults" class="command-results" role="listbox"></div>'+
    '<p class="command-foot">'+esc(t('commandBarFoot'))+'</p></div>','command-bar');
  const input=$('commandInput');
  input?.focus();
  drawCommandRows('');
  // Windows and names arrive after the first paint; the preview is redrawn with them.
  const later=fn=>Promise.resolve().then(fn);
  const [windows,aliases]=await Promise.all([later(()=>api.commandWindows()).catch(()=>[]),later(()=>api.commandAliases()).catch(()=>({}))]);
  if(activeModal!=='command-bar'||!commandBarState||$('commandInput')!==input)return;
  commandBarState.windows=Array.isArray(windows)?windows:[];commandBarState.aliases=aliases&&typeof aliases==='object'?aliases:{};
  // A late preview must not replace an explicit keyboard choice.
  if(commandBarState.selected<0&&input?.value.trim())drawCommandRows(input.value);
}
function commandSummary(plan){
  const n=plan.tabIds?.length||plan.count||0;
  const names=(plan.tabIds||[]).slice(0,3).map(id=>displayTab(browser.tabs.find(tab=>tab.id===id)||{})).filter(Boolean).join(locale==='ar'?'، ':', ');
  const map={
    'close-tabs':['commandCloseTabs',{n}],activate:['commandActivate',{x:plan.title||''}],'open-url':[plan.query?'commandSearchSite':'commandOpenUrl',{x:plan.query||plan.label||plan.url,s:plan.site||''}],
    search:[plan.site?'commandSearchSite':'commandSearch',{x:plan.display||plan.query,s:plan.site||''}],
    mute:[plan.muted?'commandMute':'commandUnmute',{n}],pin:[plan.pinned?'commandPin':'commandUnpin',{n}],reload:['commandReload',{n}],duplicate:['commandDuplicate',{n}],
    group:['commandGroup',{n,x:plan.name||t('tabDefaultGroup')}],'move-window':[plan.window==='new'?'commandMoveNew':'commandMoveWindow',{n,w:plan.window}],
    gather:['commandGather',{n,w:plan.window}],'close-window':['commandCloseWindow',{w:plan.window}],restore:['commandRestore',{n}],
    'new-tab':['newTab',{}],'new-window':['kxNewWindow',{}],'private-window':['privateWindow',{}],
    'alias-set':['commandAliasSet',{x:plan.name,s:plan.host}],'alias-remove':['commandAliasRemove',{x:plan.name}],
    undo:['commandUndoRow',{n:commandUndo?.count||0}],choose:['commandChoose',{n}],
    feature:[plan.on===true?'commandFeatureOn':plan.on===false?(plan.site?'commandFeatureOffSite':'commandFeatureOff'):'commandFeatureToggle',{x:commandFeatureName(plan.id)}],
    'account-detach':['commandDetachAccount',{}],screenshot:['commandScreenshot_'+plan.mode,{}],theme:['commandTheme',{x:t({midnight:'kxThemeDark',soft:'kxThemeLight',system:'kxThemeSystem'}[plan.theme]||'kxThemeTitle')}],
    color:['commandColor',{x:commandSafeText('kxLookAccent_'+plan.color)}],language:['commandLanguage',{x:t(plan.code==='en'?'english':'arabic')}],
    settings:['commandSettings',{x:commandSectionName(plan.section)}],toolbar:[plan.show?'commandToolbarShow':'commandToolbarHide',{x:commandToolbarName(plan.id)}],
    'clear-data':['commandClearData',{}],
    command:['commandRun',{x:commandLabel(plan.id)}]
  };
  const [key,values]=map[plan.action]||['commandBarTitle',{}];
  return{text:commandText(key,values),detail:names&&plan.action!=='activate'?names:''};
}
function commandLabel(id){const c=SHORTCUTS.commands.find(x=>x.id===id);return c?t(c.label):id}
function commandSectionName(id){const x=kex.sections().find(s=>s.id===id);return x?t(x.label):id}
function commandToolbarName(id){const el=toolbarNodes()[id];return el?.dataset.i18nTitle?t(el.dataset.i18nTitle):(el?.getAttribute('aria-label')||id)}
// The summary table below is built for every plan, so names are looked up without throwing on a missing key.
const commandSafeText=key=>I18N.translations[locale][key]||'';
function commandFeatureName(id){return commandSafeText('commandFeature_'+id)}
function commandRow(row,index){
  return '<button type="button" role="option" class="command-row'+(row.kind==='hint'?' is-hint':'')+'" id="commandRow'+index+'" data-command-row="'+index+'" aria-selected="'+(index===commandBarState.selected)+'">'+
    '<strong>'+esc(row.text)+'</strong>'+(row.detail?'<small>'+esc(row.detail)+'</small>':'')+(row.kbd?'<kbd dir="ltr">'+esc(row.kbd)+'</kbd>':'')+'</button>';
}
const COMMAND_EXAMPLES=['commandExample1','commandExample6','commandExample2','commandExample8','commandExample3'];
function drawCommandRows(text){
  if(!commandBarState)return;
  const ctx=commandContext(),rows=[];
  if(!text.trim()){
    if(ctx.undo)rows.push({kind:'plan',plan:{action:'undo'},...commandSummary({action:'undo'}),kbd:'Enter'});
    for(const key of COMMAND_EXAMPLES)rows.push({kind:'fill',fill:t(key),text:t(key),detail:t('commandExampleHint')});
  }else{
    const result=COMMAND_PARSER.parse(text,ctx);
    if(result.ok&&result.plan.action==='choose'){
      rows.push({kind:'hint',text:commandSummary(result.plan).text});
      for(const id of result.plan.tabIds){const tab=browser.tabs.find(x=>x.id===id);if(tab)rows.push({kind:'plan',plan:{action:'activate',tabId:id},text:displayTab(tab),detail:tab.url})}
    }else if(result.ok)rows.push({kind:'plan',plan:result.plan,...commandSummary(result.plan),kbd:'Enter'});
    else rows.push({kind:'hint',text:commandText('commandFail_'+result.reason,{x:result.phrase||result.name||'',w:result.index||''})});
    if((!result.ok||result.plan.action==='search')&&pref?.commandSuggestions!==false)for(const s of COMMAND_PARSER.suggest(text,commandShortcutList()))
      rows.push({kind:'plan',plan:{action:'command',id:s.id},text:s.label,detail:t('commandSuggestion'),kbd:shortcutText(s.id)||''});
  }
  commandBarState.rows=rows;
  commandBarState.selected=-1;
  const list=$('commandResults');
  if(list)list.innerHTML=rows.map(commandRow).join('');
  $('commandInput')?.removeAttribute('aria-activedescendant');
}
function moveCommandSelection(step){
  const rows=commandBarState?.rows||[];
  if(!rows.length)return;
  let i=commandBarState.selected;
  if(i<0&&step<0)i=0;
  for(let k=0;k<rows.length;k++){i=(i+step+rows.length)%rows.length;if(rows[i].kind!=='hint')break}
  if(rows[i].kind==='hint')return;
  commandBarState.selected=i;
  for(const el of document.querySelectorAll('[data-command-row]'))el.setAttribute('aria-selected',String(Number(el.dataset.commandRow)===i));
  $('commandRow'+i)?.scrollIntoView({block:'nearest'});
  $('commandInput')?.setAttribute('aria-activedescendant','commandRow'+i);
}
async function chooseCommandRow(index){
  const row=commandBarState?.rows?.[index];
  if(!row||row.kind==='hint')return;
  if(row.kind==='fill'){const input=$('commandInput');input.value=row.fill;input.focus();drawCommandRows(row.fill);return}
  closeDialog();commandBarState=null;
  try{await runCommandPlan(row.plan)}catch(error){console.error(error);notice('kxOperationFailed')}
}
async function requireCommandResult(pending){
  const result=await pending;
  if(result===false||result?.ok===false)throw Error('command-failed');
  return result;
}
async function runCommandPlan(plan){
  const ids=plan.tabIds||[];
  const each=async fn=>{if(!ids.length)throw Error('no-tabs');for(const id of ids)await requireCommandResult(fn(id))};
  const said=(key,values)=>notice(commandText(key,values)); // notice() shows a ready text as it is
  switch(plan.action){
    case'close-tabs':await each(id=>api.closeTab(id));commandUndo={count:Math.min(ids.length,20),at:Date.now()};said('commandDoneClose',{n:ids.length});break;
    case'undo':{const count=commandUndo?.count||0;commandUndo=null;for(let i=0;i<count;i++)if(!await api.restoreTab())break;break}
    case'activate':await requireCommandResult(api.activate(plan.tabId));break;
    case'open-url':await api.newTab(plan.url);break;
    case'search':await api.newTab(plan.query);break;
    case'mute':await each(id=>api.muteTab(id,plan.muted));notice(plan.muted?'noticeTabMuted':'noticeTabUnmuted');break;
    case'pin':await each(id=>api.pinTab(id,plan.pinned));notice(plan.pinned?'noticeTabPinned':'noticeTabUnpinned');break;
    case'reload':await each(id=>api.reloadTab(id));break;
    case'duplicate':await requireCommandResult(api.duplicateTab(ids[0]));notice('noticeTabDuplicated');break;
    case'group':{
      // Always a new group of exactly these tabs, named by the answer (owner, 2026-12-08).
      const made=await api.groupTabs(ids,'new'),groupId=made?.ok&&made.groupId;
      if(!groupId)throw Error('group');
      if(plan.name)await requireCommandResult(api.updateGroup(groupId,{name:plan.name}));
      notice('noticeTabGrouped');break;
    }
    case'move-window':{const r=await api.commandMoveTabs(ids,plan.window);if(!r?.ok)said('commandFail_'+(r?.error==='sameWindow'?'sameWindow':'noWindow'),{w:plan.window});break}
    case'gather':{const r=await api.commandGather(plan.window);if(!r?.ok)said('commandFail_noWindow',{w:plan.window});break}
    case'close-window':await requireCommandResult(api.commandCloseWindow(plan.window));break;
    case'restore':for(let i=0;i<plan.count;i++)if(!await api.restoreTab()){if(!i)notice('tabNothingToRestore');break}break;
    case'new-tab':await runCommand('newTab');break;
    case'new-window':await runCommand('newWindow');break;
    case'private-window':await runCommand('privateWindow');break;
    case'alias-set':case'alias-remove':{
      const r=await api.commandAliasSet(plan.host,plan.action==='alias-set'?plan.name:null);
      if(r?.ok)said(plan.action==='alias-set'?'commandDoneAlias':'commandDoneAliasRemove',{x:plan.name});
      else said(r?.error==='taken'?'commandAliasTaken':r?.error==='limit'?'commandAliasLimit':'kxOperationFailed',{x:plan.name});
      break;
    }
    case'command':await runCommand(plan.id);break;
    case'feature':await runFeature(plan,said);break;
    // The same channel as the detach button of an account row; only the tab shown now.
    case'account-detach':said(await api.accountDetach(browser.activeId).catch(()=>false)?'commandDoneDetach':'commandNoAccountGroup',{});break;
    case'screenshot':if(plan.mode==='history')await KinanCaptureToast.openHistory();else if(plan.mode==='video')await startPageRecording(0);else await runScreenshot(plan.mode,0);break;
    case'theme':if(plan.darkTone)pref.look.darkTone=plan.darkTone;setTheme(plan.theme);kex.appearance();said('commandDoneTheme',{});break;
    case'color':if(plan.color==='background')kex.useWallColors();else{pref.look.accent=plan.color;save();applyTheme();kex.appearance()}render();break;
    case'language':setLanguage(plan.code);break;
    case'settings':kex.openSettings(plan.section);break;
    case'toolbar':{
      const items=new Set(normalizedToolbarItems(pref.toolbarItems));
      if(plan.show)items.add(plan.id);else items.delete(plan.id);
      pref.toolbarItems=[...items];save();applyToolbarItems();fitToolbar();
      said(plan.show?'commandDoneToolbarShow':'commandDoneToolbarHide',{x:commandToolbarName(plan.id)});break;
    }
    case'clear-data':clearDataDialog(plan.preset);return; // the dialog asks before anything is cleared
  }
  refresh();
}
// Switches named in ui/command-actions.js FEATURES. on: true / false / null (toggle). Each uses the same path as
// its own button, so the bar never changes a setting another way than the page that owns it.
async function runFeature(plan,said){
  const want=current=>plan.on===null?!current:plan.on;
  const name=commandFeatureName(plan.id);
  const done=on=>said(on?'commandDoneOn':'commandDoneOff',{x:name});
  const already=on=>said(on?'commandAlreadyOn':'commandAlreadyOff',{x:name});
  switch(plan.id){
    case'vpn':{
      const state=await refreshWarpToolbar(true).catch(()=>null),connected=state?.status==='connected',next=want(connected);
      if(next===connected&&state?.installed)return already(next);
      await toggleWarpToolbar();break;
    }
    case'adblock':{
      if(plan.site){
        const off=plan.on!==true,ok=await api.adblockSiteOff(off).catch(()=>false);
        said(ok?(off?'blockReportSiteOffNotice':'blockReportSiteOnNotice'):'kxOperationFailed',{});
        if(ok)api.reload().catch(()=>{});
        break;
      }
      const next=want(browser.adBlockEnabled!==false);
      if(next===(browser.adBlockEnabled!==false))return already(next);
      await setAdBlockEnabled(next);break;
    }
    case'videoSkip':{
      const settings=await api.videoSkipSettings().catch(()=>null),current=!!settings?.enabled,next=want(current);
      if(next===current)return already(next);
      const r=await api.videoSkipSet({enabled:next});
      if(!r?.ok)return said('videoSkipError',{});
      void refreshVideoSkipState();done(next);break;
    }
    // The same look key as the Colors page switch; the Customize window, if open, shows the new state.
    case'accentGradient':case'loadingGradient':case'homeGradient':{const current=pref.look?.[plan.id]===true,next=want(current);
      if(next===current)return already(next);
      pref.look[plan.id]=next;save();applyTheme();kex.appearance();if(activeModal==='kinan-customize')kex.openCustomize('colors');done(next);break}
    case'floating':{
      const current=pref.floatingBrowserEnabled===true,next=want(current);
      const ok=await api.floatingToggle(next).catch(()=>false);
      if(ok){pref.floatingBrowserEnabled=next;save();done(next)}else said('kxOperationFailed',{});
      break;
    }
    case'hark':{const open=await api.harkState().catch(()=>false),next=want(!!open);if(next!==!!open)await api.harkToggle();break}
    case'bookmarkBar':{const current=pref.bookmarkBarVisible!==false,next=want(current);pref.bookmarkBarVisible=next;save();done(next);break}
    case'weatherCity':kex.openCustomize('weather');break;
    case'showHints':{const current=pref.showHints!==false,next=want(current);pref.showHints=next;save();kex.appearance();done(next);break}
    case'reducedMotion':case'highContrast':{const next=want(!!pref[plan.id]);pref[plan.id]=next;save();kex.appearance();done(next);break}
    case'setup':window.KINAN_SETUP?.open({replay:true});break;
    // Security switches (0.9.79): the same browser-preference channel as their Settings switches.
    case'httpsFirst':case'downloadScan':case'stripTracking':{const current=browser[plan.id]!==false,next=want(current);if(next===current){already(current);break}
      const ok=await api.browserPreference(plan.id,next).catch(()=>false);if(ok){browser[plan.id]=next;done(next)}else said('kxOperationFailed',{});break}
    case'fastDownloadEnabled':case'linkPrefetchEnabled':{const current=browser[plan.id]!==false,next=want(current);if(next===current){already(current);break}const ok=await api.uiPreferencesSet({[plan.id]:next}).catch(()=>false);if(ok){browser[plan.id]=next;done(next)}else said('kxOperationFailed',{});break}
    case'networkDiagnostics':kex.openSettings('system');break;
    case'autoUpdate':{
      if(browser.private)return said('kxOperationFailed',{});
      const state=await api.updateFeedState().catch(()=>null),current=state?.auto!==false,next=want(current);
      if(next===current)return already(next);
      const ok=await api.uiPreferencesSet({autoUpdate:next}).catch(()=>false);
      if(ok)done(next);else said('kxOperationFailed',{});
      break;
    }
  }
}
// "Name this site" from the tab menu: the same channel the bar uses for "سمّ هذا التبويب ...".
async function commandAliasDialog(tab){
  const host=COMMAND_PARSER.hostOf(tab?.url||'');
  if(!host||browser.private)return;
  const aliases=await api.commandAliases().catch(()=>({}));
  showDialog('<h2>'+esc(t('commandAliasTitle'))+'</h2><form id="commandAliasForm" class="single-site-form" data-host="'+esc(host)+'">'+
    '<p class="command-alias-note">'+esc(commandText('commandAliasNote',{s:host}))+'</p>'+
    '<label>'+esc(t('commandAliasLabel'))+'<input id="commandAliasName" name="name" maxlength="40" autocomplete="off" value="'+esc(aliases?.[host]||'')+'" placeholder="'+esc(t('commandAliasPlaceholder'))+'"></label>'+
    '<div class="modalactions"><button type="submit" class="primary">'+esc(t('save'))+'</button>'+
    (aliases?.[host]?'<button type="button" data-command-alias-remove>'+esc(t('commandAliasRemoveButton'))+'</button>':'')+
    '<button type="button" data-close-dialog>'+esc(t('cancel'))+'</button></div></form>','command-alias');
  $('commandAliasName')?.focus();
}
async function saveCommandAlias(host,name){
  const r=await api.commandAliasSet(host,name).catch(()=>null);
  if(r?.ok){closeDialog();notice(name===null?'commandAliasRemoved':'commandAliasSaved');return}
  notice(r?.error==='taken'?'commandAliasTakenShort':r?.error==='limit'?'commandAliasLimit':'kxOperationFailed');
}
document.addEventListener('input',e=>{if(e.target?.id==='commandInput')drawCommandRows(e.target.value)});
document.addEventListener('keydown',e=>{
  if(e.target?.id!=='commandInput'||e.isComposing)return;
  if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();moveCommandSelection(e.key==='ArrowDown'?1:-1)}
  else if(e.key==='Enter'){
    e.preventDefault();
    const selected=commandBarState?.selected??-1;
    if(selected>=0)void chooseCommandRow(selected);
    // Only the parsed input can run by default, never an example or a suggested alternative.
    else if(e.target.value.trim()&&commandBarState?.rows[0]?.kind==='plan')void chooseCommandRow(0);
  }
});
document.addEventListener('click',e=>{
  const row=e.target.closest?.('[data-command-row]');
  if(row){void chooseCommandRow(Number(row.dataset.commandRow));return}
  const remove=e.target.closest?.('[data-command-alias-remove]');
  if(remove){const form=$('commandAliasForm');if(form)void saveCommandAlias(form.dataset.host,null)}
});
document.addEventListener('submit',e=>{
  if(e.target?.id!=='commandAliasForm')return;
  e.preventDefault();
  const name=COMMAND_PARSER.cleanName(e.target.elements.name.value);
  void saveCommandAlias(e.target.dataset.host,name||null);
});
