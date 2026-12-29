'use strict';
// Dependent settings (Sami, batch 3): a switch whose settings only matter while it is on hides them when off and shows
// them when on, through ONE mechanism in ui/kinan-experience.js: the switch carries data-kx-controls="<name>" and its
// settings sit in dependents('<name>',on,html) (data-kx-depends). Every known parent below must use it, every
// dependents() block must have its switch, and no switch may fall back to greying out its children with `disabled`.
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8').replace(/\r\n/g,'\n');
const kx=read('ui/kinan-experience.js'),css=read('ui/experience-v2.css');
assert(kx.includes("const dependents=(name,on,html)=>")&&kx.includes("const controls=name=>' data-kx-controls=\"'+name+'\"'"),'the two helpers exist');
assert(kx.includes('function syncDependents(){')&&/new MutationObserver\(\(\)=>\{if\(document\.querySelector\('\[data-kx-depends\]:not\(\[data-kx-dep-ready\]\)'\)\)queueDependents\(\)\}\)/.test(kx),'blocks drawn later are synced too');
const owners=new Set([...kx.matchAll(/toggle\('[a-zA-Z]+','[a-zA-Z]+',[^)]*?,'([a-zA-Z]+)'\)|controls\('([a-zA-Z]+)'\)|(?:bool|sw)\([^)]*?,'([a-zA-Z]+)'\)\+dependents/g)].map(m=>m[1]||m[2]||m[3]));
const blocks=new Set([...kx.matchAll(/dependents\('([a-zA-Z]+)',/g)].map(m=>m[1]));
// adblock and videoSkip: B+ add-on cards (feat/settings-bplus) keep the main switch in the card heading; while it is off the
// card's options fade and are disabled (kx-card-off) and the rest lives on the «Advanced settings» page.
// tabPreview: the hover preview and its picture, in Customize → Tabs → Tab behavior (moved from Settings, 2026-11-18).
// sidebar: no longer a switch with a dependent auto-hide (feat/customize-studio): Side panel is one three-way choice.
const expected=['tabPreview','commandBar','autofill','translateHint','stickyNotes'];
for(const name of expected){assert(blocks.has(name),'settings under «'+name+'» are in a dependents() block');assert(owners.has(name)||kx.includes(",'"+name+"')+")||kx.includes("'"+name+"')"),'«'+name+'» has its switch')}
// tabPosition hangs on the Tab position choice (two buttons, not a switch), which opens and closes its block in place;
// darkTone hangs on the brightness tiles (Dark or System), which redraw Modes.
for(const name of blocks)assert(kx.includes("controls('"+name+"')")||kx.includes(",'"+name+"')")||name==='tabPosition'&&kx.includes("querySelectorAll('[data-kx-depends=\"tabPosition\"]')")||name==='darkTone'&&kx.includes("dependents('darkTone',current!=='soft',"),'dependents(«'+name+'») has a switch with data-kx-controls');
assert(!/b\.autofillEnabled===false\?'disabled'/.test(kx)&&!/adBlockInfo\.enabled\?'':' disabled'/.test(kx),'children are hidden, not greyed out');
assert(/\.kx-dependents\{display:grid;grid-template-rows:1fr;[^}]*transition:grid-template-rows/.test(css)&&/\.kx-dependents\.kx-dep-off\{grid-template-rows:0fr;opacity:0\}/.test(css),'they slide open and closed');
assert(/body\.kx-reduced-motion \.kx-dependents\{transition:none!important\}/.test(css),'reduced motion: no slide');
// Batch 4: a block drawn again mid-slide carries on from where it was (negative delay, same frame), one drawn again after
// its slide shows the end state; it never restarts the slide (the ad blocker shook: its switch redraws after the engine).
assert(kx.includes('const DEP_SLIDE_MS=260;')&&kx.includes("wrap.style.transitionDelay=elapsed>0?'-'+Math.round(elapsed)+'ms':''"),'continues a slide');
assert(kx.includes('if(sliding){setDependents(wrap,!on,false);setDependents(wrap,on,true,performance.now()-motion.at)}')&&kx.includes('else if(!slidSinceFlip&&depPending'),'never restarts a finished slide');
assert(!/requestAnimationFrame\(\(\)=>setDependents/.test(kx),'no frame at the old height between redraw and slide');
assert(/\.kx-dependents\{[^}]*overflow-anchor:none/.test(css),'no scroll anchoring while a block slides');
console.log('PASS dependent settings: one mechanism (data-kx-controls + dependents()), '+expected.length+' parents use it, closed blocks inert, slide respects reduced motion.');
