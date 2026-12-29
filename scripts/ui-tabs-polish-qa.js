'use strict';
// UI tabs polish (branch fix/ui-tabs-polish, 2026-12-05). Node.js only (CSS cascade of ui/index.html in load order, and the
// real functions run in vm with DOM doubles). The measured half is scripts/ui-tabs-polish-runtime.js
// (npm run check:ui-tabs-polish, Electron; on Linux --ozone-platform=headless).
// 1. No round hover or selection fill on window/caption and toolbar icon buttons: the floating browser's bar and its
//    panels drew 50% / 999px circles; they took the app's rounded square (9px x --r-k), like the main toolbar. Superseded
//    for the floating windows only by the owner-approved Glassline redesign (H2, 2026-12-16): round glass buttons there;
//    the main toolbar and caption buttons keep the rounded square. Since 2026-12-17 the floating buttons take the main
//    toolbar button's corner again (--r-sm on the corner setting's scale, floating-corners-runtime.js measures it live).
// 2. The last tile of the horizontal tab strip shows whole: the strip measures its pinned block with its padding and its
//    tiles from first to last edge, a strip wider than its room scrolls, and the soft end edge goes once the end is reached.
// 3. Tips of the top bars (toolbar row, tab strip) open below their control, the spatial canvas button's like every other.
// 4. A tab group in the horizontal strip is a container tile (tab tile size and corner, group tint) holding its tabs'
//    favicons (1 / 2x2 / 3x3 / 8 + "+N"), not the folder glyph; folded keeps the stronger tint and 1.5px ring.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const root=path.join(__dirname,'..');
const read=file=>fs.readFileSync(path.join(root,file),'utf8').replace(/\r\n/g,'\n');
const failures=[],passed=[];
const check=(name,fn)=>{try{fn();passed.push(name)}catch(error){failures.push(name+': '+(error&&error.message||error))}};

