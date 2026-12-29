'use strict';
const {appSource}=require('./ui-source.js');
/* Test real icon discovery boundaries and widget menu contracts with Node only. */
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8');
const {normalizeSite,createWebsiteIconService}=require(path.join(root,'electron/site-icons.js'));
const main=read('electron/main.js')+require('./ipc-modules-source.js'),renderer=appSource(),preload=read('electron/preload.js');
// Icon geometry lives in the active stylesheet (the old icon-widget-fixes.css was removed).
const html=read('ui/index.html'),style=read('ui/experience-v2.css');
assert.equal(normalizeSite('https://github.com/issues').host,'github.com');
assert.equal(normalizeSite('http://www.figma.com/project').origin,'https://www.figma.com');
for(const bad of ['file:///etc/passwd','javascript:alert(1)','http://localhost:8000','http://127.0.0.1',
  'https://192.168.1.2','https://server.local','https://server.internal']){
  assert.equal(normalizeSite(bad),null,'Untrusted icon URL should not be fetched: '+bad);
}
assert(main.includes("shell.readShortcutLink(filePath)"),'Read .lnk target icon');
assert(main.includes(String.raw`if(/\.lnk$/i.test(filePath))`),
  'Native .lnk extension detection must use a literal dot, not a backslash pattern');
assert(main.includes(String.raw`shortcut.icon.replace(/,-?\d+$/,'')`),
  'Shortcut resource index must be removed correctly');

assert(main.includes("app.getFileIcon(resolved,{size:'large'})"),'Extract actual Windows program icon');
assert(main.includes("resize({width:48,height:48"),'Keep app icons compact');
assert(main.includes("handle('site-icon'"),'Provide a restricted site-icon renderer bridge');
assert(preload.includes("'site-icon'"),'Site icon bridge absent');
assert(renderer.includes("data-site-url="),'Site icon DOM must preserve host for updates');
assert(renderer.includes("function hydrateSiteIcons()"),'Hydrate site icons without redrawing editor');
assert(renderer.includes("image.src=icon"),'Data-image icons must actually be rendered');
assert(renderer.includes("if(e.target.matches('.site-favicon'))"),'Site icon failures must retain visible fallback');
assert(renderer.includes("if(e.target.matches('.windows-app-icon'))"),'Native app icon failures must retain visible fallback');
assert(renderer.includes('KINAN_HOME.migrate'),'Visibility comes from the new schema');
assert(renderer.includes("!e.target.closest('.quickmenu')"),'Clicking outside widget menus must dismiss');
assert(read('ui/experience-v2.css').includes('--layer-nested:220'),'Nested controls have an explicit layer');
assert(style.includes(".site-icon-frame")&&style.includes(".windows-app-icon-frame"),
  'Favicons and executable icons should have reliable dimensions');
assert(!html.includes('icon-widget-fixes.css'),'App/site geometry belongs to the consolidated visual system');
async function run(){
  const oldFetch=globalThis.fetch;
  const calls=[];
  try{
    const mock={createFromBuffer:()=>({
      isEmpty:()=>false,
      resize:()=>({toDataURL:()=> 'data:image/png;base64,AAAA'})
    })};
    globalThis.fetch=async url=>{
      calls.push(url);
      if(url==='https://example.com/favicon.ico')
        return new Response(new Uint8Array([137,80,78,71]),{
          status:200,headers:{'content-type':'image/png'}});
      throw Error('Icon unavailable');
    };
    let writes=0;
    const service=createWebsiteIconService(mock,{},()=>writes++);
    const icon=await service.getIcon('https://example.com/page');
    assert.equal(icon,'data:image/png;base64,AAAA');
    assert.equal(writes,1,'Icon should be locally cached');
    const count=calls.length;
    assert.equal(await service.getIcon('https://example.com/next'),icon);
    assert.equal(calls.length,count,'Second shortcut should reuse cached icon');
    assert.equal(await service.getIcon('file:///C:/Windows'),'', 'Reject local file icons');
  }finally{globalThis.fetch=oldFetch}
  console.log('OK KINAN favicons and widget menu regression tests.');
}
run().catch(err=>{console.error(err);process.exitCode=1});
