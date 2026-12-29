 // Cookie manager: sites with cookies, each opening to its cookies (names, place, expiry, size).
 let cookieSites=[],cookieQuery='',cookieOpen='',cookieList=[],cookieBusy=false,cookieGeneration=0,cookieAccount='';
 const cookieAccounts=()=>getBrowser().accounts||[];
 const cookieTarget=()=>cookieAccounts().some(a=>a.id===cookieAccount)?cookieAccount:null;
 const cookieDate=ms=>{try{return new Date(ms).toLocaleDateString(getLocale()==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-GB',{dateStyle:'medium'})}catch{return ''}};
 function drawCookies(){
  const box=$('kxCookieManager');if(!box)return;
  if(getBrowser().private){box.innerHTML=note('cookieManagerPrivate');return}
  const q=cookieQuery.trim().toLowerCase(),shown=cookieSites.filter(x=>!q||x.site.includes(q));
  const keepFocus=document.activeElement?.id==='kxCookieSearch',caret=keepFocus?document.activeElement.selectionStart:null;
  if(cookieAccount&&!cookieAccounts().some(a=>a.id===cookieAccount))cookieAccount='';
  const accountPicker=cookieAccounts().length?'<label class="kx-select kx-cookie-account">'+tr('cookieAccountLabel')+'<select id="kxCookieAccount"><option value="">'+tr('accountsMain')+'</option>'+cookieAccounts().map(a=>'<option value="'+esc(a.id)+'" '+(a.id===cookieAccount?'selected':'')+'>'+esc(a.name)+'</option>').join('')+'</select></label>':'';
  box.innerHTML=accountPicker+'<div class="kx-cookie-tools"><input id="kxCookieSearch" type="search" dir="ltr" value="'+esc(cookieQuery)+'" placeholder="'+tr('cookieManagerSearch')+'" aria-label="'+tr('cookieManagerSearch')+'">'+
   '<span class="kx-note">'+esc(t('cookieManagerSummary').replace('{sites}',cookieSites.length).replace('{المواقع}',cookieSites.length).replace('{count}',cookieSites.reduce((n,x)=>n+x.count,0)).replace('{العدد}',cookieSites.reduce((n,x)=>n+x.count,0)))+'</span>'+
   '<button type="button" class="kx-site-remove" data-kx-cookie-refresh>'+tr('cookieManagerRefresh')+'</button></div>'+
   (shown.length?'<div class="kx-cookie-sites" role="list">'+shown.slice(0,300).map(x=>'<div class="kx-cookie-site'+(cookieOpen===x.site?' open':'')+'" role="listitem">'+
    '<button type="button" class="kx-cookie-head" data-kx-cookie-site="'+esc(x.site)+'" aria-expanded="'+(cookieOpen===x.site)+'"><span dir="ltr">'+esc(x.site)+'</span><small>'+esc(t('cookieManagerCount').replace('{count}',x.count).replace('{العدد}',x.count))+'</small></button>'+
    '<button type="button" class="kx-site-remove" data-kx-cookie-remove-site="'+esc(x.site)+'">'+tr('cookieManagerRemoveAll')+'</button>'+
    (cookieOpen===x.site?'<div class="kx-cookie-list">'+(cookieList.length?cookieList.map((c,i)=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(c.name||'—')+'</bdi></strong>'+
      '<small><bdi dir="ltr">'+esc(c.domain+c.path)+'</bdi></small><small>'+esc(c.expires?t('cookieManagerExpires')+' '+cookieDate(c.expires):t('cookieManagerSession'))+
      (c.secure?' · '+esc(t('cookieManagerSecure')):'')+(c.httpOnly?' · '+esc(t('cookieManagerHttpOnly')):'')+' · '+c.size+' B</small></div>'+
      '<button type="button" class="kx-site-remove" data-kx-cookie-remove="'+i+'">'+tr('blockReportRemove')+'</button></div>').join(''):note('cookieManagerNone'))+'</div>':'')+
    '</div>').join('')+'</div>':'<p class="kx-note">'+tr(cookieSites.length?'cookieManagerNoMatch':'cookieManagerEmpty')+'</p>');
  if(keepFocus){const input=$('kxCookieSearch');input?.focus();try{input?.setSelectionRange(caret,caret)}catch{}}
 }
 async function loadCookieSites(){
  const generation=++cookieGeneration;
  try{const list=await api.cookiesSites(cookieTarget());if(generation!==cookieGeneration)return;cookieSites=Array.isArray(list)?list:[]}catch{cookieSites=[]}
  if(cookieOpen&&!cookieSites.some(x=>x.site===cookieOpen))cookieOpen='';
  if(cookieOpen)await loadCookieList(cookieOpen);else drawCookies();
 }
 async function loadCookieList(site){
  try{const list=await api.cookiesForSite(site,cookieTarget());cookieList=Array.isArray(list)?list:[]}catch{cookieList=[]}
  drawCookies();
 }
 window.addEventListener('blur',hideVaultPasswords);
 window.addEventListener('pagehide',hideVaultPasswords);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)hideVaultPasswords()});
 document.addEventListener('change',e=>{
  if(e.target.id!=='kxCookieAccount')return;
  cookieAccount=e.target.value;cookieOpen='';cookieList=[];cookieSites=[];void loadCookieSites();
 });
 document.addEventListener('input',e=>{if(e.target.id!=='kxCookieSearch')return;cookieQuery=e.target.value.slice(0,120);drawCookies()});
 document.addEventListener('input',e=>{if(e.target.id!=='kxVaultSearch')return;vaultQuery=e.target.value.slice(0,120);drawVault()});
 document.addEventListener('change',e=>{if(e.target.id!=='kxVaultType')return;vaultType=VAULT_LABELS[e.target.value]?e.target.value:'';drawVault()});
 document.addEventListener('click',async e=>{
  const head=e.target.closest('[data-kx-cookie-site]'),all=e.target.closest('[data-kx-cookie-remove-site]'),one=e.target.closest('[data-kx-cookie-remove]'),again=e.target.closest('[data-kx-cookie-refresh]');
  if(!head&&!all&&!one&&!again)return;
  e.preventDefault();if(cookieBusy)return;
  if(again){await loadCookieSites();return}
  if(head){const site=head.dataset.kxCookieSite;if(cookieOpen===site){cookieOpen='';cookieList=[];drawCookies();return}cookieOpen=site;cookieList=[];await loadCookieList(site);return}
  cookieBusy=true;
  try{
   if(all){
    const site=all.dataset.kxCookieRemoveSite;if(!await kinanConfirm(t('cookieManagerRemoveAllAsk').replace('{site}',site).replace('{الموقع}',site),{confirmLabel:'kxConfirmDelete'}))return;
    h.notify(await api.cookiesRemoveSite(site,cookieTarget())?'cookieManagerRemoved':'kxOperationFailed');
   }else{
    const c=cookieList[Number(one.dataset.kxCookieRemove)];if(!c)return;
    h.notify(await api.cookieRemove({name:c.name,domain:c.domain,path:c.path},cookieTarget())?'cookieManagerRemoved':'kxOperationFailed');
   }
  }catch{h.notify('kxOperationFailed')}
  finally{cookieBusy=false;await loadCookieSites()}
 });

 // Accounts (settings > profile): named sessions with their own site logins. The main account is the
 // normal session and is shown first; the others can be renamed, recolored, cleared and deleted.
 let accountState={accounts:[],colors:[],max:0,private:false},accountBusy=false,accountError='';
 const accountText=error=>({name:'accountsErrName',duplicate:'accountsErrDuplicate',limit:'accountsErrLimit'}[error]||'accountsErrFailed');
 const colorKey=c=>'accountColor'+c.charAt(0).toUpperCase()+c.slice(1);
 function drawAccounts(){
  const box=$('kxAccounts');if(!box)return;
  if(getBrowser().private||accountState.private){box.innerHTML=note('accountsPrivate');return}
  const swatches=a=>accountState.colors.map(c=>'<button type="button" class="kx-acc-swatch" data-acc-color="'+esc(c)+'" data-kx-account-color="'+esc(a.id)+'" data-color="'+esc(c)+'" aria-pressed="'+(a.color===c)+'" title="'+esc(t(colorKey(c)))+'" aria-label="'+esc(t(colorKey(c)))+'"></button>').join('');
  const full=accountState.accounts.length>=accountState.max;
  box.innerHTML='<div class="kx-acc-row kx-acc-main"><span class="kx-acc-dot" data-acc-color="main"></span><strong>'+tr('accountsMain')+'</strong><small>'+tr('accountsMainNote')+'</small></div>'+
   accountState.accounts.map(a=>'<div class="kx-acc-row" role="group" aria-label="'+esc(a.name)+'"><span class="kx-acc-dot" data-acc-color="'+esc(a.color)+'"></span>'+
    '<input class="kx-acc-name" data-kx-account-name="'+esc(a.id)+'" value="'+esc(a.name)+'" maxlength="30" autocomplete="off" aria-label="'+tr('accountsRenameLabel')+'">'+
    '<div class="kx-acc-swatches" role="group" aria-label="'+tr('accountColorLabel')+'">'+swatches(a)+'</div>'+
    '<button type="button" class="kx-site-remove" data-kx-account-clear="'+esc(a.id)+'">'+tr('accountsClear')+'</button>'+
    '<button type="button" class="kx-site-remove" data-kx-account-delete="'+esc(a.id)+'">'+tr('accountsDelete')+'</button></div>').join('')+
   '<form id="kxAccountForm" class="kx-acc-add"><input name="name" maxlength="30" required autocomplete="off" placeholder="'+tr('accountsNamePlaceholder')+'" aria-label="'+tr('accountsNamePlaceholder')+'" '+(full?'disabled':'')+'>'+
   '<button class="kx-action" type="submit" '+(full?'disabled':'')+'>'+tr('accountsAdd')+'</button></form>'+
   (accountError?'<p class="kx-note kx-warning" role="status">'+esc(t(accountError))+'</p>':'');
 }
 async function loadAccounts(){
  try{accountState={...accountState,...(await api.accountsList())}}catch{accountState={...accountState,accounts:[]}}
  drawAccounts();
 }
 async function accountAction(task,doneKey){
  if(accountBusy)return false;accountBusy=true;accountError='';
  try{
   const result=await task();
   if(result?.ok){if(result.accounts)accountState={...accountState,...result};if(doneKey)h.notify(doneKey);return true}
   accountError=accountText(result?.error);return false;
  }catch{accountError='accountsErrFailed';return false}
  finally{accountBusy=false;drawAccounts()}
 }
 document.addEventListener('submit',async e=>{
  if(e.target.id!=='kxAccountForm')return;
  e.preventDefault();const name=String(new FormData(e.target).get('name')||'');
  await accountAction(()=>api.accountCreate(name),'accountsSaved');
 });
 document.addEventListener('change',async e=>{
  const field=e.target.closest?.('[data-kx-account-name]');if(!field)return;
  const ok=await accountAction(()=>api.accountRename(field.dataset.kxAccountName,field.value),'accountsSaved');
  if(!ok)void loadAccounts().then(()=>{accountError=accountError||'accountsErrFailed';drawAccounts()});
 });
 document.addEventListener('keydown',e=>{if(e.key==='Enter'&&e.target.closest?.('[data-kx-account-name]')){e.preventDefault();e.target.blur()}});
 document.addEventListener('click',async e=>{
  const color=e.target.closest('[data-kx-account-color]'),clear=e.target.closest('[data-kx-account-clear]'),del=e.target.closest('[data-kx-account-delete]');
  if(!color&&!clear&&!del)return;
  e.preventDefault();
  const target=color||clear||del,id=target.dataset.kxAccountColor||target.dataset.kxAccountClear||target.dataset.kxAccountDelete;
  const account=accountState.accounts.find(a=>a.id===id);if(!account)return;
  if(color)await accountAction(()=>api.accountRecolor(id,color.dataset.color),'accountsSaved');
  else if(clear){if(!await kinanConfirm(t('accountsClearAsk').replace('{name}',account.name).replace('{الاسم}',account.name),{confirmLabel:'kxConfirmClear'}))return;await accountAction(()=>api.accountClear(id),'accountsCleared')}
  else{if(!await kinanConfirm(t('accountsDeleteAsk').replace('{name}',account.name).replace('{الاسم}',account.name),{confirmLabel:'kxConfirmDelete'}))return;await accountAction(()=>api.accountDelete(id),'accountsDeleted')}
 });
 // All sites with saved permissions, each resettable to "ask".
 async function loadSitePermissionsAll(){
  const box=$('kxSitePermissionsAll');if(!box)return;
  let list=[];try{list=await api.sitePermissionsList()||[]}catch{}
  if(!box.isConnected)return;
  const names={notifications:'sitePermissionNotifications',geolocation:'sitePermissionLocation',media:'sitePermissionMedia','clipboard-read':'sitePermissionClipboardRead',
   'clipboard-sanitized-write':'sitePermissionClipboardWrite',fullscreen:'sitePermissionFullscreen',pointerLock:'sitePermissionPointerLock',popups:'sitePermissionPopups'};
  box.innerHTML=list.length?'<div class="kx-cookie-sites">'+list.map(x=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(x.origin)+'</bdi></strong><small>'+
   Object.entries(x.permissions).map(([k,v])=>esc(k.startsWith('external:')?t('sitePermissionExternalApp').replace(/\{(?:scheme|النوع)\}/,k.slice(9)):t(names[k]||k))+': '+esc(t(v==='allow'?'sitePermissionAllow':'sitePermissionBlock'))).join(' · ')+'</small></div>'+
   '<button type="button" class="kx-site-remove" data-kx-permission-reset="'+esc(x.origin)+'">'+tr('sitePermissionsReset')+'</button></div>').join('')+'</div>':
   note('sitePermissionsNone');
 }
 document.addEventListener('click',async e=>{
  const reset=e.target.closest('[data-kx-permission-reset]');if(!reset)return;
  e.preventDefault();const ok=await api.sitePermissionsReset(reset.dataset.kxPermissionReset).catch(()=>false);
  h.notify(ok?'sitePermissionSaved':'kxOperationFailed');void loadSitePermissionsAll();
 });
 async function loadPrivacySummary(){
  const target=$('kxPrivacySummary');if(!target)return;
  try{const data=await api.privacySummary();if(!target.isConnected)return;target.innerHTML=[['privacyHistoryCount',data.history],['privacyDownloadsCount',data.downloads],['privacyCookiesCount',data.cookies]].map(([key,value])=>'<div class="kx-metric"><span>'+tr(key)+'</span><strong dir="ltr">'+esc(value)+'</strong></div>').join('')}catch{if(target.isConnected)target.textContent=t('privacySummaryUnavailable')}
 }
