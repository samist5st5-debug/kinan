
'use strict';
// Windows: Electron scripts/private-page-tools-runtime.js; optional KP_MODEL_ROOT for installed offline models.
const {app,BrowserWindow,webContents,dialog}=require('electron');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const project=path.resolve(__dirname,'..'),req=p=>require(path.join(project,'electron',p)),temp=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-private-play-'));
for(const key of ['userData','sessionData','downloads'])app.setPath(key,temp);
fs.writeFileSync(path.join(temp,'kinan-data.json'),JSON.stringify({language:'ar',startupMode:'home',newTabMode:'kinan',adBlockEnabled:false,readerPrefs:{size:19}}));
app.disableHardwareAcceleration();
app.commandLine.appendSwitch('disable-background-networking');
app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.on('browser-window-created',(_,w)=>{w.show=w.showInactive=w.maximize=w.focus=()=>{};});
dialog.showMessageBox=async()=>{throw Error('unexpected external offer')};
req('service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
req('widevine.js').waitForWidevine=async()=>{};
req('legacy-reminder-cleanup.js').retire=async()=>{};
let engineCalls=0;
const local=req('translation/local-translate.js');
const real=local.createLocalTranslator, modelRoot=process.env.KP_MODEL_ROOT;
local.createLocalTranslator=modelRoot?opts=>real({...opts,root:modelRoot,lanes:1}):()=>({lanes:1,trim(){},stop(){},available:(from,to)=>from==='en'&&to==='ar',
 async translate(texts,from,to,batch){
  engineCalls++;const result=texts.map(v=>{const s=typeof v==='string'?v:v.text;return s.replaceAll('Example','ترجمة')});
  if(batch)await batch(0,result);return result;
 }});
const pages=http.createServer((req,res)=>{
 const lang=req.url.includes('/unknown-')?'fr':'en';
 res.setHeader('Content-Type','text/html; charset=utf-8');res.end('<!doctype html><html lang="'+lang+'"><title>Example local article</title><body><article><h1>Example birds of the valley</h1>'+Array.from({length:14},(_,i)=>'<p>Example '+i+'. A local article describes how birds move through the valley during the spring. They rest along the river before crossing the mountains and returning to their nests. </p>').join('')+'</article></body></html>');
});
const pause=ms=>new Promise(r=>setTimeout(r,ms)), js=(w,s)=>w.webContents.executeJavaScript(s,true);
async function wait(label,fn){for(let i=0;i<250;i++){const v=await fn();if(v)return v;await pause(35)} throw Error('Missing '+label)}
async function shell(old=[]){const w=await wait('shell',()=>BrowserWindow.getAllWindows().find(x=>!old.includes(x)&&x.webContents.getURL().endsWith('/ui/index.html')));await wait('renderer',()=>js(w,"typeof browser!=='undefined'&&browser.activeId"));return w}
async function priv(w){const old=BrowserWindow.getAllWindows();await js(w,"document.getElementById('privateToolbar').click()");return shell(old)}
async function tab(w,url){const id=await js(w,'kinan.newTab('+JSON.stringify(url)+')');const wc=await wait(url,()=>webContents.getAllWebContents().find(c=>c.getURL()===url&&!c.isLoading()));return {id,webContents:wc}}
const bg=w=>js(w,'getComputedStyle(document.body).backgroundColor');
const deadline=setTimeout(()=>app.exit(3),45000);
pages.listen(0,'127.0.0.1',async()=>{try{
 app.on('web-contents-created',(_,c)=>c.on('console-message',e=>e.level==='error'&&console.error(e.message)));req('main.js');await app.whenReady();const n=await shell(),url='http://127.0.0.1:'+pages.address().port;
 const normal=await tab(n,url+'/normal');const a=await priv(n),pa=await tab(a,url+'/private');
 const write=(w,target,color)=>js(w,'kinan.siteStyleSave('+JSON.stringify({url:target,options:{background:color}})+')');
 assert.ok((await write(n,url+'/normal','#a51c30')).ok);
 await wait('normal styled',async()=>await bg(normal)==='rgb(165, 28, 48)');
 assert.notEqual(await bg(pa),'rgb(165, 28, 48)');
 assert.ok((await write(a,url+'/private','#008066')).ok);
 await wait('private styled',async()=>await bg(pa)==='rgb(0, 128, 102)');
 assert.equal(await bg(normal),'rgb(165, 28, 48)');
 const other=await priv(n),pb=await tab(other,url+'/private-second');assert.notEqual(await bg(pb),'rgb(0, 128, 102)');
 assert.equal(await js(other,'kinan.siteStyleList("").then(x=>x.length)'),0);
 const def=await js(n,'kinan.readerPrefs().then(x=>x.size)');
 assert.equal(await js(a,'kinan.readerPrefsSet({size:28}).then(x=>x.size)'),28);
 assert.equal(await js(n,'kinan.readerPrefs().then(x=>x.size)'),def);
 assert.equal(await js(other,'kinan.readerPrefs().then(x=>x.size)'),def);
 await js(a,'kinan.activate('+JSON.stringify(pa.id)+')');
 const original=await js(pa,'document.body.innerHTML');
 assert.equal(await js(a,'kinan.translatePage()'),'translated');
 if(modelRoot)assert.ok(await js(pa,"/[\\u0600-\\u06ff]/.test(document.body.textContent)"));
 else{assert.ok(await js(pa,"document.body.textContent.includes('ترجمة')"));assert.ok(engineCalls>0);}
 assert.equal(await js(a,'kinan.translatePage("original")'),'restored');
 assert.equal(await js(pa,'document.body.innerHTML'),original);
 await tab(a,url+'/unknown-fr');const views=webContents.getAllWebContents().length;
 assert.equal(await js(a,'kinan.translatePage()'),'no-model');assert.equal(webContents.getAllWebContents().length,views);
 await js(a,'kinan.activate('+JSON.stringify(pa.id)+')');
 assert.ok((await js(a,'kinan.readerToggle()')).ok);
 await wait('reader mode',()=>pa.webContents.getURL().startsWith('data:text/html'));
 const reader=await js(pa,"({body:document.body.innerText, size:[...document.styleSheets].map(s=>{try{return [...s.cssRules].slice(0,2).map(r=>r.cssText).join(' ')}catch{return ''}}).join(' ')})");
 assert.ok(reader.body.includes('Example birds'));assert.equal(await js(pa,"getComputedStyle(document.documentElement).getPropertyValue('--rd-size')"),'28px');
 assert.equal(await js(a,'kinan.readerPrefs().then(x=>x.size)'),28);
 assert.ok((await js(a,'kinan.readerToggle()')).ok);
 await wait('original restored',()=>pa.webContents.getURL()===url+'/private');
 a.destroy();other.destroy();const fresh=await priv(n);
 assert.equal(await js(fresh,'kinan.readerPrefs().then(x=>x.size)'),def);
 assert.equal(await js(fresh,'kinan.siteStyleList("").then(x=>x.length)'),0);
 const saved=fs.readFileSync(path.join(temp,'kinan-data.json'),'utf8');
 assert.ok(!saved.includes('#008066'));assert.ok(!saved.includes('/private-second'));
 console.log('PASS Windows private tools: real IPC/site CSS separate across windows, reset and no disk writes; real reader extraction and return; private local controller translates/restores locally, missing model stays in place');
 clearTimeout(deadline);pages.close();app.exit(0);
 }catch(e){console.error(e.stack||e);clearTimeout(deadline);app.exit(1)}
});
