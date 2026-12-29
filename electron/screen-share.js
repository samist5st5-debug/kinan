'use strict';
// Screen sharing for any website that calls getDisplayMedia (Meet, Teams, Zoom, Discord...), the way Chrome does it:
// a picker with the screens, the windows and this window's tabs; nothing is chosen for the person; the answer is asked
// every time and never saved; only the tab in front may ask, right after a click, one picker at a time. Without this
// handler Electron refuses every request without a word.
// The picker is a plain page with no script and no preload: its form submits to an address that is never loaded, and
// the main process reads the choice from that navigation.
const PICK='https://kinan-pick.invalid/';
const STOP='https://kinan-share.invalid/stop';
// A page that does not confirm a stop in this time is reloaded: that always ends the capture.
const STOP_WAIT_MS=1500;
const {shellLook,underBars,lookCss,lookBody,icon}=require('./shell-look.js');
const {escapeHtml}=require('./html-text.js');

function pickerHtml({title,groups,audio,rtl,text,look}){
 let index=0;
 // Icon only, like the shell: the name is a tip drawn by this page's own CSS (it has no script), and the accessible name.
 const named=label=>' data-k-tip="'+escapeHtml(label)+'" aria-label="'+escapeHtml(label)+'"';
 const body=groups.filter(g=>g.items.length).map(g=>'<h2>'+escapeHtml(g.label)+'</h2><div class="grid">'+g.items.map(item=>
  '<label class="card"><input type="radio" name="s" value="'+(index++)+'" required>'+(/^data:image\//.test(item.thumb||'')?'<img alt="" src="'+item.thumb+'">':'<i class="ph">'+icon('globe')+'</i>')+
  '<span dir="auto">'+escapeHtml(item.name)+'</span></label>').join('')+'</div>').join('');
 return '<!doctype html><html dir="'+(rtl?'rtl':'ltr')+'"><head><meta charset="utf-8">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data:; style-src \'unsafe-inline\'; form-action '+PICK+'">'+
  '<title>'+escapeHtml(title)+'</title><style>'+lookCss(look)+
  'body{margin:0;font-size:13px;line-height:1.5;background:var(--surface);color:var(--text)}'+
  'form{display:flex;flex-direction:column;height:100vh;box-sizing:border-box;border:1px solid var(--border)}main{flex:1;overflow:auto;padding:0 16px 12px}'+
  'header{display:flex;align-items:center;gap:10px;padding:8px 10px 4px;-webkit-app-region:drag}h1{flex:1;font-size:14px;font-weight:600;margin:0;padding-inline-start:6px}h2{font-size:12px;font-weight:600;color:var(--muted);margin:12px 0 6px}'+
  '.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px}.card{display:flex;flex-direction:column;gap:6px;padding:8px;border:1px solid var(--border);border-radius:calc(12px * var(--r-k));cursor:pointer;min-width:0}'+
  // hover and press on the shared tones; the chosen one = the legal switch; keyboard focus = the shared tint (never a ring)
  '.card:hover{background:var(--km-hl)}.card:active{background:var(--km-press)}.card:has(:checked){border-color:transparent;background:var(--km-on-bg);color:var(--km-on-ink);box-shadow:var(--km-on-shadow);font-weight:600}'+
  'body:not(.kx-high-contrast) .card:has(:focus-visible){background-image:linear-gradient(var(--km-focus),var(--km-focus))}'+
  '.card input{position:absolute;opacity:0}img,.ph{width:100%;aspect-ratio:16/10;object-fit:contain}.ph{display:grid;place-items:center}span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}'+
  'footer{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 12px;border-top:1px solid var(--border)}.x{-webkit-app-region:no-drag}'+
  '.audio input{position:absolute;opacity:0;width:100%;height:100%;margin:0;cursor:pointer}.audio .ki-volume,.audio:has(:checked) .ki-volume-off{display:none}.audio:has(:checked) .ki-volume{display:block}'+
  'form:not(:has(input[name=s]:checked)) .primary{opacity:.45}</style></head><body class="'+lookBody(look)+'">'+
  '<form action="'+PICK+'" method="get"><header><h1>'+escapeHtml(title)+'</h1><button class="ib x tip-end tip-below" name="do" value="cancel" formnovalidate'+named(text.cancel)+'>'+icon('close')+'</button></header><main>'+body+'</main><footer>'+
  (audio?'<label class="ib audio tip-start" data-k-tip="'+escapeHtml(text.audio)+'"><input type="checkbox" name="a" value="1" aria-label="'+escapeHtml(text.audio)+'">'+icon('volume-off')+icon('volume')+'</label>':'<i></i>')+
  '<button class="ib primary tip-end" name="do" value="share"'+named(text.share)+'>'+icon('upload')+'</button></footer></form></body></html>';
}

// The «sharing your screen» bar, like Chrome's: a small page with no script whose one button is a form.
function barHtml({title,rtl,stop,look}){
 return '<!doctype html><html dir="'+(rtl?'rtl':'ltr')+'"><head><meta charset="utf-8">'+
  '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; form-action '+STOP+'"><title>kinan-sharing</title><style>'+lookCss({...look,hints:false})+
  'body{margin:0;font-size:12.5px;background:var(--surface);color:var(--text);overflow:hidden}form{display:flex;align-items:center;gap:10px;height:100vh;box-sizing:border-box;padding-inline:14px 8px;border:1px solid var(--border);-webkit-app-region:drag}'+
  'i{flex:none;width:8px;height:8px;border-radius:50%;background:var(--accent)}b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-weight:600}button{-webkit-app-region:no-drag}</style></head><body class="'+lookBody(look)+'">'+
  '<form action="'+STOP+'" method="get"><i></i><b>'+escapeHtml(title)+'</b><button class="ib primary stop" aria-label="'+escapeHtml(stop)+'" title="'+escapeHtml(stop)+'">'+icon('close')+'</button></form></body></html>';
}

function createScreenShare({desktopCapturer,BrowserWindow,webContents,dialog,nativeText,language=()=>'ar',resolvePage,screen,isRefusedPage=()=>false,shellContents=()=>null,platform=process.platform}){
 let open=false;
 // The tab in front of a KINAN window, or null: a background tab never asks.
 const frontTab=wc=>{
  const owner=wc&&resolvePage(wc),p=owner?.p,tab=owner?.tab;
  if(!p||!tab||!p.win||p.win.isDestroyed())return null;
  return p.activeId===tab.id||(p.split?.ids||[]).includes(tab.id)?{p,tab}:null;
 };
 // Where a page asking to share lives: the tab in front of a KINAN window, or a visible pop-up or floating-browser
 // window. A background tab, a hidden helper window, KINAN's own pages and Hark never get an answer.
 const surfaceOf=wc=>{
  if(!wc||wc.isDestroyed?.()||isRefusedPage(wc))return null;
  if(resolvePage(wc)){const front=frontTab(wc);return front?{win:front.p.win,p:front.p}:null}
  const win=BrowserWindow.getAllWindows?.().find(w=>!w.isDestroyed()&&w.isVisible()&&(w.webContents===wc||(w.contentView?.children||[]).some(v=>v.webContents===wc)));
  return win?{win,p:null}:null;
 };
 const lookSource=p=>p?.ui?.webContents||shellContents();
 // One bar per sharing page. It is raised by this process when the share is granted, never on the page's word.
 const shares=new Map();
 function endShare(wc){
  const share=shares.get(wc);if(!share)return;shares.delete(wc);clearTimeout(share.timer);
  try{wc.removeListener('did-navigate',share.gone);wc.removeListener('destroyed',share.gone)}catch{}
  if(share.bar&&!share.bar.isDestroyed())share.bar.destroy();
 }
 function stopShare(wc){
  const share=shares.get(wc);if(!share||share.timer)return;
  if(wc.isDestroyed()){endShare(wc);return}
  for(const frame of wc.mainFrame.framesInSubtree){try{frame.send('kinan:share-stop')}catch{}}
  share.timer=setTimeout(()=>{endShare(wc);if(!wc.isDestroyed())wc.reload()},STOP_WAIT_MS);
 }
 async function startShare(wc,site,p){
  endShare(wc);
  const share={bar:null,timer:0,gone:()=>endShare(wc)};shares.set(wc,share);
  wc.once('did-navigate',share.gone);wc.once('destroyed',share.gone);
  const look=lookSource(p)?await shellLook(lookSource(p)):{};
  if(shares.get(wc)!==share)return;
  const area=screen?.getPrimaryDisplay?.().workArea,width=420,height=52;
  const bar=new BrowserWindow({width,height,...(area?{x:Math.round(area.x+(area.width-width)/2),y:area.y+area.height-height-12}:{}),frame:false,resizable:false,minimizable:false,maximizable:false,fullscreenable:false,
   alwaysOnTop:true,skipTaskbar:true,show:false,title:'kinan-sharing',webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'kinan-screen-picker'}});
  share.bar=bar;bar.removeMenu?.();bar.setAlwaysOnTop(true,'screen-saver');
  bar.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  bar.webContents.on('will-navigate',(event,url)=>{event.preventDefault();if(String(url).startsWith(STOP))stopShare(wc)});
  // Closing the bar any other way (Alt+F4) stops the share too: it never keeps running unseen.
  bar.on('close',event=>{if(shares.get(wc)===share){event.preventDefault();stopShare(wc)}});
  const title=String(nativeText('screenShareActive')).split('{site}').join(site).split('{الموقع}').join(site);
  try{await bar.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(barHtml({title,look,rtl:language()!=='en',stop:nativeText('screenShareStop')})));if(!bar.isDestroyed())bar.showInactive()}catch{}
 }
 // The page's own tracks all ended (page-preload.js).
 const pageEnded=wc=>endShare(wc);
 // Electron asks the 'display-capture' permission both for getDisplayMedia and for the old getUserMedia desktop
 // constraint, which would take the whole screen with no picker, and the two cannot be told apart here. So the person
 // is asked every time, before either: nothing ever captures the screen silently. The default button is Block.
 let asking=false;
 async function consent(wc,origin){
  const surface=surfaceOf(wc);
  let site='';try{const url=new URL(origin);if(/^https?:$/.test(url.protocol))site=url.host}catch{}
  if(!surface||!site||asking)return false;
  asking=true;
  const fill=key=>String(nativeText(key)).split('{site}').join(site).split('{الموقع}').join(site);
  try{
   const{response}=await dialog.showMessageBox(surface.win,{type:'question',noLink:true,buttons:[nativeText('permBlock'),nativeText('permAllow')],defaultId:0,cancelId:0,
    title:fill('screenShareTitle'),message:fill('screenShareAsk'),detail:nativeText('screenShareAskDetail')});
   return response===1;
  }catch{return false}
  finally{asking=false}
 }
 const liveTabs=p=>(p.tabs||[]).filter(t=>t.view&&t.view.webContents&&!t.view.webContents.isDestroyed()&&/^https?:/.test(t.view.webContents.getURL()));
 async function choose(request){
  const frame=request.frame;
  if(!frame||!request.videoRequested||!request.userGesture)return null;
  const wc=webContents.fromFrame(frame);
  const surface=surfaceOf(wc);
  if(!surface)return null;
  const p=surface.p,win=surface.win;
  let site='';try{site=new URL(request.securityOrigin||frame.url).host}catch{}
  const sources=await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:240,height:150}});
  const pictured=source=>({name:source.name,thumb:source.thumbnail&&!source.thumbnail.isEmpty()?source.thumbnail.toDataURL():'',source});
  const groups=[
   {label:nativeText('screenShareScreens'),items:sources.filter(s=>s.id.startsWith('screen:')).map(pictured)},
   {label:nativeText('screenShareWindows'),items:sources.filter(s=>s.id.startsWith('window:')).map(pictured)},
   {label:nativeText('screenShareTabs'),items:(p?liveTabs(p):[]).map(t=>({name:t.view.webContents.getTitle()||t.view.webContents.getURL(),thumb:'',contents:t.view.webContents}))},
  ];
  const items=groups.flatMap(g=>g.items);
  if(!items.length||win.isDestroyed())return null;
  const title=String(nativeText('screenShareTitle')).split('{site}').join(site).split('{الموقع}').join(site);
  const look=lookSource(p)?await shellLook(lookSource(p)):{};
  if(win.isDestroyed())return null;
  const html=pickerHtml({title,groups,look,audio:!!request.audioRequested,rtl:language()!=='en',text:{audio:nativeText('screenShareAudio'),cancel:nativeText('cancel'),share:nativeText('screenShareShare')}});
  // A pop-up or the floating browser is too small to hold the picker: it opens centred over it at its own size.
  const picker=new BrowserWindow({parent:win,modal:true,frame:false,...(p?underBars(win,look,760,560):{width:760,height:560,center:true}),minimizable:false,maximizable:false,fullscreenable:false,title,
   webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'kinan-screen-picker'}});
  picker.removeMenu?.();
  return new Promise(resolve=>{
   let done=false;
   const finish=value=>{if(done)return;done=true;if(value)void startShare(wc,site,p);resolve(value);if(!picker.isDestroyed())picker.destroy()};
   picker.on('closed',()=>finish(null));
   picker.webContents.setWindowOpenHandler(()=>({action:'deny'}));
   picker.webContents.on('before-input-event',(event,input)=>{if(input.type==='keyDown'&&input.key==='Escape'){event.preventDefault();finish(null)}});
   picker.webContents.on('will-navigate',(event,url)=>{
    event.preventDefault();
    if(!String(url).startsWith(PICK))return;
    const query=new URL(url).searchParams,chosen=query.get('do')==='share'&&/^\d+$/.test(query.get('s')||'')?items[Number(query.get('s'))]:null;
    if(!chosen)return finish(null);
    const audio=request.audioRequested&&query.get('a')==='1';
    if(chosen.contents){
     if(chosen.contents.isDestroyed())return finish(null);
     return finish({video:chosen.contents.mainFrame,...(audio?{audio:chosen.contents.mainFrame}:{})});
    }
    // The computer's own sound can only be captured on Windows.
    finish({video:chosen.source,...(audio&&platform==='win32'?{audio:'loopback'}:{})});
   });
   picker.loadURL('data:text/html;charset=utf-8,'+encodeURIComponent(html)).catch(()=>finish(null));
  });
 }
 async function answerRequest(request,callback){
  let answer=null;
  if(!open){
   open=true;
   try{answer=await choose(request)}catch{answer=null}
   finally{open=false}
  }
  // An answer with no stream is how Electron refuses; it throws for some request shapes after refusing.
  try{callback(answer||{})}catch{}
 }
 function attach(ses){if(typeof ses?.setDisplayMediaRequestHandler==='function')ses.setDisplayMediaRequestHandler(answerRequest)}
 return{attach,consent,pageEnded,busy:()=>open||shares.size>0,stopAll:()=>{for(const wc of [...shares.keys()])stopShare(wc)}};
}
module.exports={createScreenShare,pickerHtml};
