'use strict';
// sami (0.9.164): the bar shook while the pointer crossed its icons with a tip showing. A tip that leaves the bars
// raises the shell above the page; every move to the next icon lowered it and raised it again (the native views were
// reordered twice per icon), and the leave Windows sends after a raise looped it while the pointer rested.
// Real mouse input on the shell over a website, vertical and horizontal tabs: one sweep reorders the views at most
// once up and once down, the tip stays on a resting pointer, and the shell goes back down after the pointer leaves.
// Run: npm run check:hint-jitter
const {app,BrowserWindow}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),http=require('node:http'),assert=require('node:assert/strict');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-hint-jitter-'));
app.setPath('userData',profile);app.commandLine.appendSwitch('host-resolver-rules','MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');
fs.writeFileSync(path.join(profile,'kinan-data.json'),JSON.stringify({startupMode:'home',newTabMode:'kinan'}));
require('../electron/service-fetch.js').createServiceFetch=()=>async()=>new Response('{}',{status:503});
const server=http.createServer((req,res)=>{res.setHeader('content-type','text/html');res.end('<!doctype html><title>Blue</title><body style="margin:0;background:#2563eb;height:100vh">')}).listen(0,'127.0.0.1');
require('../electron/main.js');
let win;
const pause=ms=>new Promise(r=>setTimeout(r,ms)),js=code=>win.webContents.executeJavaScript(code,true);
async function until(label,fn,ms=12000){const end=Date.now()+ms;while(Date.now()<end){try{if(await fn())return}catch{}await pause(40)}throw Error('Timeout: '+label)}
const move=p=>win.webContents.sendInputEvent({type:'mouseMove',x:p.x,y:p.y});
const deadline=setTimeout(()=>{console.error('FAIL hint jitter deadline');app.exit(1)},90000);
(async()=>{try{
 await app.whenReady();
 await until('shell',async()=>{win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().endsWith('/ui/index.html'));return win&&await js('typeof browser!=="undefined"&&!!browser.activeId')});
 win.unmaximize();win.setBounds({x:0,y:0,width:1280,height:800});win.show();win.focus();await pause(800);
 await js('document.getElementById("kinanSetup")?.remove();pref.bookmarkBarVisible=false;pref.showHints=true;save();kex.refresh();renderBrowser();overlay();true');
 await js(`kinan.state().then(s=>kinan.navigate(s.activeId,'http://127.0.0.1:${server.address().port}/'))`);
 await until('page',()=>js('browser.tabs[0].title==="Blue"'));
 let moves=[];const cv=win.contentView,add=cv.addChildView.bind(cv);
 cv.addChildView=(view,index)=>{if(view?.webContents===win.webContents)moves.push(index===0?'down':'up');return index===undefined?add(view):add(view,index)};
 const failures=[];
 for(const vertical of [true,false]){
  const name=vertical?'vertical':'horizontal';
  await js(`pref.verticalTabs=${vertical};save();kex.refresh();renderBrowser();true`);await pause(900);
  const icons=await js(`['mainmenu','downloadsToolbar','privateToolbar','addons','canvasToolbar','back','forward','reload'].map(id=>{const b=document.getElementById(id),r=b&&b.getBoundingClientRect();return r&&r.width?{id,x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}:null}).filter(Boolean)`);
  move({x:600,y:500});await pause(700);moves=[];
  for(const icon of icons){move({x:icon.x-3,y:icon.y});await pause(30);move(icon);await pause(220)}
  const during=moves.slice();
  const raised=await js(`document.getElementById('kHintTip')?.dataset.beside==='1'`);
  console.log(name+': '+icons.length+' icons, raised above the page='+raised+', shell reorders during the sweep: '+(during.join(',')||'none'));
  if(during.length>(raised?1:0))failures.push(name+': the views were reordered '+during.length+' times during one sweep');
  // Resting: the tip stays, and nothing moves.
  moves=[];const last=icons.at(-1);let shown=0;
  for(let i=0;i<8;i++){await pause(150);if(await js(`(()=>{const t=document.getElementById('kHintTip');return !!t&&!t.hidden})()`))shown++}
  if(shown<8||moves.length)failures.push(name+': resting on '+last.id+' the tip was up '+shown+'/8 and the views moved '+moves.length+' times');
  // A real move off the bar hides it and lowers the shell.
  moves=[];move({x:600,y:500});await pause(900);
  const left=await js(`(()=>{const t=document.getElementById('kHintTip');return{hidden:!t||t.hidden,beside:t?.dataset.beside||''}})()`);
  if(!left.hidden||left.beside||(raised&&moves.at(-1)!=='down'))failures.push(name+': after leaving, tip hidden='+left.hidden+' beside='+left.beside+' reorders='+moves.join(','));
 }
 assert.deepEqual(failures,[]);
 console.log('PASS hint jitter: one raise per sweep over the bar, a steady tip while resting, lowered after leaving.');
 clearTimeout(deadline);server.close();app.exit(0);
}catch(e){console.log('FAIL hint jitter:',e.message||e);clearTimeout(deadline);server.close();app.exit(1)}})();
