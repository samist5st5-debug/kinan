'use strict';
// First-run setup window (ui/first-run.js + ui/first-run.css), which replaced the welcome splash and the 10-stop tour:
// one centred window, a welcome page and exactly eight steps in the approved order, bilingual copy with no Latin words in
// Arabic, private data-ks-* attributes, every step wired to the real preference, the gate in the main process
// (every-version while testing, install-only by one switch, private/safe mode never, one claim per session).
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..'),read=f=>fs.readFileSync(path.join(root,f),'utf8').replace(/\r\n/g,'\n');
const js=read('ui/first-run.js'),css=read('ui/first-run.css'),html=read('ui/index.html'),app=read('ui/app.js'),kx=read('ui/kinan-experience.js'),
 main=read('electron/main.js'),settings=read('electron/settings-ipc.js'),build=read('scripts/build-web-preview.js'),cmds=read('ui/app-commands.js');
const I18N=require(path.join(root,'ui/i18n.js')).translations;

// The old surfaces are gone, with their wiring.
for(const f of ['ui/welcome-splash.js','ui/welcome-splash.css','ui/onboarding.js','ui/onboarding.css'])assert(!fs.existsSync(path.join(root,f)),f+' deleted');
for(const [name,src] of [['index.html',html],['app.js',app],['kinan-experience.js',kx],['main.js',main],['settings-ipc.js',settings],['build-web-preview.js',build],['app-commands.js',cmds]])
 assert(!/KINAN_WELCOME|KINAN_TOUR|kinanWelcome|welcome-splash|onboarding\.js|--kinan-tour|--kinan-welcome|onboardingSeen|tourPreview/.test(src),name+' still wires the old welcome/tour');
for(const l of ['ar','en'])assert(!Object.keys(I18N[l]).some(k=>/^(tour[A-Z]|welcome[A-Z]|commandFeature_tour$)/.test(k)),'old tour/welcome keys removed ('+l+')');

