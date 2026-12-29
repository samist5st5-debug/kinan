'use strict';
let language='ar',updating=false;
const tr=key=>KINAN_I18N.t(language,key),list=document.getElementById('list'),message=document.getElementById('message');
const act=(name,data)=>window.floating.action(name,data);
// Row actions: the shared expanding row actions (KinanMotion.action), kept on screen over the row end like the main
// downloads list; the pointed or focused one grows to icon + label over the name, so the row never reflows.
function actionGroup(list){
 const group=document.createElement('div');group.className='actions km-actions km-over km-keep';
 group.innerHTML=list.map(([icon,key])=>KinanMotion.action({label:tr(key),name:icon})).join('');
 [...group.children].forEach((b,i)=>{const [,,fn,failKey='kxFloatingFailed']=list[i];b.onclick=async()=>{b.disabled=true;try{if(!await fn())message.textContent=tr(failKey);await update()}catch{message.textContent=tr(failKey)}finally{b.disabled=false}}});
 return group;
}
// Puts a row's part at its place (name, text, progress, buttons) only when it is not there: appending every part on
// every tick moved them around each second (the text and bar jumped below the buttons on the second tick).
function place(row,node,after){const at=after?after.nextSibling:row.firstChild;if(node!==at)row.insertBefore(node,at)}
// A file moved or deleted since it finished says so, not the generic error.
// Drag-out works like the main downloads list: only a finished, unflagged file's name starts a drag; main starts the
// file drag from this window (download-drag) and answers false for a file moved or deleted (told here). A click right
// after a drag is ignored for 600 ms, so letting go of the name does not open the file.
let dragClickSuppressedUntil=0;
async function dragFile(event,id){event.preventDefault();dragClickSuppressedUntil=Date.now()+600;try{if(await act('download-drag',{id})!==true)message.textContent=tr('downloadDragFailed')}catch{message.textContent=tr('downloadDragFailed')}}
async function openFile(id){if(Date.now()<dragClickSuppressedUntil)return;try{if(!await act('download-open-file',{id}))message.textContent=tr('downloadOpenFailed')}catch{message.textContent=tr('downloadOpenFailed')}}
// Glassline rows (2026-12-16). Human sizes in the interface language: bytes under 1 KB, then KB, MB and GB (a 512-byte
// file no longer reads «0.0 MB»); one decimal under 10 of a unit.
const unit=(key,count)=>tr(key).replace('{count}',count);
function formatSize(bytes){
 const n=Math.max(0,Number(bytes)||0),step=(v,key)=>unit(key,v<10?String(Math.round(v*10)/10):String(Math.round(v)));
 if(n<1024)return unit('unitBytes',String(Math.round(n)));
 if(n<1048576)return step(n/1024,'unitKB');
 if(n<1073741824)return step(n/1048576,'unitMB');
 return step(n/1073741824,'unitGB');
}
// The row's type tile (floating-downloads.css draws it from data-kind), from the file's extension.
const KINDS=[['image',/^(jpe?g|png|gif|webp|avif|bmp|svg|ico|heic|tiff?)$/],['pdf',/^pdf$/],['archive',/^(zip|rar|7z|tar|gz|tgz|bz2|xz|zst|iso)$/],
 ['video',/^(mp4|mkv|webm|mov|avi|m4v|wmv)$/],['audio',/^(mp3|wav|ogg|m4a|flac|aac|opus|wma)$/],['doc',/^(txt|md|csv|json|docx?|rtf|odt|xlsx?|ods|pptx?|odp|epub)$/]];
