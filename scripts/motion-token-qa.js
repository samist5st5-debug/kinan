'use strict';
// The agreed motions (owner 2026-12-09, item 3g): one spring curve, the token --ease-spring (ui/design-v2.css §3), shared by
// CSS and JS: CSS uses var(--ease-spring), JS reads the same token through ui/kinan-motion.js (KinanMotion.spring() /
// KinanMotion.ease()), never a copy of the numbers. Every one of the agreed motions uses it and goes still under KINAN's
// reduced motion (body.kx-reduced-motion) and prefers-reduced-motion. Static, with the curve run in a sandbox.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const SPLIT=new Set(['ui/app.js','ui/app-toolbar.js','ui/app-panels.js','ui/app-managers.js','ui/app-events.js']); // split plan phase 3: these read with their ui/features parts
const root=path.join(__dirname,'..'),read=f=>(SPLIT.has(f)?require('./ui-source.js').partSource(f.slice(3)):fs.readFileSync(path.join(root,f),'utf8'));
const v2=read('ui/kinan-motion.css'),motion=read('ui/kinan-motion.js'),html=read('ui/index.html');
// 1. One definition of the curve.
const defs=[...fs.readdirSync(path.join(root,'ui')),...fs.readdirSync(path.join(path.join(root,'ui'),'features')).map(f=>'features/'+f)] /* + split plan phase 3 parts */.filter(f=>/\.(css|js)$/.test(f)).flatMap(f=>(read('ui/'+f).match(/--ease-spring\s*:/g)||[]).map(()=>f));
assert.deepEqual(defs,['kinan-motion.css'],'--ease-spring is defined once, in the motion system ui/kinan-motion.css (found in '+defs.join(', ')+')');
assert(/--ease-spring:cubic-bezier\([^)]*\)/.test(v2),'--ease-spring is a cubic-bezier (KinanMotion parses it)');
// 2. JS reads the token, and knows both reduced-motion switches.
assert(motion.includes("getPropertyValue('--ease-spring')")&&motion.includes("prefers-reduced-motion: reduce")&&motion.includes("'kx-reduced-motion'"),'kinan-motion.js reads --ease-spring and both reduced-motion switches');
assert(html.indexOf('<script src="kinan-motion.js"></script>')>html.indexOf('<script src="kinan-icons.js"></script>')&&html.indexOf('<script src="kinan-motion.js"></script>')<html.indexOf('<script src="kinan-hint.js"></script>'),'kinan-motion.js loads right after kinan-icons.js (which stays first), before every script that moves');
assert(read('scripts/build-web-preview.js').includes("'kinan-motion.js'"),'kinan-motion.js ships in the web preview');
// 3. The curve itself: the same numbers as the token, run in a sandbox.
{const style={getPropertyValue:n=>n==='--ease-spring'?'cubic-bezier(.34,1.32,.5,1)':n==='--t-med'?'220ms':''};
 const body={classList:{contains:()=>false}},noop=()=>{},ctx={window:{matchMedia:()=>({matches:false})},matchMedia:()=>({matches:false}),document:{body,readyState:'complete',documentElement:{},addEventListener:noop,querySelectorAll:()=>[]},getComputedStyle:()=>style,MutationObserver:class{observe(){}},requestAnimationFrame:noop,setTimeout,clearTimeout,performance};
 vm.createContext(ctx);vm.runInContext(read('ui/motion-curve.js'),ctx);ctx.KinanCurve=ctx.window.KinanCurve||ctx.KinanCurve;vm.runInContext(motion,ctx);const M=ctx.window.KinanMotion;
 assert.equal(M.spring(),'cubic-bezier(.34,1.32,.5,1)');
 const ease=M.curve(.25,.1,.25,1);assert(Math.abs(ease(.5)-.8024)<.002,'CSS ease at 0.5 is 0.8024 ('+ease(.5)+')');
 assert(M.ease(0)===0&&M.ease(1)===1&&Math.max(...[.3,.4,.5,.6,.7].map(M.ease))>1,'the spring starts at 0, ends at 1 and overshoots a little');
 assert.equal(M.ms('--t-med'),220);body.classList.contains=c=>c==='kx-reduced-motion';assert.equal(M.reduced(),true);assert.equal(M.ms('--t-med'),0,'durations are 0 under reduced motion');}