// Top-level rules of a list of stylesheets in order (rules inside @media/@supports skipped), comments removed.
function rulesOf(files){
  const rules=[];
  for(const file of files){
    const css=read(file).replace(/\/\*[\s\S]*?\*\//g,'');let i=0;
    while(i<css.length){
      const open=css.indexOf('{',i);if(open<0)break;
      const prelude=css.slice(i,open).trim();let depth=1,j=open+1;
      for(;j<css.length&&depth;j++){if(css[j]==='{')depth++;else if(css[j]==='}')depth--}
      if(!prelude.startsWith('@'))rules.push({file,selectors:prelude.split(/,(?![^(]*\))/).map(x=>x.trim()),body:css.slice(open+1,j-1)});
      i=j;
    }
  }
  return rules;
}
const shellRules=rulesOf([...read('ui/index.html').matchAll(/href="([\w-]+\.css)"/g)].map(m=>'ui/'+m[1]));
function declValue(body,prop){let v=null;for(const m of body.matchAll(new RegExp('(?:^|;|\\s)'+prop.replace(/[-]/g,'\\-')+'\\s*:([^;]+)','g')))v=m[1].trim();return v}
function lastValue(rules,match,prop){let found=null;for(const r of rules)if(r.selectors.some(match)){const v=declValue(r.body,prop);if(v!==null)found={value:v,file:r.file,selector:r.selectors.join(',')}}return found}
const round=v=>/(^|\s)(50%|9{3,}px|100%)/.test(String(v||''));
const themed=v=>/var\(--(r-k|r-sm|tab-r|btn-r)\b/.test(String(v||''));
const fnSource=(source,name)=>{
  const start=source.search(new RegExp('(?:^|\\n)function '+name+'\\('));assert(start>=0,'function '+name+' not found');
  const open=source.indexOf('{',source.indexOf(')',start));let depth=0,i=open,quote=null;
  for(;i<source.length;i++){const c=source[i];
    if(quote){if(c==='\\'){i++;continue}if(c===quote)quote=null;continue}
    if(c==='\''||c==='"'||c==='`'){quote=c;continue}
    if(c==='{')depth++;else if(c==='}'&&--depth===0)break}
  return source.slice(source.indexOf('function',start),i+1);
};

// ---------- 1. Rounded-square hover/selection, never a circle ----------
check('floating bar buttons take the main toolbar button corner, scaled by the corner setting (2026-12-17)',()=>{
  const bar=rulesOf(['electron/floating/floating-surface.css','electron/floating/floating-bar.css']);
  for(const [sel,label] of [[s=>s==='#bar button',"the floating bar's buttons (× , full screen, fold, downloads, history…)"],[s=>s==='.floating-surface button','the floating panels\u2019 buttons']]){
    const v=lastValue(bar,sel,'border-radius');
    assert(v&&/^var\(--r-sm\)$/.test(v.value.trim()),label+': the main toolbar button corner (--r-sm), got '+(v&&v.value)+' in '+(v&&v.file));
  }
});
check('main toolbar and caption buttons never round',()=>{
  // Every rule of the shell that reaches these buttons (any state) keeps them square-cornered.
  const targets=/(\.toolbar-button|\.window-controls button|#window(Close|Maximize|Minimize)|#mainmenu|#downloadsToolbar|#historyToolbar)/;
  for(const r of shellRules)for(const s of r.selectors){
    if(!targets.test(s)||/::?(before|after)|\s(svg|\.ki|span|i)\b|\.nav-badge|\.download-line/.test(s))continue;
    const v=declValue(r.body,'border-radius');assert(!(v&&round(v)),'round corner on '+s+' ('+r.file+': '+v+')');
  }
  const tb=lastValue(shellRules,s=>/^body \.toolbar-button$/.test(s)||/\.navigation \.toolbar-button/.test(s),'border-radius');
  assert(tb&&themed(tb.value),'toolbar buttons take the theme radius (got '+(tb&&tb.value)+')');
});

// ---------- 2. The last tab shows whole ----------
const toolbar=require('./ui-source.js').partSource('app-toolbar.js').replace(/\r\n/g,'\n');
check('the strip measures the pinned block with its padding and the tiles edge to edge',()=>{
  const src=fnSource(toolbar,'fitTabsWidth');
  for(const dir of ['ltr','rtl']){
    const tabs={style:{},classList:new Set(['is-scrolling']),dataset:{}};
    tabs.classList.contains=tabs.classList.has;tabs.classList.toggle=function(c,on){on?this.add(c):this.delete(c)};
    // a pinned block 48px wide (one 40px tile and 4px padding each side), 8px after it, a 6px gap, then three tiles
    // of 40, 46 and 70 (the open pill) 6px apart.
    const tiles=[40,46,70],boxes=[];let x=dir==='ltr'?100:1000;
    for(const w of tiles){if(dir==='ltr'){boxes.push({left:x,right:x+w,width:w});x+=w+6}else{boxes.push({left:x-w,right:x,width:w});x-=w+6}}
    const rest=boxes.map(b=>({style:{},getBoundingClientRect:()=>b}));
    const pinTile={style:{},getBoundingClientRect:()=>({left:0,right:40,width:40})};
    const pins={querySelectorAll:()=>[pinTile],getBoundingClientRect:()=>({left:0,right:48,width:48})};
    vm.runInNewContext(src+'\nfitTabsWidth(false,2000,6)',{$:()=>tabs,tabsShell:()=>({pins,scroll:{children:rest}}),getComputedStyle:()=>({marginInlineEnd:'8px'}),markTabsEnd:()=>{},document:{body:{classList:{contains:()=>false}}}});
    const restSpan=40+46+70+2*6+0; // edge to edge
    assert.equal(parseFloat(tabs.style.width),48+8+6+restSpan,dir+': #tabs holds the pinned block (with its padding), its margin, the gap and the tiles edge to edge (got '+tabs.style.width+')');
  }
});
check('a strip that does not fit scrolls instead of cutting its last tile',()=>{
  const src=fnSource(toolbar,'fitTabsWidth');
  assert(/is-scrolling/.test(src),'fitTabsWidth turns scrolling on when the measured tiles are wider than the room');
  const tabs={style:{},dataset:{},cls:new Set()};tabs.classList={contains:c=>tabs.cls.has(c),add:c=>tabs.cls.add(c),remove:c=>tabs.cls.delete(c),toggle:(c,on)=>on?tabs.cls.add(c):tabs.cls.delete(c)};
  const rest=[0,1,2,3].map(i=>({style:{},getBoundingClientRect:()=>({left:i*46,right:i*46+40,width:40})}));
  vm.runInNewContext(src+'\nfitTabsWidth(false,150,6)',{$:()=>tabs,tabsShell:()=>({pins:{querySelectorAll:()=>[],getBoundingClientRect:()=>({width:0})},scroll:{children:rest}}),getComputedStyle:()=>({marginInlineEnd:'8px'}),markTabsEnd:()=>{},document:{body:{classList:{contains:()=>false}}}});
  assert.equal(parseFloat(tabs.style.width),150,'the strip keeps to its room');
  assert(tabs.cls.has('is-scrolling'),'four 40px tiles in 150px: the strip scrolls (the last one is reached by the wheel), it is not cut');
});
check('the soft end edge goes at the end of the strip',()=>{
  const css=read('ui/tab-anatomy.css');
  const masks=[...css.matchAll(/^[^{\n]*\.tabs-scroll\{[^}]*mask-image[^}]*\}/gm)].map(m=>m[0]);
  assert(masks.length>=2,'the end-edge rules exist');
  for(const m of masks)assert(/#tabs\.is-scrolling:not\(\.at-end\)/.test(m),'the end edge only while tiles lie past the end: '+m.slice(0,120));
  const src=fnSource(toolbar,'markTabsEnd');
  for(const [dir,left,want] of [['ltr',0,false],['ltr',300,true],['rtl',0,false],['rtl',-300,true]]){
    const cls=new Set(['is-scrolling']);const tabs={classList:{contains:c=>cls.has(c),toggle:(c,on)=>on?cls.add(c):cls.delete(c)}};
    const sc={scrollWidth:800,clientWidth:500,scrollLeft:left};
    vm.runInNewContext(src+'\nmarkTabsEnd()',{$:()=>tabs,tabScroller:()=>sc,document:{documentElement:{dir}}});
    assert.equal(cls.has('at-end'),want,dir+' scrollLeft '+left+': at-end '+want);
  }
  assert(/tabScroller\(\)\.addEventListener\('scroll',markTabsEnd/.test(require('./ui-source.js').partSource('app-events.js').replace(/\r\n/g,'\n')),'scrolling the strip updates the end edge');
  assert(/markTabsEnd\(\)/.test(fnSource(toolbar,'fitTabsWidth')),'laying the strip out updates the end edge');
});
check('the strip layout counts the pinned block frame and the group tiles',()=>{
  delete require.cache[require.resolve('../ui/tab-strip.js')];const strip=require('../ui/tab-strip.js');
  const tabs=n=>Array.from({length:n},(_,i)=>({id:i+1}));
  // One pinned tab (44px block + 8px after it + 6px gap = 58) and a group tile (40 + 6): 10 tiles + the open pill need
  // 58 + 46 + 9*46 + 70 + 6 = 594px. At 590px that does not fit, so the strip must scroll.
  const items=[{id:100,pinned:true},{id:101,groupId:'g'},...tabs(9)];
  assert(strip.layout(items,590,6,{island:true,activeId:1,tile:40}).scroll,'590px: one pinned tab, a group and ten tiles scroll');
  assert(!strip.layout(items,640,6,{island:true,activeId:1,tile:40}).scroll,'640px: they fit');
});

// ---------- 3. Tips of the top bars open below ----------
check('the spatial canvas tip opens below like the other toolbar tips',()=>{
  const code=read('ui/kinan-hint.js');
  const rect=(left,top,width,height)=>({left,top,width,height,right:left+width,bottom:top+height});
  const run=(inChrome,buttonRect,rail)=>{
    const listeners={};let tip=null;class Element{}
    const chrome=Object.assign(new Element(),{getBoundingClientRect:()=>rect(0,0,1400,96)});
    const railEl=Object.assign(new Element(),{getBoundingClientRect:()=>rect(0,48,64,752)});
    const button=Object.assign(new Element(),{id:'canvasToolbar',dataset:{kTip:'اللوح المكاني'},setAttribute(){},removeAttribute(){},getAttribute:()=>null,matches:()=>false,contains:()=>false,getBoundingClientRect:()=>buttonRect,
      closest:sel=>sel==='[data-k-tip]'?button:sel==='#verticalTabs'?(rail?railEl:null):inChrome&&sel.split(',').some(s=>s.trim()==='#browserChrome')?chrome:null});
    const document={removeEventListener(){},querySelector:()=>null,documentElement:{dir:'rtl'},body:{classList:{contains:()=>false},append(node){tip=node}},addEventListener:(n,fn)=>(listeners[n]||=[]).push(fn),
      createElement:()=>({dataset:{},style:{},hidden:true,offsetWidth:90,offsetHeight:35,getBoundingClientRect:()=>({width:90,height:35}),setAttribute(){},replaceChildren(){},classList:{add(){},remove(){}}})};
    vm.runInNewContext(code,{document,Element,getComputedStyle:()=>({getPropertyValue:()=>''}),window:{innerWidth:1400,innerHeight:800,addEventListener(){}},performance:{now:()=>0},overlay(){},setTimeout:()=>0,clearTimeout(){}});
    for(const fn of listeners.pointerover)fn({target:button});
    return tip;
  };
  // Horizontal mode: the toolbar row sits under the 48px tab strip (top 56); there is room above, yet the tip opens below.
  const t=run(true,rect(600,56,34,34));
  assert.equal(t.dataset.side,'below','toolbar tip side (got '+t.dataset.side+')');assert.equal(t.style.top,'98px','8px under the button');
  // A control outside the top bars with room above keeps its tip above (unchanged).
  assert.equal(run(false,rect(600,400,34,34)).dataset.side,'above','a control lower in the window keeps its tip above');
  // The vertical tab list keeps its tips beside the rail (unchanged).
  assert.equal(run(true,rect(12,300,40,40),true).dataset.side,'beside','vertical list tips stay beside the rail');
});

// ---------- 4. Tab groups in the horizontal strip are favicon containers ----------
check('horizontal group heading is a favicon container tile',()=>{
  const strip=s=>s.includes('.tabstrip:not(#verticalTabs)')&&s.includes('.tab-group-heading');
  const folder=lastValue(shellRules,s=>strip(s)&&/\.tab-group-heading(\.tab-group-heading)? \.group-folder$/.test(s),'display');
  assert(folder&&/^none/.test(folder.value),'the folder glyph gives way in the strip (got '+(folder&&folder.value)+')');
  const faces=lastValue(shellRules,s=>strip(s)&&/\.tab-group-heading(\.tab-group-heading)? \.group-faces$/.test(s),'display');
  assert(faces&&/^grid/.test(faces.value),'the favicon grid shows in the strip, folded or not (got '+(faces&&faces.value)+')');
  const cols=lastValue(shellRules,s=>strip(s)&&/\.group-faces$/.test(s),'grid-template-columns');
  assert(cols&&/repeat\(var\(--g\),var\(--f\)\)/.test(cols.value),'1 / 2x2 / 3x3 grid from data-grid');
  for(const prop of ['height','width']){
    const v=lastValue(shellRules,s=>strip(s)&&/\.tab-group-heading(\.tab-group-heading)?$/.test(s),prop);
    assert(v&&/^var\(--tab-tile\)\s*!important/.test(v.value),'the group tile is a tab tile: '+prop+' var(--tab-tile) !important over the old 32px (got '+(v&&v.value)+')');
  }
  const r=lastValue(shellRules,s=>/^\.tabstrip \.tab-group-heading$/.test(s)||strip(s)&&/\.tab-group-heading(\.tab-group-heading)?$/.test(s),'border-radius');
  assert(r&&/var\(--tab-r\)/.test(r.value),'the tab tiles\u2019 corner (got '+(r&&r.value)+')');
  const tint=lastValue(shellRules,s=>/^\.tabstrip \.tab-group-heading$/.test(s),'background');
  assert(tint&&/var\(--group-ink\)/.test(tint.value),'tinted in the group colour');
  const foldedRing=lastValue(shellRules,s=>/^\.tabstrip \.tab-group-heading:has\(>\[aria-expanded="false"\]\)$/.test(s),'box-shadow');
  assert(foldedRing&&/1\.5px var\(--group-ink\)/.test(foldedRing.value),'folded keeps the 1.5px ring of the group colour');
  // The heading markup draws the faces in every layout (not only the rail) from the group's tabs, so it repaints when a
  // tab joins or leaves or a favicon arrives (both are in the strip's paint signature).
  const at=toolbar.indexOf('groupHeader=\'<div class="tab-group-heading');assert(at>0);
  assert(/groupFolderFaces\(browser\.tabs\.filter\(item=>item\.groupId===group\.id\)\)/.test(toolbar.slice(at,at+1600)),'the heading draws the faces from the group\u2019s tabs');
  assert(!/vertical[^;]{0,40}groupFolderFaces|groupFolderFaces[^;]{0,80}vertical/.test(toolbar.slice(at-400,at+1600)),'not only in the rail');
  const sig=toolbar.slice(toolbar.indexOf('const tabSignature='),toolbar.indexOf('if(tabSignature!==lastTabPaintSignature'));
  assert(/tab\.favicon/.test(sig)&&/tab\.groupId/.test(sig)&&/browser\.groups/.test(sig),'favicons, membership and fold state repaint the strip');
  assert(/data-k-tip="'\+esc\(groupTileTip\(/.test(toolbar.slice(at,at+1600)),'the name stays on the hover tip');
});

if(failures.length){console.error('FAIL ui tabs polish:\n  - '+failures.join('\n  - '));process.exit(1)}
console.log('PASS ui tabs polish: '+passed.join('; ')+'.');
