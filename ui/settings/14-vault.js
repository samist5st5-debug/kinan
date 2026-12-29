 // Sites where the user chose "Never" for saving logins, each removable.
 async function loadNeverSites(){
  const box=$('kxNeverSites');if(!box)return;
  let list=[];try{list=await api.autofillNeverList()||[]}catch{}
  if(!box.isConnected)return;
  box.innerHTML=list.length?'<div class="kx-cookie-sites">'+list.map(origin=>'<div class="kx-cookie-row"><div><strong><bdi dir="ltr">'+esc(origin)+'</bdi></strong></div>'+
   '<button type="button" class="kx-site-remove" data-kx-never-remove="'+esc(origin)+'">'+tr('blockReportRemove')+'</button></div>').join('')+'</div>':note('vaultNeverNone');
 }
 document.addEventListener('click',async e=>{
  const remove=e.target.closest('[data-kx-never-remove]');if(!remove)return;
  e.preventDefault();const ok=await api.autofillNeverRemove(remove.dataset.kxNeverRemove).catch(()=>false);
  h.notify(ok?'kxSettingSaved':'kxOperationFailed');void loadNeverSites();
 });
 async function loadVault(){
  const target=$('kxVaultList');if(!target)return;
  const disclosure=$('kxVaultDisclosure');if(!disclosure?.open)return;
  hideVaultPasswords();target.textContent=t('vaultLoading');
  try{
   const entries=await api.vaultList();
   if(section!=='autofill'||!target.isConnected||!disclosure.open)return;
   vaultCache=Array.isArray(entries)?entries:[];drawVault();
  }catch{if(target.isConnected)target.textContent=t('vaultLoadError')}
 }
 // The saved list: search, a type filter, and what each entry holds (secrets arrive already masked).
 function vaultDetail(item){
  const name=item.fullName||[item.firstName,item.lastName].filter(Boolean).join(' ');
  const parts={password:[item.origin,item.username],payment:[item.cardholder,item.cardNumber,item.expiry],contact:[name,item.email,item.phone,item.organization],
   address:[name,item.address,item.city,item.country],travel:[name,item.passportNumber,item.frequentFlyer]}[item.category]||[item.origin];
  return [tr(VAULT_LABELS[item.category]||'vaultPasswords'),...parts.map(x=>x&&esc(x))].filter(Boolean).join(' · ');
 }
 // Grouped like Chrome: one row per site (its icon, its name, how many accounts), opening to its
 // accounts; other kinds of data form one group per kind. Deleting asks once, in the row itself.
 const vaultHost=item=>{try{return new URL(item.origin).hostname.replace(/^www\./,'')}catch{return item.origin||''}};
 const vaultGroupKey=item=>item.category==='password'?'site:'+(vaultHost(item)||item.title||''):'kind:'+item.category;
 function vaultCount(n,category){
  if(category!=='password')return '('+n+')';
  return esc(t('vaultAccountsCount').replace('{count}',n).replace('{العدد}',n));
 }
 function maskVaultPassword(field){
  field.value='';field.type='password';
  const button=field.closest('.kx-vault-value')?.querySelector('[data-vault-reveal]');
  if(button){button.title=t('vaultShowPassword');button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed','false');button.innerHTML=KinanIcons.svg('eye')}
 }
 function hideVaultPasswords(){
  vaultSecretEpoch++;clearTimeout(vaultSecretTimer);
  document.querySelectorAll('[data-vault-password]').forEach(maskVaultPassword);
 }
 async function vaultPasswordAction(button){
  if(button.disabled)return;
  const id=button.dataset.vaultReveal||button.dataset.vaultCopy;
  const reveal=button.hasAttribute('data-vault-reveal');
  const field=button.closest('.kx-vault-value')?.querySelector('[data-vault-password]');
  if(reveal&&field?.type==='text'){maskVaultPassword(field);return}
  const epoch=vaultSecretEpoch;button.disabled=true;
  try{
   const result=await api.vaultPasswordAction(id,reveal?'reveal':button.dataset.vaultCopyField==='username'?'copy-username':'copy');
   if(result?.cancelled)return; // the person declined the confirmation: nothing to report
   if(!result?.ok)throw Error('vault-action-failed');
   if(!reveal){h.notify('vaultCopied');return}
   if(epoch!==vaultSecretEpoch||!button.isConnected||document.hidden||section!=='autofill'||$('settingsView')?.hidden||!$('kxVaultDisclosure')?.open)return;
   if(!field||typeof result.value!=='string')throw Error('vault-action-failed');
   field.type='text';field.value=result.value;
   button.title=t('vaultHidePassword');button.setAttribute('aria-label',button.title);button.setAttribute('aria-pressed','true');button.innerHTML=KinanIcons.svg('eye-off');
   clearTimeout(vaultSecretTimer);vaultSecretTimer=setTimeout(hideVaultPasswords,60000);
  }catch{if(button.isConnected)h.notify('kxOperationFailed')}
  finally{button.disabled=false}
 }
 function vaultCredentials(item){
  const id=esc(item.id),copy=(field,label)=>'<button type="button" data-vault-copy="'+id+'" data-vault-copy-field="'+field+'" title="'+tr(label)+'" aria-label="'+tr(label)+'">'+KinanIcons.svg('copy')+'</button>';
  return '<div class="kx-vault-credentials"><div class="kx-vault-credential"><span>'+tr('vaultUsername')+'</span><span class="kx-vault-value"><input type="text" readonly autocomplete="off" dir="auto" aria-label="'+tr('vaultUsername')+'" value="'+esc(item.username||'')+'">'+copy('username','vaultCopyUsername')+'</span></div>'
   +'<div class="kx-vault-credential"><span>'+tr('vaultPassword')+'</span><span class="kx-vault-value"><input type="password" data-vault-password readonly autocomplete="off" dir="ltr" aria-label="'+tr('vaultPassword')+'" placeholder="••••••••">'
   +'<button type="button" data-vault-reveal="'+id+'" title="'+tr('vaultShowPassword')+'" aria-label="'+tr('vaultShowPassword')+'" aria-pressed="false">'+KinanIcons.svg('eye')+'</button>'+copy('password','vaultCopyPassword')+'</span></div></div>';
 }
 function drawVault(){
  hideVaultPasswords();
  const target=$('kxVaultList');if(!target)return;
  const q=vaultQuery.trim().toLowerCase();
  const shown=vaultCache.filter(item=>(!vaultType||item.category===vaultType)&&(!q||[item.title,item.origin,item.username,item.fullName,item.firstName,item.lastName,item.email,item.phone,item.organization,item.address,item.city,item.cardholder,item.notes].join(' ').toLowerCase().includes(q)));
  if(!vaultCache.length){target.innerHTML=note('vaultEmpty');return}
  if(!shown.length){target.innerHTML=note('vaultNoMatch');return}
  const groups=new Map();for(const item of shown){const key=vaultGroupKey(item);if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item)}
  const order=Object.keys(VAULT_LABELS);
  const sorted=[...groups.entries()].sort(([a,x],[b,y])=>order.indexOf(x[0].category)-order.indexOf(y[0].category)||a.localeCompare(b));
  const row=item=>{
   const confirming=vaultConfirm===item.id;
   const name=item.category==='password'?(item.username||tr('vaultNoUsername')):(item.title||vaultHost(item));
   const sub=item.category==='password'?esc(item.origin||''):vaultDetail(item).split(' · ').slice(1).join(' · ');
   return '<div class="kx-vault-row'+(item.category==='password'?' kx-vault-account':'')+(confirming?' confirming':'')+'" role="listitem"><div class="kx-vault-info"><strong dir="auto">'+esc(name)+'</strong><small dir="auto">'+(confirming?tr('vaultDeleteConfirm'):sub)+'</small></div>'
    +'<div class="kx-vault-row-actions">'+(confirming
     ?'<button type="button" class="kx-vault-text danger" data-vault-remove-yes="'+esc(item.id)+'">'+tr('delete')+'</button><button type="button" class="kx-vault-text" data-vault-remove-no>'+tr('cancel')+'</button>'
     :'<button type="button" data-vault-edit="'+esc(item.id)+'" title="'+tr('vaultEditEntry')+'" aria-label="'+tr('vaultEditEntry')+'">'+KinanIcons.svg('edit')+'</button>'
      +'<button type="button" data-vault-remove="'+esc(item.id)+'" title="'+tr('delete')+'" aria-label="'+tr('delete')+'">'+KinanIcons.svg('close')+'</button>')+'</div>'+(item.category==='password'&&!confirming?vaultCredentials(item):'')+'</div>';
  };
  target.innerHTML=sorted.map(([key,items])=>{
   const first=items[0],open=!!q||vaultOpenGroups.has(key)||items.some(x=>x.id===vaultConfirm);
   const title=first.category==='password'?(vaultHost(first)||first.title):tr(VAULT_LABELS[first.category]);
   return '<div class="kx-vault-site'+(open?' open':'')+'" data-vault-group="'+esc(key)+'">'
    +'<button type="button" class="kx-vault-site-head" data-vault-toggle-group="'+esc(key)+'" aria-expanded="'+open+'">'
    +'<span class="kx-vault-site-icon"'+(first.category==='password'?' data-vault-icon="'+esc(first.origin||'')+'"':'')+'>'+KinanIcons.svg(first.category==='password'?'globe':'key')+'</span>'
    +'<strong dir="ltr">'+esc(title)+'</strong><small>'+vaultCount(items.length,first.category)+'</small><span class="kx-vault-chevron" aria-hidden="true">'+KinanIcons.svg('chevron-down')+'</span></button>'
    +(open?'<div class="kx-vault-site-items" role="list">'+items.map(row).join('')+'</div>':'')+'</div>';
  }).join('');
  void loadVaultIcons(target);
 }
 // Site icons for the rows on screen, a few at a time; each site is asked once per session.
 async function loadVaultIcons(target){
  const nodes=[...target.querySelectorAll('[data-vault-icon]')].filter(n=>n.dataset.vaultIcon);
  const apply=(node,icon)=>{if(icon&&node.isConnected&&!node.querySelector('img')){const img=document.createElement('img');img.alt='';img.src=icon;img.onerror=()=>img.remove();node.replaceChildren(img)}};
  const pending=[];
  for(const node of nodes){const url=node.dataset.vaultIcon;if(vaultIcons.has(url)){vaultIcons.get(url).then(icon=>apply(node,icon));continue}pending.push(node)}
  for(let i=0;i<pending.length;i+=4){
   await Promise.all(pending.slice(i,i+4).map(node=>{const url=node.dataset.vaultIcon;
    if(!vaultIcons.has(url))vaultIcons.set(url,Promise.resolve(api.siteIcon?.(url)).then(icon=>typeof icon==='string'&&icon.startsWith('data:image/')?icon:'').catch(()=>''));
    return vaultIcons.get(url).then(icon=>apply(node,icon))}));
   if(!target.isConnected)return;
  }
 }
 async function loadDupes(){
  const box=$('kxVaultDupes');if(!box)return;
  box.hidden=false;box.textContent=t('vaultLoading');
  try{
   const groups=await api.vaultDuplicates();if(!box.isConnected)return;
   if(!groups?.length){box.innerHTML=note('vaultDupesNone');return}
   const extra=groups.reduce((n,g)=>n+g.removeIds.length,0);
   box.innerHTML='<p class="kx-note">'+esc(t('vaultDupesSummary').replace('{count}',extra).replace('{العدد}',extra).replace('{groups}',groups.length).replace('{المجموعات}',groups.length))+'</p>'
    +groups.map(g=>'<div class="kx-vault-row"><div class="kx-vault-info"><strong>'+esc(g.domain||g.label||'')+'</strong><small>'+[tr(VAULT_LABELS[g.category]||'vaultPasswords'),g.domain?esc(g.label||''):'',esc(t('vaultDupesCopies').replace('{count}',g.count).replace('{العدد}',g.count))].filter(Boolean).join(' · ')+'</small></div>'
     +'<div class="kx-vault-row-actions"><button type="button" class="kx-vault-text" data-kx-dupe-keep="'+esc(g.keepId)+'">'+esc(t('vaultDupesKeep').replace('{count}',g.removeIds.length).replace('{العدد}',g.removeIds.length))+'</button></div></div>').join('')
    +(groups.length>1?'<div class="kx-vault-actions"><button type="button" class="kx-action" data-kx-dupe-all>'+esc(t('vaultDupesAll').replace('{count}',extra).replace('{العدد}',extra))+'</button></div>':'');
  }catch{if(box.isConnected)box.textContent=t('vaultLoadError')}
 }
 function cleanDupes(keepId){
  api.vaultRemoveDuplicates(keepId||'').then(count=>{
   h.notify(count>0?'vaultDupesDone':'kxOperationFailed');if(count>0){h.refreshBrowser();void loadVault();void loadDupes()}
  }).catch(()=>h.notify('kxOperationFailed'));
 }
