'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../electron/hark-controller.js'),'utf8');
const entry=source.slice(source.indexOf('function createHarkView('),source.indexOf('async function toggleHark('));
async function check(aborted){
 const warnings=[],loads=[],resources={signal:{aborted:false},on(){}};
 class View{
  webContents={
   loadFile(file,options){loads.push([path.basename(file),options.query.lang]);return Promise.reject(Error('fixture'))},
   setWindowOpenHandler(){}
  };
  setBackgroundColor(){}
  setVisible(){}
  setMenuBarVisibility(){}
  on(){}
 }
 const context={path,__dirname,WebContentsView:View,BrowserWindow:View,store:{language:'ar'},nativeTheme:{},
  THEME:{saved(){}},HARK:{HARK_URL:'fixture'},harkBackground(){},harkThemeQuery(){return {}},
  harkCardReady:()=>false,harkWebPreferences(){},configureHarkContents:()=>resources,
  harkServiceFor:()=>({service:{ownContents:()=>resources}}),
  screen:{getDisplayMatching:()=>({workArea:{x:0,y:0,height:800}})},showWhenPainted(){},followPage(){},
  loadNetworkPage:()=>Promise.reject(Error('fixture')),console:{warn:(...args)=>warnings.push(args)}};
 const api=vm.runInNewContext(entry+';({ensureHarkCard,popOutHark})',context);
 const p={win:{getBounds(){}}};
 assert.equal(api.ensureHarkCard(p),p.harkCard);
 assert.equal(api.popOutHark(p),true);
 resources.signal.aborted=aborted;
 await new Promise(setImmediate);
 assert.deepEqual(loads,[['hark-card.html','ar']]);
 assert.deepEqual(warnings,aborted?[]:[
  ['Hark frame navigation failed:','FRAME_LOAD_FAILED'],
  ['Hark navigation failed:','NAVIGATION_FAILED'],
  ['Hark navigation failed:','NAVIGATION_FAILED']
 ]);
}
(async()=>{
 await check(false);
 await check(true);
 console.log('PASS Hark frame, panel and popup warnings and cancellation');
})().catch(error=>{console.error(error);process.exitCode=1});
