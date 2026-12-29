'use strict';
// The bar's «…» menu (Glassline, 2026-12-16): the main toolbar's icons that do not fit the bar, with the bar's own names
// and glyphs; a row runs the tool exactly as its bar button does (main: tool-run), then the menu closes.
const TOOLS=Object.freeze({adblock:['ad-blocker','adBlocker'],'video-skip':['video-skip','videoSkipTitle'],vpn:['vpn','encryptedConnection'],
 screenshot:['screenshot','screenshotTitle'],private:['private-window','privateWindow'],settings:['settings','settings'],bookmarks:['bookmarks','kxToolbarBookmarksOpen'],
 // a narrow bar's own buttons that did not fit (audit 2026-12-16 #5)
 downloads:['download','downloads'],history:['history','history'],home:['home','home'],back:['back','back'],forward:['forward','forward'],reload:['reload','reload'],
 fullscreen:['fullscreen','kxFullScreen'],collapse:['chevron-down','kxFloatingCollapse']});
const list=document.getElementById('list'),message=document.getElementById('message');
let language='ar',fitted=0;
const tr=key=>KINAN_I18N.t(language,key);
function fitHeight(){
 const cs=getComputedStyle(document.body),want=Math.ceil(list.scrollHeight+(message.textContent?message.offsetHeight:0)+(parseFloat(cs.borderTopWidth)||0)+(parseFloat(cs.borderBottomWidth)||0));
 if(Math.abs(want-fitted)<2)return;fitted=want;void floating.action('surface-fit',{height:want}).catch(()=>{});
}
async function update(){
 try{
  const state=await floating.action('tools-state');if(!state||!Array.isArray(state.items))return;
  language=state.language==='en'?'en':'ar';document.documentElement.lang=language;document.documentElement.dir=KINAN_I18N.dir(language);
  const fragment=document.createDocumentFragment();
  for(const item of state.items){
   const tool=TOOLS[item.id];if(!tool)continue;
   const row=document.createElement('button'),glyph=document.createElement('span'),icon=document.createElement('i'),label=document.createElement('span');
   row.type='button';row.className='tool';row.setAttribute('role','menuitem');row.dataset.id=item.id;
   if(['adblock','video-skip','vpn'].includes(item.id))row.setAttribute('aria-pressed',String(item.pressed===true));
   glyph.className='glyph';glyph.setAttribute('aria-hidden','true');icon.dataset.icon=tool[0];glyph.append(icon);label.textContent=tr(tool[1]);
   row.append(glyph,label);row.onclick=async()=>{row.disabled=true;try{if(!await floating.action('tool-run',{id:item.id}))message.textContent=tr('kxFloatingFailed')}catch{message.textContent=tr('kxFloatingFailed')}finally{row.disabled=false;fitHeight()}};
   fragment.append(row);
  }
  list.replaceChildren(fragment);KinanIcons.mount(list);fitHeight();list.querySelector('.tool')?.focus({preventScroll:true});
 }catch{message.textContent=tr('kxFloatingFailed');fitHeight()}
}
// Arrow keys move between rows (up/down), Escape closes.
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'){void floating.action('tools-close');return}
 if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;e.preventDefault();
 const rows=[...list.querySelectorAll('.tool')],i=rows.indexOf(document.activeElement);rows[(i+(e.key==='ArrowDown'?1:rows.length-1))%rows.length]?.focus();
});
floating.onState(state=>{if(state&&(state.locale==='en'?'en':'ar')!==language)void update()});
void update();
