 // Fonts installed on this computer, listed by Chromium's queryLocalFonts (allowed for KINAN's own window only,
 // see downloads-controller.js). Windows can hold hundreds of families, so the list loads in the background and is
 // drawn and searched in place. A native select built every option on each redraw, closed itself on the first one
 // (so the fonts only appeared on a second try) and drew the accent focus ring around the whole control and its list.
 const FONT_CHEVRON='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M6 9.5l6 6 6-6"/></svg>';
 const FONT_SEARCH='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="11" cy="11" r="6.5"/><path d="M16 16l4 4"/></svg>';
 let localFonts=null,localFontState='idle',localFontPicking=false,fontQuery='',fontOpen=false,fontActive=-1,fontLoad=null;
 const fontKey=name=>String(name).toLocaleLowerCase().replace(/[\s._\-()]+/g,'');
 // silent: the warm-up when the appearance window opens (the first query takes ~5s on Windows, every later one a few ms),
 // so the list is ready by the time Fonts is opened; a failed warm-up says nothing and the next real request tries again.
 function loadLocalFonts(silent){
  if(localFontState==='ready'||localFontState==='denied')return Promise.resolve(localFonts);
  if(fontLoad)return fontLoad;
  localFontState='loading';syncFontPicker();
  fontLoad=(async()=>{
   try{
    const all=await window.queryLocalFonts();
    localFonts=[...new Set(all.map(f=>f.family).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
    localFontState='ready';
   }catch{if(silent){localFontState='idle';fontLoad=null;return null}localFontState='denied';localFonts=null;h.notify('kxLookFontLocalDenied')}
   syncFontPicker();
   return localFonts;
  })();
  return fontLoad;
 }
 // Every family for the current query (800+ on some machines). The rows are cheap buttons and the CSS skips painting the
 // ones off screen; an earlier cap of 60 hid most of the installed fonts unless the user knew to search.
 function fontList(l){
  if(localFontState==='idle'||localFontState==='loading')return {html:'',note:tr('kxLookFontLoading')};
  if(localFontState==='denied')return {html:'',note:tr('kxLookFontLocalDenied')};
  const all=localFonts||[],query=fontQuery.trim(),key=fontKey(query);
  const names=query?all.filter(name=>fontKey(name).includes(key)):all;
  if(!names.length)return {html:'',note:tr('kxLookFontNone')};
  return {
   html:names.map(name=>'<button type="button" class="kx-font-row'+(name===l.fontLocal?' km-chosen':'')+'" data-kx-font-row data-kx-font-option="'+esc(name)+'" role="option" aria-selected="'+(name===l.fontLocal?'true':'false')+'"><span dir="auto">'+esc(name)+'</span></button>').join(''),
   note:''
  };
 }
 function localFontPicker(l){
  if(localFontState==='idle')queueMicrotask(()=>{void loadLocalFonts()});
  const list=fontList(l);
  return '<div class="kx-font-pick" data-kx-font-pick><button type="button" class="kx-font-trigger" data-kx-font-toggle aria-haspopup="listbox" aria-expanded="'+(fontOpen?'true':'false')+'"><span class="kx-font-value">'+esc(l.fontLocal||tr('kxLookFontLocalPick'))+'</span>'+FONT_CHEVRON+'</button>'+
   '<div class="kx-font-panel" data-kx-font-panel'+(fontOpen?'':' hidden')+'><div class="kx-font-search">'+FONT_SEARCH+'<input type="text" data-kx-font-search value="'+esc(fontQuery)+'" placeholder="'+tr('kxLookFontSearch')+'" aria-label="'+tr('kxLookFontSearch')+'" autocomplete="off" spellcheck="false"></div>'+
   '<div class="kx-font-list" data-kx-font-list role="listbox" aria-label="'+tr('kxLookFontLocal')+'">'+list.html+'</div>'+
   '<p class="kx-font-note" data-kx-font-note'+(list.note?'':' hidden')+'>'+esc(list.note)+'</p></div></div>';
 }
 // Repaints the open picker only: the list arriving, a keystroke and a choice never rebuild the whole window.
 function syncFontPicker(){
  const wrap=document.querySelector('[data-kx-font-pick]');if(!wrap)return;
  const l=ensure().look,list=fontList(l),value=wrap.querySelector('.kx-font-value'),
   body=wrap.querySelector('[data-kx-font-list]'),note=wrap.querySelector('[data-kx-font-note]');
  if(value)value.textContent=l.fontLocal||tr('kxLookFontLocalPick');
  if(body)body.innerHTML=list.html;
  if(note){note.textContent=list.note;note.hidden=!list.note}
 }
 function openFontPicker(wrap){
  if(!wrap)return;fontOpen=true;
  const panel=wrap.querySelector('[data-kx-font-panel]');
  if(panel)panel.hidden=false;
  wrap.querySelector('[data-kx-font-toggle]')?.setAttribute('aria-expanded','true');
  fontQuery='';fontActive=-1;
  const search=wrap.querySelector('[data-kx-font-search]');
  if(search)search.value='';
  syncFontPicker();
  void loadLocalFonts();
  requestAnimationFrame(()=>search?.focus());
 }
 function closeFontPicker(wrap){
  if(!wrap)return;fontOpen=false;fontActive=-1;
  const panel=wrap.querySelector('[data-kx-font-panel]');
  if(panel)panel.hidden=true;
  wrap.querySelector('[data-kx-font-toggle]')?.setAttribute('aria-expanded','false');
 }
 function chooseLocalFont(name){
  if(!name)return;
  const l=ensure().look;l.fontLocal=name;l.font='local';
  ensure().look=window.KINAN_THEME.normalizeLook(l);
  localFontPicking=false;save();appearance();
  const wrap=document.querySelector('[data-kx-font-pick]');
  closeFontPicker(wrap);
  document.querySelectorAll('[data-kx-look-font]').forEach(b=>b.classList.toggle('selected',b.dataset.kxLookFont==='local'));
  syncFontPicker();
  wrap?.querySelector('[data-kx-font-toggle]')?.focus();
 }
 function layoutSection(){
  const l=ensure().look;
  // Fonts (design v2): the family, then the text size and weight. The tab corners and the spacing live in Tabs.
  return group('kxLookFont',segStrip('kxLookFont','data-kx-look-font',l.font,[['plex','kxLookFontPlex'],['cairo','kxLookFontCairo'],['rubik','kxLookFontRubik'],['almarai','kxLookFontAlmarai'],['tahoma','kxLookFontTahoma'],['system','kxLookFontSystem'],['local','kxLookFontLocal']],true)+
    (l.font==='local'||localFontPicking?localFontPicker(l):'')+
    interfaceSize()+
    segmented('kxFontWeight','data-kx-look-font-weight',l.fontWeight,[['regular','kxFontRegular'],['medium','kxFontMedium']])+
    segmented('kxIconStroke','data-kx-look-icon-stroke',l.iconStroke,[['thin','kxIconThin'],['light','kxIconLight'],['regular','kxIconRegular']]));
 }
