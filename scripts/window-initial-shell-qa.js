'use strict';
const assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs'),path=require('node:path');
const {EventEmitter}=require('node:events');
const source=fs.readFileSync(path.join(__dirname,'../electron/window-controller.js'),'utf8');
const entry=source.slice(source.indexOf('function createWindow('),source.indexOf('// A saved language'));
async function check(mode){
 let next=0,closed=0,error;
 class Window extends EventEmitter{
  id=++next;
  contentView={setBackgroundColor(){},addChildView(){}};
  isDestroyed(){return !!this.dead}
  destroy(){this.dead=true;this.emit('closed')}
  setMenuBarVisibility(){}
  setAppDetails(){throw Error('fixture')}
 }
 class View{
  webContents=Object.assign(new EventEmitter(),{
   isDestroyed:()=>false,close:()=>closed++,setWindowOpenHandler(){},
   reload(){throw Error('fixture')},
   loadFile(){
    if(mode==='timeout')return new Promise(()=>{});
    if(mode==='sync')throw Object.assign(Error('fixture'),{code:'ENOENT'});
    return Promise.reject(Error('fixture'));
   }
  });
  setBackgroundColor(){}
 }
 const lifecycle={remainingRestores:1,sessionReady:false},profiles=new Map(),disposed=[],released=[],errors=[];
 let thumbnailWindows=0;
 const prepareThumbnail=()=>assert.fail('initial shell failure never captures a thumbnail');
 let deadline;
 const warnings=[];
 const context={fileErrorCode:require('../electron/error-log.js').fileErrorCode,queueMicrotask,
  console:{warn:(...args)=>warnings.push(args)},appDetails:()=>({}),launcherPath:()=> 'fixture',
  BrowserWindow:Window,WebContentsView:View,lifecycle,profiles,path,__dirname,process:{platform:"win32",versions:{}},
  require(name){assert.equal(name,'./window-thumbnail.js');return win=>{assert(win instanceof Window);thumbnailWindows++;return prepareThumbnail}},
  HOME:'home',WINDOW_MIN:{},windowTitle:()=>'',windowBackground:()=>'',app:{isPackaged:true},session:{defaultSession:{setUserAgent(){}}},
  browserUserAgent:'test',normalizeClientHints(){},trackBacking:()=>({}),setTimeout(fn){deadline=fn;return {}},clearTimeout(){},
  services:{disposeWindow:id=>{disposed.push(id);return Promise.reject(Error('fixture'))}},harkServices:new Map(),errorLog:{write:(...args)=>{if(args[0]==='shell-initial-load')error=args;else errors.push(args)}},
  releasePage:(_p,t,{force})=>{assert.equal(force,true);if(t.id===1)throw Error('fixture cleanup failure');released.push(t.id)},
  scheduleSessionSave:()=>assert.fail('failed restoration must not replace the checkpoint')};
 const create=vm.runInNewContext(entry+';createWindow',context);
 const p=create(false,'home',{tabs:[]},null,{startupRestore:true});
 assert.equal(profiles.size,1);
 assert.equal(thumbnailWindows,1);
 assert.equal(p.prepareThumbnail,prepareThumbnail);
 p.tabs.push({id:1},{id:2});
 p.ui.webContents.emit('render-process-gone',null,{reason:'crashed',exitCode:1});
 assert.deepEqual(warnings,[['setAppDetails failed:','UNKNOWN'],['Shell reload failed:','UNKNOWN']]);
 if(mode==='timeout')deadline();
 await new Promise(setImmediate);
 assert.equal(profiles.size,0);
 assert.deepEqual(disposed,[p.win.id]);
 assert.equal(closed,1);
 assert.deepEqual(released,[2]);
 assert.deepEqual(errors,[['shell-renderer-gone','crashed',1],['window-cleanup','UNKNOWN'],['window-cleanup','UNKNOWN']]);
 assert.deepEqual(error,['shell-initial-load',mode==='timeout'?'shell-load-timeout':mode==='sync'?'ENOENT':'UNKNOWN']);
 assert.equal(lifecycle.remainingRestores,0);
 assert.equal(lifecycle.restoreFailed,true);
 assert.equal(lifecycle.sessionReady,false);
 console.log(mode,'PASS initial shell failure drains its restore slot, disposes the window, and preserves the checkpoint');
}
(async()=>{for(const mode of ["sync","async","timeout"])await check(mode)})().catch(error=>{console.error(error);process.exitCode=1});
