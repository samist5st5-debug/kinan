'use strict';
const {appSource}=require('./ui-source.js');
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const base=path.join(__dirname,'..');
const read=f=>fs.readFileSync(path.join(base,f),'utf8');
const main=read('electron/main.js')+require('./ipc-modules-source.js'),pre=read('electron/preload.js'),ui=appSource();
const css=read('ui/tab-management.css'),demo=read('web-preview/preview-bridge.js');
const locales=require(path.join(base,'ui/i18n.js'));
for(const name of ['tabGroupCollapse','tabGroupExpand','tabGroupEdit','tabGroupName',
  'tabGroupColor','tabNothingToRestore','tabRestoreClosed','tabReopened']){
  assert(locales.translations.ar[name]&&locales.translations.en[name],'Untranslated '+name);
}
const palette=ui.match(/const GROUP_COLOR_IDS=\[([^\]]+)\]/);
assert(palette&&ui.includes("t('tabColor_'+id)"),'Group swatches must use a translated palette');
const paletteIds=[...palette[1].matchAll(/'([a-z]+)'/g)].map(match=>match[1]);
assert.equal(new Set(paletteIds).size,9,'Group palette must supply nine distinct IDs');
for(const id of paletteIds)for(const lang of ['ar','en'])assert(locales.translations[lang]['tabColor_'+id],lang+' missing palette translation for '+id);
assert(ui.includes("row('restoreTab','tabRestoreClosed',shortcutText('restoreTab'))")&&
 ui.includes("if(await api.restoreTab())notice('tabReopened');else notice('tabNothingToRestore');"),'Restore uses live menu and outcome labels');
assert(main.includes('closedTabs:[]'),'In-memory closed tab list required');
assert(main.includes('p.closedTabs.unshift('),'Closed tab needs its original URL, position and group');
assert(main.includes('p.closedTabs=p.closedTabs.slice(0,20)'),'Restore history must be bounded');
assert(main.includes('function restoreClosedTab(p)'),'Restore handler must exist');
assert(main.includes('closeTab(p,id,false)'),'Move-window action must not mark a tab as closed');
assert(main.includes('handle(\'restore-tab\''),'Restore should be a restricted IPC command');
assert(main.includes('handle(\'update-group\''),'Group edit/toggle must use controlled IPC');
assert(main.includes('group.collapsed=!!changes.collapsed'),'Group collapse state must be explicit');
assert(!main.includes('else newTab(p,HOME);'),'Collapsing a group must not create a new Home tab');
assert(main.includes('createWindow(p.private,plans[0].url,null,plans[0].account)'),'Moving tab to new window should preserve privacy mode');
assert(main.includes("if(id==='restoreTab')return restoreClosedTab(p)"),
 'Ctrl+Shift+T must work with real website focus');
for(const key of ["'update-group'","'restore-tab'"])assert(pre.includes(key),'Preload missing '+key);
assert(ui.includes('class="tab-group-heading'),'Group header must be present in tab strip');
assert(ui.includes("if(group?.collapsed&&!active)return groupHeader"),
 'Collapsed group must hide inactive member tabs while preserving the active chip (the natural behaviour, confirmed by sami 2026-11-24)');
assert(ui.includes('data-group-toggle='),'Group header must expose keyboard-friendly toggle');
assert(ui.includes('data-group-edit='),'Group must be renameable');
assert(ui.includes('id="groupPopName"')&&ui.includes("pop.id='groupPopover'"),'Bilingual group menu (name, nine colours, actions) must exist');
assert(ui.includes('SHORTCUTS.match(browser.shortcuts,e)'),'Restore shortcut must be wired in renderer');
assert(ui.includes('saveGroupName')&&ui.includes('api.updateGroup(id,{color:swatch.dataset.gpColor})'),'Group name and colour must be applied from the menu');
for(const action of ['new-tab','window','delete'])assert(main.includes("action==='"+action+"'"),'Group action '+action);
assert(css.includes('.tabstrip .tab-group-heading'),'Group chip visual styles required');
assert(css.includes('.tabstrip .tab-group-toggle:focus-visible'),'Keyboard focus must be visible');
assert(demo.includes('updateGroup:async(')&&demo.includes('restoreTab:async()'),
  'Hosted UI preview must simulate native group/restore features');
for(const file of ['electron/main.js','electron/preload.js','ui/app.js','web-preview/preview-bridge.js'])
  new Function(read(file));
// «New group» (owner, 2026-12-08): the menus make a new group in one group-tabs call that names it, and an existing
// unnamed group is never listed under the default «New group» label (that row read like the action). Live: check:tab-new-group.
assert(main.includes("handle('group-tabs'")&&pre.includes("'group-tabs'"),'group-tabs must be a registered channel');
assert(ui.includes("api.groupTabs(ids,'new')")&&ui.includes("api.groupTabs([id],'new')"),'«New group» must create the group in one call');
assert(!/group\.name\|\|t\('tabDefaultGroup'\)\)\+'<\/span>/.test(ui)&&(ui.match(/groupMenuName\(group\)/g)||[]).length>=2,'group submenu rows must use groupMenuName');
for(const l of ['ar','en'])assert(locales.translations[l].tabGroupUnnamed&&locales.translations[l].tabGroupUnnamed!==locales.translations[l].tabDefaultGroup,l+' tabGroupUnnamed must differ from tabDefaultGroup');
console.log('OK tab group names/colors/collapse and Ctrl+Shift+T restoration contracts.');