function fileKind(filename){const ext=(/\.([a-z0-9]{1,5})$/i.exec(filename)||[])[1]?.toLowerCase()||'';return (KINDS.find(([,re])=>re.test(ext))||['other'])[0]}
// The card hugs its rows: it asks main for its content's height (main keeps it between 120px and its opening height).
let fitted=0;
function fitHeight(){
 const header=document.querySelector('header'),cs=getComputedStyle(document.body);
 const want=Math.ceil(header.offsetHeight+list.scrollHeight+(message.textContent?message.offsetHeight:0)+(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0));
 if(Math.abs(want-fitted)<2)return;fitted=want;void act('surface-fit',{height:want}).catch(()=>{});
}
async function update(){
 if(updating)return;updating=true;
 try{
  const state=await act('downloads-state');if(!state||!Array.isArray(state.items))return;
  language=state.language==='en'?'en':'ar';document.documentElement.lang=language;document.documentElement.dir=KINAN_I18N.dir(language);
  document.getElementById('title').textContent=tr('downloads');
  for(const [id,key] of [['folder','kxFloatFolder'],['close','close']]){const b=document.getElementById(id);b.title=tr(key);b.setAttribute('aria-label',tr(key))}
  const existing=new Map([...list.querySelectorAll('.item')].map(row=>[row.dataset.id,row]));
  list.querySelector('.empty')?.remove();let index=0;
  for(const item of state.items){
   const row=existing.get(String(item.id))||document.createElement('article');existing.delete(String(item.id));row.className='item km-row';row.dataset.id=String(item.id);
   const filename=String(item.filename||'');row.dataset.kind=fileKind(filename);
   // The file name is its own bidi island (dir=auto), so «1.jpg» never reads «jpg.1» in an Arabic list and «واتساب.jpg» reads right to left.
   const name=row.querySelector('.name')||document.createElement('strong');name.className='name';name.dir='auto';
   let label=name.querySelector('bdi');if(!label){label=document.createElement('bdi');label.dir='auto';name.replaceChildren(label)}
   if(label.textContent!==filename)label.textContent=filename;if(!name.parentNode)row.append(name);
   // A finished file opens when its name is clicked, like the main browser's download list.
   const blocked=['scanning','threat','missing'].includes(item.scan)||!!item.scanRequired&&item.scan!=='clean',done=item.status==='completed'&&!blocked;
   const reason=item.scan==='threat'?tr(item.removed?'downloadScanThreat':'downloadScanThreatKept')+(item.threat?' ('+item.threat+')':''):blocked?tr(item.scan==='scanning'?'downloadScanBusy':item.scan==='missing'?'downloadScanMissing':'downloadScanNone'):'';
   name.classList.toggle('openable',done);name.title=blocked?reason:done?tr('kxFloatOpen')+' · '+filename:filename;
   if(done){name.tabIndex=0;name.setAttribute('role','button')}else{name.removeAttribute('tabindex');name.removeAttribute('role')}
   const draggable=done;name.draggable=draggable;name.classList.toggle('draggable',draggable);name.ondragstart=draggable?e=>{void dragFile(e,String(item.id))}:e=>e.preventDefault();
   name.onclick=done?()=>openFile(item.id):null;name.onkeydown=done?e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openFile(item.id)}}:null;
   const info=row.querySelector('small')||document.createElement('small');const received=Math.max(0,Number(item.received)||0),total=Math.max(0,Number(item.total)||0),moving=['progressing','paused'].includes(item.status);
   const amount=moving&&total>0?formatSize(received)+' / '+formatSize(total):formatSize(done&&total?total:received);
   const infoText=blocked?reason:item.status==='interrupted'&&item.resumeInvalid?tr('downloadResumeInvalid'):tr('kxFloatDownload_'+(['completed','progressing','paused','interrupted','cancelled','queued'].includes(item.status)?item.status:'unknown'))+' · '+amount+(['unavailable','disabled'].includes(item.scan)?' · '+tr('downloadScanNone'):'');if(info.textContent!==infoText)info.textContent=infoText;place(row,info,name);
   if(['progressing','paused'].includes(item.status)){
    // the browser's one progress bar (KinanMotion.progress): it rolls on the settle curve from the reading edge
    const percent=item.total>0?Math.min(100,Math.floor((Number(item.received)||0)/item.total*100)):-1,label=tr('kxFloatDownload_'+item.status);
    let progress=row.querySelector('.km-progress');if(!progress){row.insertAdjacentHTML('beforeend',KinanMotion.progress(-1,{label}));progress=row.lastElementChild}KinanMotion.setProgress(progress,percent);place(row,progress,info);
   }else row.querySelector('.km-progress')?.remove();
   let actions=row.querySelector('.actions');const key=item.status+':'+item.scan+':'+blocked+':'+!!item.canResume+':'+!!item.resumeInvalid+':'+language;
   if(!actions||actions.dataset.key!==key){
   const oldIndex=actions?[...actions.children].indexOf(document.activeElement):-1;
   const previous=actions,acts=[];
   if(done){
    acts.push(['open-external','kxFloatOpen',()=>act('download-open-file',{id:item.id}),'downloadOpenFailed'],['folder','kxFloatShowInFolder',()=>act('download-open',{id:item.id}),'downloadOpenFailed']);
   }else if(!blocked&&item.status==='interrupted'&&item.resumeInvalid){
    acts.push(['reload','downloadRetry',()=>act('download-retry',{id:item.id})]);
   }else if(!blocked&&['progressing','paused','interrupted','queued'].includes(item.status)){
    if(item.status==='progressing')acts.push(['pause','kxFloatPause',()=>act('download-control',{id:item.id,action:'pause'})]);
    else if(item.canResume)acts.push(['play','kxFloatResume',()=>act('download-control',{id:item.id,action:'resume'})]);
    acts.push(['close','cancel',()=>act('download-control',{id:item.id,action:'cancel'})]);
   }
   actions=actionGroup(acts);actions.dataset.key=key;row.style.setProperty('--km-n',String(acts.length));
   if(previous)previous.replaceWith(actions);else row.append(actions);
   if(oldIndex>=0)actions.children[Math.min(oldIndex,actions.children.length-1)]?.focus({preventScroll:true});
   }
   place(row,actions,row.querySelector('.km-progress')||info);
   if(list.children[index]!==row)list.insertBefore(row,list.children[index]||null);index++;
  }
  for(const row of existing.values())row.remove();
  // The active file is the reference's white pill: the first one still downloading, otherwise the newest (the list's first).
  const rows=[...list.querySelectorAll('.item')],busyIndex=state.items.findIndex(x=>['progressing','paused','queued'].includes(x.status)),active=rows[busyIndex>=0?busyIndex:0];
  for(const row of rows)row.classList.toggle('active',row===active);
  if(!state.items.length){
   const empty=document.createElement('div'),tile=document.createElement('span'),text=document.createElement('strong'),hint=document.createElement('span');
   empty.className='empty';tile.className='tile';tile.setAttribute('aria-hidden','true');{const glyph=document.createElement('i');glyph.dataset.icon='download';tile.append(glyph);KinanIcons.mount(tile)}text.textContent=tr('kxFloatEmpty');hint.textContent=tr('kxFloatEmptyHint');
   empty.append(tile,text,hint);list.replaceChildren(empty);
  }
  fitHeight();
 }catch{message.textContent=tr('kxFloatingFailed')}finally{updating=false}
}
document.getElementById('close').onclick=()=>act('downloads-close');
document.getElementById('folder').onclick=()=>act('downloads-folder');
for(const [id,icon,key] of [['close','close','close'],['folder','folder','kxFloatFolder']]){const b=document.getElementById(id);b.innerHTML=KinanIcons.svg(icon);b.setAttribute('aria-label',tr(key));b.title=tr(key)}
document.addEventListener('keydown',e=>{if(e.key==='Escape')void act('downloads-close')});
const timer=setInterval(update,1000);window.addEventListener('unload',()=>clearInterval(timer),{once:true});void update();
