'use strict';
// One renderer for the floating bar's tool cards (floating-panels.js in main decides what each shows and does): the
// bookmarks list, site settings, the ad blocker's report, video skip and screenshot. Glassline rows like the «…» menu
// and the history card; every value comes from main (panel-state) and every change goes back through floating.action.
const kind=document.body.dataset.kind;
const list=document.getElementById('list'),message=document.getElementById('message'),title=document.getElementById('title'),closeButton=document.getElementById('close'),query=document.getElementById('query');
let language='ar',generation=0,fitted=0,state=null,debounce=null;
const tr=key=>KINAN_I18N.t(language,key);
const el=(tag,cls,text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!=null)node.textContent=text;return node};
const glyph=name=>{const span=el('span','glyph');span.setAttribute('aria-hidden','true');span.append(KinanIcons.el(name));return span};
// The card hugs its rows (Glassline): it asks main for its content's height, like the history card.
function fitHeight(){
 const cs=getComputedStyle(document.body),header=document.querySelector('header');
 const q=query?query.offsetHeight+(parseFloat(getComputedStyle(query).marginBottom)||0):0;
 const want=Math.ceil(header.offsetHeight+q+list.scrollHeight+(message.textContent?message.offsetHeight:0)+(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0));
 if(Math.abs(want-fitted)<2)return;fitted=want;void floating.action('surface-fit',{height:want}).catch(()=>{});
}
function say(key){message.textContent=key?tr(key):'';fitHeight()}
async function act(name,data,{failKey='kxFloatingFailed',refresh=true}={}){
 try{const result=await floating.action(name,data);if(!result||result.ok===false){say(failKey);return null}if(refresh)await update();return result}
 catch{say(failKey);return null}
}
// A glass row: glyph | title over an optional line | an optional end control.
function row(icon,text,sub,{onClick=null,end=null,pressed=null,cls=''}={}){
 const node=el(onClick?'button':'div','row'+(cls?' '+cls:''));if(onClick){node.type='button';node.onclick=onClick}
 if(pressed!=null)node.setAttribute('aria-pressed',String(pressed));
 const body=el('span','text');body.append(el('b',null,text));if(sub)body.append(el('small',null,sub));
 node.append(glyph(icon),body);if(end)node.append(end);return node;
}
// A switch (input role=switch) at the end of a row; changing it runs the action, then the card reads its state again.
function switchRow(icon,text,sub,on,name,data,disabled=false){
 const input=el('input');input.type='checkbox';input.setAttribute('role','switch');input.checked=!!on;input.disabled=!!disabled;input.setAttribute('aria-label',text);
 input.onchange=async()=>{input.disabled=true;await act(name,typeof data==='function'?data(input.checked):data);input.disabled=false};
 const node=row(icon,text,sub,{end:input,cls:'has-switch'+(on?' on':'')});node.onclick=e=>{if(e.target!==input&&!input.disabled){input.checked=!input.checked;input.dispatchEvent(new Event('change'))}};return node;
}
const section=text=>el('h3','section',text);
function empty(icon,key){const box=el('div','empty'),tile=el('span','tile');tile.setAttribute('aria-hidden','true');tile.append(KinanIcons.el(icon));box.append(tile,el('strong',null,tr(key)));return box}
function hostOf(url){try{return new URL(url).hostname.replace(/^www\./,'')}catch{return ''}}
const RENDER={
 bookmarks(s){
  title.textContent=tr('bookmarks');query.placeholder=tr('bookmarkExplorerSearch');query.setAttribute('aria-label',tr('bookmarkExplorerSearch'));
  const q=query.value.trim().toLocaleLowerCase(),items=s.items.filter(b=>!q||(b.title+' '+b.url).toLocaleLowerCase().includes(q));
  if(!items.length)return[empty('bookmarks',q?'bookmarkExplorerNoResults':'bookmarkEmpty')];
  const out=[],folders=new Set(items.map(b=>b.folder));let last=null;
  for(const b of items){
   if(b.folder!==last&&(folders.size>1||b.folder)){out.push(section(b.folder||tr('bookmarkUnfiled')));last=b.folder}
   const node=el('button','row site'+(b.url===s.current?' current':''));node.type='button';
   const icon=el('span','glyph letter');icon.setAttribute('aria-hidden','true');icon.textContent=(b.title||'?').slice(0,1);
   if(b.icon){const img=el('img');img.src=b.icon;img.alt='';img.onerror=()=>{img.remove();icon.textContent=(b.title||'?').slice(0,1)};icon.textContent='';icon.append(img)}
   const body=el('span','text'),name=el('b',null,b.title),host=el('small',null,hostOf(b.url));host.dir='ltr';body.append(name,host);
   node.append(icon,body);node.title=b.url;node.onclick=()=>void act('bookmark-open',{url:b.url},{refresh:false});out.push(node);
  }
  return out;
 },
 site(s){
  title.textContent=s.host||tr('siteInfoButton');title.dir=s.host?'ltr':'auto';
  if(!s.url)return[empty('site-info','blockReportNoSite')];
  const st={secure:['lock','siteInfoSecure','siteInfoSecureDetail'],insecure:['alert','siteInfoInsecure','siteInfoInsecureDetail'],unloaded:['offline','siteInfoNotLoaded','siteInfoNotLoadedDetail']}[s.status]||['site-info','siteInfoButton',''];
  const out=[row(st[0],tr(st[1]),st[2]?tr(st[2]):'',{cls:'status is-'+s.status})];
  // Page zoom: independent floating level ( − level + reset).
  const zoomBox=el('div','permission zoom-box'),zoom=el('div','zoom'),level=el('output','level',Math.round((s.zoom||1)*100)+'%');
  const zb=(icon,key,step)=>{const b=el('button','round');b.type='button';b.dataset.zoom=String(step);b.setAttribute('aria-label',tr(key));b.title=tr(key);b.append(KinanIcons.el(icon));b.onclick=async()=>{const r=await act('site-zoom',{step},{refresh:false});if(r?.zoom)level.textContent=Math.round(r.zoom*100)+'%'};return b};
  zoom.append(zb('zoom-out','zoomBubbleOut',-1),level,zb('zoom-in','zoomBubbleIn',1));
  const reset=el('button','pill-button',tr('zoomBubbleReset'));reset.type='button';reset.dataset.zoom='0';reset.onclick=async()=>{const r=await act('site-zoom',{step:0},{refresh:false});if(r?.zoom)level.textContent=Math.round(r.zoom*100)+'%'};zoom.append(reset);
  zoomBox.append(el('span','label',tr('kxZoom')),zoom);out.push(zoomBox);
  out.push(section(tr('sitePermissions')));
  const names={notifications:'sitePermissionNotifications',geolocation:'sitePermissionLocation',media:'sitePermissionMedia','clipboard-read':'sitePermissionClipboardRead',popups:'sitePermissionPopups',fullscreen:'sitePermissionFullscreen'};
  for(const [perm,key] of Object.entries(names)){
   const box=el('div','permission'),label=el('span','label',tr(key)),group=el('div','segments');group.setAttribute('role','radiogroup');group.setAttribute('aria-label',tr(key));
   for(const [value,vk] of [['default','sitePermissionAsk'],['allow','sitePermissionAllow'],['block','sitePermissionBlock']]){
    const b=el('button','segment',tr(vk));b.type='button';b.setAttribute('role','radio');b.dataset.permission=perm;b.dataset.value=value;
    b.setAttribute('aria-checked',String((s.permissions?.[perm]||'default')===value));
    b.onclick=async()=>{if(b.getAttribute('aria-checked')==='true')return;const r=await act('site-permission',{permission:perm,value},{refresh:false});
     if(r){for(const x of group.children)x.setAttribute('aria-checked',String(x===b));say('sitePermissionSaved')}};
    group.append(b);
   }
   box.append(label,group);out.push(box);
  }
  out.push(section(tr('siteInfoData')));
  out.push(row('trash',tr('siteInfoClearData'),tr('siteInfoDataNote'),{cls:'danger',onClick:()=>void act('site-clear',undefined,{refresh:false,failKey:'tabActionError'})}));
  return out;
 },
 adblock(s){
  title.textContent=tr('blockReportTitle');
  const out=[switchRow('ad-blocker',tr('adBlocker'),tr(s.enabled?'adBlockEnabledTitle':'adBlockDisabledTitle'),s.enabled,'adblock-toggle')];
  if(s.site)out.push(switchRow('site-info',tr('blockReportSiteToggle')+' '+s.site,tr(s.siteOff?'blockReportSiteOffNote':'blockReportReloadNote'),!s.siteOff,'adblock-site',on=>({off:!on}),!s.enabled));
  const count=el('div','count');
  if(!s.enabled)count.append(el('span',null,tr('blockReportGlobalOff')));
  else if(!s.site)count.append(el('span',null,tr('blockReportNoSite')));
  else if(!s.count)count.append(el('span',null,tr('blockReportNoneYet')));
  else{count.append(el('strong',null,String(s.count)),el('span',null,tr('blockReportOnPage')));if(s.domains.length){const top=el('small',null,tr('blockReportTopDomains')+': ');const d=el('bdi',null,s.domains.map(x=>x.domain||x).join('، '));d.dir='ltr';top.append(d);count.append(top)}}
  out.push(count,row('settings',tr('blockReportManage'),'',{onClick:()=>void act('adblock-manage',undefined,{refresh:false})}));
  return out;
 },
 'video-skip'(s){
  title.textContent=tr('videoSkipTitle');
  const line=!s.supported?'videoSkipNoVideo':!s.enabled?'videoSkipDisabled':s.status==='loading'?'videoSkipLoading':'videoSkipReady';
  return[switchRow('video-skip',tr('videoSkipEnabled'),tr(line),s.enabled,'video-skip-toggle'),row('settings',tr('videoSkipSettings'),'',{onClick:()=>void act('video-skip-settings',undefined,{refresh:false})})];
 },
 screenshot(s){
  title.textContent=tr('screenshotTitle');
  if(!s.page)return[empty('screenshot','blockReportNoSite')];
  return[['region','crop','screenshotModeRegion'],['visible','screenshot','screenshotModeVisible'],['full','fullscreen','screenshotModeFull']]
   .map(([mode,icon,key])=>row(icon,tr(key),'',{cls:'mode',onClick:()=>void act('capture',{mode},{refresh:false,failKey:''})}));
 }
};
async function update(){
 const token=++generation;
 try{
  const next=await floating.action('panel-state');if(token!==generation||!next)return;
  state=next;language=state.language==='en'?'en':'ar';document.documentElement.lang=language;document.documentElement.dir=KINAN_I18N.dir(language);
  closeButton.title=tr('close');closeButton.setAttribute('aria-label',tr('close'));
  const focused=document.activeElement?.closest?.('#list')?[...list.querySelectorAll('button,input')].indexOf(document.activeElement):-1;
  list.replaceChildren(...RENDER[kind](state));
  if(focused>=0)[...list.querySelectorAll('button,input')][focused]?.focus({preventScroll:true});
  fitHeight();
 }catch{if(token===generation)say('kxFloatingFailed')}
}
KinanIcons.mount(document);closeButton.onclick=()=>void floating.action('panel-close');
query?.addEventListener('input',()=>{clearTimeout(debounce);debounce=setTimeout(()=>{if(state){list.replaceChildren(...RENDER[kind](state));fitHeight()}},120)});
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){void floating.action('panel-close');return}
 if(e.key!=='ArrowDown'&&e.key!=='ArrowUp'||e.target===query&&e.key==='ArrowUp')return;
 const rows=[...list.querySelectorAll('button.row,button.segment,input')];if(!rows.length)return;e.preventDefault();
 const i=rows.indexOf(document.activeElement);rows[i<0?0:(i+(e.key==='ArrowDown'?1:rows.length-1))%rows.length]?.focus();
});
// The main browser's language changed while the card is open (main sends floating:state): read it again in that language.
floating.onState(s=>{if(s&&(s.locale==='en'?'en':'ar')!==language)void update()});
window.addEventListener('unload',()=>{generation++;clearTimeout(debounce)},{once:true});
void update().then(()=>{(query||list.querySelector('button.row,input,button.segment'))?.focus({preventScroll:true})});
