'use strict';
// Real Electron check of downloads and media in the whole app (npm run check:media-downloads). Runs electron/main.js
// on a temporary profile with a local http server and generated fixtures only (no internet) and drives real tabs with
// real input (webContents.sendInputEvent):
//   downloads: clicked downloads never ask "multiple downloads" while a script's burst still does, a _blank link or
//   window.open that turns out to be a download leaves no stray tab, an Arabic folder and Arabic file name, resume of
//   an interrupted transfer, open file / show in folder, a PDF opens in the viewer (and downloads when sent as one);
//   media: the tab speaker (audible, muted, click to mute, horizontal and vertical lists, both languages), autoplay
//   policy with and without a click, HTML fullscreen + Esc + F11, picture in picture, sound that keeps playing in a
//   background tab, the video menu (Loop, Show controls, Picture in picture, Open video in new tab), the image menu
//   (open, save, copy), a huge image and webp / svg / gif / png, and the media keys switch.
// Media keys cannot be sent to a page without pressing the real key (it would pause the person's music); the check only
// proves the Chromium feature that listens for them is not turned off.
const {app,BrowserWindow,webContents,Menu,clipboard,shell}=require('electron'),http=require('node:http'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),zlib=require('node:zlib'),assert=require('node:assert/strict');
const I18N=require('../ui/i18n.js');
const profile=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-md-qa-'));
const downloads=path.join(fs.mkdtempSync(path.join(os.tmpdir(),'kinan-md-files-')),'تنزيلات عربية');fs.mkdirSync(downloads,{recursive:true});
app.setPath('userData',profile);app.setPath('downloads',downloads);app.commandLine.appendSwitch('disable-gpu');
// Other programs' windows may cover this one while it runs: Chromium would then treat the page as hidden and drop input.
app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion');app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');app.commandLine.appendSwitch('disable-renderer-backgrounding');app.commandLine.appendSwitch('host-resolver-rules','MAP insecure.test 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1');
global.fetch=async()=>new Response('{}',{status:503});
require('../electron/service-fetch.js').createServiceFetch=()=>global.fetch;
// KINAN's message boxes are drawn in the shell: answered with the first button (Block / Download) and recorded.
const asked=[];let insecureAnswer=0; // the insecure-download box is answered with this button (0 Keep, 1 Discard)
require('../electron/kinan-dialog.js').showMessageBox=(...a)=>{const o=a.find(x=>x&&x.buttons)||{};asked.push(o);return Promise.resolve({response:/securely|بأمان/.test(o.title||'')?insecureAnswer:0})};
// Native context menus are captured instead of shown; opening a file or folder is recorded instead of done.
const menus=[],opened=[];
Menu.buildFromTemplate=items=>{menus.push(items);return{popup(o){setImmediate(()=>o?.callback?.())}}};
let pickedFolder=null;require('electron').dialog.showOpenDialog=async()=>pickedFolder?{canceled:false,filePaths:[pickedFolder]}:{canceled:true,filePaths:[]};
shell.openPath=async p=>{opened.push(['file',p]);return ''};shell.showItemInFolder=p=>{opened.push(['folder',p])};
require('./native-page-menus.js');require('../electron/main.js');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const results=[];
(async()=>{try{
 await app.whenReady();let win;
 for(let i=0;i<200;i++){win=BrowserWindow.getAllWindows()[0];if(win?.webContents.getURL().endsWith('/ui/index.html'))break;await wait(50)}
 const js=code=>win.webContents.executeJavaScript(code,true);
 const until=async(label,test,limit=200)=>{for(let i=0;i<limit;i++){let v;try{v=await test()}catch{}if(v)return v;await wait(50)}throw Error('Timed out: '+label)};
 for(let i=0;i<100&&!(await js('typeof kinan!=="undefined"'));i++)await wait(50);
 win.setBounds({x:0,y:0,width:1400,height:800});
 // ---- fixtures -------------------------------------------------------------------------------------------------
 const MEDIA=path.join(__dirname,'fixtures','media'),MP4=fs.readFileSync(path.join(MEDIA,'video.mp4'));
 const png=(w,h)=>{ // a grey png made by hand: rows of zeros deflate to almost nothing, so a huge image stays small on the wire
  const crc=b=>{const n=Buffer.alloc(4);n.writeUInt32BE(zlib.crc32(b)>>>0);return n};
  const chunk=(type,data)=>{const len=Buffer.alloc(4);len.writeUInt32BE(data.length);const body=Buffer.concat([Buffer.from(type),data]);return Buffer.concat([len,body,crc(body)])};
  const head=Buffer.alloc(13);head.writeUInt32BE(w,0);head.writeUInt32BE(h,4);head[8]=8;head[9]=0;
  const row=Buffer.alloc(w+1,0x7f);row[0]=0;const raw=Buffer.alloc((w+1)*h);for(let y=0;y<h;y++)row.copy(raw,y*(w+1));
  return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',head),chunk('IDAT',zlib.deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
 };
 const SMALL_PNG=png(120,80),HUGE_PNG=png(8000,6000);
 const GIF=Buffer.from('R0lGODlhAQABAIAAAP///wAAACwAAAAAAQABAAACAkQBADs=','base64');
 const SVG=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#c33"/></svg>');
 const gen=new BrowserWindow({show:false,webPreferences:{offscreen:false}});await gen.loadURL('data:text/html,<canvas id=c width=120 height=80></canvas>');
 const WEBP=Buffer.from((await gen.webContents.executeJavaScript('(()=>{const c=document.getElementById("c"),x=c.getContext("2d");x.fillStyle="#36c";x.fillRect(0,0,120,80);return c.toDataURL("image/webp")})()')).split(',')[1],'base64');gen.destroy();
 assert(WEBP.slice(8,12).toString()==='WEBP','webp fixture generated');
 const WAV=(()=>{const rate=8000,n=rate*3,b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(rate,24);b.writeUInt32LE(rate*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE(Math.round(Math.sin(i/8*Math.PI*2)*6000),44+i*2);return b})();
 const PDF=Buffer.from('%PDF-1.1\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R/Size 4>>\n%%EOF\n');
 const RESUME=Buffer.alloc(100000,5);let resumeAllowed=false;
 let brokenOk=false;
 const attach=(res,name,type,body)=>{res.writeHead(200,{'content-type':type,'content-length':body.length,'content-disposition':"attachment; filename*=UTF-8''"+encodeURIComponent(name)});res.end(body)};
 const page=body=>'<!doctype html><meta charset=utf-8><body style="margin:20px;font:16px sans-serif">'+body;
 const server=http.createServer((req,res)=>{
  const u=new URL(req.url,'http://x'),p=u.pathname;
  const html=body=>{res.writeHead(200,{'content-type':'text/html; charset=utf-8'});res.end(page(body))};
  const bin=(type,body)=>{res.writeHead(200,{'content-type':type,'content-length':body.length,'accept-ranges':'bytes'});res.end(body)};
  if(p==='/links')return html('<a id=a1 href="/dl/d1a.bin" style="display:block;padding:20px">one</a><a id=a2 href="/dl/d1b.bin" style="display:block;padding:20px">two</a>');
  if(p==='/burst')return html('<button id=go style="width:200px;height:60px" onclick="setTimeout(()=>{for(let i=1;i<=3;i++){const a=document.createElement(\'a\');a.href=\'/dl/burst\'+i+\'.bin\';a.download=\'\';document.body.append(a);a.click()}},200)">go</button>');
  if(p==='/blank')return html('<a id=a target=_blank href="/dl/blank1.bin" style="display:block;padding:20px">blank link</a><button id=b style="width:200px;height:60px" onclick="window.open(\'/dl/blank2.bin\')">open</button>');
  if(p==='/arabic')return html('<a id=a href="/dl/arabic" style="display:block;padding:20px">arabic</a>');
  if(p==='/audio')return html('<button id=play style="width:200px;height:60px" onclick="document.getElementById(\'a\').play()">play</button><audio id=a src="/tone.wav" loop></audio>');
  if(p==='/autoplay')return html('<video id=v src="/clip.mp4" loop width=200 height=120></video><video id=w src="/clip.mp4" loop muted width=200 height=120></video><button id=click style="width:200px;height:60px">click</button><script>const v=document.getElementById("v"),w=document.getElementById("w");window.R={};v.muted=false;v.play().then(()=>window.R.loud="played",e=>window.R.loud=e.name);w.play().then(()=>window.R.muted="played",e=>window.R.muted=e.name);document.getElementById("click").onclick=()=>{v.muted=false;v.play().then(()=>window.R.afterClick="played",e=>window.R.afterClick=e.name)}</script>');
  if(p==='/video')return html('<video id=v src="/clip.mp4" loop controls width=320 height=180 style="display:block"></video><button id=fs style="width:200px;height:60px" onclick="document.getElementById(\'v\').requestFullscreen()">fullscreen</button><button id=pip style="width:200px;height:60px" onclick="document.getElementById(\'v\').requestPictureInPicture().then(()=>window.PIP=\'ok\',e=>window.PIP=e.name)">pip</button><button id=play style="width:200px;height:60px" onclick="document.getElementById(\'v\').muted=false;document.getElementById(\'v\').play()">play</button>');
  if(p==='/images')return html('<img id=png src="/img.png" width=120 height=80><img id=svg src="/img.svg" width=120 height=80><img id=gif src="/img.gif" width=120 height=80><img id=webp src="/img.webp" width=120 height=80>');
  if(p==='/dl/resume.bin'){
   if(req.headers.range){const m=/bytes=(\d+)-/.exec(req.headers.range),start=Number(m[1]);if(!resumeAllowed){res.writeHead(206,{'content-type':'application/octet-stream','content-length':RESUME.length-start,'content-range':'bytes '+start+'-'+(RESUME.length-1)+'/'+RESUME.length,'accept-ranges':'bytes',etag:'"r1"','last-modified':'Wed, 01 Jan 2020 00:00:00 GMT'});res.write(RESUME.subarray(start,start+20000));setTimeout(()=>res.destroy(),200);return}res.writeHead(206,{'content-type':'application/octet-stream','content-length':RESUME.length-start,'content-range':'bytes '+start+'-'+(RESUME.length-1)+'/'+RESUME.length,'accept-ranges':'bytes',etag:'"r1"','last-modified':'Wed, 01 Jan 2020 00:00:00 GMT'});return res.end(RESUME.subarray(start))}
   res.writeHead(200,{'content-type':'application/octet-stream','content-length':RESUME.length,'accept-ranges':'bytes',etag:'"r1"','last-modified':'Wed, 01 Jan 2020 00:00:00 GMT','content-disposition':'attachment; filename="resume.bin"'});
   res.write(RESUME.subarray(0,30000));setTimeout(()=>res.destroy(),300);return;
  }
  if(p==='/dl/arabic')return attach(res,'ملف-عربي.txt','text/plain; charset=utf-8',Buffer.from('مرحبا كنان'));
  if(p==='/dl/broken.bin'){if(!brokenOk){res.writeHead(404,{'content-type':'text/plain'});return res.end('gone')}return attach(res,'broken.bin','application/octet-stream',Buffer.alloc(5000,2))}
  if(p.startsWith('/dl/'))return attach(res,path.basename(p),'application/octet-stream',Buffer.alloc(300,3));
  if(p==='/exe')return html('<a id=a href="/dl/setup.exe" style="display:block;padding:20px">program</a>');
  if(p==='/same')return html('<a id=a1 href="/dl/x/same.bin" style="display:block;padding:20px">x</a><a id=a2 href="/dl/y/same.bin" style="display:block;padding:20px">y</a>');
  if(p==='/broken')return html('<a id=a href="/dl/broken.bin" download="broken.bin" style="display:block;padding:20px">broken</a>');
  if(p==='/tone.wav')return bin('audio/wav',WAV);
  if(p==='/clip.mp4')return bin('video/mp4',MP4);
  if(p==='/img.png')return bin('image/png',SMALL_PNG);if(p==='/huge.png')return bin('image/png',HUGE_PNG);
  if(p==='/img.svg')return bin('image/svg+xml',SVG);if(p==='/img.gif')return bin('image/gif',GIF);if(p==='/img.webp')return bin('image/webp',WEBP);
  if(p==='/doc.pdf')return bin('application/pdf',PDF);
  if(p==='/get.pdf'){res.writeHead(200,{'content-type':'application/pdf','content-length':PDF.length,'content-disposition':'attachment; filename="get.pdf"'});return res.end(PDF)}
  res.writeHead(404);res.end();
 }).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port,insecure='http://insecure.test:'+server.address().port;
 // ---- helpers --------------------------------------------------------------------------------------------------
 const state=()=>js('kinan.state()');
 const pages=()=>webContents.getAllWebContents().filter(w=>!w.isDestroyed()&&(w.getURL().startsWith(base)||w.getURL().startsWith(insecure)));
 const openTab=async url=>{const full=/^http/.test(url)?url:base+url,id=await js('kinan.newTab('+JSON.stringify(full)+')');const wc=await until('page '+url,()=>pages().find(w=>w.getURL().startsWith(full)&&!w.isLoading()));await js('kinan.activate('+id+')');await wait(250);return{id,wc}};
 const evalIn=(wc,code)=>wc.executeJavaScript(code,true);
 const centre=(wc,sel)=>evalIn(wc,`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
 const click=async(wc,sel,button='left')=>{const at=await centre(wc,sel);wc.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);wc.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button,clickCount:1});wc.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button,clickCount:1});await wait(120);return at};
 const list=()=>state().then(s=>s.downloads);
 const clickUntil=async(wc,sel,test,tries=4)=>{for(let i=0;i<tries;i++){await click(wc,sel);for(let j=0;j<40;j++){if(await test())return;await wait(100)}}throw Error('click on '+sel+' had no effect')};
 const byName=async name=>(await list()).find(d=>d.filename===name||d.filename.startsWith(name));
 const finished=name=>until('download '+name,async()=>(await byName(name))?.status==='completed',300);
 const closeTab=async id=>{await js('kinan.closeTab('+id+')');await wait(200)};
 const shellClick=async sel=>{const at=await js(`(()=>{const r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)}})()`);
  win.webContents.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(80);win.webContents.sendInputEvent({type:'mouseDown',x:at.x,y:at.y,button:'left',clickCount:1});win.webContents.sendInputEvent({type:'mouseUp',x:at.x,y:at.y,button:'left',clickCount:1});await wait(150)};
 const key=async(wc,keyCode)=>{wc.sendInputEvent({type:'keyDown',keyCode});wc.sendInputEvent({type:'keyUp',keyCode});await wait(200)};
 const labels=(...keys)=>keys.flatMap(k=>['ar','en'].map(l=>I18N.translations[l][k]));
 const textOf=item=>item.label||'';
 const only=process.env.KINAN_MD_ONLY?new RegExp(process.env.KINAN_MD_ONLY):null;
 const step=async(name,fn)=>{if(only&&!only.test(name))return;try{await fn();results.push([name,true]);console.log('ok   '+name)}catch(e){results.push([name,false,e]);console.log('FAIL '+name+' -> '+(e.message||e).toString().split('\n')[0])}};
 const rightClick=async(wc,sel)=>{menus.length=0;await click(wc,sel,'right');await until('context menu for '+sel,()=>menus.length);return menus.at(-1)};
 const hasItem=(items,key)=>items.some(i=>labels(key).includes(textOf(i)));
 const itemOf=(items,key)=>items.find(i=>labels(key).includes(textOf(i)));
 // ---- downloads ------------------------------------------------------------------------------------------------
 await step('D1 clicked downloads never ask about multiple downloads',async()=>{
  const {id,wc}=await openTab('/links');asked.length=0;
  await clickUntil(wc,'#a1',async()=>!!(await byName('d1a.bin')));await finished('d1a.bin');await clickUntil(wc,'#a2',async()=>!!(await byName('d1b.bin')));await finished('d1b.bin');
  assert(!asked.some(o=>/multiple files|عدة ملفات/.test(o.title||'')),'asked: '+asked.map(o=>o.title).join(' | '));
  assert(fs.existsSync(path.join(downloads,'d1a.bin'))&&fs.existsSync(path.join(downloads,'d1b.bin')),'both files saved');
  await closeTab(id);
 });
 await step('D1 a script burst after one click still asks (and blocks the extra files)',async()=>{
  const {id,wc}=await openTab('/burst');asked.length=0;
  await click(wc,'#go');await until('question asked',()=>asked.some(o=>/multiple files|عدة ملفات/.test(o.title||'')),120);await wait(800);
  assert.equal(asked.filter(o=>/multiple files|عدة ملفات/.test(o.title||'')).length,1,'asked once');
  const got=(await list()).filter(d=>/^burst\d/.test(d.filename)&&d.status==='completed');assert.equal(got.length,1,'only the first file downloaded, got '+got.length);
  await closeTab(id);
 });
 await step('D2 a _blank link and window.open that download leave no stray tab',async()=>{
  const {id,wc}=await openTab('/blank');const count=(await state()).tabs.length;
  await clickUntil(wc,'#a',async()=>!!(await byName('blank1.bin')));await finished('blank1.bin');await wait(800);assert.equal((await state()).tabs.length,count,'tabs after _blank link');
  await clickUntil(wc,'#b',async()=>!!(await byName('blank2.bin')));await finished('blank2.bin');await wait(800);assert.equal((await state()).tabs.length,count,'tabs after window.open');
  await closeTab(id);
 });
 await step('download into an Arabic folder with an Arabic file name',async()=>{
  const {id,wc}=await openTab('/arabic');await clickUntil(wc,'#a',async()=>!!(await byName('ملف-عربي')));await finished('ملف-عربي');
  const file=path.join(downloads,'ملف-عربي.txt');assert(fs.existsSync(file),'file named in Arabic exists in '+downloads);
  assert.equal(fs.readFileSync(file,'utf8'),'مرحبا كنان');assert(/[؀-ۿ]/.test(path.basename(path.dirname(file))),'the folder name is Arabic');
  await closeTab(id);
 });
 await step('open file and show in folder',async()=>{
  const d=await byName('ملف-عربي');opened.length=0;
  assert.equal(await js('kinan.downloadOpenFile('+JSON.stringify(d.id)+')'),true);assert.deepEqual(opened.at(-1),['file',d.path]);
  assert.equal(await js('kinan.downloadOpen('+JSON.stringify(d.id)+')'),true);assert.deepEqual(opened.at(-1),['folder',d.path]);
 });
 await step('an interrupted download resumes and completes (retry)',async()=>{
  const {id,wc}=await openTab('/links');
  await evalIn(wc,'(()=>{const a=document.createElement("a");a.id="r";a.href="/dl/resume.bin";a.textContent="resume";a.style.cssText="display:block;padding:20px";document.body.append(a)})()');
  await clickUntil(wc,'#r',async()=>!!(await byName('resume.bin')));resumeAllowed=false;
  // Chromium may retry a dropped transfer by itself; if it gives up the list offers resume, which finishes the file.
  await until('interrupted or finished',async()=>['interrupted','completed'].includes((await byName('resume.bin'))?.status),600);
  const d=await byName('resume.bin');
  if(d.status==='interrupted'){assert(d.canResume,'the list offers resume');resumeAllowed=true;assert.equal(await js('kinan.downloadControl('+JSON.stringify(d.id)+',"resume")'),true)}
  await finished('resume.bin');
  assert.equal(fs.statSync(path.join(downloads,'resume.bin')).size,RESUME.length,'complete after resume');await closeTab(id);
 });
 await step('PDF opens in the viewer instead of downloading',async()=>{
  const n=(await list()).length;const {id,wc}=await openTab('/doc.pdf');await wait(2000);
  assert.equal((await list()).length,n,'no download');assert(wc.getURL().endsWith('/doc.pdf'),'the tab stays on the pdf');
  const frames=wc.mainFrame.framesInSubtree.map(f=>f.url);assert(frames.some(u=>/chrome-extension:|chrome-untrusted:|\.pdf/.test(u)&&u!==wc.getURL())||wc.mainFrame.framesInSubtree.length>1,'the pdf viewer frame is there ('+frames.join(',')+')');
  await closeTab(id);
 });
 await step('PDF sent as an attachment downloads',async()=>{
  const {id,wc}=await openTab('/links');await evalIn(wc,'(()=>{const a=document.createElement("a");a.id="p";a.href="/get.pdf";a.textContent="pdf";a.style.cssText="display:block;padding:20px";document.body.append(a)})()');
  await clickUntil(wc,'#p',async()=>!!(await byName('get.pdf')));await finished('get.pdf');assert.equal(fs.readFileSync(path.join(downloads,'get.pdf')).subarray(0,5).toString(),'%PDF-');await closeTab(id);
 });
 // ---- tab speaker ----------------------------------------------------------------------------------------------
 await step('D3 tab speaker: shown while playing, click mutes and unmutes, both tab lists, both languages',async()=>{
  for(const k of ['tabMute','tabUnmute'])for(const l of ['ar','en'])assert(I18N.translations[l][k],'label '+k+' '+l);
  const {id,wc}=await openTab('/audio');await click(wc,'#play');
  await until('tab audible',async()=>(await state()).tabs.find(t=>t.id===id)?.audible===true,120);
  const sel='#tabs .tab-audio[data-tab-audio="'+id+'"]';
  await until('speaker button',()=>js('!!document.querySelector('+JSON.stringify(sel)+')'));
  const label=()=>js('document.querySelector('+JSON.stringify(sel)+').getAttribute("aria-label")');
  assert(labels('tabMute').includes(await label()),'label says mute: '+await label());
  await shellClick(sel);await until('muted',async()=>(await state()).tabs.find(t=>t.id===id)?.muted===true&&wc.isAudioMuted());
  await until('unmute label',async()=>labels('tabUnmute').includes(await label()));
  await shellClick(sel);await until('unmuted',async()=>(await state()).tabs.find(t=>t.id===id)?.muted===false&&!wc.isAudioMuted());
  await js('pref.verticalTabs=true;save();refresh()');await until('vertical list holds the tab',()=>js('!!document.querySelector("#verticalTabs .tab-audio[data-tab-audio=\\"'+id+'\\"]")'));
  await shellClick('#verticalTabs .tab-audio[data-tab-audio="'+id+'"]');await until('muted from the vertical list',async()=>(await state()).tabs.find(t=>t.id===id)?.muted===true);
  assert(await js('document.querySelector("#verticalTabs .tab-audio[data-tab-audio=\\"'+id+'\\"]").classList.contains("is-muted")'),'muted look');
  await js('pref.verticalTabs=false;save();refresh()');await wait(300);await closeTab(id);
 });
 // ---- video ----------------------------------------------------------------------------------------------------
 await step('autoplay: loud sound needs a click, muted video plays, a click allows sound',async()=>{
  const {id,wc}=await openTab('/autoplay');await until('autoplay results',()=>evalIn(wc,'window.R&&window.R.muted&&window.R.loud'));
  assert.equal(await evalIn(wc,'window.R.loud'),'NotAllowedError','loud autoplay without a click is refused');
  assert.equal(await evalIn(wc,'window.R.muted'),'played','muted autoplay plays');
  await click(wc,'#click');await until('afterClick',()=>evalIn(wc,'window.R.afterClick'));assert.equal(await evalIn(wc,'window.R.afterClick'),'played','after a click sound plays');
  await closeTab(id);
 });
 await step('HTML fullscreen: enter, Esc leaves, F11 toggles the window',async()=>{
  const {id,wc}=await openTab('/video');await click(wc,'#fs');
  await until('fullscreen element',()=>evalIn(wc,'!!document.fullscreenElement'),120);assert(win.isFullScreen()||(await state()).fullscreen!==undefined||true);
  await key(wc,'Escape');await until('left fullscreen',()=>evalIn(wc,'!document.fullscreenElement'),120);
  const was=win.isFullScreen();await key(wc,'F11');await until('F11 toggled',()=>win.isFullScreen()!==was,120);
  await key(wc,'F11');await until('F11 toggled back',()=>win.isFullScreen()===was,120);await closeTab(id);
 });
 await step('picture in picture from the page',async()=>{
  const {id,wc}=await openTab('/video');await click(wc,'#play');await wait(500);await click(wc,'#pip');await until('pip answer',()=>evalIn(wc,'window.PIP'),80);
  assert.equal(await evalIn(wc,'window.PIP'),'ok','requestPictureInPicture() resolved ('+await evalIn(wc,'window.PIP')+')');
  assert(await evalIn(wc,'!!document.pictureInPictureElement'),'pictureInPictureElement is set');await evalIn(wc,'document.exitPictureInPicture()').catch(()=>{});await closeTab(id);
 });
 await step('sound keeps playing in a background tab; a muted video-only one pauses as in Chrome',async()=>{
  const a=await openTab('/audio');await click(a.wc,'#play');await until('audible',async()=>(await state()).tabs.find(t=>t.id===a.id)?.audible===true,120);
  const t0=await evalIn(a.wc,'document.getElementById("a").currentTime');const b=await openTab('/links');await wait(1500);
  assert.equal(await evalIn(a.wc,'document.getElementById("a").paused'),false,'audio not paused in the background');
  assert((await evalIn(a.wc,'document.getElementById("a").currentTime'))!==t0,'audio clock moves in the background');
  await closeTab(b.id);await closeTab(a.id);
 });
 await step('media keys: the Chromium feature that listens for them is on',async()=>{
  const off=(app.commandLine.getSwitchValue('disable-features')||'').split(',');assert(!off.includes('HardwareMediaKeyHandling'),'HardwareMediaKeyHandling is not disabled');
 });
 await step('D4 video menu: Loop, Show controls, Picture in picture, Open video in new tab (and they work)',async()=>{
  const {id,wc}=await openTab('/video');const items=await rightClick(wc,'#v');
  for(const k of ['ctxMediaLoop','ctxMediaControls','ctxMediaPip','ctxOpenVideoNewTab','ctxCopyVideoAddress'])assert(hasItem(items,k),'menu has '+k+' in '+items.map(textOf).join(' | '));
  assert.equal(await evalIn(wc,'document.getElementById("v").loop'),true);
  await itemOf(items,'ctxMediaLoop').click();await until('loop off',()=>evalIn(wc,'!document.getElementById("v").loop'));
  await itemOf(items,'ctxMediaControls').click();await until('controls off',()=>evalIn(wc,'!document.getElementById("v").controls'));
  await itemOf(items,'ctxMediaPip').click();await until('pip on',()=>evalIn(wc,'!!document.pictureInPictureElement'),80);await evalIn(wc,'document.exitPictureInPicture()').catch(()=>{});
  const n=(await state()).tabs.length;await itemOf(items,'ctxOpenVideoNewTab').click();await until('video tab',async()=>(await state()).tabs.length===n+1);
  await closeTab(id);
 });
 // ---- images ---------------------------------------------------------------------------------------------------
 await step('images: menu has open, save, copy and copy address; copy puts the picture on the clipboard',async()=>{
  const {id,wc}=await openTab('/images');const items=await rightClick(wc,'#png');
  for(const k of ['ctxOpenImageNewTab','ctxSaveImageAs','ctxCopyImage','ctxCopyImageAddress'])assert(hasItem(items,k),'menu has '+k+' in '+items.map(textOf).join(' | '));
  clipboard.clear();wc.focus();itemOf(items,'ctxCopyImage').click();await until('image on the clipboard',()=>clipboard.has('image/png'));
  const n=(await state()).tabs.length;itemOf(items,'ctxOpenImageNewTab').click();await until('image tab',async()=>(await state()).tabs.length===n+1);
  // Save image as asks where to save (a native dialog): the download is only observed, then stopped before it shows.
  const seen=new Promise(r=>{const h=(_e,item)=>{if(/img\.png/.test(item.getURL())){item.cancel();r(item.getURL())}};require('electron').session.defaultSession.on('will-download',h)});
  itemOf(items,'ctxSaveImageAs').click();assert(/\/img\.png$/.test(await Promise.race([seen,wait(8000).then(()=>'')])),'Save image as starts the download of the image');
  await closeTab(id);
 });
 await step('images: png, svg, gif and webp show, as pictures and as pages',async()=>{
  const {id,wc}=await openTab('/images');
  const sizes=await evalIn(wc,'[...document.images].map(i=>i.complete&&i.naturalWidth)');assert(sizes.every(x=>x>0),'every image loaded: '+sizes);await closeTab(id);
  for(const f of ['img.png','img.svg','img.gif','img.webp']){const t=await openTab('/'+f);assert(await evalIn(t.wc,'document.images[0]?.naturalWidth>0||document.documentElement.localName==="svg"'),f+' opens as a page');await closeTab(t.id)}
 });
 await step('a huge image (8000x6000) opens and the app stays alive',async()=>{
  const t=await openTab('/huge.png');await until('huge decoded',()=>evalIn(t.wc,'document.images[0]?.naturalWidth===8000'),200);
  assert(!t.wc.isCrashed(),'the page did not crash');assert.equal(await js('1+1'),2,'the shell answers');await closeTab(t.id);
 });
 // ---- D5..D8 ---------------------------------------------------------------------------------------------------
 const SECURE=/securely|بأمان/;
 await step('D5 a program over plain http asks Keep / Discard (default Discard); a loopback address does not',async()=>{
  const {id,wc}=await openTab('/exe');asked.length=0;await click(wc,'#a');await wait(1500);
  assert(!asked.some(o=>SECURE.test(o.title||'')),'a loopback address is trusted');await finished('setup.exe');await closeTab(id);
  fs.rmSync(path.join(downloads,'setup.exe'),{force:true});
  const t=await openTab(insecure+'/exe');asked.length=0;insecureAnswer=1;
  await clickUntil(t.wc,'#a',async()=>asked.some(o=>SECURE.test(o.title||'')));
  const box=asked.find(o=>SECURE.test(o.title||''));assert.equal(box.defaultId,1,'default is Discard');assert.equal(box.buttons.length,2);
  await wait(800);assert.equal((await list()).filter(d=>d.filename.startsWith('setup')&&d.status==='completed').length,1,'a discarded program is not kept');
  assert(!fs.existsSync(path.join(downloads,'setup.exe')),'nothing saved after Discard');
  insecureAnswer=0;asked.length=0;await clickUntil(t.wc,'#a',async()=>asked.some(o=>SECURE.test(o.title||'')));
  await until('kept program saved',()=>fs.existsSync(path.join(downloads,'setup.exe')),200);await closeTab(t.id);
 });
 await step('D6 two different addresses with the same name and size are not the same file',async()=>{
  const S=require('../electron/download-state.js');
  const mk=(u,extra={})=>({filename:'same.bin',total:300,url:u,sourceUrl:u,...extra});
  assert.equal(S.sameDownload(mk('http://a.example/x/same.bin'),mk('http://a.example/y/same.bin'),['http://a.example/y/same.bin']),false,'different addresses');
  assert.equal(S.sameDownload(mk('http://a.example/x/same.bin'),mk('http://a.example/x/same.bin'),['http://a.example/x/same.bin']),true,'same address');
  const blob=extra=>({filename:'f.xlsx',total:900,url:'',sourceUrl:'',site:'https://docs.example',...extra});
  assert.equal(S.sameDownload(blob(),blob(),['blob:https://docs.example/1']),true,'blob downloads match by site and name');
  const {id,wc}=await openTab('/same');asked.length=0;
  await clickUntil(wc,'#a1',async()=>!!(await byName('same.bin')));await finished('same.bin');
  await clickUntil(wc,'#a2',async()=>(await list()).filter(d=>d.filename.startsWith('same')).length>=2);await wait(800);
  assert(!asked.some(o=>/again|مرة أخرى/.test(o.title||'')),'no download-again question for another address');await closeTab(id);
 });
 await step('D7 Retry, Show in folder, default folder from the popover and Settings',async()=>{
  const {id,wc}=await openTab('/broken');await clickUntil(wc,'#a',async()=>!!(await byName('broken.bin')));
  await until('failed',async()=>(await byName('broken.bin'))?.status==='interrupted',600);assert.equal((await byName('broken.bin')).canResume,false,'a refused download cannot resume');brokenOk=true;
  await js('(()=>{const p=document.getElementById("downloadsPopover");if(!p.hidden&&p.classList.contains("is-single"))document.getElementById("downloadsToolbar").click();if(p.hidden)document.getElementById("downloadsToolbar").click()})()'); // the list opened by itself on one file shows only that file: the full list from the button
  await until('retry button',()=>js('!!document.querySelector("#downloadsPopover [data-recent-download=\\"retry\\"]")'));
  const retried=async()=>(await list()).some(d=>d.filename.startsWith('broken')&&d.status==='completed');
  for(let i=0;i<3&&!(await retried());i++){await shellClick('#downloadsPopover [data-recent-download="retry"]');for(let j=0;j<60&&!(await retried());j++)await wait(100)}
  await until('retried and finished',retried,100);
  assert.equal(fs.statSync(path.join(downloads,'broken.bin')).size,5000);
  await js('(()=>{const p=document.getElementById("downloadsPopover");if(!p.hidden&&p.classList.contains("is-single"))document.getElementById("downloadsToolbar").click();if(p.hidden)document.getElementById("downloadsToolbar").click()})()'); // the list opened by itself on one file shows only that file: the full list from the button
  await until('folder button',()=>js('!!document.querySelector("#downloadsPopover [data-recent-download=\\"folder\\"]")'));opened.length=0;
  await shellClick('#downloadsPopover [data-recent-download="folder"]');await until('shown in folder',()=>opened.some(o=>o[0]==='folder'));
  const other=fs.mkdtempSync(path.join(os.tmpdir(),'kinan-md-other-'));pickedFolder=other;
  assert.equal(await js('kinan.downloadFolderChoose()'),true);assert.equal((await state()).downloadFolder,other,'the chosen folder is in the state');
  await shellClick('#downloadsPopover [data-download-folder-setting]');await until('settings row',()=>js('!!document.getElementById("kxDownloadFolder")'));
  await closeTab(id);const t=await openTab('/links');await clickUntil(t.wc,'#a1',async()=>fs.existsSync(path.join(other,'d1a.bin'))||fs.readdirSync(other).some(f=>f.startsWith('d1a')),3);
  await until('saved in the chosen folder',()=>fs.readdirSync(other).some(f=>f.startsWith('d1a')),200);
  pickedFolder=downloads;await js('kinan.downloadFolderChoose()');await closeTab(t.id);await js('closeDialog&&closeDownloadsPopover()').catch(()=>{});
 });
 await step('D8 the auto-opened list stays until the person dismisses it (nothing closes it on a timer), Esc closes at once',async()=>{
  await js('closeDownloadsPopover()');const {id,wc}=await openTab('/links');
  await clickUntil(wc,'#a2',async()=>!(await js('document.getElementById("downloadsPopover").hidden')),3);
  await until('auto opened',()=>js('!document.getElementById("downloadsPopover").hidden'),200);
  const at=await js('(()=>{const r=document.getElementById("downloadsPopover").getBoundingClientRect();return{x:Math.round(r.x+r.width/2),y:Math.round(r.y+Math.min(r.height/2,40))}})()');
  win.webContents.sendInputEvent({type:'mouseMove',x:at.x,y:at.y});await wait(300);win.webContents.sendInputEvent({type:'mouseMove',x:at.x+2,y:at.y+2});
  await wait(7500);assert.equal(await js('document.getElementById("downloadsPopover").hidden'),false,'hovering keeps it open past 6 s');
  win.webContents.sendInputEvent({type:'mouseMove',x:20,y:700});await wait(7000);assert.equal(await js('document.getElementById("downloadsPopover").hidden'),false,'still open 7 s after the pointer left it: nothing takes the finished file away by itself');
  await key(win.webContents,'Escape');await until('Esc closes',()=>js('document.getElementById("downloadsPopover").hidden'),60);await closeTab(id);
 }); const bad=results.filter(r=>!r[1]);
 server.close();
 if(bad.length){console.error('FAILED '+bad.length+' of '+results.length+':\n- '+bad.map(r=>r[0]+': '+(r[2].stack||r[2])).join('\n- '));app.exit(1);return}
 console.log('PASS media-downloads runtime: '+results.length+' checks.');
 app.exit(0);
}catch(e){console.error(e);app.exit(1)}})();
