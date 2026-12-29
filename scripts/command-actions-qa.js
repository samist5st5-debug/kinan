'use strict';
// Command bar, phase two (ui/command-actions.js read by ui/command-parser.js): switches, themes, colors, language,
// zoom, screenshots, clearing data, settings sections, shortcut commands and toolbar buttons (task phrases make no plan). Then coverage:
// every shortcut command, settings section, toolbar button and accent color in the shell is reachable from the bar,
// so a feature added later fails here until the bar can say it.
const assert=require('assert'),fs=require('fs'),path=require('path');
const C=require('../ui/command-parser.js'),A=require('../ui/command-actions.js');
const I18N=require('../ui/i18n.js'),SHORTCUTS=require('../ui/shortcuts.js');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');

// The catalog the shell builds (app-commands.js commandCatalog) from the same sources.
const tr=(lang,key)=>I18N.translations[lang][key]||'';
// The settings list is grouped: each section's label sits in navItems, keyed by its id.
const kex=read('ui/kinan-experience.js'),navBlock=kex.slice(kex.indexOf(' const navItems={'),kex.indexOf(' };',kex.indexOf(' const navItems={')));
const sections=[...navBlock.matchAll(/([a-z]+):\['([A-Za-z]+)'/g)].map(m=>({id:m[1],names:[tr('ar',m[2]),tr('en',m[2])]}));
const app=read('ui/app.js'),nodes=/const toolbarNodes=\(\)=>\(\{([^}]*)\}\)/.exec(app)[1];
const html=read('ui/index.html');
const toolbar=[...nodes.matchAll(/([A-Za-z]+):\$\('([A-Za-z]+)'\)/g)].map(([,id,el])=>{
 const tag=new RegExp('id="'+el+'"[^>]*').exec(html)?.[0]||'',key=/data-i18n-title="([^"]+)"/.exec(tag)?.[1];
 return{id,names:key?[tr('ar',key),tr('en',key)]:[/aria-label="([^"]+)"/.exec(tag)?.[1]||id]};
});
const THEME=(()=>{global.window=global;require('../ui/theme-preferences.js');return global.KINAN_THEME})();
const colors=THEME.colors.map(id=>({id,names:[tr('ar','kxLookAccent_'+id),tr('en','kxLookAccent_'+id),...[tr('ar','kxLookAccentAlias_'+id),tr('en','kxLookAccentAlias_'+id)].flatMap(x=>String(x||'').split(/[,،]/)).map(x=>x.trim()).filter(Boolean)]}));
const commands=SHORTCUTS.commands.map(c=>({id:c.id,names:[tr('ar',c.label),tr('en',c.label)]}));
const catalog={commands,sections,toolbar,colors};
const now=new Date(2026,10,9,14,20).getTime(); // Monday 9 Nov 2026, 14:20
const tabs=[{id:1,title:'الشحنة',url:'https://track.example.com/a'},{id:2,title:'Home',url:'kinan://home'}];
const tasks=[{id:'t1',title:'الاتصال بالبنك'},{id:'t2',title:'شراء هدية'},{id:'t3',title:'شراء خبز'},{id:'t4',title:'قديمة',done:true}];
const ctx={tabs,activeId:1,catalog,tasks,now,windows:[{index:1,current:true,tabCount:2}]};
const planOf=(text,extra)=>{const r=C.parse(text,{...ctx,...extra});assert.ok(r.ok,text+' → '+JSON.stringify(r));return r.plan};
const pick=(p,...keys)=>Object.fromEntries(keys.map(k=>[k,p[k]]));

