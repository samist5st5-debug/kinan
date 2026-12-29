/* KINAN Browser site styles «مظهر الموقع»: one saved rule per site, built without writing a line of CSS.
   A classic script that shares the global scope of app*.js, like the other panels: api, t, esc, $, showDialog,
   closeDialog, notice and kinanConfirm come from the files loaded before it.
   On a page the editor is the unfolded part of the «مظهر الموقع» window (ui/site-dark.js); a saved rule edited from
   Settings opens it as a dialog, since no page is under it.
   Flow: the person opens this on a page, presses «اختيار عنصر», the window closes, the page preload draws the picker
   (read-only: it never touches the site's own JavaScript), and the chosen selector comes back through
   kinan:site-style-picked to the same tab's editor. Why close first: the picker covers the page and a modal over it
   would hide what is being picked, and a click in the page is what selects. Everything typed before picking is kept
   in this module's state and put back when the editor returns.
   A rule saved on a parent domain (with «نطاقات فرعية») applies to every host under it; editing a child page opens
   that parent's rule instead of writing a second copy, so one site never ends up with two competing sheets.
   Private rules exist only for the current window and cannot be imported or exported. */
const KinanSiteStyles=(()=>{
 'use strict';
 const FONT_KEYS=[['','siteStylesFontDefault'],['system','siteStylesFontSystem'],['sans','siteStylesFontSans'],['serif','siteStylesFontSerif'],['mono','siteStylesFontMono'],['tahoma','siteStylesFontTahoma'],['verdana','siteStylesFontVerdana'],['noto-kufi','siteStylesFontKufi'],['noto-naskh','siteStylesFontNaskh'],['amiri','siteStylesFontAmiri'],['cairo','siteStylesFontCairo']];
 const FONT_SIZES=[0,12,13,14,15,16,17,18,20,22,24,28,32,40,48];
 const TEXT_SCALES=[0,80,85,90,95,100,105,110,115,120,125,130,140,150];
 const LINE_HEIGHTS=[0,1,1.2,1.4,1.5,1.6,1.8,2];
 const MAX_WIDTHS=[0,560,640,720,800,900,1024,1200,1440];
 const MAX_CSS=65536;
 const EMPTY={hide:false,disableBackdropBlur:null,fontSize:0,textScale:0,fontFamily:'',color:'',background:'',maxWidth:0,lineHeight:0};
 const ERROR_KEYS={tooLarge:'siteStylesErrorTooLarge',comment:'siteStylesErrorComment',import:'siteStylesErrorImport',script:'siteStylesErrorScript',externalUrl:'siteStylesErrorExternal',dataTooLarge:'siteStylesErrorData',empty:'siteStylesErrorEmpty',host:'siteStylesErrorHost',selector:'siteStylesErrorSelector',limit:'siteStylesErrorLimit',save:'siteStylesErrorSave',url:'siteStylesErrorUrl',private:'siteStylesPrivate'};
 let editor=null,pending=null,listCache=[],listQuery='',listGeneration=0,searchTimer=0,measureTimer=0;
 const byId=id=>document.getElementById(id);
 // Where the editor is drawn: inside the address-bar window, or the dialog opened from Settings.
 const root=()=>editor?.panel||byId('dialogRoot');
 const within=target=>!!editor&&!!target?.closest?.(editor.panel?'#siteLookEditor':'#dialogRoot[data-dialog-kind="site-styles"]');
 const isPrivate=()=>{try{return !!browser?.private}catch{return false}};
 const ready=()=>{try{return typeof api==='object'&&api&&typeof api.siteStyleState==='function'}catch{return false}};
 const toast=key=>{try{notice(key)}catch{}};
 const errorText=code=>t(ERROR_KEYS[code]||'siteStylesErrorSave');
 const countOf=rule=>{const n=rule&&rule.lastMatch?Number(rule.lastMatch.count):NaN;return Number.isFinite(n)?Math.max(0,n):-1};
 const hexOk=value=>!value||/^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(String(value).trim());
 const num=value=>{const n=Math.floor(Number(value));return Number.isFinite(n)&&n>0?n:0};
 function optionLabel(name,value){
  if(value===0)return t('siteStylesValueDefault');
  if(name==='fontFamily'){const hit=FONT_KEYS.find(pair=>pair[0]===value);return t(hit?hit[1]:'siteStylesFontDefault')}
  if(name==='textScale')return value+'%';
  return name==='lineHeight'?String(value):value+'px';
 }
 function selectField(name,label,values){
  const current=editor.options[name];
  return '<label class="ss-field"><span>'+esc(t(label))+'</span><select data-ss-opt="'+name+'">'+
   values.map(value=>'<option value="'+esc(String(value))+'"'+(String(value)===String(current)?' selected':'')+'>'+esc(optionLabel(name,value))+'</option>').join('')+
  '</select></label>';
 }
 function hexField(name,label){
  const value=editor.options[name]||'';
  return '<label class="ss-field"><span>'+esc(t(label))+'</span><span class="ss-hex">'+
   '<input type="text" dir="ltr" autocomplete="off" spellcheck="false" maxlength="9" placeholder="#1f2430" data-ss-opt="'+name+'" value="'+esc(value)+'">'+
   '<span class="ss-swatch" data-ss-swatch="'+name+'" aria-hidden="true"></span>'+
   '<button type="button" class="k-ib" data-ss-clear="'+name+'" data-k-tip="'+esc(t('siteStylesClear'))+'" aria-label="'+esc(t('siteStylesClear'))+'">'+KinanIcons.svg('close',{size:14})+'</button>'+
  '</span></label>';
 }
 function countLine(){
  if(!editor.selector)return ''; // the line above already says «the whole page»
  if(editor.count<0)return '<span>'+esc(t('siteStylesMatchesUnknown'))+'</span>';
  if(!editor.count)return '<span class="ss-stale">'+esc(t('siteStylesNoLongerMatches'))+'</span>';
  return '<span>'+esc(t('siteStylesMatchCount'))+' <bdi dir="ltr">'+editor.count+'</bdi></span>';
 }
 function dialogMarkup(){
  const o=editor.options,canPick=!!editor.tabId;
  // Explanations sit behind KINAN's «?» tips; every action is an icon with its name as the tip.
  const help=(...keys)=>window.KINAN_HINT?.mark(keys.map(key=>t(key)))||'';
  const iconButton=(attr,icon,key,extra='')=>'<button type="button" class="k-ib'+extra+'" '+attr+' data-k-tip="'+esc(t(key))+'" aria-label="'+esc(t(key))+'">'+KinanIcons.svg(icon)+'</button>';
  return (editor.panel?'':'<h2 class="ss-title">'+esc(t('siteStyles'))+'<bdi dir="ltr" class="ss-host">'+esc(editor.host)+'</bdi></h2>')+
   (editor.inherited?'<p class="ss-inherit">'+esc(t('siteStylesInherited'))+'</p>':'')+
   '<div class="ss-target">'+
    '<div class="ss-target-text"><code '+(editor.selector?'dir="ltr"':'class="is-whole"')+' data-ss-selector>'+esc(editor.selector||t('siteStylesWholePage'))+'</code><small data-ss-count>'+countLine()+'</small></div>'+
    '<div class="k-ib-row ss-target-actions">'+
     (canPick?iconButton('data-ss-pick','target','siteStylesPickTip'):'')+
     (editor.selector?iconButton('data-ss-clear-target','reset','siteStylesWholePageTip'):'')+
     '<label class="k-ib ss-hide" data-k-tip="'+esc(t('siteStylesHide'))+'"><input type="checkbox" data-ss-opt="hide" aria-label="'+esc(t('siteStylesHide'))+'"'+(o.hide?' checked':'')+'>'+KinanIcons.svg('eye-off')+'</label>'+
    '</div>'+
   '</div>'+
   '<div class="ss-options">'+
    selectField('fontSize','siteStylesFontSize',FONT_SIZES)+
    selectField('textScale','siteTextSize',TEXT_SCALES)+
    selectField('fontFamily','siteStylesFontFamily',FONT_KEYS.map(pair=>pair[0]))+
    hexField('color','siteStylesColor')+
    hexField('background','siteStylesBackground')+
    selectField('maxWidth','siteStylesMaxWidth',MAX_WIDTHS)+
    selectField('lineHeight','siteStylesLineHeight',LINE_HEIGHTS)+
   '</div>'+
   '<label class="ss-check site-info-permission"><span>'+esc(t('siteStylesDisableBackdropBlur'))+help('siteStylesDisableBackdropBlurHint')+'</span>'+
    '<input type="checkbox" role="switch" data-ss-opt="disableBackdropBlur"'+(o.disableBackdropBlur===true?' checked':'')+'></label>'+
   '<label class="ss-field"><span>'+esc(t('siteStylesAdvanced'))+help('siteStylesAdvancedHint')+'</span>'+
    '<textarea data-ss-css dir="ltr" rows="6" spellcheck="false" maxlength="'+MAX_CSS+'" placeholder="'+esc(t('siteStylesAdvancedPlaceholder'))+'"></textarea></label>'+
   '<label class="ss-check site-info-permission"><span>'+esc(t('siteStylesSubdomains'))+help('siteStylesSubdomainsHint','siteStylesScopeNote')+'</span>'+
    '<input type="checkbox" role="switch" data-ss-opt="subdomains"'+(editor.subdomains?' checked':'')+'></label>'+
   '<p class="ss-error" data-ss-error role="alert" hidden></p>'+
   '<div class="k-ib-row ss-actions">'+
    (editor.existing?iconButton('data-ss-delete','trash','siteStylesDelete',' is-danger'):'')+
    iconButton('data-ss-save','save','siteStylesSave',' is-primary')+
   '</div>';
 }
 function paintSwatches(){
  const box=root();
  if(!box)return;
  for(const key of ['color','background']){
   const swatch=box.querySelector('[data-ss-swatch="'+key+'"]');
   if(!swatch)continue;
   const value=(editor.options[key]||'').trim();
   swatch.style.background=hexOk(value)?value:'';
   swatch.classList.toggle('is-empty',!value);
  }
 }
 function draw(){
  // Parsed like the dark part's icons (site-dark.js); every value in the markup is escaped.
  if(editor.panel)editor.panel.replaceChildren(document.createRange().createContextualFragment(dialogMarkup()));
  else showDialog(dialogMarkup(),'site-styles');
  const box=root()?.querySelector('[data-ss-css]');
  if(box)box.value=editor.css||'';
  paintSwatches();
  if(editor.panel)window.KINAN_SITE_DARK?.place();
 }
 function showError(text){
  const line=root()?.querySelector('[data-ss-error]');
  if(!line)return;
  line.textContent=text||'';
  line.hidden=!text;
 }
 function readFields(){
  const host=editor&&root();
  if(!host)return;
  const field=name=>host.querySelector('[data-ss-opt="'+name+'"]');
  const hide=field('hide');
  if(hide)editor.options.hide=!!hide.checked;
  const blur=field('disableBackdropBlur');
  if(blur&&(blur.checked||typeof editor.options.disableBackdropBlur==='boolean'))editor.options.disableBackdropBlur=!!blur.checked;
  for(const name of ['fontSize','textScale','maxWidth','lineHeight'])if(field(name))editor.options[name]=num(field(name).value);
  if(field('fontFamily'))editor.options.fontFamily=String(field('fontFamily').value||'');
  for(const name of ['color','background'])if(field(name))editor.options[name]=String(field(name).value||'').trim();
  const subdomains=field('subdomains');
  if(subdomains)editor.subdomains=!!subdomains.checked;
  const css=host.querySelector('[data-ss-css]');
  if(css)editor.css=css.value;
 }
 function colorProblem(){
  for(const name of ['color','background'])if(!hexOk(editor.options[name]))return t('siteStylesErrorColor');
  return '';
 }
  async function getRule(host){try{return await api.siteStyleGet(host)||null}catch{return null}}
 async function inherited(host){
  const labels=String(host||'').split('.');
  for(let i=1;i<labels.length-1;i++){
   const parent=labels.slice(i).join('.');
   const rule=await getRule(parent);
   if(rule&&rule.subdomains)return {host:parent,rule};
  }
  return null;
 }
 function fill(rule,host,extra){
  const options={...EMPTY,...((rule&&rule.options)||{})};
  editor={...(editor||{}),...extra,host,selector:(rule&&rule.selector)||'',count:countOf(rule),existing:!!rule,subdomains:rule?!!rule.subdomains:false,options,css:(rule&&rule.css)||''};
 }
 const openForTab=()=>{window.KINAN_SITE_DARK?.open({expand:true})};
 // The unfolded part of the window for the current tab; false when there is nothing to show. resume keeps the editor
 // as it was before picking.
 async function mount(panel,resume=false){
  if(!ready()){toast('siteStylesUnavailable');return false}
  const tab=current();
  if(!tab){toast('siteStylesUnavailable');return false}
  if(resume&&editor&&editor.tabId===tab.id){editor.panel=panel;draw();return true}
  let state=null;
  try{state=await api.siteStyleState(tab.id)}catch{state=null}
  if(!state||!state.available){toast(state&&state.private?'siteStylesPrivate':'siteStylesUnavailable');return false}
  pending=null;
  let host=state.host,rule=state.rule||null,inheritedFrom=false;
  if(!rule){
   const parent=await inherited(host);
   if(parent){host=parent.host;rule=parent.rule;inheritedFrom=true}
  }
  editor={panel,tabId:tab.id,url:state.url,host,inherited:inheritedFrom,selector:'',count:-1,existing:false,subdomains:false,options:{...EMPTY},css:''};
  fill(rule,host,{tabId:tab.id,url:state.url,inherited:inheritedFrom});
  draw();
  return true;
 }
 async function openEditor(host){
  if(!ready()){toast('siteStylesUnavailable');return}
  const key=String(host||'').trim().toLowerCase();
  if(!key)return;
  const rule=await getRule(key);
  editor={panel:null,tabId:'',url:'https://'+key+'/',host:key,inherited:false,selector:'',count:-1,existing:false,subdomains:false,options:{...EMPTY},css:''};
  fill(rule,key,{tabId:'',url:'https://'+key+'/',inherited:false});
  draw();
 }
 async function startPick(){
  if(!editor||!editor.tabId)return;
  readFields();
  let ok=false;
  try{ok=await api.siteStylePick(editor.tabId)}catch{ok=false}
  if(!ok){showError(t('siteStylesErrorPick'));return}
  pending={tabId:editor.tabId};
  if(editor.panel)window.KINAN_SITE_DARK?.close();else closeDialog();
  toast('siteStylesPicking');
 }
 async function save(){
  if(!editor)return;
  readFields();
  const problem=colorProblem();
  if(problem){showError(problem);return}
  const payload={url:editor.url,host:editor.host,selector:editor.selector,css:editor.css,options:editor.options,subdomains:editor.subdomains};
  if(editor.count>=0)payload.matched=editor.count;
  let out=null;
  try{out=await api.siteStyleSave(payload)}catch{out=null}
  if(!out||!out.ok){showError(errorText(out&&out.error));return}
  if(out.rule)fill(out.rule,out.rule.host||editor.host,{tabId:editor.tabId,url:editor.url,inherited:false});
  else editor.existing=true;
  toast('siteStylesSaved');
  draw();
  root()?.querySelector('[data-ss-save]')?.focus();
  if(editor.tabId&&current()&&current().id===editor.tabId)scheduleMeasure();
  void loadList();
 }
 function countNodes(){
  const wrap=document.createElement('span');
  if(!editor.selector)return wrap;
  if(editor.count<0){wrap.textContent=t('siteStylesMatchesUnknown');return wrap}
  if(!editor.count){const stale=document.createElement('span');stale.className='ss-stale';stale.textContent=t('siteStylesNoLongerMatches');return stale}
  wrap.textContent=t('siteStylesMatchCount')+' ';
  const number=document.createElement('bdi');number.dir='ltr';number.textContent=String(editor.count);
  wrap.append(number);
  return wrap;
 }
 function scheduleMeasure(){
  clearTimeout(measureTimer);
  measureTimer=setTimeout(async()=>{
   if(!editor||!editor.tabId)return;
   if(!current()||current().id!==editor.tabId)return;
   let state=null;
   try{state=await api.siteStyleState(editor.tabId)}catch{state=null}
   if(!state||!state.rule)return;
   editor.count=countOf(state.rule);
   const line=root()?.querySelector('[data-ss-count]');
   if(line)line.replaceChildren(countNodes());
  },700);
 }
  async function removeRule(){
  if(!editor||!editor.existing)return false;
  if(!await kinanConfirm(t('siteStylesDeleteAsk'),{confirmLabel:'siteStylesDelete'}))return false;
  let done=false;
  try{done=await api.siteStyleDelete(editor.host)}catch{done=false}
  toast(done?'siteStylesDeleted':'tabActionError');
  if(done){
   if(editor.panel){editor.existing=false;fill(null,editor.host,{});draw()}else closeDialog();
   void loadList();
  }
  return done;
 }
 function node(tag,props,children){
  const el=document.createElement(tag);
  for(const [name,value] of Object.entries(props||{})){
   if(value===undefined||value===null)continue;
   if(name==='text')el.textContent=value;
   else if(name==='class')el.className=value;
   else if(name==='dataset')Object.assign(el.dataset,value);
   else el.setAttribute(name,value);
  }
  for(const child of [].concat(children||[]))if(child)el.append(child);
  return el;
 }
 function ruleRow(item){
  const stale=!!item.lastMatch&&Number(item.lastMatch.count)===0;
  const detail=node('small',{},[
   node('bdi',{dir:'ltr',text:item.selector||t('siteStylesWholePage')}),
   item.subdomains?node('span',{text:' · '+t('siteStylesSubdomainsShort')}):null,
   stale?node('span',{class:'ss-stale',text:' · '+t('siteStylesNoLongerMatches')}):null,
   !stale&&item.lastMatch?node('span',{text:' · '+t('siteStylesMatchCount')+' '+Number(item.lastMatch.count)}):null
  ]);
  const toggle=node('input',{type:'checkbox',role:'switch','aria-label':t('siteStylesEnable'),dataset:{kxSsEnable:item.host}});
  toggle.checked=!!item.enabled;
  const edit=KinanMotion.actionEl({label:t('siteStylesEdit'),name:'edit'},null,{kxSsEdit:item.host});
  const remove=KinanMotion.actionEl({label:t('siteStylesDelete'),name:'trash',danger:true},null,{kxSsRemove:item.host});
  return node('div',{class:'ss-item'+(item.enabled?'':' is-off')},[
   node('div',{class:'ss-item-text'},[node('strong',{dir:'ltr',text:item.host}),detail]),
   node('span',{class:'km-actions'},[edit,remove]),
   node('label',{class:'browser-switch'},[toggle])
  ]);
 }
 function drawList(){
  const box=byId('kxSiteStylesList');
  if(!box)return;
  box.replaceChildren();
  if(!listCache.length){box.append(node('p',{class:'ss-empty',text:t(listQuery?'siteStylesSearchEmpty':'siteStylesNoSites')}));return}
  for(const item of listCache)box.append(ruleRow(item));
 }
 async function loadList(){
  const box=byId('kxSiteStylesList');
  if(!box)return;
  const generation=++listGeneration;
  let list=[];
  try{list=await api.siteStyleList(listQuery)||[]}catch{list=[]}
  if(generation!==listGeneration||!byId('kxSiteStylesList'))return;
  listCache=Array.isArray(list)?list:[];
  drawList();
 }
  async function setEnabled(host,on){
  let done=false;
  try{done=await api.siteStyleEnable(host,!!on)}catch{done=false}
  if(!done){toast('tabActionError');void loadList();return}
  const hit=listCache.find(item=>item.host===host);
  if(hit)hit.enabled=!!on;
  drawList();
 }
 async function removeHost(host){
  const key=String(host||'');
  if(!key)return false;
  if(!await kinanConfirm(t('siteStylesDeleteAsk'),{confirmLabel:'siteStylesDelete'}))return false;
  let done=false;
  try{done=await api.siteStyleDelete(key)}catch{done=false}
  toast(done?'siteStylesDeleted':'tabActionError');
  if(done)void loadList();
  return done;
 }
 async function exportFile(){
  if(isPrivate()){toast('siteStylesPrivate');return}
  let out=null;
  try{out=await api.siteStyleExport()}catch{out=null}
  if(!out||out.status==='empty'){toast('siteStylesExportEmpty');return}
  if(out.status==='saved')toast('siteStylesExported');
  else if(out.status!=='cancelled')toast('siteStylesExportFailed');
 }
 async function importFile(){
  if(isPrivate()){toast('siteStylesPrivate');return}
  let out=null;
  try{out=await api.siteStyleImport()}catch{out=null}
  if(!out||out.status==='failed'){toast('siteStylesImportFailed');return}
  if(out.status==='invalid'){toast('siteStylesImportInvalid');return}
  if(out.status==='unchanged'){toast('siteStylesImportUnchanged');return}
  if(out.status==='imported'){toast('siteStylesImported');void loadList()}
 }
 async function deleteAll(){
  if(!await kinanConfirm(t('siteStylesDeleteAllAsk'),{confirmLabel:'siteStylesDeleteAll'}))return false;
  let done=false;
  try{done=await api.siteStyleDeleteAll()}catch{done=false}
  toast(done?'siteStylesDeletedAll':'tabActionError');
  if(done)void loadList();
  return done;
 }
 function init(){
  if(typeof api==='object'&&api&&typeof api.onSiteStylePicked==='function'){
   api.onSiteStylePicked(data=>{
    const waiting=pending;
    if(!waiting||!data||Number(data.tabId)!==Number(waiting.tabId))return;
    pending=null;
    if(!editor||editor.tabId!==waiting.tabId)return;
    const tab=current();
    if(!tab||tab.id!==waiting.tabId){toast('siteStylesUnavailable');return}
    if(data.cancelled)toast('siteStylesPickCancelled');
    // Back to the same window, unfolded, with everything typed before picking.
    else{
     editor.selector=String(data.selector||'');
     const count=Number(data.count);
     editor.count=Number.isFinite(count)?Math.max(0,count):-1;
     toast('siteStylesPicked');
    }
    if(editor.panel)window.KINAN_SITE_DARK?.open({expand:true,resume:true});else draw();
   });
  }
  document.addEventListener('click',event=>{
   if(within(event.target)){
    if(event.target.closest?.('[data-ss-pick]')){void startPick();return}
    if(event.target.closest?.('[data-ss-save]')){void save();return}
    const removeButton=event.target.closest?.('[data-ss-delete]');
    if(removeButton){void removeRule();return}
    const clear=event.target.closest?.('[data-ss-clear]');
    if(clear){
     const name=clear.dataset.ssClear;
     editor.options[name]='';
     const field=root()?.querySelector('[data-ss-opt="'+name+'"]');
     if(field)field.value='';
     paintSwatches();
     return;
    }
    if(event.target.closest?.('[data-ss-clear-target]')){editor.selector='';editor.count=-1;draw();return}
   }
   const edit=event.target.closest?.('[data-kx-ss-edit]');
   if(edit){void openEditor(edit.dataset.kxSsEdit);return}
   const row=event.target.closest?.('[data-kx-ss-remove]');
   if(row)void removeHost(row.dataset.kxSsRemove);
  },true);
  document.addEventListener('change',event=>{
   const input=event.target.closest?.('[data-kx-ss-enable]');
   if(input){void setEnabled(input.dataset.kxSsEnable,input.checked);return}
   if(!within(event.target))return;
   const field=event.target.closest?.('[data-ss-opt]');
   if(!field)return;
   if(field.dataset.ssOpt==='hide')editor.options.hide=!!field.checked;
   if(field.dataset.ssOpt==='subdomains')editor.subdomains=!!field.checked;
  },true);
  document.addEventListener('input',event=>{
   if(event.target&&event.target.id==='kxSiteStylesSearch'){
    const value=String(event.target.value||'');
    clearTimeout(searchTimer);
    searchTimer=setTimeout(()=>{listQuery=value.trim().slice(0,120);void loadList()},180);
    return;
   }
   if(!within(event.target))return;
   const field=event.target.closest?.('[data-ss-opt]');
   if(field){
    const name=field.dataset.ssOpt;
    if(name==='color'||name==='background'){editor.options[name]=String(field.value||'').trim();paintSwatches();return}
    if(name==='fontSize'||name==='textScale'||name==='maxWidth'||name==='lineHeight'){editor.options[name]=num(field.value);return}
    if(name==='fontFamily'){editor.options.fontFamily=String(field.value||'');return}
    if(name==='hide'){editor.options.hide=!!field.checked;return}
    return;
   }
   const css=event.target.closest?.('[data-ss-css]');
   if(css)editor.css=css.value;
  },true);
  // Picking happens in the page, but the shell can own the keyboard (the toolbar or a dialog was clicked): Escape in the
  // shell has to take the picker down too, or the page would stay in picking mode with no dialog to return to.
  document.addEventListener('keydown',event=>{
   if(event.key!=='Escape'||!pending||activeModal==='site-styles')return;
   const tabId=pending.tabId;
   pending=null;
   try{api.siteStylePickCancel(tabId)}catch{}
   toast('siteStylesPickCancelled');
  },true);
 }
 init();
 return {openForTab,mount,openEditor,loadList,exportFile,importFile,deleteAll,removeHost,query:()=>listQuery};
})();
window.KinanSiteStyles=KinanSiteStyles;