// 4. The agreed motions (items 3a-3f): each uses the token and stills under reduced motion. Each entry: the motion, the
// file and a marker of its code, and the texts it needs (the token, the reduced-motion switch) in the files that hold them.
const MOTIONS=[
 {name:'3a segmented pill',file:'ui/kinan-experience.js',marker:'const segGlide=',uses:[{file:'ui/kinan-experience.js',text:'easing:KinanMotion.spring()'},{file:'ui/kinan-experience.js',text:'KinanMotion.reduced())return'},{file:'ui/kinan-motion.css',text:'body.kx-reduced-motion .kx-seg-pill{display:none}'}]},
 {name:'3b tab strip FLIP',file:'ui/tab-flow.js',marker:'function flipStrip(',uses:[{file:'ui/tab-flow.js',text:"const M=KinanMotion,still=M.reduced,time=()=>M.ms('--t-med');"},{file:'ui/tab-flow.js',text:'easing=M.spring()'},{file:'ui/tab-flow.js',text:'if(still()){flights.clear();return}'},{file:'ui/kinan-motion.js',text:"ease=k=>easing('--ease-spring')(k)"}]},
 {name:'3c rail reveal turns round',file:'ui/app-toolbar.js',marker:'if(run){if(run.open!==on)vtabsPeekGlide(on);return}',uses:[{file:'ui/app-toolbar.js',text:'if(KinanMotion.reduced()||!$(\'verticalTabs\')){vtabsPeekSwap(on);return}'}]},
 {name:'3d popups grow from their button',file:'ui/app-toolbar.js',marker:'function popupOrigin(',uses:[{file:'ui/zen-sheet.css',text:'animation:kx-pop-in var(--t-med) var(--ease-spring)'},{file:'ui/zen-sheet.css',text:'.kx-pop-swap:not([hidden]){animation:none}'},{file:'ui/zen-sheet.css',text:'@media (prefers-reduced-motion:reduce){:is(.kinan-main-menu,.tab-context-menu,.toolbar-more-menu,.tab-overflow-menu'}]},
 {name:'3e dependent settings rows one after another',file:'ui/kinan-experience.js',marker:"row.style.setProperty('--kx-dep-i'",uses:[{file:'ui/experience-v2.css',text:'animation:kx-dep-row var(--t-med) var(--ease-spring)'},{file:'ui/experience-v2.css',text:'body.kx-reduced-motion .kx-dependents-inner>*{animation:none!important}'},{file:'ui/experience-v2.css',text:'@media (prefers-reduced-motion:reduce){.kx-dependents-inner>*{animation:none!important}}'}]},
 {name:'3f tips glide between buttons',file:'electron/hint-view.js',marker:'function glideTo(',uses:[{file:'ui/kinan-hint.js',text:"glide:typeof KinanMotion==='object'?{ms:KinanMotion.ms('--t-med'),curve:KinanMotion.spring()}:null"},{file:'electron/hint-view.js',text:"if(!g||typeof g!=='object'||!finite(g.ms,1,1000))return null;"}]}
];
for(const m of MOTIONS){
  const src=read(m.file);assert(src.includes(m.marker),m.name+': '+m.marker+' in '+m.file);
  for(const need of m.uses)assert(read(need.file).includes(need.text),m.name+': '+need.file+' has '+need.text);
}
// tab-flow.js and the rail have no copy of the token readers any more.
assert(!/const (token|duration)=|getPropertyValue\('--(ease|t)-/.test(read('ui/tab-flow.js')),'tab-flow.js reads timing only through KinanMotion');
assert(!/vtabsReduceMotion|cubic-bezier\(/.test(read('ui/features/vtabs-peek.js')),'vtabs-peek.js has no own curve or reduced-motion check');
console.log('PASS motion token: one --ease-spring shared by CSS and JS (kinan-motion.js), both reduced-motion switches, '+MOTIONS.length+' agreed motions use it.');