// Loading: one stylesheet before the design-v2 trio, the script last, both in the web preview list.
assert(html.includes('<link rel="stylesheet" href="first-run.css">')&&html.indexOf('first-run.css')<html.indexOf('design-v2.css'),'first-run.css loads before design-v2.css');
assert(html.trim().split('\n').filter(l=>l.includes('<script')).at(-1).includes('src="first-run.js"'),'first-run.js is the last script');
assert(build.includes("'first-run.css'")&&build.includes("'first-run.js'"),'the web preview ships the setup files');
assert(!/https?:\/\//.test(css)&&!/https?:\/\/(?!www\.w3)/.test(js.replace(/\/\*[\s\S]*?\*\//g,'')),'nothing loads from the internet');

// One window, its own layer, private attributes.
assert(js.includes("el.id='kinanSetup'")&&js.includes("setAttribute('role','dialog')")&&js.includes("setAttribute('aria-modal','true')"),'#kinanSetup is a modal dialog');
assert(!/showDialog\(|kinanConfirm\(/.test(js),'the setup never stacks a shell dialog');
assert(!/data-kx-|data-home-/.test(js.replace(/\/\*[\s\S]*?\*\//g,'')),'only private data-ks-* attributes (kex listens to data-kx-*/data-home-* everywhere)');
assert(app.includes("document.getElementById('kinanSetup')")&&(app.match(/getElementById\('kinanSetup'\)/g)||[]).length===2,'the shell raises itself over the page while the setup is open (not passive)');
assert.equal((app.match(/startSetup\(result\)/g)||[]).length>=2,true,'both ui-preferences reply paths start the setup');

// The eight steps in the approved order, each with a title and a body in both languages.
const steps=js.match(/const STEPS=Object\.freeze\(\[([^\]]+)\]\)/)[1].split(',').map(s=>s.trim().replace(/'/g,''));
assert.deepEqual(steps,['import','mode','look','tabs','search','protect','home','default'],'welcome + exactly eight steps in the mockup order');
const used=[...new Set([...js.matchAll(/(?<![\w.])t\('([A-Za-z_]+)'/g)].map(m=>m[1]).filter(k=>!k.endsWith('_')))];
for(const base of ['setupImport','setupMode','setupLook','setupTabs','setupSearch','setupProtect','setupHome','setupDefault'])used.push(base+'Title',base+'Body');
for(const key of used)for(const l of ['ar','en'])assert(typeof I18N[l][key]==='string'&&I18N[l][key].trim(),'missing '+l+' text: '+key);
const latin=[];for(const key of used.filter(k=>/^setup|^kxTint|^kxColorTint/.test(k)))if(/[A-Za-z]{2,}/.test(I18N.ar[key].replace(/\{[a-z]\}/g,'')))latin.push(key);
assert.deepEqual(latin,[],'no Latin words in the Arabic setup text');
assert.equal(I18N.ar.setupWelcome,'حيّاك في');assert.equal(I18N.en.setupWelcome,'Welcome to');

// Welcome: the text, then the full logo file under it in its own colours, the round forward arrow and the language toggle.
assert(js.includes("'../assets/brand/wordmark.png'")&&fs.existsSync(path.join(root,'assets/brand/wordmark.png')),'the full KINAN logo is a local file');
assert(js.indexOf("class=\"ks-hello\"")<js.indexOf("class=\"ks-logo\"")&&js.indexOf("class=\"ks-logo\"")<js.indexOf('data-ks-start'),'welcome order: text, logo, arrow');
assert(!/\.ks-logo[^{]*\{[^}]*filter/.test(css),'the logo is never recoloured');
assert(js.includes("icon('chevron-right')")&&js.includes('data-ks-lang'),'round forward arrow (mirrors with the language) and language toggle');

// Keep the installed screen structure while sharing the settings controls.
for(const pair of ['ks-skip kx-action','ks-back kx-action','ks-next primary','ks-opt engine-option','ks-tile kx-mode-tile','ks-color kx-gchip','ks-seg-choice kx-choices kx-seg','ks-switch kx-toggle'])
 assert(js.includes(pair),'shared setup control: '+pair);
assert(/\.ks-main\{[^}]*margin-block-start:64px/.test(css)&&css.includes('justify-content:safe center'),'skip stays clear of scrolling options');

assert(js.includes('kex.modeTiles(st.mode,true)')&&kx.includes('const tiles=modeTiles(current)')&&!css.includes('.ks-mini-light'),'setup shares the actual brightness cards');
// Every choice writes the real preference.
for(const [what,re] of [['import',/browserImportRun\(\[v\],folders\)/],['import file',/bookmarkImport\(\)/],['brightness',/setTheme\(v\)/],['accent',/p\.look\.accent=v/],
 ['tint',/p\.look\.tint=v/],['corners',/p\.look\.radius=v/],['button gradient',/p\.look\.accentGradient=!!v/],['loading gradient',/p\.look\.loadingGradient=!!v/],['wallpaper',/w\.mode='gradient'/],['tabs',/p\.verticalTabs=v==='side'/],['search',/browserPreference\('searchEngine',v\)/],
 ['ad blocking',/adblockSetEnabled\(!!v\)/],['video skip',/videoSkipSet\(\{enabled:!!v\}\)/],['https first',/browserPreference\('httpsFirst'/],['clean links',/browserPreference\('stripTracking'/],
 ['home cards',/p\.home\.sections\[id\]=!!on/],['sticky notes',/data-kn-pref="visible"/],['default browser',/systemDefaultApps\(\)/],['seen version',/uiPreferencesSet\(\{setupSeenVersion:version\}\)/]])
 assert(re.test(js),'step wiring missing: '+what);

// Step 1 import (owner 2026-12-20): nothing preselected, Next names the import, one run with a busy state, the result
// inside the panel, the browser's own logo, counts in the setup's numerals and the language's plural forms.
assert(js.includes("st={imp:st.imp||'none',")&&!/st\.imp=sources\[0\]/.test(js),'no browser is preselected: «لا، أبدأ من جديد» stays chosen until the user picks');
assert(/function needsImport\(\)/.test(js)&&js.includes("t('setupImportFrom',{b:")&&js.includes("t('setupImportPickFile')"),'Next reads «استورد من …» when a browser is chosen');
assert(/if\(!el\|\|busy\|\|Date\.now\(\)<lockUntil\)return;/.test(js)&&js.includes('lockUntil=instant?0:Date.now()+400'),'Next ignores a double-click and presses during an import (every step)');
assert(js.includes("t('setupImporting')")&&js.includes("next.disabled=on")&&css.includes('.ks-spin'),'busy state while importing: Next disabled with a spinner and «جارٍ الاستيراد…»');
assert(!/notice\(/.test(js)&&js.includes('ks-imp-status')&&js.includes('role="status"'),'the import result is shown inside the setup panel, never as a toast under the dim');
assert(/\.ks-imp-list \.ks-opt\.selected[^{]*\{[^}]*background:var\(--km-on-bg\)[^}]*color:var\(--km-on-ink\)[^}]*font-weight:600;box-shadow:var\(--km-on-shadow\)/.test(css)&&/\.ks-imp-list \.ks-radio\{display:none\}/.test(css),'the chosen source has the legal-switch look, no radio or frame');
assert(/\.ks-imp-list \.ks-opt:not\(#_\):not\(#_\):not\(#_\)\{min-height:34px;height:34px;[^}]*border-radius:var\(--zen-r-in\)/.test(css),'import rows are 34px with 8px x --r-k corners (--zen-r-in)');
const marks=[...js.match(/const BROWSER_KEY=\{([^}]+)\}/)[1].matchAll(/(\w+):'/g)].map(m=>m[1]);
for(const id of marks)assert(fs.existsSync(path.join(root,'assets/browsers/'+id+'.svg')),'browser mark for '+id);
const sourceIds=[...read('electron/browser-import.js').matchAll(/^ \['(\w+)','(?:local|roaming)'/gm)].map(m=>m[1]).concat('firefox');
for(const id of sourceIds)assert(marks.includes(id),'every detected browser id has a name and a mark: '+id);
assert(js.includes("/^data:image\\/png;base64,")&&js.includes('../assets/browsers/'),'the Windows icon (a PNG data URL) is drawn as an image, never as an icon name');
for(const l of ['ar','en'])for(const base of ['setupImportCount','setupImportDone'])for(const c of ['zero','one','two','few','many','other'])
 assert(typeof I18N[l][base+'_'+c]==='string'&&I18N[l][base+'_'+c].trim(),'missing '+l+' plural: '+base+'_'+c);
for(const key of ['setupImportFrom','setupImportPickFile','setupImporting'])for(const l of ['ar','en'])assert(I18N[l][key],'missing '+l+' text: '+key);
{
 const form=(l,base,n)=>I18N[l][base+'_'+(n===0?'zero':new Intl.PluralRules(l).select(n))].replace('{n}',String(n));
 assert.deepEqual([1,2,3,10,11,100,124].map(n=>form('ar','setupImportCount',n)),['مفضلة واحدة','مفضلتان','3 مفضلات','10 مفضلات','11 مفضلة','100 مفضلة','124 مفضلة'],'Arabic plural forms');
 assert.deepEqual([1,2,8].map(n=>form('en','setupImportCount',n)),['1 bookmark','2 bookmarks','8 bookmarks'],'English plural forms');
 assert.equal(form('ar','setupImportDone',2),'تم استيراد مفضلتين.');
 assert(js.includes("plural(IMPORT_COUNT,s.count)")&&js.includes("const IMPORT_COUNT=cat=>'setupImportCount_'+cat")&&js.includes('return t(keyOf(cat),{n:digits(n)})'),'counts use the setup numerals (same as «١ من ٨»)');
}
for(const k of ['setupImportCount','setupImportDone'])for(const l of ['ar','en'])assert(!(k in I18N[l]),'the old single-form '+k+' is gone ('+l+')');

// Motion: Zen springs, mirrored for RTL, reduced motion = fades only.
assert(js.includes('SPRING_TEXT')&&js.includes("const readingEnd=rtl()?-1:1")&&/if\(reduced\(\)\)\{const opacity=frames\.map/.test(js),'spring motion mirrored for RTL, fades under reduced motion');
assert(js.includes('ks-switch kx-toggle')&&!css.includes('.ks-track')&&!/(^|[;{\s])(left|right)\s*:/.test(css),'logical properties only (English mirrors Arabic)');

// The default-browser bar stays out while the setup is open; replay from About and the command bar.
assert(kx.includes('window.KINAN_SETUP?.isOpen?.()'),'the default-browser bar never covers the setup');
assert(!kx.includes('firstRunBars')&&!kx.includes('importBrowserBar'),'the dead first-run bars stay deleted');
assert(kx.includes('data-kx-action="setup-start"')&&kx.includes("name==='setup-start'")&&cmds.includes("case'setup':window.KINAN_SETUP?.open({replay:true})"),'replay from About and the command bar');

// Gate (main process): one switch, the seen version, a dev flag, one claim per session.
assert(main.includes("const SETUP_SHOWS='every-version';")&&main.includes("const SETUP_PREVIEW=process.argv.includes('--kinan-setup');"),'the switch and the dev flag');
assert(main.includes('claimSetup:()=>{if(!setupPending)return false;setupPending=false;return true}'),'claimed once per session');
assert(settings.includes("setup:!p.private&&claimSetup?.()===true"),'private windows never claim it');
const {setupDue}=require(path.join(root,'electron/ui-preferences.js'));
const base={packaged:true,safeMode:false,preview:false,newProfile:false,mode:'every-version',seen:'0.9.146',version:'0.9.147'};
assert.equal(setupDue({...base,newProfile:true,seen:''}),true,'install shows it');
assert.equal(setupDue(base),true,'every-version: a new version shows it');
assert.equal(setupDue({...base,seen:'0.9.147'}),false,'every-version: the same version does not');
assert.equal(setupDue({...base,mode:'install'}),false,'install-only: an update does not');
assert.equal(setupDue({...base,mode:'install',newProfile:true}),true,'install-only: a new install does');
assert.equal(setupDue({...base,safeMode:true,preview:true}),false,'never in safe mode');
assert.equal(setupDue({...base,packaged:false}),false,'source runs need --kinan-setup');
assert.equal(setupDue({...base,packaged:false,preview:true}),true,'--kinan-setup shows it');

// Behaviour: the real file with a tiny DOM double.
{
 const listeners={};const doc={documentElement:{lang:'ar',dir:'rtl'},body:{classList:{contains:()=>false},appendChild(){}},activeElement:null,
  addEventListener:(n,f)=>{(listeners[n]||(listeners[n]=[])).push(f)},createElement:()=>({setAttribute(){},style:{},querySelector:()=>null,querySelectorAll:()=>[]})};
 const sandbox={window:null,document:doc,KINAN_TEXT:{esc:s=>String(s),msg:k=>k},browser:{private:false,safeMode:false},setTimeout:f=>f(),console};
 sandbox.window=sandbox;vm.runInNewContext(js,sandbox,{filename:'ui/first-run.js'});
 const S=sandbox.KINAN_SETUP;assert(S,'first-run.js publishes KINAN_SETUP');
 assert.equal(S.shouldOffer({setup:true}),true);assert.equal(S.shouldOffer({setup:false}),false);assert.equal(S.shouldOffer({}),false);
 sandbox.browser.private=true;assert.equal(S.shouldOffer({setup:true}),false,'never in a private window');
 sandbox.browser.private=false;sandbox.browser.safeMode=true;assert.equal(S.shouldOffer({setup:true}),false,'never in safe mode');
 sandbox.browser.safeMode=false;S.run({setup:false});
 let done=false;S.settled.then(()=>{done=true});
 setImmediate(()=>{assert.equal(done,true,'settled resolves at once when the setup does not open (the bars never hang)');assert.equal(S.isOpen(),false);
  console.log('OK first-run setup: welcome + 8 steps in order, '+used.length+' bilingual keys, real preferences, gate cases, replay, bars wait, motion mirrored.')});
}
