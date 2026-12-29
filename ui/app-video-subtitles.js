'use strict';
/* Arabic video subtitles (Settings / Add-ons / الترجمة العربية للفيديو). The card is drawn by kinan-experience.js
   (videoSubtitlesSettings); this file fills in the saved values and saves changes through the main process
   (electron/subtitles/video-subtitles-ipc.js). Keys and the OpenSubtitles password are typed here and sent once to be stored
   encrypted; they are never read back, so their boxes stay empty and only say whether one is saved. A private window
   shows the card disabled, since the main process refuses every change from it. */
const KINAN_VIDEO_SUBTITLES=(()=>{
 let state=null,saving=false,message='';
 const supported=()=>typeof api.videoSubtitlesSettings==='function';
 const card=()=>document.querySelector('section[data-kx-addon="videoSubtitles"]');
 const privateWindow=()=>!!browser?.private;
 const {esc}=window.KINAN_TEXT;
 function draw(){
  const section=card();if(!section||!state)return;
  const enabled=section.querySelector('[data-kx-vsub-enabled]');
  if(enabled){enabled.checked=state.enabled!==false;enabled.dispatchEvent(new Event('change',{bubbles:true}))}
  for(const b of section.querySelectorAll('[data-kx-vsub-font]')){const on=b.dataset.kxVsubFont===state.fontSize;b.setAttribute('aria-checked',String(on));b.classList.toggle('selected',on)}
  const bg=section.querySelector('[data-kx-vsub-background]');if(bg)bg.value=String(state.background);
  const audio=section.querySelector('[data-kx-vsub-audio]');if(audio)audio.checked=state.audioSync!==false;
  const order=section.querySelector('[data-kx-vsub-order]');if(order)order.value=(state.providers||[]).join(',');
  const proxy=section.querySelector('[data-kx-vsub-proxy]');if(proxy&&document.activeElement!==proxy)proxy.value=state.proxy||'';
  const setFlags={subdlKey:state.subdlKeySet,osKey:state.osKeySet,osUser:!!state.osUser,osPassword:state.osPasswordSet};
  for(const label of section.querySelectorAll('[data-kx-vsub-state]')){const f=label.dataset.kxVsubState;label.textContent='('+t(setFlags[f]?'vsubKeySet':'vsubKeyNotSet')+')'}
  // The username is not a secret and is shown; keys and the password never are.
  const user=section.querySelector('[data-kx-vsub-secret="osUser"]');if(user&&document.activeElement!==user)user.value=state.osUser||'';
  for(const input of section.querySelectorAll('[data-kx-vsub-secret]'))if(input.dataset.kxVsubSecret!=='osUser'){input.value='';input.placeholder=setFlags[input.dataset.kxVsubSecret]?'••••••••':''}
  const sites=section.querySelector('#kxVsubSites');
  if(sites){
   const off=Object.keys(state.sites||{}).filter(h=>state.sites[h]===false);
   sites.innerHTML=off.length?off.map(h=>'<div class="kx-folder-row"><span dir="ltr">'+esc(h)+'</span><button type="button" data-kx-vsub-site-remove="'+esc(h)+'">'+esc(t('vsubSiteRemove'))+'</button></div>').join(''):'<p class="kx-note">'+esc(t('vsubSitesEmpty'))+'</p>';
  }
  const note=section.querySelector('[data-kx-vsub-message]');if(note)note.textContent=message||(state.encryption===false?t('vsubNoEncryption'):'');
  const disabled=privateWindow();
  for(const node of section.querySelectorAll('input,select,button')){if(node.classList.contains('kx-group-toggle'))continue;node.disabled=disabled||saving&&node.type==='submit'}
 }
 async function load(){
  if(!supported())return null;
  try{state=await api.videoSubtitlesSettings()}catch{state=null}
  return state;
 }
 async function save(patch){
  if(privateWindow()||!supported())return false;
  saving=true;draw();
  try{
   const result=await api.videoSubtitlesSet(patch);
   if(result?.settings)state=result.settings;
   message=result?.ok?t('vsubSaved'):result?.error==='no-encryption'?t('vsubNoEncryption'):t('vsubError');
   return !!result?.ok;
  }catch{message=t('vsubError');return false}
  finally{saving=false;draw()}
 }
 async function mountSettings(){if(!card())return;await load();draw()}
 // Ctrl+F11 (owner's map 2026-12-12): the same «on this site» switch as the chip on the video, for the site in front.
 // With the add-on switched off, Settings › Add-ons opens where it is turned on.
 async function toggleSite(){
  let host='';try{const u=new URL(String(current()?.url||''));if(/^https?:$/.test(u.protocol))host=u.hostname.replace(/^www\./,'').toLowerCase()}catch{}
  if(!supported()||privateWindow()||!host){notice('vsubShortcutUnavailable');return false}
  if(!await load()){notice('vsubError');return false}
  if(state.enabled===false){kex.openSettings('extensions');return false}
  const on=state.sites?.[host]===false;
  if(!await save({site:{host,on}})){notice('vsubError');return false}
  notice(on?'vsubShortcutOn':'vsubShortcutOff');return true;
 }
 document.addEventListener('change',event=>{
  const x=event.target;if(!(x instanceof Element)||!x.closest('section[data-kx-addon="videoSubtitles"]')||!event.isTrusted)return;
  if(x.matches('[data-kx-vsub-enabled]'))void save({enabled:x.checked});
  else if(x.matches('[data-kx-vsub-audio]'))void save({audioSync:x.checked});
  else if(x.matches('[data-kx-vsub-background]'))void save({background:Number(x.value)});
  else if(x.matches('[data-kx-vsub-order]'))void save({providers:String(x.value).split(',')});
 });
 document.addEventListener('click',event=>{
  const x=event.target instanceof Element?event.target.closest('section[data-kx-addon="videoSubtitles"] button'):null;if(!x)return;
  if(x.dataset.kxVsubFont){void save({fontSize:x.dataset.kxVsubFont});return}
  if(x.dataset.kxVsubSiteRemove){void save({siteRemove:x.dataset.kxVsubSiteRemove});return}
  if(x.dataset.kxVsubAction==='clearOffsets'){void save({clearOffsets:true});return}
  if(x.dataset.kxVsubAction==='clearCache'){void api.videoSubtitlesClearCache?.().then(r=>{message=r?.ok?t('vsubSaved'):t('vsubError');draw()})}
 });
 document.addEventListener('submit',event=>{
  const form=event.target instanceof Element?event.target.closest('[data-kx-vsub-form]'):null;if(!form)return;
  event.preventDefault();
  // Only boxes the user typed in are sent: an empty key box leaves the saved key as it is.
  const patch={};
  for(const input of form.querySelectorAll('[data-kx-vsub-secret]')){const v=input.value.trim();if(v||input.dataset.kxVsubSecret==='osUser')patch[input.dataset.kxVsubSecret]=v}
  const proxy=form.querySelector('[data-kx-vsub-proxy]');if(proxy)patch.proxy=proxy.value.trim();
  void save(patch).then(()=>{for(const input of form.querySelectorAll('input[type=password]'))input.value=''});
 });
 return {mountSettings,load,draw,toggleSite};
})();
window.KINAN_VIDEO_SUBTITLES=KINAN_VIDEO_SUBTITLES;
