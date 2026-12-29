'use strict';
// Theme Pack contract (v2, reading v1): data-only packs, strict validation, Chrome manifest adaptation and a lossless KINAN
// round-trip. No Electron and no network; this runs inside `npm run check` and fails the build on regressions.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const THEME=require('../ui/theme-preferences.js');
const PACKS=require('../ui/theme-packs.js');

const base={
 schemaVersion:1,
 id:'ocean-night',
 name:{ar:'ليل المحيط',en:'Ocean night'},
 theme:'midnight',
 colors:{seed:'#102A43',accent:'#2CB1BC'},
 look:{density:'compact',radius:'round',tabs:'pill',accentGradient:'on'},
 source:'kinan'
};
const pack=PACKS.normalize(base);
assert(pack,'valid pack accepted');
assert.deepEqual(pack.colors,{seed:'#102a43',accent:'#2cb1bc'});
assert.equal(pack.look.density,'compact');
for(const gone of ['tabs','accentGradient','tabGradient','loadingGradient'])assert(!(gone in pack.look),'removed or invalid look key ignored: '+gone);
// The two gradient switches travel in packs (booleans only; 'on' above is not a value). A pack saved with the retired
// tabGradient is still read, without it.
{const g=PACKS.normalize({...base,look:{accentGradient:true,tabGradient:false,loadingGradient:true}});
 assert.equal(g.look.accentGradient,true);assert(!('tabGradient' in g.look));assert.equal(g.look.loadingGradient,true);}
const v2=PACKS.normalize({...base,schemaVersion:2,look:{fontScale:'110',fontWeight:'medium'}});assert.equal(v2.look.fontScale,'110');assert.equal(v2.look.fontWeight,'medium');
assert.equal(PACKS.normalize({...base,look:{fontScale:'300',fontWeight:'bold'}}).look,undefined,'bad font values are dropped');
assert.equal(pack.source,'kinan');
assert.equal(pack.schemaVersion,1,'a genuine v1 document keeps its schema');
for(const [key,value] of [['tint','none'],['fontScale','100'],['fontWeight','regular'],['homeGradient',false],['homeGradient',true],['gradientHarmony','triadic']]){
 const upgraded=PACKS.normalize({...base,look:{[key]:value}});
 assert.equal(upgraded.schemaVersion,PACKS.SCHEMA_VERSION,'validated v2 look field promotes the schema: '+key);
 assert.equal(upgraded.look[key],value,'explicit v2 value preserved: '+key);
 assert.deepEqual(PACKS.parse(PACKS.toJson(upgraded)).pack,upgraded);
}
const badV2=PACKS.normalize({...base,look:{homeGradient:'false',gradientHarmony:'rainbow'}});
assert.equal(badV2.schemaVersion,1,'unknown v2 values neither enter the pack nor promote it');
assert.equal(badV2.look,undefined);
for(const stops of [['bad','#nope'],[['#345678'],{r:3}],[]]){
 const input={...base,colors:{seed:'#123456',accent:'#345678'},look:{customColor:'#abcdef',customGradient:stops}};
 const result=PACKS.apply(input,{customColor:'#fedcba',customGradient:['#fedcba']});
 assert.deepEqual(result.look.customGradient,['#123456'],'invalid/absent gradient stops fall back to the pack seed');
 assert.equal(THEME.colorsOf(result.look).seed,'#123456');
 assert.equal(result.look.customAccent,'#345678');
}
const mixed=PACKS.normalize({...base,look:{font:'local',fontLocal:'Synthetic Sans',customGradient:['#ABCDEF',null,['#112233'],'#345678','bad','#FEDCBA','#123456']}});
assert.deepEqual(mixed.look.customGradient,['#abcdef','#345678','#fedcba'],'only valid string stops, preserving chosen order and three-stop cap');
assert.equal(mixed.look.fontLocal,'Synthetic Sans','valid local font survives hostile gradient data');
assert.equal(PACKS.normalize({...base,look:{font:'local',fontLocal:['Synthetic Sans']}}).look,undefined,'a local font must be a family name, not an array');

