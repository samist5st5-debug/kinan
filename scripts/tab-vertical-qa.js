'use strict';
// Tabs+: vertical tabs (Customize › Tabs, named «التبويبات العمودية», not the sidebar). The same #tabs list moves into a
// side list on the start side and back; the page view is kept clear of it; the 0-wide guard (934b7c2) still holds.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const tb=require('./ui-source.js').partSource('app-toolbar.js'),kx=read('ui/kinan-experience.js'),css=read('ui/tab-management.css'),flow=read('ui/design-tabs.css');
// Round 8: tab search is back in the rail's head row (it was in the tail), + sits right under the scrolling part, and no scroll arrows exist in either layout.
assert(tb.includes('function placeTabList')&&tb.includes("vtabsTail.append($('newtab'))")&&tb.includes("rail.querySelector('.vtabs-head').append($('tabSearchButton'))")&&tb.includes("rail.append(tabs);tabsShell().scroll.after(vtabsTail)")&&tb.includes("document.querySelector('#browserChrome .window-drag-spacer').before(tabs,$('tabSearchButton'),$('newtab'))")&&!/tabScroll(Left|Right)|vtabsUp|vtabsDown/.test(tb),
 'the list moves to the side (head: collapse, saved groups, tab search; then the tabs, with + right under them) and back into the strip as tabs, search and +, with no scroll arrows');
assert(css.includes('#verticalTabs .tab.current:not(.tab-drag-before)::before,#verticalTabs .tab.current:not(.tab-drag-after)::after{display:none}'),'no strip divider or underline on the current list row (the stray line)');
assert(css.includes('body.kx-vertical-tabs #browserChrome .tabstrip>:not(.window-controls){display:none}')&&css.includes('body.kx-vertical-tabs #verticalTabs.tabstrip{top:0}')&&css.includes('body.kx-vertical-tabs .navigation{width:auto;margin-inline-start:146px;-webkit-app-region:drag}'),
 'vertical: no top strip, the window buttons at the end of the toolbar row, the list from the top of the window');
{const pv=read('ui/app-tab-preview.js');assert(pv.includes("const rail=node.closest('#verticalTabs')?.getBoundingClientRect();")&&pv.includes('left=ltr?rail.right+6:rail.left-w-6;top=Math.min(box.top,window.innerHeight-h-edge)')&&pv.includes('left=ltr?box.left:box.right-w;top=box.bottom+6'),'the preview starts at the tab edge: under a strip tab, beside a list row')}
assert(tb.includes('function setVtabsPeek(on)')&&tb.includes('pref.verticalTabsHoverExpand===true')&&tb.includes("pref.verticalTabsSavedButton===false")&&kx.includes("!b.classList.contains('kx-vtabs-peek')"),'expand on hover and the saved groups button follow their settings');
assert(tb.includes("if(strip.clientWidth<=0||(vertical&&$('tabs').clientWidth<=0)){tabStripNeedsLayout=true;return}"),'0-wide guard kept (and on the side list)');
assert(tb.includes("const stripWidth=vertical?1e6:"),'vertical lists never overflow into tab search');
assert(tb.includes("rail.dataset.side=locale==='en'?'left':'right'"),'start side: right in Arabic, left in English');
assert(tb.includes('railWidth:railWidth-railShift,railShift,railSide'),'bounds carry the list width and the open list slide (vtabs-peek-size)');
assert.equal(kx.split("segmented('kxTabPosition',").length,2,'Tab position appears once (horizontal / vertical)');
assert(kx.includes("toggle('verticalTabsIcons'"),'collapse to icons');
assert(kx.includes('verticalTabs:false,verticalTabsIcons:false,verticalTabsHoverExpand:false,verticalTabsSavedButton:true}))'),'off by default: the horizontal strip stays the default');
assert(css.includes('#verticalTabs[data-side="right"]')&&css.includes('body.kx-vertical-icons #verticalTabs'));
assert(css.includes('background:var(--bar-1)')&&css.includes('#verticalTabs[data-side="left"]{left:var(--vtabs-offset,0px);padding-right:0}')&&css.includes('#verticalTabs[data-side="right"]{right:var(--vtabs-offset,0px);padding-left:0}')&&css.includes('#verticalTabs[data-side="left"] .tabs{padding-right:6px}'),
 'the vertical rail uses the tab-row surface; its page side has no edge line, so the current row (Flow) runs into the page');
assert(/\.tab-flow-fill\{[^}]*background:var\(--flow-fill\)/.test(flow)&&flow.includes('#verticalTabs[data-side="right"] .tab-flow-fill::before{left:0;')&&flow.includes('#verticalTabs[data-side="left"] .tab-flow-fill::before{right:0;'),
 'the current list row flows into the page edge with concave corners on that side');
assert(read('ui/zen-sheet.css').includes('.tab.site-group.accounts-open:is(body.kx-vertical-icons *,.pinned) .site-accs{flex-direction:column'),
 'in the icon rail (and pinned in the list) an open site or split tab stacks its mini tabs under the icon');