// Switches.
assert.deepEqual(pick(planOf('شغّل الشبكة الخاصة'),'action','id','on'),{action:'feature',id:'vpn',on:true});
assert.deepEqual(pick(planOf('افتح في بي ان'),'id','on'),{id:'vpn',on:true});
assert.deepEqual(pick(planOf('افصل الـ VPN'),'id','on'),{id:'vpn',on:false});
assert.deepEqual(pick(planOf('turn off vpn'),'id','on'),{id:'vpn',on:false});
assert.deepEqual(pick(planOf('أوقف المانع لهذا الموقع'),'id','on','site'),{id:'adblock',on:false,site:true});
assert.deepEqual(pick(planOf('عطّل مانع الإعلانات'),'id','on','site'),{id:'adblock',on:false,site:false});
assert.deepEqual(pick(planOf('شغل تخطي المقاطع'),'id','on'),{id:'videoSkip',on:true});
assert.deepEqual(pick(planOf('افتح المتصفح العائم'),'id','on'),{id:'floating',on:true});
assert.deepEqual(pick(planOf('شغل تدرج الأزرار'),'id','on'),{id:'accentGradient',on:true});
assert(!A.FEATURES.some(f=>f.id==='tabGradient'),'the tab gradient has no command: its switch is gone');
{const r=C.parse('اطفي تدرج التبويب',ctx);assert(!r.ok||r.plan.id!=='tabGradient')}
assert.deepEqual(pick(planOf('turn on loading gradient'),'id','on'),{id:'loadingGradient',on:true});
assert.deepEqual(pick(planOf('بدّل هارك'),'id','on'),{id:'hark',on:null});
assert.deepEqual(pick(planOf('اخف شريط المفضلة'),'id','on'),{id:'bookmarkBar',on:false});
assert.deepEqual(pick(planOf('المانع'),'action','section'),{action:'settings',section:'extensions'},'a bare name opens its settings');
assert.deepEqual(pick(planOf('نافذة الإعداد'),'action','id','on'),{action:'feature',id:'setup',on:null},'the setup window is reachable by name');
assert.deepEqual(pick(planOf('شغّل نافذة الإعداد'),'action','id','on'),{action:'feature',id:'setup',on:true},'the setup window can be started explicitly');
// The guided tour was removed for good: its old names no longer resolve to any feature.
for(const phrase of ['الجولة التعريفية','شغّل الجولة','guided tour'])assert.notEqual(planOf(phrase).id,'setup','the removed tour is not a command: '+phrase);
assert.equal(C.parse('اطفي المتصفح العائم لهذا الموقع',ctx).reason,'noSiteScope');
assert.equal(C.parse('اغلق الاعلانات',ctx).ok?C.parse('اغلق الاعلانات',ctx).plan.action:'none'!=='feature',true,'"close the ads" never turns the blocker off');

// Theme, color, language, zoom.
assert.equal(planOf('الوضع الداكن').theme,'midnight');
assert.equal(planOf('حوّل للوضع الفاتح').theme,'soft');
assert.equal(planOf('خلي الثيم حسب الجهاز').theme,'system');
assert.equal(planOf('dark mode').theme,'midnight');
// Blue Hour, Morning Haze and Deep Clay were folded (2026-12-21): their words reach the set that took them in.
assert.deepEqual(pick(planOf('غيّر اللون إلى أزرق'),'action','color'),{action:'color',color:'highNoon'});
assert.equal(planOf('change color to blue').color,'highNoon');
assert.equal(planOf('غير اللون إلى طيني').color,'goldenTan');
assert.equal(planOf('change color to indigo').color,'periwinkle');
assert.equal(planOf('غير اللون إلى بحر الليل').color,'astroDawn');
assert.equal(planOf('change color to teal').color,'highNoon');
assert.equal(planOf('change color to midnight').color,'midnight');
assert.equal(planOf('غير اللغة للإنجليزية').code,'en');
assert.equal(planOf('switch language to arabic').code,'ar');
assert.equal(C.parse('عربي',ctx).ok&&C.parse('عربي',ctx).plan.action==='language',false,'a bare language word is not a switch');
assert.deepEqual(pick(planOf('كبّر الصفحة'),'action','id'),{action:'command',id:'zoomIn'});
assert.equal(planOf('الحجم الطبيعي').id,'zoomReset');

// Screenshots and recording.
assert.equal(planOf('صوّر الصفحة').mode,'visible');
assert.equal(planOf('صور الصفحة كاملة').mode,'full');
assert.equal(planOf('خذ لقطة للصفحة كاملة').mode,'full');
assert.equal(planOf('صور جزء من الصفحة').mode,'region');
assert.equal(planOf('سجل فيديو').mode,'video');
assert.equal(planOf('take a screenshot').mode,'visible');
assert.notEqual(planOf('افتح السجل').action,'screenshot','the history is not a recording');
assert.equal(planOf('افتح السجل').id,'history');

// Clearing data opens the confirmation, never clears by itself.
assert.deepEqual(pick(planOf('امسح السجل'),'action','preset'),{action:'clear-data',preset:'history'});
assert.equal(planOf('امسح الكاش').preset,'cache');