// Strict input: no wrong schema, theme, colour or name can enter the preference tree.
assert.equal(PACKS.normalize({...base,schemaVersion:3}),null,'future schema is not silently accepted');
assert.equal(PACKS.normalize({...base,schemaVersion:'2'}),null,'the schema is a number');
// v2: a card style travels with the pack; a v1 pack ignores it and stays v1. A wallpaper key (older packs) is never kept.
{
 const v2=PACKS.normalize({...base,schemaVersion:2,cards:'solid',wallpaper:{kind:'gradient',id:'pinkdusk'}});
 assert.equal(v2.schemaVersion,2);assert.equal(v2.cards,'solid');assert.equal(v2.wallpaper,undefined);
 const v1=PACKS.normalize({...base,cards:'solid',wallpaper:{kind:'gradient',id:'pinkdusk'}});
 assert.equal(v1.schemaVersion,1);assert.equal(v1.cards,undefined);assert.equal(v1.wallpaper,undefined);
 assert.equal(PACKS.normalize({...base,schemaVersion:2,cards:'neon'}).cards,undefined,'unknown card styles are dropped');
 const applied=PACKS.apply(v2,{},'x');
 assert.equal(applied.cards,'solid');assert.equal(applied.wallpaper,undefined);
 // Export: no wallpaper ever leaves the profile.
 assert.equal(PACKS.fromState({theme:'soft',look:{},wallpaper:{mode:'image'}}).wallpaper,undefined);
 assert.equal(PACKS.fromState({theme:'soft',look:{},cards:'floating',wallpaper:{mode:'color'}}).wallpaper,undefined);
}
assert.equal(PACKS.normalize({...base,theme:'chrome'}),null,'only KINAN theme ids');
assert.equal(PACKS.normalize({...base,colors:{seed:'red;}'}}),null,'six-digit hex only');
assert.equal(PACKS.normalize({...base,colors:{seed:'#123456',accent:'javascript:alert(1)'}}).colors.accent,'#123456',
 'an invalid accent falls back to the seed, never to CSS text');
assert.equal(PACKS.normalize({...base,look:{density:'tiny',extra:'css-injection'}}).look,undefined,
 'unknown look values are dropped');
const regenerated=PACKS.normalize({...base,id:'../../evil'}).id;
assert(/^[a-z0-9][a-z0-9._-]{2,63}$/.test(regenerated)&&!regenerated.includes('/'),'unsafe id is regenerated');
assert.equal(PACKS.normalize({...base,id:'Ocean Night!'}).id,regenerated,'an invalid id is replaced deterministically');
assert(PACKS.normalize({...base,name:'   '})===null,'blank names are rejected');

// Names are display text: markup and bidi overrides are removed before they reach settings or export files.
const hostile=PACKS.normalize({...base,name:'<script>\u202eevil\u202c</script>'});
assert(hostile&&!/[<>\u202a-\u202e]/.test(hostile.name.en),'name markup and bidi controls are stripped');
assert(hostile.name.ar===hostile.name.en,'a single name serves both languages');

// Parsing distinguishes KINAN packs from Chrome theme manifests.
const kinanText=JSON.stringify(base);
let parsed=PACKS.parse(kinanText);
assert.equal(parsed.ok,true);
assert.equal(parsed.format,'kinan');
assert.deepEqual(parsed.pack,PACKS.normalize(base));
assert.equal(PACKS.parse('').ok,false);
assert.equal(PACKS.parse('{').ok,false);
assert.equal(PACKS.parse('[]').ok,false);
assert.equal(PACKS.parse(JSON.stringify({schemaVersion:1,theme:'soft'})).error,'invalid-pack');

