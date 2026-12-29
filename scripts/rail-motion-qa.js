'use strict';
// Rail show / hide motion (owner, 2026-12-05). Two behaviours stay as they are: hover-expand floats over the page,
// the pinned list (collapse / expand button, Settings) reserves its width beside the page. Only how they appear and
// disappear changes:
//  - hover-expand: the shell is raised above the page BEFORE the reveal starts (it used to start under the page and pop
//    in ~80ms later); the rows are drawn (and their favicons decoded) before the first frame, not by an async refresh in
//    the middle of the motion; the soft shadow grows with the reveal instead of appearing at its end; ease-out open,
//    shorter ease-in fold.
//  - pinned toggle: the rail's width glides (ease-out open, shorter ease-in close) and the page bounds follow it on every
//    frame (no instant jump, no page resize one or more frames after the rail). The rows keep their final width while the
//    rail grows or shrinks (no re-flow or ellipsis jitter of the names); names fade with opacity only; the tiles come back
//    only when the rail has reached its icon width.
//  - prefers-reduced-motion / KINAN's own reduced motion: no motion; the page bounds still change in the same frame.
//  - triggers and delays unchanged: ACCT_OPEN 220 / PEEK 420 / FOLD 320, settle 120 / 380, rail 300 / 250.
// Runtime counterpart (Electron): scripts/rail-motion-runtime.js (npm run check:rail-motion).
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const read=f=>fs.readFileSync(path.join(__dirname,'..',f),'utf8');
const tb=require('./ui-source.js').partSource('app-toolbar.js'),kx=read('ui/kinan-experience.js'),zen=read('ui/zen-sheet.css'),acct=read('ui/app-account-tabs.js');
const fnBody=(src,name)=>{const i=src.indexOf('function '+name+'(');assert(i>=0,'missing function '+name);let d=0,j=src.indexOf('{',i);for(let k=j;k<src.length;k++){if(src[k]==='{')d++;else if(src[k]==='}'&&!--d)return src.slice(i,k+1)}return src.slice(i)};
const rules=css=>css.replace(/\/\*[\s\S]*?\*\//g,'').split('}').map(r=>r.trim()).filter(Boolean).map(r=>{const [sel,body='']=r.split('{');return{sel:sel.trim(),body}});
const zr=rules(zen);

// 1. Pinned toggle: a width glide that carries the page bounds on every frame.
const morph=fnBody(tb,'vtabsMorph');
assert(/requestAnimationFrame\(/.test(morph)&&/sendBounds\(\)/.test(morph),'pinned toggle: the rail width is stepped per frame and the page bounds are sent on the same frame');
assert(/setProperty\('width'/.test(morph),'pinned toggle: the rail width itself glides (inline width per frame)');
assert(/--vtabs-morph-w/.test(morph)&&zr.some(r=>/kx-vtabs-morph/.test(r.sel)&&/var\(--vtabs-morph-w\)/.test(r.body)),'pinned toggle: rows keep their final width while the rail grows or shrinks (no re-flow of the names)');
assert(/KinanMotion\.reduced\(\)/.test(morph),'pinned toggle: reduced motion (KinanMotion.reduced) skips the glide');
assert(/kx-vertical-icons/.test(morph)&&/renderBrowser\(\)/.test(morph),'pinned toggle: rows stay rows until the rail reaches its icon width, then the tiles are drawn at once');
// Timing and curves are the motion system's tokens (ui/kinan-motion.css): open --t-med on --ease-rail (the owner's ease-out, 2026-12-10),
// fold one step shorter (--t-quick) on --ease-exit (ease-in). No local numbers.
assert(tb.includes("const vtabsMs=open=>KinanMotion.ms(open?'--t-med':'--t-quick'),vtabsCurve=open=>open?'--ease-rail':'--ease-exit';"),'open / fold durations and curves are motion tokens');
{const mc=read('ui/kinan-motion.css'),t=n=>+mc.match(new RegExp(n+':(\\d+)ms'))[1],o=t('--t-med'),c=t('--t-quick');assert(o>=200&&o<=300&&c<o&&c>=140,`open ${o}ms, fold shorter ${c}ms`)}
assert(!/VTABS_OPEN_MS|VTABS_FOLD_MS|MORPH_OPEN_MS|MORPH_CLOSE_MS|vtabsEase(Out|In)|vtabsReduceMotion/.test(tb),'no local rail durations, curves or reduced-motion check left');
assert(/KinanMotion\.easing\(vtabsCurve\(!toIcons\)\)/.test(morph)&&/vtabsMs\(!toIcons\)/.test(morph),'pinned toggle: ease-out when it opens, ease-in when it closes (token curves)');
// The Settings switch and the collapse button go through it (kex.appearance is where the class flips).
assert(/window\.vtabsMorph\?\.\(/.test(kx),'kex.appearance hands an icon/list switch of the pinned rail to vtabsMorph');

// 2. Hover-expand (owner 2026-12-09, real Windows: black on a heavy page while the shell was raised for it): it never
//    raises or reorders the shell; the page is pushed aside by a width glide carrying the page bounds on every frame
//    (vtabsPeekGlide), interruptible from the current width; the rows are drawn synchronously, favicons decoded first.
const glide=fnBody(tb,'vtabsPeekGlide'),setPeek=fnBody(tb,'setVtabsPeek');
assert(!/uiOverlay|vtabsRaise|overlay\(/.test(glide+setPeek+fnBody(tb,'vtabsPeekSwap')),'hover-expand: the shell is never raised or lowered for the open list');
assert(!/function vtabsRaise\(/.test(tb),'hover-expand: no raise helper left');
const app=read('ui/app.js');
for(const name of ['hasOpenOverlay','passiveOverlayOnly'])assert(!/kx-vtabs-peek/.test(fnBody(app,name)),name+': the open icon rail does not raise the shell');
assert(/requestAnimationFrame\(/.test(glide)&&/sendBounds\(\)/.test(glide)&&/setProperty\('width'/.test(glide),'hover-expand: the rail width glides per frame and the page bounds follow on the same frame');
assert(/kx-vtabs-morph/.test(glide)&&/--vtabs-morph-w/.test(glide),'hover-expand: the rows keep their open width during the glide and the page frame fills its hole (zen-sheet.css 1a)');
assert(/run\.open!==on/.test(setPeek)&&/getBoundingClientRect\(\)\.width/.test(glide),'hover-expand: re-entering mid-fold turns round from the current width');
assert(!/KINAN_VTABS_REST:Math\.round/.test(fnBody(tb,'sendBounds'))&&!/peek\?window\.KINAN_VTABS_REST/.test(tb),'hover-expand: the page is pushed (sendBounds reads the rail width), never floated over');
{const swap=fnBody(tb,'vtabsPeekSwap');assert(/renderBrowser\(\)/.test(swap)&&!/refresh\(\)/.test(swap),'hover-expand: the rows are drawn synchronously, not by an async refresh during the motion')}
assert(/\.decode\(\)/.test(tb)&&/vtabsDecodeIcons\(rail\)/.test(glide),'favicons are decoded before the glide starts');
assert(/<img class="tab-favicon"[^>]*decoding="sync"/.test(tb.replace(/'\+[^+]*\+'/g,'')),'tab favicons decode in the same frame (no blank icon after a rebuild)');
assert(!/clip-path/.test(zen.slice(zen.indexOf('/* 6. Rail expand'),zen.indexOf('/* The pinned list glides'))),'hover-expand: no clip-path reveal over the page any more');
assert(/vtabsMs\(open\)/.test(glide)&&/KinanMotion\.easing\(vtabsCurve\(open\)\)/.test(glide),'hover-expand: ease-out when it opens, ease-in when it folds (token durations and curves)');
assert(/KinanMotion\.reduced\(\)/.test(setPeek),'hover-expand: reduced motion skips the glide');
// Names: opacity only (no translate / width) in both modes.
for(const r of zr)if(/kx-vtabs-(peek|morph)/.test(r.sel)&&/tabname/.test(r.sel)&&/transition|animation/.test(r.body))assert(!/width|translate|transform/.test(r.body),'names animate opacity only: '+r.sel);
// 3. Reduced motion covers both modes.
const rm=zr.filter(r=>/kx-reduced-motion/.test(r.sel)).map(r=>r.sel).join(',');
assert(/kx-reduced-motion[^,]*#verticalTabs/.test(rm),'KINAN reduced motion: the rail has no motion');
assert(/@media \(prefers-reduced-motion:reduce\)\{[^@]*#verticalTabs[^@]*animation:none/.test(zen.replace(/\s*\n\s*/g,'')),'prefers-reduced-motion: the rail has no motion');
// 5. Timings unchanged.
assert(acct.includes('const ACCT_OPEN_MS=220,ACCT_PEEK_MS=420,ACCT_FOLD_MS=320;')&&acct.includes('const ACCT_SETTLE_MS=120,ACCT_SETTLE_DUR=380;'),'hover-expand / settle timings unchanged');
assert(tb.includes('vtabsPeekTimer=setTimeout(()=>setVtabsPeek(true),300)')&&tb.includes('vtabsPeekTimer=setTimeout(()=>setVtabsPeek(false),250)'),'rail peek delays unchanged');
console.log('rail motion QA passed');
