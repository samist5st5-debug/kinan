'use strict';
// Behavioural colour-policy regression. DWM composition still needs Windows/GPU visual testing.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const root=path.join(__dirname,'..'),source=fs.readFileSync(path.join(root,'electron/window-controller.js'),'utf8');
const THEME=require('../ui/theme-preferences.js');
let minimized=false,destroyed=false;
const painted=[],store={uiPreferences:{theme:'light',dashboardLayout:{look:{accent:'goldenHour',tint:'medium'}}}};
const p={private:false,win:{isDestroyed:()=>destroyed,isMinimized:()=>minimized,
 setBackgroundColor:c=>painted.push(['window',c]),contentView:{setBackgroundColor:c=>painted.push(['view',c])}}};
const context={store,THEME,nativeTheme:{shouldUseDarkColors:false},profiles:new Map([[1,p]])};
vm.createContext(context);
vm.runInContext(source.slice(source.indexOf('function windowBackground('),source.indexOf('// extra.adopt:')),context);
// Blue Hour was folded into Dusk Sky (2026-12-21).
for(const theme of ['light','midnight'])for(const accent of ['goldenHour','meadow','duskSky']){
 store.uiPreferences.theme=theme;store.uiPreferences.dashboardLayout.look.accent=accent;
 const expected=theme==='midnight'?'#0e0e0e':'#f6f6f6';
 for(let cycle=0;cycle<20;cycle++)for(const state of [true,false]){
  minimized=state;context.paintWindowBackgrounds();
  assert.deepEqual(painted.slice(-2),[['window',expected],['view',expected]],'stable backing across state changes');
 }
}
p.private=true;context.paintWindowBackgrounds();assert.equal(painted.at(-1)[1],'#090d14');
destroyed=true;const count=painted.length;context.paintWindowBackgrounds();assert.equal(painted.length,count);
assert(!source.includes("win.on('kinan-will-minimize'")&&!source.includes("win.on('minimize'")&&!source.includes("win.on('restore'"),
 'window lifecycle must not repaint the backing');
const ipc=fs.readFileSync(path.join(root,'electron/window-tabs-ipc.js'),'utf8');
assert(!ipc.includes('kinan-will-minimize'),'minimize must not invalidate the backing before animation');
// Owner 2026-12-12: after its first paint the backing is the window's measured average (electron/window-backing.js).
// A theme change keeps that colour (no jump to the neutral one) and asks for a new measure; minimise state never matters.
destroyed=false;p.private=false;let asked=0;p.backing={current:()=>'#223344'};p.scheduleBacking=()=>{asked++};
for(const state of [true,false,true,false]){minimized=state;context.paintWindowBackgrounds();assert.deepEqual(painted.slice(-2),[['window','#223344'],['view','#223344']],'measured colour kept')}
assert.equal(asked,4,'a theme change asks for a new measure');
delete p.backing;delete p.scheduleBacking;
// The tracker itself: it paints only while the window is on screen and not minimised, and a minimise drops a measure
// that is waiting or in flight without painting anything.
const backing=fs.readFileSync(path.join(root,'electron/window-backing.js'),'utf8');
const onMin=backing.split(/\r?\n/).filter(line=>/'minimize'/.test(line));
assert(onMin.length===1&&!/paint|setBackgroundColor/.test(onMin[0]),'the minimise handler in window-backing.js paints nothing');
assert(!/'restore'/.test(backing),'window-backing.js does nothing on restore');
assert(!source.includes("win.on('minimize'")&&!source.includes("win.on('restore'"),'window-controller.js still does nothing on minimise or restore');
const {trackBacking}=require('../electron/window-backing.js');
function fakeWindow(){
 const handlers={},w={min:false,shown:true,gone:false,paints:[],capture:null,
  isDestroyed:()=>w.gone,isVisible:()=>w.shown,isMinimized:()=>w.min,getContentSize:()=>[64,40],contentView:{children:[]},
  on:(n,f)=>{(handlers[n]=handlers[n]||[]).push(f)},once:(n,f)=>{(handlers[n]=handlers[n]||[]).push(f)},emit:n=>(handlers[n]||[]).forEach(f=>f()),
  webContents:{isDestroyed:()=>false,capturePage:()=>w.capture()}};
 return w;
}
// A 2x2 opaque image of one colour (BGRA), as nativeImage would hand it.
function solid(r,g,b){const img={isEmpty:()=>false,getSize:()=>({width:64,height:40}),crop:()=>img,
 resize:({width,height})=>({toBitmap:()=>{const out=Buffer.alloc(width*height*4);for(let i=0;i<out.length;i+=4){out[i]=b;out[i+1]=g;out[i+2]=r;out[i+3]=255}return out}})};return img}
(async()=>{
 let w=fakeWindow();w.capture=async()=>solid(16,32,48);
 let t=trackBacking(w,{paint:c=>w.paints.push(c),fallback:()=>'#f6f6f6'});
 assert.equal(await t.measure(),'#102030');assert.deepEqual(w.paints,['#102030'],'a settled window is painted its average');
 w.capture=async()=>solid(17,33,49);await t.measure();assert.deepEqual(w.paints,['#102030'],'a colour within 2 of the last is not painted again');
 w.min=true;w.capture=async()=>solid(200,200,200);assert.equal(await t.measure(),null);assert.equal(w.paints.length,1,'never painted while minimised');
 // Waiting measure dropped by a minimise.
 w=fakeWindow();w.capture=async()=>solid(200,10,10);t=trackBacking(w,{paint:c=>w.paints.push(c),fallback:()=>'#f6f6f6'});
 t.schedule(30);w.emit('minimize');w.min=true;await new Promise(r=>setTimeout(r,120));assert.deepEqual(w.paints,[],'a waiting measure is dropped by a minimise');
 // Measure in flight when the minimise starts.
 w=fakeWindow();let release;w.capture=()=>new Promise(r=>{release=()=>r(solid(10,200,10))});t=trackBacking(w,{paint:c=>w.paints.push(c),fallback:()=>'#f6f6f6'});
 const flight=t.measure();await new Promise(r=>setTimeout(r,10));w.emit('minimize');w.min=true;release();await flight;
 assert.deepEqual(w.paints,[],'a measure in flight when the window minimises paints nothing');
 // The measure starts from the neutral colour, never from the colour painted last (no feedback through a clear view).
 w=fakeWindow();w.capture=async()=>null;t=trackBacking(w,{paint:c=>w.paints.push(c),fallback:()=>'#f6f6f6'});
 assert.equal(await t.measure(),null,'nothing captured: nothing painted');assert.deepEqual(w.paints,[]);
 console.log('OK stable native background: 20 policy cycles per theme/accent, private, destroyed windows; measured backing kept on theme change; tracker never paints while minimised or for a measure the minimise interrupted; visual gate pending (Windows).');
})().catch(e=>{console.error('FAIL minimize colour',e.message||e);process.exit(1)});
