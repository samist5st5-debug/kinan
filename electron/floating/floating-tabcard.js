'use strict';
// The floating window's tab hover card: the main window's card (ui/app-tab-preview.js showTabPreview) with the same parts —
// the site's icon, the page title and its site, the page picture (when Settings › Appearance «Show the page picture in the
// preview» is on and the page was pictured), and the line of what the tab belongs to (its account, its group, asleep) —
// plus, for a split tile, the two pages side by side. The window never takes focus; main closes it when the pointer leaves.
let language='ar',generation=0;
const card=document.getElementById('tabPreview');
const t=key=>KINAN_I18N.t(language,key);
const hostOf=url=>{try{const u=new URL(url);return /^https?:$/.test(u.protocol)?u.hostname.replace(/^www\./,''):''}catch{return ''}};
const name=tab=>String(tab?.title||'').trim()||hostOf(tab?.url)||t('newTab');
// The colour dots take the main strip's own colours (floating-tabs.css: .tab-group-<colour> sets --group-hue, data-acc-color
// sets --acc); the page's policy allows no inline style.
const GROUP_COLORS=['grey','blue','red','yellow','green','pink','purple','cyan','orange','teal','violet','amber'],ACCOUNT_COLORS=['teal','purple','coral','blue','amber','pink','green','red'];
// Builds an element: tag (with classes after dots), attributes, children (nodes or text).
function el(spec,attrs={},...children){const [tag,...classes]=spec.split('.'),node=document.createElement(tag);if(classes.length)node.className=classes.join(' ');
 for(const [k,v] of Object.entries(attrs))node.setAttribute(k,v);node.append(...children.filter(x=>x!==null&&x!==''));return node}
function icon(name){return new DOMParser().parseFromString(KinanIcons.svg(name),'image/svg+xml').documentElement}
function dot(attrs){return el('i.dot',attrs)}
function paint(info){
 if(!info?.tab){card.hidden=true;card.replaceChildren();return}
 const tab=info.tab,host=hostOf(tab.url);
 const mark=/^data:image\/png;base64,/.test(tab.favicon||'')?el('img',{alt:'',src:tab.favicon}):icon('globe');
 const parts=[el('div.tab-preview-head',{},el('div.tab-preview-icon',{'aria-hidden':'true'},mark),
  el('div.tab-preview-copy',{},el('strong',{dir:'auto'},name(tab)),host?el('span',{dir:'ltr'},host):null))];
 if(Array.isArray(tab.split)&&tab.split.length===2)parts.push(el('div.tab-preview-split',{'data-kind':'split'},el('strong',{},t('kxSplitView')),
  ...tab.split.map(item=>el('div',{},el('b',{dir:'auto'},name(item)),el('span',{dir:'ltr'},hostOf(item.url))))));
 if(tab.shot&&/^data:image\/jpeg;base64,/.test(tab.shot))parts.push(el('div.tab-preview-shot',{},el('img',{alt:'',src:tab.shot})));
 const context=[];
 if(info.account)context.push(el('bdi',{'data-kind':'account'},dot({'data-acc-color':ACCOUNT_COLORS.includes(info.account.color)?info.account.color:'main'}),info.account.name));
 if(info.group)context.push(el('bdi',{'data-kind':'group'},dot({class:'dot tab-group-'+(GROUP_COLORS.includes(info.group.color)?info.group.color:'blue')}),info.group.name));
 if(tab.sleeping)context.push(el('bdi',{'data-kind':'asleep'},t('cvAsleep')));
 if(context.length)parts.push(el('div.tab-preview-context',{},...context.flatMap((node,i)=>i?[' · ',node]:[node])));
 card.replaceChildren(...parts);card.hidden=false;
 requestAnimationFrame(()=>void window.floating.action('surface-fit',{height:Math.ceil(card.getBoundingClientRect().height)+2}).catch(()=>{}));
}
async function refresh(){
 const mine=++generation;let info=null;
 try{info=await window.floating.action('tabcard-state')}catch{}
 if(mine!==generation)return;
 if(info?.language){language=info.language==='en'?'en':'ar';document.documentElement.lang=language;document.documentElement.dir=language==='en'?'ltr':'rtl'}
 paint(info);
}
window.floating.onState(state=>{if(state?.locale){language=state.locale==='en'?'en':'ar';document.documentElement.lang=language;document.documentElement.dir=language==='en'?'ltr':'rtl'}void refresh()});
void refresh();