// Settings sections and every named command.
assert.deepEqual(pick(planOf('افتح إعدادات الخصوصية'),'action','section'),{action:'settings',section:'privacy'});
assert.equal(planOf('إعدادات المظهر').section,'appearance');
assert.equal(planOf('settings shortcuts').section,'shortcuts');
assert.deepEqual(pick(planOf('الإعدادات'),'action','id'),{action:'command',id:'settings'});
assert.equal(C.parse('افتح إعدادات القمر',ctx).reason,'noSection');
assert.equal(planOf('افتح التنزيلات').id,'downloads');
assert.equal(planOf('ترجم الصفحة').id,'translate');
assert.equal(planOf('وضع القراءة').id,'reader');
assert.equal(planOf('أضف للمفضلة').id,'bookmark');
assert.equal(planOf('اطبع').id,'print');
assert.equal(planOf('الإضافات').id,'extensions');

// Toolbar buttons.
assert.deepEqual(pick(planOf('اخف زر الالتقاط'),'action','id','show'),{action:'toolbar',id:'screenshot',show:false});
assert.deepEqual(pick(planOf('اوقف التحديث التلقائي'),'action','id','on'),{action:'feature',id:'autoUpdate',on:false});
assert.deepEqual(pick(planOf('شغل التحديث التلقائي'),'action','id','on'),{action:'feature',id:'autoUpdate',on:true});
assert.deepEqual(pick(planOf('أظهر زر تخطي المقاطع'),'id','show'),{id:'videoSkip',show:true});
assert.equal(planOf('show the history button').id,'history');

// The Tasks feature is removed: task and reminder phrases no longer make task plans.
for(const phrase of ['أضف مهمة الاتصال بأحمد بكرة الساعة 5','ذكرني بعد ساعة أن أتصل بأمي','احذف مهمة الاتصال بالبنك','خلصت مهمة شراء هدية','افتح المهام','add task buy milk','remind me about this page']){
 const r=C.parse(phrase,ctx);assert(!(r.ok&&/task/.test(r.plan.action)),phrase+': still a task plan '+JSON.stringify(r.plan));
}
assert(!('takeWhen' in C),'the task date reader went with the Tasks feature');

// Phase one still means what it meant.
assert.equal(planOf('أغلق كل شيء ما عدا هذا').action,'close-tabs');
assert.equal(planOf('شغّل الصوت في الشحنة').action,'mute');
assert.equal(planOf('تراجع',{undo:true}).action,'undo');

// Coverage: everything the shell names is reachable, and every switch in the registry is run by the shell.
for(const c of commands)if(!/^tab[1-9]$/.test(c.id))for(const name of c.names.filter(Boolean)){
 const r=C.parse(name,ctx);
 // The floating browser's command shares its name with the floating-browser feature and settings section, which open it too.
 const floatingAlias=c.id==='floatingBrowser'&&r.ok&&((r.plan.action==='settings'&&r.plan.section==='floating')||(r.plan.action==='feature'&&r.plan.id==='floating'));
 assert.ok(floatingAlias||r.ok&&(r.plan.id===c.id||['new-tab','new-window','private-window','close-tabs','restore','reload','pin','mute','duplicate','group','screenshot','command'].includes(r.plan.action)),'shortcut "'+name+'" ('+c.id+') is not reachable from the command bar: add words in ui/command-actions.js');
}
for(const s of sections)for(const name of s.names.filter(Boolean)){
 const r=C.parse('إعدادات '+name,ctx);
 assert.ok(r.ok&&r.plan.section===s.id||r.ok&&r.plan.id==='settings','settings section "'+name+'" ('+s.id+') is not reachable: add it to SYNONYMS.sections in ui/command-actions.js');
}
for(const item of toolbar){
 const r=C.parse('اخف زر '+item.names[0],ctx);
 assert.ok(r.ok&&r.plan.action==='toolbar'&&r.plan.id===item.id,'toolbar button '+item.id+' is not reachable: add it to SYNONYMS.toolbar in ui/command-actions.js');
}
for(const c of colors){assert.equal(planOf('غير اللون إلى '+c.names[0]).color,c.id,'color '+c.id)}
const shell=read('ui/app-commands.js');
for(const f of A.FEATURES)assert.ok(new RegExp("case'"+f.id+"'").test(shell),'switch '+f.id+' has no runner in ui/app-commands.js runFeature');
// A built-in add-on card or a toolbar button added later must get a switch or toolbar words here.
for(const id of toolbar.map(t=>t.id))assert.ok(A.SYNONYMS.toolbar[id],'toolbar button '+id+' needs SYNONYMS.toolbar words in ui/command-actions.js');

console.log('PASS command bar actions: switches, theme/color/language/zoom, screenshots, clearing, settings sections, commands, toolbar buttons, no task plans; every shortcut ('+commands.length+'), section ('+sections.length+'), toolbar button ('+toolbar.length+'), color ('+colors.length+') and switch ('+A.FEATURES.length+') is reachable.');
