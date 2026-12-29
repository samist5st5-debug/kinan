'use strict';
/* Price watcher (Settings / Add-ons / مراقب الأسعار, and its toolbar button). The main process owns the list
   (electron/price-watch.js); this file draws it in the add-on card and in the toolbar popover, edits a product's
   target price and its own alert, adds a product from the page or from a link, asks for a check, and saves the
   shared settings. Under each product it lists the same product's prices at other stores (price compare): the offers
   sorted by price with the cheapest marked, each store's name, a match badge (a likely match asks the user to confirm
   or remove it), the searching state while the stores are asked, and «ابحث في المتاجر» to search again; the settings
   card holds the compare switch, the city and the store switches, grouped by kind. A private window sees the empty state and every control is disabled, since the main process
   refuses to save anything from it. Discount coupons at checkout (electron/coupons.js) live here too: the
   address-bar button and its bar, and their switch in this card. */
const KINAN_PRICE_WATCH=(()=>{
 const MAX_LIST=30;
 const INTERVALS=[60,180,360,720,1440];
 const MIN_DROPS=[0,1,2,3,5,10];
 let state=null,loading=null,syncing=false,saving=0,checking=0,adding=0;
 let editingTarget='',addingLink=false,linkValue='',pollTimer=0;
 const busy=new Set();
 const storeName=id=>t('priceWatchStore_'+id);
 const supported=()=>typeof api.priceWatchState==='function';
 const privateWindow=()=>state?.private===true||!!browser?.private;
 const onToolbar=()=>{
  try{return typeof pref!=='undefined'&&Array.isArray(pref.toolbarItems)&&pref.toolbarItems.includes('priceWatch')}
  catch{return false}
 };
 const dateText=at=>{try{return at?new Date(at).toLocaleString(locale==='ar'?'ar-SA-u-ca-gregory-nu-latn':'en-GB',{dateStyle:'medium',timeStyle:'short'}):''}catch{return ''}};
 const amountText=value=>{
  const number=Number(value);
  if(!Number.isFinite(number))return '';
  try{return new Intl.NumberFormat(locale==='ar'?'ar-SA-u-nu-latn':'en-GB',{maximumFractionDigits:2}).format(number)}
  catch{return String(number)}
 };
 const moneyText=(value,currency)=>{
  const shown=amountText(value);
  return shown?(shown+(currency?' '+currency:'')):'';
 };
 const percentText=(before,price)=>{
  const old=Number(before),next=Number(price);
  if(!Number.isFinite(old)||!Number.isFinite(next)||old<=0||old===next)return null;
  return Math.round((old-next)/old*1000)/10;
 };
 const statusText=item=>item.status==='error'?t('priceWatchStatusError'):
  item.status==='outofstock'?t('priceWatchStatusOutOfStock'):
  item.status==='unavailable'?t('priceWatchStatusUnavailable'):'';
 const metaText=item=>item.site||'';
 const initialOf=item=>String(item.site||item.title||'').trim().charAt(0).toUpperCase()||'K';
 const intervalText=()=>state?t('priceWatchEvery')+' '+t('priceWatchEvery'+state.intervalMinutes):'';

 function sparkline(item){
  const history=(Array.isArray(item.history)?item.history:[]).filter(point=>Number.isFinite(point?.price)&&Number.isFinite(point?.at));
  let values=history.map(point=>point.price);
  if(values.length===1&&item.low!=null&&item.low!==values[0])values=[item.low,values[0]];
  if(!values.length)return '';
  if(values.length===1)values=[values[0],values[0]];
  const w=132,h=34,pad=2;
  let min=Math.min(...values),max=Math.max(...values);
  if(min===max){min=Math.max(0,min-1);max+=1}
  const x=index=>pad+(index*(w-pad*2))/(values.length-1);
  const y=value=>pad+((max-value)/(max-min))*(h-pad*2);
  const line=values.map((value,index)=>'L'+x(index).toFixed(1)+' '+y(value).toFixed(1)).join(' ');
  const area='M'+x(0).toFixed(1)+' '+(h-pad)+' '+line+' L'+x(values.length-1).toFixed(1)+' '+(h-pad)+' Z';
  const trend=values[values.length-1]<values[0]?'is-down':values[values.length-1]>values[0]?'is-up':'';
  let target='';
  if(item.target!=null&&item.target>=min&&item.target<=max){
   const at=y(item.target).toFixed(1);
   target='<line class="pw-spark-target" x1="'+pad+'" x2="'+(w-pad)+'" y1="'+at+'" y2="'+at+'"/>';
  }
  return '<div class="pw-spark '+trend+'" aria-hidden="true"><svg viewBox="0 0 '+w+' '+h+'" preserveAspectRatio="none">'+
   '<path class="pw-spark-area" d="'+area+'"/><path class="pw-spark-line" d="M'+line.slice(1)+'"/>'+target+'</svg></div>';
 }
 function targetEditor(item){
  return '<form class="pw-target-form" data-kx-price-target-form="'+esc(item.id)+'">'+
   '<label class="pw-target-label">'+esc(t('priceWatchTargetLabel'))+'<small>'+esc(t('priceWatchTargetNote'))+'</small></label>'+
   '<div class="pw-target-fields">'+
    '<input type="number" name="target" min="0.01" step="0.01" inputmode="decimal" dir="ltr" required '+
     'value="'+(item.target!=null?esc(item.target):'')+'" placeholder="'+esc(t('priceWatchTargetPlaceholder'))+'">'+
    '<button type="submit" class="pw-mini primary">'+esc(t('priceWatchSave'))+'</button>'+
    (item.target!=null?'<button type="button" class="pw-mini" data-kx-price-target-clear="'+esc(item.id)+'">'+esc(t('priceWatchClearTarget'))+'</button>':'')+
    '<button type="button" class="pw-mini" data-kx-price-target-cancel="1">'+esc(t('cancel'))+'</button>'+
   '</div></form>';
 }
 // The same product at other stores: the product's own store and every offer, by price (out of stock, then other
 // currencies last), the cheapest trusted one marked. Only offers in the product's currency take part in "cheapest".
 function offersHTML(item){
  const offers=Array.isArray(item.offers)?item.offers:[];
  const compare=item.compare||{};
  const searching=compare.status==='searching';
  const id=esc(item.id);
  const code=item.currency||'SAR';
  const rows=[{own:true,price:item.price,currency:item.currency,available:item.available!==false,url:item.url,match:'sure'},...offers];
  // Stores abroad (another country than the person's, or shipping from anywhere): listed after the local ones, with a
  // hint that currency, tax and shipping may differ.
  const abroad=row=>!row.own&&(state?.catalog||[]).some(store=>store.id===row.store&&store.country!==(state?.country||'SA'));
  const other=row=>(row.currency||code)!==code;
  const order=(a,b)=>abroad(a)-abroad(b)||other(a)-other(b)||(a.available===false)-(b.available===false)||(a.price??Infinity)-(b.price??Infinity);
  rows.sort(order);
  const trusted=rows.filter(row=>row.price!=null&&row.available!==false&&(row.currency||code)===code);
  const cheapest=offers.length&&trusted.length?trusted.reduce((low,row)=>row.price<low.price?row:low):null;
  const savings=cheapest&&!cheapest.own&&item.price!=null&&cheapest.price<item.price?item.price-cheapest.price:0;
  // What a not-sure match leaves to check, by the reason match.js gave; it still counts for the cheapest and the alerts.
  const checkKey=row=>({'variant-missing':'priceWatchCheckQuantity','gtin-differs':'priceWatchCheckEdition','cross-language':'priceWatchCheckName'})[row.reason]||'priceWatchCheckName';
  const badge=row=>row.own?'':row.match==='likely'?'<span class="pw-match is-likely">'+esc(t('priceWatchMatchLikely'))+'</span>':
   '<span class="pw-match">'+esc(t(row.match==='confirmed'?'priceWatchMatchConfirmed':'priceWatchMatchSure'))+'</span>';
  const line=row=>{
   const isLow=row===cheapest;
   const price=row.price!=null?moneyText(row.price,row.currency||code):'—';
   return '<div class="pw-offer'+(isLow?' is-cheapest':'')+(row.own?' is-own':'')+(row.available===false?' is-out':'')+'" role="listitem">'+
    '<button type="button" class="pw-offer-open" data-kx-price-offer-open="'+esc(row.url)+'" title="'+esc(row.own?item.title:(row.title||storeName(row.store)))+'">'+
     '<span class="pw-offer-store">'+esc(row.own?(item.site||t('priceWatchCompareThisStore')):storeName(row.store))+'</span>'+
     (row.own?'<span class="pw-match is-own">'+esc(t('priceWatchCompareThisStore'))+'</span>':badge(row))+
     (isLow?'<span class="pw-match is-cheapest">'+esc(t('priceWatchCompareCheapest'))+'</span>':'')+
     (row.available===false?'<span class="pw-match is-out">'+esc(t('priceWatchStatusOutOfStock'))+'</span>':'')+
     (row.own?'':'<i class="pw-offer-go" aria-hidden="true">'+KinanIcons.svg('open-external')+'</i>')+
    '</button>'+
    '<span class="pw-offer-price" dir="ltr">'+esc(price)+'</span>'+
    (isLow&&savings?'<span class="pw-offer-save">'+esc(t('priceWatchCompareSave'))+' <bdi dir="ltr">'+esc(moneyText(savings,code))+'</bdi></span>':'')+
    (row.own&&savings?'<span class="pw-offer-save is-elsewhere">'+esc(t('priceWatchCompareCheaperAt'))+' '+esc(storeName(cheapest.store))+' <bdi dir="ltr">'+esc(moneyText(savings,code))+'</bdi></span>':'')+
    (abroad(row)?'<span class="pw-offer-hint">'+esc(t('priceWatchOfferAbroadHint'))+'</span>':'')+
    (row.match==='likely'?'<div class="pw-offer-ask"><span>'+esc(t(checkKey(row)))+'</span>'+
     '<button type="button" class="pw-mini is-danger" data-kx-price-offer-reject="'+id+'" data-url="'+esc(row.url)+'">'+esc(t('priceWatchMatchReject'))+'</button></div>':'')+
   '</div>';
  };
  const status=searching?'<p class="pw-offers-note is-busy">'+KinanIcons.svg('reload')+'<span>'+esc(t('priceWatchCompareSearching'))+'</span></p>':
   compare.status==='error'?'<p class="pw-offers-note is-error">'+esc(t('priceWatchCompareFailed'))+'</p>':
   compare.status==='done'&&!offers.length?'<p class="pw-offers-note">'+esc(t('priceWatchCompareNone'))+'</p>':'';
  // Stores that did not answer (blocked or slow) are said apart from "not found", so a missing price is not read as no stock.
  const unreachable=compare.status==='done'&&compare.failed>0?'<p class="pw-offers-note is-muted"><bdi>'+compare.failed+'</bdi> '+esc(t('priceWatchCompareUnreachable'))+'</p>':'';
  const counts=compare.status==='done'&&compare.searched?'<small dir="auto">'+compare.searched+' '+esc(t('priceWatchCompareSearched'))+'</small>':'';
  return '<div class="pw-offers" data-kx-price-offers="'+id+'">'+
   '<div class="pw-offers-head"><span class="pw-offers-title">'+esc(t('priceWatchCompareTitle'))+'</span>'+counts+
    '<button type="button" class="pw-mini'+(searching?' is-busy':'')+'" data-kx-price-compare="'+id+'"'+(searching?' disabled':'')+'>'+KinanIcons.svg('reload')+'<span>'+esc(t('priceWatchCompareSearch'))+'</span></button></div>'+
   status+unreachable+(offers.length?'<div class="pw-offer-list" role="list">'+rows.map(line).join('')+'</div><p class="pw-offer-hint is-foot">'+esc(t('priceWatchCompareFootnote'))+'</p>':'')+
  '</div>';
 }
 function itemRow(item,surface){
  const id=esc(item.id);
  const price=amountText(item.price),currency=esc(item.currency||'');
  const targetHit=item.target!=null&&item.price!=null&&item.price<=item.target;
  const old=item.previous!=null&&item.price!=null&&item.previous>item.price?moneyText(item.previous,item.currency):'';
  const percent=percentText(item.previous,item.price);
  const status=statusText(item);
  const editor=editingTarget===surface+':'+item.id?targetEditor(item):'';
  const working=busy.has(item.id);
  const checked=item.checkedAt?t('priceWatchLastChecked')+' '+dateText(item.checkedAt):t('priceWatchNeverChecked');
  return '<article class="kx-price-watch-row pw-item'+(targetHit?' is-hit':'')+'" role="listitem" data-kx-price-item="'+id+'">'+
   '<div class="pw-item-top">'+
    '<button type="button" class="pw-open" data-kx-price-open="'+id+'" title="'+esc(item.title)+'">'+
     '<span class="pw-favicon" aria-hidden="true">'+esc(initialOf(item))+'</span>'+
     '<span class="pw-copy"><bdi class="pw-title">'+esc(item.title)+'</bdi><small class="pw-meta">'+esc(metaText(item))+'</small></span>'+
    '</button>'+
    '<span class="pw-price-box">'+
     '<span class="pw-price" dir="ltr">'+(price?esc(price):'—')+(currency?'<small>'+currency+'</small>':'')+'</span>'+
     (old?'<s class="pw-old" dir="ltr">'+esc(old)+'</s>':'')+
     (percent!=null&&percent!==0?'<span class="pw-delta '+(percent>0?'down':'up')+'" dir="ltr">'+KinanIcons.svg(percent>0?'arrow-down':'arrow-up')+'<bdi>'+Math.abs(percent)+'%</bdi></span>':'')+
    '</span>'+
   '</div>'+
   '<div class="pw-chart">'+sparkline(item)+'<span class="pw-chart-side"><small>'+esc(t('priceWatchLow'))+'</small>'+
    '<b dir="ltr">'+(item.low!=null?esc(moneyText(item.low,item.currency)):'—')+'</b></span></div>'+
   (state?.compare?.enabled===false&&!(item.offers||[]).length?'':offersHTML(item))+
   '<div class="pw-flags">'+
    (status?'<span class="pw-flag'+(item.status==='error'?' is-error':item.status==='outofstock'?' is-out':'')+'">'+esc(status)+'</span>':'')+
    (targetHit?'<span class="pw-flag is-target">'+esc(t('priceWatchTargetReached'))+'</span>':'')+
    '<span class="pw-checked">'+esc(checked)+'</span>'+
   '</div>'+
   '<div class="pw-item-foot">'+
    '<button type="button" class="pw-target-btn'+(item.target!=null?' is-set':'')+(targetHit?' is-hit':'')+'" data-kx-price-target-edit="'+id+'" title="'+esc(t('priceWatchTargetLabel'))+'">'+
     KinanIcons.svg('target')+'<span>'+(item.target!=null?esc(t('priceWatchTarget'))+' <bdi dir="ltr">'+esc(moneyText(item.target,item.currency))+'</bdi>':esc(t('priceWatchSetTarget')))+'</span></button>'+
    '<span class="pw-spacer"></span>'+
    // the row's actions: the shared expanding row actions (KinanMotion.action), the bell on = the legal-switch look
    '<span class="km-actions pw-item-actions">'+
    KinanMotion.action({attrs:'data-kx-price-item-notify="'+id+'"',label:t('priceWatchNotifyItem'),name:'bell',pressed:item.notify!==false})+
    KinanMotion.action({attrs:'data-kx-price-check-item="'+id+'"'+(working||checking?' disabled':''),label:t('priceWatchCheckItem'),name:'reload',cls:working?'is-busy':''})+
    KinanMotion.action({attrs:'data-kx-price-remove="'+id+'"',label:t('priceWatchRemove'),name:'trash',danger:true})+'</span>'+
   '</div>'+editor+'</article>';
 }
 function emptyHTML(){
  if(!supported())return '<p class="kx-note">'+esc(t('priceWatchUnsupported'))+'</p>';
  if(state?.private)return '<p class="kx-note">'+esc(t('priceWatchPrivateNote'))+'</p>';
  return '<div class="pw-empty"><span class="pw-empty-icon" aria-hidden="true">'+KinanIcons.svg('price-watch')+'</span>'+
   '<strong>'+esc(t('priceWatchEmpty'))+'</strong><p>'+esc(t('priceWatchEmptyNote'))+'</p></div>';
 }
 function listHTML(value,surface='popover'){
  if(!supported())return '<p class="kx-note">'+esc(t('priceWatchUnsupported'))+'</p>';
  if(!value)return '<p class="kx-note">'+esc(t('priceWatchLoading'))+'</p>';
  if(!value.items.length)return emptyHTML();
  return value.items.slice(0,MAX_LIST).map(item=>itemRow(item,surface)).join('');
 }
 function summaryHTML(value){
  const items=value?.items||[];
  const hits=items.filter(item=>item.target!=null&&item.price!=null&&item.price<=item.target).length;
  const last=value?.lastCheck?dateText(value.lastCheck):t('priceWatchNeverChecked');
  return '<div class="pw-summary">'+
   '<div class="pw-stat"><b>'+items.length+'</b><span>'+esc(t('priceWatchWatched'))+'</span></div>'+
   '<div class="pw-stat'+(hits?' is-target':'')+'"><b>'+hits+'</b><span>'+esc(t('priceWatchAtTarget'))+'</span></div>'+
   '<div class="pw-stat is-wide"><span>'+esc(t('priceWatchLastChecked'))+'</span><b>'+esc(last)+'</b></div>'+
  '</div>'+
  (value?'<p class="pw-note-line">'+esc(intervalText())+'</p>':'');
 }
 function drawPopover(){
  const panel=$('priceWatchPopover');if(!panel||panel.hidden)return;
  const disabled=privateWindow()||!supported()?' disabled':'';
  panel.innerHTML='<div class="chrome-popover-heading pw-head">'+
   '<span class="pw-head-icon" aria-hidden="true">'+KinanIcons.svg('price-watch')+'</span>'+
   '<strong>'+esc(t('priceWatchTitle'))+'</strong>'+
   '<span class="pw-count" dir="ltr">'+(state?.items?.length||0)+'</span>'+
   '<button type="button" class="pw-close" data-kx-price-close aria-label="'+esc(t('close'))+'">'+KinanIcons.svg('close')+'</button>'+
  '</div>'+
  '<div class="site-info-body price-watch-popover-body">'+
   (privateWindow()?'<p class="kx-note">'+esc(t('priceWatchPrivateNote'))+'</p>':'')+
   (state?.enabled===false?'<p class="kx-note">'+esc(t('priceWatchDisabledNote'))+'</p>':'')+
   summaryHTML(state)+
   '<div class="pw-actions">'+
    '<button type="button" class="pw-primary" data-kx-price-add'+disabled+(adding?' disabled':'')+'>'+KinanIcons.svg('plus')+'<span>'+esc(t('priceWatchAddCurrent'))+'</span></button>'+
    '<button type="button" class="pw-icon'+(addingLink?' is-on':'')+'" data-kx-price-link-toggle title="'+esc(t('priceWatchAddLink'))+'" aria-label="'+esc(t('priceWatchAddLink'))+'" aria-expanded="'+addingLink+'"'+(adding?' disabled':'')+'>'+KinanIcons.svg('link')+'</button>'+
    '<button type="button" class="pw-icon" data-kx-price-check title="'+esc(t('priceWatchCheckNow'))+'" aria-label="'+esc(t('priceWatchCheckNow'))+'"'+(checking?' disabled':'')+'>'+KinanIcons.svg('reload')+'</button>'+
   '</div>'+
   (addingLink?'<form class="pw-link-form" data-kx-price-link-form><input type="url" name="url" dir="ltr" autocomplete="off" spellcheck="false" required placeholder="'+esc(t('priceWatchAddLinkPlaceholder'))+'" aria-label="'+esc(t('priceWatchAddLink'))+'" value="'+esc(linkValue)+'"><button type="submit" class="pw-mini primary"'+(adding?' disabled':'')+'>'+esc(t('priceWatchAddLinkButton'))+'</button></form>':'')+
   '<div class="pw-list kx-price-watch-list price-watch-popover-list" role="list" aria-live="polite">'+listHTML(state,'popover')+'</div>'+
   '<button type="button" class="price-watch-settings" data-kx-price-settings>'+KinanIcons.svg('settings')+'<span>'+esc(t('priceWatchOpenSettings'))+'</span></button>'+
  '</div>';
 }
 function card(){return document.querySelector('section[data-kx-addon="priceWatch"]')}
 function drawSettings(){
  const section=card();if(!section)return;
  const enabled=section.querySelector('[data-kx-price-enabled]');if(!enabled)return;
  const disabled=privateWindow()||!supported();
  enabled.checked=state?.enabled!==false;
  const notify=section.querySelector('[data-kx-price-notify]');if(notify)notify.checked=state?.notify!==false;
  const minDrop=section.querySelector('[data-kx-price-mindrop]');if(minDrop&&state)minDrop.value=String(state.minDrop??0);
  const interval=section.querySelector('[data-kx-price-interval]');if(interval&&state)interval.value=String(state.intervalMinutes||360);
  const icon=section.querySelector('[data-kx-price-icon]');if(icon)icon.checked=onToolbar();
  const compare=section.querySelector('[data-kx-price-compare-enabled]');if(compare)compare.checked=state?.compare?.enabled!==false;
  drawCouponSettings();
  const summary=section.querySelector('#kxPriceWatchSummary');if(summary)summary.innerHTML=summaryHTML(state);
  const list=section.querySelector('#kxPriceWatchList');if(list)list.innerHTML=listHTML(state,'settings');
  const linkForm=section.querySelector('[data-kx-price-link-form]');
  if(linkForm){
   linkForm.hidden=!addingLink;
   const input=linkForm.querySelector('input');
   if(input&&document.activeElement!==input)input.value=linkValue;
  }
  for(const node of section.querySelectorAll('input,select,button')){
   if(node.hasAttribute('data-kx-price-icon')||node.classList.contains('kx-group-toggle')||node.dataset.kxAction==='price-watch-icons')continue;
   node.disabled=disabled;
  }
  // The settings under the switch follow it; a synthetic change keeps the shared dependent-settings mechanism in step
  // without saving anything (syncing makes the change handler below ignore it).
  syncing=true;
  try{
   enabled.dispatchEvent(new Event('change',{bubbles:true}));
   compare?.dispatchEvent(new Event('change',{bubbles:true}));
  }finally{syncing=false}
 }
 // While a product's stores are being searched, the list is read again every few seconds until the search ends.
 function schedulePoll(){
  if(pollTimer||!state?.items?.some(item=>item.compare?.status==='searching'))return;
  pollTimer=setTimeout(async()=>{
   pollTimer=0;
   const open=$('kxPriceWatchList')||($('priceWatchPopover')&&!$('priceWatchPopover').hidden);
   if(!open)return;
   await load(true);draw();
  },2500);
 }
 function draw(){drawSettings();drawPopover();schedulePoll()}
 function load(force=false){
  if(!supported())return Promise.resolve(null);
  if(loading&&!force)return loading;
  loading=Promise.resolve(api.priceWatchState?.()).then(result=>{
   state=result&&typeof result==='object'?result:null;
   return state;
  }).catch(()=>{state=null;return null}).finally(()=>{loading=null});
  return loading;
 }
 async function mountSettings(){
  if(!$('kxPriceWatchList'))return;
  await load(true);await loadCoupons();
  if($('kxPriceWatchList'))drawSettings();
 }
 function closePriceWatchPopover(){
  const panel=$('priceWatchPopover');if(!panel||panel.hidden)return;
  panel.hidden=true;$('priceWatchToolbar')?.setAttribute('aria-expanded','false');overlay();
 }
 async function openPriceWatchPopover(){
  const panel=$('priceWatchPopover');if(!panel)return;
  if(!panel.hidden)return closePriceWatchPopover();
  closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeVideoSkipPopover();closeScreenshotPopover();
  closeReaderSettings();closeNotePanel();closeToolbarMore();closeTabOverflow();hideMenu();closeTabContext();
  closeCouponsPopover(false);
  panel.hidden=false;panel.setAttribute('aria-label',t('priceWatchTitle'));
  const button=$('priceWatchToolbar'),anchor=button&&!button.hidden&&button.getClientRects().length?button:$('toolbarMore');
  button?.setAttribute('aria-expanded','true');
  positionChromePopover(panel,anchor,410);overlay();
  panel.innerHTML='<p class="kx-note price-watch-loading">'+esc(t('priceWatchLoading'))+'</p>';
  await load(true);drawPopover();
 }
 async function addCurrent(){
  if(privateWindow()||!supported()||adding)return;
  adding++;draw();
  try{
   const result=await api.priceWatchAdd();
   if(result?.ok){
    state=result.state||state;addingLink=false;linkValue='';
    notice(result.updated?'priceWatchUpdated':'priceWatchAdded');
   }else if(result?.error==='no-price')notice('priceWatchNeedPrice');
   else if(result?.error==='no-page')notice('priceWatchNoPage');
   else if(result?.error==='limit')notice('priceWatchLimit');
   else notice('priceWatchCheckFailed');
  }catch{notice('priceWatchCheckFailed')}
  finally{adding--;draw()}
 }
 async function addLink(form){
  if(privateWindow()||!supported()||adding)return;
  const value=String(form.elements.namedItem('url')?.value||'').trim();
  linkValue=value;
  let url='';
  try{url=new URL(value).href}catch{notice('priceWatchAddLinkInvalid');return}
  if(!/^https?:$/.test(new URL(url).protocol)){notice('priceWatchAddLinkInvalid');return}
  adding++;draw();
  try{
   const result=await api.priceWatchAdd({url});
   if(result?.ok){
    state=result.state||state;addingLink=false;linkValue='';
    notice(result.updated?'priceWatchUpdated':'priceWatchAdded');
   }else if(result?.error==='no-price')notice('priceWatchNeedPrice');
   else if(result?.error==='fetch-failed')notice('priceWatchAddLinkFailed');
   else if(result?.error==='limit')notice('priceWatchLimit');
   else notice('priceWatchAddLinkInvalid');
  }catch{notice('priceWatchAddLinkFailed')}
  finally{adding--;draw()}
 }
 async function checkNow(id=''){
  if(privateWindow()||!supported())return;
  if(id)busy.add(id);else checking++;
  draw();
  try{
   const result=await api.priceWatchCheck(id||undefined);
   if(result?.ok){state=result.state||state;notice('priceWatchChecked')}
   else notice('priceWatchCheckFailed');
  }catch{notice('priceWatchCheckFailed')}
  finally{
   if(id)busy.delete(id);else checking=Math.max(0,checking-1);
   draw();
  }
 }
 async function compareItem(id){
  if(privateWindow()||!supported())return;
  try{
   const result=await api.priceWatchCompare(id);
   if(!result?.ok)throw Error('failed');
   state=result.state||state;notice('priceWatchCompareStarted');
  }catch{notice('priceWatchCompareFailed')}
  draw();
 }
 async function answerOffer(itemId,url,action){
  if(privateWindow()||!supported())return;
  if(action==='reject'&&!await kinanConfirm(t('priceWatchMatchRejectAsk'),{confirmLabel:'priceWatchMatchRejectButton'}))return;
  try{
   const result=await api.priceWatchOffer({itemId,url,action});
   if(!result?.ok)throw Error('failed');
   if(state?.items)state={...state,items:state.items.map(item=>item.id!==itemId?item:{...item,
     offers:item.offers.filter(offer=>offer.url!==url)})};
    notice('priceWatchMatchRemovedNotice');
  }catch{notice('kxOperationFailed')}
  draw();
 }
 async function saveCompare(patch,revert){
  if(privateWindow()||!supported()){if(revert)revert();return}
  saving++;
  try{
   const result=await api.priceWatchSettings(patch);
   if(!result?.ok)throw Error('failed');
   const compare={...(state?.compare||{}),stores:{...(state?.compare?.stores||{})}};
   if(typeof patch.compareEnabled==='boolean')compare.enabled=patch.compareEnabled;
   if(patch.store)compare.stores[patch.store.id]=patch.store.on;
   state={...(state||{}),compare};
   draw();notice('kxSettingSaved');
  }catch{if(revert)revert();notice('kxOperationFailed');draw()}
  finally{saving--}
 }
 async function removeItem(id){
  if(privateWindow()||!supported())return;
  try{
   const result=await api.priceWatchRemove(id);
   if(!result?.ok)throw Error('failed');
   state=state?{...state,items:state.items.filter(item=>item.id!==id)}:state;
   if(editingTarget.endsWith(':'+id))editingTarget='';
   draw();notice('priceWatchRemoved');
  }catch{notice('kxOperationFailed')}
 }
 async function clearAll(){
  if(privateWindow()||!supported())return;
  if(!await kinanConfirm(t('priceWatchClearAsk'),{confirmLabel:'priceWatchClearButton'}))return;
  try{
   const result=await api.priceWatchRemove('all');
   if(!result?.ok)throw Error('failed');
   state=state?{...state,items:[]}:state;editingTarget='';
   draw();notice('priceWatchRemoved');
  }catch{notice('kxOperationFailed')}
 }
 async function saveSettings(patch,revert,after){
  if(privateWindow()||!supported()){if(revert)revert();return false}
  saving++;
  try{
   const result=await api.priceWatchSettings(patch);
   if(!result?.ok)throw Error('failed');
   state={...(state||{}),...patch};
   if(after)after();
   draw();notice('kxSettingSaved');
   return true;
  }catch{if(revert)revert();notice('kxOperationFailed');draw();return false}
  finally{saving--}
 }
 async function saveItem(patch,revert){
  if(privateWindow()||!supported()){if(revert)revert();return false}
  saving++;
  try{
   const result=await api.priceWatchSettings(patch);
   if(!result?.ok)throw Error('failed');
   if(state?.items)state={...state,items:state.items.map(item=>{
    if(item.id!==patch.itemId)return item;
    const next={...item};
    if(Object.hasOwn(patch,'target')){next.target=patch.target==null?null:Number(patch.target);next.targetHitAt=0}
    if(typeof patch.notify==='boolean')next.notify=patch.notify;
    return next;
   })};
   draw();if(typeof patch.notify==='boolean')notice('kxSettingSaved');
   return true;
  }catch{if(revert)revert();notice('kxOperationFailed');draw();return false}
  finally{saving--}
 }
 async function saveTarget(id,value){
  const target=Number(value);
  if(!Number.isFinite(target)||target<=0){notice('priceWatchTargetInvalid');return}
  const ok=await saveItem({itemId:id,target});
  if(ok){editingTarget='';notice('priceWatchTargetSaved');draw()}
 }
 async function clearTarget(id){
  const ok=await saveItem({itemId:id,target:null});
  if(ok){editingTarget='';notice('priceWatchTargetCleared');draw()}
 }
 function toggleTarget(id,surface){
  const key=surface+':'+id;
  editingTarget=editingTarget===key?'':key;
  draw();
  if(editingTarget)requestAnimationFrame(()=>{
   const root=document.querySelector(surface==='popover'?'#priceWatchPopover':'section[data-kx-addon="priceWatch"]');
   root?.querySelector('[data-kx-price-target-form="'+CSS.escape(id)+'"]')?.querySelector('input[name="target"]')?.focus();
  });
 }
 function focusLink(){
  requestAnimationFrame(()=>{
   const form=document.querySelector('#priceWatchPopover:not([hidden]) [data-kx-price-link-form], section[data-kx-addon="priceWatch"] [data-kx-price-link-form]:not([hidden])');
   form?.querySelector('input[name="url"]')?.focus();
  });
 }
 // ---- Discount coupons at checkout (electron/coupons.js), the price watcher's checkout half. A button in the
 // address bar appears only on a checkout page, and the bar opens only when that button is pressed (owner 2026-12-22);
 // trying codes is always the person's own press. Built with DOM nodes only.
 let couponState=null,couponProbe=null,couponBusy=false,couponResult=null,couponProbing=false,couponResultHost='';
 // Each way a trial can stop says what really happened (owner 2026-12-12: AliExpress and Amazon showed «لم أجد حقل كوبون»
 // while the field was right there; the apply button or the total was what had not been read).
 const COUPON_ERRORS={'already-applied':'couponsAlreadyApplied','no-field':'couponsNoField','no-apply':'couponsNoApply',
  'no-total':'couponsNoTotal','no-codes':'couponsNoCodes','site-disabled':'couponsDisabledSite'};
 const couponDismissed=new Set();
 const couponsSupported=()=>typeof api.couponsState==='function';
 // The Arabic strings name their blanks in Arabic (the Arabic UI carries no Latin word, qa.js), the English ones in English.
 // The popover's amounts in the popover's language: no Latin currency codes in Arabic text («وفّرت 10 ر.س.»).
 const COUPON_CURRENCY_AR={SAR:'ر.س.',AED:'د.إ.',KWD:'د.ك.',EGP:'ج.م.',USD:'دولار',EUR:'يورو',GBP:'جنيه إسترليني'};
 const couponMoney=(value,currency)=>moneyText(value,locale==='ar'?COUPON_CURRENCY_AR[currency]||'':currency);
 const COUPON_BLANKS={code:'الكود',saving:'التوفير',before:'قبل',after:'بعد',version:'الإصدار',codes:'الأكواد',stores:'المتاجر',n:'العدد'};
 const couponFill=(key,values)=>Object.entries(values||{}).reduce(
  (text,[name,value])=>text.replace('{'+name+'}',String(value)).replace('{'+(COUPON_BLANKS[name]||name)+'}',String(value)),t(key));
 // The coupon sites a code came from, by their names in the popover's language (credit asked by their CC BY 4.0 licence).
 const couponSourceName=id=>t('couponsSrc'+String(id||'').charAt(0).toUpperCase()+String(id||'').slice(1));
 function couponEl(tag,className,text){
  const node=document.createElement(tag);
  if(className)node.className=className;
  if(text!=null)node.textContent=text;
  return node;
 }
 async function loadCoupons(){
  if(!couponsSupported())return null;
  try{couponState=await api.couponsState()}catch{couponState=null}
  drawCouponSettings();
  return couponState;
 }
 function drawCouponSettings(){
  const section=card();if(!section)return;
  const toggle=section.querySelector('[data-kx-coupons-enabled]');
  if(toggle)toggle.checked=couponState?.enabled!==false;
  const meta=section.querySelector('#kxCouponsMeta');
  if(meta&&couponState?.list){
   const parts=[couponFill('couponsListMeta',{version:couponState.list.version,
    codes:couponState.list.codes,stores:couponState.list.stores})];
   if(couponState.disabledSites?.length)
    parts.push(couponFill('couponsDisabledCount',{n:couponState.disabledSites.length}));
   const src=couponState.sources;
   if(src)parts.push(src.fetchedAt?couponFill('couponsSourcesMeta',{codes:src.codes,stores:src.stores}):t('couponsSourcesNone'));
   if(privateWindow())parts.push(t('couponsPrivateNote'));
   meta.textContent=parts.join(' · ');
   // The sources, each a button that opens its site: the attribution their licence asks for.
   if(src?.sources?.length){
    let credit=section.querySelector('#kxCouponsSources');
    if(!credit){credit=couponEl('div','kx-note kx-coupon-sources');credit.id='kxCouponsSources';meta.after(credit)}
    credit.replaceChildren(couponEl('span',null,t('couponsSourcesTitle')));
    for(const source of src.sources){
     const name=couponSourceName(source.id);
     const link=couponEl('button','kx-coupon-source',name);link.type='button';
     link.setAttribute('aria-label',couponFill('couponsSourceOpen',{name}));
     link.onclick=()=>{if(/^https:\/\//.test(source.site))void api.newTab(source.site)};
     credit.append(link);
    }
   }
  }
  const clear=section.querySelector('[data-kx-coupons-clear-disabled]');
  if(clear)clear.disabled=!couponState?.disabledSites?.length;
 }
 function drawCoupons(){
  const panel=$('couponsPopover');if(!panel||panel.hidden)return;
  panel.replaceChildren();
  const head=couponEl('div','pw-head');
  const tile=couponEl('span','pw-head-icon');tile.append(KinanIcons.el('coupon'));
  const close=couponEl('button','pw-close');close.type='button';
  close.setAttribute('aria-label',t('close'));close.append(KinanIcons.el('close'));
  close.onclick=()=>closeCouponsPopover(true);
  head.append(tile,couponEl('strong',null,t('couponsTitle')),close);
  const body=couponEl('div','cp-body');
  if(couponProbe?.host)body.append(couponEl('p','cp-host',couponProbe.host));
  body.append(couponEl('p','pw-note-line',t('couponsNote')));
  if(privateWindow())body.append(couponEl('p','pw-note-line',t('couponsPrivateNote')));
  if(couponResult){
   const box=couponEl('div','cp-result'+(couponResult.best?' is-best':''));
   if(couponResult.best){
    const line=couponEl('span');
    const [beforeCode,afterCode]=couponFill('couponsBest',{code:'{code}',
     saving:couponMoney(couponResult.best.saving,couponResult.currency)}).split('{code}');
    const code=couponEl('b',null,couponResult.best.code);code.dir='ltr';
    line.append(document.createTextNode(beforeCode||''),code,
     document.createTextNode(afterCode||''));
    box.append(line,couponEl('span','cp-was',couponFill('couponsWas',{
     before:couponMoney(couponResult.original,couponResult.currency),
     after:couponMoney(couponResult.best.total,couponResult.currency)})));
    if(couponResult.best.sources?.length)box.append(couponEl('span','cp-was',
     couponFill('couponsFrom',{sources:couponResult.best.sources.map(couponSourceName).join(locale==='ar'?'، ':', ')})));
   }else box.append(couponEl('span',null,t(couponResult.message||'couponsNone')));
   if(couponResult.tried)box.append(couponEl('span','cp-was',
    couponFill('couponsTried',{n:couponResult.tried})));
   body.append(box);
  }
  const actions=couponEl('div','cp-actions');
  const tryButton=couponEl('button','pw-primary');
  tryButton.type='button';tryButton.disabled=couponBusy;
  tryButton.append(KinanIcons.el('coupon'),
   couponEl('span',null,t(couponBusy?'couponsTrying':'couponsTry')));
  tryButton.onclick=()=>void tryCoupons();
  actions.append(tryButton);
  body.append(actions);
  if(!privateWindow()&&couponProbe?.host){
   const disable=couponEl('button','pw-mini',t('couponsDisableSite'));
   disable.type='button';disable.disabled=couponBusy;
   disable.onclick=()=>void disableCouponSite();
   body.append(disable);
  }
  const settings=couponEl('button','price-watch-settings');
  settings.type='button';
  settings.append(KinanIcons.el('settings'),couponEl('span',null,t('couponsOpenSettings')));
  settings.onclick=()=>{closeCouponsPopover(false);kex.openSettings('priceWatch')};
  body.append(settings);
  panel.append(head,body);
 }
 function closeCouponsPopover(dismiss){
  const panel=$('couponsPopover');if(!panel||panel.hidden)return;
  if(dismiss&&couponProbe?.host)couponDismissed.add(couponProbe.host);
  panel.hidden=true;$('couponsButton')?.setAttribute('aria-expanded','false');overlay();
  if(dismiss)$('couponsButton')?.focus({preventScroll:true});
 }
 async function openCouponsPopover(options={}){
  const panel=$('couponsPopover');if(!panel)return;
  if(!panel.hidden&&options.toggle)return closeCouponsPopover(true);
  closeDownloadsPopover();closeSiteInfo();closeBlockReport();closeVideoSkipPopover();closeScreenshotPopover();
  closeReaderSettings();closeNotePanel();closeToolbarMore();closeTabOverflow();hideMenu();closeTabContext();
  closePriceWatchPopover();if(typeof closeMediaPanel==='function')closeMediaPanel();
  panel.hidden=false;panel.setAttribute('aria-label',t('couponsTitle'));
  const button=$('couponsButton');
  button?.setAttribute('aria-expanded','true');
  positionChromePopover(panel,button&&!button.hidden?button:$('secure'),360);overlay();
  drawCoupons();
  if(options.focus!==false)window.KinanFocus?.opened(panel);
  if(!couponState)await loadCoupons();
 }
 async function probeCoupons(deep){
  if(!couponsSupported()||couponProbing||couponBusy)return;
  couponProbing=true;
  try{
   const result=await api.couponsProbe(deep?{deep:true}:undefined);
   couponProbe=result&&result.ok?result:null;
  }catch{couponProbe=null}
  finally{couponProbing=false}
  const button=$('couponsButton');
  const show=!!couponProbe?.checkout;
  if(button)button.hidden=!show;
  if(!show){closeCouponsPopover(false);couponResult=null;couponResultHost='';return}
  if(couponResultHost&&couponResultHost!==couponProbe.host){couponResult=null;couponResultHost=''} // another store's answer never shows here
  const panel=$('couponsPopover');
  // Never opens by itself: only the person's press on the address-bar button opens it (owner 2026-12-22).
  if(panel&&!panel.hidden)drawCoupons();
 }
 async function tryCoupons(){
  if(couponBusy||!couponsSupported())return;
  couponBusy=true;couponResult=null;drawCoupons();
  try{
   const result=await api.couponsTry();
   if(result?.ok)couponResult=result.best||result.restored===false
    ?{...result,message:result.best?'':'couponsRestoreFailed'}
    :{...result,message:'couponsNone'};
   else couponResult={message:COUPON_ERRORS[result?.error]||'couponsFailed'};
  }catch{couponResult={message:'couponsFailed'}}
  finally{couponBusy=false;couponResultHost=couponProbe?.host||'';drawCoupons()}
 }
 async function disableCouponSite(){
  const host=couponProbe?.host;if(!host)return;
  try{
   const result=await api.couponsSettings({disableSite:host});
   if(result?.ok){couponState=result.state||couponState;notice('couponsDisabledSite')}
  }catch{}
  couponDismissed.add(host);
  closeCouponsPopover(false);
  const button=$('couponsButton');if(button)button.hidden=true;
  drawCouponSettings();
 }
 async function updateCouponList(){
  if(!couponsSupported())return;
  try{
   const result=await api.couponsUpdate();
   if(result?.ok){couponState=result.state||couponState;
    notice(result.updated?'couponsUpdated':'couponsUpToDate')}
   else notice(result?.error==='no-feed'?'couponsNoFeed':'couponsUpdateFailed');
  }catch{notice('couponsUpdateFailed')}
  drawCouponSettings();
 }
 $('priceWatchToolbar').onclick=()=>void openPriceWatchPopover();
 $('couponsButton')?.addEventListener('click',()=>void openCouponsPopover({toggle:true}));
 if(couponsSupported()){setTimeout(()=>void probeCoupons(false),800);setInterval(()=>void probeCoupons(false),2000)} // sooner on a slow checkout (owner 2026-12-12)
 document.addEventListener('click',event=>{
  const target=event.target;
  if(target.closest('[data-kx-price-close]')){closePriceWatchPopover();return}
  if(target.closest('[data-kx-price-link-toggle]')){addingLink=!addingLink;draw();if(addingLink)focusLink();return}
  if(target.closest('[data-kx-price-add]')){void addCurrent();return}
  if(target.closest('[data-kx-price-check]')){void checkNow();return}
  const one=target.closest('[data-kx-price-check-item]');
  if(one){void checkNow(one.dataset.kxPriceCheckItem);return}
  if(target.closest('[data-kx-price-settings]')){closePriceWatchPopover();kex.openSettings('priceWatch');return}
  const edit=target.closest('[data-kx-price-target-edit]');
  if(edit){toggleTarget(edit.dataset.kxPriceTargetEdit,edit.closest('#priceWatchPopover')?'popover':'settings');return}
  if(target.closest('[data-kx-price-target-cancel]')){editingTarget='';draw();return}
  const clear=target.closest('[data-kx-price-target-clear]');
  if(clear){void clearTarget(clear.dataset.kxPriceTargetClear);return}
  const bell=target.closest('[data-kx-price-item-notify]');
  if(bell){
   const item=state?.items.find(entry=>entry.id===bell.dataset.kxPriceItemNotify);
   if(item)void saveItem({itemId:item.id,notify:item.notify===false},draw);
   return;
  }
  const compare=target.closest('[data-kx-price-compare]');
  if(compare){void compareItem(compare.dataset.kxPriceCompare);return}
  const rejectOffer=target.closest('[data-kx-price-offer-reject]');
  if(rejectOffer){void answerOffer(rejectOffer.dataset.kxPriceOfferReject,rejectOffer.dataset.url,'reject');return}
  const offer=target.closest('[data-kx-price-offer-open]');
  if(offer){closePriceWatchPopover();void api.newTab(offer.dataset.kxPriceOfferOpen);return}
  const remove=target.closest('[data-kx-price-remove]');
  if(remove){void removeItem(remove.dataset.kxPriceRemove);return}
  if(target.closest('[data-kx-coupons-update]')){void updateCouponList();return}
  if(target.closest('[data-kx-coupons-clear-disabled]')){void api.couponsSettings({clearDisabled:true}).then(result=>{if(result?.ok)couponState=result.state||couponState;drawCouponSettings()}).catch(()=>{});return}
  if(target.closest('[data-kx-price-clear]')){void clearAll();return}
  const open=target.closest('[data-kx-price-open]');
  if(open){
   const item=state?.items.find(entry=>entry.id===open.dataset.kxPriceOpen);
   if(item){closePriceWatchPopover();void api.newTab(item.url)}
  }
 });
 document.addEventListener('submit',event=>{
  const form=event.target;
  if(form.matches?.('[data-kx-price-target-form]')){
   event.preventDefault();event.stopPropagation();
   void saveTarget(form.dataset.kxPriceTargetForm,form.elements.namedItem('target')?.value);
   return;
  }
  if(form.matches?.('[data-kx-price-link-form]')){
   event.preventDefault();event.stopPropagation();
   void addLink(form);
  }
 },true);
 document.addEventListener('input',event=>{
  const field=event.target;
  if(field.matches?.('[data-kx-price-link-form] input'))linkValue=field.value;
 });
 document.addEventListener('change',async event=>{
  if(syncing||saving)return;
  const target=event.target;
  const enabled=target.closest?.('[data-kx-price-enabled]');
  if(enabled){
   const next=enabled.checked;
   void saveSettings({enabled:next},()=>{enabled.checked=!next;syncing=true;try{enabled.dispatchEvent(new Event('change',{bubbles:true}))}finally{syncing=false}},()=>{
    // The toolbar icon follows the watcher: off here turns its switch off in Customize › Icons, on turns it back on.
    const icon=enabled.closest('section')?.querySelector('[data-kx-price-icon]');
    if(icon&&icon.checked!==next){icon.checked=next;icon.dispatchEvent(new Event('change',{bubbles:true}))}
   });
   return;
  }
  const couponsSwitch=target.closest?.('[data-kx-coupons-enabled]');
  if(couponsSwitch){
   const next=couponsSwitch.checked;couponsSwitch.disabled=true;
   try{
    const result=await api.couponsSettings({enabled:next});
    if(!result?.ok)throw Error('not-saved');
    couponState=result.state||couponState;notice('kxSettingSaved');void probeCoupons(true);
   }catch{couponsSwitch.checked=!next;notice('kxOperationFailed')}
   finally{couponsSwitch.disabled=false}
   return;
  }
  const compareSwitch=target.closest?.('[data-kx-price-compare-enabled]');
  if(compareSwitch){const next=compareSwitch.checked;void saveCompare({compareEnabled:next},()=>{compareSwitch.checked=!next});return}
  const notify=target.closest?.('[data-kx-price-notify]');
  if(notify){const next=notify.checked;void saveSettings({notify:next},()=>{notify.checked=!next});return}
  const minDrop=target.closest?.('[data-kx-price-mindrop]');
  if(minDrop){const next=Number(minDrop.value);void saveSettings({minDrop:next},()=>{if(state)minDrop.value=String(state.minDrop??0)});return}
  const interval=target.closest?.('[data-kx-price-interval]');
  if(interval){const next=Number(interval.value);void saveSettings({intervalMinutes:next},()=>{if(state)interval.value=String(state.intervalMinutes||360)})}
 });
 window.addEventListener('focus',()=>{
  if($('kxPriceWatchList')||($('priceWatchPopover')&&!$('priceWatchPopover').hidden))void load(true).then(draw);
 });
 return{mountSettings,load,closePopover:closePriceWatchPopover,openPopover:openPriceWatchPopover,
  openCoupons:openCouponsPopover,closeCoupons:closeCouponsPopover,probeCoupons,get state(){return state},
  INTERVALS,MIN_DROPS};
})();
// The shell (app-toolbar.js, app.js) calls these by name; the module itself keeps its state private.
window.KINAN_PRICE_WATCH=KINAN_PRICE_WATCH;
function openPriceWatchPopover(){return KINAN_PRICE_WATCH.openPopover()}
function closePriceWatchPopover(){return KINAN_PRICE_WATCH.closePopover()}
function openCouponsPopover(){return KINAN_PRICE_WATCH.openCoupons({toggle:true})}
function closeCouponsPopover(){return KINAN_PRICE_WATCH.closeCoupons(false)}
