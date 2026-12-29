'use strict';
// Address bar suggestions (moved verbatim from ui/app-panels.js; same global scope, loads right after it).
// Address bar suggestions: open tabs ("switch to tab"), bookmarks and history matching what is typed,
// computed locally from what the browser already shows. Nothing is sent anywhere while typing.
// Batch 3 (Sami), like Chrome: focusing the field with nothing typed (or the page's own address still selected) lists
// the recent searches and pages (clock icon); typing filters them together with tabs and bookmarks. Each search or page
// row shows × on hover (and Shift+Delete on the highlighted row) to remove it from the history (forgetSuggestion).
// Private windows only request local matches after typing and never retain visits. The Home search box uses the same rows.
let addressSuggestions=[],addressSuggestIndex=-1,addressSuggestTimer=null;
function closeAddressSuggest(){
 const box=$('addressSuggest');if(addressSuggestTimer){clearTimeout(addressSuggestTimer);addressSuggestTimer=null}
 addressSuggestions=[];addressSuggestIndex=-1;
 $('address')?.setAttribute('aria-expanded','false');$('address')?.removeAttribute('aria-activedescendant');
 if(!box||box.hidden)return;hideSuggestCard(box,$('addressForm'));overlay();
}
const suggestHistory=()=>browser.private?[]:browser.history||[];
function refreshOpenSuggestions(){
 if($('addressSuggest')?.hidden===false)refreshAddressSuggest();
 if($('homeSuggest')?.hidden===false&&$('query').getAttribute('aria-expanded')==='true'){
  refreshHomeSuggest();
  if(homeSuggestions.length)paintHomeSuggest();else closeHomeSuggest(true);
 }
}
const retainedSuggestions=()=>visibleVisits(suggestHistory(),refreshOpenSuggestions);
function addressMatches(query,withTabs=true){
 const q=query.trim().toLocaleLowerCase();if(!q)return [];
 const words=q.split(/\s+/).filter(Boolean);
 const hit=(title,url)=>{const text=(String(title||'')+' '+String(url||'')).toLocaleLowerCase();return words.every(w=>text.includes(w))};
 const seen=new Set(),out=[];
 const add=(item,limit,kind)=>{if(out.filter(x=>x.kind===kind).length>=limit||seen.has(item.url))return;seen.add(item.url);out.push({...item,kind})};
 const visits=retainedSuggestions();
 for(const s of KINAN_SUGGEST.matching(visits,query,4))if(s.kind==='search')add({title:s.query,query:s.query,url:s.url},4,'search');
 if(withTabs)for(const tab of browser.tabs||[])if(tab.id!==browser.activeId&&validURL(tab.url)&&hit(tab.title,tab.url))add({id:tab.id,title:tab.title,url:tab.url},3,'tab');
 for(const b of browser.bookmarks||[])if(validURL(b.url)&&hit(b.title,b.url))add({title:b.title,url:b.url},4,'bookmark');
 for(const h of visits)if(validURL(h.url)&&!KINAN_SUGGEST.searchQuery(h.url)&&hit(h.title,h.url))add({title:h.title,url:h.url},4,'history');
 return out.slice(0,10);
}
// UX audit 2026-12-11 (item 9): anything typed is first offered as a search («ابحث عن …», the person's engine), even with
// no history and for words that look like an address; a recent search of the same words is not listed twice.
function addressSuggestFor(typed){
 const query=typed.trim(),same=query.toLocaleLowerCase();
 const web={kind:'web',title:query,query,url:KINAN_ADDRESS.searchURL(query,browser.searchEngine)};
 return [web,...addressMatches(typed).filter(s=>!(s.kind==='search'&&String(s.query).trim().toLocaleLowerCase()===same))].slice(0,10);
}
// Nothing typed yet: the recent searches and pages, newest first.
const recentSuggestions=()=>KINAN_SUGGEST.recent(retainedSuggestions(),8).map(s=>s.kind==='search'?{kind:'search',title:s.query,query:s.query,url:s.url}:{kind:'history',title:s.title,url:s.url});
// Addresses are shown readable (%D8%A7… as letters), as in Chrome's list.
const suggestURL=url=>{try{return decodeURI(url)}catch{return url}};
function suggestRowsHtml(list,index,idPrefix){
 const icon={tab:'tab-search',bookmark:'star-filled',history:'clock',search:'clock',web:'search'},label={tab:'addressSwitchTab',bookmark:'bookmarks'};
 const searchFor=q=>{const [a,b='']=t('addressSearchFor').split('{0}');return esc(a)+'<bdi>'+esc(q)+'</bdi>'+esc(b)};
 return list.map((s,i)=>{const removable=!browser.private&&(s.kind==='search'||s.kind==='history');
  return '<div class="address-suggest-row'+(i===index?' selected':'')+'" role="option" id="'+idPrefix+i+'" aria-selected="'+(i===index)+'" data-suggest-index="'+i+'">'+
  '<span class="address-suggest-icon" aria-hidden="true">'+KinanIcons.svg(icon[s.kind])+'</span><span class="address-suggest-text"><b>'+(s.kind==='web'?searchFor(s.query):'<bdi>'+esc(s.kind==='search'?s.query:localText(s.title,'webPage'))+'</bdi>')+'</b>'+(s.kind==='search'||s.kind==='web'?'':'<small><bdi dir="ltr">'+esc(suggestURL(s.url))+'</bdi></small>')+'</span>'+
  (label[s.kind]?'<span class="address-suggest-kind">'+esc(t(label[s.kind]))+'</span>':'')+
  (removable?'<button type="button" class="address-suggest-remove" tabindex="-1" data-suggest-remove="'+i+'" title="'+esc(t('suggestRemove'))+'" aria-label="'+esc(t('suggestRemove'))+'">'+KinanIcons.svg('close')+'</button>':'')+'</div>'}).join('');
}
// The open list and its field are one card (like Chrome): the card's outline is laid over the field from its top edge and
// the rows start right under it; the field drops its border and keeps only its top corners while open.
function placeSuggestCard(box,field){
 const r=field.getBoundingClientRect();
 Object.assign(box.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',paddingTop:Math.max(0,r.height-1)+'px'});
}
// The Home field grows and moves down when it takes focus (home-brave.css, .35s): the list follows it frame by frame
// until the field settles, so the field's lower edge, the one divider and the list always meet.
let suggestFollow=0;
function followSuggestCard(box,field){
 cancelAnimationFrame(suggestFollow);const until=performance.now()+450;
 const step=()=>{if(box.hidden||!field.classList.contains('suggest-open'))return;placeSuggestCard(box,field);if(performance.now()<until)suggestFollow=requestAnimationFrame(step)};
 suggestFollow=requestAnimationFrame(step);
}
// Motion system: one highlight glides over the rows (data-km-hl); a card that was closed unfolds from the field (km-unfold).
function showSuggestCard(box,field,rows){
 const unfold=box.hidden?' km-unfold':'';
 box.innerHTML='<div class="address-suggest-list'+unfold+'" data-km-hl=".address-suggest-row" data-km-hl-list>'+rows+'</div>';field.classList.add('suggest-open');
 placeSuggestCard(box,field);if(field.closest('#homeView'))followSuggestCard(box,field);
 box.querySelector('.address-suggest-row.selected')?.scrollIntoView({block:'nearest'});
}
// A window resize must keep the open suggestion card attached to its actual field.
let suggestResizeFrame=0;
window.addEventListener('resize',()=>{
 if(suggestResizeFrame)return;
 suggestResizeFrame=requestAnimationFrame(()=>{
  suggestResizeFrame=0;
  for(const [id,field] of [['addressSuggest',$('address')?.closest('.address')],['homeSuggest',$('quickSearch')]]){
   const box=$(id);
   if(box&&!box.hidden&&!box.classList.contains('suggest-leaving')&&field?.getClientRects().length)placeSuggestCard(box,field);
  }
 });
});
function hideSuggestCard(box,field){box.hidden=true;box.innerHTML='';field?.classList.remove('suggest-open')}
function paintAddressSuggest(){
 const box=$('addressSuggest'),input=$('address');if(!box||!input)return;
 if(clipboardPanelOpen())closeClipboardPanel();
 const field=input.closest('.address');
 if(!addressSuggestions.length){if(!box.hidden){hideSuggestCard(box,field);overlay()}input.setAttribute('aria-expanded','false');input.removeAttribute('aria-activedescendant');return}
 showSuggestCard(box,field,suggestRowsHtml(addressSuggestions,addressSuggestIndex,'addressSuggest'));
 const wasHidden=box.hidden;box.hidden=false;input.setAttribute('aria-expanded','true');
 if(addressSuggestIndex>=0)input.setAttribute('aria-activedescendant','addressSuggest'+addressSuggestIndex);else input.removeAttribute('aria-activedescendant');
 if(wasHidden)overlay(true);
}
// «لصق والانتقال» in the address field's menu (electron/context-menus.js): what was copied goes where Enter would take it.
function addressPasteAndGo(text){
 const value=String(text||'').trim();closeAddressSuggest();if(!value||$('address').readOnly)return false;
 $('address').value=value;navigate(value);$('address').blur();return true;
}
function openAddressSuggestion(s){
 if(s.kind==='tab'&&browser.tabs.some(tab=>tab.id===s.id)){api.activate(s.id).catch(()=>notice('tabActionError'));$('address').blur();return}
 navigate(s.kind==='search'?s.query:s.url);$('address').blur();
}
// The field shows the page's address (selected on focus): that is not typing, so the recent list is offered.
const addressTyped=()=>{const a=$('address');return a.value===(a.dataset.shown??'')||a.value===current()?.url?'':a.value};
function refreshAddressSuggest(){
 const typed=addressTyped();addressSuggestions=typed.trim()?addressSuggestFor(typed):recentSuggestions();addressSuggestIndex=-1;paintAddressSuggest();
 if(!browser.private||!typed.trim())return;
 const list=addressSuggestions;
 api.privateSuggest(typed).then(rows=>{
  if(list!==addressSuggestions||typed!==addressTyped()||document.activeElement!==$('address'))return;
  for(const row of rows){
   if(list.length>=10||list.some(item=>item.url===row.url))continue;
   list.push({...row,kind:'history'});
  }
  paintAddressSuggest();
 }).catch(()=>{});
}
$('address').addEventListener('input',()=>{
 if(addressSuggestTimer)clearTimeout(addressSuggestTimer);
 addressSuggestTimer=setTimeout(()=>{addressSuggestTimer=null;if(document.activeElement!==$('address'))return;
  refreshAddressSuggest()},70);
});
$('address').addEventListener('keydown',e=>{
 // Esc ends editing in one press (Chrome): suggestions close, the page's address returns, the field lets go and the raise is released.
 if(e.key==='Escape'){e.preventDefault();e.stopPropagation();closeAddressSuggest();$('address').blur();showAddress(homeActive()?'':tabAddress(current()));return}
 if(!addressSuggestions.length||$('addressSuggest').hidden)return;
 if(e.key==='ArrowDown'||e.key==='ArrowUp'){
  e.preventDefault();const n=addressSuggestions.length;
  addressSuggestIndex=e.key==='ArrowDown'?(addressSuggestIndex+1)%n:(addressSuggestIndex<=0?n-1:addressSuggestIndex-1);paintAddressSuggest();
 }
 else if(e.key==='Delete'&&e.shiftKey&&addressSuggestIndex>=0){e.preventDefault();forgetSuggestion('address',addressSuggestIndex)}
});
// Typing keeps its caret: opening the suggestions lifts the shell above the page, and Windows can hand the
// field back with all its text selected, so the next letter would replace what was typed.
let addressCaret=null,addressClickFocus=false;
const keepAddressCaret=()=>{const a=$('address');if(document.activeElement===a)addressCaret={value:a.value,start:a.selectionStart,end:a.selectionEnd,at:Date.now()}};
for(const type of ['input','keyup','select'])$('address').addEventListener(type,keepAddressCaret);
$('address').addEventListener('focus',()=>{
 const a=$('address'),c=addressCaret;
 if(!addressClickFocus&&c&&Date.now()-c.at<1500&&c.value===a.value&&c.start!==null)requestAnimationFrame(()=>{if(document.activeElement===a&&a.value===c.value)a.setSelectionRange(c.start,c.end)});
});
// The first click selects the whole address (like other browsers); later clicks place the caret.
$('address').addEventListener('pointerdown',()=>{addressClickFocus=document.activeElement!==$('address')});
$('address').addEventListener('pointerup',()=>{
 const a=$('address');if(!addressClickFocus)return;addressClickFocus=false;
 if(a.selectionStart===a.selectionEnd){a.select();keepAddressCaret()}
});
// The shell is lifted above the page when the address gets focus, before any typing: lifting it moves the
// window's keyboard focus on Windows, and doing that between two letters cut the typing short.
$('address').addEventListener('focus',()=>{if($('address').dataset.raised!=='1'){$('address').dataset.raised='1';overlay()}});
// Focusing the field offers the recent searches and pages before anything is typed (after the shell is lifted).
$('address').addEventListener('focus',()=>setTimeout(()=>{if(document.activeElement===$('address')&&$('addressSuggest').hidden)refreshAddressSuggest()},0));
$('address').addEventListener('blur',()=>setTimeout(()=>{if(document.activeElement!==$('address')){closeAddressSuggest();if($('address').dataset.raised==='1'){delete $('address').dataset.raised;overlay()}}},120));
$('addressSuggest').addEventListener('pointerdown',e=>{
 const remove=e.target.closest('[data-suggest-remove]');
 if(remove){e.preventDefault();e.stopPropagation();forgetSuggestion('address',Number(remove.dataset.suggestRemove));return}
 const row=e.target.closest('[data-suggest-index]');if(!row)return;
 e.preventDefault();const s=addressSuggestions[Number(row.dataset.suggestIndex)];closeAddressSuggest();if(s)openAddressSuggestion(s);
});
// Removing a suggestion (× or Shift+Delete): gone from the list at once, and from the history (every visit of that page,
// or every results page of those words). The window's own copy of the history is trimmed the same way, so it does
// not come back before the next state arrives.
function forgetSuggestion(where,index){
 const list=where==='home'?homeSuggestions:addressSuggestions,s=list[index];
 if(!s||(s.kind!=='search'&&s.kind!=='history')||browser.private)return;
 const item=s.kind==='search'?{kind:'search',query:s.query}:{kind:'history',url:s.url};
 browser.history=(browser.history||[]).filter(h=>!KINAN_SUGGEST.forgets(item,h));
 api.historyForget(item).then(ok=>{if(ok===false)notice('kxOperationFailed')}).catch(()=>notice('kxOperationFailed'));
 if(where==='home'){const keep=homeSuggestIndex;refreshHomeSuggest();homeSuggestIndex=Math.min(keep,homeSuggestions.length-1);paintHomeSuggest()}
 else{const keep=addressSuggestIndex;refreshAddressSuggest();addressSuggestIndex=Math.min(keep,addressSuggestions.length-1);paintAddressSuggest()}
}