const chromeDark={
 manifest_version:3,
 name:'Deep sea',
 theme:{
  colors:{
   frame:[10,20,80],
   toolbar:[16,30,100],
   tab_text:[240,245,255],
   bookmark_text:[240,245,255],
   ntp_background:[250,250,252],
   ntp_link:[0,120,200]
  },
  images:{theme_ntp_background:'images/ntp.png'}
 }
};
const chrome= PACKS.fromChrome(chromeDark);
assert(chrome,'Chrome theme adapted');
assert.equal(chrome.source,'chrome');
assert.equal(chrome.theme,'midnight','a dark frame selects the dark KINAN theme');
assert.equal(chrome.colors.seed,'#0a1450');
assert(/^#[0-9a-f]{6}$/.test(chrome.colors.accent));
assert.equal(chrome.name.en,'Deep sea');
assert(!('images' in chrome),'Chrome images are never copied into a KINAN pack');
parsed=PACKS.parse(JSON.stringify(chromeDark));
assert.equal(parsed.format,'chrome');
assert.equal(parsed.pack.theme,'midnight');

const chromeLight=PACKS.fromChrome({manifest_version:3,name:'Paper',theme:{colors:{frame:[250,250,250],toolbar:[245,245,245]}}});
assert.equal(chromeLight.theme,'soft','a light frame selects the light KINAN theme');
assert.equal(PACKS.fromChrome({manifest_version:3,name:'Images only',theme:{images:{theme_frame:'x.png'}}}),null,
 'a manifest with no usable colour is rejected instead of inventing a theme');

// Applying a pack keeps the saved look intact except for the options the pack owns.
const current=THEME.normalizeLook({accent:'goldenHour',density:'comfortable',themeName:'Old'});
const applied=PACKS.apply(pack,current,'ليل المحيط');
assert.equal(applied.theme,'midnight');
assert.equal(applied.look.accent,'custom');
// The seed tints the window and the accent marks the tabs and buttons, so an imported pack recolours the shell.
assert.equal(applied.look.customColor,'#102a43');
assert.equal(applied.look.customAccent,'#2cb1bc');
assert.equal(applied.look.fontScale,'100');assert(!('tabs' in applied.look),'normalised look has no removed keys');
assert.equal(applied.look.density,'compact');
assert.equal(applied.look.themeName,'ليل المحيط');
assert.equal(current.accent,'goldenHour','the caller object is not mutated');
assert.equal(PACKS.apply({...base,theme:'nope'},current),null);

// Export → parse → apply is stable, including Arabic-only names and the current accent pair.
const exported=PACKS.fromState({theme:'midnight',look:{accent:'custom',customColor:'#123456',customAccent:'#abcdef',
 density:'compact',radius:'sharp',tabs:'pill',font:'system',fontScale:'120',themeName:'My theme'},
 name:{ar:'ثيمي',en:'My theme'}});
assert(exported);
assert.equal(exported.theme,'midnight');
assert.deepEqual(exported.colors,{seed:'#123456',accent:'#abcdef'});
assert(!('tabs' in exported.look),'removed keys are not exported');assert.equal(exported.look.fontScale,'120');
assert.equal(exported.look.font,'system');
const roundtrip=PACKS.parse(PACKS.toJson(exported));
assert.equal(roundtrip.ok,true);
assert.deepEqual(roundtrip.pack,exported);
assert.equal(PACKS.fileName(exported),PACKS.slug('My theme')+'.kinantheme.json');
assert(!/[\\/:*?"<>|]/.test(PACKS.fileName(exported)),'export names stay file-system safe');
// Portable look options must round-trip together; old UI-only styles and private picker history never travel.
const fullLook=THEME.normalizeLook({accent:'custom',customGradient:['#123456','#345678','#abcdef'],customAccent:'#cc6633',
 font:'local',fontLocal:'Synthetic Sans',iconStroke:'thin',darkTone:'gray',density:'compact',radius:'sharp',tint:'strong',
 fontScale:'120',fontWeight:'medium',accentGradient:false,loadingGradient:false,homeGradient:true,gradientHarmony:'triadic'});
const fullPack=PACKS.fromState({theme:'midnight',cards:'solid',look:{...fullLook,styles:{clock:'heritage'},tabGradient:true,savedGradients:[['#ff0000']]}});
assert.equal(fullPack.schemaVersion,PACKS.SCHEMA_VERSION);
const fullImported=PACKS.parse(PACKS.toJson(fullPack)).pack;
const fullApplied=PACKS.apply(fullImported,{homeGradient:false,gradientHarmony:'single',savedGradients:[['#00ff00']]});
for(const key of PACKS.LOOK_KEYS)assert.equal(fullApplied.look[key],fullLook[key],'every portable look option round-trips: '+key);
assert.deepEqual(fullApplied.look.customGradient,fullLook.customGradient);
assert.equal(fullApplied.look.fontLocal,fullLook.fontLocal);
assert.equal(fullApplied.cards,'solid');assert.equal(fullApplied.theme,'midnight');
for(const gone of ['styles','tabGradient','savedGradients','wallpaper'])assert(!(gone in fullPack.look),'non-portable keys stay out: '+gone);
assert.deepEqual(fullApplied.look.savedGradients,[['#00ff00']],'the current picker history stays local');
const offPack=PACKS.fromState({theme:'soft',look:{homeGradient:false,gradientHarmony:'free'}});
assert.equal(PACKS.apply(PACKS.parse(PACKS.toJson(offPack)).pack,{homeGradient:true,gradientHarmony:'single'}).look.homeGradient,false);
assert.equal(PACKS.apply(offPack,{homeGradient:true,gradientHarmony:'single'}).look.gradientHarmony,'free');

// Prototype pollution and oversized input never reach the app.
const polluted=JSON.parse('{"schemaVersion":1,"name":"x","theme":"soft","colors":{"seed":"#123456"},'+
 '"__proto__":{"polluted":true}}');
PACKS.normalize(polluted);
assert.equal({}.polluted,undefined,'JSON keys cannot pollute Object.prototype');
const huge='x'.repeat(PACKS.MAX_BYTES+1);
assert.deepEqual(PACKS.parse(huge),{ok:false,error:'too-large'});
assert.equal(PACKS.parse('\uFEFF'+JSON.stringify(base)).ok,true,'a UTF-8 BOM is tolerated');

// A colour gives the window its hue and the accent its own, so an imported pack recolours the whole shell.
assert.deepEqual(THEME.colorsOf({accent:'custom',customColor:'#123456'}),{seed:'#123456',accent:'#123456'});
assert.deepEqual(THEME.colorsOf({accent:'custom',customColor:'#123456',customAccent:'#abcdef'}),
 {seed:'#123456',accent:'#abcdef'});
assert.notEqual(THEME.colorsOf({accent:'firstLight'}).seed,THEME.colorsOf({accent:'highNoon'}).seed,
 'two different colours give two different surface hues');

assert.deepEqual([...THEME.choices],['soft','midnight','system']);
assert.deepEqual(THEME.resolve('soft',true),{dark:false});
assert.deepEqual(THEME.resolve('midnight',false),{dark:true});
assert.deepEqual(THEME.resolve('system',true),{dark:true});

// A light document must stay light. An ordinary pale Chrome theme used to import as Dark, and a washed-out
// frame colour must not become the accent.
const palePack=PACKS.fromChrome({manifest_version:3,name:'Pale',theme:{colors:{frame:[229,231,235],toolbar:[243,244,246]}}});
assert.equal(palePack.theme,'soft','a pale Chrome frame is not dark');
const paleApplied=PACKS.apply(palePack,THEME.normalizeLook({accent:'highNoon'}));
assert.equal(paleApplied.look.customColor,'#e5e7eb','a pale pack still tints the window with its own frame');
assert.equal(paleApplied.look.customAccent,THEME.palette.highNoon[1],
 'but a near-white frame is no accent, so the chosen one is kept for tabs and buttons');
assert.equal(PACKS.fromChrome({manifest_version:3,name:'Ink',theme:{colors:{frame:[12,12,14]}}}).theme,'midnight',
 'a clearly dark frame still selects Dark');
assert.equal(THEME.normalizeLook({themeName:'<b>\u202eName</b>'}).themeName,'bName/b');

// File-dialog boundary: the main-process module is exercised with fake dialogs/files. It must not read or write
// anything the user did not choose, must enforce the size limit before parsing, and must return statuses only.
const {registerThemePackIpc}=require('../electron/theme-ipc.js');
async function ipcChecks(){
 const handlers={},files={
  'C:\\themes\\ocean.json':JSON.stringify(base),
  'C:\\themes\\chrome.json':JSON.stringify(chromeDark),
  'C:\\themes\\broken.json':'{',
  'C:\\themes\\huge.json':'{}'
 };
 const stat=file=>({isFile:()=>true,size:file.endsWith('huge.json')?PACKS.MAX_BYTES+1:fs.statSync(file).size});
 // The fake fs reads from real temporary files so encoding and BOM handling are exercised, not re-implemented.
 const artifacts=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-theme-ipc-'));
 for(const [file,contents] of Object.entries(files)){const target=path.join(artifacts,path.basename(file));fs.writeFileSync(target,contents);files[file]=target}
 const exact=path.join(artifacts,'exact.json');
 fs.writeFileSync(exact,kinanText+' '.repeat(PACKS.MAX_BYTES-Buffer.byteLength(kinanText)));
 const written=[],closed=[];let unboundedReads=0;
 const fsMock={constants:fs.constants,promises:{
  stat:async file=>stat(file),
  readFile:async file=>{unboundedReads++;return fs.promises.readFile(file,'utf8')},
  open:async(file,flags)=>{
   const fd=await fs.promises.open(file,flags);
   return {stat:async()=>stat(file),
    read:(buffer,offset,length,position)=>{
     assert(offset+length<=PACKS.MAX_BYTES+1,'a descriptor read never extends beyond the byte limit plus its sentinel');
     return fd.read(buffer,offset,Math.min(length,8192),position);
    },
    close:async()=>{await fd.close();closed.push(file)}};
  },
  writeFile:async(file,text)=>{written.push({file,text});await fs.promises.writeFile(file,text,'utf8')}
 }};
 let openResult={canceled:false,filePaths:[files['C:\\themes\\ocean.json']]},saveResult={canceled:false,filePath:path.join(artifacts,'exported.json')};
 registerThemePackIpc({handle:(name,fn)=>{handlers[name]=fn},dialog:{
  showOpenDialog:async()=>openResult,
  showSaveDialog:async()=>saveResult
 },app:{getPath:()=>artifacts},fs:fsMock,path,nativeText:key=>key});
 assert.deepEqual(Object.keys(handlers).sort(),['theme-export','theme-import']);
 const imported=await handlers['theme-import']({win:{}});
 assert.equal(imported.status,'imported');
 assert.equal(imported.format,'kinan');
 assert.equal(imported.pack.id,'ocean-night');
 assert.equal(unboundedReads,0,'import uses bounded reads from its validated descriptor');
 assert.deepEqual(closed,[files['C:\\themes\\ocean.json']],'the descriptor closes on success');
 openResult={canceled:false,filePaths:[exact]};
 assert.equal((await handlers['theme-import']({win:{}})).status,'imported','a file exactly at the limit is still accepted');
 openResult={canceled:true,filePaths:[]};
 assert.deepEqual(await handlers['theme-import']({win:{}}),{status:'canceled'});
 openResult={canceled:false,filePaths:[files['C:\\themes\\huge.json']]};
 assert.deepEqual(await handlers['theme-import']({win:{}}),{status:'too-large'},'oversized files are refused before parsing');
 assert.equal(closed.at(-1),openResult.filePaths[0],'early rejection closes the descriptor');
 openResult={canceled:false,filePaths:[files['C:\\themes\\broken.json']]};
 assert.equal((await handlers['theme-import']({win:{}})).status,'invalid');
 openResult={canceled:false,filePaths:[files['C:\\themes\\chrome.json']]};
 const chromeImported=await handlers['theme-import']({win:{}});
 assert.equal(chromeImported.format,'chrome');
 assert.equal(chromeImported.pack.source,'chrome');
 assert.equal((await handlers['theme-export']({win:{}},{...base,theme:'nope'})).status,'invalid');
 saveResult={canceled:true,filePath:null};
 assert.deepEqual(await handlers['theme-export']({win:{}},base),{status:'canceled'});
 saveResult={canceled:false,filePath:path.join(artifacts,'exported.json')};
 const exported=await handlers['theme-export']({win:{}},base);
 assert.deepEqual(exported,{status:'saved',name:'Ocean night'});
 assert.equal(written.length,1);
 assert.deepEqual(PACKS.parse(written[0].text).pack,PACKS.normalize(base));
 fs.rmSync(artifacts,{recursive:true,force:true});
}
ipcChecks().then(()=>{
 console.log('PASS theme pack v1: strict data-only validation, Chrome adaptation, safe names, file-dialog limits and a stable export round-trip.');
}).catch(error=>{console.error(error);process.exit(1)});

// Genuine version-2 exports of the former presets omitted the ID, but carry both colors.
for(const [accent,seed,ink,want] of [['blueHour','#8fa6cf','#3e5a9a','duskSky'],['morningHaze','#8fb8e0','#3479bc','highNoon'],['deepClay','#734236','#a34d4a','goldenTan']]){
  const pack={schemaVersion:2,name:'Old KINAN theme',theme:'soft',source:'kinan',colors:{seed,accent:ink},look:{radius:'soft'}};
  assert.equal(PACKS.apply(pack,{}).look.accent,want);
  assert.equal(PACKS.apply({...pack,look:{...pack.look,accent}},{}).look.accent,want);
  assert.equal(PACKS.apply({...pack,source:'chrome'},{}).look.accent,'custom');
}
const dusk=PACKS.fromState({name:'Dusk fixture',theme:'soft',look:{accent:'duskSky'}});
assert.equal(PACKS.apply(dusk,{}).look.accent,'duskSky');
