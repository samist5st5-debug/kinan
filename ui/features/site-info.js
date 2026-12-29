'use strict';
// Site information and the address bar's icon layout (moved verbatim from ui/app-panels.js; same global scope, loads right after it).
// Site information (owner 2026-12-12, Sami: like Chrome): the first button in the address field and the one place for
// what belongs to the site. Its window lists the connection and the tab's sound; «هذا الموقع», what moved out of the
// bar (site styles with its switch, the site note, another account for this site); «أدوات هذه الصفحة», the temporary
// icons a narrow bar folds in (layoutAddressIcons below), each pressing its own button; then cookies and site data and
// the site's settings (permissions and page behaviour), each on a page of its own with a back button, in the same
// window. Uses the existing per-origin permission store and clear-site-data handler.
const SITE_PERMISSIONS=[['notifications','sitePermissionNotifications'],['geolocation','sitePermissionLocation'],
 ['media','sitePermissionMedia'],['clipboard-read','sitePermissionClipboardRead'],['popups','sitePermissionPopups'],
 ['fullscreen','sitePermissionFullscreen']];
let siteInfoPage='main',siteInfoSaved={},siteInfoToolsShape='';
function closeSiteInfo(){
 const panel=$('siteInfoPopover');if(!panel||panel.hidden)return;
 panel.hidden=true;$('secure').setAttribute('aria-expanded','false');siteInfoPage='main';
 overlay(!!activeModal||!$('menu').hidden||!$('tabContext').hidden||!$('downloadsPopover').hidden);
}
// The address bar (owner 2026-12-12): «معلومات الموقع» alone at the start; at the end the temporary states by priority
// (nearest the text first), then the clipboard, «install as an app» and the star. Those four never move (the clipboard
// shows on every page of a normal window, Sami 2026-12-12). Folding goes by room, as in Chrome: the temporary icons show
// in priority order while the address text keeps at least AB_MIN_TEXT; when it would drop below, the lowest priority
// moves into «معلومات الموقع» first, one at a time, until the text has its room or none is left. At most 9 icons show.
// Each button keeps its own «hidden» (offered or not, as before); a moved one only gets .ab-folded. Laying out, measuring
// and folding run in one task (before the next paint), so nothing shows half laid out. Hysteresis: an icon that was
// not in the bar comes back only when the text keeps AB_MIN_TEXT+AB_HYSTERESIS, so a field resized around the line does
// not flip an icon in and out. Order and the moved site controls: experience-v2.css. Check: npm run check:address-bar-layout.
const AB_TEMP=['popupBlockedKey','translateButton','siteAppButton','pdfOpenEditor','readerToggle','readerSettings','couponsButton','passwordKey'];
const AB_MIN_TEXT=200,AB_HYSTERESIS=12,AB_MAX_ICONS=9;
// The fixed icons in the order they fold when even they do not fit (the star last), and the text they leave it.
const AB_FIXED=['siteAppButton','clipboardButton','bookmark'],AB_FIXED_TEXT={siteAppButton:90,clipboardButton:90,bookmark:40};
let abShown=new Set(),abObserver=null,abLaying=false;
function abOffered(b){return !!b&&!b.hidden&&!b.classList.contains('is-idle-slot')}
const abTextWidth=()=>$('address')?.getBoundingClientRect().width||0;
function layoutAddressIcons(){
 const form=$('addressForm'),info=$('secure');if(!form||!info||abLaying)return;
 abLaying=true;
 try{
  const site=!info.hidden;
  const app=$('siteAppButton'),appTemp=!!app&&app.dataset.siteApp==='open';
  const temps=AB_TEMP.map(id=>$(id)).filter(b=>abOffered(b)&&(b.id!=='siteAppButton'||appTemp));
  const fixed=[info,$('clipboardButton'),$('bookmark'),appTemp?null:app].filter(abOffered).length;
  const room=site?temps.slice(0,Math.max(0,AB_MAX_ICONS-fixed)):temps;
  const folded=new Set(temps.slice(room.length));
  for(const id of AB_TEMP){const b=$(id);if(b)b.classList.toggle('ab-folded',folded.has(b))}
  // Every icon the cap allows is in the bar now: fold from the lowest priority until the text has its room.
  if(site&&form.getBoundingClientRect().width>0)for(let k=room.length-1;k>=0;k--){
   const b=room[k];if(abTextWidth()>=AB_MIN_TEXT+(abShown.has(b.id)?0:AB_HYSTERESIS))break;
   b.classList.add('ab-folded');folded.add(b);
  }
  // A field too short even for its fixed icons (review fix 2026-12-12, Sami: a 620px window with vertical tabs piled
  // them on the text): «install as an app», then the clipboard, then the star fold into «معلومات الموقع» too, one at a
  // time, while the text has less than AB_FIXED_TEXT (the star stays down to 40px of text); site info itself never folds and the text takes what is left.
  const fixedOrder=AB_FIXED.map(id=>$(id)).filter(b=>abOffered(b)&&(b.id!=='siteAppButton'||!appTemp));
  for(const b of AB_FIXED.map(id=>$(id)))if(b&&!(b.id==='siteAppButton'&&appTemp))b.classList.remove('ab-folded');
  if(site&&form.getBoundingClientRect().width>0)for(const b of fixedOrder){
   if(abTextWidth()>=AB_FIXED_TEXT[b.id]+(abShown.has(b.id)?0:AB_HYSTERESIS))continue;
   b.classList.add('ab-folded');folded.add(b);
  }
  abShown=new Set([...temps,...fixedOrder].filter(b=>!folded.has(b)).map(b=>b.id));
  // Something waiting in a moved icon (save a password, blocked pop-ups, a translation offer) shows a dot on the button.
  const attention=[...folded].some(b=>b.id==='passwordKey'||b.id==='popupBlockedKey'||b.classList.contains('kx-translate-offer'));
  if(info.classList.contains('has-attention')!==attention){info.classList.toggle('has-attention',attention);
   const label=t(attention?'siteInfoButtonAttention':'siteInfoButton');info.title=label;info.setAttribute('aria-label',label)}
  const panel=$('siteInfoPopover');
  if(panel&&!panel.hidden&&siteInfoPage==='main'&&siteInfoToolsShape!==siteInfoToolsKey())drawSiteInfo();
 }finally{abObserver?.takeRecords();abLaying=false} // the classes set here are not a state change to lay out again
}
// The page tools shown in the window: every temporary icon that is offered but not in the bar.
function siteInfoTools(){
 const app=$('siteAppButton'),appTemp=!!app&&app.dataset.siteApp==='open';
 const temp=AB_TEMP.map(id=>$(id)).filter(b=>abOffered(b)&&(b.id!=='siteAppButton'||appTemp)&&(b.classList.contains('ab-folded')||!b.getClientRects().length));
 return [...temp,...AB_FIXED.map(id=>$(id)).filter(b=>abOffered(b)&&!temp.includes(b)&&b.classList.contains('ab-folded'))];
}
const siteInfoToolLabel=b=>b.getAttribute('aria-label')||b.title||b.dataset.kTip||'';
function siteInfoToolsKey(){return siteInfoTools().map(b=>b.id+':'+siteInfoToolLabel(b)+':'+b.classList.contains('is-active')).join('|')+'#'+locale}
// Re-laid out when an icon is offered, withdrawn or relabelled, and when the field changes width.
(()=>{const form=$('addressForm');if(!form)return;
 abObserver=new MutationObserver(()=>layoutAddressIcons());
 abObserver.observe(form,{attributes:true,subtree:true,attributeFilter:['hidden','class','data-site-app','aria-label']});
 if(typeof ResizeObserver==='function')new ResizeObserver(()=>layoutAddressIcons()).observe(form);
})();
const siteInfoChevron=()=>'<span class="site-info-chev" aria-hidden="true">'+KinanIcons.svg('chevron-right')+'</span>';
const siteInfoText=(title,sub,dot)=>'<span class="site-info-text"><b>'+esc(title)+(dot?'<i class="site-info-dot" aria-hidden="true"></i>':'')+'</b>'+(sub?'<small>'+esc(sub)+'</small>':'')+'</span>';
const siteInfoRow=(go,icon,title,sub,{dot=false,cls='',attrs=''}={})=>'<button type="button" class="site-info-row'+(cls?' '+cls:'')+'" data-site-info-go="'+go+'"'+attrs+'><span class="site-info-ico">'+KinanIcons.svg(icon)+'</span>'+siteInfoText(title,sub,dot)+siteInfoChevron()+'</button>';
const siteInfoSwitch=(attr,label,on)=>'<label class="site-info-permission site-info-switch"><input type="checkbox" role="switch" '+attr+' aria-label="'+esc(label)+'"'+(on?' checked':'')+'></label>';
function siteInfoStatus(tab,url){
 // UX audit 2026-12-11 (item 4): a page that failed to load has no connection to judge: neutral icon, «لم تُحمَّل الصفحة».
 const state=tab.loadFailed?'unloaded':url.protocol==='https:'?'secure':'insecure';
 return {secure:['is-secure','lock','siteInfoSecure','siteInfoSecureDetail'],insecure:['is-insecure','alert','siteInfoInsecure','siteInfoInsecureDetail'],unloaded:['is-unloaded','offline','siteInfoNotLoaded','siteInfoNotLoadedDetail']}[state];
}
function siteInfoHeading(title,sub){
 return '<div class="chrome-popover-heading site-info-heading">'+(sub?'<button type="button" class="site-info-back" data-site-info-back title="'+esc(t('back'))+'" aria-label="'+esc(t('back'))+'">'+KinanIcons.svg('chevron-left')+'</button>':'')+
  '<strong'+(sub?'':' dir="ltr"')+'>'+esc(title)+'</strong>'+
  '<button type="button" data-site-info-close title="'+esc(t('close'))+'" aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button></div>';
}
function siteInfoMain(tab,url){
 const st=siteInfoStatus(tab,url),offered=id=>abOffered($(id));
 const dark=window.KINAN_SITE_DARK?.state?.()||tab.siteDark||null,darkOn=!!dark?.darken;
 let html='<div class="site-info-list">'+
  siteInfoRow('connection',st[1],t(st[2]),'',{cls:'site-info-status '+st[0]})+
  '<div class="site-info-row has-switch"><div class="site-info-row-main"><span class="site-info-ico">'+KinanIcons.svg(tab.muted?'volume-off':'volume')+'</span>'+
   siteInfoText(t('siteInfoSound'),t(tab.muted?'siteInfoSoundOff':'siteInfoSoundOn'))+'</div>'+siteInfoSwitch('data-site-info-sound',t('siteInfoSound'),!tab.muted)+'<span class="site-info-row-chev" aria-hidden="true"></span></div>';
 if(browser.private&&/^https?:/.test(tab.url))html+='<div class="site-info-row has-switch"><div class="site-info-row-main"><span class="site-info-ico">'+KinanIcons.svg('privacy')+'</span>'+
  siteInfoText(t('privateThirdParty'),t('privateThirdPartyHint'))+'</div>'+siteInfoSwitch('data-private-third-party',t('privateThirdParty'),tab.privateThirdParty)+'<span class="site-info-row-chev" aria-hidden="true"></span></div>';
 const here=[];
 if(offered('siteDarkButton'))here.push('<div class="site-info-row has-switch"><button type="button" class="site-info-row-main" data-site-info-go="look"><span class="site-info-ico">'+KinanIcons.svg('site-styles')+'</span>'+
  siteInfoText(t('siteStyles'),t(darkOn?'siteInfoLookDark':'siteInfoLookOff'))+'</button>'+siteInfoSwitch('data-site-info-dark',t('siteDarkToggle'),darkOn)+
  '<button type="button" class="site-info-row-chev" data-site-info-go="look" tabindex="-1" aria-hidden="true">'+siteInfoChevron()+'</button></div>');
 if(offered('siteNoteButton'))here.push(siteInfoRow('note','sticky-note',t('noteTitle'),t(tab.hasNote?'siteInfoNoteSaved':'siteInfoNoteAdd'),{dot:!!tab.hasNote}));
 if(offered('accountAdd'))here.push(siteInfoRow('account','user-plus',t('siteInfoAccount'),t('siteInfoAccountSub'),{attrs:' aria-haspopup="menu"'}));
 if(here.length)html+='<div class="site-info-sep" role="separator"></div><div class="site-info-section"><span>'+esc(t('siteInfoThisSite'))+'</span></div>'+here.join('');
 const tools=siteInfoTools();siteInfoToolsShape=siteInfoToolsKey();
 if(tools.length){
  html+='<div class="site-info-sep" role="separator"></div><div class="site-info-section"><span>'+esc(t('siteInfoTools'))+'</span><small>'+esc(t('siteInfoToolsSub'))+'</small></div>';
  for(const b of tools){const waiting=b.id==='passwordKey'||b.id==='popupBlockedKey'||b.classList.contains('kx-translate-offer');
   html+='<button type="button" class="site-info-row'+(b.classList.contains('is-active')?' is-on':'')+'" data-site-info-tool="'+b.id+'"><span class="site-info-ico">'+b.innerHTML+'</span>'+siteInfoText(siteInfoToolLabel(b),'',waiting)+'</button>'}
 }
 html+='<div class="site-info-sep" role="separator"></div>'+
  siteInfoRow('data','privacy',t('siteInfoData'),t('siteInfoDataSub'))+
  siteInfoRow('settings','settings',t('siteInfoSettings'),t('siteInfoSettingsSub'))+'</div>';
 return siteInfoHeading(url.hostname,false)+html;
}
function drawSiteInfo(){
 const panel=$('siteInfoPopover'),tab=current();if(!panel||!tab)return;
 let url;try{url=new URL(tab.url)}catch{return}
 const focusedGo=document.activeElement?.closest?.('#siteInfoPopover')?(document.activeElement.dataset.siteInfoGo||document.activeElement.dataset.siteInfoTool||''):'';
 if(siteInfoPage==='main')panel.innerHTML=siteInfoMain(tab,url);
 else if(siteInfoPage==='connection'){const st=siteInfoStatus(tab,url);
  panel.innerHTML=siteInfoHeading(t('siteInfoConnection'),true)+'<div class="site-info-body"><p class="site-info-host" dir="ltr">'+esc(url.hostname)+'</p>'+
   '<div class="site-info-status '+st[0]+'">'+KinanIcons.svg(st[1])+'<div><b>'+esc(t(st[2]))+'</b><small>'+esc(t(st[3]))+'</small></div></div></div>'}
 else if(siteInfoPage==='data'){
  panel.innerHTML=siteInfoHeading(t('siteInfoData'),true)+'<div class="site-info-body">'+
   (browser.private?'<p class="site-info-note">'+esc(t('siteInfoPrivate'))+'</p>':
    '<p class="site-info-note">'+esc(t('siteInfoDataNote'))+'</p>'+
    '<button type="button" class="site-info-clear" data-site-info-clear>'+KinanIcons.svg('trash')+'<span>'+esc(t('siteInfoClearData'))+'</span></button>')+'</div>'}
 else siteInfoSettings(panel,tab,siteInfoSaved);
 panel.dataset.page=siteInfoPage;
 positionChromePopover(panel,$('secure'));
 const again=focusedGo&&panel.querySelector('[data-site-info-go="'+focusedGo+'"],[data-site-info-tool="'+focusedGo+'"]');
 (again||panel.querySelector('[data-site-info-back]')||panel.querySelector('[data-site-info-close]'))?.focus({focusVisible:false});
}
// «إعدادات الموقع»: the permissions, then page behaviour (as the window showed them before 2026-12-12).
function siteInfoSettings(panel,tab,saved){
 const choose=perm=>'<select data-site-info-permission="'+perm+'" aria-label="'+esc(t(SITE_PERMISSIONS.find(x=>x[0]===perm)[1]))+'">'+
  [['default','sitePermissionAsk'],['allow','sitePermissionAllow'],['block','sitePermissionBlock']].map(([v,k])=>
   '<option value="'+v+'" '+((saved[perm]||'default')===v?'selected':'')+'>'+esc(t(k))+'</option>').join('')+'</select>';
 panel.innerHTML=siteInfoHeading(t('siteInfoSettings'),true)+
  '<div class="site-info-body">'+
  (browser.private?'<p class="site-info-note">'+esc(t('siteInfoPrivate'))+'</p>':
   '<h3>'+esc(t('sitePermissions'))+'</h3>'+
   SITE_PERMISSIONS.map(([perm,key])=>'<label class="site-info-permission"><span>'+esc(t(key))+'</span>'+choose(perm)+'</label>').join(''))+
  '</div>';
  // Page behavior (page-behavior.js) under the permissions, beside pop-ups: this site's autoplay
  // choice and always-allow-copy. Built as nodes, in the popover's own rows and switch; a private
  // window saves none of it, so it shows the private note alone, as with the permissions.
  const behavior=current()?.pageBehavior||tab.pageBehavior||{};
  const body=panel.querySelector('.site-info-body');
  if(body&&!browser.private&&behavior.host){
   const title=document.createElement('h3');title.textContent=t('pageBehaviorTitle');body.append(title);
   const autoLabel=document.createElement('label');autoLabel.className='site-info-permission';
   const autoText=document.createElement('span');autoText.textContent=t('pageBehaviorAutoplay');
   const autoSelect=document.createElement('select');
   autoSelect.dataset.pageBehaviorAutoplay='';autoSelect.setAttribute('aria-label',t('pageBehaviorAutoplay'));
   for(const [value,key] of [['default','pageBehaviorAutoplayDefault'],['block','pageBehaviorAutoplayBlock'],['allow','pageBehaviorAutoplayAllow']]){
    const option=document.createElement('option');
    option.value=value;option.textContent=t(key);option.selected=(behavior.siteAutoplay||'default')===value;
    autoSelect.append(option);
   }
   autoLabel.append(autoText,autoSelect);body.append(autoLabel);
   const copyLabel=document.createElement('label');copyLabel.className='site-info-permission';
   const copyText=document.createElement('span');copyText.textContent=t('pageBehaviorAllowCopy');
   const copyInput=document.createElement('input');
   copyInput.type='checkbox';copyInput.setAttribute('role','switch');
   copyInput.dataset.pageBehaviorCopy='';copyInput.checked=behavior.allowCopy===true;
   copyInput.setAttribute('aria-label',t('pageBehaviorAllowCopy'));
   copyLabel.append(copyText,copyInput);body.append(copyLabel);
   // A web app left with its own right-click menus (page-behavior.js OWN_MENU_APPS): say why the switch
   // is off here and that Shift+right-click still opens KINAN's menu.
   if(behavior.ownMenus){const own=document.createElement('p');own.className='site-info-note';own.dataset.pageBehaviorOwnMenus='';own.textContent=t('pageBehaviorOwnMenus');body.append(own)}
   const note=document.createElement('p');note.className='site-info-note';note.textContent=t('pageBehaviorNote');body.append(note);
  }
}
// openSiteInfo(): the button (a second press closes). openSiteInfo('settings'|'data'|'connection') opens on that page.
async function openSiteInfo(page='main'){
 const panel=$('siteInfoPopover');
 if(!panel.hidden){if(page==='main'||page===siteInfoPage)return closeSiteInfo();siteInfoPage=page;return drawSiteInfo()}
 const tab=current();if(!tab||!validURL(tab.url))return;
 closeDownloadsPopover();closeBlockReport();closeTabOverflow();hideMenu();closeToolbarMore();closeTabContext();
 try{new URL(tab.url)}catch{return}
 // Owner O1: the panel shows at once with the permissions as «ask»; the saved ones are filled in when they arrive.
 siteInfoPage=page;siteInfoSaved={};
 panel.dataset.siteUrl=tab.url;panel.hidden=false;panel.setAttribute('aria-label',t('siteInfoButton'));
 $('secure').setAttribute('aria-expanded','true');
 drawSiteInfo();overlay(true);
 let saved={};try{saved=await api.sitePermissionGet(tab.url)||{}}catch{}
 if(panel.hidden||panel.dataset.siteUrl!==tab.url||!Object.keys(saved).length)return;
 siteInfoSaved=saved;if(siteInfoPage!=='settings')return;
 const focused=document.activeElement?.dataset?.siteInfoPermission;
 const focusedBehavior=document.activeElement?.hasAttribute?.('data-page-behavior-autoplay');
 drawSiteInfo();
 (focused?panel.querySelector('[data-site-info-permission="'+focused+'"]'):
  focusedBehavior?panel.querySelector('[data-page-behavior-autoplay]'):null)?.focus({focusVisible:false});
}
$('secure').onclick=()=>void openSiteInfo();
api.onCommand?.(id=>{if(id==='pageBehavior')void openSiteInfo('settings')});
$('accountAdd').onclick=()=>{const tab=current();if(tab)void api.accountMenu('add-account',tab.id,menuUnder($('accountAdd').getClientRects().length?$('accountAdd'):$('secure')))};
// A row that opens another panel closes this window first; the other panel opens on the next turn, so the press that
// chose it is over (an outside-press rule never sees it as a press outside the new panel).
const siteInfoThen=fn=>{closeSiteInfo();setTimeout(fn,0)};
// «فتح حساب آخر لهذا الموقع» (owner 2026-12-14): its account menu opens beside the row that was pressed, with this window
// still open, as a submenu would: against the window's left edge in Arabic (the right edge in English), its top on the row.
// It used to close this window and open a native menu under the address bar's icon (menuUnder($('secure'))), up by the
// toolbar, far from the row. The shell draws it (showThemedContext, placeBeside) from the row's and this window's boxes;
// a pick adds the account and closes both, Escape closes both as before. Check: npm run check:site-info-account-menu.
function siteInfoMenuBeside(row){
 const r=row.getBoundingClientRect(),p=$('siteInfoPopover').getBoundingClientRect(),rtl=document.documentElement.dir==='rtl';
 // The window's edge, or 10px past the row's when a scroll bar widens the space between them: the menu stays within 16px of the row.
 const left=Math.max(p.left,r.left-10),right=Math.min(p.right,r.right+10);
 return {x:Math.round(rtl?left:right),y:Math.round(r.top),anchor:{left:Math.round(left),right:Math.round(right),top:Math.round(r.top),bottom:Math.round(r.bottom),owner:'siteInfo'}};
}
$('siteInfoPopover').addEventListener('click',async event=>{
 const panel=$('siteInfoPopover');
 if(event.target.closest('[data-site-info-close]'))return closeSiteInfo();
 if(event.target.closest('[data-site-info-back]')){siteInfoPage='main';return drawSiteInfo()}
 const tool=event.target.closest('[data-site-info-tool]');
 if(tool){const button=$(tool.dataset.siteInfoTool);return siteInfoThen(()=>button?.click())}
 const go=event.target.closest('[data-site-info-go]')?.dataset.siteInfoGo;
 if(go==='connection'||go==='data'||go==='settings'){siteInfoPage=go;return drawSiteInfo()}
 if(go==='look')return siteInfoThen(()=>window.KINAN_SITE_DARK?.open());
 if(go==='note')return siteInfoThen(()=>void openNotePanel());
 if(go==='account'){const tab=current(),row=event.target.closest('[data-site-info-go="account"]');row.scrollIntoView({block:'nearest'});if(tab)void api.accountMenu('add-account',tab.id,siteInfoMenuBeside(row));return}
 if(event.target.closest('[data-site-info-clear]')){
  const ok=await api.clearSiteData(panel.dataset.siteUrl,null,current()?.accountId||null).catch(()=>false);
  notice(ok?'siteInfoCleared':'tabActionError');if(ok){closeSiteInfo();api.reload().catch(()=>{})}
 }
});
$('siteInfoPopover').addEventListener('change',async event=>{
 // Sound: the same mute as the tab's speaker; site styles: the same switch as «مظهر الموقع».
 if(event.target.matches('[data-private-third-party]')){
  const box=event.target,tab=current();box.disabled=true;
  if(!tab||!await api.privateSiteCookies(tab.url,box.checked).catch(()=>false)){box.checked=!box.checked;notice('tabActionError')}
  box.disabled=false;return;
 }
 const sound=event.target.closest('[data-site-info-sound]'),dark=event.target.closest('[data-site-info-dark]');
 if(sound||dark){const row=event.target.closest('.site-info-row'),small=row?.querySelector('small'),on=event.target.checked,tab=current();
  if(sound&&tab){if(small)small.textContent=t(on?'siteInfoSoundOn':'siteInfoSoundOff');
   const ico=row?.querySelector('.site-info-ico');if(ico)ico.innerHTML=KinanIcons.svg(on?'volume':'volume-off');
   api.muteTab(tab.id,!on).then(()=>notice(on?'noticeTabUnmuted':'noticeTabMuted')).catch(()=>notice('tabActionError'))}
  if(dark){if(small)small.textContent=t(on?'siteInfoLookDark':'siteInfoLookOff');void window.KINAN_SITE_DARK?.setDark(on)}
  return;
 }
 const auto=event.target.closest('[data-page-behavior-autoplay]');
 const copy=event.target.closest('[data-page-behavior-copy]');
 if(auto||copy){
  const input=auto||copy;input.disabled=true;
  const result=await api.pageBehaviorSet(auto?'site-autoplay':'site-copy',auto?auto.value:copy.checked).catch(()=>null);
  notice(result?.ok?'pageBehaviorSaved':'tabActionError');
  if(result?.ok)api.reload().catch(()=>{});
  input.disabled=false;
  return;
 }
 const select=event.target.closest('[data-site-info-permission]');if(!select)return;
 api.sitePermissionSet($('siteInfoPopover').dataset.siteUrl,select.dataset.siteInfoPermission,select.value)
  .then(ok=>notice(ok?'sitePermissionSaved':'tabActionError')).catch(()=>notice('tabActionError'));
});
