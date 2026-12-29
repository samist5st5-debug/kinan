'use strict';
const list=document.getElementById('list'),query=document.getElementById('query'),message=document.getElementById('message');
let language='ar',generation=0,debounce=null;
const tr=key=>KINAN_I18N.t(language,key);
// The card hugs its visits (Glassline, 2026-12-16): it asks main for its content's height, like the downloads card.
let fitted=0;
function fitHeight(){
 const cs=getComputedStyle(document.body),q=getComputedStyle(query);
 const want=Math.ceil(document.querySelector('header').offsetHeight+query.offsetHeight+(parseFloat(q.marginTop)||0)+(parseFloat(q.marginBottom)||0)+list.scrollHeight+(message.textContent?message.offsetHeight:0)+(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0));
 if(Math.abs(want-fitted)<2)return;fitted=want;void floating.action('surface-fit',{height:want}).catch(()=>{});
}
// Refresh the open panel when its oldest visible visit leaves the retention window.
let expiryTimer=null;
function scheduleExpiry(expiresAt){
 clearTimeout(expiryTimer);
 if(!expiresAt)return;
 const delay=Math.min(expiresAt-Date.now(),2147483647);
 expiryTimer=setTimeout(()=>{
  if(Date.now()<expiresAt)return scheduleExpiry(expiresAt);
  list.replaceChildren();
  void update();
 },delay);
}
async function update(){
 const token=++generation;
 try{
  const state=await floating.action('history-state',{query:query.value});if(token!==generation||!state)return;
  scheduleExpiry(state.expiresAt);
  language=state.language==='en'?'en':'ar';document.documentElement.lang=language;document.documentElement.dir=KINAN_I18N.dir(language);
  document.getElementById('title').textContent=tr('history');query.placeholder=tr('historySearch');query.setAttribute('aria-label',tr('historySearch'));
  document.getElementById('close').title=tr('close');document.getElementById('close').setAttribute('aria-label',tr('close'));
  labelClear();
  const fragment=document.createDocumentFragment();
  for(const visit of state.items){
   const row=document.createElement('button');row.type='button';row.className='visit';
   const icon=document.createElement('span');icon.className='icon';icon.textContent=visit.title.slice(0,1);
   if(visit.icon){const img=document.createElement('img');img.src=visit.icon;img.alt='';img.onerror=()=>{img.remove();icon.textContent=visit.title.slice(0,1)};icon.textContent='';icon.append(img)}
   const name=document.createElement('span');name.className='name';name.textContent=visit.title;
   const time=document.createElement('time');time.textContent=Number.isFinite(visit.at)?new Date(visit.at).toLocaleDateString(language==='ar'?'ar-SA-u-ca-gregory':'en-US',{day:'numeric',month:'short',numberingSystem:'latn'}):'';
   row.append(icon,name,time);row.onclick=async()=>{try{if(!await floating.action('history-open',{url:visit.url}))message.textContent=tr('kxFloatingFailed')}catch{message.textContent=tr('kxFloatingFailed')}};fragment.append(row);
  }
  if(!state.items.length){const empty=document.createElement('div'),tile=document.createElement('span'),text=document.createElement('strong');empty.className='empty';tile.className='tile';tile.setAttribute('aria-hidden','true');{const glyph=document.createElement('i');glyph.dataset.icon='history';tile.append(glyph);KinanIcons.mount(tile)}text.textContent=tr('kxFloatHistoryEmpty');empty.append(tile,text);fragment.append(empty)}
  list.replaceChildren(fragment);message.textContent='';fitHeight();
 }catch{if(token===generation)message.textContent=tr('kxFloatingFailed')}
}
KinanIcons.mount(document);document.getElementById('close').onclick=()=>floating.action('history-close');
// Clearing takes two presses: the panel closes when it loses focus, so a confirmation dialog would close it.
const clear=document.getElementById('clear');let armed=null;
function labelClear(){const key=armed?'kxFloatHistoryClearConfirm':'kxFloatHistoryClear';clear.title=tr(key);clear.setAttribute('aria-label',tr(key));clear.classList.toggle('armed',!!armed)}
clear.onclick=async()=>{
 if(!armed){armed=setTimeout(()=>{armed=null;labelClear()},4000);labelClear();message.textContent=tr('kxFloatHistoryClearConfirm');return}
 clearTimeout(armed);armed=null;labelClear();clear.disabled=true;
 try{if(await floating.action('history-clear')){message.textContent='';await update();message.textContent=tr('kxFloatHistoryCleared')}else message.textContent=tr('kxFloatingFailed')}
 catch{message.textContent=tr('kxFloatingFailed')}finally{clear.disabled=false}
};
// The main browser's language changed while the panel is open (main sends floating:state): read the list again in it.
floating.onState(state=>{if(state&&(state.locale==='en'?'en':'ar')!==language)void update()});
query.addEventListener('input',()=>{generation++;clearTimeout(debounce);debounce=setTimeout(update,180)});
document.addEventListener('keydown',e=>{if(e.key==='Escape')void floating.action('history-close')});
window.addEventListener('unload',()=>{generation++;clearTimeout(expiryTimer);clearTimeout(debounce);clearTimeout(armed)},{once:true});void update();query.focus();