assert(css.includes('#verticalTabs .tabs{flex:1 1 auto;')&&/#verticalTabs #newtab\{[^}]*justify-content:center/.test(css),'the list fills the panel and scrolls; + is centred at the bottom');
assert(css.includes('body.kx-vertical-tabs .window-controls button:not(:hover,:active){background:transparent}')&&css.includes('body.kx-vertical-tabs .window-controls{width:146px;height:var(--vtabs-nav-h,48px);background:var(--bar-2)}'),
 'the window buttons and their 146px strip take the toolbar row colour in vertical mode only');
const shell=read('ui/experience-v2.css')+read('ui/theme-system.css');
assert(shell.includes('.window-controls #windowClose:hover{background:#c42b1c;color:#fff}')&&shell.includes('.window-controls #windowClose:active{background:#9d2318;color:#fff}')&&!/[^(]#windowClose[^{]*:hover\{/.test(flow)&&flow.includes('.window-controls button:not(#windowClose):hover'),
 'the horizontal window-close feedback remains unchanged across themes');
const homeToolbar=require('./ui-source.js').partSource('app-toolbar.js'),homeCss=read('ui/theme-system.css'),homeLook=read('ui/home-brave.css');
assert(homeToolbar.includes("mirror=$('homeView').cloneNode(true)")&&homeToolbar.includes("copy.querySelectorAll('[id]')")&&homeToolbar.includes('copy.style.height=Math.round(box.height)'),
 'Home beside Home copies the complete styled Home and fits the same pane bounds');
assert(homeCss.includes('#homeView.home-mirror[data-side="left"]')&&homeCss.includes('#homeView.home-mirror[data-side="right"]'),
 'the copied Home is anchored to either pane');
assert(homeCss.includes('calc((100% - var(--vtabs-width,0px))/2 - 3px)')&&homeCss.includes('body[data-split-home="left"][data-vtabs-side="left"] #homeView')&&homeCss.includes('body[data-split-home="right"][data-vtabs-side="right"] #homeView'),
 'Home panes remain equal inside the available width with the vertical rail on either side');
assert(tb.includes("document.body.dataset.vtabsSide=rail.dataset.side"),'the Home split inset follows the actual vertical rail side');
assert(homeLook.includes('.home-mirror-digitalHM')&&homeLook.includes('.home-mirror-homeLeague'),
 'Home styles that target descendant IDs also apply to the duplicate without duplicate descendant IDs');
// main: the page is placed beside the list
const {registerWindowTabsIpc}=require('../electron/window-tabs-ipc.js');const h={};let resized=0;
registerWindowTabsIpc({handle:(n,f)=>{h[n]=f},getStore:()=>({}),searchHome:()=>'',HOME:'kinan://home',activateRelativeTab(){},closeTab(){},createWindow(){},localPage:()=>false,navigate(){},newTab(){},notify(){},reloadWebsiteTab(){},resizeView:()=>{resized++},restoreClosedTab(){},saveWebsitePage(){},showTab(){},toggleHark(){},updateGroup(){}});
const p={};h['bounds'](p,{y:90,viewportWidth:1200,railWidth:224,railSide:'right'});
assert.deepEqual([p.bounds.railWidth,p.bounds.railSide,resized],[224,'right',1]);
h['bounds'](p,{y:90,viewportWidth:1200,railWidth:9999});assert.equal(p.bounds.railWidth,400);assert.equal(p.bounds.railSide,'left');
h['bounds'](p,{y:90,viewportWidth:1200});assert.equal(p.bounds.railWidth,0,'horizontal: no inset');
const layoutText=read('electron/view-layout.js'),railStart=layoutText.indexOf('    const minimum=panes?'),railEnd=layoutText.indexOf('    // The open list',railStart);
assert(railStart>=0&&railEnd>railStart,'native rail budget located');
const applyRail=new Function('area','panes','scale','p',layoutText.slice(railStart,railEnd)+';return area');
for(const railSide of ['left','right']){
 const run=(width,panes)=>applyRail({x:0,width},panes,1,{bounds:{railWidth:100,railSide}});
 assert.deepEqual(run(180,null),{x:railSide==='left'?100:0,width:80});
 assert.deepEqual(run(23,null),{x:railSide==='left'?22:0,width:1});
 assert.deepEqual(run(23,[{},{}]),{x:railSide==='left'?15:0,width:8});
}
const i18n=require('../ui/i18n.js');assert.equal(i18n.translations.ar.kxVerticalTabs,'التبويبات العمودية');assert.equal(i18n.translations.en.kxVerticalTabs,'Vertical tabs');
// Tab anatomy (ui/tab-anatomy.css): no account count bubble to dodge any more; the row's × is laid over its end (logical
// properties, so Arabic puts it on the left and English on the right) and the title fades under it instead of moving.
const anatomy=read('ui/tab-anatomy.css'),toolbar=require('./ui-source.js').partSource('app-toolbar.js');
assert(!/site-count/.test(toolbar)&&!/\.site-count\{/.test(read('ui/zen-sheet.css')),'no account count bubble on the tiles');
assert(anatomy.includes('inset-inline-end:5px!important')&&anatomy.includes('mask-image:linear-gradient(to var(--fade-to)'),'list rows: the × sits at the row end over a faded title');
assert(anatomy.includes('html[dir="rtl"] body #verticalTabs #tabs#tabs .tab{--fade-to:left}')&&anatomy.includes('html[dir="ltr"] body #verticalTabs #tabs#tabs .tab{--fade-to:right}'),'the title fades toward the reading end in Arabic and English');
console.log('PASS vertical tabs: side list on the start side, icons mode, page inset, horizontal default and 0-width guard kept.');
