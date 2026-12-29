'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');

async function verify(entry,prefix,language){
 const trace=[],ready=new Promise(()=>{}),service={};
 class BrowserWindow {}
 const clipboard={};
 const app={
  setPath:(...args)=>trace.push(['path',...args]),
  commandLine:{appendSwitch:(...args)=>trace.push(['switch',...args])},
  whenReady:()=>{trace.push(['ready']);return ready}
 };
 const root=path.join('/test-startup',prefix+'12345');
 const modules={
  'electron':{app,BrowserWindow,clipboard},'node:path':path,'node:os':{tmpdir:()=>'/test-startup'},
  'node:fs':{
   mkdtempSync:name=>{trace.push(['temp',name]);return root},
   mkdirSync:(dir,opts)=>trace.push(['mkdir',dir,opts.recursive]),
   writeFileSync:(file,value)=>trace.push(['seed',file,JSON.parse(value)])
  },
  '../electron/service-fetch.js':service
 };
 function load(file){
  const module={exports:{}};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname,file),'utf8'),{
   module, process:{env:{KINAN_LANG:language}}, Response,
   require:id=>{
    if(id in modules)return modules[id];
    if(id==='../electron/main.js'){
     assert.equal(typeof clipboard.readText,'function','quiet fixture installed before main');
     assert.equal(typeof service.createServiceFetch,'function','fetch stub installed before main');
     trace.push(['main']);return {};
    }
    assert(['./capture-quiet-env.js','./editor-runtime-startup.js'].includes(id),id);
    return load(id);
   }
  },{filename:file});
  return module.exports;
 }
 load(entry);
 assert.deepEqual(trace,[
  ['switch','disable-features','CalculateNativeWinOcclusion'],
  ['switch','disable-renderer-backgrounding'],['switch','disable-backgrounding-occluded-windows'],
  ['temp',path.join('/test-startup',prefix)],
  ['mkdir',path.join(root,'profile'),true],['mkdir',path.join(root,'downloads'),true],
  ['path','userData',path.join(root,'profile')],['path','downloads',path.join(root,'downloads')],
  ['switch','disable-gpu'],['switch','host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1'],
  ['seed',path.join(root,'profile','kinan-data.json'),{language,startupMode:'home',newTabMode:'kinan',captureAfter:'save'}],
  ['main'],['ready']
 ]);
 const response=await service.createServiceFetch()();
 assert.equal(response.status,503);
 assert.equal(await response.text(),'{}');
}
(async()=>{
 await verify('editor-modifiers-runtime.js','kinan-editor-mods-','ar');
 await verify('editor-resize-modifiers-runtime.js','kinan-editor-resize-','en');
 console.log('PASS editor runtime startup profile, switches, quiet clipboard and fetch ordering for both entry points');
})().catch(error=>{console.error(error);process.exitCode=1});
